/* ==========================================================================
   Helix Reader v2 — Local-First Authentication & Portable Backup
   Uses Web Crypto salted PBKDF2-SHA256 password hashing.
   Completely decoupled from upstream Firebase / external shared databases.
   ========================================================================== */
(function (global) {
  'use strict';

  const USERS_KEY = 'helix_v2_users';
  const SESSION_KEY = 'helix_v2_current_user';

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

    if (mode === 'login') {
      const idVal = document.getElementById('login-username').value.trim();
      const pwVal = document.getElementById('login-password').value;
      const user = findUser(idVal);
      if (!user) {
        app.showNotification('Account not found. Create an account or continue as Guest.');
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
  }

  function setActiveSession(username, method) {
    global.HelixStorage.safeStore.setItem(SESSION_KEY, username);
    global.HelixStorage.recordLocalTelemetry(username, method);
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('SUCCESS', 'Auth', 'AUTH_SIGNIN', `Activated local profile session via ${method}`, {
        meta: { method, isGuest: username === 'Guest Reader' }
      });
    }
    global.HelixApp.loadUserSession(username);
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
    if (!id || newPw.length < 6) {
      app.showNotification('Enter your existing local username and a new password (min 6 chars).');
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

  function attemptExternalOAuth(provider) {
    const app = global.HelixApp;
    const notice = document.getElementById('auth-oauth-notice');
    if (notice) {
      notice.style.display = 'block';
      notice.innerHTML = `<strong>${global.HelixSecurity.escapeHtml(provider)} Sign-In Notice:</strong> OAuth 2.0 client secrets cannot be bundled safely inside a static GitHub Pages client. To protect your credentials, Helix Reader v2 never prompts for third-party passwords or PINs. <button type="button" class="btn-secondary btn-sm" style="margin-top:0.45rem;" onclick="HelixAuth.continueAsGuest()">Continue Instant Guest Session →</button>`;
    }
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'Auth', 'AUTH_OAUTH_NOTICE', `Displayed static-host OAuth notice for ${provider} (zero credentials collected)`);
    }
    if (app) app.showNotification(`${provider} OAuth unavailable on static hosts; use Local Account or Guest Mode.`);
  }

  function getActiveUsername() {
    return global.HelixStorage.safeStore.getItem(SESSION_KEY) || 'Guest Reader';
  }

  function logoutUser() {
    global.HelixStorage.safeStore.removeItem(SESSION_KEY);
    global.HelixApp.loadUserSession('Guest Reader');
    global.HelixApp.navigate('auth');
    global.HelixApp.showNotification('Signed out.');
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
    attemptExternalOAuth,
    getActiveUsername,
    logoutUser,
    exportLibraryBackup,
    importLibraryBackup
  };
})(window);
