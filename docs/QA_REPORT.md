# Helix Reader v2 — Security, Performance & QA Audit Report

**Branch:** `helix-v2`  
**Authorized Repository:** `https://github.com/hardik-arora/helix-reader-clone`  
**Automated Test Runner:** `node tests/qa_suite.mjs` & `python3 verify_flow.py`  
**Audit Status:** Passed (`0` uncaught JS exceptions, `0` responsive overflow issues)

---

## 1. Security Audit & Fixes

| Area | Finding | Fix Implemented | Verification |
| :--- | :--- | :--- | :--- |
| **Upstream Backend Isolation** | Verified clone must never contact or mutate original project's Firebase (`helix-reader-8dba9`), CounterAPI (`helixreader`), or ExtendsClass (`ffaaeaa`) endpoints. | Enforced `<meta http-equiv="Content-Security-Policy">` (`connect-src` allowlist, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`). Zero upstream credentials or endpoints present. | `STATIC_DEPLOY_AUDIT` & `BOOT_SECURITY_PERF` (`PASS`) |
| **Third-Party Auth / Password Collection** | Simulated OAuth / Google password / PIN prompts must not exist. | Seamless local **Guest Reader** default on boot; optional local profiles use salted Web Crypto PBKDF2-SHA256 (`100,000` iterations) via `HelixSecurity.hashPassword()`. | `BOOT_SECURITY_PERF` (`hasAuthPasswordPromptForGoogle: false`) |
| **Inline DOM XSS / Attribute Breakout** | Dynamic strings interpolated into inline `onclick="... '${escapeHtml(x)}' ..."` handlers (queries, tags, authors, book IDs) could break out of JS string literals if containing `'` or `\`. | Added `HelixSecurity.escapeJsAttr()` and refactored dynamic event handlers in `src/js/app.js`, `src/js/reader.js`, and `src/js/ai_tools.js` to pass values via `data-*` + `this.dataset.*`. | `SECURITY_HARDENING` (`xssBlocked: true` using `evil';window.__xssTriggered=true;//\\`) |
| **SVG Data URI & Book HTML Sanitization** | `sanitizeUrl()` previously accepted any `data:image/svg+xml` payload. Untrusted EPUB HTML could embed `<script>` or `<iframe>`. | Updated `sanitizeUrl()` to reject `<script`, `on*=`, `javascript:`, `<foreignObject`, and `<iframe` inside SVG data URIs. Maintained strict allowlist in `sanitizeBookHtml()`. | `SECURITY_HARDENING` (`blockedSvg: true`, `noScriptInHtml: true`) |
| **Malicious EPUB Archive Expansion (Zip Bombs & Path Traversal)** | Native ZIP parser lacked decompressed byte-stream caps, central directory entry limits, bounds checks, XML DTD stripping, and path traversal checks. | Capped `MAX_ZIP_ENTRIES = 2500`, `MAX_ENTRY_INFLATED_BYTES = 12 MB`, and cumulative streaming `MAX_ARCHIVE_INFLATED_BYTES = 80 MB` inside `inflateRaw()`. Added `isSafeArchiveEntryPath()`, bounds checks, and XML `<!DOCTYPE`/`<!ENTITY` stripping. | `SECURITY_HARDENING` (`bombRejected: true`) |
| **Untrusted PDF Handling** | Dynamically loaded PDF.js lacked explicit `isEvalSupported: false`, `disableAutoFetch: true`, and `crossOrigin` isolation. | Hardened `pdfjs.getDocument({ data, isEvalSupported: false, disableAutoFetch: true, disableStream: true })` and verified `%PDF-` signature before parsing. | `SECURITY_HARDENING` (`badPdfRejected: true`), `IMPORT_EPUB_PDF` (`PASS`) |
| **Unused Third-Party CDN Dependencies** | `index.html` loaded `PapaParse@5.4.1`, `JSZip@3.10.1`, and `epub.js@0.3.93` (~300 KB+ external JS) on boot despite custom CSV/ZIP parsers being active. | Removed all 3 external `<script>` tags from `index.html`. Zero third-party scripts load on initial boot. | `BOOT_SECURITY_PERF` (`thirdPartyScriptCount: 0`) |
| **Unnecessary Telemetry** | `helix_v2_telemetry` automatically wrote session timestamps on guest/user loads. | Made local session logging strictly opt-in (`HelixStorage.isTelemetryEnabled()` defaults `false`) with a Settings toggle and one-click wipe. | `BOOT_SECURITY_PERF` (`telemetryEmptyByDefault: true`) |
| **External Link Tabnabbing** | `presentation.html` external links with `target="_blank"` lacked `rel="noopener noreferrer"`. | Added `rel="noopener noreferrer"` across external `target="_blank"` anchors in `presentation.html`. | Static inspection (`PASS`) |

---

## 2. Performance & Architecture Optimizations

