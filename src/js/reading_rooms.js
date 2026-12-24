/**
 * Helix Reader — Phase 11: Helix Reading Rooms
 * Real-time collaborative reading clubs, bounded RTDB listeners, spoiler-shielded
 * discussions, shared reading goals, polls, Phase 10 Study Studio sharing, and
 * role-based moderation (Owner / Moderator / Member).
 */
(function (global) {
  'use strict';

  const PRESENCE_TTL_MS = 90000;
  const TYPING_TTL_MS = 6000;
  const MSG_PAGE_SIZE = 50;
  const RATE_LIMIT_MAX = 5;
  const RATE_LIMIT_WINDOW_MS = 10000;

  const state = {
    activeRoomId: null,
    activeTab: 'chat', // 'chat' | 'shared' | 'study' | 'settings'
    publicRooms: [],
    myRoomIds: [],
    roomMeta: null,
    pinnedMsg: null,
    members: {},
    messages: [],
    reactions: {},
    presence: {},
    typing: {},
    polls: {},
    studyShares: {},
    reports: {},
    replyTo: null,
    chapterFilter: 'all',
    spoilerShield: true,
    revealedMsgIds: {},
    unreadCount: 0,
    msgLimit: MSG_PAGE_SIZE,
    sendTimestamps: [],
    lastNotice: '',
    errorMsg: ''
  };

  let activeListeners = []; // [{ ref, event, fn }]
  let typingTimeout = null;
  let presenceInterval = null;
  let initializedAuthHook = false;

  function esc(s) {
    return global.HelixSecurity ? global.HelixSecurity.escapeHtml(s) : String(s || '');
  }

  function getCtx() {
    if (!global.HelixFirebase || typeof global.HelixFirebase.getReadingRoomsContext !== 'function') {
      return { rtdb: null, user: null, status: { signedIn: false } };
    }
    return global.HelixFirebase.getReadingRoomsContext();
  }

  function myRoomsKey(uid) {
    return `helix_v3_my_rooms_${String(uid || 'guest').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  }

  function loadMyRoomIds(uid) {
    if (!uid) return [];
    try {
      const raw = global.HelixStorage?.safeStore?.getItem(myRoomsKey(uid));
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveMyRoomId(uid, roomId, remove = false) {
    if (!uid || !roomId) return;
    let list = loadMyRoomIds(uid);
    if (remove) list = list.filter((id) => id !== roomId);
    else if (!list.includes(roomId)) list.unshift(roomId);
    state.myRoomIds = list.slice(0, 40);
    try {
      global.HelixStorage?.safeStore?.setItem(myRoomsKey(uid), JSON.stringify(state.myRoomIds));
    } catch (_) {}
  }

  function genCode(len = 8) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const arr = new Uint8Array(len);
    if (global.crypto && global.crypto.getRandomValues) {
      global.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(arr, (b) => chars[b % chars.length]).join('');
  }

  function attachListener(ref, event, fn) {
    const errFn = (err) => {
      if (err && state.activeRoomId) {
        state.errorMsg = `Live sync error: ${err.message || err.code || 'permission denied'}`;
        render();
      }
    };
    ref.on(event, fn, errFn);
    activeListeners.push({ ref, event, fn });
  }

  function detachAllListeners() {
    for (const item of activeListeners) {
      try {
        item.ref.off(item.event, item.fn);
      } catch (_) {}
    }
    activeListeners = [];
    if (presenceInterval) {
      clearInterval(presenceInterval);
      presenceInterval = null;
    }
    if (typingTimeout) {
      clearTimeout(typingTimeout);
      typingTimeout = null;
    }
  }

  function getUserVerifiedChapter(bookId) {
    const app = global.HelixApp;
    if (!app || !app.state || !bookId) return 0;
    const loc = app.state.readingLocations && app.state.readingLocations[bookId];
    const ch = typeof loc?.chapterIdx === 'number'
      ? loc.chapterIdx
      : (typeof app.state.chapterIndex?.[bookId] === 'number' ? app.state.chapterIndex[bookId] : 0);
    return Math.max(0, ch);
  }

  function getMyRole(user) {
    if (!user || !state.roomMeta) return 'member';
    if (state.roomMeta.ownerUid === user.uid) return 'owner';
    return (state.members[user.uid] && state.members[user.uid].role) || 'member';
  }

  function checkRateLimit() {
    const now = Date.now();
    state.sendTimestamps = state.sendTimestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (state.sendTimestamps.length >= RATE_LIMIT_MAX) {
      return false;
    }
    state.sendTimestamps.push(now);
    return true;
  }

  // ── Room Operations ──
  async function loadLobby() {
    const { rtdb, user } = getCtx();
    if (!rtdb || !user || user.isAnonymous) return;
    state.myRoomIds = loadMyRoomIds(user.uid);
    try {
      const snap = await rtdb.ref('reading_rooms/public_index').limitToLast(30).once('value');
      const val = snap.val() || {};
      state.publicRooms = Object.values(val).filter(Boolean).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } catch (err) {
      state.errorMsg = `Unable to load public rooms (${err?.code || err?.message || 'network'}).`;
    }
  }

  async function createRoom({ title, description, bookId, visibility, goalChapters, scheduledAt, syncEnabled }) {
    const { rtdb, user } = getCtx();
    if (!rtdb || !user || user.isAnonymous) {
      state.errorMsg = 'Sign in with an authenticated account to create a Reading Room.';
      render();
      return null;
    }
    const cleanTitle = String(title || '').trim().slice(0, 100);
    if (!cleanTitle) {
      state.errorMsg = 'Please enter a room title.';
      render();
      return null;
    }
    const app = global.HelixApp;
    const book = app ? app.findBookById(bookId) : null;
    if (!book || book.isCustom) {
      state.errorMsg = 'Please select a catalog book (private imported files cannot be shared into rooms).';
      render();
      return null;
    }

    const roomId = `room_${Date.now()}_${genCode(4).toLowerCase()}`;
    const inviteCode = genCode(8);
    const rawCover = global.HelixAPI ? global.HelixAPI.resolveCoverUrl(book, 'M') : '';
    const safeCover = rawCover && !rawCover.startsWith('data:image/svg') ? rawCover : '';
    const vis = visibility === 'private' ? 'private' : 'public';
    const meta = {
      roomId,
      ownerUid: user.uid,
      title: cleanTitle,
      description: String(description || '').trim().slice(0, 400),
      bookId: book.id,
      bookTitle: book.title || 'Selected Book',
      bookAuthor: book.author || '',
      coverUrl: safeCover,
      visibility: vis,
      inviteCode,
      goalChapters: Math.max(1, Math.min(200, Number(goalChapters) || 5)),
      syncEnabled: Boolean(syncEnabled),
      syncChapter: 0,
      scheduledAt: String(scheduledAt || '').slice(0, 40),
      createdAt: Date.now()
    };

    try {
      await rtdb.ref(`reading_rooms/rooms/${roomId}/meta`).set(meta);
      await rtdb.ref(`reading_rooms/invites/${inviteCode}`).set({
        roomId,
        active: true,
        createdBy: user.uid,
        createdAt: Date.now()
      });
      await rtdb.ref(`reading_rooms/members/${roomId}/${user.uid}`).set({
        uid: user.uid,
        displayName: user.displayName || 'Room Owner',
        role: 'owner',
        inviteCode,
        currentChapter: getUserVerifiedChapter(book.id),
        progressPct: (app?.state?.progress?.[book.id]) || 0,
        joinedAt: Date.now()
      });
      if (vis === 'public') {
        await rtdb.ref(`reading_rooms/public_index/${roomId}`).set({
          roomId,
          ownerUid: user.uid,
          title: meta.title,
          bookId: meta.bookId,
          bookTitle: meta.bookTitle,
          coverUrl: meta.coverUrl,
          visibility: 'public',
          createdAt: meta.createdAt
        });
      }
      saveMyRoomId(user.uid, roomId);
      state.lastNotice = `Created ${vis} reading room "${cleanTitle}" (Invite: ${inviteCode}).`;
      state.errorMsg = '';
      await enterRoom(roomId);
      return { roomId, inviteCode };
    } catch (err) {
      state.errorMsg = `Room creation failed: ${err?.message || 'permission denied'}`;
      render();
      return null;
    }
  }

  async function joinByInviteCode(codeInput) {
    const { rtdb, user } = getCtx();
    if (!rtdb || !user || user.isAnonymous) {
      state.errorMsg = 'Sign in to join a Reading Room.';
      render();
      return false;
    }
    const code = String(codeInput || '').trim().toUpperCase();
    if (!code) {
      state.errorMsg = 'Enter a valid invitation code.';
      render();
      return false;
    }
    try {
      const invSnap = await rtdb.ref(`reading_rooms/invites/${code}`).once('value');
      const inv = invSnap.val();
      if (!inv || !inv.active || !inv.roomId) {
        state.errorMsg = 'Invalid or revoked invitation code.';
        render();
        return false;
      }
      const banSnap = await rtdb.ref(`reading_rooms/banned/${inv.roomId}/${user.uid}`).once('value');
      if (banSnap.exists()) {
        state.errorMsg = 'You do not have permission to join this room.';
        render();
        return false;
      }
      await rtdb.ref(`reading_rooms/members/${inv.roomId}/${user.uid}`).set({
        uid: user.uid,
        displayName: user.displayName || 'Helix Reader',
        role: 'member',
        inviteCode: code,
        currentChapter: 0,
        progressPct: 0,
        joinedAt: Date.now()
      });
      saveMyRoomId(user.uid, inv.roomId);
      state.lastNotice = 'Joined reading room.';
      state.errorMsg = '';
      await enterRoom(inv.roomId);
      return true;
    } catch (err) {
      state.errorMsg = `Could not join room: ${err?.message || 'unauthorized'}`;
      render();
      return false;
    }
  }

  async function joinPublicRoom(roomId) {
    const { rtdb, user } = getCtx();
    if (!rtdb || !user || user.isAnonymous) return false;
    try {
      const banSnap = await rtdb.ref(`reading_rooms/banned/${roomId}/${user.uid}`).once('value');
      if (banSnap.exists()) {
        state.errorMsg = 'Access to this room is restricted.';
        render();
        return false;
      }
      const memRef = rtdb.ref(`reading_rooms/members/${roomId}/${user.uid}`);
      const existing = await memRef.once('value');
      if (!existing.exists()) {
        await memRef.set({
          uid: user.uid,
          displayName: user.displayName || 'Helix Reader',
          role: 'member',
          currentChapter: 0,
          progressPct: 0,
          joinedAt: Date.now()
        });
      }
      saveMyRoomId(user.uid, roomId);
      await enterRoom(roomId);
      return true;
    } catch (err) {
      state.errorMsg = `Could not join public room: ${err?.message || 'error'}`;
      render();
      return false;
    }
  }

  async function enterRoom(roomId) {
    const { rtdb, user } = getCtx();
    if (!rtdb || !user || user.isAnonymous || !roomId) return;
    detachAllListeners();

    state.activeRoomId = roomId;
    state.activeTab = 'chat';
    state.messages = [];
    state.members = {};
    state.reactions = {};
    state.presence = {};
    state.typing = {};
    state.polls = {};
    state.studyShares = {};
    state.reports = {};
    state.unreadCount = 0;
    state.replyTo = null;
    state.errorMsg = '';

    // Ensure member record exists for public room re-entry
    try {
      const metaSnap = await rtdb.ref(`reading_rooms/rooms/${roomId}/meta`).once('value');
      const meta = metaSnap.val();
      if (!meta) {
        state.errorMsg = 'Room not found or access denied.';
        state.activeRoomId = null;
        render();
        return;
      }
      state.roomMeta = meta;
    } catch (err) {
      state.errorMsg = `Access denied (${err?.code || 'unauthorized'}).`;
      state.activeRoomId = null;
      render();
      return;
    }

    // Attach bounded real-time listeners
    attachListener(rtdb.ref(`reading_rooms/rooms/${roomId}/meta`), 'value', (snap) => {
      if (!snap.exists()) {
        state.lastNotice = 'This reading room was deleted by its owner.';
        leaveRoomView(false);
        return;
      }
      state.roomMeta = snap.val();
      render();
    });

    attachListener(rtdb.ref(`reading_rooms/rooms/${roomId}/pinned`), 'value', (snap) => {
      state.pinnedMsg = snap.val() || null;
      render();
    });

    attachListener(rtdb.ref(`reading_rooms/members/${roomId}`), 'value', (snap) => {
      state.members = snap.val() || {};
      render();
    });

    attachListener(rtdb.ref(`reading_rooms/messages/${roomId}`).limitToLast(state.msgLimit), 'value', (snap) => {
      const val = snap.val() || {};
      const next = Object.entries(val).map(([id, m]) => ({ id, ...m })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      if (state.activeTab !== 'chat' && next.length > state.messages.length) {
        state.unreadCount += (next.length - state.messages.length);
      }
      state.messages = next;
      render();
    });

    attachListener(rtdb.ref(`reading_rooms/reactions/${roomId}`), 'value', (snap) => {
      state.reactions = snap.val() || {};
      render();
    });

    attachListener(rtdb.ref(`reading_rooms/presence/${roomId}`), 'value', (snap) => {
      state.presence = snap.val() || {};
      render();
    });

    attachListener(rtdb.ref(`reading_rooms/typing/${roomId}`), 'value', (snap) => {
      state.typing = snap.val() || {};
      render();
    });

    attachListener(rtdb.ref(`reading_rooms/polls/${roomId}`), 'value', (snap) => {
      state.polls = snap.val() || {};
      render();
    });

    attachListener(rtdb.ref(`reading_rooms/study_shares/${roomId}`), 'value', (snap) => {
      state.studyShares = snap.val() || {};
      render();
    });

    // Presence heartbeat + onDisconnect cleanup
    const presRef = rtdb.ref(`reading_rooms/presence/${roomId}/${user.uid}`);
    const writePresence = () => {
      presRef.set({
        uid: user.uid,
        displayName: user.displayName || 'Reader',
        lastSeen: Date.now()
      }).catch(() => {});
    };
    try {
      presRef.onDisconnect().remove();
      rtdb.ref(`reading_rooms/typing/${roomId}/${user.uid}`).onDisconnect().remove();
    } catch (_) {}
    writePresence();
    presenceInterval = setInterval(writePresence, 30000);

    // Sync my real reading progress to member record if changed
    const myBookId = state.roomMeta?.bookId;
    if (myBookId && global.HelixApp?.state) {
      rtdb.ref(`reading_rooms/members/${roomId}/${user.uid}`).update({
        currentChapter: getUserVerifiedChapter(myBookId),
        progressPct: Number(global.HelixApp.state.progress?.[myBookId]) || 0
      }).catch(() => {});
    }

    render();
  }

  function leaveRoomView(removeMembership = false) {
    const { rtdb, user } = getCtx();
    const roomId = state.activeRoomId;
    if (rtdb && user && roomId) {
      rtdb.ref(`reading_rooms/presence/${roomId}/${user.uid}`).remove().catch(() => {});
      rtdb.ref(`reading_rooms/typing/${roomId}/${user.uid}`).remove().catch(() => {});
      if (removeMembership) {
        rtdb.ref(`reading_rooms/members/${roomId}/${user.uid}`).remove().catch(() => {});
        saveMyRoomId(user.uid, roomId, true);
      }
    }
    detachAllListeners();
    state.activeRoomId = null;
    state.roomMeta = null;
    loadLobby().then(render);
  }

  async function sendMessage(rawText, spoilerChInput) {
    const { rtdb, user } = getCtx();
    const roomId = state.activeRoomId;
    if (!rtdb || !user || !roomId) return false;
    const text = String(rawText || '').trim().slice(0, 800);
    if (!text) return false;
    if (!checkRateLimit()) {
      state.errorMsg = 'Rate limit: please wait a few seconds before sending more messages.';
      render();
      return false;
    }
    const spCh = spoilerChInput ? Math.max(1, Number(spoilerChInput)) : 0;
    const payload = {
      uid: user.uid,
      authorName: user.displayName || 'Reader',
      text,
      spoilerChapter: spCh,
      replyTo: state.replyTo ? {
        id: state.replyTo.id,
        authorName: state.replyTo.authorName,
        preview: String(state.replyTo.text || '').slice(0, 60)
      } : null,
      createdAt: Date.now()
    };
    try {
      await rtdb.ref(`reading_rooms/messages/${roomId}`).push(payload);
      await rtdb.ref(`reading_rooms/typing/${roomId}/${user.uid}`).remove().catch(() => {});
      state.replyTo = null;
      state.errorMsg = '';
      return true;
    } catch (err) {
      state.errorMsg = `Message blocked: ${err?.message || 'unauthorized'}`;
      render();
      return false;
    }
  }

  async function toggleReaction(msgId, emojiKey) {
    const { rtdb, user } = getCtx();
    const roomId = state.activeRoomId;
    if (!rtdb || !user || !roomId || !msgId) return;
    const ref = rtdb.ref(`reading_rooms/reactions/${roomId}/${msgId}/${emojiKey}/${user.uid}`);
    const exists = Boolean(state.reactions?.[msgId]?.[emojiKey]?.[user.uid]);
    if (exists) await ref.remove();
    else await ref.set(true);
  }

  function signalTyping() {
    const { rtdb, user } = getCtx();
    const roomId = state.activeRoomId;
    if (!rtdb || !user || !roomId) return;
    const tRef = rtdb.ref(`reading_rooms/typing/${roomId}/${user.uid}`);
    tRef.set({ displayName: user.displayName || 'Reader', ts: Date.now() }).catch(() => {});
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      tRef.remove().catch(() => {});
    }, 3500);
  }

  async function deleteMessage(msgId) {
    const { rtdb } = getCtx();
    if (!rtdb || !state.activeRoomId) return;
    await rtdb.ref(`reading_rooms/messages/${state.activeRoomId}/${msgId}`).remove();
  }

  async function pinMessage(msg) {
    const { rtdb } = getCtx();
    if (!rtdb || !state.activeRoomId) return;
    await rtdb.ref(`reading_rooms/rooms/${state.activeRoomId}/pinned`).set(msg ? {
      text: msg.text,
      authorName: msg.authorName,
      pinnedAt: Date.now()
    } : null);
  }

  async function reportMessage(msg) {
    const { rtdb, user } = getCtx();
    if (!rtdb || !user || !state.activeRoomId || !msg) return;
    await rtdb.ref(`reading_rooms/reports/${state.activeRoomId}`).push({
      msgId: msg.id,
      reportedUid: msg.uid,
      reporterUid: user.uid,
      preview: String(msg.text || '').slice(0, 120),
      createdAt: Date.now()
    });
    state.lastNotice = 'Message reported to room moderators.';
    render();
  }

  async function setMemberRole(targetUid, nextRole) {
    const { rtdb } = getCtx();
    if (!rtdb || !state.activeRoomId || !['moderator', 'member'].includes(nextRole)) return;
    await rtdb.ref(`reading_rooms/members/${state.activeRoomId}/${targetUid}/role`).set(nextRole);
  }

  async function banMember(targetUid) {
    const { rtdb } = getCtx();
    if (!rtdb || !state.activeRoomId || !targetUid) return;
    await rtdb.ref(`reading_rooms/banned/${state.activeRoomId}/${targetUid}`).set(true);
    await rtdb.ref(`reading_rooms/members/${state.activeRoomId}/${targetUid}`).remove();
    state.lastNotice = 'Member removed and blocked from this room.';
    render();
  }

  async function revokeInviteCode() {
    const { rtdb, user } = getCtx();
    const roomId = state.activeRoomId;
    if (!rtdb || !user || !roomId || !state.roomMeta) return null;
    const oldCode = state.roomMeta.inviteCode;
    const nextCode = genCode(8);
    if (oldCode) {
      await rtdb.ref(`reading_rooms/invites/${oldCode}/active`).set(false);
    }
    await rtdb.ref(`reading_rooms/invites/${nextCode}`).set({
      roomId,
      active: true,
      createdBy: user.uid,
      createdAt: Date.now()
    });
    await rtdb.ref(`reading_rooms/rooms/${roomId}/meta/inviteCode`).set(nextCode);
    state.lastNotice = `Previous invite revoked. New invite code: ${nextCode}`;
    render();
    return nextCode;
  }

  async function deleteRoom() {
    const { rtdb, user } = getCtx();
    const roomId = state.activeRoomId;
    if (!rtdb || !user || !roomId || !state.roomMeta) return;
    if (state.roomMeta.ownerUid !== user.uid) return;
    const code = state.roomMeta.inviteCode;
    if (code) await rtdb.ref(`reading_rooms/invites/${code}`).remove().catch(() => {});
    await rtdb.ref(`reading_rooms/public_index/${roomId}`).remove().catch(() => {});
    await rtdb.ref(`reading_rooms/rooms/${roomId}/pinned`).remove().catch(() => {});
    await rtdb.ref(`reading_rooms/rooms/${roomId}/meta`).remove();
    saveMyRoomId(user.uid, roomId, true);
    leaveRoomView(false);
  }

  async function createPoll(question, optionsRaw) {
    const { rtdb, user } = getCtx();
    if (!rtdb || !user || !state.activeRoomId) return;
    const q = String(question || '').trim().slice(0, 180);
    const opts = String(optionsRaw || '').split(',').map((s) => s.trim().slice(0, 60)).filter(Boolean).slice(0, 5);
    if (!q || opts.length < 2) return;
    await rtdb.ref(`reading_rooms/polls/${state.activeRoomId}`).push({
      question: q,
      options: opts,
      votes: {},
      createdBy: user.displayName || 'Reader',
      createdAt: Date.now()
    });
  }

  async function votePoll(pollId, optIdx) {
    const { rtdb, user } = getCtx();
    if (!rtdb || !user || !state.activeRoomId) return;
    await rtdb.ref(`reading_rooms/polls/${state.activeRoomId}/${pollId}/votes/${user.uid}`).set(Number(optIdx));
  }

  async function shareStudyDeck() {
    const { rtdb, user } = getCtx();
    if (!rtdb || !user || !state.activeRoomId || !state.roomMeta || !global.HelixStudyStudio) return;
    const store = global.HelixStudyStudio.getStore();
    const cards = (store.flashcards[state.roomMeta.bookId] || []).slice(0, 20).map((c) => ({
      type: c.type,
      front: String(c.front || '').slice(0, 200),
      back: String(c.back || '').slice(0, 200),
      sourceRef: c.sourceRef || null
    }));
    if (!cards.length) {
      state.lastNotice = 'Generate flashcards in Phase 10 Study Studio for this book first before sharing.';
      render();
      return;
    }
    await rtdb.ref(`reading_rooms/study_shares/${state.activeRoomId}`).push({
      title: `${state.roomMeta.bookTitle} Study Deck (${cards.length} cards)`,
      sharedBy: user.displayName || 'Reader',
      bookId: state.roomMeta.bookId,
      cards,
      createdAt: Date.now()
    });
    state.lastNotice = `Shared ${cards.length} study flashcards with the room.`;
    render();
  }

  function importSharedDeck(shareId) {
    const share = state.studyShares[shareId];
    if (!share || !global.HelixStudyStudio) return;
    const s = global.HelixStudyStudio.getStore();
    const uid = getCtx().user?.uid || 'guest';
    const key = `helix_v3_study_studio_v1_${String(uid).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    if (!s.flashcards[share.bookId]) s.flashcards[share.bookId] = [];
    const existing = new Set(s.flashcards[share.bookId].map((c) => c.front));
    const added = (share.cards || [])
      .filter((c) => !existing.has(c.front))
      .map((c, idx) => ({ ...c, id: `fc-room-${Date.now()}-${idx}`, bookId: share.bookId, deckId: 'default', engine: 'room-shared', easeFactor: 2.5, repetitions: 0, intervalDays: 0, nextReviewAt: 0 }));
    s.flashcards[share.bookId] = [...added, ...s.flashcards[share.bookId]];
    global.HelixStorage?.safeStore?.setItem(key, JSON.stringify(s));
    state.lastNotice = `Imported ${added.length} shared flashcard(s) into your Study Studio.`;
    render();
  }

  let lastAuthUid = null;

  // ── UI Rendering ──
  function render() {
    const host = document.getElementById('rooms-page-body');
    if (!host) return;
    const { rtdb, user, status } = getCtx();

    if (!initializedAuthHook && global.HelixFirebase?.subscribeAuth) {
      initializedAuthHook = true;
      lastAuthUid = (user && !user.isAnonymous) ? user.uid : null;
      global.HelixFirebase.subscribeAuth((fbStatus) => {
        const nextUid = (fbStatus && fbStatus.signedIn && !fbStatus.isAnonymous && fbStatus.uid) ? fbStatus.uid : null;
        if (nextUid === lastAuthUid) return; // Ignore initial callback, .info/connected, and token refreshes for the same user
        lastAuthUid = nextUid;
        detachAllListeners();
        state.activeRoomId = null;
        state.roomMeta = null;
        if (global.HelixApp?.currentPage === 'rooms') {
          const cur = getCtx();
          if (!cur.user || cur.user.isAnonymous || !cur.rtdb) render();
          else openPage();
        }
      });
    }

    if (!user || user.isAnonymous || !rtdb) {
      host.innerHTML = `
        <div class="welcome-banner">
          <div>
            <div class="welcome-eyebrow">COLLABORATIVE BOOK CLUBS</div>
            <h1 class="section-heading-lg">Helix Reading Rooms</h1>
            <p class="welcome-sub">Real-time shared reading rooms, spoiler-protected chapter discussions, group polls, and collaborative Study Studio sessions.</p>
          </div>
        </div>
        <div class="editorial-card rr-auth-gate" id="rr-auth-gate">
          <h3>Sign In Required for Live Reading Rooms</h3>
          <p>Reading Rooms connect real authenticated readers via Firebase Realtime Database. Guest sessions cannot host or join live rooms, and other members are never simulated.</p>
          <button type="button" class="btn-primary" onclick="HelixApp.navigate('auth')">Sign In / Create Account →</button>
        </div>
      `;
      return;
    }

    if (!state.activeRoomId) {
      renderLobby(host, user, status);
    } else {
      renderActiveRoom(host, user);
    }
  }

  function renderPublicClubsHtml() {
    return `
      <h3 class="section-heading" style="margin-bottom:0.55rem;">Public Book Clubs (${state.publicRooms.length})</h3>
      <div class="rr-cards-grid">
        ${state.publicRooms.length ? state.publicRooms.map((r) => `
          <article class="editorial-card rr-room-card">
            <img src="${esc(r.coverUrl || './src/assets/images/empty-library-alcove.jpg')}" alt="${esc(r.bookTitle)}" class="rr-room-cover" onerror="this.src='./src/assets/images/empty-library-alcove.jpg';this.onerror=null;" />
            <div class="rr-room-info">
              <div class="rr-room-badge">PUBLIC CLUB</div>
              <h4>${esc(r.title)}</h4>
              <div class="rr-room-book">${esc(r.bookTitle)}</div>
              <button type="button" class="btn-primary btn-sm" data-rr-join="${esc(r.roomId)}">Enter Room</button>
            </div>
          </article>
        `).join('') : '<div class="editorial-card" style="padding:1rem; font-size:0.84rem; opacity:0.8;">No public book clubs created yet. Start the first one on the left!</div>'}
      </div>
    `;
  }

  function renderLobby(host, user) {
    const books = (global.HelixApp?.masterBooks || []).filter((b) => !b.isCustom).slice(0, 60);
    host.innerHTML = `
      <div class="welcome-banner">
        <div>
          <div class="welcome-eyebrow">REAL-TIME COLLABORATION · ${esc(user.displayName || 'MEMBER')}</div>
          <h1 class="section-heading-lg">Helix Reading Rooms</h1>
          <p class="welcome-sub">Create private clubs or public salons, discuss chapters without spoilers, and study together.</p>
        </div>
        <div class="rr-join-bar">
          <input type="text" id="rr-invite-inp" class="rr-input" placeholder="Enter invite code..." maxlength="16" />
          <button type="button" class="btn-primary btn-sm" id="rr-join-code-btn">Join Room</button>
        </div>
      </div>

      ${state.errorMsg ? `<div class="rr-alert err" id="rr-error-banner">${esc(state.errorMsg)}</div>` : ''}
      ${state.lastNotice ? `<div class="rr-alert ok">${esc(state.lastNotice)}</div>` : ''}

      <div class="rr-lobby-grid">
        <section class="editorial-card rr-create-card">
          <h3 class="section-heading" style="margin-bottom:0.65rem;">Create a Reading Room</h3>
          <form id="rr-create-form" class="rr-form">
            <label>Room Name
              <input type="text" id="rr-new-title" class="rr-input" placeholder="e.g. Regency Classics Salon" maxlength="100" required />
            </label>
            <label>Book Selection (Catalog Only)
              <select id="rr-new-book" class="rr-input">
                ${books.map((b) => `<option value="${esc(b.id)}">${esc(b.title)} — ${esc(b.author || '')}</option>`).join('')}
              </select>
            </label>
            <div class="rr-form-split">
              <label>Visibility
                <select id="rr-new-vis" class="rr-input">
                  <option value="public">Public Book Club</option>
                  <option value="private">Private (Invite Only)</option>
                </select>
              </label>
              <label>Chapter Goal
                <input type="number" id="rr-new-goal" class="rr-input" min="1" max="200" value="5" />
              </label>
            </div>
            <label>Description / Schedule Note
              <input type="text" id="rr-new-desc" class="rr-input" placeholder="Weekly Sunday discussion at 7 PM..." maxlength="400" />
            </label>
            <label class="rr-chk"><input type="checkbox" id="rr-new-sync" /> Enable optional synchronized chapter suggestions</label>
            <button type="submit" class="btn-primary" id="rr-create-submit">Create Reading Room</button>
          </form>
        </section>

        <section class="rr-clubs-col" id="rr-public-clubs-col">
          ${renderPublicClubsHtml()}
        </section>
      </div>
    `;

    document.getElementById('rr-join-code-btn')?.addEventListener('click', () => {
      joinByInviteCode(document.getElementById('rr-invite-inp')?.value);
    });
    document.getElementById('rr-create-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      await createRoom({
        title: document.getElementById('rr-new-title')?.value,
        bookId: document.getElementById('rr-new-book')?.value,
        visibility: document.getElementById('rr-new-vis')?.value,
        goalChapters: document.getElementById('rr-new-goal')?.value,
        description: document.getElementById('rr-new-desc')?.value,
        syncEnabled: document.getElementById('rr-new-sync')?.checked
      });
    });
    host.querySelectorAll('[data-rr-join]').forEach((btn) => {
      btn.addEventListener('click', () => joinPublicRoom(btn.dataset.rrJoin));
    });
  }

  function renderActiveRoom(host, user) {
    const meta = state.roomMeta || {};
    const role = getMyRole(user);
    const isOwner = role === 'owner';
    const isMod = role === 'owner' || role === 'moderator';
    const now = Date.now();
    const onlineMembers = Object.values(state.presence).filter((p) => p && now - (p.lastSeen || 0) < PRESENCE_TTL_MS);
    const typingNames = Object.entries(state.typing)
      .filter(([uid, t]) => uid !== user.uid && t && now - (t.ts || 0) < TYPING_TTL_MS)
      .map(([, t]) => t.displayName);
    const myVerifiedCh = getUserVerifiedChapter(meta.bookId);

    const visibleMsgs = state.messages.filter((m) => state.chapterFilter === 'all' || String(m.spoilerChapter || 0) === state.chapterFilter);
    const prevMsgEl = document.getElementById('rr-msg-input');
    const prevSpEl = document.getElementById('rr-msg-spoiler-ch');
    const draftMsg = prevMsgEl ? prevMsgEl.value : '';
    const draftSp = prevSpEl ? prevSpEl.value : '';
    const wasMsgFocused = Boolean(prevMsgEl && document.activeElement === prevMsgEl);

    host.innerHTML = `
      <div class="rr-room-shell">
        <header class="editorial-card rr-room-header">
          <div class="rr-room-head-left">
            <img src="${esc(meta.coverUrl || './src/assets/images/empty-library-alcove.jpg')}" alt="${esc(meta.bookTitle)}" class="rr-head-cover" onerror="this.src='./src/assets/images/empty-library-alcove.jpg';this.onerror=null;" />
            <div>
              <div class="rr-room-badge">${esc(String(meta.visibility || 'public').toUpperCase())} · ROLE: ${esc(role.toUpperCase())} · ${onlineMembers.length} ONLINE</div>
              <h2 class="section-heading" style="margin:0;">${esc(meta.title)}</h2>
              <div style="font-size:0.8rem; opacity:0.8;">Reading: <strong>${esc(meta.bookTitle)}</strong> · Invite: <code id="rr-invite-code-display">${esc(meta.inviteCode || '')}</code></div>
            </div>
          </div>
          <div class="rr-head-actions">
            <span class="rr-usage-pill" title="Bounded Firebase listeners">Listeners: ${activeListeners.length} · Msgs: ${state.messages.length}</span>
            <button type="button" class="btn-secondary btn-sm" id="rr-open-reader-btn">Read Book</button>
            <button type="button" class="btn-secondary btn-sm" id="rr-leave-view-btn">← Lobby</button>
          </div>
        </header>

        ${state.errorMsg ? `<div class="rr-alert err" id="rr-error-banner">${esc(state.errorMsg)}</div>` : ''}
        ${state.lastNotice ? `<div class="rr-alert ok">${esc(state.lastNotice)}</div>` : ''}

        <nav class="rr-tabs" role="tablist">
          <button type="button" class="rr-tab-btn ${state.activeTab === 'chat' ? 'active' : ''}" data-rr-tab="chat">💬 Discussion ${state.unreadCount > 0 ? `(${state.unreadCount})` : ''}</button>
          <button type="button" class="rr-tab-btn ${state.activeTab === 'shared' ? 'active' : ''}" data-rr-tab="shared">📖 Shared Progress &amp; Polls</button>
          <button type="button" class="rr-tab-btn ${state.activeTab === 'study' ? 'active' : ''}" data-rr-tab="study">🎓 Study Studio Share</button>
          <button type="button" class="rr-tab-btn ${state.activeTab === 'settings' ? 'active' : ''}" data-rr-tab="settings">⚙️ Members &amp; Settings</button>
        </nav>

        <div class="rr-tab-body editorial-card">
          ${state.activeTab === 'chat' ? `
            ${state.pinnedMsg ? `<div class="rr-pinned" id="rr-pinned-banner">📌 <strong>Pinned (${esc(state.pinnedMsg.authorName)}):</strong> ${esc(state.pinnedMsg.text)}</div>` : ''}
            <div class="rr-chat-controls">
              <label><input type="checkbox" id="rr-spoiler-chk" ${state.spoilerShield ? 'checked' : ''} /> Spoiler Shield (Verified Progress: Ch. ${myVerifiedCh + 1})</label>
              <select id="rr-ch-filter" class="rr-input" style="width:auto;">
                <option value="all">All Threads</option>
                ${[1, 2, 3, 4, 5, 10].map((c) => `<option value="${c}" ${state.chapterFilter === String(c) ? 'selected' : ''}>Ch. ${c} Tag</option>`).join('')}
              </select>
              <span style="font-size:0.72rem; opacity:0.72;">Automated spoiler hiding relies on chapter tags and cannot guarantee 100% protection.</span>
            </div>

            <div class="rr-msg-list" id="rr-msg-list">
              ${visibleMsgs.length ? visibleMsgs.map((m) => {
                const isSpoiler = state.spoilerShield && m.spoilerChapter > (myVerifiedCh + 1) && m.uid !== user.uid && !state.revealedMsgIds[m.id];
                const msgReacts = state.reactions[m.id] || {};
                return `
                  <div class="rr-msg-item ${m.uid === user.uid ? 'is-mine' : ''}" data-msg-id="${esc(m.id)}">
                    <div class="rr-msg-meta">
                      <strong>${esc(m.authorName)}</strong>
                      ${m.spoilerChapter ? `<span class="rr-ch-tag">Ch. ${m.spoilerChapter}</span>` : ''}
                      <span>${new Date(m.createdAt || 0).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    ${m.replyTo ? `<div class="rr-reply-quote">↩ ${esc(m.replyTo.authorName)}: ${esc(m.replyTo.preview)}</div>` : ''}
                    ${isSpoiler
                      ? `<div class="rr-spoiler-box"><button type="button" class="btn-secondary btn-sm" data-rr-reveal="${esc(m.id)}">🔒 Concealed (Ch. ${m.spoilerChapter} Spoiler) — Click to Reveal</button></div>`
                      : `<div class="rr-msg-text">${esc(m.text)}</div>`}
                    <div class="rr-msg-actions">
                      ${['👍', '❤️', '💡', '📖'].map((em, idx) => {
                        const key = `e${idx}`;
                        const cnt = msgReacts[key] ? Object.keys(msgReacts[key]).length : 0;
                        return `<button type="button" class="rr-react-btn" data-react-msg="${esc(m.id)}" data-react-key="${key}">${em}${cnt ? ` ${cnt}` : ''}</button>`;
                      }).join('')}
                      <button type="button" class="rr-act-link" data-rr-reply="${esc(m.id)}">Reply</button>
                      <button type="button" class="rr-act-link" data-rr-report="${esc(m.id)}">Report</button>
                      ${isMod ? `<button type="button" class="rr-act-link" data-rr-pin="${esc(m.id)}">Pin</button>` : ''}
                      ${(isMod || m.uid === user.uid) ? `<button type="button" class="rr-act-link" data-rr-del="${esc(m.id)}">Delete</button>` : ''}
                    </div>
                  </div>
                `;
              }).join('') : '<div style="opacity:0.75; font-size:0.84rem; padding:0.75rem 0;">No messages yet. Start the discussion below!</div>'}
            </div>

            ${typingNames.length ? `<div class="rr-typing">${esc(typingNames.join(', '))} typing…</div>` : ''}
            ${state.replyTo ? `<div class="rr-replying-bar">Replying to ${esc(state.replyTo.authorName)} <button type="button" id="rr-cancel-reply">✕</button></div>` : ''}

            <form id="rr-msg-form" class="rr-msg-form">
              <input type="number" id="rr-msg-spoiler-ch" class="rr-input" style="width:92px;" min="0" max="300" placeholder="Ch. tag" title="Tag chapter number for spoiler shield" />
              <input type="text" id="rr-msg-input" class="rr-input" style="flex:1;" maxlength="800" placeholder="Share a thought, question, or quote..." required />
              <button type="submit" class="btn-primary btn-sm" id="rr-msg-send-btn">Send</button>
            </form>
          ` : ''}

          ${state.activeTab === 'shared' ? `
            ${meta.syncEnabled ? `
              <div class="rr-sync-box">
                <span>Group Target Chapter: <strong>Ch. ${(meta.syncChapter || 0) + 1}</strong></span>
                <button type="button" class="btn-primary btn-sm" id="rr-sync-reader-btn">Sync My Reader to Ch. ${(meta.syncChapter || 0) + 1}</button>
              </div>
            ` : ''}
            <h4>Member Reading Progress (${Object.keys(state.members).length})</h4>
            <div class="rr-progress-list">
              ${Object.values(state.members).map((mem) => `
                <div class="rr-prog-row">
                  <span>${esc(mem.displayName)} (${esc(mem.role)}) · Ch. ${(mem.currentChapter || 0) + 1}</span>
                  <div class="ss-bar"><span style="width:${Number(mem.progressPct) || 0}%"></span></div>
                  <strong>${Number(mem.progressPct) || 0}%</strong>
                </div>
              `).join('')}
            </div>

            <h4 style="margin-top:1rem;">Group Polls</h4>
            <form id="rr-poll-form" class="rr-form-split" style="margin-bottom:0.75rem;">
              <input type="text" id="rr-poll-q" class="rr-input" placeholder="Poll question..." required />
              <input type="text" id="rr-poll-opts" class="rr-input" placeholder="Options (comma-separated)..." required />
              <button type="submit" class="btn-primary btn-sm">Create Poll</button>
            </form>
            ${Object.entries(state.polls).map(([pid, p]) => {
              const votes = p.votes || {};
              const totalVotes = Object.keys(votes).length;
              return `
                <div class="rr-poll-card">
                  <strong>${esc(p.question)}</strong> <small>(${totalVotes} vote${totalVotes === 1 ? '' : 's'})</small>
                  <div class="rr-poll-opts">
                    ${(p.options || []).map((opt, idx) => {
                      const cnt = Object.values(votes).filter((v) => v === idx).length;
                      return `<button type="button" class="btn-secondary btn-sm" data-vote-poll="${esc(pid)}" data-vote-idx="${idx}">${esc(opt)} (${cnt})</button>`;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          ` : ''}

          ${state.activeTab === 'study' ? `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.75rem;">
              <div>
                <strong>Collaborative Study Studio Shares</strong>
                <div style="font-size:0.76rem; opacity:0.8;">Share flashcards &amp; quizzes from Phase 10 Study Studio. Private imported books are never distributed.</div>
              </div>
              <button type="button" class="btn-primary btn-sm" id="rr-share-deck-btn">Share My Flashcards</button>
            </div>
            ${Object.entries(state.studyShares).map(([sid, sh]) => `
              <div class="rr-share-card">
                <div><strong>${esc(sh.title)}</strong> · Shared by ${esc(sh.sharedBy)}</div>
                <button type="button" class="btn-secondary btn-sm" data-import-share="${esc(sid)}">Import to My Study Studio</button>
              </div>
            `).join('') || '<p style="font-size:0.82rem; opacity:0.75;">No study decks shared in this room yet.</p>'}
          ` : ''}

          ${state.activeTab === 'settings' ? `
            <h4>Members (${Object.keys(state.members).length})</h4>
            <div class="rr-members-list">
              ${Object.values(state.members).map((mem) => `
                <div class="rr-member-row">
                  <span><strong>${esc(mem.displayName)}</strong> (${esc(mem.role)})</span>
                  <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                    ${isOwner && mem.uid !== user.uid ? `
                      <button type="button" class="btn-secondary btn-sm" data-role-uid="${esc(mem.uid)}" data-role-val="${mem.role === 'moderator' ? 'member' : 'moderator'}">${mem.role === 'moderator' ? 'Demote' : 'Make Moderator'}</button>
                    ` : ''}
                    ${isMod && mem.role !== 'owner' && mem.uid !== user.uid ? `
                      <button type="button" class="btn-secondary btn-sm" data-ban-uid="${esc(mem.uid)}">Remove &amp; Ban</button>
                    ` : ''}
                  </div>
                </div>
              `).join('')}
            </div>

            <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:1rem;">
              ${isOwner ? `<button type="button" class="btn-secondary btn-sm" id="rr-revoke-invite-btn">Revoke &amp; Regenerate Invite Code</button>` : ''}
              ${!isOwner ? `<button type="button" class="btn-secondary btn-sm" id="rr-leave-room-btn">Leave Room Permanently</button>` : ''}
              ${isOwner ? `<button type="button" class="btn-secondary btn-sm" id="rr-delete-room-btn" style="color:var(--coral);">Delete Room</button>` : ''}
            </div>
          ` : ''}
        </div>
      </div>
    `;

    wireRoomEvents(host, user, meta);
    const nextMsgEl = document.getElementById('rr-msg-input');
    const nextSpEl = document.getElementById('rr-msg-spoiler-ch');
    if (nextMsgEl && draftMsg) nextMsgEl.value = draftMsg;
    if (nextSpEl && draftSp) nextSpEl.value = draftSp;
    if (nextMsgEl && wasMsgFocused) {
      nextMsgEl.focus();
      try { nextMsgEl.setSelectionRange(nextMsgEl.value.length, nextMsgEl.value.length); } catch (_) {}
    }
  }

  function wireRoomEvents(host, user, meta) {
    document.getElementById('rr-leave-view-btn')?.addEventListener('click', () => leaveRoomView(false));
    document.getElementById('rr-open-reader-btn')?.addEventListener('click', () => {
      if (meta?.bookId && global.HelixReader) global.HelixReader.openBook(meta.bookId);
    });
    host.querySelectorAll('[data-rr-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.rrTab;
        if (state.activeTab === 'chat') state.unreadCount = 0;
        render();
      });
    });

    document.getElementById('rr-spoiler-chk')?.addEventListener('change', (e) => {
      state.spoilerShield = e.target.checked;
      render();
    });
    document.getElementById('rr-ch-filter')?.addEventListener('change', (e) => {
      state.chapterFilter = e.target.value;
      render();
    });
    document.getElementById('rr-msg-input')?.addEventListener('input', signalTyping);
    document.getElementById('rr-cancel-reply')?.addEventListener('click', () => { state.replyTo = null; render(); });
    document.getElementById('rr-msg-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = document.getElementById('rr-msg-input');
      const sp = document.getElementById('rr-msg-spoiler-ch');
      const text = inp?.value || '';
      const spVal = sp?.value || '';
      if (inp) inp.value = '';
      if (sp) sp.value = '';
      const ok = await sendMessage(text, spVal);
      const curInp = document.getElementById('rr-msg-input');
      const curSp = document.getElementById('rr-msg-spoiler-ch');
      if (!ok) {
        if (curInp && !curInp.value) curInp.value = text;
        if (curSp && !curSp.value) curSp.value = spVal;
      } else {
        if (curInp && curInp.value === text) curInp.value = '';
        if (curSp && curSp.value === spVal) curSp.value = '';
      }
    });

    host.querySelectorAll('[data-rr-reveal]').forEach((b) => {
      b.addEventListener('click', () => { state.revealedMsgIds[b.dataset.rrReveal] = true; render(); });
    });
    host.querySelectorAll('[data-react-msg]').forEach((b) => {
      b.addEventListener('click', () => toggleReaction(b.dataset.reactMsg, b.dataset.reactKey));
    });
    host.querySelectorAll('[data-rr-reply]').forEach((b) => {
      b.addEventListener('click', () => {
        state.replyTo = state.messages.find((m) => m.id === b.dataset.rrReply) || null;
        render();
      });
    });
    host.querySelectorAll('[data-rr-report]').forEach((b) => {
      b.addEventListener('click', () => {
        const msg = state.messages.find((m) => m.id === b.dataset.rrReport);
        if (msg) reportMessage(msg);
      });
    });
    host.querySelectorAll('[data-rr-pin]').forEach((b) => {
      b.addEventListener('click', () => {
        const msg = state.messages.find((m) => m.id === b.dataset.rrPin);
        if (msg) pinMessage(msg);
      });
    });
    host.querySelectorAll('[data-rr-del]').forEach((b) => {
      b.addEventListener('click', () => deleteMessage(b.dataset.rrDel));
    });

    document.getElementById('rr-sync-reader-btn')?.addEventListener('click', async () => {
      if (meta?.bookId && global.HelixReader) {
        await global.HelixReader.openBook(meta.bookId);
        await global.HelixReader.goToChapter(meta.syncChapter || 0);
      }
    });
    document.getElementById('rr-poll-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      await createPoll(document.getElementById('rr-poll-q')?.value, document.getElementById('rr-poll-opts')?.value);
    });
    host.querySelectorAll('[data-vote-poll]').forEach((b) => {
      b.addEventListener('click', () => votePoll(b.dataset.votePoll, b.dataset.voteIdx));
    });
    document.getElementById('rr-share-deck-btn')?.addEventListener('click', shareStudyDeck);
    host.querySelectorAll('[data-import-share]').forEach((b) => {
      b.addEventListener('click', () => importSharedDeck(b.dataset.importShare));
    });
    host.querySelectorAll('[data-role-uid]').forEach((b) => {
      b.addEventListener('click', () => setMemberRole(b.dataset.roleUid, b.dataset.roleVal));
    });
    host.querySelectorAll('[data-ban-uid]').forEach((b) => {
      b.addEventListener('click', () => banMember(b.dataset.banUid));
    });
    document.getElementById('rr-revoke-invite-btn')?.addEventListener('click', revokeInviteCode);
    document.getElementById('rr-leave-room-btn')?.addEventListener('click', () => leaveRoomView(true));
    document.getElementById('rr-delete-room-btn')?.addEventListener('click', deleteRoom);
  }

  async function openPage() {
    if (!document.getElementById('rr-create-form') && !state.activeRoomId) {
      render();
    }
    await loadLobby();
    const clubsCol = document.getElementById('rr-public-clubs-col');
    if (clubsCol && !state.activeRoomId) {
      clubsCol.innerHTML = renderPublicClubsHtml();
      clubsCol.querySelectorAll('[data-rr-join]').forEach((btn) => {
        btn.addEventListener('click', () => joinPublicRoom(btn.dataset.rrJoin));
      });
    } else if (!state.activeRoomId) {
      render();
    }
  }

  global.HelixReadingRooms = {
    openPage,
    render,
    createRoom,
    joinByInviteCode,
    joinPublicRoom,
    enterRoom,
    leaveRoomView,
    sendMessage,
    toggleReaction,
    deleteMessage,
    pinMessage,
    reportMessage,
    setMemberRole,
    banMember,
    revokeInviteCode,
    deleteRoom,
    createPoll,
    votePoll,
    shareStudyDeck,
    importSharedDeck,
    getState: () => ({ ...state, activeListenerCount: activeListeners.length })
  };
})(window);
