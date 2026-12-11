/* ==========================================================================
   Helix Reader v2 — Local-First Authentication & Portable Backup
   Uses Web Crypto salted PBKDF2-SHA256 password hashing.
   Completely decoupled from upstream Firebase / external shared databases.
   ========================================================================== */
(function (global) {
  'use strict';

  const USERS_KEY = 'helix_v2_users';
  const SESSION_KEY = 'helix_v2_current_user';
  const SESSION_PROVIDER_KEY = 'helix_v2_auth_provider';

  function getUsers() {
    try {
      return JSON.parse(global.HelixStorage.safeStore.getItem(USERS_KEY) || '[]');
    } catch (_) {
      return [];
    }
  }

  function saveUsers(users) {
    global.HelixStorage.safeStore.setItem(USERS_KEY, JSON.stringify(users));
  }

  function findUser(usernameOrEmail) {
    const q = String(usernameOrEmail || '').trim().toLowerCase();
    return getUsers().find(
      (u) => u.username.toLowerCase() === q || (u.email && u.email.toLowerCase() === q)
    );
  }

  function switchAuthTab(tab) {
    const loginTab = document.getElementById('auth-tab-login');
    const regTab = document.getElementById('auth-tab-register');
    const loginForm = document.getElementById('auth-login-form');
    const regForm = document.getElementById('auth-register-form');
    if (!loginTab || !regTab) return;

    const isLogin = tab === 'login';
    loginTab.classList.toggle('active', isLogin);
    regTab.classList.toggle('active', !isLogin);
    if (loginForm) loginForm.style.display = isLogin ? 'flex' : 'none';
    if (regForm) regForm.style.display = isLogin ? 'none' : 'flex';
  }

  function togglePasswordVisibility(inputId, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    if (btn) btn.textContent = show ? '🙈' : '👁️';
  }

  async function handleAuthSubmit(event, mode) {
    event.preventDefault();
    const app = global.HelixApp;
    const fb = global.HelixFirebase;
    const fbConfigured = Boolean(fb && fb.getStatus().configured);

    if (mode === 'login') {
      const idVal = document.getElementById('login-username').value.trim();
      const pwVal = document.getElementById('login-password').value;

      if (fbConfigured && idVal.includes('@')) {
        try {
          const fbUser = await fb.signInWithEmail(idVal, pwVal);
          const label = (fbUser && (fbUser.displayName || (fbUser.email ? fbUser.email.split('@')[0] : 'Helix Member'))) || 'Helix Member';
          setActiveSession(label, 'Firebase Email');
          app.showNotification(`Welcome back, ${label}!`);
          app.navigate('home');
          return;
        } catch (err) {
          app.showNotification(err.message || 'Sign-in failed.');
          return;
        }
      }

      const user = findUser(idVal);
      if (!user) {
        app.showNotification(fbConfigured ? 'Use your registered email to sign in via Firebase, or create an account.' : 'Account not found. Create an account or continue as Guest.');
        return;
      }
      const valid = await global.HelixSecurity.verifyPassword(pwVal, user);
      if (!valid) {
        app.showNotification('Incorrect password.');
        return;
      }
      setActiveSession(user.username, 'Local Account');
      app.showNotification(`Welcome back, ${user.username}!`);
      app.navigate('home');
      return;
    }

    // Registration
    const username = document.getElementById('register-username').value.trim();
    const email = document.getElementById('register-email').value.trim().toLowerCase();
    const pw = document.getElementById('register-password').value;
    const confirmPw = document.getElementById('register-confirm-password').value;

    if (username.length < 2) {
      app.showNotification('Username must be at least 2 characters.');
      return;
    }
    if (pw.length < 6) {
      app.showNotification('Password must be at least 6 characters.');
      return;
    }
    if (pw !== confirmPw) {
      app.showNotification('Passwords do not match.');
      return;
    }

    if (fbConfigured) {
      try {
        await fb.registerWithEmail(username, email, pw);
        setActiveSession(username, 'Firebase Sign-Up');
        app.showNotification(`Account created! Verification link sent to ${email}.`);
        app.navigate('home');
        return;
      } catch (err) {
        app.showNotification(err.message || 'Firebase registration failed.');
        return;
      }
    }

    if (findUser(username) || (email && findUser(email))) {
      app.showNotification('An account with that username or email already exists.');
      return;
    }

    const derived = await global.HelixSecurity.hashPassword(pw);
    const users = getUsers();
    users.push({
      username,
      email,
      passwordHash: derived.hash,
      passwordSalt: derived.salt,
      alg: derived.alg,
      createdAt: new Date().toISOString()
    });
    saveUsers(users);
    setActiveSession(username, 'Local Sign-Up');
    app.showNotification(`Account created! Welcome, ${username}.`);
    app.navigate('home');
  }

  function continueAsGuest() {
    setActiveSession('Guest Reader', 'Guest');
    global.HelixApp.showNotification('Signed in as Guest Reader (all data saved locally).');
    global.HelixApp.navigate('home');
    if (global.HelixFirebase && global.HelixFirebase.getStatus().configured) {
      Promise.resolve(global.HelixFirebase.signInAsGuest()).catch(() => {});
    }
  }

  function setActiveSession(username, method) {
    global.HelixStorage.safeStore.setItem(SESSION_KEY, username);
    global.HelixStorage.safeStore.setItem(SESSION_PROVIDER_KEY, method || 'Local Account');
    global.HelixStorage.recordLocalTelemetry(username, method);
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('SUCCESS', 'Auth', 'AUTH_SIGNIN', `Activated reader session via ${method}`, {
        meta: { method, isGuest: username === 'Guest Reader' }
      });
    }
    global.HelixApp.loadUserSession(username);
  }

  function getActiveProviderLabel() {
    const stored = global.HelixStorage.safeStore.getItem(SESSION_PROVIDER_KEY);
    if (stored) return stored;
    const fb = global.HelixFirebase && global.HelixFirebase.getStatus();
    if (fb && fb.signedIn) {
      if (fb.providerId && fb.providerId.includes('google')) return 'Google OAuth';
      if (fb.providerId && fb.providerId.includes('github')) return 'GitHub OAuth';
      if (fb.isAnonymous) return 'Firebase Guest';
      return 'Firebase Email';
    }
    return getActiveUsername() === 'Guest Reader' ? 'Guest Session' : 'Local Account';
  }

  function toggleRecoveryBox(forceState) {
    const box = document.getElementById('auth-recovery-box');
    if (!box) return;
    const show = typeof forceState === 'boolean' ? forceState : box.style.display === 'none';
    box.style.display = show ? 'block' : 'none';
  }

  async function handleLocalPasswordReset(e) {
    if (e) e.preventDefault();
    const app = global.HelixApp;
    const idInput = document.getElementById('recovery-username');
    const newPwInput = document.getElementById('recovery-new-password');
    if (!idInput || !newPwInput) return;
    const id = idInput.value.trim();
    const newPw = newPwInput.value;

    const fb = global.HelixFirebase;
    if (fb && fb.getStatus().configured && id.includes('@')) {
      try {
        await fb.sendPasswordReset(id);
        idInput.value = '';
        toggleRecoveryBox(false);
        app.showNotification(`Firebase password reset email sent to ${id}.`);
        return;
      } catch (err) {
        app.showNotification(err.message || 'Unable to send Firebase password reset email.');
        return;
      }
    }

    if (!id || newPw.length < 6) {
      app.showNotification('Enter your existing local username and a new password (min 6 chars), or configure Firebase to send reset emails.');
      return;
    }
    const users = getUsers();
    const user = users.find((u) => u.username.toLowerCase() === id.toLowerCase() || (u.email && u.email.toLowerCase() === id.toLowerCase()));
    if (!user) {
      app.showNotification('No local account matches that username. You can create a new account or continue as Guest.');
      return;
    }
    const derived = await global.HelixSecurity.hashPassword(newPw);
    user.passwordHash = derived.hash;
    user.passwordSalt = derived.salt;
    user.alg = derived.alg;
    user.updatedAt = new Date().toISOString();
    saveUsers(users);
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'Auth', 'AUTH_LOCAL_RESET', 'Updated salted PBKDF2 local profile hash');
    }
    idInput.value = '';
    newPwInput.value = '';
    toggleRecoveryBox(false);
    app.showNotification('Local profile password updated with PBKDF2-SHA256. Sign in with your new password.');
  }

  function renderAuthConnectivityStatus() {
    const pill = document.getElementById('auth-fb-connectivity-pill');
    const linkBox = document.getElementById('auth-pending-link-box');
    const fb = global.HelixFirebase;
    const status = fb && typeof fb.getStatus === 'function' ? fb.getStatus() : null;
    const { escapeHtml } = global.HelixSecurity;

    if (pill) {
      if (status && status.configured) {
        pill.textContent = `✓ Clone Firebase Connected · ${status.projectId} (${status.mode})`;
        pill.style.borderColor = 'var(--accent)';
        pill.style.color = 'var(--accent)';
      } else {
        pill.textContent = '⚠ Clone Firebase Unconfigured · Google/GitHub OAuth Blocked (Local Mode)';
        pill.style.borderColor = 'var(--border)';
        pill.style.color = 'var(--text2)';
      }
    }

    if (linkBox) {
      const pending = fb && typeof fb.getPendingAccountLink === 'function' ? fb.getPendingAccountLink() : null;
      if (pending) {
        linkBox.style.display = 'block';
        const existingText = (pending.existingMethods && pending.existingMethods.length)
          ? pending.existingMethods.join(', ')
          : 'your previously used sign-in method';
        linkBox.innerHTML = `<strong>Duplicate Email Detected (${escapeHtml(pending.emailMasked)}):</strong> An account already exists via <code>${escapeHtml(existingText)}</code>. Sign in with that existing provider below, and Helix Reader will link <strong>${escapeHtml(pending.requestedProvider)}</strong> cleanly.${status && status.signedIn && !status.isAnonymous ? `<div style="margin-top:0.5rem;"><button type="button" class="btn-primary btn-sm" onclick="HelixAuth.completePendingLink()">Complete Account Link Now</button></div>` : ''}`;
      } else {
        linkBox.style.display = 'none';
        linkBox.innerHTML = '';
      }
    }
  }

  async function completePendingLink() {
    const app = global.HelixApp;
    const fb = global.HelixFirebase;
    if (!fb || typeof fb.completePendingAccountLink !== 'function') return;
    try {
      await fb.completePendingAccountLink();
      renderAuthConnectivityStatus();
      app.showNotification('Accounts linked cleanly! You can now sign in with either provider.');
    } catch (err) {
      app.showNotification(err.message || 'Could not complete pending account link.');
    }
  }

  async function linkExternalProvider(provider) {
    const app = global.HelixApp;
    const fb = global.HelixFirebase;
    if (!fb || typeof fb.linkOAuthProvider !== 'function') return;
    try {
      await fb.linkOAuthProvider(provider);
      renderAuthConnectivityStatus();
      if (app.currentPage === 'settings') app.renderSettingsPage();
      app.showNotification(`Linked ${provider} to your active Helix Firebase account.`);
    } catch (err) {
      app.showNotification(err.message || `Could not link ${provider}.`);
    }
  }

  async function attemptExternalOAuth(provider) {
    const app = global.HelixApp;
    const notice = document.getElementById('auth-oauth-notice');
    const fb = global.HelixFirebase;
    const isOAuth = provider === 'Google' || provider === 'GitHub';

    if (isOAuth && fb && fb.getStatus().configured) {
      try {
        app.showNotification(`Opening official ${provider} OAuth window...`);
        const fbUser = provider === 'GitHub' ? await fb.signInWithGitHub() : await fb.signInWithGoogle();
        if (fbUser) {
          if (fb.getStatus().hasPendingLink && typeof fb.completePendingAccountLink === 'function') {
            await fb.completePendingAccountLink().catch(() => {});
          }
          const fallbackName = provider === 'GitHub' ? 'GitHub Reader' : 'Google Reader';
          const label = fbUser.displayName || (fbUser.email ? fbUser.email.split('@')[0] : fallbackName);
          setActiveSession(label, `${provider} OAuth`);
          renderAuthConnectivityStatus();
          app.showNotification(`Signed in via ${provider} as ${label}`);
          app.navigate('home');
        }
        return;
      } catch (err) {
        if (notice) {
          notice.style.display = 'block';
          notice.textContent = err.message || `${provider} OAuth sign-in failed.`;
        }
        renderAuthConnectivityStatus();
        app.showNotification(err && err.cancelled ? `${provider} sign-in cancelled.` : (err.message || `${provider} sign-in failed.`));
        return;
      }
    }

    if (notice) {
      notice.style.display = 'block';
      notice.innerHTML = `<strong>${global.HelixSecurity.escapeHtml(provider)} Sign-In Blocked (Unconfigured):</strong> Clone Firebase OAuth is not configured yet (see <code>docs/FIREBASE_SETUP.md</code> or Developer Settings). Helix Reader never substitutes fake logins or collects third-party passwords or PINs. <div style="display:flex; gap:0.45rem; flex-wrap:wrap; margin-top:0.45rem;"><button type="button" class="btn-secondary btn-sm" onclick="HelixAuth.continueAsGuest()">Continue Instant Guest Session →</button><button type="button" class="btn-secondary btn-sm" onclick="HelixDevTools.promptUnlockAndOpen()">Configure Clone Firebase</button></div>`;
    }
    renderAuthConnectivityStatus();
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'Auth', 'AUTH_OAUTH_NOTICE', `Displayed unconfigured OAuth status for ${provider} (zero credentials collected)`);
    }
    if (app) app.showNotification(`${provider} OAuth requires a Clone Firebase config; use Local Account, Guest Mode, or configure Firebase.`);
  }

  async function resendVerification() {
    const app = global.HelixApp;
    if (!global.HelixFirebase || !global.HelixFirebase.getStatus().signedIn) {
      app.showNotification('Sign in with a clone Firebase email account first.');
      return;
    }
    try {
      await global.HelixFirebase.resendVerificationEmail();
      app.showNotification('Verification email sent via Firebase Authentication.');
    } catch (err) {
      app.showNotification(err.message || 'Could not send verification email.');
    }
  }

  async function handleChangePasswordUI(e) {
    if (e) e.preventDefault();
    const app = global.HelixApp;
    const curPw = document.getElementById('settings-cur-pw')?.value || '';
    const newPw = document.getElementById('settings-new-pw')?.value || '';
    if (newPw.length < 6) {
      app.showNotification('New password must be at least 6 characters.');
      return;
    }
    const fb = global.HelixFirebase;
    if (fb && fb.getStatus().signedIn && fb.getStatus().providerId === 'password') {
      try {
        await fb.changeAccountPassword(curPw, newPw);
        app.showNotification('Firebase password updated cleanly.');
        return;
      } catch (err) {
        app.showNotification(err.message || 'Password update failed.');
        return;
      }
    }
    const users = getUsers();
    const activeName = getActiveUsername();
    const localU = users.find((u) => u.username === activeName);
    if (!localU) {
      app.showNotification('Guest profiles do not have passwords. Create a Local or Firebase account.');
      return;
    }
    const ok = await global.HelixSecurity.verifyPassword(curPw, localU);
    if (!ok) {
      app.showNotification('Current local password is incorrect.');
      return;
    }
    const derived = await global.HelixSecurity.hashPassword(newPw);
    localU.passwordHash = derived.hash;
    localU.passwordSalt = derived.salt;
    localU.alg = derived.alg;
    saveUsers(users);
    app.showNotification('Local profile password updated.');
  }

  function getActiveUsername() {
    return global.HelixStorage.safeStore.getItem(SESSION_KEY) || 'Guest Reader';
  }

  async function logoutUser() {
    if (global.HelixFirebase) {
      await global.HelixFirebase.exitDeveloperSession().catch(() => {});
      await global.HelixFirebase.signOut().catch(() => {});
    }
    if (global.HelixTelemetry) {
      global.HelixTelemetry.setDevModeEnabled(false);
    }
    if (global.HelixDevTools) {
      global.HelixDevTools.syncDevNavVisibility();
    }
    global.HelixStorage.safeStore.removeItem(SESSION_KEY);
    global.HelixStorage.safeStore.removeItem(SESSION_PROVIDER_KEY);
    global.HelixApp.loadUserSession('Guest Reader');
    global.HelixApp.navigate('auth');
    global.HelixApp.showNotification('Signed out.');
  }

  async function updateDisplayName(newName) {
    const app = global.HelixApp;
    const clean = String(newName || '').trim();
    if (clean.length < 2) {
      app.showNotification('Display name must be at least 2 characters.');
      return false;
    }
    const oldName = getActiveUsername();
    const fb = global.HelixFirebase;
    if (fb && fb.getStatus().signedIn) {
      await fb.updateProfileName(clean).catch(() => {});
    }
    if (oldName !== 'Guest Reader') {
      const users = getUsers();
      const idx = users.findIndex((u) => u.username.toLowerCase() === oldName.toLowerCase());
      if (idx > -1) {
        users[idx].username = clean;
        saveUsers(users);
      }
    }
    const curState = app.state;
    global.HelixStorage.safeStore.setItem(SESSION_KEY, clean);
    app.currentUser = clean;
    app.saveCurrentState();
    if (oldName && oldName !== clean) {
      global.HelixStorage.safeStore.removeItem(`helix_v2_state_${oldName.toLowerCase()}`);
    }
    app.updateNavProfile();
    if (app.currentPage === 'settings') app.renderSettingsPage();
    app.showNotification(`Profile updated to "${clean}".`);
    return true;
  }

  async function deleteAccount(skipConfirm = false) {
    const app = global.HelixApp;
    if (!skipConfirm && !window.confirm('Permanently delete your active account profile, cloud user document (if signed in), and local reading data?')) {
      return false;
    }
    const oldName = getActiveUsername();
    const fb = global.HelixFirebase;
    if (fb && fb.getStatus().signedIn) {
      try {
        await fb.deleteAccountAndData();
      } catch (err) {
        app.showNotification(err.message || 'Could not delete Firebase account cleanly.');
        return false;
      }
    }
    if (oldName && oldName !== 'Guest Reader') {
      const remaining = getUsers().filter((u) => u.username.toLowerCase() !== oldName.toLowerCase());
      saveUsers(remaining);
    }
    await global.HelixStorage.deleteAllLocalData(oldName);
    global.HelixStorage.safeStore.removeItem(SESSION_KEY);
    app.customBooks = [];
    app.loadUserSession('Guest Reader');
    app.navigate('auth');
    app.showNotification('Account & reading data deleted cleanly.');
    return true;
  }

  function exportLibraryBackup() {
    const app = global.HelixApp;
    const payload = {
      schemaVersion: global.HelixStorage.STATE_SCHEMA_VERSION || 2,
      exportedAt: new Date().toISOString(),
      app: 'Helix Reader v2',
      username: getActiveUsername(),
      readerPrefs: app.state.readerPrefs,
      state: app.state,
      customBooks: app.customBooks
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `helix-reader-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    app.showNotification('📦 Exported complete library, notes, stats, and preferences backup (.json).');
  }

  async function importLibraryBackup(file) {
    if (!file) return;
    const app = global.HelixApp;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !data.state) throw new Error('Invalid Helix backup file.');
      const migrated = global.HelixStorage.migrateUserState(data.state);
      if (data.readerPrefs) {
        migrated.readerPrefs = { ...global.HelixStorage.defaultReaderPrefs, ...data.readerPrefs };
      }
      Object.assign(app.state, migrated);
      app.saveCurrentState();
      if (Array.isArray(data.customBooks)) {
        for (const cb of data.customBooks) {
          await global.HelixStorage.saveCustomBook(cb);
        }
        app.customBooks = await global.HelixStorage.getAllCustomBooks();
      }
      app.applyTheme(app.state.theme);
      app.renderLibraryPage();
      app.showNotification('✅ Library backup restored cleanly (schema v' + (migrated.schemaVersion || 2) + ').');
    } catch (e) {
      app.showNotification(`Import backup failed: ${e.message}`);
    }
  }

  global.HelixAuth = {
    switchAuthTab,
    togglePasswordVisibility,
    handleAuthSubmit,
    continueAsGuest,
    toggleRecoveryBox,
    handleLocalPasswordReset,
    renderAuthConnectivityStatus,
    linkExternalProvider,
    completePendingLink,
    attemptExternalOAuth,
    resendVerification,
    handleChangePasswordUI,
    updateDisplayName,
    deleteAccount,
    getActiveUsername,
    getActiveProviderLabel,
    setActiveSession,
    logoutUser,
    exportLibraryBackup,
    importLibraryBackup
  };
})(window);
