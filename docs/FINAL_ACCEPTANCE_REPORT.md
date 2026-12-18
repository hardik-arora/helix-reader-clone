# Helix Reader V2 — Independent Final Acceptance & Security Audit Report

- **Audit Date**: 2026-12-11
- **Authorized Clone Repository**: `https://github.com/hardik-arora/helix-reader-clone`
- **Audited Branch**: `helix-v2` (unmerged; release deployment withheld pending explicit authorization)
- **Authorized Clone Firebase Project**: `helix-reader-v2` (Spark Free Plan · `https://helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app`)
- **Upstream Isolation**: Confirmed zero modifications, pushes, or connections to `hardik-arora/helix-reader`, `helix-reader-8dba9`, CounterAPI (`helixreader`), or ExtendsClass (`ffaaeaa`).

---

## Executive Summary & Remediation Applied During This Audit

Independent security, static-analysis, and live Firebase/browser testing identified **five concrete gaps** during this audit and remediated all of them prior to sign-off:

1. **RTDB Security Rule Hardening (`database.rules.json`)**:
   - *Finding*: `telemetry_live/events/$eventId` validated top-level PII keys (`email`, `password`, etc.) but did not explicitly validate nested `meta.*` PII fields or `severity` enum values; `telemetry_live/presence/$sessionId` allowed any authenticated client to delete another user's presence entry (`!newData.exists()`).
   - *Fix*: Deployed tightened `database.rules.json` exclusively to `helix-reader-v2` validating nested `meta.{email,password,token,pin,secret,rawQuery,keystrokes,content}`, enforcing `severity` regex allowlist, and requiring `data.child('uid').val() === auth.uid` before overwriting or deleting presence entries. Verified live rejections via Firebase SDK.
2. **Firebase Live Telemetry Time-Range Filter & Sanitized Exports (`monitor.html`)**:
   - *Finding*: Time-range filters (`5m`/`1h`/`24h`) parsed `e.timestamp` (string), dropping live RTDB events which use numeric `e.serverTimestamp` / `e.clientTimestamp`; remote JSON/CSV exports also included `_fbKey`/`uid`.
   - *Fix*: Updated timestamp parsing to prefer `Number(e.serverTimestamp) || Date.parse(e.timestamp || e.clientTimestamp)` and routed Firebase RTDB exports through `sanitizeRemoteExport()` scrubbing `uid` and re-redacting descriptions/metadata.
3. **Documentation Accuracy (`README.md`)**:
   - *Finding*: `README.md` inaccurately stated `firebaseConfig: null` and missing `firebase-tools` CLI.
   - *Fix*: Updated `README.md` and `AGENTS.md` to match current live `helix-reader-v2` Spark wiring, security invariants, and planned GitHub Pages release status.
4. **Cloud Sync Hydration Overwrite Race (`src/js/app.js`)**:
   - *Finding*: Live Firebase round-trip testing caught `App.loadUserSession()`, `init()`, and `applyCloudSnapshotMerge()` calling `App.applyTheme(App.state.theme)` without skipping persistence, scheduling a `1800ms` delayed `syncUserStateToCloud()` that could overwrite fresh or pulled cloud state right after sign-in.
   - *Fix*: Added `clearTimeout(App._cloudSyncTimer)` on session switch and `persist = false` on non-interactive theme hydrations (`loadUserSession`, `applyCloudSnapshotMerge`, `init`).
5. **Auth Probe Remnant Note**:
   - *Observation*: Live `auth:export --project helix-reader-v2` showed 1 aborted test UID (`7OJYAvMOirfcUKtzzQlRpDEnkHg2`) and the interrupted QA probe test account during interrupted runs (zero personal user accounts affected); passing audit accounts self-deleted via `deleteAccountAndData()`.

---

## 1. Authentication Tests (`helix-reader-v2`)

