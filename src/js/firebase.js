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

  let devAppInst = null;
  let devAuthInst = null;
  let devRtdbInst = null;

  let currentUser = null;
  let isAdminClaim = false;
  let adminClaimChecked = false;
  let devCurrentUser = null;
  let devIsAuthorizedClaim = false;
  let devSessionExpiresAt = 0;
  const DEV_SESSION_TTL_MS = 30 * 60 * 1000;
  const activeAdminTelemetryUnsubs = new Set();

  let lastErrorMsg = '';
  let lastConnectedAt = '';
  let lastConnectionLatencyMs = null;
  let firestoreStatus = 'unconfigured';
  let rtdbStatus = 'unconfigured';
  let rtdbConnected = false;
  let activeMode = 'local'; // 'local' | 'emulator' | 'cloud' | 'error'
  let activeProjectId = '';
  let pendingLinkData = null; // Held strictly in-memory for duplicate-email OAuth credential linking

  const authListeners = new Set();
  const syncListeners = new Set();
  const telemetryQueue = [];
  let flushTimer = null;
  let rateWindowStart = Date.now();
  let rateWindowCount = 0;
  const MAX_EVENTS_PER_MIN = 60;
  const MAX_BATCH_SIZE = 10;

  // Cloud Sync Diagnostics & Exponential Backoff Retry State (Zero Private Content)
  const syncDiag = {
    state: 'local', // 'local' | 'idle' | 'syncing' | 'synced' | 'offline_queued' | 'retry_scheduled' | 'error'
    lastSyncAt: null,
    lastSyncLatencyMs: 0,
    retryCount: 0,
    pendingOfflineSync: false,
    conflictMergesCount: 0,
    lastConflictAt: null,
    lastSyncError: ''
  };
  let pendingSyncStateSnapshot = null;
  let retryTimer = null;
  let userDocUnsubscribe = null;

  function notifySyncListeners() {
    const labelMap = {
      local: 'Local Mode',
      idle: 'Cloud Ready',
      syncing: 'Syncing...',
      synced: '☁️ Synced',
      offline_queued: '📴 Sync Queued',
      retry_scheduled: '↻ Retry Queued',
      error: '⚠ Sync Issue'
    };
    const pill = typeof document !== 'undefined' ? document.getElementById('sync-status-pill') : null;
    if (pill) {
      pill.textContent = labelMap[syncDiag.state] || 'Local Mode';
      pill.title = syncDiag.lastSyncAt
        ? `Last synced: ${new Date(syncDiag.lastSyncAt).toLocaleTimeString()} (${syncDiag.lastSyncLatencyMs}ms)`
        : 'Library sync status';
    }
    const snap = getSyncDiagnostics();
    syncListeners.forEach((cb) => {
      try { cb(snap); } catch (_) {}
    });
  }

  function getSyncDiagnostics() {
    return {
      ...syncDiag,
      connected: Boolean(dbInst && currentUser),
      mode: activeMode
    };
  }

  function subscribeSyncStatus(cb) {
    if (typeof cb !== 'function') return () => {};
    syncListeners.add(cb);
    cb(getSyncDiagnostics());
    return () => syncListeners.delete(cb);
  }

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

  function clearAdminListeners() {
    activeAdminTelemetryUnsubs.forEach((fn) => {
      try { if (typeof fn === 'function') fn(); } catch (_) {}
    });
    activeAdminTelemetryUnsubs.clear();
  }

  function hasRoleClaim(claims) {
    return Boolean(claims && (claims.admin === true || claims.developer === true));
  }

  function getDeveloperSessionRemainingMs() {
    if (devCurrentUser && devIsAuthorizedClaim && devSessionExpiresAt > 0) {
      return Math.max(0, devSessionExpiresAt - Date.now());
    }
    if (currentUser && isAdminClaim && devSessionExpiresAt > 0) {
      return Math.max(0, devSessionExpiresAt - Date.now());
    }
    return 0;
  }

  function isDeveloperAuthorized() {
    return getDeveloperSessionRemainingMs() > 0;
  }

  function getPrivilegedRtdbContext() {
    if (!isDeveloperAuthorized()) return null;
    if (devCurrentUser && devIsAuthorizedClaim && devRtdbInst) {
      return { rtdb: devRtdbInst, user: devCurrentUser };
    }
    if (currentUser && isAdminClaim && rtdbInst) {
      return { rtdb: rtdbInst, user: currentUser };
    }
    return null;
  }

  async function exitDeveloperSession() {
    clearAdminListeners();
    devCurrentUser = null;
    devIsAuthorizedClaim = false;
    devSessionExpiresAt = 0;
    if (devAuthInst && devAuthInst.currentUser) {
      await devAuthInst.signOut().catch(() => {});
    }
    if (global.HelixTelemetry) {
      global.HelixTelemetry.setDevModeEnabled(false);
    }
    emitTel('INFO', 'Security', 'DEV_MODE_EXITED', 'Exited authorized developer session & revoked privileged telemetry listeners');
    notifyAuthListeners();
    return true;
  }

  async function refreshTokenAndClaims() {
    if (!currentUser && !devCurrentUser) {
      isAdminClaim = false;
      adminClaimChecked = false;
      devIsAuthorizedClaim = false;
      devSessionExpiresAt = 0;
      return { isAdmin: false, checked: false };
    }
    try {
      let claims = {};
      if (devCurrentUser) {
        const dRes = await devCurrentUser.getIdTokenResult(true);
        claims = dRes.claims || {};
        devIsAuthorizedClaim = hasRoleClaim(claims);
        if (devIsAuthorizedClaim) {
          const authMs = dRes.authTime ? Date.parse(dRes.authTime) : Date.now();
          const exp = authMs + DEV_SESSION_TTL_MS;
          if (Date.now() < exp) {
            devSessionExpiresAt = exp;
          } else {
            await exitDeveloperSession();
          }
        }
      }
      if (currentUser) {
        const res = await currentUser.getIdTokenResult(true);
        isAdminClaim = hasRoleClaim(res && res.claims);
        if (!devCurrentUser) claims = res.claims || {};
      } else {
        isAdminClaim = false;
      }
      adminClaimChecked = true;
      notifyAuthListeners();
      return { isAdmin: isDeveloperAuthorized(), checked: true, claims };
    } catch (err) {
      isAdminClaim = false;
      devIsAuthorizedClaim = false;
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

        // Separate isolated Firebase Admin Auth session for privileged Developer Mode & monitor.html
        const existingDevApp = fb.apps && fb.apps.find((a) => a.name === 'helixDevAdmin');
        devAppInst = existingDevApp || fb.initializeApp(cfg, 'helixDevAdmin');
        devAuthInst = devAppInst.auth();
        devRtdbInst = (cfg.databaseURL || setup.useEmulators) && typeof devAppInst.database === 'function' ? devAppInst.database() : null;

        if (setup.useEmulators) {
          const hosts = setup.emulatorHosts || {};
          if (hosts.authUrl && typeof authInst.useEmulator === 'function') authInst.useEmulator(hosts.authUrl);
          if (hosts.authUrl && typeof devAuthInst.useEmulator === 'function') devAuthInst.useEmulator(hosts.authUrl);
          if (dbInst && typeof dbInst.useEmulator === 'function') {
            dbInst.useEmulator(hosts.firestoreHost || '127.0.0.1', Number(hosts.firestorePort || 8080));
          }
          if (rtdbInst && typeof rtdbInst.useEmulator === 'function') {
            rtdbInst.useEmulator(hosts.databaseHost || '127.0.0.1', Number(hosts.databasePort || 9000));
          }
          if (devRtdbInst && typeof devRtdbInst.useEmulator === 'function') {
            devRtdbInst.useEmulator(hosts.databaseHost || '127.0.0.1', Number(hosts.databasePort || 9000));
          }
          activeMode = 'emulator';
        } else {
          activeMode = 'cloud';
        }

        if (typeof authInst.setPersistence === 'function' && fb.auth?.Auth?.Persistence?.LOCAL) {
          await authInst.setPersistence(fb.auth.Auth.Persistence.LOCAL).catch(() => {});
        }
        if (typeof devAuthInst.setPersistence === 'function' && fb.auth?.Auth?.Persistence?.LOCAL) {
          await devAuthInst.setPersistence(fb.auth.Auth.Persistence.LOCAL).catch(() => {});
        }

        devAuthInst.onAuthStateChanged(async (dUser) => {
          devCurrentUser = dUser || null;
          if (!dUser) {
            clearAdminListeners();
            devIsAuthorizedClaim = false;
            devSessionExpiresAt = 0;
            notifyAuthListeners();
            return;
          }
          try {
            const res = await dUser.getIdTokenResult(false);
            const hasRole = hasRoleClaim(res && res.claims);
            const authMs = (res && res.authTime) ? Date.parse(res.authTime) : Date.now();
            const exp = authMs + DEV_SESSION_TTL_MS;
            if (!hasRole || Date.now() >= exp) {
              await exitDeveloperSession();
              return;
            }
            devIsAuthorizedClaim = true;
            devSessionExpiresAt = exp;
          } catch (_) {
            await exitDeveloperSession();
            return;
          }
          notifyAuthListeners();
        });
        if (typeof authInst.getRedirectResult === 'function') {
          try {
            const redir = await authInst.getRedirectResult();
            if (redir && redir.user) {
              const pId = redir.user.providerData?.[0]?.providerId || 'oauth';
              emitTel('SUCCESS', 'Auth', 'AUTH_SIGNIN', `Completed OAuth redirect sign-in (${pId})`);
            }
          } catch (redirErr) {
            if (redirErr && redirErr.code === 'auth/account-exists-with-different-credential') {
              await capturePendingLinkConflict(redirErr, 'OAuth');
            } else if (redirErr && redirErr.code !== 'auth/popup-closed-by-user') {
              lastErrorMsg = friendlyAuthError(redirErr);
              emitTel('WARNING', 'Auth', 'AUTH_FAILURE', `OAuth redirect notice (${redirErr?.code || 'error'})`);
            }
          }
        }

        firestoreStatus = dbInst ? 'ready' : 'unavailable';
        rtdbStatus = rtdbInst ? 'ready' : 'unavailable';

        const updateRtdbPresence = () => {
          if (!rtdbInst || !rtdbConnected || !currentUser) return;
          const consent = global.HelixTelemetry && typeof global.HelixTelemetry.hasCloudConsent === 'function'
            ? global.HelixTelemetry.hasCloudConsent()
            : false;
          if (!consent) return;
          const corrId = (global.HelixTelemetry && global.HelixTelemetry.SESSION_CORR_ID) || 'sess-active';
          try {
            const presRef = rtdbInst.ref(`telemetry_live/presence/${corrId}`);
            presRef.onDisconnect().remove().catch(() => {});
            presRef.set({
              uid: currentUser.uid,
              correlationId: corrId,
              lastSeen: global.firebase.database.ServerValue.TIMESTAMP
            }).catch(() => {});
          } catch (_) {}
        };

        if (rtdbInst) {
          try {
            rtdbInst.ref('.info/connected').on('value', (snap) => {
              rtdbConnected = Boolean(snap && snap.val() === true);
              rtdbStatus = rtdbConnected ? 'connected' : 'ready';
              if (rtdbConnected) {
                lastConnectedAt = new Date().toISOString();
                updateRtdbPresence();
              }
              notifyAuthListeners();
            });
          } catch (_) {}
        }

        authInst.onAuthStateChanged(async (user) => {
          if (userDocUnsubscribe) {
            try { userDocUnsubscribe(); } catch (_) {}
            userDocUnsubscribe = null;
          }
          currentUser = user || null;
          if (user) {
            syncDiag.state = navigator.onLine ? 'idle' : 'offline_queued';
            await refreshTokenAndClaims();
            updateRtdbPresence();
            emitTel('SUCCESS', 'Auth', 'AUTH_STATE', `Firebase session active (${user.isAnonymous ? 'Anonymous Guest' : (user.providerData?.[0]?.providerId || 'email')}, emailVerified=${Boolean(user.emailVerified)})`);
            if (dbInst) {
              userDocUnsubscribe = dbInst.collection('users').doc(user.uid).onSnapshot((snap) => {
                if (snap && snap.exists && !snap.metadata?.hasPendingWrites) {
                  const remote = snap.data();
                  if (remote && global.HelixApp && typeof global.HelixApp.applyCloudSnapshotMerge === 'function') {
                    global.HelixApp.applyCloudSnapshotMerge(remote);
                  }
                }
              }, () => {});
            }
          } else {
            isAdminClaim = false;
            adminClaimChecked = false;
            syncDiag.state = activeMode === 'local' ? 'local' : 'idle';
            emitTel('INFO', 'Auth', 'AUTH_STATE', 'No active Firebase session');
          }
          notifyAuthListeners();
          notifySyncListeners();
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
    const cfg = setup.firebaseConfig || {};
    const resolvedProject = activeProjectId || cfg.projectId || 'Unconfigured';
    const resolvedAuthDomain = cfg.authDomain || (resolvedProject !== 'Unconfigured' ? `${resolvedProject}.firebaseapp.com` : '');
    const providerData = (currentUser && Array.isArray(currentUser.providerData)) ? currentUser.providerData : [];
    const linkedProviders = providerData.map((p) => p && p.providerId).filter(Boolean);
    const rawPhoto = (currentUser && currentUser.photoURL) || (providerData[0] && providerData[0].photoURL) || '';
    const safePhoto = (global.HelixSecurity && typeof global.HelixSecurity.sanitizeUrl === 'function')
      ? global.HelixSecurity.sanitizeUrl(rawPhoto)
      : (/^https?:\/\//i.test(rawPhoto) ? rawPhoto : '');
    return {
      configured: activeMode === 'cloud' || activeMode === 'emulator',
      initialized: Boolean(appInst && authInst),
      mode: activeMode,
      configSource: setup.source,
      useEmulators: Boolean(setup.useEmulators),
      projectId: resolvedProject,
      authDomain: resolvedAuthDomain || 'Unconfigured',
      databaseURL: cfg.databaseURL || (setup.useEmulators ? `http://127.0.0.1:${(setup.emulatorHosts && setup.emulatorHosts.databasePort) || 9000}` : 'Unconfigured'),
      oauthCallbackUrl: resolvedAuthDomain ? `https://${resolvedAuthDomain}/__/auth/handler` : 'Configure clone authDomain first',
      firestoreStatus,
      rtdbStatus,
      rtdbConnected,
      signedIn: Boolean(currentUser),
      isAnonymous: Boolean(currentUser && currentUser.isAnonymous),
      emailVerified: Boolean(currentUser && currentUser.emailVerified),
      providerId: linkedProviders[0] || (currentUser && currentUser.isAnonymous ? 'anonymous' : 'local'),
      linkedProviders,
      photoURL: safePhoto || '',
      displayName: (currentUser && (currentUser.displayName || (currentUser.isAnonymous ? 'Guest Reader' : 'Helix Member'))) || '',
      uid: (currentUser && currentUser.uid) || '',
      devSignedIn: Boolean(devCurrentUser),
      devUid: (devCurrentUser && devCurrentUser.uid) || '',
      devSessionExpiresAt,
      devSessionRemainingMs: getDeveloperSessionRemainingMs(),
      isAdmin: isDeveloperAuthorized(),
      adminClaimChecked,
      hasPendingLink: Boolean(pendingLinkData && pendingLinkData.credential),
      lastConnectedAt,
      lastConnectionLatencyMs,
      lastError: (global.HelixTelemetry && typeof global.HelixTelemetry.redactString === 'function')
        ? global.HelixTelemetry.redactString(lastErrorMsg)
        : lastErrorMsg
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
      'auth/popup-closed-by-user': 'OAuth sign-in window was closed before completing.',
      'auth/cancelled-popup-request': 'Previous OAuth sign-in popup was cancelled.',
      'auth/popup-blocked': 'Browser blocked the sign-in popup; redirecting to complete sign-in.',
      'auth/unauthorized-domain': 'This hostname is not yet listed under Firebase Authentication → Settings → Authorized domains.',
      'auth/account-exists-with-different-credential': 'An account already exists with this email under another sign-in provider. Sign in with your existing method to link accounts.',
      'auth/credential-already-in-use': 'That external provider account is already linked to a different Helix Firebase user.',
      'auth/provider-already-linked': 'This sign-in provider is already linked to your active account.',
      'auth/requires-recent-login': 'Please sign out and sign in again before changing your password.',
      'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.'
    };
    return map[code] || (err && err.message) || 'Authentication failed.';
  }

  async function capturePendingLinkConflict(err, providerName) {
    const email = (err && err.email) || '';
    let existingMethods = [];
    if (authInst && email && typeof authInst.fetchSignInMethodsForEmail === 'function') {
      existingMethods = await authInst.fetchSignInMethodsForEmail(email).catch(() => []);
    }
    pendingLinkData = {
      email,
      credential: (err && err.credential) || null,
      requestedProvider: providerName || 'OAuth',
      existingMethods
    };
    emitTel('INFO', 'Auth', 'AUTH_LINK_CONFLICT', `Duplicate account email conflict detected for ${providerName}; existing methods=${existingMethods.join(',') || 'unknown'}`);
    return getPendingAccountLink();
  }

  function getPendingAccountLink() {
    if (!pendingLinkData || !pendingLinkData.credential) return null;
    const raw = String(pendingLinkData.email || '');
    const parts = raw.split('@');
    const masked = parts.length === 2
      ? `${parts[0].slice(0, 2)}***@${parts[1]}`
      : 'existing account';
    return {
      emailMasked: masked,
      requestedProvider: pendingLinkData.requestedProvider,
      existingMethods: [...(pendingLinkData.existingMethods || [])]
    };
  }

  function clearPendingAccountLink() {
    pendingLinkData = null;
  }

  function buildOAuthProviderByName(providerName) {
    if (!global.firebase || !global.firebase.auth) return null;
    if (providerName === 'Google' && global.firebase.auth.GoogleAuthProvider) {
      const p = new global.firebase.auth.GoogleAuthProvider();
      p.setCustomParameters({ prompt: 'select_account' });
      return p;
    }
    if (providerName === 'GitHub' && global.firebase.auth.GithubAuthProvider) {
      const p = new global.firebase.auth.GithubAuthProvider();
      p.addScope('read:user');
      p.addScope('user:email');
      return p;
    }
    return null;
  }

  async function signInWithOAuthProvider(providerName, buildProvider) {
    await init();
    const provider = buildProvider();
    if (!authInst || !provider) {
      throw new Error(`Clone Firebase ${providerName} OAuth is not configured yet. Configure your clone project in Developer Settings or src/js/firebase-config.js.`);
    }
    try {
      const cred = await authInst.signInWithPopup(provider);
      emitTel('SUCCESS', 'Auth', 'AUTH_SIGNIN', `Signed in via official ${providerName} OAuth`);
      return cred.user;
    } catch (err) {
      if (err && (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment')) {
        await authInst.signInWithRedirect(provider);
        return null;
      }
      if (err && (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request')) {
        emitTel('INFO', 'Auth', 'AUTH_CANCELLED', `${providerName} OAuth sign-in cancelled by user`);
        const cancelErr = new Error(friendlyAuthError(err));
        cancelErr.code = err.code;
        cancelErr.cancelled = true;
        throw cancelErr;
      }
      if (err && err.code === 'auth/account-exists-with-different-credential') {
        const linkSummary = await capturePendingLinkConflict(err, providerName);
        const linkErr = new Error(friendlyAuthError(err));
        linkErr.code = err.code;
        linkErr.pendingLink = linkSummary;
        throw linkErr;
      }
      emitTel('WARNING', 'Auth', 'AUTH_FAILURE', `${providerName} OAuth failed (${err?.code || 'error'})`);
      const wrapped = new Error(friendlyAuthError(err));
      wrapped.code = (err && err.code) || 'auth/error';
      throw wrapped;
    }
  }

  function signInWithGoogle() {
    return signInWithOAuthProvider('Google', () => buildOAuthProviderByName('Google'));
  }

  function signInWithGitHub() {
    return signInWithOAuthProvider('GitHub', () => buildOAuthProviderByName('GitHub'));
  }

  async function linkOAuthProvider(providerName) {
    await init();
    if (!authInst || !currentUser || currentUser.isAnonymous) {
      throw new Error('Sign in with a verified clone Firebase account first to link another provider.');
    }
    const provider = buildOAuthProviderByName(providerName);
    if (!provider) throw new Error(`Provider ${providerName} unavailable.`);
    try {
      const res = await currentUser.linkWithPopup(provider);
      notifyAuthListeners();
      emitTel('SUCCESS', 'Auth', 'AUTH_PROVIDER_LINKED', `Linked ${providerName} provider to active Firebase account`);
      return res.user;
    } catch (err) {
      if (err && err.code === 'auth/popup-blocked') {
        await currentUser.linkWithRedirect(provider);
        return null;
      }
      throw new Error(friendlyAuthError(err));
    }
  }

  async function completePendingAccountLink() {
    if (!currentUser || !pendingLinkData || !pendingLinkData.credential) {
      throw new Error('Sign in with your existing provider first before linking pending credentials.');
    }
    const res = await currentUser.linkWithCredential(pendingLinkData.credential);
    const linkedName = pendingLinkData.requestedProvider || 'OAuth';
    pendingLinkData = null;
    notifyAuthListeners();
    emitTel('SUCCESS', 'Auth', 'AUTH_PROVIDER_LINKED', `Completed pending account link (${linkedName})`);
    return res.user;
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

  async function updateProfileName(displayName) {
    const clean = String(displayName || '').trim();
    if (!clean || clean.length < 2) throw new Error('Display name must be at least 2 characters.');
    if (currentUser && typeof currentUser.updateProfile === 'function') {
      await currentUser.updateProfile({ displayName: clean });
      emitTel('INFO', 'Auth', 'PROFILE_UPDATED', 'Updated Firebase account display profile');
    }
    return clean;
  }

  async function deleteAccountAndData() {
    if (!currentUser) return { ok: false, reason: 'not_signed_in' };
    const uid = currentUser.uid;
    try {
      if (dbInst) {
        await dbInst.collection('users').doc(uid).collection('annotations').doc('default').delete().catch(() => {});
        await dbInst.collection('users').doc(uid).delete();
      }
      await currentUser.delete();
      emitTel('WARNING', 'Auth', 'ACCOUNT_DELETED', 'Deleted user cloud profile and Firebase Auth account');
      return { ok: true };
    } catch (err) {
      if (err && err.code === 'auth/requires-recent-login') {
        throw new Error('For security, please sign out and sign in again before deleting your Firebase account.');
      }
      throw new Error(friendlyAuthError(err));
    }
  }

  // ── Multi-Device Conflict Resolution Engine ──
  function mergeStatesWithConflictResolution(localState, remoteState) {
    if (!remoteState || typeof remoteState !== 'object') return localState;
    const local = localState || {};
    const remote = remoteState || {};
    let conflictResolved = false;

    const unionArr = (a, b, filterCustom = false) => {
      const merged = Array.from(new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]));
      return filterCustom ? merged.filter((id) => !String(id).startsWith('custom-')) : merged;
    };

    const localTs = Date.parse(local.updatedAt || '') || 0;
    const remoteTs = Date.parse(remote.updatedAt || '') || 0;
    if (localTs && remoteTs && Math.abs(localTs - remoteTs) > 500) conflictResolved = true;

    // 1. Reading Locations & Chapter Progress (newer updatedAt or further reading position wins per book)
    const locIds = new Set([
      ...Object.keys(local.readingLocations || {}),
      ...Object.keys(remote.readingLocations || {})
    ]);
    const mergedLocations = {};
    const mergedProgress = { ...(local.progress || {}) };
    const mergedChapterIdx = { ...(local.chapterIndex || {}) };

    for (const bid of locIds) {
      const lLoc = (local.readingLocations || {})[bid];
      const rLoc = (remote.readingLocations || {})[bid];
      if (lLoc && !rLoc) {
        mergedLocations[bid] = lLoc;
      } else if (!lLoc && rLoc) {
        mergedLocations[bid] = rLoc;
      } else if (lLoc && rLoc) {
        const lTime = Date.parse(lLoc.updatedAt || '') || 0;
        const rTime = Date.parse(rLoc.updatedAt || '') || 0;
        const lScore = (lLoc.chapterIdx || 0) * 10000 + (lLoc.blockIdx || 0) * 10 + (lLoc.pageIdx || 0);
        const rScore = (rLoc.chapterIdx || 0) * 10000 + (rLoc.blockIdx || 0) * 10 + (rLoc.pageIdx || 0);
        if (lScore !== rScore || lTime !== rTime) conflictResolved = true;
        const win = rTime > lTime || (rTime === lTime && rScore >= lScore) ? rLoc : lLoc;

        // Union-merge per-chapter accessedRanges & chapterMaxBlocks across devices so visited chapters/paragraphs are never lost
        const parseRangesStr = (str) => String(str || '')
          .split(',')
          .map(seg => seg.split('-').map(n => parseInt(n, 10)))
          .filter(pair => pair.length === 2 && Number.isInteger(pair[0]) && Number.isInteger(pair[1]) && pair[1] >= pair[0]);
        const mergeRangePairs = (pairs) => {
          if (!pairs.length) return '';
          const sorted = pairs.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
          const merged = [sorted[0].slice()];
          for (let i = 1; i < sorted.length; i++) {
            const last = merged[merged.length - 1];
            if (sorted[i][0] <= last[1] + 1) {
              last[1] = Math.max(last[1], sorted[i][1]);
            } else {
              merged.push(sorted[i].slice());
            }
          }
          return merged.slice(-20).map(p => `${p[0]}-${p[1]}`).join(',');
        };

        const mergedRanges = {};
        const lRanges = (lLoc.accessedRanges && typeof lLoc.accessedRanges === 'object') ? lLoc.accessedRanges : {};
        const rRanges = (rLoc.accessedRanges && typeof rLoc.accessedRanges === 'object') ? rLoc.accessedRanges : {};
        for (const chKey of new Set([...Object.keys(lRanges), ...Object.keys(rRanges)])) {
          const comb = mergeRangePairs([...parseRangesStr(lRanges[chKey]), ...parseRangesStr(rRanges[chKey])]);
          if (comb) mergedRanges[chKey] = comb;
        }

        const mergedMaxBlocks = {};
        const lMax = (lLoc.chapterMaxBlocks && typeof lLoc.chapterMaxBlocks === 'object') ? lLoc.chapterMaxBlocks : {};
        const rMax = (rLoc.chapterMaxBlocks && typeof rLoc.chapterMaxBlocks === 'object') ? rLoc.chapterMaxBlocks : {};
        for (const chKey of new Set([...Object.keys(lMax), ...Object.keys(rMax)])) {
          const lv = Number.isFinite(lMax[chKey]) ? lMax[chKey] : -1;
          const rv = Number.isFinite(rMax[chKey]) ? rMax[chKey] : -1;
          if (Math.max(lv, rv) >= 0) mergedMaxBlocks[chKey] = Math.max(lv, rv);
        }

        const mergedLoc = { ...win };
        if (Object.keys(mergedRanges).length) mergedLoc.accessedRanges = mergedRanges;
        if (Object.keys(mergedMaxBlocks).length) mergedLoc.chapterMaxBlocks = mergedMaxBlocks;
        if (lLoc.lastSession && rLoc.lastSession) {
          const lt = Date.parse(lLoc.lastSession.endedAt || lLoc.lastSession.updatedAt || '') || 0;
          const rt = Date.parse(rLoc.lastSession.endedAt || rLoc.lastSession.updatedAt || '') || 0;
          mergedLoc.lastSession = rt >= lt ? rLoc.lastSession : lLoc.lastSession;
        } else {
          mergedLoc.lastSession = win.lastSession || lLoc.lastSession || rLoc.lastSession || null;
        }

        mergedLocations[bid] = mergedLoc;
        mergedChapterIdx[bid] = win.chapterIdx || 0;
      }
    }
    for (const bid of new Set([...Object.keys(local.progress || {}), ...Object.keys(remote.progress || {})])) {
      const lp = Number((local.progress || {})[bid] || 0);
      const rp = Number((remote.progress || {})[bid] || 0);
      if (lp !== rp && lp > 0 && rp > 0) conflictResolved = true;
      mergedProgress[bid] = Math.max(lp, rp);
      if (mergedChapterIdx[bid] === undefined) {
        mergedChapterIdx[bid] = (remote.chapterIndex || {})[bid] ?? (local.chapterIndex || {})[bid] ?? 0;
      }
    }

    // 2. Collections Union by ID
    const colMap = new Map();
    for (const c of [...(local.collections || []), ...(remote.collections || [])]) {
      if (!c || !c.id) continue;
      if (!colMap.has(c.id)) {
        colMap.set(c.id, { ...c, bookIds: [...(c.bookIds || [])] });
      } else {
        const cur = colMap.get(c.id);
        cur.bookIds = unionArr(cur.bookIds, c.bookIds);
        conflictResolved = true;
      }
    }

    // 3. Reading Analytics & Goals Merge (Max Active Time per Day — Zero Fabrication)
    const lStats = local.readingStats || {};
    const rStats = remote.readingStats || {};
    const mergedDaily = { ...(lStats.dailySeconds || {}) };
    for (const [day, sec] of Object.entries(rStats.dailySeconds || {})) {
      mergedDaily[day] = Math.max(Number(mergedDaily[day] || 0), Number(sec || 0));
    }
    const mergedStats = {
      totalActiveSeconds: Math.max(Number(lStats.totalActiveSeconds || 0), Number(rStats.totalActiveSeconds || 0)),
      dailySeconds: mergedDaily,
      dailyMinutesGoal: remoteTs > localTs ? (rStats.dailyMinutesGoal || lStats.dailyMinutesGoal || 20) : (lStats.dailyMinutesGoal || rStats.dailyMinutesGoal || 20),
      monthlyBooksGoal: remoteTs > localTs ? (rStats.monthlyBooksGoal || lStats.monthlyBooksGoal || 2) : (lStats.monthlyBooksGoal || rStats.monthlyBooksGoal || 2),
      completedDates: { ...(lStats.completedDates || {}), ...(rStats.completedDates || {}) },
      chaptersCompleted: unionArr(lStats.chaptersCompleted, rStats.chaptersCompleted),
      remindersEnabled: Boolean(remoteTs > localTs ? rStats.remindersEnabled : lStats.remindersEnabled),
      reminderHour: lStats.reminderHour || rStats.reminderHour || 20
    };

    // 4. Bookmarks Union
    const mergedBookmarks = {};
    for (const bid of new Set([...Object.keys(local.bookmarks || {}), ...Object.keys(remote.bookmarks || {})])) {
      const seen = new Set();
      const out = [];
      for (const bm of [...((local.bookmarks || {})[bid] || []), ...((remote.bookmarks || {})[bid] || [])]) {
        const sig = `${bm.chapterIdx || 0}:${bm.pageIdx || 0}:${bm.quote || ''}`;
        if (!seen.has(sig)) {
          seen.add(sig);
          out.push(bm);
        }
      }
      mergedBookmarks[bid] = out;
    }

    // 5. Consented Highlights, Notes, Vocab & Character Notes
    const notesConsent = Boolean(remote.notesConsent ?? local.notesConsent);
    const dedupeBy = (arrA, arrB, keyFn) => {
      const map = new Map();
      for (const item of [...(arrA || []), ...(arrB || [])]) {
        const k = keyFn(item);
        if (!map.has(k)) map.set(k, item);
      }
      return Array.from(map.values());
    };

    const mergedCharNotes = { ...(local.characterNotes || {}) };
    if (notesConsent && remote.characterNotes) {
      for (const [bid, list] of Object.entries(remote.characterNotes || {})) {
        mergedCharNotes[bid] = dedupeBy(mergedCharNotes[bid], list, (c) => `${c.name}:${c.desc}`);
      }
    }

    const baseMigrated = global.HelixStorage.migrateUserState({
      ...local,
      ...(remoteTs > localTs ? { theme: remote.theme, readerPrefs: { ...(local.readerPrefs || {}), ...(remote.readerPrefs || {}) } } : {}),
      reading: unionArr(local.reading, remote.reading),
      wantToRead: unionArr(local.wantToRead, remote.wantToRead),
      completed: unionArr(local.completed, remote.completed),
      favorites: unionArr(local.favorites, remote.favorites),
      libraryBooks: unionArr(local.libraryBooks, remote.libraryBooks),
      recentBooks: unionArr(local.recentBooks, remote.recentBooks).slice(0, 15),
      interests: unionArr(local.interests, remote.interests),
      badges: unionArr(local.badges, remote.badges),
      collections: Array.from(colMap.values()),
      progress: mergedProgress,
      chapterIndex: mergedChapterIdx,
      readingLocations: mergedLocations,
      bookmarks: mergedBookmarks,
      readingStats: mergedStats,
      readingGoal: remoteTs > localTs
        ? (remote.readingGoal || (remote.goals && remote.goals.annualGoal) || local.readingGoal || 12)
        : (local.readingGoal || remote.readingGoal || (remote.goals && remote.goals.annualGoal) || 12),
      xp: Math.max(Number(local.xp || 0), Number(remote.xp || 0)),
      notesConsent,
      highlights: notesConsent ? dedupeBy(local.highlights, remote.highlights, (h) => `${h.bookId}:${h.chapterIdx}:${h.text}`) : (local.highlights || []),
      notes: notesConsent ? dedupeBy(local.notes, remote.notes, (n) => `${n.bookId}:${n.chapterIdx}:${n.note}`) : (local.notes || []),
      vocab: notesConsent ? dedupeBy(local.vocab, remote.vocab, (v) => String(v.word || '').toLowerCase()) : (local.vocab || []),
      universeConnections: notesConsent
        ? dedupeBy(local.universeConnections, remote.universeConnections, (u) => `${u.sourceId}:${u.targetId}:${u.relationLabel}`)
        : (local.universeConnections || []),
      readingInsights: notesConsent
        ? dedupeBy(local.readingInsights, remote.readingInsights, (r) => `${r.id || r.title}:${r.body}`)
        : (local.readingInsights || []),
      vaultConnections: notesConsent
        ? dedupeBy(local.vaultConnections, remote.vaultConnections, (v) => `${v.sourceUid}:${v.targetUid}:${v.label}`)
        : (local.vaultConnections || []),
      characterNotes: mergedCharNotes,
      updatedAt: new Date().toISOString()
    });

    if (conflictResolved) {
      syncDiag.conflictMergesCount++;
      syncDiag.lastConflictAt = new Date().toISOString();
      notifySyncListeners();
      emitTel('INFO', 'Database', 'SYNC_CONFLICT_RESOLVED', 'Merged multi-device cloud and local state using conflict resolution rules');
    }
    return baseMigrated;
  }

  function scheduleSyncRetry(appState) {
    pendingSyncStateSnapshot = appState;
    syncDiag.pendingOfflineSync = true;
    clearTimeout(retryTimer);
    if (!navigator.onLine) {
      syncDiag.state = 'offline_queued';
      notifySyncListeners();
      return;
    }
    if (syncDiag.retryCount >= 3) {
      syncDiag.state = 'error';
      notifySyncListeners();
      return;
    }
    syncDiag.retryCount++;
    const delayMs = 3000 * Math.pow(3, syncDiag.retryCount - 1);
    syncDiag.state = 'retry_scheduled';
    notifySyncListeners();
    retryTimer = setTimeout(() => {
      flushPendingSync();
    }, delayMs);
  }

  async function flushPendingSync() {
    if (!pendingSyncStateSnapshot || !dbInst || !currentUser || !navigator.onLine) return { ok: false, reason: 'unavailable' };
    const snap = pendingSyncStateSnapshot;
    pendingSyncStateSnapshot = null;
    return syncUserStateToCloud(snap);
  }

  // ── Cloud Firestore Personal Sync (Strictly UID-Scoped, No Private Imports) ──
  async function syncUserStateToCloud(appState) {
    if (!appState) return { ok: false, reason: 'no_state' };
    if (!dbInst || !currentUser) {
      syncDiag.state = activeMode === 'local' ? 'local' : 'idle';
      notifySyncListeners();
      return { ok: false, reason: 'not_connected' };
    }
    if (!navigator.onLine) {
      scheduleSyncRetry(appState);
      return { ok: false, queued: true, reason: 'offline' };
    }
    const start = performance.now();
    syncDiag.state = 'syncing';
    notifySyncListeners();
    try {
      const uid = currentUser.uid;
      const nowIso = new Date().toISOString();
      const displayNameClean = String(currentUser.displayName || (global.HelixApp && global.HelixApp.currentUser) || 'Helix Member').trim().slice(0, 80);
      const safeDoc = {
        uid,
        displayName: displayNameClean,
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
        readingGoal: Number(appState.readingGoal || 12),
        goals: { ...(appState.goals || {}), annualGoal: appState.readingGoal || 12 },
        interests: Array.isArray(appState.interests) ? appState.interests : [],
        xp: Number(appState.xp || 0),
        badges: Array.isArray(appState.badges) ? appState.badges : [],
        notesConsent: Boolean(appState.notesConsent),
        updatedAt: nowIso,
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
          characterNotes: appState.characterNotes || {},
          tags: {
            ...(appState.tags || {}),
            _universeConnections: Array.isArray(appState.universeConnections) ? appState.universeConnections : [],
            _vaultInsights: Array.isArray(appState.readingInsights) ? appState.readingInsights : [],
            _vaultLinks: Array.isArray(appState.vaultConnections) ? appState.vaultConnections : []
          },
          updatedAt: nowIso
        }, { merge: true });
      }

      const latencyMs = Math.round(performance.now() - start);
      lastConnectedAt = nowIso;
      lastConnectionLatencyMs = latencyMs;
      syncDiag.state = 'synced';
      syncDiag.lastSyncAt = nowIso;
      syncDiag.lastSyncLatencyMs = latencyMs;
      syncDiag.retryCount = 0;
      syncDiag.pendingOfflineSync = false;
      syncDiag.lastSyncError = '';
      if (global.HelixTelemetry && typeof global.HelixTelemetry.recordSyncPerf === 'function') {
        global.HelixTelemetry.recordSyncPerf(latencyMs, true);
      }
      notifySyncListeners();
      emitTel('SUCCESS', 'Database', 'CLOUD_SYNC', `Synced library & progress to Cloud Firestore (${latencyMs} ms)`, { durationMs: latencyMs });
      return { ok: true, latencyMs };
    } catch (err) {
      const latencyMs = Math.round(performance.now() - start);
      lastErrorMsg = (err && err.message) || 'Firestore write failed';
      syncDiag.lastSyncError = (global.HelixTelemetry && global.HelixTelemetry.redactString(lastErrorMsg)) || lastErrorMsg;
      if (global.HelixTelemetry && typeof global.HelixTelemetry.recordSyncPerf === 'function') {
        global.HelixTelemetry.recordSyncPerf(latencyMs, false);
      }
      scheduleSyncRetry(appState);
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
          if (data.tags && Array.isArray(data.tags._universeConnections)) {
            data.universeConnections = data.tags._universeConnections;
          }
          if (data.tags && Array.isArray(data.tags._vaultInsights)) {
            data.readingInsights = data.tags._vaultInsights;
          }
          if (data.tags && Array.isArray(data.tags._vaultLinks)) {
            data.vaultConnections = data.tags._vaultLinks;
          }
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

    const cleanMeta = {};
    if (ev.meta && typeof ev.meta === 'object') {
      const ALLOW_META = new Set(['cacheHit', 'ok', 'provider', 'providerCount', 'resultCount', 'tokenCount', 'engine', 'format', 'chapterCount', 'totalPages', 'flag', 'enabled']);
      for (const [mk, mv] of Object.entries(ev.meta)) {
        if (ALLOW_META.has(mk) && (typeof mv === 'string' || typeof mv === 'number' || typeof mv === 'boolean')) {
          cleanMeta[mk] = typeof mv === 'string' ? mv.slice(0, 60) : mv;
        }
      }
    }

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
      appVersion: ev.appVersion || '',
      meta: cleanMeta,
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
      const eventsRef = rtdbInst.ref('telemetry_live/events');
      const updates = {};
      for (const item of batch) {
        const key = eventsRef.push().key;
        updates[key] = item;
      }
      await eventsRef.update(updates);
    } catch (_) {
      // Drop silently if rate-limited or disconnected; local observability buffer retains copy
    }
  }

  async function authenticateDeveloper(email, password) {
    await init();
    if (!devAuthInst) {
      throw new Error('Firebase Developer Authentication is not configured for helix-reader-v2.');
    }
    const cleanEmail = String(email || '').trim();
    const pw = String(password || '');
    if (!cleanEmail || !cleanEmail.includes('@') || pw.length < 6) {
      throw new Error('Enter your authorized developer email and password (minimum 6 characters).');
    }
    try {
      let signedUser = null;
      if (devAuthInst.currentUser && devAuthInst.currentUser.email && devAuthInst.currentUser.email.toLowerCase() === cleanEmail.toLowerCase()) {
        const cred = global.firebase.auth.EmailAuthProvider.credential(cleanEmail, pw);
        const res = await devAuthInst.currentUser.reauthenticateWithCredential(cred);
        signedUser = res.user;
      } else {
        const res = await devAuthInst.signInWithEmailAndPassword(cleanEmail, pw);
        signedUser = res.user;
      }
      const tokenRes = await signedUser.getIdTokenResult(true);
      const claims = (tokenRes && tokenRes.claims) || {};
      if (!hasRoleClaim(claims)) {
        const rejectedUid = signedUser.uid;
        await devAuthInst.signOut().catch(() => {});
        devCurrentUser = null;
        devIsAuthorizedClaim = false;
        devSessionExpiresAt = 0;
        emitTel('WARNING', 'Security', 'DEV_AUTH_DENIED', `Rejected non-developer account attempt (UID missing admin/developer claim)`);
        const err = new Error(`Access denied: Firebase account verified (UID: ${rejectedUid}), but lacks server-assigned admin/developer Custom Claim.`);
        err.code = 'auth/missing-developer-claim';
        err.uid = rejectedUid;
        throw err;
      }
      devCurrentUser = signedUser;
      devIsAuthorizedClaim = true;
      devSessionExpiresAt = Date.now() + DEV_SESSION_TTL_MS;
      notifyAuthListeners();
      emitTel('SUCCESS', 'Security', 'DEV_AUTH_OK', 'Authorized developer session started via Firebase Custom Claims');
      return { ok: true, uid: signedUser.uid, claims, expiresAt: devSessionExpiresAt };
    } catch (err) {
      if (err && err.code === 'auth/missing-developer-claim') throw err;
      emitTel('WARNING', 'Security', 'DEV_AUTH_DENIED', `Developer authentication failed (${err?.code || 'invalid_credentials'})`);
      throw new Error(friendlyAuthError(err));
    }
  }

  function subscribeAdminLiveTelemetry(onEvents, onError) {
    const ctx = getPrivilegedRtdbContext();
    if (!ctx) {
      if (typeof onError === 'function') {
        onError(new Error('Administrator privilege denied: Sign in with an authorized Firebase developer account (admin/developer Custom Claim required).'));
      }
      return () => {};
    }
    const ref = ctx.rtdb.ref('telemetry_live/events').limitToLast(250);
    const handler = (snap) => {
      if (!isDeveloperAuthorized()) {
        try { ref.off('value', handler); } catch (_) {}
        return;
      }
      const val = snap.val() || {};
      const list = Object.entries(val).map(([key, item]) => ({ ...item, _fbKey: key })).reverse();
      if (typeof onEvents === 'function') onEvents(list);
    };
    const errHandler = (err) => {
      if (typeof onError === 'function') onError(err);
    };
    ref.on('value', handler, errHandler);
    const unsub = () => {
      try { ref.off('value', handler); } catch (_) {}
      activeAdminTelemetryUnsubs.delete(unsub);
    };
    activeAdminTelemetryUnsubs.add(unsub);
    return unsub;
  }

  function subscribeAdminLivePresence(onPresence, onError) {
    const ctx = getPrivilegedRtdbContext();
    if (!ctx) {
      if (typeof onError === 'function') {
        onError(new Error('Administrator privilege denied: Firebase Auth Custom Claim (admin/developer) is required.'));
      }
      return () => {};
    }
    const ref = ctx.rtdb.ref('telemetry_live/presence');
    const handler = (snap) => {
      if (!isDeveloperAuthorized()) {
        try { ref.off('value', handler); } catch (_) {}
        return;
      }
      const val = snap.val() || {};
      const sessions = Object.values(val);
      if (typeof onPresence === 'function') onPresence(sessions);
    };
    const errHandler = (err) => {
      if (typeof onError === 'function') onError(err);
    };
    ref.on('value', handler, errHandler);
    const unsub = () => {
      try { ref.off('value', handler); } catch (_) {}
      activeAdminTelemetryUnsubs.delete(unsub);
    };
    activeAdminTelemetryUnsubs.add(unsub);
    return unsub;
  }

  async function clearAdminRemoteTelemetry() {
    const ctx = getPrivilegedRtdbContext();
    if (!ctx) {
      throw new Error('Unauthorized: Server-verified admin/developer custom claim is required to clear centralized telemetry.');
    }
    await ctx.rtdb.ref('telemetry_live/events').remove();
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
        lastConnectedAt = new Date().toISOString();
        lastConnectionLatencyMs = res.firestoreLatencyMs;
      } catch (e) {
        res.firestoreError = e?.code || e?.message || 'denied';
        lastErrorMsg = res.firestoreError;
      }
    }
    if (rtdbInst) {
      const t1 = performance.now();
      try {
        const connected = await new Promise((resolve) => {
          const infoRef = rtdbInst.ref('.info/connected');
          let settled = false;
          const finish = (val) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { infoRef.off('value', handler); } catch (_) {}
            resolve(val);
          };
          const handler = (snap) => {
            if (snap && snap.val() === true) finish(true);
          };
          const timer = setTimeout(() => finish(false), 4500);
          infoRef.on('value', handler);
        });
        res.rtdbOk = Boolean(connected);
        res.rtdbLatencyMs = Math.round(performance.now() - t1);
        if (res.rtdbOk) {
          lastConnectedAt = new Date().toISOString();
          lastConnectionLatencyMs = lastConnectionLatencyMs ?? res.rtdbLatencyMs;
        }
      } catch (e) {
        res.rtdbError = e?.message || 'disconnected';
        lastErrorMsg = res.rtdbError;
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

  global.addEventListener('online', () => { flushPendingSync(); });
  global.addEventListener('pagehide', () => { flushTelemetryBatch(); flushPendingSync(); });

  global.HelixFirebase = {
    init,
    getStatus,
    saveRuntimeConfig,
    refreshTokenAndClaims,
    isDeveloperAuthorized,
    getDeveloperSessionRemainingMs,
    authenticateDeveloper,
    exitDeveloperSession,
    subscribeAuth,
    subscribeSyncStatus,
    getSyncDiagnostics,
    mergeStatesWithConflictResolution,
    flushPendingSync,
    updateProfileName,
    deleteAccountAndData,
    signInWithGoogle,
    signInWithGitHub,
    linkOAuthProvider,
    completePendingAccountLink,
    getPendingAccountLink,
    clearPendingAccountLink,
    friendlyAuthError,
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
    subscribeAdminLivePresence,
    clearAdminRemoteTelemetry,
    testConnectivity,
    getReadingRoomsContext: () => ({
      rtdb: rtdbInst,
      user: currentUser,
      status: getStatus()
    })
  };
})(window);
