# Helix Reader V2 — Firebase Connectivity Report (`helix-reader-v2`)

- **Clone Firebase Project ID:** `helix-reader-v2` (Project Number `88602523624`)
- **Billing Plan:** Spark Free Plan (no Blaze billing active or required)
- **Web App ID:** `1:88602523624:web:82ec702cfd67ed31c6965d`
- **Auth Domain:** `helix-reader-v2.firebaseapp.com`
- **Cloud Firestore:** Default `(default)` database
- **Realtime Database (Singapore):** `https://helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app`
- **Firebase JS SDK:** Version `10.14.1` compat bundle (`src/js/firebase.js`)
- **Upstream Isolation Check:** `FORBIDDEN_PROJECT_SHA256` (`87a19c20968084c717295bbd536b6c2a21d0355912a94fd62c0ff767158cce7d`) cryptographically rejects upstream `helix-reader-8dba9` (`blockedUpstream: true` verified in `firebase_rules_test.mjs`).

---

## Verified Service & Sync Status

| Component | Endpoint / Collection | Observed Behavior | Status |
|---|---|---|---|
| **Firebase Config & CLI Target** | `src/js/firebase-config.js` + `.firebaserc` | Configured solely for `helix-reader-v2` (`useEmulators: false`). | **PASS** |
| **Authorized Hosting Domains** | Firebase Auth `getProjectConfig` | `localhost`, `helix-reader-v2.firebaseapp.com`, `helix-reader-v2.web.app`, `hardik-arora.github.io`. *(Note: Add `127.0.0.1` manually if testing OAuth popups on `http://127.0.0.1` instead of `http://localhost`.)* | **PASS** |
| **Cloud Firestore Profile & Progress** | `users/{uid}` | Live E2E test created user, wrote & pulled reading progress (`livePulledProg: 64`), verified conflict resolution merge (`mergeStatesWithConflictResolution`), and cleaned up user/doc (`cleanedUp: true`). Unauthorized read rejected (`403`). | **PASS** |
| **Consented Annotations Subcollection** | `users/{uid}/annotations/{docId}` | Allowed ONLY when `uid == request.auth.uid && notesConsent == true`. Unconsented writes (`notesConsent: false`) rejected by server rules. | **PASS** |
| **Private Imported Books Exclusion** | `users/{uid}/importedBooks/{bookId}` | Explicitly denied (`allow read, write: if false`) in `firestore.rules` so private local EPUB/PDF binaries stay solely in browser IndexedDB. | **PASS** |
| **Realtime Database Live Telemetry** | `telemetry_live/events` & `telemetry_live/presence` | `.info/connected` WebSocket handshake verified (`rtdbOk: true`). Live normal-user consenting session wrote event using `ServerValue.TIMESTAMP`; owner CLI verified RTDB record cleanly; unauthenticated direct read returned `401`. | **PASS** |
| **Offline Retry & Sync Diagnostics** | `syncDiag` in `src/js/firebase.js` | Handles `local`, `idle`, `syncing`, `synced`, `offline_queued`, `retry_scheduled`, and `error` states with exponential retry and `clearTimeout(App._cloudSyncTimer)` session-switch guard preventing stale overwrite races. | **PASS** |