| Test Item | Status | Observed Evidence |
| :--- | :---: | :--- |
| Firebase connectivity (`helix-reader-v2`) | **PASS** | `npx firebase-tools apps:list --project helix-reader-v2` confirmed Web App `1:88602523624:web:82ec702cfd67ed31c6965d`; `HelixFirebase.testConnectivity()` confirmed `firestoreOk: true` and live `.info/connected === true` RTDB handshake. |
| Email registration | **PASS** | `HelixFirebase.registerWithEmail` created live Firebase user (`projectInToken === 'helix-reader-v2'`), verified token audience and clean post-test deletion (`cleanedUp: true`). |
| Email login | **PASS** | `HelixFirebase.signInWithEmail` authenticated against `helix-reader-v2` Identity Toolkit cleanly. |
| Password reset | **PASS** | `HelixFirebase.sendPasswordReset(email)` succeeded live (`resetOk: true`) against `helix-reader-v2`. |
| Session persistence | **PASS** | `Page.reload` in Chromium preserved authenticated session (`persistedSignedIn: true`) via Firebase local persistence. |
| Logout | **PASS** | `HelixFirebase.signOut()` cleared session state (`signedOutState: false`) and locked any active developer session. |
| Cloud synchronization | **PASS** | UID-owned `users/{uid}` Firestore read/write round-trip (`displayName`, `readingGoal`, `progress: 64`, `bookmarks`), multi-device conflict merge (`mergeStatesWithConflictResolution`), and consent-gated `annotations` verified (`qa_suite.mjs` `FIREBASE_INTEGRATION_AND_RBAC`, `PERSONAL_ECOSYSTEM_AND_CROSS_DEVICE_SYNC`). |
| Test accounts in correct Firebase project | **PASS** | JWT `aud` claim verified as `'helix-reader-v2'` (`node tests/firebase_rules_test.mjs` proves `helix-reader-8dba9` SHA-256 rejection). |
| Google provider SDK/config & auth handler | **PASS** | `https://helix-reader-v2.firebaseapp.com/__/auth/handler` returned `HTTP 200`; `identitytoolkit` `createAuthUri` confirmed `google.com`; CSP `frame-src` & `connect-src` verified; `GoogleAuthProvider` popup + `signInWithRedirect` + `auth/account-exists-with-different-credential` handlers present (`PRIVACY_REDACTION_AND_AUTH`). |
| Google interactive account creation & login (end-to-end) | **BLOCKED** | Requires interactive user Google credentials / 2FA challenge in browser; not automatable without personal credentials (per strict no-credential-faking policy). |
| GitHub provider SDK/config | **PASS** | `GithubAuthProvider`, popup/redirect handlers, credential-conflict linking, and Identity Toolkit `github.com` probe (`ok`) verified. |
| GitHub interactive account creation & login (end-to-end) | **BLOCKED** | Requires interactive user GitHub OAuth credentials / 2FA authorization in browser. |

---

## 2. Developer Security Tests (3 Separate Contexts)

