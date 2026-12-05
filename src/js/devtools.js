/* ==========================================================================
   Helix Reader V2 — Developer Mode & Comprehensive Developer Control Centre
   Restores 5-click brand logo Developer Mode activation without hardcoded
   plaintext passcodes. Drives System Info, Feature Flags, API Diagnostics,
   Storage Management, Reader Diagnostics & Sanitized Debugging Tools.
   ========================================================================== */
(function (global) {
  'use strict';

  const DEV_PASSKEY_STORAGE = 'helix_v2_dev_passkey';
  const APP_VERSION = '2.4.0';
  const BUILD_VERSION = '2026.12.03-helix-v2';
  const GIT_COMMIT = 'helix-v2 (clone-isolated)';

  let logoClicks = 0;
  let logoResetTimer = null;
  let uptimeTimer = null;

  function getSavedPasskeyRecord() {
    try {
      const raw = global.localStorage.getItem(DEV_PASSKEY_STORAGE);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function hasDevPasskey() {
    const rec = getSavedPasskeyRecord();
    return Boolean(rec && rec.passwordHash && rec.passwordSalt);
  }

  async function configureOrVerifyPasskey(passkeyInput) {
    const val = String(passkeyInput || '').trim();
    if (val.length < 6) {
      throw new Error('Developer passkey must be at least 6 characters.');
    }
    const existing = getSavedPasskeyRecord();
    if (!existing) {
      const derived = await global.HelixSecurity.hashPassword(val);
      const record = { passwordHash: derived.hash, passwordSalt: derived.salt, alg: derived.alg, createdAt: new Date().toISOString() };
      global.localStorage.setItem(DEV_PASSKEY_STORAGE, JSON.stringify(record));
      return { ok: true, setup: true };
    }
    const ok = await global.HelixSecurity.verifyPassword(val, existing);
    if (!ok) {
      if (global.HelixTelemetry) {
        global.HelixTelemetry.emit('WARNING', 'Security', 'DEV_AUTH_DENIED', 'Rejected invalid developer passkey attempt');
      }
      throw new Error('Access denied: Incorrect developer passkey.');
    }
    return { ok: true, setup: false };
  }

  function closeDevAuthModal() {
    const modal = document.getElementById('dev-auth-modal');
    if (modal) modal.classList.remove('show');
    const inp = document.getElementById('dev-passkey-input');
    if (inp) inp.value = '';
  }

  function promptUnlockAndOpen() {
    const fbStatus = global.HelixFirebase && global.HelixFirebase.getStatus();
    if (fbStatus && fbStatus.isAdmin) {
      setDevMode(true, true);
      return;
    }
    const modal = document.getElementById('dev-auth-modal');
    const desc = document.getElementById('dev-auth-desc');
    const btn = document.getElementById('dev-auth-submit-btn');
    const errEl = document.getElementById('dev-auth-error');
    if (errEl) errEl.textContent = '';
    if (!modal) {
      return;
    }
    const configured = hasDevPasskey();
    if (desc) {
      desc.textContent = configured
        ? 'Enter your clone PBKDF2-SHA256 Developer Passkey (or sign in with a Firebase Admin Custom Claim account) to unlock Developer Tools.'
        : 'No local Developer Passkey is configured yet. Create a private clone Developer Passkey (min 6 characters, stored salted PBKDF2-SHA256) to protect Developer Settings & Local Monitor.';
    }
    if (btn) btn.textContent = configured ? 'Verify & Unlock' : 'Save Passkey & Unlock';
    const uidHint = document.getElementById('dev-auth-uid-hint');
    if (uidHint) {
      uidHint.textContent = (fbStatus && fbStatus.signedIn && !fbStatus.isAnonymous)
        ? `Signed into Firebase UID: ${fbStatus.uid} (Admin claim: ${fbStatus.isAdmin ? 'YES' : 'NO — grant via set_admin_claim.mjs'})`
        : 'Sign in with a Firebase Admin account (custom claim admin=true) to access centralized RTDB logs.';
    }
    modal.classList.add('show');
    setTimeout(() => document.getElementById('dev-passkey-input')?.focus(), 40);
  }

  async function verifyAdminAndUnlockFromFirebase() {
    const errEl = document.getElementById('dev-auth-error');
    const uidHint = document.getElementById('dev-auth-uid-hint');
    if (!global.HelixFirebase) throw new Error('Firebase module not initialized.');
    const claims = await global.HelixFirebase.refreshTokenAndClaims();
    const st = global.HelixFirebase.getStatus();
    if (claims && claims.isAdmin) {
      closeDevAuthModal();
      setDevMode(true, true);
      if (global.HelixTelemetry) {
        global.HelixTelemetry.emit('SUCCESS', 'Security', 'DEV_AUTH_OK', 'Verified Firebase Admin Custom Claim & unlocked Developer Mode');
      }
      return true;
    }
    const uidText = st.uid ? ` Your Firebase UID is ${st.uid}. Grant admin claim via: node scripts/set_admin_claim.mjs ${st.uid} true` : '';
    if (uidHint && st.uid) {
      uidHint.textContent = `Signed into Firebase UID: ${st.uid} (No admin claim yet). Run: node scripts/set_admin_claim.mjs ${st.uid} true`;
    }
    const msg = `Firebase account authenticated, but Admin Custom Claim (admin === true) is missing.${uidText}`;
    if (errEl) errEl.textContent = msg;
    global.HelixApp?.showNotification('Signed in, but account lacks admin === true claim.');
    return false;
  }

  async function submitFirebaseDevAuth(e) {
    if (e) e.preventDefault();
    const email = (document.getElementById('dev-fb-email')?.value || '').trim();
    const pw = document.getElementById('dev-fb-password')?.value || '';
    const errEl = document.getElementById('dev-auth-error');
    if (errEl) errEl.textContent = '';
    try {
      await global.HelixFirebase.signInWithEmail(email, pw);
      return await verifyAdminAndUnlockFromFirebase();
    } catch (err) {
      if (errEl) errEl.textContent = err.message || 'Firebase authentication failed.';
      return false;
    }
  }

  async function unlockWithGoogleAdmin() {
    const errEl = document.getElementById('dev-auth-error');
    if (errEl) errEl.textContent = '';
    try {
      const user = await global.HelixFirebase.signInWithGoogle();
      if (user) {
        return await verifyAdminAndUnlockFromFirebase();
      }
      return false;
    } catch (err) {
      if (errEl) errEl.textContent = err.message || 'Google Admin sign-in failed.';
      return false;
    }
  }

  async function submitDevAuth(e) {
    if (e) e.preventDefault();
    const inp = document.getElementById('dev-passkey-input');
    const errEl = document.getElementById('dev-auth-error');
    if (errEl) errEl.textContent = '';
    try {
      const res = await configureOrVerifyPasskey(inp ? inp.value : '');
      closeDevAuthModal();
      setDevMode(true, true);
      if (global.HelixTelemetry) {
        global.HelixTelemetry.emit('SUCCESS', 'Security', 'DEV_AUTH_OK', res.setup ? 'Configured clone developer passkey & unlocked Dev Mode' : 'Verified developer passkey & unlocked Dev Mode');
      }
      return true;
    } catch (err) {
      if (errEl) errEl.textContent = err.message || 'Verification failed.';
      global.HelixApp?.showNotification(err.message || 'Verification failed.');
      return false;
    }
  }

  function isDevMode() {
    return global.HelixTelemetry ? global.HelixTelemetry.isDevModeEnabled() : false;
  }

  function syncDevNavVisibility() {
    const active = isDevMode();
    ['sb-developer', 'dropdown-dev-settings', 'dropdown-dev-monitor', 'mb-more-developer'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = active ? '' : 'none';
    });
  }

  function setDevMode(enabled, navigateToDev = false) {
    if (global.HelixTelemetry) {
      global.HelixTelemetry.setDevModeEnabled(Boolean(enabled));
    }
    syncDevNavVisibility();
    if (global.HelixApp) {
      global.HelixApp.showNotification(
        enabled
          ? 'Developer Mode activated — Developer Settings & Live Monitor unlocked.'
          : 'Developer Mode deactivated.'
      );
      if (enabled && navigateToDev) {
        global.HelixApp.navigate('developer');
      } else if (!enabled && global.HelixApp.currentPage === 'developer') {
        global.HelixApp.navigate('settings');
      } else if (global.HelixApp.currentPage === 'settings') {
        global.HelixApp.renderSettingsPage();
      }
    }
  }

  function handleLogoClick() {
    logoClicks++;
    clearTimeout(logoResetTimer);
    logoResetTimer = setTimeout(() => { logoClicks = 0; }, 2400);

    if (logoClicks >= 5) {
      logoClicks = 0;
      if (isDevMode()) {
        setDevMode(false, false);
      } else {
        promptUnlockAndOpen();
      }
      return;
    }
    if (global.HelixApp) {
      if (logoClicks >= 3 && !isDevMode()) {
        global.HelixApp.showNotification(`Developer Auth: ${5 - logoClicks} more brand click${5 - logoClicks === 1 ? '' : 's'}...`);
      } else {
        global.HelixApp.navigate('home');
      }
    }
  }

  function parseOsBrowser() {
    const ua = navigator.userAgent || 'Unknown Browser';
    let os = navigator.platform || 'Unknown OS';
    if (/Mac/i.test(ua)) os = 'macOS';
    else if (/Win/i.test(ua)) os = 'Windows';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS / iPadOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let browser = 'Web Browser';
    const edg = ua.match(/Edg\/([\d.]+)/);
    const chrome = ua.match(/Chrome\/([\d.]+)/);
    const firefox = ua.match(/Firefox\/([\d.]+)/);
    const safari = ua.match(/Version\/([\d.]+).*Safari/);
    if (edg) browser = `Edge ${edg[1]}`;
    else if (chrome) browser = `Chrome ${chrome[1]}`;
    else if (firefox) browser = `Firefox ${firefox[1]}`;
    else if (safari) browser = `Safari ${safari[1]}`;
    return { os, browser, ua };
  }

  function formatUptime(sec) {
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}h ${m}m ${s}s`;
  }

  function measureLocalStorageBytes() {
    let bytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        const v = localStorage.getItem(k) || '';
        bytes += (k.length + v.length) * 2;
      }
    } catch (_) {}
    return bytes;
  }

  async function measureCacheStorageStats() {
    if (!('caches' in window)) return { names: [], totalBytes: 0, entryCount: 0 };
    try {
      const names = await caches.keys();
      let totalBytes = 0;
      let entryCount = 0;
      for (const n of names) {
        const cache = await caches.open(n);
        const reqs = await cache.keys();
        entryCount += reqs.length;
        for (const req of reqs.slice(0, 60)) {
          const resp = await cache.match(req);
          if (resp) {
            const cl = parseInt(resp.headers.get('content-length') || '0', 10);
            if (cl > 0) totalBytes += cl;
            else {
              try { totalBytes += (await resp.clone().arrayBuffer()).byteLength; } catch (_) {}
            }
          }
        }
      }
      return { names, totalBytes, entryCount };
    } catch (_) {
      return { names: [], totalBytes: 0, entryCount: 0 };
    }
  }

  function getSanitizedStateSnapshot() {
    const app = global.HelixApp;
    const st = (app && app.state) || {};
    return {
      schemaVersion: st.schemaVersion || 2,
      theme: st.theme,
      activeUserType: app && app.currentUser === 'Guest Reader' ? 'Guest' : 'Local Profile (Redacted)',
      catalogCount: (app && app.masterBooks && app.masterBooks.length) || 0,
      customBooksCount: (app && app.customBooks && app.customBooks.length) || 0,
      shelves: {
        readingCount: (st.reading || []).length,
        wantToReadCount: (st.wantToRead || []).length,
        completedCount: (st.completed || []).length,
        favoritesCount: (st.favorites || []).length,
        collectionsCount: (st.collections || []).length
      },
      annotationsMeta: {
        highlightsCount: (st.highlights || []).length + ' [TEXT REDACTED]',
        notesCount: (st.notes || []).length + ' [TEXT REDACTED]',
        vocabCount: (st.vocab || []).length,
        recentSearches: '[REDACTED]'
      },
      progressRecords: Object.keys(st.readingLocations || {}).length,
      readerPrefs: st.readerPrefs || {},
      featureFlags: global.HelixTelemetry ? global.HelixTelemetry.loadFlags() : {}
    };
  }

  async function renderDeveloperPage() {
    const target = document.getElementById('developer-content-target');
    if (!target) return;
    const { escapeHtml } = global.HelixSecurity;
    if (!isDevMode()) {
      target.innerHTML = `
        <div class="editorial-card" style="max-width:620px; margin:2rem auto; text-align:center;">
          <div class="welcome-eyebrow">Developer Control Centre</div>
          <h1 class="section-heading-lg" style="margin-bottom:0.5rem;">Developer Mode Locked</h1>
          <p style="font-size:0.88rem; color:var(--text2); margin-bottom:1.1rem;">Click the Helix Reader sidebar logo 5 times quickly or unlock Developer Mode below to inspect local diagnostics, API status, feature flags, and the Live Telemetry Monitor.</p>
          <div style="display:flex; justify-content:center; gap:0.65rem;">
            <button class="btn-primary btn-sm" onclick="HelixDevTools.promptUnlockAndOpen()">Unlock Developer Mode</button>
            <button class="btn-secondary btn-sm" onclick="HelixApp.navigate('settings')">Back to Settings</button>
          </div>
        </div>`;
      return;
    }
    const tel = global.HelixTelemetry;
    const flags = tel ? tel.loadFlags() : {};
    const metrics = tel ? tel.getMetrics() : { providers: {}, cacheHits: 0, cacheMisses: 0 };
    const events = tel ? tel.getEvents() : [];
    const recentErrors = events.filter((e) => e.severity === 'ERROR' || e.severity === 'CRITICAL').slice(0, 12);
    const { os, browser } = parseOsBrowser();
    const envName = /github\.io$/i.test(location.hostname)
      ? 'Production Static (GitHub Pages)'
      : (/127\.0\.0\.1|localhost/.test(location.hostname) ? 'Local Development Server' : location.origin);

    const readerInfo = global.HelixReader ? global.HelixReader.getReaderStateInfo() : {};
    const diag = metrics.lastReaderDiag || {};
    const activeBook = global.HelixReader ? global.HelixReader.getActiveBook() : null;

    let swSummary = 'Not supported in browser';
    if ('serviceWorker' in navigator) {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        swSummary = regs.length
          ? regs.map((r) => `Active (${r.scope})`).join(', ')
          : 'Unregistered / Pending';
      } catch (_) {
        swSummary = 'Restricted';
      }
    }

    const lsBytes = measureLocalStorageBytes();
    const idbStats = await global.HelixStorage.getOfflineStorageStats();
    const cacheStats = await measureCacheStorageStats();
    const fbStatus = global.HelixFirebase ? global.HelixFirebase.getStatus() : { mode: 'local', configured: false, projectId: 'Unconfigured', firestoreStatus: 'unconfigured', rtdbStatus: 'unconfigured', isAdmin: false };
    const syncDiag = (global.HelixFirebase && global.HelixFirebase.getSyncDiagnostics()) || {
      state: 'local', lastSyncAt: null, lastSyncLatencyMs: 0, retryCount: 0, pendingOfflineSync: false, conflictMergesCount: 0, lastSyncError: ''
    };
    const totalReq = metrics.totalRequests || 0;
    const cacheTotal = (metrics.cacheHits || 0) + (metrics.cacheMisses || 0);
    const globalCacheRate = cacheTotal > 0 ? Math.round((metrics.cacheHits / cacheTotal) * 100) : 0;

    const flagMeta = [
      { key: 'debugLogging', label: 'Debug Logging', desc: 'Emit verbose DEBUG events into observability stream & console.' },
      { key: 'performanceMonitoring', label: 'Performance Monitoring', desc: 'Record API latency, reader initialization duration & resource timings.' },
      { key: 'readerDiagnosticsOverlay', label: 'Reader Diagnostics HUD', desc: 'Display non-intrusive engine/chapter/anchor HUD overlay inside Studio Reader.' },
      { key: 'experimentalFederatedSources', label: 'Experimental Open Access Sources (DOAB & Standard Ebooks)', desc: 'Include Directory of Open Access Books & Standard Ebooks adapters in Global Search.' },
      { key: 'experimentalReaderTypography', label: 'Experimental Optical Kerning', desc: 'Enable OpenType kerning & contextual ligatures in Studio Reader body.' },
      { key: 'offlineSimulation', label: 'Offline Fetch Simulation (Diagnostics Only)', desc: 'Simulate offline provider fallback during diagnostic tests without changing OS network.' }
    ];

    target.innerHTML = `
      <div class="welcome-banner" style="margin-bottom:1.25rem;">
        <div>
          <div class="welcome-eyebrow">Developer Control Centre · Clone Isolation Active</div>
          <h1 class="section-heading-lg">Developer Settings</h1>
          <p class="welcome-sub">Local browser diagnostics, non-security feature flags, federated provider probes, and sanitized observability tools.</p>
        </div>
        <div style="display:flex; gap:0.55rem; flex-wrap:wrap;">
          <a class="btn-primary btn-sm" href="monitor.html" target="_blank" rel="noopener noreferrer">Open Live Monitor ↗</a>
          <button class="btn-secondary btn-sm" onclick="HelixDevTools.setDevMode(false, false)">Disable Dev Mode</button>
        </div>
      </div>

      <div class="dev-grid-2" style="margin-bottom:1.25rem;">
        <div class="editorial-card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
            <h3 class="section-heading">1. System Information</h3>
            <span class="status-tag">${navigator.onLine ? 'Online' : 'Offline'}</span>
          </div>
          <div class="dev-kv-grid">
            <div><span class="meta-cell-label">App Version</span><div class="dev-mono">${escapeHtml(APP_VERSION)}</div></div>
            <div><span class="meta-cell-label">Build ID</span><div class="dev-mono">${escapeHtml(BUILD_VERSION)}</div></div>
            <div><span class="meta-cell-label">Git Commit</span><div class="dev-mono">${escapeHtml(GIT_COMMIT)}</div></div>
            <div><span class="meta-cell-label">Environment</span><div class="dev-mono">${escapeHtml(envName)}</div></div>
            <div><span class="meta-cell-label">Browser / OS</span><div class="dev-mono">${escapeHtml(browser)} · ${escapeHtml(os)}</div></div>
            <div><span class="meta-cell-label">Uptime</span><div class="dev-mono" id="dev-uptime-val">${formatUptime(tel ? tel.getUptimeSeconds() : 0)}</div></div>
            <div style="grid-column:1/-1;"><span class="meta-cell-label">Service Worker</span><div class="dev-mono">${escapeHtml(swSummary)}</div></div>
          </div>
        </div>

        <div class="editorial-card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
            <h3 class="section-heading">2. Feature Flags</h3>
            <button class="btn-secondary btn-sm" onclick="HelixDevTools.resetDeveloperFlags()">Reset Flags</button>
          </div>
          <p style="font-size:0.78rem; color:var(--text3); margin-bottom:0.75rem;">Feature flags and Developer Mode are client UI diagnostics ONLY and NEVER grant server administrator roles or bypass security/auth/copyright checks.</p>
          <div style="display:flex; flex-direction:column; gap:0.55rem;">
            ${flagMeta
              .map(
                (f) => `
              <label class="dev-flag-row">
                <div>
                  <div style="font-weight:700; font-size:0.84rem;">${escapeHtml(f.label)}</div>
                  <div style="font-size:0.74rem; color:var(--text3);">${escapeHtml(f.desc)}</div>
                </div>
                <input type="checkbox" ${flags[f.key] ? 'checked' : ''} data-flag="${escapeHtml(f.key)}" onchange="HelixDevTools.toggleFlag(this.dataset.flag, this.checked)" style="width:18px; height:18px; accent-color:var(--accent);" />
              </label>`
              )
              .join('')}
            <label class="dev-flag-row">
              <div>
                <div style="font-weight:700; font-size:0.84rem;">Local Sign-In Audit Logging</div>
                <div style="font-size:0.74rem; color:var(--text3);">Store strictly on-device session log entries (Settings synced).</div>
              </div>
              <input type="checkbox" ${global.HelixStorage && global.HelixStorage.isTelemetryEnabled() ? 'checked' : ''} onchange="HelixStorage.setTelemetryEnabled(this.checked); HelixApp?.renderSettingsPage();" style="width:18px; height:18px; accent-color:var(--accent);" />
            </label>
            <label class="dev-flag-row">
              <div>
                <div style="font-weight:700; font-size:0.84rem;">Authorized Cloud Diagnostics Consent</div>
                <div style="font-size:0.74rem; color:var(--text3);">Allow sanitized diagnostic batching to Clone Firebase RTDB (zero PII).</div>
              </div>
              <input type="checkbox" ${tel && tel.hasCloudConsent() ? 'checked' : ''} onchange="HelixTelemetry.setCloudConsent(this.checked); HelixDevTools.renderDeveloperPage();" style="width:18px; height:18px; accent-color:var(--accent);" />
            </label>
          </div>
        </div>
      </div>

      <div class="editorial-card" style="margin-bottom:1.25rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.6rem; margin-bottom:0.85rem;">
          <div>
            <h3 class="section-heading">2b. Firebase Health, Auth &amp; Database Diagnostics</h3>
            <span style="font-size:0.78rem; color:var(--text3);">Server-enforced Custom Claim administration · Clone Project Isolation active (upstream production blocked)</span>
          </div>
          <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
            <button class="btn-primary btn-sm" onclick="HelixDevTools.testFirebaseConnectivity()">Check Firebase Connectivity</button>
            <button class="btn-secondary btn-sm" onclick="HelixDevTools.refreshAdminClaims()">Refresh Admin Claims</button>
          </div>
        </div>
        <div class="dev-kv-grid" style="margin-bottom:0.9rem;">
          <div><span class="meta-cell-label">Firebase Mode</span><div class="dev-mono">${escapeHtml(fbStatus.mode.toUpperCase())} (${escapeHtml(fbStatus.configSource || 'unconfigured')})</div></div>
          <div><span class="meta-cell-label">Clone Project ID</span><div class="dev-mono">${escapeHtml(fbStatus.projectId || 'Unconfigured')}</div></div>
          <div><span class="meta-cell-label">Auth Domain</span><div class="dev-mono">${escapeHtml(fbStatus.authDomain || 'Unconfigured')}</div></div>
          <div><span class="meta-cell-label">Realtime Database URL</span><div class="dev-mono">${escapeHtml(fbStatus.databaseURL || 'Unconfigured')}</div></div>
          <div><span class="meta-cell-label">OAuth Callback URL</span><div class="dev-mono">${escapeHtml(fbStatus.oauthCallbackUrl || 'Unconfigured')}</div></div>
          <div><span class="meta-cell-label">Auth Provider / UID</span><div class="dev-mono">${fbStatus.signedIn ? escapeHtml(`${fbStatus.providerId} (${fbStatus.uid.slice(0, 10)}...)`) : 'Not signed in (Local Fallback)'}</div></div>
          <div><span class="meta-cell-label">Email Verified</span><div class="dev-mono">${fbStatus.signedIn ? (fbStatus.emailVerified ? 'Verified' : (fbStatus.isAnonymous ? 'Guest / Anonymous' : 'Unverified')) : '—'}</div></div>
          <div><span class="meta-cell-label">Server Admin Claim</span><div class="dev-mono">${fbStatus.isAdmin ? 'GRANTED (token.claims.admin === true)' : 'Denied / Not Admin (Requires Server Claim)'}</div></div>
          <div><span class="meta-cell-label">Firestore / RTDB</span><div class="dev-mono">${escapeHtml(fbStatus.firestoreStatus)} / ${escapeHtml(fbStatus.rtdbStatus)}</div></div>
          <div><span class="meta-cell-label">Connection Latency</span><div class="dev-mono" id="dev-fb-latency">${fbStatus.lastConnectionLatencyMs !== null && fbStatus.lastConnectionLatencyMs !== undefined ? `${fbStatus.lastConnectionLatencyMs} ms` : (syncDiag.lastSyncLatencyMs ? `${syncDiag.lastSyncLatencyMs} ms` : '—')}</div></div>
          <div><span class="meta-cell-label">Last Connected</span><div class="dev-mono" id="dev-fb-lastconn">${fbStatus.lastConnectedAt ? escapeHtml(new Date(fbStatus.lastConnectedAt).toLocaleTimeString()) : 'Local fallback'}</div></div>
          <div><span class="meta-cell-label">Cloud Sync State</span><div class="dev-mono" id="dev-sync-state">${escapeHtml(syncDiag.state)} (${syncDiag.lastSyncLatencyMs || 0}ms)</div></div>
          <div><span class="meta-cell-label">Last Cloud Sync</span><div class="dev-mono" id="dev-sync-last">${syncDiag.lastSyncAt ? escapeHtml(new Date(syncDiag.lastSyncAt).toLocaleTimeString()) : 'Never synced'}</div></div>
          <div><span class="meta-cell-label">Conflict Merges</span><div class="dev-mono" id="dev-sync-conflicts">${syncDiag.conflictMergesCount || 0} resolved</div></div>
          <div><span class="meta-cell-label">Pending Retries</span><div class="dev-mono" id="dev-sync-retries">${syncDiag.pendingOfflineSync ? 'Queued (' + (syncDiag.retryCount || 0) + '/3)' : '0 queued'}</div></div>
          <div><span class="meta-cell-label">Sanitized Error Info</span><div class="dev-mono" id="dev-fb-err">${escapeHtml(syncDiag.lastSyncError || fbStatus.lastError || 'None')}</div></div>
        </div>
        <div id="dev-fb-diag-output" style="margin-bottom:0.85rem;"></div>
        <details style="border:1px solid var(--border); border-radius:var(--radius-sm); padding:0.65rem 0.85rem; background:var(--bg2);">
          <summary style="cursor:pointer; font-size:0.82rem; font-weight:700;">Configure Runtime Clone Firebase / Emulator Connection</summary>
          <p style="font-size:0.75rem; color:var(--text3); margin:0.45rem 0;">Paste your own clone project Web App <code>firebaseConfig</code> JSON (from <code>docs/FIREBASE_SETUP.md</code>) or enable local Firebase Emulator Suite (requires Java + Firebase CLI). Upstream production IDs are rejected automatically.</p>
          <textarea id="dev-fb-cfg-input" rows="4" class="dev-mono" placeholder='{"apiKey":"...","authDomain":"your-clone.firebaseapp.com","projectId":"your-clone","databaseURL":"https://your-clone-default-rtdb.firebaseio.com"}' style="width:100%; padding:0.5rem; border:1px solid var(--border); border-radius:6px; background:var(--card); margin-bottom:0.5rem;"></textarea>
          <div style="display:flex; gap:0.65rem; flex-wrap:wrap; align-items:center;">
            <label style="font-size:0.78rem; display:inline-flex; align-items:center; gap:0.35rem; cursor:pointer;">
              <input type="checkbox" id="dev-fb-emu-check" ${fbStatus.useEmulators ? 'checked' : ''} style="accent-color:var(--accent);" />
              Use Local Firebase Emulator Suite (127.0.0.1:9099/8080/9000)
            </label>
            <button class="btn-primary btn-sm" onclick="HelixDevTools.saveRuntimeFirebaseConfig()">Save &amp; Connect Clone Firebase</button>
            <button class="btn-secondary btn-sm" onclick="HelixDevTools.clearRuntimeFirebaseConfig()">Revert to Local Mode</button>
          </div>
        </details>
      </div>

      <div class="editorial-card" style="margin-bottom:1.25rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.6rem; margin-bottom:0.85rem;">
          <div>
            <h3 class="section-heading">3. API Diagnostics</h3>
            <span style="font-size:0.78rem; color:var(--text3);">Global requests: ${totalReq} · Global Cache Hit Rate: ${globalCacheRate}%</span>
          </div>
          <button class="btn-primary btn-sm" onclick="HelixDevTools.testAllApis()">Test Supported APIs</button>
        </div>
        <div style="overflow-x:auto;">
          <table class="dev-table">
            <thead>
              <tr>
                <th>Provider</th>
                <th>Status</th>
                <th>Avg Latency</th>
                <th>OK / Fail</th>
                <th>Cache Hits</th>
                <th>Rate-Limit &amp; Attribution</th>
                <th>Last Success / Error</th>
              </tr>
            </thead>
            <tbody>
              ${Object.values(metrics.providers || {})
                .map((p) => {
                  const totalP = (p.okCount || 0) + (p.failCount || 0);
                  const cls = p.status === 'Healthy' || p.status === 'Cached' ? '' : (p.status === 'Degraded' ? 'preview' : '');
                  return `
                  <tr>
                    <td><strong>${escapeHtml(p.name)}</strong></td>
                    <td><span class="status-tag ${cls}">${escapeHtml(p.status)}</span></td>
                    <td class="dev-mono">${p.avgLatencyMs ? p.avgLatencyMs + ' ms' : '—'}</td>
                    <td class="dev-mono">${p.okCount || 0} / ${p.failCount || 0} (${totalP ? Math.round((p.okCount / totalP) * 100) : 100}%)</td>
                    <td class="dev-mono">${p.cacheHits || 0}</td>
                    <td style="font-size:0.75rem; color:var(--text3);">${escapeHtml(p.rateLimitInfo || 'Active')}</td>
                    <td style="font-size:0.74rem; color:var(--text3);">
                      ${p.lastSuccessAt ? 'OK: ' + escapeHtml(new Date(p.lastSuccessAt).toLocaleTimeString()) : '—'}
                      ${p.lastError ? `<div style="color:var(--coral);">Err: ${escapeHtml(p.lastError)}</div>` : ''}
                    </td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="dev-grid-2" style="margin-bottom:1.25rem;">
        <div class="editorial-card">
          <h3 class="section-heading" style="margin-bottom:0.75rem;">4. Storage Management</h3>
          <div class="dev-kv-grid" style="margin-bottom:1rem;">
            <div><span class="meta-cell-label">localStorage Usage</span><div class="dev-mono">${(lsBytes / 1024).toFixed(1)} KB</div></div>
            <div><span class="meta-cell-label">IndexedDB Offline Texts</span><div class="dev-mono">${(idbStats.bytesUsed / 1024).toFixed(1)} KB (${idbStats.records.length} books)</div></div>
            <div><span class="meta-cell-label">Cache Storage API</span><div class="dev-mono">${(cacheStats.totalBytes / 1024).toFixed(1)} KB (${cacheStats.entryCount} items)</div></div>
            <div><span class="meta-cell-label">Reading Progress Records</span><div class="dev-mono">${Object.keys((global.HelixApp.state && global.HelixApp.state.readingLocations) || {}).length} book anchors</div></div>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
            <button class="btn-secondary btn-sm" onclick="HelixApp.navigate('library'); HelixApp.switchLibTab('downloaded');">Manage Offline Downloads</button>
            <button class="btn-secondary btn-sm" onclick="HelixDevTools.exportNonSensitiveDiagnostics()">Export Diagnostics (.json)</button>
            <button class="btn-secondary btn-sm" onclick="HelixDevTools.clearCacheStorage()">Clear Cache Storage</button>
            <button class="btn-secondary btn-sm" style="color:var(--coral);" onclick="HelixDevTools.clearObservabilityLogs()">Clear Telemetry Logs</button>
            <button class="btn-secondary btn-sm" style="color:var(--coral);" onclick="HelixDevTools.resetDeveloperPreferences()">Reset Dev Mode Prefs</button>
          </div>
        </div>

        <div class="editorial-card">
          <h3 class="section-heading" style="margin-bottom:0.75rem;">5. Reader Diagnostics</h3>
          <div class="dev-kv-grid" style="margin-bottom:0.9rem;">
            <div><span class="meta-cell-label">Active Engine</span><div class="dev-mono" id="dev-diag-engine">${escapeHtml(activeBook ? (readerInfo.prefs?.mode || 'scroll') : (diag.engine || 'Idle'))}</div></div>
            <div><span class="meta-cell-label">Book Format</span><div class="dev-mono" id="dev-diag-format">${escapeHtml(activeBook ? (activeBook.importFormat || 'json/pd') : (diag.format || '—'))}</div></div>
            <div><span class="meta-cell-label">Chapter Count</span><div class="dev-mono" id="dev-diag-chapters">${activeBook ? (readerInfo.totalChapters || 0) : (diag.chapterCount || 0)}</div></div>
            <div><span class="meta-cell-label">Reading Location</span><div class="dev-mono" id="dev-diag-location">${activeBook ? `Ch ${(readerInfo.chapterIdx || 0) + 1} · Blk ${readerInfo.blockIdx || 0} · Pg ${(readerInfo.pageIdx || 0) + 1}` : (diag.lastLocation || 'No active book')}</div></div>
            <div><span class="meta-cell-label">Pagination Status</span><div class="dev-mono" id="dev-diag-pagination">${escapeHtml(diag.paginationStatus || (activeBook ? `${readerInfo.totalDisplayPages || 1} display pages (${readerInfo.prefs?.mode || 'scroll'})` : `${diag.totalPages || 0} pages`))}</div></div>
            <div><span class="meta-cell-label">Load / Render Duration</span><div class="dev-mono" id="dev-diag-duration">${diag.loadDurationMs ? `${diag.loadDurationMs}ms load` : '—'}${diag.renderDurationMs !== undefined ? ` / ${diag.renderDurationMs}ms render` : ''}</div></div>
            <div><span class="meta-cell-label">Cache Info</span><div class="dev-mono" id="dev-diag-cache">${escapeHtml(diag.cacheStatus || 'Idle / No active buffer')}</div></div>
            <div><span class="meta-cell-label">EPUB / PDF Errors</span><div class="dev-mono" id="dev-diag-errors">${diag.renderErrors || 0} (${escapeHtml(diag.lastRenderError || diag.formatNote || 'Sanitizer & Worker ready')})</div></div>
          </div>
          <a class="btn-secondary btn-sm" href="monitor.html" target="_blank" rel="noopener noreferrer">Open Live Monitor Dashboard (monitor.html) ↗</a>
        </div>
      </div>

      <div class="editorial-card">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.6rem; margin-bottom:0.85rem;">
          <h3 class="section-heading">6. Debugging Tools &amp; Health Checks</h3>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button class="btn-primary btn-sm" onclick="HelixDevTools.runHealthCheck()">Run Health Check</button>
            <button class="btn-secondary btn-sm" onclick="HelixDevTools.toggleFlag('offlineSimulation', !HelixTelemetry.isFlag('offlineSimulation')); HelixDevTools.renderDeveloperPage();">${flags.offlineSimulation ? 'Disable Offline Sim' : 'Test Offline Simulation'}</button>
            <button class="btn-secondary btn-sm" onclick="HelixDevTools.generateDiagnosticReport()">Download Report (.json)</button>
          </div>
        </div>
        <div id="dev-health-output" style="margin-bottom:1rem;"></div>
        <div class="dev-grid-2">
          <div>
            <div class="meta-cell-label" style="margin-bottom:0.4rem;">Recent Application Errors (${recentErrors.length})</div>
            <div style="max-height:220px; overflow-y:auto; border:1px solid var(--border); border-radius:var(--radius-sm); padding:0.6rem; background:var(--bg2); font-size:0.78rem;">
              ${
                recentErrors.length
                  ? recentErrors
                      .map((er) => `<div style="margin-bottom:0.45rem; border-bottom:1px solid var(--border); padding-bottom:0.35rem;"><strong>[${escapeHtml(er.severity)}]</strong> ${escapeHtml(er.component)}: ${escapeHtml(er.description)}</div>`)
                      .join('')
                  : '<span style="color:var(--text3);">No runtime errors recorded in current observability buffer.</span>'
              }
            </div>
          </div>
          <div>
            <div class="meta-cell-label" style="margin-bottom:0.4rem;">Sanitized Application State Inspector</div>
            <pre class="dev-mono" style="max-height:220px; overflow:auto; border:1px solid var(--border); border-radius:var(--radius-sm); padding:0.6rem; background:var(--bg2); font-size:0.74rem; white-space:pre-wrap;">${escapeHtml(JSON.stringify(getSanitizedStateSnapshot(), null, 2))}</pre>
          </div>
        </div>
      </div>
    `;

    clearInterval(uptimeTimer);
    uptimeTimer = setInterval(() => {
      const el = document.getElementById('dev-uptime-val');
      if (el && global.HelixTelemetry) el.textContent = formatUptime(global.HelixTelemetry.getUptimeSeconds());
    }, 1000);
  }

  function toggleFlag(flagKey, val) {
    if (!global.HelixTelemetry) return;
    global.HelixTelemetry.setFlag(flagKey, val);
    if (global.HelixReader && typeof global.HelixReader.applyReaderPreferences === 'function') {
      global.HelixReader.applyReaderPreferences();
    }
  }

  function resetDeveloperFlags() {
    if (global.HelixTelemetry) global.HelixTelemetry.resetFlags();
    renderDeveloperPage();
  }

  async function clearCacheStorage() {
    if (!window.confirm('Clear browser Cache Storage entries for Helix Reader Clone?')) return;
    if ('caches' in window) {
      const names = await caches.keys();
      for (const n of names) {
        if (n.startsWith('helix-reader-clone-')) await caches.delete(n);
      }
    }
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'Storage', 'CACHE_CLEARED', 'Cleared Helix Reader Clone Cache Storage entries');
    }
    renderDeveloperPage();
  }

  function clearObservabilityLogs() {
    if (!window.confirm('Clear all local observability events and API telemetry metrics?')) return;
    if (global.HelixTelemetry) global.HelixTelemetry.clearAllObservabilityLogs();
    renderDeveloperPage();
  }

  function resetDeveloperPreferences() {
    if (!window.confirm('Reset developer mode flags and disable Developer Mode?')) return;
    if (global.HelixTelemetry) {
      global.HelixTelemetry.resetFlags();
    }
    setDevMode(false, false);
  }

  function exportNonSensitiveDiagnostics() {
    const json = global.HelixTelemetry ? global.HelixTelemetry.exportEventsJson() : '{}';
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `helix-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    global.HelixApp.showNotification('Exported non-sensitive diagnostics JSON.');
  }

  async function generateDiagnosticReport() {
    const health = await runHealthCheck(true);
    const report = {
      generatedAt: new Date().toISOString(),
      system: { appVersion: APP_VERSION, buildVersion: BUILD_VERSION, commit: GIT_COMMIT, origin: location.origin },
      healthCheck: health,
      sanitizedState: getSanitizedStateSnapshot(),
      metrics: global.HelixTelemetry ? global.HelixTelemetry.getMetrics() : {}
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `helix-health-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    global.HelixApp.showNotification('Generated sanitized diagnostic report.');
  }

  async function testAllApis() {
    const outEl = document.getElementById('dev-health-output');
    if (outEl) outEl.innerHTML = '<div class="editorial-card" style="padding:0.75rem; font-size:0.84rem;">Testing supported external API endpoints...</div>';
    if (global.HelixAPI && typeof global.HelixAPI.runProviderConnectivityChecks === 'function') {
      const checks = await global.HelixAPI.runProviderConnectivityChecks();
      renderDeveloperPage();
      const box = document.getElementById('dev-health-output');
      if (box) {
        const { escapeHtml } = global.HelixSecurity;
        box.innerHTML = `<div style="display:flex; flex-wrap:wrap; gap:0.5rem;">${checks
          .map((c) => `<span class="status-tag ${c.ok ? '' : 'preview'}">${escapeHtml(c.provider)}: ${c.ok ? 'OK ' + (c.latencyMs ?? c.ms ?? 0) + 'ms' : 'Fail (' + escapeHtml(c.error) + ')'}</span>`)
          .join('')}</div>`;
      }
    }
  }

  async function runHealthCheck(silent = false) {
    const app = global.HelixApp;
    const checks = [];
    checks.push({ name: 'Catalog Loaded', ok: Boolean(app && app.masterBooks && app.masterBooks.length >= 60), detail: `${app?.masterBooks?.length || 0} titles` });
    const xssTest = global.HelixSecurity.sanitizeBookHtml('<p>Safe</p><script>alert(1)</script>');
    checks.push({ name: 'HTML Sanitizer', ok: !xssTest.includes('<script') && xssTest.includes('Safe'), detail: 'XSS filter active' });
    const idbRes = await global.HelixStorage.getOfflineStorageStats();
    checks.push({ name: 'IndexedDB Storage', ok: Boolean(idbRes && typeof idbRes.bytesUsed === 'number'), detail: `${idbRes.records.length} offline books` });
    checks.push({ name: 'CSP Policy Active', ok: Boolean(document.querySelector('meta[http-equiv="Content-Security-Policy"]')), detail: 'Connect allowlist active' });
    const swRegs = ('serviceWorker' in navigator) ? await navigator.serviceWorker.getRegistrations().catch(() => []) : [];
    checks.push({ name: 'Service Worker Isolation', ok: swRegs.every((r) => !new URL(r.scope).pathname.startsWith('/helix-reader/')), detail: swRegs.length ? `${swRegs.length} scoped worker` : 'No conflicting SW' });

    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'Diagnostics', 'HEALTH_CHECK', `Executed non-destructive health check: ${checks.filter((c) => c.ok).length}/${checks.length} passed`);
    }

    if (!silent) {
      const box = document.getElementById('dev-health-output');
      if (box) {
        const { escapeHtml } = global.HelixSecurity;
        box.innerHTML = `<div style="display:flex; flex-wrap:wrap; gap:0.5rem;">${checks
          .map((c) => `<span class="status-tag ${c.ok ? '' : 'preview'}">${c.ok ? 'PASS' : 'FAIL'} · ${escapeHtml(c.name)} (${escapeHtml(c.detail)})</span>`)
          .join('')}</div>`;
      }
    }
    return checks;
  }

  async function testFirebaseConnectivity() {
    const outEl = document.getElementById('dev-fb-diag-output');
    if (outEl) outEl.innerHTML = '<div style="font-size:0.8rem; color:var(--text3);">Testing clone Firebase Auth / Firestore / RTDB connectivity...</div>';
    if (!global.HelixFirebase) return null;
    const res = await global.HelixFirebase.testConnectivity();
    renderDeveloperPage();
    const box = document.getElementById('dev-fb-diag-output');
    if (box) {
      const { escapeHtml } = global.HelixSecurity;
      box.innerHTML = `<div style="display:flex; flex-wrap:wrap; gap:0.45rem;">
        <span class="status-tag ${res.status.configured ? '' : 'preview'}">Mode: ${escapeHtml(res.status.mode)}</span>
        <span class="status-tag ${res.firestoreOk ? '' : 'preview'}">Firestore: ${res.firestoreOk ? `OK ${res.firestoreLatencyMs}ms` : escapeHtml(res.firestoreError || 'Not connected')}</span>
        <span class="status-tag ${res.rtdbOk ? '' : 'preview'}">RTDB: ${res.rtdbOk ? `OK ${res.rtdbLatencyMs}ms` : escapeHtml(res.rtdbError || 'Not connected')}</span>
        <span class="status-tag ${res.status.isAdmin ? '' : 'preview'}">Admin Claim: ${res.status.isAdmin ? 'Verified' : 'Denied'}</span>
      </div>`;
    }
    return res;
  }

  async function refreshAdminClaims() {
    if (!global.HelixFirebase) return;
    const claimRes = await global.HelixFirebase.refreshTokenAndClaims();
    global.HelixApp?.showNotification(claimRes.isAdmin ? 'Admin Custom Claim verified (token.claims.admin === true).' : 'Not an admin (server custom claim admin=true absent).');
    renderDeveloperPage();
  }

  async function saveRuntimeFirebaseConfig() {
    const rawText = (document.getElementById('dev-fb-cfg-input')?.value || '').trim();
    const useEmu = Boolean(document.getElementById('dev-fb-emu-check')?.checked);
    try {
      const parsed = rawText ? JSON.parse(rawText) : null;
      await global.HelixFirebase.saveRuntimeConfig({ firebaseConfig: parsed, useEmulators: useEmu });
      global.HelixApp?.showNotification('Clone Firebase configuration updated.');
      renderDeveloperPage();
    } catch (err) {
      global.HelixApp?.showNotification(`Config rejected: ${err.message}`);
    }
  }

  async function clearRuntimeFirebaseConfig() {
    await global.HelixFirebase.saveRuntimeConfig(null);
    global.HelixApp?.showNotification('Reverted to Local-Only Fallback Mode.');
    renderDeveloperPage();
  }

  document.addEventListener('DOMContentLoaded', syncDevNavVisibility);

  global.HelixDevTools = {
    isDevMode,
    setDevMode,
    hasDevPasskey,
    configureOrVerifyPasskey,
    promptUnlockAndOpen,
    submitDevAuth,
    submitFirebaseDevAuth,
    unlockWithGoogleAdmin,
    closeDevAuthModal,
    syncDevNavVisibility,
    handleLogoClick,
    renderDeveloperPage,
    toggleFlag,
    resetDeveloperFlags,
    clearCacheStorage,
    clearObservabilityLogs,
    resetDeveloperPreferences,
    exportNonSensitiveDiagnostics,
    generateDiagnosticReport,
    testAllApis,
    testFirebaseConnectivity,
    refreshAdminClaims,
    saveRuntimeFirebaseConfig,
    clearRuntimeFirebaseConfig,
    runHealthCheck,
    getSanitizedStateSnapshot
  };
})(window);
