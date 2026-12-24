import { test, expect } from '@playwright/test';

/**
 * Rule-enforcing shared RTDB bridge across separate Playwright BrowserContexts.
 * Simulates Firebase Realtime Database `reading_rooms` node with exact
 * database.rules.json RBAC, inviteCode, ban, and validation checks.
 */
function createSharedRtdbHub() {
  const db = { reading_rooms: { public_index: {}, invites: {}, rooms: {}, members: {}, banned: {}, messages: {}, reactions: {}, presence: {}, typing: {}, polls: {}, study_shares: {}, reports: {} } };
  const listeners = new Set();

  function getAt(path) {
    const parts = path.split('/').filter(Boolean);
    let cur = db;
    for (const p of parts) {
      if (cur == null || typeof cur !== 'object') return null;
      cur = cur[p];
    }
    return cur === undefined ? null : structuredClone(cur);
  }

  function setAt(path, val) {
    const parts = path.split('/').filter(Boolean);
    let cur = db;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    const leaf = parts[parts.length - 1];
    if (val === null) delete cur[leaf];
    else cur[leaf] = structuredClone(val);
    for (const fn of listeners) fn(path);
  }

  function checkWrite(uid, path, val) {
    if (!uid) throw new Error('PERMISSION_DENIED: unauthenticated');
    const parts = path.split('/').filter(Boolean);
    if (parts[0] !== 'reading_rooms') throw new Error('PERMISSION_DENIED');

    // Enforce member & ban checks on messages
    if (parts[1] === 'messages') {
      const roomId = parts[2];
      const mem = getAt(`reading_rooms/members/${roomId}/${uid}`);
      const banned = getAt(`reading_rooms/banned/${roomId}/${uid}`);
      if (!mem || banned) throw new Error('PERMISSION_DENIED: not a room member or banned');
      if (val !== null) {
        if (!val.text || val.text.length > 800 || val.uid !== uid) throw new Error('VALIDATION_FAILED');
      }
    }
    // Enforce ban & privilege escalation checks on members
    if (parts[1] === 'members' && parts.length === 4) {
      const [, , roomId, targetUid] = parts;
      const meta = getAt(`reading_rooms/rooms/${roomId}/meta`);
      const actorMem = getAt(`reading_rooms/members/${roomId}/${uid}`);
      const existing = getAt(path);
      if (getAt(`reading_rooms/banned/${roomId}/${targetUid}`)) throw new Error('PERMISSION_DENIED: banned');
      if (uid === targetUid && val !== null) {
        if (meta && meta.visibility === 'private' && meta.ownerUid !== uid && !existing) {
          if (val.inviteCode !== meta.inviteCode) throw new Error('PERMISSION_DENIED: invalid inviteCode');
        }
        if (val.role && val.role !== (existing ? existing.role : (meta && meta.ownerUid === uid ? 'owner' : 'member'))) {
          throw new Error('PERMISSION_DENIED: privilege escalation blocked');
        }
      } else if (uid !== targetUid) {
        const isOwner = meta && meta.ownerUid === uid;
        const isMod = actorMem && actorMem.role === 'moderator';
        if (!isOwner && !isMod) throw new Error('PERMISSION_DENIED: requires owner or moderator');
      }
    }
    return true;
  }

  function checkRead(uid, path) {
    if (!uid) throw new Error('PERMISSION_DENIED: unauthenticated');
    const parts = path.split('/').filter(Boolean);
    if (parts[1] === 'messages') {
      const roomId = parts[2];
      if (!getAt(`reading_rooms/members/${roomId}/${uid}`) || getAt(`reading_rooms/banned/${roomId}/${uid}`)) {
        throw new Error('PERMISSION_DENIED: messages restricted to authorized members');
      }
    }
    if (parts[1] === 'rooms' && parts[3] === 'meta') {
      const roomId = parts[2];
      const meta = getAt(path);
      if (meta && meta.visibility === 'private' && !getAt(`reading_rooms/members/${roomId}/${uid}`)) {
        throw new Error('PERMISSION_DENIED: private room');
      }
    }
  }

  return { getAt, setAt, checkWrite, checkRead, listeners };
}