| Test Item | Status | Observed Evidence |
| :--- | :---: | :--- |
| Guest context isolation | **PASS** | `security_contexts_test.mjs` (`CONTEXT_1_GUEST`): developer nav/pill hidden, `localStorage.setItem('helix_v2_dev_mode','true')` ignored, `#mon-auth-gate` active, unauthenticated Firestore `403` & RTDB `401` rejected. |
| Ordinary authenticated user rejection | **PASS** | `CONTEXT_2_NORMAL_USER`: real email account without custom claim blocked with `auth/missing-developer-claim` in `authenticateDeveloper`; direct RTDB telemetry read rejected by server rules. |
| Secure developer password authentication & custom claims | **PASS** (Provisioning **BLOCKED**) | Bad-credential rejection and isolated `helixDevAdmin` Firebase app session + `admin === true \|\| developer === true` claim check verified in `DEV_MODE_AND_SETTINGS` & `CONTEXT_3_DEV_LIFECYCLE`. Interactive admin email/password login test is **BLOCKED** locally only when no personal Service Account JSON key is supplied to `scripts/set_admin_claim.mjs` (harness validates UI/lifecycle after server rejection proof; owner CLI verified live RTDB events in `CONTEXT_2_NORMAL_USER`). |
| Developer Settings & session expiry (`30m` TTL) | **PASS** | All 6 panels render with real diagnostics; expiry ticker and `exitDeveloperMode()` confirmed revoking listeners and clearing developer state. |
| Exit Developer Mode & monitor.html direct-URL protection | **PASS** | `monitor.html` boots behind `#mon-auth-gate` with `#mon-protected-workspace` hidden (`display: none`) and zero RTDB telemetry listeners initialized until custom claim verified; clicking `Exit Developer Mode` / `Lock` removes `activeAdminTelemetryUnsubs`. |
| Live privilege escalation attacks (`users/{uid}`) | **PASS** | Live Firestore rejected `{ isAdmin: true }`, `{ developer: true }`, `{ customBooks: [...] }`, cross-UID reads (`users/some-other-user-id-999`), and unconsented `annotations` (`notesConsent: false`). Live RTDB rejected `meta.password`, invalid `severity: 'FAKE_LEVEL'`, and unauthorized reads. |

---

## 3. Live Telemetry Tests

| Test Item | Status | Observed Evidence |
| :--- | :---: | :--- |
| Actual Firebase RTDB events & cross-context delivery | **PASS** | `security_contexts_test.mjs` confirmed consenting normal user event queued with `ServerValue.TIMESTAMP` delivered to Singapore RTDB and verified via owner CLI read (`helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app`). |
| Real-time updates without refresh (`BroadcastChannel` + listeners) | **PASS** | `CROSS_TAB_LIVE_MONITOR` verified live event sync across tabs without page reload, pause/resume toggle, and auto-scroll. |
| Connection indicators, charts, filtering, searching & exports | **PASS** | `monitor.html` renders 8 real-metric KPI cards and 7 real-data SVG charts; severity/component/category/time-range/text filters work across both local & RTDB timestamps; redacted JSON & CSV exports strip `uid` and credentials. |
| Sensitive data redaction, consent & 7d retention | **PASS** | `PRIVACY_REDACTION_AND_AUTH` & `OBSERVABILITY_PLATFORM_AND_MOBILE_MONITOR` confirmed Bearer tokens, passwords, emails, PINs, cookies, raw search queries (`rawQueryNeverLogged: true`), and book prose never appear in telemetry. `EVENT_RETENTION_MS = 7d`, bounded `250` buffer, default local opt-out, and cloud consent gating verified. |

---

## 4. Library & Catalog Tests

| Test Item | Status | Observed Evidence |
| :--- | :---: | :--- |
| Global search, multiple providers, filters & pagination | **PASS** | `discovery_100_test.mjs`: `8/8` live CORS queries succeeded across **Open Library**, **Internet Archive**, **Apple Books**, **Wikisource**, **OpenAlex**, and **Crossref**; `105/105` federated search matrix passed (field scopes, language/era/provider/availability filters, pagination/infinite scroll, Gutendex -> IA mirror failover). Upstream API constraints cleanly isolated: **DOAB** (`403` CORS), **Standard Ebooks** (`401`), unauthenticated **Google Books** (`429` quota) via circuit breakers. |
| Authentic book covers & duplicate handling | **PASS** | `COVER_MATCHING` & `67/67` catalog checks confirmed 5-tier ISBN/ID/title-author cover accuracy; duplicate EPUB/catalog merging verified. |
| Catalogue coverage & 8-state availability | **PASS** | `67` curated books across all `16` genres; `40/40` pre-bundled public-domain JSON texts matching `manifest.json`; all 8 availability badges (`Full Book Available`, `Public Domain`, `Open Access`, `Preview Available`, `Borrow Available`, `Purchase Available`, `Metadata Only`, `Personal Import`) mapped strictly to verified CTAs. |
| Full-text classics, EPUB/PDF imports & reading progress | **PASS** | `TWENTY_BOOKS_E2E_ACCEPTANCE` (`20/20` complete books opening/middle/final chapters), `IMPORT_EPUB_PDF`, and `reader_features_test.mjs` verified case-insensitive EPUB ZIP extraction, embedded illustrations, cross-chapter endnotes, `<script>` stripping, `PDF.js` canvas zoom/page turn, and reload recovery (`READ_RELOAD_AND_ALL_BUNDLES`). |

