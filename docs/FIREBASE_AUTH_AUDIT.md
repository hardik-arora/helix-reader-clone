# Helix Reader V2 — Firebase Authentication & Connectivity Audit (`helix-reader-v2`)

**Authorised Repository Only:** `https://github.com/hardik-arora/helix-reader-clone` (`helix-v2`)  
**Connected Clone Firebase Project:** `helix-reader-v2` (Project Number `88602523624`)  
**Upstream Separation:** Original production Firebase project (`helix-reader-8dba9`) is cryptographically blocked inside `src/js/firebase.js` and `tests/firebase_rules_test.mjs` and was never modified or accessed.

---

## 1. Live Clone Firebase Connectivity Audit (`helix-reader-v2`)

| Configuration Item | Live Observed State in `helix-reader-v2` | Audit Determination |
|---|---|---|
| **Client Config (`src/js/firebase-config.js`)** | Configured for `projectId: "helix-reader-v2"`, `authDomain: "helix-reader-v2.firebaseapp.com"`, `databaseURL: "https://helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app"` | **Connected (`cloud`)** |
| **Firebase CLI Target (`.firebaserc`)** | `"default": "helix-reader-v2"` | **Configured exclusively to clone project** |
| **Security Rules Deployment** | `firestore.rules`, `firestore.indexes.json`, and `database.rules.json` compiled & deployed to `helix-reader-v2` via `npx firebase-tools` | **Deployed & Enforced** |
| **Cloud Firestore (`(default)`)** | Authenticated owner write/read verified (`liveSynced: true`, `livePulledProg: 64`, `firestoreOk: true`); unauthenticated read rejected (`403`) | **Verified Live** |
| **Realtime Database (`helix-reader-v2-default-rtdb`)** | `.info/connected` WebSocket handshake succeeded (`rtdbOk: true`); unauthenticated telemetry read rejected (`401`) | **Verified Live** |
| **Authorized Domains (`getProjectConfig`)** | `localhost`, `helix-reader-v2.firebaseapp.com`, `helix-reader-v2.web.app`, `hardik-arora.github.io` | **Verified** (`127.0.0.1` not listed; add if testing OAuth on raw `127.0.0.1`) |
| **Auth Handler Iframe** | `https://helix-reader-v2.firebaseapp.com/__/auth/iframe` returns `200` | **Verified Live** |
| **Expected OAuth Callback URL** | `https://helix-reader-v2.firebaseapp.com/__/auth/handler` | Use when configuring GitHub OAuth App |
| **CSP Policy (`index.html`, `monitor.html`)** | `frame-src`, `script-src` (`https://apis.google.com`, `https://www.gstatic.com`, `https://*.firebasedatabase.app`), and `connect-src` updated for Firebase Auth gapi iframe + regional RTDB | **Verified** (`hasFrameSrc: true`) |
| **Google OAuth (`GoogleAuthProvider`)** | SDK adapter, popup/redirect fallback, `#dev-auth-modal`/`#mon-auth-gate` integration, and live `http://localhost` Chrome CDP popup probe (`/__/auth/handler?providerId=google.com` opened cleanly with `popupOpen: true`, zero `auth/internal-error` or CSP block) | **OAuth Popup Handler Verified Live (Human Interactive Account Login Needed to Complete Sign-In)** |
| **GitHub OAuth (`GithubAuthProvider`)** | SDK adapter (`read:user`, `user:email`), popup/redirect fallback, and live `http://localhost` Chrome CDP popup probe (`popupOpen: true`, zero errors) | **OAuth Popup Handler Verified Live (Human Interactive GitHub Login Needed to Complete Sign-In)** |

---

## 2. Authentication Feature Verification Matrix

| Feature / Flow | Verification Evidence | Status |
|---|---|---|
| **Login Page Restoration & UX** | `#auth-page` renders `Continue with Google`, `Continue with GitHub`, Email/Password login, `Create Account` with password toggles, `Forgot Password?`, `Continue as Guest Reader →`, and connected pill (`Clone Firebase Connected · helix-reader-v2`) | **Verified (`PRIVACY_REDACTION_AND_AUTH`)** |
| **Email/Password Sign-Up, Sign-In, Firestore Sync & Account Delete** | Live E2E test created test account in `helix-reader-v2` (`liveSignedUp: true`), signed out, signed back in (`liveSignedIn: true`), wrote & read back `users/{uid}` in Cloud Firestore (`livePulledProg: 64`), and cleanly deleted test user & user doc (`cleanedUp: true`) | **Verified Live (`FIREBASE_INTEGRATION_AND_RBAC`)** |
| **Anonymous Guest Auth** | Direct REST probe (`accounts:signUp`) returned `ADMIN_ONLY_OPERATION`; Guest mode falls back cleanly to local `Guest Reader` profile until **Anonymous** sign-in is optionally enabled in Firebase Console | **Optional / Console Toggle Required** |
| **Admin Telemetry Read (`monitor.html`)** | Verified non-admin sessions & unauthenticated visitors are blocked both locally (`#mon-auth-gate`) and remotely (`401`/`Administrator privilege denied`). Granting `admin === true` Custom Claim via `scripts/set_admin_claim.mjs` completes cloud monitoring setup and automatically switches `monitor.html` into live RTDB streaming | **RBAC Verified / Admin Claim Setup Manual (Beginner Steps Below)** |