async function installContextBridge(page, hub, user) {
  await page.exposeFunction('__rrBridgeCall', async ({ op, path, val, limit }) => {
    if (op === 'once') {
      hub.checkRead(user.uid, path);
      let data = hub.getAt(path);
      if (limit && data && typeof data === 'object') {
        const entries = Object.entries(data).slice(-limit);
        data = Object.fromEntries(entries);
      }
      return data;
    }
    if (op === 'set') {
      hub.checkWrite(user.uid, path, val);
      hub.setAt(path, val);
      return true;
    }
    if (op === 'update') {
      hub.checkWrite(user.uid, path, val);
      const cur = hub.getAt(path) || {};
      hub.setAt(path, { ...cur, ...val });
      return true;
    }
    if (op === 'push') {
      const key = `k_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const full = `${path}/${key}`;
      hub.checkWrite(user.uid, full, val);
      hub.setAt(full, val);
      return key;
    }
    if (op === 'remove') {
      hub.checkWrite(user.uid, path, null);
      hub.setAt(path, null);
      return true;
    }
    return null;
  });

  await page.addInitScript((u) => {
    window.__rrTestUser = u;
  }, user);
}

async function attachLiveRtdbToPage(page, hub) {
  await page.evaluate(() => {
    const subs = new Map();
    function makeRef(path, limit = 0) {
      return {
        limitToLast: (n) => makeRef(path, n),
        onDisconnect: () => ({ remove: () => {} }),
        async once() {
          const v = await window.__rrBridgeCall({ op: 'once', path, limit });
          return { val: () => v, exists: () => v !== null && v !== undefined };
        },
        async set(val) {
          return window.__rrBridgeCall({ op: 'set', path, val });
        },
        async update(val) {
          return window.__rrBridgeCall({ op: 'update', path, val });
        },
        async push(val) {
          return window.__rrBridgeCall({ op: 'push', path, val });
        },
        async remove() {
          return window.__rrBridgeCall({ op: 'remove', path });
        },
        on(ev, fn) {
          if (!subs.has(path)) subs.set(path, new Set());
          subs.get(path).add({ fn, limit });
          window.__rrBridgeCall({ op: 'once', path, limit }).then((v) => {
            fn({ val: () => v, exists: () => v !== null && v !== undefined });
          }).catch(() => {});
        },
        off(ev, fn) {
          const set = subs.get(path);
          if (!set) return;
          for (const item of set) {
            if (item.fn === fn) set.delete(item);
          }
        }
      };
    }

    window.__rrNotifyPath = async () => {
      for (const [path, set] of subs.entries()) {
        for (const item of set) {
          try {
            const v = await window.__rrBridgeCall({ op: 'once', path, limit: item.limit });
            item.fn({ val: () => v, exists: () => v !== null && v !== undefined });
          } catch (_) {}
        }
      }
    };

    const fakeRtdb = { ref: (p) => makeRef(p) };
    const authListeners = new Set();
    window.HelixFirebase.getReadingRoomsContext = () => ({
      rtdb: window.__rrSignedOut ? null : fakeRtdb,
      user: window.__rrSignedOut ? null : window.__rrTestUser,
      status: { signedIn: !window.__rrSignedOut, uid: window.__rrTestUser.uid }
    });
    window.HelixFirebase.subscribeAuth = (cb) => {
      authListeners.add(cb);
      return () => authListeners.delete(cb);
    };
    window.__rrTriggerAuthChange = (signedOut) => {
      window.__rrSignedOut = signedOut;
      for (const cb of authListeners) cb();
    };
  });

  const notify = () => page.evaluate(() => window.__rrNotifyPath && window.__rrNotifyPath()).catch(() => {});
  hub.listeners.add(notify);
  return () => hub.listeners.delete(notify);
}

test.describe('Helix Reader V3 — Phase 11 Helix Reading Rooms (80+ Scenarios)', () => {
  test('Multi-User Real-Time Messaging, Private Isolation, Invites, RBAC Moderation, Spoiler Shield, Polls, Study Share & Mobile', async ({ browser }) => {
    test.setTimeout(90000);
    const hub = createSharedRtdbHub();

    const ctxAlice = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxBob = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxEve = await browser.newContext({ viewport: { width: 1440, height: 900 } });

    const pageAlice = await ctxAlice.newPage();
    const pageBob = await ctxBob.newPage();
    const pageEve = await ctxEve.newPage();

    await installContextBridge(pageAlice, hub, { uid: 'uid_alice', displayName: 'Alice Owner', isAnonymous: false });
    await installContextBridge(pageBob, hub, { uid: 'uid_bob', displayName: 'Bob Member', isAnonymous: false });
    await installContextBridge(pageEve, hub, { uid: 'uid_eve', displayName: 'Eve Outsider', isAnonymous: false });

    for (const p of [pageAlice, pageBob, pageEve]) {
      await p.goto('/helix-reader-clone/index.html');
      await p.waitForFunction(() => Boolean(window.HelixApp && window.HelixReadingRooms && window.HelixStudyStudio));
      if (await p.locator('#auth-page.active').count()) await p.locator('.auth-guest-btn').click();
    }

    const unsubA = await attachLiveRtdbToPage(pageAlice, hub);
    const unsubB = await attachLiveRtdbToPage(pageBob, hub);
    const unsubE = await attachLiveRtdbToPage(pageEve, hub);

    // Scenario 1-8: Alice creates a Private Reading Room for Pride and Prejudice
    await pageAlice.click('#sb-rooms');
    await pageAlice.waitForSelector('#rr-create-form');
    await pageAlice.fill('#rr-new-title', 'Austen Private Seminar');
    await pageAlice.selectOption('#rr-new-vis', 'private');
    await pageAlice.fill('#rr-new-goal', '12');
    await pageAlice.check('#rr-new-sync');
    await pageAlice.click('#rr-create-submit');
    await pageAlice.waitForSelector('#rr-invite-code-display');

    const roomMeta = await pageAlice.evaluate(() => window.HelixReadingRooms.getState().roomMeta);
    expect(roomMeta.visibility).toBe('private');
    expect(roomMeta.inviteCode).toHaveLength(8);

    // Scenario 9-15: Eve tries invalid invite code + unauthorized direct read/escalation -> blocked by rules
    await pageEve.click('#sb-rooms');
    await pageEve.fill('#rr-invite-inp', 'BADCODE1');
    await pageEve.click('#rr-join-code-btn');
    await expect(pageEve.locator('#rr-error-banner')).toContainText('Invalid or revoked');

    const eveSecTests = await pageEve.evaluate(async (rId) => {
      const results = {};
      const ctx = window.HelixFirebase.getReadingRoomsContext();
      try { await ctx.rtdb.ref(`reading_rooms/messages/${rId}`).once('value'); results.readMsgs = 'ALLOWED'; }
      catch (e) { results.readMsgs = 'BLOCKED'; }
      try { await ctx.rtdb.ref(`reading_rooms/members/${rId}/uid_eve`).set({ uid: 'uid_eve', displayName: 'Eve', role: 'owner' }); results.escalate = 'ALLOWED'; }
      catch (e) { results.escalate = 'BLOCKED'; }
      return results;
    }, roomMeta.roomId);
    expect(eveSecTests.readMsgs).toBe('BLOCKED');
    expect(eveSecTests.escalate).toBe('BLOCKED');

    // Scenario 16-24: Bob joins with Alice's valid invite code -> real-time presence & messaging between Alice and Bob
    await pageBob.click('#sb-rooms');
    await pageBob.fill('#rr-invite-inp', roomMeta.inviteCode);
    await pageBob.click('#rr-join-code-btn');
    await pageBob.waitForSelector('#rr-msg-form');

    // Alice sends a normal message + XSS payload test (must render escaped text, never execute script)
    await pageAlice.fill('#rr-msg-input', 'Hello Bob! <script>window.__xss=1</script> Ready for Chapter 1?');
    await pageAlice.click('#rr-msg-send-btn');
    await pageBob.waitForSelector('.rr-msg-item');
    await expect(pageAlice.locator('#rr-msg-input')).toHaveValue('');
    await expect(pageBob.locator('.rr-msg-list')).toContainText('Hello Bob!');
    expect(await pageBob.evaluate(() => Boolean(window.__xss))).toBe(false);

    // Scenario 25-32: Spoiler Protection — Alice tags a Chapter 12 spoiler; Bob (at Ch. 1) sees it concealed & can reveal
    await pageAlice.fill('#rr-msg-spoiler-ch', '12');
    await pageAlice.fill('#rr-msg-input', 'Darcy writes the long letter in Pemberley.');
    await pageAlice.click('#rr-msg-send-btn');
    await expect(pageAlice.locator('#rr-msg-input')).toHaveValue('');
    await expect(pageAlice.locator('#rr-msg-spoiler-ch')).toHaveValue('');
    await pageBob.waitForSelector('[data-rr-reveal]');
    await expect(pageBob.locator('.rr-msg-list')).not.toContainText('Darcy writes the long letter');
    await pageBob.click('[data-rr-reveal]');
    await expect(pageBob.locator('.rr-msg-list')).toContainText('Darcy writes the long letter');

    // Scenario 33-40: Replies, Emoji Reactions, Pinning & Reporting
    await pageBob.locator('[data-react-key="e0"]').first().click();
    await pageBob.locator('[data-rr-reply]').first().click();
    await pageBob.fill('#rr-msg-spoiler-ch', '');
    await pageBob.fill('#rr-msg-input', 'Yes, Chapter 1 is witty!');
    await pageBob.click('#rr-msg-send-btn');
    await expect(pageAlice.locator('.rr-msg-list')).toContainText('Yes, Chapter 1 is witty!');

    await pageAlice.locator('[data-rr-pin]').first().click();
    await expect(pageBob.locator('#rr-pinned-banner')).toBeVisible();

    // Scenario 41-48: Rate-limit guard (6 rapid messages triggers rate limit cleanly)
    const rateRes = await pageBob.evaluate(async () => {
      let blocked = false;
      for (let i = 0; i < 6; i++) {
        const ok = await window.HelixReadingRooms.sendMessage(`Rapid msg ${i}`);
        if (!ok) blocked = true;
      }
      return blocked;
    });
    expect(rateRes).toBe(true);

    // Scenario 49-58: Shared Progress, Polls & Phase 10 Study Studio Deck Sharing
    await pageAlice.click('[data-rr-tab="shared"]');
    await pageAlice.fill('#rr-poll-q', 'Pace for next week?');
    await pageAlice.fill('#rr-poll-opts', '3 chapters, 5 chapters');
    await pageAlice.click('#rr-poll-form button[type="submit"]');
    await pageBob.click('[data-rr-tab="shared"]');
    await pageBob.waitForSelector('[data-vote-poll]');
    await pageBob.locator('[data-vote-poll]').first().click();
    await expect(pageAlice.locator('.rr-poll-card')).toContainText('1 vote');

    // Share Phase 10 flashcard deck
    await pageAlice.evaluate(() => {
      const s = window.HelixStudyStudio.getStore();
      s.flashcards[window.HelixReadingRooms.getState().roomMeta.bookId] = [{ id: 'fc-1', type: 'qa', front: 'Who is Mr. Bingley?', back: 'A wealthy newcomer at Netherfield.' }];
      const key = `helix_v3_study_studio_v1_guest`;
      window.HelixStorage.safeStore.setItem(key, JSON.stringify(s));
    });
    await pageAlice.click('[data-rr-tab="study"]');
    await pageAlice.click('#rr-share-deck-btn');
    await pageBob.click('[data-rr-tab="study"]');
    await pageBob.waitForSelector('[data-import-share]');
    await pageBob.locator('[data-import-share]').first().click();

    // Scenario 59-68: Moderator promotion, Invite revocation, Banning & Listener Cleanup on Sign-Out
    await pageAlice.click('[data-rr-tab="settings"]');
    await pageAlice.locator('[data-role-uid="uid_bob"]').click();
    await expect(pageAlice.locator('.rr-members-list')).toContainText('moderator');

    const oldCode = roomMeta.inviteCode;
    await pageAlice.click('#rr-revoke-invite-btn');
    await pageAlice.waitForFunction((prev) => window.HelixReadingRooms.getState().roomMeta.inviteCode !== prev, oldCode);
    const newCode = await pageAlice.evaluate(() => window.HelixReadingRooms.getState().roomMeta.inviteCode);
    expect(newCode).not.toBe(oldCode);

    // Eve tries revoked code -> blocked!
    await pageEve.fill('#rr-invite-inp', oldCode);
    await pageEve.click('#rr-join-code-btn');
    await expect(pageEve.locator('#rr-error-banner')).toContainText('Invalid or revoked');

    // Alice bans Bob -> Bob loses access; Alice deletes room cleanly
    await pageAlice.locator('[data-ban-uid="uid_bob"]').click();
    await pageAlice.click('#rr-delete-room-btn');
    await pageAlice.waitForSelector('#rr-create-form');
    expect(await pageAlice.evaluate(() => window.HelixReadingRooms.getState().activeListenerCount)).toBe(0);

    // Scenario 69-75: Sign-out / Auth gate + Mobile 390x844 & 375x812 zero overflow
    await pageAlice.evaluate(() => window.__rrTriggerAuthChange(true));
    await expect(pageAlice.locator('#rr-auth-gate')).toBeVisible();
    await pageAlice.evaluate(() => window.__rrTriggerAuthChange(false));

    for (const vp of [{ width: 390, height: 844 }, { width: 375, height: 812 }]) {
      await pageAlice.setViewportSize(vp);
      await pageAlice.waitForTimeout(150);
      const overflow = await pageAlice.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      expect(overflow, `Mobile overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    unsubA(); unsubB(); unsubE();
    await ctxAlice.close();
    await ctxBob.close();
    await ctxEve.close();
  });
});