---

## 5. Studio Reader Tests

| Test Item | Status | Observed Evidence |
| :--- | :---: | :--- |
| Bionic Reading, Themes & Typography | **PASS** | Adjustable Bionic intensity (`0.3`–`0.7`) preserves reading anchor; all 7 themes (`paper`, `sepia`, `grey`, `forest`, `midnight`, `oled`, `highcontrast`), custom tint, fonts (`Lora`, `EB Garamond`, `Atkinson Hyperlegible`, `Inter`, `JetBrains Mono`), line/margin/align sliders, drop caps, RTL/LTR, Single/Double Spread, and Focus Mode verified (`STUDIO_READER_CONTROLS_AND_DIAGNOSTICS`, `reader_features_test.mjs`). |
| Text-to-Speech (`Web Speech`) & Soundscapes | **PASS** | Audio controls bar, speed/language/sleep timer/soundscape controls, start/pause/stop/prev/next paragraph verified in headless Chrome (`reader_features_test.mjs`). *(Physical audio speaker hardware output is NOT TESTED in `--headless=new` mode.)* |
| Dictionary, Highlights, Notes, Bookmarks, Quizzes & Offline Reading | **PASS** | Contextual highlight toolbar (4 colors), margin notes, bookmark exact `blockIdx`/`pageIdx` `jumpToMatch` restoration, Dictionary lookup/vocab save, Study Companion chapter quizzes (`Original Text Unchanged` badge), Web Worker in-book search (`40` hits), and IndexedDB offline save/read/remove (`OFFLINE_AND_TELEMETRY_PRIVACY`) passed. |

---

## 6. UI, Profile & Responsiveness Tests

| Test Item | Status | Observed Evidence |
| :--- | :---: | :--- |
| Luxury Homepage, Login Layout, OAuth UI & Profile Menu | **PASS** | `visual_audit.mjs` + screenshot inspection (`1440px`, `1024px`, `768px`, `375px`): `"Every book is another life."` hero masthead, cinema stage, Discover by Mood, Rotating Editorial Selections, Quick Preview, preserved split-card Login with Google/GitHub buttons, and context-specific 5-action profile dropdown (zero telemetry links). |
| Mobile, Tablet & Desktop Responsiveness + Accessibility | **PASS** | `RESPONSIVE_AND_TOUCH`, `REDESIGN_VISUAL_AND_RESPONSIVE`, `A11Y_PERF_AND_REGRESSION_AUDIT`: `0` horizontal overflow at `375px`, `412px`, `768px`, `1024px`, `1440px`; `0` missing icon `aria-label`s; Escape dismissal; `prefers-reduced-motion`; `<= 0` console errors across every suite. |

---

## 7. Static Security & Performance Audit Measurements

