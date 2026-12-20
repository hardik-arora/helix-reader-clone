/* ==========================================================================
   Helix Reader v2 — Storage & IndexedDB Persistence Layer
   Stores preferences in localStorage and large book texts / ebooks in IndexedDB.
   ========================================================================== */
(function (global) {
  'use strict';

  const DB_NAME = 'HelixReaderV2DB';
  const DB_VERSION = 4;
  const TRANS_DB_NAME = 'HelixReaderTranslationsDB';
  const TRANS_DB_VERSION = 1;
  const STORE_TEXTS = 'bookTexts';
  const STORE_CUSTOM = 'customBooks';
  const STORE_COVERS = 'coverCache';
  const STORE_FILES = 'bookFiles';
  const STORE_CATALOG = 'catalogCache';
  const STORE_TRANSLATIONS = 'translationCache';
  const TRANSLATION_MAX_ENTRIES = 2500;
  const COVER_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const CATALOG_FRESH_MS = 60 * 60 * 1000; // 1 hour fresh window before silent background refresh
  const CATALOG_EXPIRE_MS = 7 * 24 * 60 * 60 * 1000; // Prune after 7 days
  const CATALOG_MAX_ENTRIES = 28;
  const OFFLINE_SOFT_QUOTA_BYTES = 150 * 1024 * 1024; // 150 MB safe browser quota

  const safeStore = {
    getItem(key) {
      try {
        return window.localStorage.getItem(key);
      } catch (_) {
        return null;
      }
    },
    setItem(key, val) {
      try {
        window.localStorage.setItem(key, String(val));
      } catch (_) {
        // Ignore quota/sandbox errors gracefully
      }
    },
    removeItem(key) {
      try {
        window.localStorage.removeItem(key);
      } catch (_) {}
    }
  };

  let dbPromise = null;

  function openDb() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_TEXTS)) {
            db.createObjectStore(STORE_TEXTS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_CUSTOM)) {
            db.createObjectStore(STORE_CUSTOM, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_COVERS)) {
            db.createObjectStore(STORE_COVERS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_FILES)) {
            db.createObjectStore(STORE_FILES, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_CATALOG)) {
            db.createObjectStore(STORE_CATALOG, { keyPath: 'key' });
          }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function idbGet(storeName, key) {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function idbPut(storeName, record) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function idbDelete(storeName, key) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function idbGetAll(storeName) {
    const db = await openDb();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (_) {
        resolve([]);
      }
    });
  }

  const defaultReaderPrefs = {
    surface: 'match',
    environment: 'none',
    fontFamily: 'lora',
    fontSize: 19,
    fontWeight: 400,
    lineHeight: 1.85,
    paraSpacing: 1.25,
    pageMargin: 'balanced',
    maxWidth: 720,
    textAlign: 'left',
    mode: 'scroll',
    direction: 'auto',
    dropCaps: false,
    pageTurnAnim: true,
    autoHideNav: false,
    customBgColor: '',
    dyslexic: false,
    bionic: false,
    bionicIntensity: 0.45,
    ruler: false,
    rulerHeight: 48,
    easyMode: false
  };

  function loadReaderPrefs() {
    try {
      const raw = safeStore.getItem('helix_v2_reader_prefs');
      if (raw) return { ...defaultReaderPrefs, ...JSON.parse(raw) };
    } catch (_) {}
    return { ...defaultReaderPrefs };
  }

  function saveReaderPrefs(prefs) {
    try {
      safeStore.setItem('helix_v2_reader_prefs', JSON.stringify({ ...defaultReaderPrefs, ...(prefs || {}) }));
    } catch (_) {}
  }

  const STATE_SCHEMA_VERSION = 2;

  function createEmptyReadingStats() {
    return {
      totalActiveSeconds: 0,
      dailySeconds: {},
      dailyMinutesGoal: 20,
      monthlyBooksGoal: 2,
      completedDates: {},
      chaptersCompleted: [],
      remindersEnabled: false,
      reminderHour: 20
    };
  }

  function createEmptyUserState() {
    return {
      schemaVersion: STATE_SCHEMA_VERSION,
      theme: 'ivory',
      libraryBooks: [],
      wantToRead: [],
      favorites: [],
      completed: [],
      reading: [],
      recentBooks: [],
      recentSearches: [],
      interests: ['Fiction', 'Philosophy', 'Science'],
      readingGoal: 12,
      collections: [
        {
          id: 'col-weekend',
          name: 'Weekend Reading',
          bookIds: []
        }
      ],
      progress: {},
      chapterIndex: {},
      readingLocations: {},
      bookmarks: {},
      highlights: [],
      notes: [],
      readingInsights: [],
      vaultConnections: [],
      universeConnections: [],
      characterNotes: {},
      readingStats: createEmptyReadingStats(),
      vocab: [],
      xp: 0,
      badges: [],
      covers: {},
      readerPrefs: loadReaderPrefs()
    };
  }

  function migrateUserState(parsed) {
    const base = createEmptyUserState();
    if (!parsed || typeof parsed !== 'object') return base;
    const migrated = {
      ...base,
      ...parsed,
      schemaVersion: STATE_SCHEMA_VERSION,
      wantToRead: Array.isArray(parsed.wantToRead) ? parsed.wantToRead : [],
      characterNotes: parsed.characterNotes || {},
      readingStats: {
        ...createEmptyReadingStats(),
        ...(parsed.readingStats || {})
      },
      highlights: Array.isArray(parsed.highlights)
        ? parsed.highlights.map((h) => ({ ...h, tags: Array.isArray(h.tags) ? h.tags : [] }))
        : [],
      notes: Array.isArray(parsed.notes)
        ? parsed.notes.map((n) => ({ ...n, tags: Array.isArray(n.tags) ? n.tags : [] }))
        : [],
      universeConnections: Array.isArray(parsed.universeConnections) ? parsed.universeConnections : [],
      readingInsights: Array.isArray(parsed.readingInsights) ? parsed.readingInsights : [],
      vaultConnections: Array.isArray(parsed.vaultConnections) ? parsed.vaultConnections : []
    };
    return migrated;
  }

  function loadLocalState(username) {
    const key = username ? `helix_v2_state_${username.toLowerCase()}` : 'helix_v2_guest_state';
    const raw = safeStore.getItem(key);
    const base = createEmptyUserState();
    const indepPrefs = loadReaderPrefs();
    if (!raw) return { ...base, readerPrefs: indepPrefs };
    try {
      const parsed = JSON.parse(raw);
      const migrated = migrateUserState(parsed);
      return {
        ...migrated,
        readerPrefs: { ...defaultReaderPrefs, ...(migrated.readerPrefs || {}), ...indepPrefs }
      };
    } catch (_) {
      return base;
    }
  }

  function saveLocalState(username, stateObj) {
    const key = username ? `helix_v2_state_${username.toLowerCase()}` : 'helix_v2_guest_state';
    if (stateObj.readerPrefs) saveReaderPrefs(stateObj.readerPrefs);
    const serializable = {
      schemaVersion: STATE_SCHEMA_VERSION,
      theme: stateObj.theme,
      libraryBooks: stateObj.libraryBooks,
      wantToRead: stateObj.wantToRead || [],
      favorites: stateObj.favorites,
      completed: stateObj.completed,
      reading: stateObj.reading,
      recentBooks: stateObj.recentBooks,
      recentSearches: stateObj.recentSearches,
      interests: stateObj.interests,
      readingGoal: stateObj.readingGoal,
      collections: stateObj.collections,
      progress: stateObj.progress,
      chapterIndex: stateObj.chapterIndex,
      readingLocations: stateObj.readingLocations || {},
      bookmarks: stateObj.bookmarks,
      highlights: stateObj.highlights,
      notes: stateObj.notes,
      characterNotes: stateObj.characterNotes || {},
      readingStats: stateObj.readingStats || createEmptyReadingStats(),
      vocab: stateObj.vocab,
      xp: stateObj.xp,
      badges: stateObj.badges,
      covers: stateObj.covers,
      readerPrefs: stateObj.readerPrefs
    };
    safeStore.setItem(key, JSON.stringify(serializable));
  }

  async function deleteAllLocalData(username) {
    const key = username ? `helix_v2_state_${username.toLowerCase()}` : 'helix_v2_guest_state';
    safeStore.removeItem(key);
    safeStore.removeItem('helix_v2_guest_state');
    safeStore.removeItem('helix_v2_reader_prefs');
    safeStore.removeItem('helix_v2_telemetry');
    safeStore.removeItem('helix_v2_telemetry_enabled');
    const db = await openDb();
    if (db) {
      await Promise.all(
        [STORE_TEXTS, STORE_CUSTOM, STORE_COVERS, STORE_FILES, STORE_CATALOG].map(
          (store) =>
            new Promise((resolve) => {
              try {
                const tx = db.transaction(store, 'readwrite');
                tx.objectStore(store).clear();
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => resolve(false);
              } catch (_) {
                resolve(false);
              }
            })
        )
      );
    }
    return true;
  }

  function isTelemetryEnabled() {
    return safeStore.getItem('helix_v2_telemetry_enabled') === 'true';
  }

  function setTelemetryEnabled(enabled) {
    if (enabled) safeStore.setItem('helix_v2_telemetry_enabled', 'true');
    else {
      safeStore.removeItem('helix_v2_telemetry_enabled');
      safeStore.removeItem('helix_v2_telemetry');
    }
  }

  function recordLocalTelemetry(username, method) {
    if (!isTelemetryEnabled()) return;
    try {
      const logs = JSON.parse(safeStore.getItem('helix_v2_telemetry') || '[]');
      logs.unshift({
        user: username || 'Guest Reader',
        method: method || 'Guest',
        time: new Date().toISOString()
      });
      safeStore.setItem('helix_v2_telemetry', JSON.stringify(logs.slice(0, 100)));
    } catch (_) {}
  }

  function getLocalTelemetry() {
    try {
      return JSON.parse(safeStore.getItem('helix_v2_telemetry') || '[]');
    } catch (_) {
      return [];
    }
  }

  async function getCachedCover(id) {
    const rec = await idbGet(STORE_COVERS, id);
    if (!rec || !rec.cachedAt) return null;
    if (Date.now() - rec.cachedAt > COVER_TTL_MS) return null;
    return rec;
  }

  async function saveCachedCover(id, payload) {
    // Only persist cover metadata for permitted sources (never persist Google Books thumbnails long-term)
    if (!payload || payload.coverSource === 'Google Books') return false;
    return idbPut(STORE_COVERS, { id, ...payload, cachedAt: Date.now() });
  }

  function estimateRecordBytes(rec) {
    try {
      if (!rec) return 0;
      if (rec.buffer instanceof ArrayBuffer) return rec.buffer.byteLength;
      return new Blob([JSON.stringify(rec)]).size;
    } catch (_) {
      return 0;
    }
  }

  async function getOfflineStorageStats() {
    const [texts, files] = await Promise.all([idbGetAll(STORE_TEXTS), idbGetAll(STORE_FILES)]);
    let bytesUsed = 0;
    const records = [];
    const seen = new Set();

    for (const rec of texts) {
      const bytes = rec.byteLength || estimateRecordBytes(rec);
      bytesUsed += bytes;
      seen.add(rec.id);
      records.push({
        id: rec.id,
        title: rec.title || rec.id,
        sourceLabel: rec.sourceLabel || 'Offline Ebook',
        bytes,
        cachedAt: rec.cachedAt || Date.now()
      });
    }
    for (const f of files) {
      const bytes = f.byteLength || estimateRecordBytes(f);
      bytesUsed += bytes;
      if (!seen.has(f.id)) {
        records.push({
          id: f.id,
          title: f.title || f.id,
          sourceLabel: f.format ? `Imported ${f.format.toUpperCase()}` : 'Offline Document',
          bytes,
          cachedAt: f.cachedAt || Date.now()
        });
      }
    }

    let browserQuota = OFFLINE_SOFT_QUOTA_BYTES;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        if (est && est.quota) browserQuota = Math.min(OFFLINE_SOFT_QUOTA_BYTES, Math.floor(est.quota * 0.5));
      }
    } catch (_) {}

    return {
      count: records.length,
      bytesUsed,
      quotaBytes: Math.max(25 * 1024 * 1024, browserQuota),
      ids: records.map((r) => r.id),
      records
    };
  }

  async function saveBookText(id, payload) {
    const byteLength = estimateRecordBytes(payload);
    const stats = await getOfflineStorageStats();
    if (stats.bytesUsed + byteLength > stats.quotaBytes) {
      return { ok: false, reason: 'quota_exceeded', bytesUsed: stats.bytesUsed, quotaBytes: stats.quotaBytes };
    }
    const ok = await idbPut(STORE_TEXTS, { id, ...payload, byteLength, cachedAt: Date.now() });
    return { ok, byteLength };
  }

  async function deleteBookText(id) {
    await idbDelete(STORE_TEXTS, id);
    await idbDelete(STORE_FILES, id);
    return true;
  }

  async function saveBookFile(id, arrayBuffer, meta = {}) {
    const byteLength = arrayBuffer ? arrayBuffer.byteLength : 0;
    const stats = await getOfflineStorageStats();
    if (stats.bytesUsed + byteLength > stats.quotaBytes) {
      return { ok: false, reason: 'quota_exceeded', bytesUsed: stats.bytesUsed, quotaBytes: stats.quotaBytes };
    }
    const ok = await idbPut(STORE_FILES, {
      id,
      buffer: arrayBuffer,
      byteLength,
      title: meta.title || id,
      format: meta.format || 'bin',
      cachedAt: Date.now()
    });
    return { ok, byteLength };
  }

  async function getCatalogCache(key) {
    if (!key) return null;
    const rec = await idbGet(STORE_CATALOG, key);
    if (!rec || !Array.isArray(rec.books)) return null;
    const age = Date.now() - Number(rec.fetchedAt || 0);
    if (age > CATALOG_EXPIRE_MS) {
      await idbDelete(STORE_CATALOG, key);
      return null;
    }
    return {
      ...rec,
      ageMs: age,
      isFresh: age <= CATALOG_FRESH_MS
    };
  }

  async function saveCatalogCache(key, payload = {}) {
    if (!key || !Array.isArray(payload.books) || payload.books.length === 0) return false;
    const trimmedBooks = payload.books.slice(0, 120).map((b) => {
      const copy = { ...b };
      delete copy.chapters;
      delete copy.fullText;
      return copy;
    });
    const ok = await idbPut(STORE_CATALOG, {
      key,
      books: trimmedBooks,
      providerStats: payload.providerStats || {},
      hasMore: Boolean(payload.hasMore),
      page: Number(payload.page || 1),
      fetchedAt: Date.now()
    });
    // Enforce bounded entry count asynchronously to avoid IndexedDB bloat
    idbGetAll(STORE_CATALOG).then((all) => {
      if (Array.isArray(all) && all.length > CATALOG_MAX_ENTRIES) {
        const sorted = [...all].sort((a, b) => Number(b.fetchedAt || 0) - Number(a.fetchedAt || 0));
        sorted.slice(CATALOG_MAX_ENTRIES).forEach((old) => idbDelete(STORE_CATALOG, old.key));
      }
    }).catch(() => {});
    return ok;
  }

  async function getCachedBrowseSnapshot() {
    const all = await idbGetAll(STORE_CATALOG);
    if (!Array.isArray(all) || !all.length) return { books: [], maxPage: 0, hasStale: false, hasMore: true };
    const now = Date.now();
    const browseSlices = all
      .filter((r) => {
        const lk = String(r.key || '').toLowerCase();
        return lk.startsWith('::bm=1::f=all::') && lk.includes('::all::y=all::g=all::c=all::av=all');
      })
      .filter((r) => (now - Number(r.fetchedAt || 0)) <= CATALOG_EXPIRE_MS)
      .sort((a, b) => Number(a.page || 1) - Number(b.page || 1));
    if (!browseSlices.length) return { books: [], maxPage: 0, hasStale: false, hasMore: true };
    const seen = new Set();
    const books = [];
    let maxPage = 0;
    let hasStale = false;
    let hasMore = false;
    let providerStats = {};
    for (const slice of browseSlices) {
      maxPage = Math.max(maxPage, Number(slice.page || 1));
      if (Number(slice.page || 1) <= 3 && (now - Number(slice.fetchedAt || 0)) > CATALOG_FRESH_MS) hasStale = true;
      if (slice.hasMore) hasMore = true;
      if (slice.providerStats && Object.keys(slice.providerStats).length) {
        providerStats = { ...providerStats, ...slice.providerStats };
      }
      for (const b of (slice.books || [])) {
        if (b && b.id && !seen.has(b.id)) {
          seen.add(b.id);
          books.push(b);
        }
      }
    }
    return { books, maxPage, hasStale, hasMore, providerStats };
  }

  let transDbPromise = null;
  function openTransDb() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (transDbPromise) return transDbPromise;
    transDbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(TRANS_DB_NAME, TRANS_DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_TRANSLATIONS)) {
            db.createObjectStore(STORE_TRANSLATIONS, { keyPath: 'key' });
          }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return transDbPromise;
  }

  async function transIdbOp(mode, fn) {
    const db = await openTransDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_TRANSLATIONS, mode);
        fn(tx, resolve);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function getTranslationCache(key) {
    if (!key) return null;
    return transIdbOp('readonly', (tx, resolve) => {
      const req = tx.objectStore(STORE_TRANSLATIONS).get(String(key));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  }

  async function getAllTranslations() {
    const res = await transIdbOp('readonly', (tx, resolve) => {
      const req = tx.objectStore(STORE_TRANSLATIONS).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    return Array.isArray(res) ? res : [];
  }

  async function saveTranslationCache(record) {
    if (!record || !record.key) return false;
    await transIdbOp('readwrite', (tx, resolve) => {
      tx.objectStore(STORE_TRANSLATIONS).put({
        ...record,
        key: String(record.key),
        updatedAt: record.updatedAt || Date.now()
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
    const all = await getAllTranslations();
    if (all.length > TRANSLATION_MAX_ENTRIES) {
      all.sort((a, b) => Number(a.updatedAt || 0) - Number(b.updatedAt || 0));
      const excess = all.length - TRANSLATION_MAX_ENTRIES;
      await transIdbOp('readwrite', (tx, resolve) => {
        const store = tx.objectStore(STORE_TRANSLATIONS);
        for (let i = 0; i < excess; i++) {
          if (all[i] && all[i].key) store.delete(all[i].key);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    }
    return true;
  }

  async function getChapterTranslationMap(bookId, chapterIdx, targetLang) {
    const all = await getAllTranslations();
    const map = {};
    const prefix = `${bookId}|${chapterIdx}|`;
    const suffix = `|${targetLang}`;
    for (const r of all) {
      if (r && typeof r.key === 'string' && r.key.startsWith(prefix) && r.key.endsWith(suffix)) {
        map[Number(r.paraIdx)] = r;
      }
    }
    return map;
  }

  async function clearTranslationCache(bookId) {
    const all = await getAllTranslations();
    let removed = 0;
    await transIdbOp('readwrite', (tx, resolve) => {
      const store = tx.objectStore(STORE_TRANSLATIONS);
      for (const r of all) {
        if (!bookId || r.bookId === bookId || String(r.key || '').startsWith(`${bookId}|`)) {
          store.delete(r.key);
          removed += 1;
        }
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
    return removed;
  }

  async function getTranslationCacheStats() {
    const all = await getAllTranslations();
    const totalBytes = all.reduce((acc, r) => acc + String(r.translatedText || '').length * 2, 0);
    return { entries: all.length, approxBytes: totalBytes };
  }

  global.HelixStorage = {
    STATE_SCHEMA_VERSION,
    safeStore,
    defaultReaderPrefs,
    loadReaderPrefs,
    saveReaderPrefs,
    createEmptyUserState,
    migrateUserState,
    loadLocalState,
    saveLocalState,
    deleteAllLocalData,
    isTelemetryEnabled,
    setTelemetryEnabled,
    recordLocalTelemetry,
    getLocalTelemetry,
    saveBookText,
    getBookText: (id) => idbGet(STORE_TEXTS, id),
    deleteBookText,
    saveBookFile,
    getBookFile: (id) => idbGet(STORE_FILES, id),
    getOfflineStorageStats,
    saveCustomBook: (book) => idbPut(STORE_CUSTOM, book),
    deleteCustomBook: (id) => idbDelete(STORE_CUSTOM, id),
    getAllCustomBooks: () => idbGetAll(STORE_CUSTOM),
    getCachedCover,
    saveCachedCover,
    getCatalogCache,
    saveCatalogCache,
    getCachedBrowseSnapshot,
    getTranslationCache,
    saveTranslationCache,
    getChapterTranslationMap,
    clearTranslationCache,
    getTranslationCacheStats
  };
})(window);