- **On-Demand Book Loading (`bookBundlesLoadedCount: 0` on Home)**: Confirmed initial boot loads only lightweight catalog metadata (`data/public_domain_catalog.json`, `books.json`, `digital_library_starter.csv`, `data/books/manifest.json`) — full-text JSON bundles (`data/books/RES-*.json`) are fetched only when opening a book or clicking `Save Offline`.
- **Web Worker Non-Blocking In-Book Search (`src/js/search_worker.js`)**: Offloads multi-chapter full-text scanning off the main thread during reading (with automatic synchronous fallback if `Worker` is restricted). Verified returning `40` bounded snippet hits for `"Bennet"` across *Pride and Prejudice* (`63` chapters).
- **Cover Resolution Concurrency & Low-Bandwidth Saving (`src/js/cover_resolver.js`)**: Added a concurrency semaphore (`MAX_CONCURRENT_COVERS = 4`) preventing API request storms during fast Browse scrolling, added `width="180" height="270"` dimensions on cards to prevent layout shift, and short-circuits external cover probes cleanly when offline or on `saveData`/`2g`.
- **Non-Blocking EPUB/PDF Import & Cancellable PDF Rendering (`src/js/importer.js`, `src/js/reader.js`)**: Capped inline EPUB image extraction (`MAX_INLINE_IMAGES = 40`), yielded periodically during large EPUB/PDF ingestion, canceled in-flight PDF `RenderTask` instances on rapid navigation/zoom, and bounded continuous PDF scroll to 3 active canvases.

---

## 3. Automated Functional & Responsive Verification (`node tests/qa_suite.mjs`)

Tested via ephemeral Node static server simulating GitHub Pages subpath (`/helix-reader-clone/index.html`) + headless Google Chrome CDP:

