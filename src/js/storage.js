/* ==========================================================================
   Helix Reader v2 — Storage & IndexedDB Persistence Layer
   Stores preferences in localStorage and large book texts / ebooks in IndexedDB.
   ========================================================================== */
(function (global) {
  'use strict';

  const DB_NAME = 'HelixReaderV2DB';
  const DB_VERSION = 1;
  const STORE_TEXTS = 'bookTexts';
  const STORE_CUSTOM = 'customBooks';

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
    fontFamily: 'lora',
    fontSize: 19,
    lineHeight: 1.85,
    maxWidth: 720,
    textAlign: 'left',
    mode: 'scroll',
    dyslexic: false,
    bionic: false,
    ruler: false,
    rulerHeight: 48,
    easyMode: false
  };

  function createEmptyUserState() {
    return {
      theme: 'ivory',
      libraryBooks: [],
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
      bookmarks: {},
      highlights: [],
      notes: [],
      vocab: [],
      xp: 0,
      badges: [],
      covers: {},
      readerPrefs: { ...defaultReaderPrefs }
    };
  }

  function loadLocalState(username) {
    const key = username ? `helix_v2_state_${username.toLowerCase()}` : 'helix_v2_guest_state';
    const raw = safeStore.getItem(key);
    const base = createEmptyUserState();
    if (!raw) return base;
    try {
      const parsed = JSON.parse(raw);
      return {
        ...base,
        ...parsed,
        readerPrefs: { ...defaultReaderPrefs, ...(parsed.readerPrefs || {}) }
      };
    } catch (_) {
      return base;
    }
  }

  function saveLocalState(username, stateObj) {
    const key = username ? `helix_v2_state_${username.toLowerCase()}` : 'helix_v2_guest_state';
    const serializable = {
      theme: stateObj.theme,
      libraryBooks: stateObj.libraryBooks,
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
      bookmarks: stateObj.bookmarks,
      highlights: stateObj.highlights,
      notes: stateObj.notes,
      vocab: stateObj.vocab,
      xp: stateObj.xp,
      badges: stateObj.badges,
      covers: stateObj.covers,
      readerPrefs: stateObj.readerPrefs
    };
    safeStore.setItem(key, JSON.stringify(serializable));
  }

  function recordLocalTelemetry(username, method) {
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

  global.HelixStorage = {
    safeStore,
    defaultReaderPrefs,
    createEmptyUserState,
    loadLocalState,
    saveLocalState,
    recordLocalTelemetry,
    getLocalTelemetry,
    saveBookText: (id, payload) => idbPut(STORE_TEXTS, { id, ...payload, cachedAt: Date.now() }),
    getBookText: (id) => idbGet(STORE_TEXTS, id),
    saveCustomBook: (book) => idbPut(STORE_CUSTOM, book),
    deleteCustomBook: (id) => idbDelete(STORE_CUSTOM, id),
    getAllCustomBooks: () => idbGetAll(STORE_CUSTOM)
  };
})(window);