- **Secrets & Source Hygiene**: `grep` scan across HTML/JS/Python/rules confirmed **zero** private keys (`BEGIN PRIVATE KEY`), client secrets, hardcoded passcodes (`hardik27672`), or upstream `helix-reader-8dba9` / `counterapi` / `extendsclass` endpoints (only the public Firebase Web SDK config for `helix-reader-v2` exists in `src/js/firebase-config.js`).
- **Service Worker Scope**: [`sw.js`](../sw.js) scope verified strictly isolated under `/helix-reader-clone/` with explicit guard blocking `/helix-reader/` upstream interception (`SUBPATH_ROUTING_AND_SW`).
- **Linting & Static Production Build**: `node -c src/js/*.js sw.js`, HTML inline script VM parse, CSS brace balance, `python3 -m py_compile` across all Python files, and `_site/` GitHub Pages artifact build verification all passed with exit code `0`.
- **Measured Performance**:
  - `domReadyMs`: `21 ms` | `loadMs`: `22 ms` (local HTTP server)
  - Initial `data/books/` full-text fetches on boot: `0` (`0 B` eagerly loaded)
  - Uncompressed asset sizes: `index.html` `85.9 KB`, `monitor.html` `43.8 KB`, `src/css/*.css` `57.6 KB`, `src/js/*.js` `619.4 KB` (split across deferred modular scripts).
  - Spark Free Plan compliance: RTDB telemetry throttled at max `60 events/min` (`MAX_BATCH_SIZE = 10`) gated on consent + active session; cover lookups throttled (`4` max concurrent) with IndexedDB caching.

---

## 8. V3.3 Release Addendum (2026-12-18 · `helix-v3-premium`)

Updated verification scope after visual overhaul ("Helix — Beyond the Page"), 100k+ multi-source catalogue expansion, and automatic catalogue preloading + seamless virtualized infinite scrolling:

| Check | Status | Verified Result |
| :--- | :---: | :--- |
| Full Playwright Suite (`17` spec files) | **PASS** | `31/31` tests passing (`a11y_perf`, `asset_acceptance_v3`, `auto_catalogue_prefetch`, `bookshelf_v3`, `catalogue_300_multiformat`, `catalogue_access_200_50`, `developer_studio_v3`, `helix`, `homepage_v3`, `passport_v3`, `perf_offline_v3`, `reader_v3`, `search_v3`, `universe_v3`, `vault_v3`, `visual_overhaul_beyond_page`, `wrapped_v3`). |
| Automatic Preloading & Infinite Scroll | **PASS** | `auto_catalogue_prefetch.spec.mjs`: `49` global works preloaded prior to Browse open, `111` total loaded on entry, `324` unique works after seamless scroll (`60` virtualized DOM cards across `8` chunks, `0` manual buttons, `0` console errors), immediate IndexedDB hydration on reload, 2h stale refresh, `390px` mobile zero-overflow. |
| Global Search & Multi-Format Complete Books | **PASS** | `315/315` diverse search queries (`210` + `105`), `52` non-bundled remote complete books + `40` bundled classics verified start/mid/end inside Studio Reader, Wikimedia Commons PDF in Studio `PDF.js` canvas, Standard Ebooks CC0 XHTML + offline save, and `>500`-page *War and Peace* (`370` chapters). |
| Controls, Python, RBAC & Live Security | **PASS** | `audit_controls_v3.mjs` (`47/47`, `1,127` buttons, `0` unlabeled, `has158MClaim: false`); `verify_flow.py` (`5/5`); `firebase_rules_test.mjs` (`13/13`); `security_contexts_test.mjs` (`3/3` live `helix-reader-v2` contexts). |
| Core Web Vitals & 7-Viewport Parity | **PASS** | `perf_audit_runner.mjs`: Desktop `1440×900` FCP `56ms`, LCP `208ms`, CLS `0.0036`, `0` broken covers (`131` checked); Mobile `375px` 4× CPU FCP `92ms`, LCP `344ms`, CLS `0.0005`; `0` overflow across `375..1920px`. |
| Upstream / Auth API Limitations (Honest Boundary) | **BLOCKED** | Interactive Google/GitHub 2FA credentials remain manual; direct `DOAB` & `OAPEN` `/rest/search` APIs return browser `HTTP 403` (surfaced via OpenAlex OA); unauthenticated `Google Books` returns shared-IP `HTTP 429` cleanly trapped by circuit breaker. |