| Test Group | Result | Observed Metrics |
| :--- | :---: | :--- |
| **Static & Subpath Deploy Audit** | `PASS` | `40/40` `data/books/*.json` present and matching `manifest.json` (`verifiedCount === 40`); `.nojekyll` present; zero upstream refs; zero unused CDNs |
| **Catalog & Cover Integrity** | `PASS` | `67` catalog books loaded across `16/16` canonical genres; unique verified Open Library/ISBN covers per title |
| **Full-Text Reader & Persistence** | `PASS` | *Pride and Prejudice* (`RES-FIC-0020`): `63` chapters opened in-app; authentic opening prose verified; single-page turn forward/back, chapter jump (`idx 4`), Worker search (`40` hits), and reading position restoration verified |
| **EPUB & PDF Importer** | `PASS` | Synthetic EPUB extracted embedded PNG cover (`data:image/png`), rendered sanitized HTML (`<script>` stripped without execution); synthetic PDF passed `%PDF-` signature validation and opened in reader |
| **Offline, Dark Mode & Search** | `PASS` | IndexedDB `saveBookText` offline download + delete verified; `charcoal-theme` & `ivory-theme` toggling verified; `Austen` search & all `12` view navigations verified |
| **Desktop, Tablet & Mobile Viewports** | `PASS` | Zero horizontal overflow across `iPhone_375` (`375/375`), `Android_412` (`412/412`), `iPad_Portrait_768` (`768/768`), `iPad_Landscape_1024` (`1017/1024`), and `Desktop_1440` (`1433/1440`) |
| **Touch Swipe vs Text Selection** | `PASS` | Paginated horizontal touch swipe (`dx = -160`) turned page cleanly; swipe while text selection was active (`window.getSelection()`) did **not** trigger accidental page turns; `selectionchange` listener updates floating toolbar on touch |
| **Developer Control Centre & HUD (`DEV_MODE_AND_SETTINGS`)** | `PASS` | 5-click sidebar brand unlocks Developer Mode without hardcoded passcodes; all 6 diagnostic panels render; `runHealthCheck()` passes 5/5 checks; `readerDiagnosticsOverlay` HUD toggles live in Studio Reader |
| **Privacy Redaction & Login UX (`PRIVACY_REDACTION_AND_AUTH`)** | `PASS` | Secret/bearer/password strings redact to `[REDACTED]`; restored `Forgot Password?` local PBKDF2 reset + Google/GitHub UI buttons never request external passwords/PINs |
| **Cross-Tab Live Monitor (`CROSS_TAB_LIVE_MONITOR`)** | `PASS` | `monitor.html` renders 8 KPI cards, 7 real-data SVG charts, live `BroadcastChannel` + `storage` cross-tab sync, filters, JSON & CSV exports, and Firebase admin claim gate |
| **Federated Browse Filters & Copilot (`BROWSE_FILTERS_FUZZY_AND_COPILOT`)** | `PASS` | Provider, Publication Era, and 8-state Availability filters active; typo fuzzy matching finds `Pride and Prejudice` from `"Prid and Prejudce"`; Copilot commands execute cleanly |
| **Firebase Isolation, Auth UI & Rules (`FIREBASE_INTEGRATION_AND_RBAC` + `firebase_rules_test.mjs`)** | `PASS` | `firestore.rules` & `database.rules.json` verified across 13/13 RBAC cases; upstream project rejected via SHA-256 guard; Developer Settings Firebase diagnostics, consent toggles, and unprivileged Monitor rejection verified |
| **Editorial Redesign & Responsive Visual Check (`REDESIGN_VISUAL_AND_RESPONSIVE`)** | `PASS` | `0` horizontal overflow on `auth`, `browse`, and `developer` pages across `375px`, `768px`, `1024px`, and `1440px`; mobile `.auth-mobile-logo` visible; Home Global Search, full-text classic filter, and Detail Editions verified |
| **Worldwide Discovery, Clustering & Edition Selection (`WORLDWIDE_DISCOVERY_AND_EDITIONS`)** | `PASS` | Verified ISBN detection, multilingual ISO code normalization, unverified `full_text` spoofing rejection, 6-provider federated aggregation (`Open Library`, `Google Books`, `Gutendex`, `Wikisource`, `DOAB`, `Standard Ebooks`), edition clustering + switcher, autocomplete suggestions, and `rawQueryNeverLogged: true` |
| **20-Book Complete Full-Text Reader Acceptance (`TWENTY_BOOKS_E2E_ACCEPTANCE`)** | `PASS` | All `20/20` flagship classics opened cleanly in `HelixReader`; beginning (`ch 0`), middle, and final chapters rendered authentic non-empty prose; double-spread, bookmark persistence, reading progress persistence, and reader telemetry verified |
| **Studio Reader Controls, Bionic Intensity, Study Companion & Extended Diagnostics (`STUDIO_READER_CONTROLS_AND_DIAGNOSTICS`)** | `PASS` | Verified all 7 reading themes, typography anchor preservation, Bionic intensity scaling (`0.3` vs `0.6`), Study Companion notes/vocab/characters/offline chapter quizzes (`Original Text Unchanged` badge), double-spread, RTL, audio bar, Reader Diagnostics HUD, Dev Panel #5 (`Pagination`, `Duration`, `Cache`, `Errors`), and `0` horizontal overflow at `1440px`, `768px`, and `375px` |
| **Personal Ecosystem & Cross-Device Conflict Resolution (`PERSONAL_ECOSYSTEM_AND_CROSS_DEVICE_SYNC`)** | `PASS` | Verified Collections search/filter/sort, Knowledge highlight color filtering & inline Vocab Review, Monthly Reading History & Goal Completion, two-device conflict resolution merge (progress, favorites, collections, active seconds, consented highlights/vocab), language-aware recommendations, Dev Cloud Sync diagnostics, Profile rename, and Account deletion cleanup with zero private history leaked to telemetry |
| **Observability Platform & Mobile Monitor (`OBSERVABILITY_PLATFORM_AND_MOBILE_MONITOR`)** | `PASS` | Verified email/token/pin/cookie redaction, `appVersion` event tagging, Dev Firebase latency/last-connected/error/download-manager diagnostics, 8 KPIs & 7 real-data charts (`Cloud Sync Performance`, `Diagnostic Event Frequency`), time-range filter, event inspection modal, copy payload, and `0` horizontal overflow on `monitor.html` at `375px` mobile |
| **Python Integration Suite (`python3 verify_flow.py`)** | `PASS` | All `5/5` steps passed (`library.db` search, NLP readability, Easy Mode segmentation, recommendations, simulation check) |

---

## 4. Known Constraints & Unresolved External Dependencies

1. **Client-Side PDF Canvas Rendering Requires `cdnjs.cloudflare.com` Network Access on First PDF Open**: To avoid bundling multi-megabyte binary workers directly into git while supporting optional PDF canvas rendering, `PDF.js 3.11.174` lazy-loads from Cloudflare CDN only when a user opens/imports a `.pdf` file. In strictly offline environments before CDN caching, `.pdf` opening gracefully falls back to extracted text chapters stored locally at import time.
2. **External Metadata / Cover / Dictionary / Translation APIs**: Live search (Open Library, Gutendex, Google Books, Wikisource), dictionary lookups (DictionaryAPI / Datamuse), and optional passage translation (MyMemory) rely on browser network connectivity and CORS availability of those public services. All core bundled classics, imported personal ebooks, library shelves, highlights/notes, and offline IndexedDB downloads continue functioning offline.
3. **Clone Firebase Project & Emulator Dependencies**: `src/js/firebase-config.js` defaults to unconfigured (`null`) so the app runs out-of-the-box in honest **Local Fallback Mode** without contacting upstream backends. Live cloud Firebase Auth, Firestore sync, and RTDB monitoring activate as soon as a clone-specific `firebaseConfig` is supplied (see `docs/FIREBASE_SETUP.md`). Running Google's local Firebase Emulator Suite JARs additionally requires Java 17+ and `firebase-tools` (not installed in the current build environment, so security rules were verified directly via `tests/firebase_rules_test.mjs`).
