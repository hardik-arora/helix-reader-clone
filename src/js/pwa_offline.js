/* ==========================================================================
   Helix Reader — Phase 13: Progressive Web App & Advanced Offline Engine
   Handles:
   1. Cross-platform PWA installation & honest platform guidance
   2. Download Manager (queue, progress, pause/resume, cancel, retry, quota, search, delete)
   3. Multi-tier offline capability matrix & connectivity banner
   4. Per-user isolated, conflict-safe offline sync queue & reconnection recovery
   5. Safe Service Worker update notifications (preserving IndexedDB & active reading)
   ========================================================================== */
(function (global) {
  'use strict';

  const SYNC_QUEUE_PREFIX = 'helix_pwa_sync_queue_v1_';
  const DOWNLOAD_META_PREFIX = 'helix_pwa_dl_meta_v1_';

  const state = {
    deferredPrompt: null,
    isInstalled: false,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    swRegistration: null,
    waitingWorker: null,
    updateAvailable: false,
    downloadQueue: new Map(), // bookId -> { id, title, author, format, status, percent, loadedBytes, totalBytes, estimatedBytes, error, abortCtrl }
    downloadSearchQuery: '',
    quotaInfo: { usage: 0, quota: 0, percent: 0, warning: false },
    syncInFlight: false,
    lastSyncAt: null,
    initialized: false
  };

  function esc(str) {
    if (global.HelixSecurity && typeof global.HelixSecurity.escapeHtml === 'function') {
      return global.HelixSecurity.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getUserScopeKey() {
    const fbUser = global.HelixFirebase && global.HelixFirebase.getCurrentUser ? global.HelixFirebase.getCurrentUser() : null;
    if (fbUser && fbUser.uid) return `uid_${fbUser.uid}`;
    const cur = (global.HelixApp && global.HelixApp.currentUser) || 'Guest Reader';
    return `local_${String(cur).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}`;
  }

  function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function detectStandalone() {
    try {
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.navigator && window.navigator.standalone === true) return true;
    } catch (_) {}
    return false;
  }

  function getPlatformGuide() {
    const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '').toLowerCase();
    const isIOS = /iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
    const isAndroid = /android/.test(ua);
    const isWindows = /windows/.test(ua);
    const isMac = /macintosh|mac os x/.test(ua) && !isIOS;
    const isLinux = /linux/.test(ua) && !isAndroid;
    const canNativePrompt = Boolean(state.deferredPrompt);

    let platform = 'Desktop Browser';
    let instructions = 'Use your browser menu to install Helix Reader as a standalone web app if supported.';
    if (isIOS) {
      platform = 'iOS / iPadOS (Safari)';
      instructions = 'Tap the Share button in Safari, then choose "Add to Home Screen" to install Helix Reader.';
    } else if (isAndroid) {
      platform = 'Android';
      instructions = canNativePrompt
        ? 'Tap "Install Helix Reader" below or choose "Install app" from your browser menu.'
        : 'Open your browser menu (⋮) and tap "Install app" or "Add to Home screen".';
    } else if (isWindows) {
      platform = 'Windows';
      instructions = canNativePrompt
        ? 'Click "Install Helix Reader" below or click the install icon in the address bar (Edge / Chrome).'
        : 'Open Edge or Chrome and click the Install App icon in the address bar (app-store listing is not required).';
    } else if (isMac) {
      platform = 'macOS';
      instructions = canNativePrompt
        ? 'Click "Install Helix Reader" below or use Chrome/Edge address-bar install.'
        : 'In Safari 17+, choose File → Add to Dock; in Chrome/Edge, click the Install icon in the address bar.';
    } else if (isLinux) {
      platform = 'Linux';
      instructions = canNativePrompt
        ? 'Click "Install Helix Reader" below to create a standalone desktop launcher.'
        : 'Use Chromium, Chrome, or Edge and select "Install Helix Reader" from the address bar or menu.';
    }

    return {
      platform,
      isIOS,
      isAndroid,
      isWindows,
      isMac,
      isLinux,
      isInstalled: state.isInstalled || detectStandalone(),
      canNativePrompt,
      instructions
    };
  }

  async function promptInstall() {
    if (state.deferredPrompt) {
      const evt = state.deferredPrompt;
      state.deferredPrompt = null;
      try {
        await evt.prompt();
        const choice = await evt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          state.isInstalled = true;
        }
        renderSettingsPanel();
        return { ok: true, outcome: choice ? choice.outcome : 'dismissed' };
      } catch (err) {
        renderSettingsPanel();
        return { ok: false, error: err && err.message ? err.message : 'Install prompt failed' };
      }
    }
    const guide = getPlatformGuide();
    if (global.HelixApp && typeof global.HelixApp.showNotification === 'function') {
      global.HelixApp.showNotification(`${guide.platform}: ${guide.instructions}`, 'info');
    }
    renderSettingsPanel();
    return { ok: false, reason: 'native_prompt_unavailable', guide };
  }

  // ── Storage Quota & Offline Completeness ──
  async function refreshStorageQuota() {
    let usage = 0;
    let quota = 0;
    try {
      if (navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usage = Number(est.usage || 0);
        quota = Number(est.quota || 0);
      }
    } catch (_) {}
    const percent = quota > 0 ? Math.min(100, Math.round((usage / quota) * 100)) : 0;
    state.quotaInfo = {
      usage,
      quota,
      percent,
      warning: quota > 0 && percent >= 80
    };
    return state.quotaInfo;
  }

  function estimateBookSizeBytes(book) {
    if (!book) return 0;
    if (Number(book.fileSizeBytes || 0) > 0) return Number(book.fileSizeBytes);
    const pages = Number(book.pages || 240);
    return Math.max(48 * 1024, pages * 1800);
  }

  async function isBookCompleteOffline(bookId) {
    if (!bookId || !global.HelixStorage) return false;
    try {
      const rec = await global.HelixStorage.getBookText(bookId);
      if (rec && rec.isFullText !== false && Array.isArray(rec.chapters) && rec.chapters.length > 0) {
        const nonEmpty = rec.chapters.some((c) => Array.isArray(c.paragraphs) && c.paragraphs.join('').trim().length > 40);
        if (nonEmpty) return true;
      }
      const fileRec = await global.HelixStorage.getBookFile(bookId);
      if (fileRec && fileRec.arrayBuffer && fileRec.arrayBuffer.byteLength > 0) return true;
    } catch (_) {}
    return false;
  }

  function getDownloadMetaMap() {
    try {
      const raw = global.HelixStorage && global.HelixStorage.safeStore
        ? global.HelixStorage.safeStore.getItem(DOWNLOAD_META_PREFIX + getUserScopeKey())
        : localStorage.getItem(DOWNLOAD_META_PREFIX + getUserScopeKey());
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveDownloadMetaMap(map) {
    try {
      const val = JSON.stringify(map || {});
      if (global.HelixStorage && global.HelixStorage.safeStore) {
        global.HelixStorage.safeStore.setItem(DOWNLOAD_META_PREFIX + getUserScopeKey(), val);
      } else {
        localStorage.setItem(DOWNLOAD_META_PREFIX + getUserScopeKey(), val);
      }
    } catch (_) {}
  }

  // ── Download Queue & Lifecycle ──
  async function queueDownload(bookOrId) {
    const book = typeof bookOrId === 'string'
      ? (global.HelixApp && global.HelixApp.findBookById ? global.HelixApp.findBookById(bookOrId) : null)
      : bookOrId;
    if (!book || !book.id) return { ok: false, reason: 'not_found' };
    if (!book.public_domain && !book.isCustom) {
      return { ok: false, reason: 'restricted', message: 'Only public-domain or personal imported books can be downloaded offline.' };
    }

    const existing = state.downloadQueue.get(book.id);
    if (existing && (existing.status === 'queued' || existing.status === 'downloading')) {
      return { ok: false, reason: 'duplicate_in_queue', item: existing };
    }
    if (await isBookCompleteOffline(book.id)) {
      return { ok: false, reason: 'already_downloaded' };
    }

    await refreshStorageQuota();
    if (state.quotaInfo.quota > 0 && state.quotaInfo.percent >= 96) {
      return { ok: false, reason: 'quota_exceeded', message: 'Device storage is nearly full. Delete old offline books first.' };
    }

    const entry = {
      id: book.id,
      title: book.title || 'Untitled',
      author: book.author || 'Unknown',
      format: book.format || (book.isCustom ? 'Imported' : 'Full Text'),
      status: 'queued',
      percent: existing && existing.status === 'paused' ? existing.percent : 0,
      loadedBytes: 0,
      totalBytes: 0,
      estimatedBytes: estimateBookSizeBytes(book),
      error: null,
      abortCtrl: null,
      updatedAt: Date.now()
    };
    state.downloadQueue.set(book.id, entry);
    renderDownloadsPanel();
    return processNextDownload(book);
  }

  async function processNextDownload(bookObj) {
    const entry = state.downloadQueue.get(bookObj.id);
    if (!entry) return { ok: false, reason: 'missing' };

    const ctrl = new AbortController();
    entry.abortCtrl = ctrl;
    entry.status = 'downloading';
    entry.error = null;
    renderDownloadsPanel();

    try {
      if (!global.HelixAPI || typeof global.HelixAPI.downloadBookOffline !== 'function') {
        throw new Error('Offline download service unavailable');
      }
      const res = await global.HelixAPI.downloadBookOffline(
        bookObj,
        (prog) => {
          if (!prog) return;
          entry.loadedBytes = Number(prog.loadedBytes || 0);
          entry.totalBytes = Number(prog.totalBytes || 0);
          if (typeof prog.percent === 'number') entry.percent = Math.max(entry.percent, Math.min(99, prog.percent));
          renderDownloadsPanel();
        },
        ctrl.signal
      );

      if (ctrl.signal.aborted) {
        if (entry.status !== 'paused' && entry.status !== 'cancelled') {
          entry.status = 'cancelled';
        }
        renderDownloadsPanel();
        return { ok: false, reason: entry.status };
      }

      if (!res || !res.ok) {
        entry.status = 'failed';
        entry.error = (res && res.message) || 'Download failed';
        renderDownloadsPanel();
        return { ok: false, reason: (res && res.reason) || 'failed', message: entry.error };
      }

      const verified = await isBookCompleteOffline(bookObj.id);
      if (!verified) {
        entry.status = 'failed';
        entry.error = 'Downloaded content was incomplete and not marked offline-ready.';
        renderDownloadsPanel();
        return { ok: false, reason: 'incomplete' };
      }

      entry.status = 'completed';
      entry.percent = 100;
      entry.abortCtrl = null;
      const meta = getDownloadMetaMap();
      meta[bookObj.id] = {
        id: bookObj.id,
        title: entry.title,
        author: entry.author,
        format: entry.format,
        complete: true,
        downloadedAt: Date.now(),
        sizeBytes: entry.estimatedBytes
      };
      saveDownloadMetaMap(meta);
      await refreshStorageQuota();
      renderDownloadsPanel();
      if (global.HelixApp && typeof global.HelixApp.renderLibraryPage === 'function' && global.HelixApp.currentPage === 'library') {
        global.HelixApp.renderLibraryPage();
      }
      return { ok: true, id: bookObj.id };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        if (entry.status !== 'paused') entry.status = 'cancelled';
        renderDownloadsPanel();
        return { ok: false, reason: entry.status };
      }
      entry.status = 'failed';
      entry.error = (err && err.message) || 'Network interruption';
      renderDownloadsPanel();
      return { ok: false, reason: 'failed', message: entry.error };
    }
  }

  function pauseDownload(bookId) {
    const entry = state.downloadQueue.get(bookId);
    if (!entry || entry.status !== 'downloading') return false;
    entry.status = 'paused';
    if (entry.abortCtrl) {
      try { entry.abortCtrl.abort(); } catch (_) {}
    }
    renderDownloadsPanel();
    return true;
  }

  async function resumeDownload(bookId) {
    const entry = state.downloadQueue.get(bookId);
    if (!entry || (entry.status !== 'paused' && entry.status !== 'failed')) return { ok: false };
    const book = global.HelixApp && global.HelixApp.findBookById ? global.HelixApp.findBookById(bookId) : null;
    if (!book) return { ok: false, reason: 'not_found' };
    return processNextDownload(book);
  }

  function cancelDownload(bookId) {
    const entry = state.downloadQueue.get(bookId);
    if (!entry) return false;
    entry.status = 'cancelled';
    if (entry.abortCtrl) {
      try { entry.abortCtrl.abort(); } catch (_) {}
    }
    state.downloadQueue.delete(bookId);
    renderDownloadsPanel();
    return true;
  }

  async function removeDownloadedBook(bookId) {
    if (!bookId || !global.HelixStorage) return false;
    try {
      await global.HelixStorage.deleteBookText(bookId);
      const meta = getDownloadMetaMap();
      delete meta[bookId];
      saveDownloadMetaMap(meta);
      state.downloadQueue.delete(bookId);
      if (global.HelixApp && global.HelixApp.state && Array.isArray(global.HelixApp.state.downloadedBooks)) {
        global.HelixApp.state.downloadedBooks = global.HelixApp.state.downloadedBooks.filter((id) => id !== bookId);
        global.HelixApp.saveCurrentState();
      }
      await refreshStorageQuota();
      renderDownloadsPanel();
      if (global.HelixApp && typeof global.HelixApp.renderLibraryPage === 'function' && global.HelixApp.currentPage === 'library') {
        global.HelixApp.renderLibraryPage();
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  // ── Per-User Isolated Conflict-Safe Sync Queue ──
  function loadSyncQueue() {
    const key = SYNC_QUEUE_PREFIX + getUserScopeKey();
    try {
      const raw = global.HelixStorage && global.HelixStorage.safeStore
        ? global.HelixStorage.safeStore.getItem(key)
        : localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveSyncQueue(items) {
    const key = SYNC_QUEUE_PREFIX + getUserScopeKey();
    try {
      const val = JSON.stringify((items || []).slice(-250));
      if (global.HelixStorage && global.HelixStorage.safeStore) {
        global.HelixStorage.safeStore.setItem(key, val);
      } else {
        localStorage.setItem(key, val);
      }
    } catch (_) {}
  }

  function enqueueSyncMutation(mutation) {
    if (!mutation || !mutation.type) return [];
    const uid = getUserScopeKey();
    const dedupeKey = `${mutation.type}:${mutation.entityId || mutation.bookId || 'global'}`;
    const queue = loadSyncQueue().filter((m) => m.dedupeKey !== dedupeKey);
    queue.push({
      dedupeKey,
      uid,
      type: mutation.type,
      bookId: mutation.bookId || null,
      entityId: mutation.entityId || null,
      payload: mutation.payload || {},
      updatedAt: Number(mutation.updatedAt || Date.now())
    });
    saveSyncQueue(queue);
    renderSettingsPanel();
    return queue;
  }

  function mergeConflictSafeRecord(localRec, remoteRec) {
    if (!remoteRec) return localRec;
    if (!localRec) return remoteRec;
    const localTs = Number(localRec.updatedAt || localRec.lastUpdated || 0);
    const remoteTs = Number(remoteRec.updatedAt || remoteRec.lastUpdated || 0);
    return remoteTs > localTs ? { ...localRec, ...remoteRec } : { ...remoteRec, ...localRec };
  }

  async function flushSyncQueue() {
    if (state.syncInFlight || !state.isOnline) return { ok: false, reason: state.isOnline ? 'busy' : 'offline' };
    const queue = loadSyncQueue();
    if (!queue.length) return { ok: true, flushed: 0 };

    const fbUser = global.HelixFirebase && global.HelixFirebase.getCurrentUser ? global.HelixFirebase.getCurrentUser() : null;
    if (!fbUser || !fbUser.uid) {
      return { ok: false, reason: 'auth_required', pending: queue.length };
    }

    state.syncInFlight = true;
    try {
      const app = global.HelixApp;
      if (app && global.HelixFirebase && typeof global.HelixFirebase.syncStateToCloud === 'function') {
        await global.HelixFirebase.syncStateToCloud(app.state);
      }
      saveSyncQueue([]);
      state.lastSyncAt = Date.now();
      renderSettingsPanel();
      return { ok: true, flushed: queue.length };
    } catch (err) {
      return { ok: false, reason: 'sync_error', error: err && err.message ? err.message : 'Sync failed', pending: queue.length };
    } finally {
      state.syncInFlight = false;
    }
  }

  // ── Offline Capability Matrix ──
  function getOfflineCapabilities() {
    return {
      isOnline: state.isOnline,
      offlineReady: [
        'Downloaded & bundled books (EPUB, PDF, HTML, TXT)',
        'Reading progress, bookmarks & highlights',
        'Semantic Smart Search (cached & local books)',
        'AI Reading Companion (local extractive mode)',
        'Spoiler-Free Recaps, Character Universe & Story Timelines',
        'Cached Translations (IndexedDB)',
        'Downloaded Immersive Environments & Browser TTS',
        'Personal 3D Library, AI Study Studio & Local Recommendations'
      ],
      requiresInternet: [
        'Live remote catalogue search (Open Library, Internet Archive, Gutendex)',
        'Cloud profile synchronization (queued safely until reconnect)',
        'Collaborative Reading Rooms (live messaging & presence)',
        'Live telemetry & Developer Observatory',
        'Online translation API & LibriVox streaming'
      ]
    };
  }

  // ── Safe Service Worker Update System ──
  function isSafeToReload() {
    const readerOpen = Boolean(document.getElementById('reader-page')?.classList.contains('active'));
    const activeDownloads = Array.from(state.downloadQueue.values()).some((d) => d.status === 'downloading');
    return !readerOpen && !activeDownloads;
  }

  function applyWaitingUpdate() {
    if (!state.waitingWorker) return false;
    try {
      state.waitingWorker.postMessage({ type: 'HELIX_SKIP_WAITING' });
      return true;
    } catch (_) {
      return false;
    }
  }

  function bindServiceWorkerUpdates(reg) {
    if (!reg) return;
    state.swRegistration = reg;
    if (reg.waiting) {
      state.waitingWorker = reg.waiting;
      state.updateAvailable = true;
      renderUpdateBanner();
    }
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker && navigator.serviceWorker.controller) {
          state.waitingWorker = nw;
          state.updateAvailable = true;
          renderUpdateBanner();
        }
      });
    });
    if (navigator.serviceWorker && !navigator.serviceWorker._helixControllerHooked) {
      navigator.serviceWorker._helixControllerHooked = true;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (state.updateAvailable && isSafeToReload()) {
          window.location.reload();
        }
      });
    }
  }

  // ── UI Rendering ──
  function renderConnectivityBanner() {
    let banner = document.getElementById('pwa-offline-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'pwa-offline-banner';
      banner.className = 'pwa-status-banner';
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');
      document.body.appendChild(banner);
    }
    if (state.isOnline) {
      banner.style.display = 'none';
      banner.innerHTML = '';
    } else {
      const pending = loadSyncQueue().length;
      banner.style.display = 'flex';
      banner.innerHTML = `
        <span>📴 <strong>Offline Mode</strong> · Bundled &amp; downloaded books remain readable.${pending ? ` (${pending} change${pending === 1 ? '' : 's'} queued for sync)` : ''}</span>
        <button type="button" class="btn-secondary btn-sm" onclick="HelixApp.navigate('library'); HelixApp.switchLibTab('downloaded');">Offline Library</button>
      `;
    }
  }

  function renderUpdateBanner() {
    let banner = document.getElementById('pwa-update-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'pwa-update-banner';
      banner.className = 'pwa-update-banner';
      banner.setAttribute('role', 'alert');
      document.body.appendChild(banner);
    }
    if (!state.updateAvailable) {
      banner.style.display = 'none';
      banner.innerHTML = '';
      return;
    }
    const safeNow = isSafeToReload();
    banner.style.display = 'flex';
    banner.innerHTML = `
      <span>✨ <strong>Update Ready</strong> — A newer version of Helix Reader is cached. Offline books &amp; notes stay preserved.</span>
      <div style="display:flex; gap:0.45rem;">
        <button type="button" class="btn-primary btn-sm" id="pwa-apply-update-btn">${safeNow ? 'Update &amp; Reload' : 'Apply When Idle'}</button>
        <button type="button" class="btn-secondary btn-sm" id="pwa-dismiss-update-btn">Later</button>
      </div>
    `;
    document.getElementById('pwa-apply-update-btn')?.addEventListener('click', () => {
      if (!isSafeToReload()) {
        if (global.HelixApp) global.HelixApp.showNotification('Finish active reading or downloads before reloading.', 'info');
        return;
      }
      applyWaitingUpdate();
    });
    document.getElementById('pwa-dismiss-update-btn')?.addEventListener('click', () => {
      banner.style.display = 'none';
    });
  }

  async function renderDownloadsPanel() {
    const mount = document.getElementById('pwa-downloads-mount');
    if (!mount) return;
    await refreshStorageQuota();
    const stats = global.HelixStorage && global.HelixStorage.getOfflineStorageStats
      ? await global.HelixStorage.getOfflineStorageStats()
      : { count: 0, records: [], totalChars: 0 };

    const q = state.downloadSearchQuery.trim().toLowerCase();
    const activeQueue = Array.from(state.downloadQueue.values()).filter((d) => d.status !== 'completed');
    const verifiedRecords = [];
    for (const rec of (stats.records || [])) {
      const complete = await isBookCompleteOffline(rec.id);
      if (!complete) continue;
      const fullRec = await global.HelixStorage.getBookText(rec.id);
      const book = global.HelixApp && global.HelixApp.findBookById ? global.HelixApp.findBookById(rec.id) : null;
      const title = (book && book.title) || rec.title || rec.id;
      const author = (book && book.author) || 'Public Domain / Local';
      if (q && !`${title} ${author} ${rec.id}`.toLowerCase().includes(q)) continue;
      const chaptersCount = fullRec && Array.isArray(fullRec.chapters) ? fullRec.chapters.length : 1;
      verifiedRecords.push({
        id: rec.id,
        title,
        author,
        chaptersCount,
        sizeEst: rec.bytes || estimateBookSizeBytes(book || { pages: chaptersCount * 14 }),
        format: (book && book.format) || (book && book.isCustom ? 'Imported' : (rec.sourceLabel || 'Full Text'))
      });
    }

    mount.innerHTML = `
      <div class="pwa-dm-card" id="pwa-download-manager">
        <div class="pwa-dm-head">
          <div>
            <h3>Offline Download Manager</h3>
            <p class="pwa-dm-sub">
              ${verifiedRecords.length} verified complete offline book${verifiedRecords.length === 1 ? '' : 's'}
              ${state.quotaInfo.quota ? ` · Device storage: ${formatBytes(state.quotaInfo.usage)} / ${formatBytes(state.quotaInfo.quota)} (${state.quotaInfo.percent}%)` : ''}
            </p>
          </div>
          <input type="search" id="pwa-dl-search" class="pwa-dl-search" value="${esc(state.downloadSearchQuery)}" placeholder="Filter downloaded books..." aria-label="Filter downloaded books" />
        </div>
        ${state.quotaInfo.warning ? `<div class="pwa-quota-warn">⚠️ Storage usage exceeds 80%. Delete finished offline books to free device space.</div>` : ''}

        ${activeQueue.length ? `
          <div class="pwa-queue-list">
            ${activeQueue.map((d) => `
              <div class="pwa-queue-row" data-dl-id="${esc(d.id)}">
                <div style="flex:1; min-width:0;">
                  <strong>${esc(d.title)}</strong> <span style="opacity:0.75;">(${esc(d.status)} · ${d.percent}%)</span>
                  <div class="pwa-progress-track"><div class="pwa-progress-fill" style="width:${d.percent}%"></div></div>
                  ${d.error ? `<div class="pwa-dl-err">${esc(d.error)}</div>` : ''}
                </div>
                <div style="display:flex; gap:0.35rem;">
                  ${d.status === 'downloading' ? `<button type="button" class="btn-secondary btn-sm" data-dl-pause="${esc(d.id)}">Pause</button>` : ''}
                  ${(d.status === 'paused' || d.status === 'failed') ? `<button type="button" class="btn-primary btn-sm" data-dl-resume="${esc(d.id)}">${d.status === 'failed' ? 'Retry' : 'Resume'}</button>` : ''}
                  <button type="button" class="btn-secondary btn-sm" data-dl-cancel="${esc(d.id)}">Cancel</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}

        ${verifiedRecords.length ? `
          <div class="pwa-dl-list">
            ${verifiedRecords.map((r) => `
              <div class="pwa-dl-item" data-offline-book="${esc(r.id)}">
                <div style="flex:1; min-width:0;">
                  <strong>${esc(r.title)}</strong> · <span style="opacity:0.8;">${esc(r.author)}</span>
                  <div style="font-size:0.76rem; opacity:0.78;">✅ Complete Offline · ${r.chaptersCount} chapters · ~${formatBytes(r.sizeEst)} · ${esc(r.format)}</div>
                </div>
                <div style="display:flex; gap:0.4rem;">
                  <button type="button" class="btn-primary btn-sm" onclick="HelixReader.openBook('${esc(r.id)}')">Read Offline</button>
                  <button type="button" class="btn-secondary btn-sm" data-dl-delete="${esc(r.id)}">Delete</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `<p style="font-size:0.84rem; opacity:0.75; margin:0.5rem 0 0;">No downloaded books match your filter yet.</p>`}
      </div>
    `;

    const searchInp = document.getElementById('pwa-dl-search');
    if (searchInp) {
      searchInp.addEventListener('input', (e) => {
        state.downloadSearchQuery = e.target.value || '';
        renderDownloadsPanel();
      });
    }
    mount.querySelectorAll('[data-dl-pause]').forEach((b) => b.addEventListener('click', () => pauseDownload(b.dataset.dlPause)));
    mount.querySelectorAll('[data-dl-resume]').forEach((b) => b.addEventListener('click', () => resumeDownload(b.dataset.dlResume)));
    mount.querySelectorAll('[data-dl-cancel]').forEach((b) => b.addEventListener('click', () => cancelDownload(b.dataset.dlCancel)));
    mount.querySelectorAll('[data-dl-delete]').forEach((b) => b.addEventListener('click', () => removeDownloadedBook(b.dataset.dlDelete)));
  }

  function renderSettingsPanel() {
    const mount = document.getElementById('pwa-settings-mount');
    if (!mount) return;
    const guide = getPlatformGuide();
    const caps = getOfflineCapabilities();
    const pendingSync = loadSyncQueue().length;

    mount.innerHTML = `
      <div class="tool-card pwa-settings-card" id="pwa-settings-card" style="margin-top:1.25rem;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:1rem; flex-wrap:wrap;">
          <div>
            <div class="welcome-eyebrow">Progressive Web App &amp; Offline</div>
            <h3 class="section-heading" style="margin:0.15rem 0 0.35rem;">Install App &amp; Offline Capabilities</h3>
            <p style="font-size:0.84rem; opacity:0.82; margin:0;">
              Platform: <strong>${esc(guide.platform)}</strong> · Status: <strong>${guide.isInstalled ? 'Installed (Standalone)' : (state.isOnline ? 'Online Ready' : 'Offline Mode')}</strong>
            </p>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            ${!guide.isInstalled ? `<button type="button" class="btn-primary btn-sm" id="pwa-install-btn">${guide.canNativePrompt ? '📲 Install Helix Reader' : '📲 Installation Guide'}</button>` : ''}
            <button type="button" class="btn-secondary btn-sm" id="pwa-check-update-btn">🔄 Check Updates</button>
            <button type="button" class="btn-secondary btn-sm" id="pwa-sync-now-btn">☁️ Sync Queue (${pendingSync})</button>
          </div>
        </div>
        <p style="font-size:0.82rem; opacity:0.85; margin:0.65rem 0;">${esc(guide.instructions)}</p>
        <div class="pwa-caps-grid">
          <div>
            <strong style="font-size:0.8rem;">✅ Available Offline</strong>
            <ul class="pwa-caps-list">${caps.offlineReady.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          </div>
          <div>
            <strong style="font-size:0.8rem;">🌐 Requires Internet</strong>
            <ul class="pwa-caps-list">${caps.requiresInternet.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          </div>
        </div>
      </div>
    `;

    document.getElementById('pwa-install-btn')?.addEventListener('click', () => promptInstall());
    document.getElementById('pwa-check-update-btn')?.addEventListener('click', async () => {
      if (state.swRegistration && typeof state.swRegistration.update === 'function') {
        await state.swRegistration.update().catch(() => {});
      }
      if (global.HelixApp) {
        global.HelixApp.showNotification(state.updateAvailable ? 'Update ready in banner.' : 'Helix Reader is up to date.', 'info');
      }
    });
    document.getElementById('pwa-sync-now-btn')?.addEventListener('click', async () => {
      const res = await flushSyncQueue();
      if (global.HelixApp) {
        global.HelixApp.showNotification(res.ok ? `Synced ${res.flushed} queued change(s).` : `Sync skipped: ${res.reason}`, res.ok ? 'success' : 'info');
      }
    });
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;
    state.isInstalled = detectStandalone();

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredPrompt = e;
      renderSettingsPanel();
    });
    window.addEventListener('appinstalled', () => {
      state.isInstalled = true;
      state.deferredPrompt = null;
      renderSettingsPanel();
    });
    window.addEventListener('online', () => {
      state.isOnline = true;
      renderConnectivityBanner();
      renderSettingsPanel();
      flushSyncQueue().catch(() => {});
    });
    window.addEventListener('offline', () => {
      state.isOnline = false;
      renderConnectivityBanner();
      renderSettingsPanel();
    });

    renderConnectivityBanner();
    refreshStorageQuota().catch(() => {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  global.HelixPWA = {
    init,
    getState: () => ({
      isInstalled: state.isInstalled,
      isOnline: state.isOnline,
      canNativePrompt: Boolean(state.deferredPrompt),
      updateAvailable: state.updateAvailable,
      quotaInfo: state.quotaInfo,
      queueSize: state.downloadQueue.size,
      pendingSyncCount: loadSyncQueue().length,
      lastSyncAt: state.lastSyncAt
    }),
    getPlatformGuide,
    promptInstall,
    queueDownload,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    removeDownloadedBook,
    isBookCompleteOffline,
    refreshStorageQuota,
    enqueueSyncMutation,
    loadSyncQueue,
    mergeConflictSafeRecord,
    flushSyncQueue,
    getOfflineCapabilities,
    bindServiceWorkerUpdates,
    applyWaitingUpdate,
    isSafeToReload,
    renderDownloadsPanel,
    renderSettingsPanel,
    renderConnectivityBanner,
    renderUpdateBanner
  };
})(window);
