# Helix Reader V2 — Firebase Authentication & Connectivity Audit

**Authorised Repository Only:** `https://github.com/hardik-arora/helix-reader-clone` (`helix-v2`)  
**Upstream Separation:** Original production Firebase project (`helix-reader-8dba9`) is cryptographically blocked inside `src/js/firebase.js` and `tests/firebase_rules_test.mjs` and is never contacted.

---

## 1. Clone Firebase Connectivity Audit

| Configuration Item | Current Value / State in Clone Repo | Audit Determination |
|---|---|---|
| **Client Config (`src/js/firebase-config.js`)** | `firebaseConfig: null`, `useEmulators: false` | Intentionally unconfigured (`Blocked` for live cloud calls until operator supplies clone project keys) |
| **Firebase CLI Project Link (`.firebaserc`)** | Absent | No clone Firebase project linked on disk |
| **Project ID** | `Unconfigured` | Upstream `helix-reader-8dba9` rejected; clone project required |
| **Auth Domain** | `Unconfigured` | Expected format once configured: `<your-clone-project>.firebaseapp.com` |
| **Realtime Database URL** | `Unconfigured` | Expected format once configured: `https://<your-clone-project>-default-rtdb.firebaseio.com` |
| **Expected Firebase OAuth Callback URL** | `https://<your-clone-project>.firebaseapp.com/__/auth/handler` | Displayed live inside **Developer Settings → 2b. Firebase Health** once `authDomain` is set |
| **Cloud Firestore / RTDB Connectivity** | `unconfigured` (local fallback / IndexedDB active; offline rules validated via `firebase_rules_test.mjs`) | **Blocked** on live remote DB until `src/js/firebase-config.js` & `firebase deploy` are configured |
| **Enabled Auth Providers (Google, GitHub, Email/Password)** | SDK v`10.14.1` adapters wired (`GoogleAuthProvider`, `GithubAuthProvider`, Email/Password, Anonymous Guest, Account Linking) | **Blocked** for live remote login until enabled in clone Firebase Console & OAuth app registered |
| **Security Rules (`firestore.rules`, `database.rules.json`, `firebase.json`)** | Present and validated locally (`4/4` suites, `13/13` RBAC matrix checks) | Rules verified locally; remote deploy requires `firebase-tools` (`firebase deploy`) |
| **CSP Policy (`index.html`, `monitor.html`)** | `frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://github.com http://127.0.0.1:9099` & `connect-src` updated | **Verified** (`hasFrameSrc: true`) so Firebase popup/iframe auth is not blocked by CSP |

---

## 2. Authentication Feature Verification Status

| Feature / Flow | Implementation Details | Current Status |
|---|---|---|
| **Login Page Restoration & Accessibility** | `#auth-page` split editorial card + Sign In / Create Account tabs, `Continue with Google`, `Continue with GitHub`, Email & Password login/registration, confirm-password toggle, Forgot Password recovery box, `Continue as Guest Reader →`, and honest `#auth-fb-connectivity-pill` status badge | **Verified** (`PRIVACY_REDACTION_AND_AUTH`: `PASS`) |
| **Google OAuth (`GoogleAuthProvider`)** | Uses `firebase.auth.GoogleAuthProvider()` + `signInWithPopup` / `signInWithRedirect` fallback + `getRedirectResult()` | **Blocked** (requires clone Firebase Web Config + Google provider enabled in Firebase Console; SDK & error/UI paths **Verified**) |
| **GitHub OAuth (`GithubAuthProvider`)** | Uses `firebase.auth.GithubAuthProvider()` (`read:user`, `user:email`) + `signInWithPopup` / `signInWithRedirect` fallback + `getRedirectResult()` | **Blocked** (requires clone Firebase Web Config + GitHub OAuth App Client ID & Secret in Firebase Console; SDK & error/UI paths **Verified**) |
| **Email/Password Registration & Sign-In** | `createUserWithEmailAndPassword` + `updateProfile` + `sendEmailVerification` + `signInWithEmailAndPassword` when Firebase configured; salted PBKDF2-SHA256 (`100,000` iterations) when in Local Fallback Mode | **Local Mode Verified** / **Cloud Mode Blocked** pending clone Firebase keys |
| **Password Reset & Email Verification** | `sendPasswordResetEmail` & `resendVerificationEmail` wired cleanly (`HelixFirebase`, `HelixAuth`, Settings button) | **Blocked** for live email delivery pending clone Firebase project; UI & local PBKDF2 reset **Verified** |
| **Duplicate Account Conflict & Account Linking** | Captures `auth/account-exists-with-different-credential` in-memory (`pendingLinkData`, zero localStorage/telemetry), queries `fetchSignInMethodsForEmail`, exposes `linkOAuthProvider()` & `completePendingAccountLink()`, plus Settings `Link Google` / `Link GitHub` actions | **Error Handling & API Verified** / **Live Provider Merge Blocked** pending live clone OAuth keys |
| **Cancellation & Popup-Blocking Resilience** | Handles `auth/popup-closed-by-user`, `auth/cancelled-popup-request`, `auth/popup-blocked` -> redirect, `auth/unauthorized-domain` | **Verified** (`conflictMsgOk: true`, `cancelMsgOk: true`) |
| **Profile Avatar, Name, Cloud Library Restore & Secure Logout** | Renders validated `photoURL` (`http:`/`https:` only) inside `#header-avatar` with initial monogram fallback, restores `users/{uid}` library/progress/bookmarks/preferences on `subscribeAuth`, locks active `DevMode` on `logoutUser()`, zero third-party password collection or secret leakage | **Avatar/Logout/Redaction Verified** / **Live Firestore Round-Trip Blocked** pending clone Firebase project |

---

## 3. Exact Console Instructions (What You Need to Configure)

Complete instructions with exact URLs and commands live in [`docs/FIREBASE_SETUP.md`](FIREBASE_SETUP.md):
1. Create a **brand-new clone Firebase project** (not `helix-reader-8dba9`), register a Web App, and paste `firebaseConfig` into `src/js/firebase-config.js` (or runtime **Developer Settings → 2b**).
2. Enable **Email/Password**, **Google**, and **GitHub** under **Firebase Console → Authentication → Sign-in method**, and add `hardik-arora.github.io`, `127.0.0.1`, and `localhost` under **Authentication → Settings → Authorized domains**.
3. Create a GitHub OAuth App at **GitHub → Developer Settings → OAuth Apps** using Firebase's exact callback URL (`https://<YOUR-CLONE-PROJECT>.firebaseapp.com/__/auth/handler`), and store the **Client ID** and **Client Secret** inside **Firebase Console → Sign-in method → GitHub** (never in repo source code).
4. Run `firebase deploy --only firestore:rules,firestore:indexes,database` against your clone project and run `node scripts/set_admin_claim.mjs <UID> true` for admin telemetry access.
