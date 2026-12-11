# Helix Reader V2 — Authentication & Login Audit Report

## 1. Original Login Structure Preservation & Visual Upgrade

The redesigned `#auth-page` (`docs/audit/screenshots/audit_auth_1440.png`) preserves the original split editorial card structure while replacing legacy simulated OAuth/PIN collection modals with official Firebase Authentication v10.14.1 handlers:

- **Status Badge:** `✓ Clone Firebase Connected · helix-reader-v2 (cloud)`
- **Sign In / Create Account Tabs** with Email/Username + Password inputs and visibility eye toggle
- **Forgot Password?** button calling genuine `HelixFirebase.sendPasswordReset(email)`
- **Continue with Google** (`GoogleAuthProvider` + popup/redirect + `account-exists-with-different-credential` linking)
- **Continue with GitHub** (`GithubAuthProvider` + `read:user`, `user:email` + popup/redirect)
- **Continue as Guest Reader →** seamless zero-friction local mode (`localStorage` + IndexedDB fallback)

---

## 2. Authentication Verification Matrix (`helix-reader-v2`)

| Flow | Observed Evidence | Classification |
|---|---|---|
| **Email Registration** | Created real temporary Firebase account in `helix-reader-v2` (JWT `aud === 'helix-reader-v2'`), synced Firestore doc, deleted cleanly after test. | **PASS** |
| **Email Login & Session Persistence** | Authenticated via `HelixFirebase.signInWithEmail`, reloaded Chromium (`Page.reload`), confirmed active authenticated session persisted. | **PASS** |
| **Forgot Password / Reset Email** | `HelixFirebase.sendPasswordReset()` succeeded live against `helix-reader-v2` (`resetOk: true`). | **PASS** |
| **Logout & Cleanup** | `HelixFirebase.signOut()` cleared active auth session (`signedOutState: false`), cleared cloud sync timers, and terminated any active Developer Mode session. | **PASS** |
| **Error & Conflict Handling** | Verified bad password feedback, popup cancellation messaging (`cancelMsgOk: true`), account-exists conflict messaging (`conflictMsgOk: true`), and third-party password redaction in telemetry. | **PASS** |
| **Google OAuth Handler (`/__/auth/iframe`)** | `https://helix-reader-v2.firebaseapp.com/__/auth/handler` returned `HTTP 200`; Chrome CDP popup opened cleanly (`popupOpen: true`); CSP `frame-src` allowed OAuth flow. | **PASS (Handler Verified)** |
| **Google Interactive End-to-End Sign-In** | Completing full sign-in inside the popup requires real human Google credentials & 2FA in a live browser. | **BLOCKED (Requires Human OAuth Login)** |
| **GitHub OAuth Handler** | `GithubAuthProvider` popup/redirect + Identity Toolkit provider probe (`ok`) verified. | **PASS (Handler Verified)** |
| **GitHub Interactive End-to-End Sign-In** | Completing GitHub OAuth sign-in requires real human GitHub credentials & 2FA authorization in a live browser. | **BLOCKED (Requires Human OAuth Login)** |
| **Firebase Anonymous Sign-In Toggle** | Anonymous provider `accounts:signUp` probe returned `ADMIN_ONLY_OPERATION`; guest access uses clean local `Guest Reader` fallback unless Anonymous Sign-In is enabled in Console. | **PARTIAL / OPTIONAL** |
