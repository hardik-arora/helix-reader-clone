/* ==========================================================================
   Helix Reader V2 — Clone-Isolated Firebase Auth, Firestore & RTDB Module
   - Enforces clone isolation (rejects upstream project hash mathematically).
   - Provides official Google OAuth, Email/Password, Email Verification,
     Password Reset, Account Management, Persistent Sessions & Guest support.
   - Syncs library/reading progress to Cloud Firestore (`users/{uid}`) and
     optionally syncs notes/highlights only with explicit informed consent.
   - Batches & rate-limits sanitized telemetry to Firebase Realtime Database
     with server timestamps for consenting authenticated users.
   - Restricts centralized telemetry reads to Firebase Auth Custom Claim admins.
   ========================================================================== */
(function (global) {
  'use strict';

  const FORBIDDEN_PROJECT_SHA256 = '87a19c20968084c717295bbd536b6c2a21d0355912a94fd62c0ff767158cce7d';
  const RUNTIME_CFG_KEY = 'helix_v2_clone_firebase_config';
  const FIREBASE_SDK_VERSION = '10.14.1';
  const SDK_FILES = [
    'firebase-app-compat.js',
    'firebase-auth-compat.js',
    'firebase-firestore-compat.js',
    'firebase-database-compat.js'
  ];

  let sdkLoadPromise = null;
  let initPromise = null;
  let appInst = null;
  let authInst = null;
  let dbInst = null;
  let rtdbInst = null;

  let currentUser = null;
  let isAdminClaim = false;
  let adminClaimChecked = false;
  let lastErrorMsg = '';
  let firestoreStatus = 'unconfigured';
  let rtdbStatus = 'unconfigured';
  let activeMode = 'local'; // 'local' | 'emulator' | 'cloud' | 'error'
  let activeProjectId = '';

  const authListeners = new Set();
  const telemetryQueue = [];
  let flushTimer = null;
  let rateWindowStart = Date.now();
  let rateWindowCount = 0;
  const MAX_EVENTS_PER_MIN = 60;
  const MAX_BATCH_SIZE = 10;

  async function sha256Hex(str) {
    const clean = String(str || '').trim().toLowerCase();
    if (!clean) return '';
    if (global.crypto && global.crypto.subtle) {
      const buf = new TextEncoder().encode(clean);
      const hash = await global.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return '';
  }

  async function assertCloneConfigSafe(cfg) {
    if (!cfg || typeof cfg !== 'object') return false;
    const pid = String(cfg.projectId || '').trim().toLowerCase();
    const authHost = String(cfg.authDomain || '').split('.')[0].trim().toLowerCase();
    const rtdbHost = String(cfg.databaseURL || '').replace(/^https?:\/\//i, '').split(/[.\/-]/).slice(0, 3).join('-').toLowerCase();

    for (const candidate of [pid, authHost, rtdbHost]) {
      if (!candidate) continue;
      const digest = await sha256Hex(candidate);
      if (digest === FORBIDDEN_PROJECT_SHA256) {
        throw new Error('Clone isolation policy: Upstream production Firebase project cannot be used by helix-reader-clone.');
      }
    }
    if (!pid || pid.includes('your-clone-project')) {
      return false;
    }
    return Boolean(cfg.apiKey && !String(cfg.apiKey).includes('YOUR_CLONE_FIREBASE'));
  }

  function readRuntimeConfigOverride() {
    try {
      const raw = global.localStorage.getItem(RUNTIME_CFG_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function getEffectiveSetup() {
    const fileSetup = global.HELIX_FIREBASE_CONFIG || {};
    const runtimeSetup = readRuntimeConfigOverride();
    if (runtimeSetup && runtimeSetup.firebaseConfig) {
      return {
        firebaseConfig: runtimeSetup.firebaseConfig,
        useEmulators: Boolean(runtimeSetup.useEmulators),
        emulatorHosts: { ...(fileSetup.emulatorHosts || {}), ...(runtimeSetup.emulatorHosts || {}) },
        source: 'runtime_storage'
      };
    }
    return {
      firebaseConfig: fileSetup.firebaseConfig || null,
      useEmulators: Boolean(fileSetup.useEmulators),
      emulatorHosts: fileSetup.emulatorHosts || {
        authUrl: 'http://127.0.0.1:9099',
        firestoreHost: '127.0.0.1',
        firestorePort: 8080,
        databaseHost: '127.0.0.1',
        databasePort: 9000
      },
      source: fileSetup.firebaseConfig ? 'static_config' : 'unconfigured'
    };
  }

  async function saveRuntimeConfig(cfgObj) {
    if (!cfgObj || !cfgObj.firebaseConfig) {
      global.localStorage.removeItem(RUNTIME_CFG_KEY);
      emitTel('INFO', 'Firebase', 'FIREBASE_STATUS', 'Cleared runtime clone Firebase configuration; reverted to Local Mode');
      return { ok: true, mode: 'local' };
    }
    const valid = await assertCloneConfigSafe(cfgObj.firebaseConfig);
    if (!valid && !cfgObj.useEmulators) {
      throw new Error('Provide a valid clone Firebase projectId and apiKey (not placeholder or upstream config).');
    }
    global.localStorage.setItem(RUNTIME_CFG_KEY, JSON.stringify(cfgObj));
    initPromise = null;
    appInst = null;
    authInst = null;
    dbInst = null;
    rtdbInst = null;
    await init();
    return { ok: true, status: getStatus() };
  }

  function emitTel(severity, component, category, description, opts = {}) {
    if (global.HelixTelemetry && typeof global.HelixTelemetry.emit === 'function') {
      return global.HelixTelemetry.emit(severity, component, category, description, opts);
    }
    return null;
  }

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = Array.from(document.scripts).find((s) => s.src === src);
      if (existing) {
        if (existing.dataset.loaded === '1') return resolve();
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.referrerPolicy = 'no-referrer';
      script.onload = () => {
        script.dataset.loaded = '1';
        resolve();
      };
      script.onerror = () => reject(new Error(`Failed to load Firebase SDK module: ${src}`));
      document.head.appendChild(script);
    });
  }

  async function ensureSdkLoaded() {
    if (global.firebase && global.firebase.auth) return global.firebase;
    if (sdkLoadPromise) return sdkLoadPromise;
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
    sdkLoadPromise = (async () => {
      for (const f of SDK_FILES) {
        await loadScriptOnce(`${base}/${f}`);
      }
      return global.firebase;
    })();
    return sdkLoadPromise;
  }

  function notifyAuthListeners() {
    const status = getStatus();
    authListeners.forEach((cb) => {
      try { cb(status); } catch (_) {}
    });
  }

  async function refreshTokenAndClaims() {
    if (!currentUser) {
      isAdminClaim = false;
      adminClaimChecked = false;
      return { isAdmin: false, checked: false };
    }
    try {
      const res = await currentUser.getIdTokenResult(true);
      isAdminClaim = Boolean(res && res.claims && res.claims.admin === true);
      adminClaimChecked = true;
      notifyAuthListeners();
      return { isAdmin: isAdminClaim, checked: true, claims: res.claims || {} };
    } catch (err) {
      isAdminClaim = false;
      adminClaimChecked = true;
      lastErrorMsg = (err && err.message) || 'Token refresh failed';
      return { isAdmin: false, checked: true, error: lastErrorMsg };
    }
  }

  async function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      const setup = getEffectiveSetup();
      try {
        const hasRealCfg = await assertCloneConfigSafe(setup.firebaseConfig);
        if (!hasRealCfg && !setup.useEmulators) {
          activeMode = 'local';
          firestoreStatus = 'unconfigured';
          rtdbStatus = 'unconfigured';
          emitTel('INFO', 'Firebase', 'FIREBASE_STATUS', 'Firebase clone config unconfigured — running in Local Fallback Mode');
          notifyAuthListeners();
          return getStatus();
        }

        const fb = await ensureSdkLoaded();
        const cfg = setup.firebaseConfig || {
          apiKey: 'demo-emulator-key',
          authDomain: 'demo-helix-clone.firebaseapp.com',
          projectId: 'demo-helix-clone',
          databaseURL: 'http://127.0.0.1:9000?ns=demo-helix-clone-default-rtdb'
        };

        activeProjectId = cfg.projectId || '';
        const existingApp = fb.apps && fb.apps.find((a) => a.name === 'helixClone');
        appInst = existingApp || fb.initializeApp(cfg, 'helixClone');
        authInst = appInst.auth();
        dbInst = typeof appInst.firestore === 'function' ? appInst.firestore() : null;
        rtdbInst = (cfg.databaseURL || setup.useEmulators) && typeof appInst.database === 'function' ? appInst.database() : null;

        if (setup.useEmulators) {
          const hosts = setup.emulatorHosts || {};
          if (hosts.authUrl && typeof authInst.useEmulator === 'function') {
            authInst.useEmulator(hosts.authUrl);
          }
          if (dbInst && typeof dbInst.useEmulator === 'function') {
            dbInst.useEmulator(hosts.firestoreHost || '127.0.0.1', Number(hosts.firestorePort || 8080));
          }
          if (rtdbInst && typeof rtdbInst.useEmulator === 'function') {
            rtdbInst.useEmulator(hosts.databaseHost || '127.0.0.1', Number(hosts.databasePort || 9000));
          }
          activeMode = 'emulator';
        } else {
          activeMode = 'cloud';
        }

        if (typeof authInst.setPersistence === 'function' && fb.auth?.Auth?.Persistence?.LOCAL) {
          await authInst.setPersistence(fb.auth.Auth.Persistence.LOCAL).catch(() => {});
        }

        firestoreStatus = dbInst ? 'ready' : 'unavailable';
        rtdbStatus = rtdbInst ? 'ready' : 'unavailable';

        authInst.onAuthStateChanged(async (user) => {
          currentUser = user || null;
          if (user) {
            await refreshTokenAndClaims();
            emitTel('SUCCESS', 'Auth', 'AUTH_STATE', `Firebase session active (${user.isAnonymous ? 'Anonymous Guest' : (user.providerData?.[0]?.providerId || 'email')}, emailVerified=${Boolean(user.emailVerified)})`);
          } else {
            isAdminClaim = false;
            adminClaimChecked = false;
            emitTel('INFO', 'Auth', 'AUTH_STATE', 'No active Firebase session');
          }
          notifyAuthListeners();
        });

        emitTel('SUCCESS', 'Firebase', 'FIREBASE_STATUS', `Initialized clone Firebase SDK (${activeMode}: ${activeProjectId})`);
      } catch (err) {
        activeMode = 'error';
        lastErrorMsg = (err && err.message) || 'Firebase initialization error';
        firestoreStatus = 'error';
        rtdbStatus = 'error';
        emitTel('ERROR', 'Firebase', 'FIREBASE_STATUS', `Firebase init error: ${lastErrorMsg}`);
      }
      notifyAuthListeners();
      return getStatus();
    })();
    return initPromise;
  }

  function getStatus() {
    const setup = getEffectiveSetup();
    return {
      configured: activeMode === 'cloud' || activeMode === 'emulator',
      initialized: Boolean(appInst && authInst),
      mode: activeMode,
      configSource: setup.source,
      useEmulators: Boolean(setup.useEmulators),
      projectId: activeProjectId || (setup.firebaseConfig && setup.firebaseConfig.projectId) || 'Unconfigured',
      firestoreStatus,
      rtdbStatus,
      signedIn: Boolean(currentUser),
      isAnonymous: Boolean(currentUser && currentUser.isAnonymous),
      emailVerified: Boolean(currentUser && currentUser.emailVerified),
      providerId: (currentUser && currentUser.providerData && currentUser.providerData[0] && currentUser.providerData[0].providerId) || (currentUser && currentUser.isAnonymous ? 'anonymous' : 'local'),
      displayName: (currentUser && (currentUser.displayName || (currentUser.isAnonymous ? 'Guest Reader' : 'Helix Member'))) || '',
      uid: (currentUser && currentUser.uid) || '',
      isAdmin: isAdminClaim,
      adminClaimChecked,
      lastError: lastErrorMsg
    };
  }

  function friendlyAuthError(err) {
    const code = (err && err.code) || '';
    const map = {
      'auth/invalid-email': 'Please enter a valid email address.',
      'auth/user-not-found': 'No account found with that email.',
      'auth/wrong-password': 'Incorrect password.',
      'auth/invalid-credential': 'Invalid email or password.',
      'auth/email-already-in-use': 'An account with this email already exists.',
      'auth/weak-password': 'Password should be at least 6 characters.',
      'auth/popup-closed-by-user': 'Google sign-in window was closed before completing.',
      'auth/requires-recent-login': 'Please sign out and sign in again before changing your password.',
      'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.'
    };
    return map[code] || (err && err.message) || 'Authentication failed.';
  }

  async function signInWithGoogle() {
    await init();
    if (!authInst || !global.firebase?.auth?.GoogleAuthProvider) {
      throw new Error('Firebase Authentication is not configured for this clone yet. See docs/FIREBASE_SETUP.md or Developer Settings.');
    }
    const provider = new global.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      const cred = await authInst.signInWithPopup(provider);
      emitTel('SUCCESS', 'Auth', 'AUTH_SIGNIN', 'Signed in via official Google OAuth');
      return cred.user;
    } catch (err) {
      if (err && (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment')) {
        await authInst.signInWithRedirect(provider);
        return null;
      }
      emitTel('WARNING', 'Auth', 'AUTH_FAILURE', `Google OAuth failed (${err?.code || 'error'})`);
      throw new Error(friendlyAuthError(err));
    }
  }

  async function signInWithEmail(email, password) {
    await init();
    if (!authInst) throw new Error('Firebase Auth unconfigured');
    try {
      const cred = await authInst.signInWithEmailAndPassword(email, password);
      emitTel('SUCCESS', 'Auth', 'AUTH_SIGNIN', 'Signed in via Firebase Email/Password');
      return cred.user;
    } catch (err) {
      emitTel('WARNING', 'Auth', 'AUTH_FAILURE', `Email login failed (${err?.code || 'error'})`);
      throw new Error(friendlyAuthError(err));
    }
  }

  async function registerWithEmail(displayName, email, password) {
    await init();
    if (!authInst) throw new Error('Firebase Auth unconfigured');
    try {
      const cred = await authInst.createUserWithEmailAndPassword(email, password);
      if (cred.user && displayName) {
        await cred.user.updateProfile({ displayName }).catch(() => {});
      }
      if (cred.user && typeof cred.user.sendEmailVerification === 'function') {
        await cred.user.sendEmailVerification().catch(() => {});
      }
      emitTel('SUCCESS', 'Auth', 'AUTH_SIGNUP', 'Created Firebase account & sent verification email');
      return cred.user;
    } catch (err) {
      emitTel('WARNING', 'Auth', 'AUTH_FAILURE', `Account registration failed (${err?.code || 'error'})`);
      throw new Error(friendlyAuthError(err));
    }
  }

  async function resendVerificationEmail() {
    if (!currentUser) throw new Error('Not signed in');
    await currentUser.sendEmailVerification();
    emitTel('INFO', 'Auth', 'AUTH_VERIFY_SENT', 'Sent verification email via Firebase Auth');
    return true;
  }

  async function sendPasswordReset(email) {
    await init();
    if (!authInst) throw new Error('Firebase Auth unconfigured');
    try {
      await authInst.sendPasswordResetEmail(email);
      emitTel('INFO', 'Auth', 'AUTH_PASSWORD_RESET', 'Requested Firebase password reset email');
      return true;
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }

  async function changeAccountPassword(currentPw, newPw) {
    if (!currentUser || !currentUser.email) {
      throw new Error('Email/Password reauthentication requires an email-based Firebase session.');
    }
    const cred = global.firebase.auth.EmailAuthProvider.credential(currentUser.email, currentPw);
    await currentUser.reauthenticateWithCredential(cred);
    await currentUser.updatePassword(newPw);
    emitTel('INFO', 'Auth', 'AUTH_PASSWORD_CHANGED', 'Updated account password after credential reauthentication');
    return true;
  }

  async function signInAsGuest() {
    await init();
    if (authInst) {
      try {
        const cred = await authInst.signInAnonymously();
        emitTel('SUCCESS', 'Auth', 'AUTH_SIGNIN', 'Signed in via Firebase Anonymous Guest session');
        return cred.user;
      } catch (err) {
        emitTel('INFO', 'Auth', 'AUTH_GUEST_FALLBACK', 'Firebase Anonymous Auth unavailable; using local Guest Reader');
      }
    }
    return null;
  }

  async function signOut() {
    if (authInst && currentUser) {
      await authInst.signOut();
      emitTel('INFO', 'Auth', 'AUTH_SIGNOUT', 'Signed out of Firebase session');
    }
  }

  // ── Cloud Firestore Personal Sync (Strictly UID-Scoped, No Private Imports) ──
  async function syncUserStateToCloud(appState) {
    if (!dbInst || !currentUser || !appState) return { ok: false, reason: 'not_connected' };
    const start = performance.now();
    try {
      const uid = currentUser.uid;
      const safeDoc = {
        uid,
        schemaVersion: appState.schemaVersion || 2,
        theme: appState.theme || 'ivory',
        readerPrefs: appState.readerPrefs || {},
        reading: Array.isArray(appState.reading) ? appState.reading.filter((id) => !String(id).startsWith('custom-')) : [],
        wantToRead: Array.isArray(appState.wantToRead) ? appState.wantToRead.filter((id) => !String(id).startsWith('custom-')) : [],
        completed: Array.isArray(appState.completed) ? appState.completed.filter((id) => !String(id).startsWith('custom-')) : [],
        favorites: Array.isArray(appState.favorites) ? appState.favorites.filter((id) => !String(id).startsWith('custom-')) : [],
        libraryBooks: Array.isArray(appState.libraryBooks) ? appState.libraryBooks.filter((id) => !String(id).startsWith('custom-')) : [],
        recentBooks: Array.isArray(appState.recentBooks) ? appState.recentBooks.filter((id) => !String(id).startsWith('custom-')) : [],
        collections: Array.isArray(appState.collections) ? appState.collections : [],
        progress: appState.progress || {},
        chapterIndex: appState.chapterIndex || {},
        readingLocations: appState.readingLocations || {},
        bookmarks: (appState.bookmarks && typeof appState.bookmarks === 'object')
          ? Object.fromEntries(Object.entries(appState.bookmarks).filter(([bid]) => !String(bid).startsWith('custom-')))
          : {},
        readingStats: appState.readingStats || {},
        goals: appState.goals || {},
        interests: Array.isArray(appState.interests) ? appState.interests : [],
        xp: Number(appState.xp || 0),
        badges: Array.isArray(appState.badges) ? appState.badges : [],
        notesConsent: Boolean(appState.notesConsent),
        updatedAt: new Date().toISOString(),
        serverUpdatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
      };

      await dbInst.collection('users').doc(uid).set(safeDoc, { merge: true });

      if (appState.notesConsent === true) {
        await dbInst.collection('users').doc(uid).collection('annotations').doc('default').set({
          uid,
          notesConsent: true,
          highlights: appState.highlights || [],
          notes: appState.notes || [],
          bookmarks: appState.bookmarks || {},
          vocab: appState.vocab || [],
          tags: appState.tags || {},
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }

      const latencyMs = Math.round(performance.now() - start);
      emitTel('SUCCESS', 'Database', 'CLOUD_SYNC', `Synced library & progress to Cloud Firestore (${latencyMs} ms)`, { durationMs: latencyMs });
      return { ok: true, latencyMs };
    } catch (err) {
      lastErrorMsg = (err && err.message) || 'Firestore write failed';
      emitTel('ERROR', 'Database', 'CLOUD_SYNC_ERROR', `Firestore sync rejected: ${lastErrorMsg}`);
      return { ok: false, error: lastErrorMsg };
    }
  }

  async function pullUserStateFromCloud() {
    if (!dbInst || !currentUser) return null;
    try {
      const uid = currentUser.uid;
      const snap = await dbInst.collection('users').doc(uid).get();
      if (!snap.exists) return null;
      const data = snap.data() || {};
      if (data.notesConsent === true) {
        const annSnap = await dbInst.collection('users').doc(uid).collection('annotations').doc('default').get();
        if (annSnap.exists) {
          Object.assign(data, annSnap.data() || {});
        }
      }
      return data;
    } catch (err) {
      emitTel('WARNING', 'Database', 'CLOUD_PULL_ERROR', `Firestore read error: ${err?.message || 'denied'}`);
      return null;
    }
  }

  // ── Rate-Limited, Batched, Consent-Gated Telemetry Upload ──
  function enqueueTelemetryEvent(ev) {
    const consent = global.HelixTelemetry && typeof global.HelixTelemetry.hasCloudConsent === 'function'
      ? global.HelixTelemetry.hasCloudConsent()
      : false;
    if (!consent || !rtdbInst || !currentUser) return false;

    const now = Date.now();
    if (now - rateWindowStart > 60000) {
      rateWindowStart = now;
      rateWindowCount = 0;
    }
    if (rateWindowCount >= MAX_EVENTS_PER_MIN) return false;
    rateWindowCount++;

    telemetryQueue.push({
      id: ev.id,
      uid: currentUser.uid,
      correlationId: ev.correlationId || '',
      severity: ev.severity,
      component: ev.component,
      category: ev.category,
      description: String(ev.description || '').slice(0, 320),
      provider: ev.provider || '',
      durationMs: ev.durationMs ?? null,
      clientTimestamp: ev.timestamp,
      serverTimestamp: global.firebase.database.ServerValue.TIMESTAMP
    });

    if (telemetryQueue.length >= MAX_BATCH_SIZE) {
      flushTelemetryBatch();
    } else if (!flushTimer) {
      flushTimer = setTimeout(flushTelemetryBatch, 4500);
    }
    return true;
  }

  async function flushTelemetryBatch() {
    clearTimeout(flushTimer);
    flushTimer = null;
    if (!rtdbInst || !currentUser || telemetryQueue.length === 0) return;
    const batch = telemetryQueue.splice(0, MAX_BATCH_SIZE);
    try {
      const updates = {};
      for (const item of batch) {
        const key = rtdbInst.ref('telemetry_live/events').push().key;
        updates[`telemetry_live/events/${key}`] = item;
      }
      await rtdbInst.ref().update(updates);
    } catch (_) {
      // Drop silently if rate-limited or disconnected; local observability buffer retains copy
    }
  }

  function subscribeAdminLiveTelemetry(onEvents, onError) {
    if (!rtdbInst || !currentUser) {
      if (typeof onError === 'function') onError(new Error('Firebase Realtime Database is not connected.'));
      return () => {};
    }
    if (!isAdminClaim) {
      if (typeof onError === 'function') onError(new Error('Administrator privilege denied: Firebase Auth Custom Claim (admin=true) is required.'));
      return () => {};
    }
    const ref = rtdbInst.ref('telemetry_live/events').limitToLast(250);
    const handler = (snap) => {
      const val = snap.val() || {};
      const list = Object.entries(val).map(([key, item]) => ({ ...item, _fbKey: key })).reverse();
      if (typeof onEvents === 'function') onEvents(list);
    };
    const errHandler = (err) => {
      if (typeof onError === 'function') onError(err);
    };
    ref.on('value', handler, errHandler);
    return () => ref.off('value', handler);
  }

  async function clearAdminRemoteTelemetry() {
    if (!rtdbInst || !currentUser || !isAdminClaim) {
      throw new Error('Unauthorized: Server-verified admin custom claim is required to clear centralized telemetry.');
    }
    await rtdbInst.ref('telemetry_live/events').remove();
    emitTel('INFO', 'Firebase', 'REMOTE_LOGS_CLEARED', 'Admin cleared centralized RTDB telemetry stream');
    return true;
  }

  async function testConnectivity() {
    await init();
    const res = {
      status: getStatus(),
      firestoreLatencyMs: null,
      rtdbLatencyMs: null,
      firestoreOk: false,
      rtdbOk: false
    };
    if (dbInst && currentUser) {
      const t0 = performance.now();
      try {
        await dbInst.collection('users').doc(currentUser.uid).get({ source: 'server' });
        res.firestoreOk = true;
        res.firestoreLatencyMs = Math.round(performance.now() - t0);
      } catch (e) {
        res.firestoreError = e?.code || e?.message || 'denied';
      }
    }
    if (rtdbInst) {
      const t1 = performance.now();
      try {
        const snap = await rtdbInst.ref('.info/connected').once('value');
        res.rtdbOk = Boolean(snap.val());
        res.rtdbLatencyMs = Math.round(performance.now() - t1);
      } catch (e) {
        res.rtdbError = e?.message || 'disconnected';
      }
    }
    emitTel('INFO', 'Firebase', 'FIREBASE_DIAG', `Connectivity check: mode=${res.status.mode}, admin=${res.status.isAdmin}`);
    return res;
  }

  function subscribeAuth(cb) {
    if (typeof cb !== 'function') return () => {};
    authListeners.add(cb);
    cb(getStatus());
    return () => authListeners.delete(cb);
  }

  global.addEventListener('pagehide', () => { flushTelemetryBatch(); });

  global.HelixFirebase = {
    init,
    getStatus,
    saveRuntimeConfig,
    refreshTokenAndClaims,
    subscribeAuth,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    resendVerificationEmail,
    sendPasswordReset,
    changeAccountPassword,
    signInAsGuest,
    signOut,
    syncUserStateToCloud,
    pullUserStateFromCloud,
    enqueueTelemetryEvent,
    flushTelemetryBatch,
    subscribeAdminLiveTelemetry,
    clearAdminRemoteTelemetry,
    testConnectivity
  };
})(window);
