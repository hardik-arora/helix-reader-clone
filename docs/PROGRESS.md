# Helix Reader v2 — Implementation Progress & Audit Log

## Branch & Repository Status
- **Repository**: `https://github.com/hardik-arora/helix-reader-clone`
- **Branch**: `helix-v2` (branched from `main` at `8c4bc51`)
- **Upstream Protection**: Verified `origin` fetch/push exclusively targets `helix-reader-clone`.

---

## Phase 0: Initial Codebase Audit (Completed)
Audited all files (`index.html` [11,296 lines], `books.json`, `digital_library_starter.csv`, `monitor.html`, `app.py`, `db_setup.py`, `search.py`, `reading_support.py`, `ai_tools.py`, `sync_covers.py`, `verify_flow.py`).

### Key Issues Identified
1. **Monolithic & Duplicated `index.html`**: 515 KB file with duplicate function definitions (`handleCoverError` x3, `getCoverUrl` x2, `renderBookCard` x2, `findBookFromSpeech` x2, `speak` x2), invalid nested `<select>` HTML, duplicate `id="easy-prev-btn"`, and missing `getFallbackSvg()` throwing `ReferenceError`.
2. **Placeholder Catalogue**: `seedProceduralCatalog()` generated 14,982 synthetic books with boilerplate summaries/excerpts.
3. **No Real In-App Full-Text Reading**: "Read Book" only opened an external redirect modal; "Read Excerpt" only showed 1 paragraph; `toggleEasyMode()` discarded `readerBook.content`.
4. **Cover Art Bugs**: Fallback cover pointed to Nietzsche's *Beyond Good and Evil* (`526786-L.jpg`) for unrelated books; detail cover overlaid text on top of real cover images.
5. **Security & Shared Production Risks**:
   - Connected directly to upstream production Firebase (`helix-reader-8dba9`), CounterAPI (`helixreader`), and ExtendsClass (`ffaaeaa`) — risking mutation of original project resources.
   - Hardcoded plaintext developer passcode (`hardik27672`) and plaintext passwords in `localStorage`.
   - Unescaped HTML interpolation (`innerHTML`) across search results, vocab, highlights, and telemetry.
6. **Broken Features**: `filterCatalog()` / `catalog-search-input` missing in Author Explorer; Copilot referencing nonexistent pages (`discover`, `settings`, `stats`) and nonexistent themes (`midnight-velvet`, `paperback`); `Bookworm` badge missing icon; importer limited to plain textarea paste (no `.txt`/`.md`/`.epub`/`.html` file import).
7. **Mobile & UX Gaps**: Hardcoded 2-column detail grid (`1.5fr 1fr`) breaking on narrow screens; floating Siri HUD overlapping mobile controls; missing Kindle/Apple Books essentials (pagination, TOC, bookmarks, persistent inline highlights, notes, in-book search, reading time).

---

## Implementation Plan & Milestones

- [x] **Milestone 1: Repo Safety, Branch Setup & Documentation**
  - Verify clone-only remote, create `helix-v2` branch, create `AGENTS.md`, `docs/ARCHITECTURE.md`, and `docs/PROGRESS.md`.
- [x] **Milestone 2: Modular CSS & Public-Domain Catalog Metadata**
  - Build `src/css/themes.css` (40+ app themes + 6 dedicated reader surface themes) and `src/css/styles.css` (responsive layout, Kindle/Apple Books reader studio, 3D book jackets).
  - Create `data/public_domain_catalog.json` with legal public-domain source identifiers (`gutenberg_id`, `wikisource_title`, `archive_id`, `olid`, `isbn`).
- [x] **Milestone 3: Core Security, Storage, Catalog & API Layers**
  - Implement `src/js/security.js` (XSS escaping, URL validation, bespoke SVG cover fallback, Web Crypto salted PBKDF2 hashing).
  - Implement `src/js/storage.js` (IndexedDB `HelixReaderV2DB` for full texts/imported ebooks + `localStorage` state + local-only telemetry).
  - Implement `src/js/catalog.js` and `src/js/api.js` (Gutendex + Open Library + Wikisource `origin=*` + Internet Archive + Free Dictionary API + clean cover pipeline).
- [x] **Milestone 4: Personal Ebook Importer & Kindle-Grade Reader Engine**
  - Implement `src/js/importer.js` (drag-and-drop / file upload for `.epub`, `.txt`, `.md`, `.html` + paste editor + auto chapter extraction + IndexedDB storage).
  - Implement `src/js/reader.js` (Paginated & Continuous Scroll modes, TOC drawer, persistent inline highlights, margin notes, bookmarks, in-book search, 6 reader surfaces, 4 font families, Bionic Reading, Reading Ruler, Easy Focus Mode, TTS with word sync, Web Audio soundscapes).
- [x] **Milestone 5: Study Tools, Copilot, Local Auth, UI Shell & Monitor Decoupling**
  - Implement `src/js/ai_tools.js` (Flesch-Kincaid NLP readability, summarizer, lexical dictionary, author explorer, quizzes, academic citations).
  - Implement `src/js/copilot.js` (non-intrusive command/voice assistant drawer with fixed route/theme targets).
  - Implement `src/js/auth.js` (local-first salted PBKDF2-SHA256 authentication + Guest mode + JSON backup export/import).
  - Implement `src/js/app.js` and modular `index.html` (Continue Reading banner, Featured carousel, curated shelves, live Gutendex/Open Library/Wikisource search, Book Detail, My Library Sanctuary, Importer dropzone).
  - Decouple `monitor.html` from external/upstream Firebase, CounterAPI, and ExtendsClass endpoints.
- [x] **Milestone 6: Verification, Browser Inspection & PR Readiness**
  - Ran `node --check` across all 10 JS modules (0 syntax errors).
  - Ran `python3 db_setup.py` and `python3 verify_flow.py` (all 5 integration steps passed).
  - Verified live site on local HTTP server in headless Google Chrome (desktop `1280x800` & mobile `390x844`):
    - Catalog merged 47 books (`14` Public Domain shelf cards, `14` Fiction shelf cards, `6` Featured slides).
    - Book Detail (`RES-FIC-0020`, *Pride and Prejudice*) rendered real cover, quiz, and metadata.
    - Public-domain full-text reader (`RES-PHI-0037`, *The Art of War*) fetched 19 chapters (`1,807` words in Chapter 1) from Wikisource with TOC navigation.
    - Global search (`Sherlock Holmes`) streamed 18 dynamic results from Wikisource + Open Library.
    - Custom paste/import opened Studio Reader with Paginated mode, Bionic Text (`14` spans), and active Bookmark.
    - Mobile viewport `390x844` had zero horizontal overflow (`scrollWidth === 390`).
    - `monitor.html` rendered local session monitor with zero console/runtime errors.
- [x] **Milestone 7: Editorial UI/UX Redesign & Multi-Viewport Inspection**
  - Redesigned visual identity around Warm Ivory (Light), Deep Charcoal (Dark), Forest Green (`#1B4D3E` / `#4C9178`), and Muted Gold (`#A6834B` / `#C5A065`) with editorial serif headings (`Cormorant Garamond`) and clean sans-serif UI (`Plus Jakarta Sans`).
  - Built desktop sidebar (`Home`, `Discover`, `Browse Books`, `My Library`, `Continue Reading`, `Favorites`, `Collections`, `Reading Activity`, `Import Books`, `Settings`) and responsive mobile bottom navigation + More sheet.
  - Upgraded Homepage with Personalized Welcome, Continue Reading card, Reading Challenge goal tracker, Featured Carousel, Literary Classics, Recently Added, Interest/History Recommendations, Genre Discovery, Author Discovery, and Recently Opened Books.
  - Upgraded Book Cards (2:3 portrait proportions, status badges, favorite toggle, keyboard accessibility, SVG underlay) and Book Details (publication info, languages, actual vs estimated reading duration, formats, copyright/licence, content source, working `Read Now`, `Add to Library`, legal `Download`, `Similar Books`, and `More by Same Author` — with zero fake ratings/reviews/downloads).
  - Upgraded Instant Search (title, author, genre, ISBN, live autocomplete suggestions, recent searches, language & full-text filters, sorting, skeleton loaders).
  - Verified across `375px`, `768px`, `1024px`, and `1440px` viewports in headless Google Chrome (`ERRORS: NONE`, `overflowX: false`) and visually inspected screenshots of Home, Shelves, Dark Mode, Book Details, and Reader Studio.
  - Fixed apostrophe-in-title `SyntaxError` in cover handlers (`data-*` attributes) and updated exact edition covers for *The Art of War* and *The Adventures of Sherlock Holmes*.
- [x] **Milestone 8: Intelligent 5-Tier Cover System, 16-Category Catalogue & Metadata Standards**
  - Researched and documented licensing, attribution, caching, and rate limits for Open Library Covers API (`100 req/5 min` ISBN limit vs CDN `cover_id`), Google Books API (mandatory attribution + transient session caching only), Gutendex / Project Gutenberg, and Wikimedia Commons API (`extmetadata` license check).
  - Implemented `src/js/cover_resolver.js` (5-tier exact-match cover resolution, client-side ISBN rate guard, low-bandwidth `-S.jpg` support, `titlesMatch`/`authorsMatch` verification, Google Books/Open Library/Wikimedia attribution links, SVG typographic fallback) and IndexedDB v2 `coverCache` in `src/js/storage.js`.
  - Expanded `data/public_domain_catalog.json` to `32` verified public-domain classics covering all `16` supported genres (`Fiction`, `Philosophy`, `Psychology`, `History`, `Science`, `Technology`, `Poetry`, `Mystery`, `Adventure`, `Romance`, `Horror`, `Biography`, `Economics`, `Education`, `Children's Literature`, `World Literature`), yielding `59` deduplicated canonical catalog entries (`32` full-text, `27` externally borrowable).
  - Standardized canonical 17+ field Book Data Model in `src/js/catalog.js` and `src/js/api.js`, added remote search metadata validation + session cache (`remoteSearchCache`), and added paginated Browse Grid (`24` books/page) and 4-state availability filtering (`full_text`, `externally_borrowable`, `preview_only`, `imported`).
  - Verified cleanly after final edits:
    - `node --check` passed on all `src/js/*.js` modules; `python3 verify_flow.py` passed all 5 integration steps.
    - Headless Google Chrome CDP suite (`127.0.0.1:8080`): `CATALOG_AUDIT` (`59` books, `16/16` genres covered, `0` schema omissions), `BROWSE_AUDIT` (`24` cards/page pagination verified), `34` representative book Detail pages tested (`34/34` rendered complete with `34/34` real cover images loaded), `48/48` paginated Browse book card covers loaded real photography (`brokenTitles: []`), remote search returned `19` validated hits, `0` horizontal overflow across `375px`, `768px`, `1024px`, and `1440px`, and `JS_ERRORS: NONE`.
- [x] **Milestone 9: Full-Text Reading Engine, Reproducible Ingestion, Multi-Format Support & Offline Manager**
  - Built reproducible static mirror ingestion script (`scripts/ingest_public_domain.py`) pulling cleanly from Project Gutenberg's official PGLAF mirror (`gutenberg.pglaf.org`, polite `User-Agent` & `2.0s` rate delay) into per-book JSON bundles (`data/books/*.json` + `data/books/manifest.json`), verifying completeness across first, middle, and final chapters for all 20 initial flagship classics (including verified Garnett/Jowett/Long translations and jurisdiction-aware `copyrightScope` metadata).
  - Implemented strict untrusted ebook sanitizer (`HelixSecurity.sanitizeBookHtml` in `src/js/security.js`), EPUB reader/importer upgrades (`JSZip` + `epub.js`, embedded base64 images, sanitized CSS, structural CFI base), client-side PDF rendering (`PDF.js` canvas pages, zoom/fit-width, outline/page jump, text search index), and multi-chapter HTML/Markdown/Plain-Text ingestion in `src/js/importer.js`.
  - Upgraded `src/js/reader.js` with layout-aware reflowable pagination (`Display Page X of Y (Reflowable)`), persistent structural `readingLocations` surviving typography changes and browser refreshes, touch swipe gestures, extended keyboard shortcuts, Fullscreen API toggle, dual chapter/book progress & remaining reading time estimation, inline editorial illustrations, and interactive footnote popovers.
  - Added IndexedDB v3 `bookFiles` + `bookTexts` quota/storage telemetry (`150 MB` soft limit), streaming offline downloads with `%` progress & `AbortController` cancellation, and one-click deletion in Book Details and Settings.
  - Verified cleanly in headless Google Chrome (`verify_reader_acceptance.mjs`):
    - `20 / 20` flagship public-domain books opened cleanly inside Helix Reader with verified non-empty first, middle, and final chapters (`allTwentyPassed: true`).
    - Paginated page navigation, font-size reflow anchor preservation, in-book search (`84` hits), bookmarking, IndexedDB offline save & removal, HTML/EPUB (`JSZip` + image/CFI + `<script>` stripped) & PDF (`PDF.js` canvas) imports, and `Page.reload` progress restoration (`Chapter 12, Display Page 2, 18%`) all passed with `0` overflow and `JS_ERRORS: NONE`.
    - Verified `ZERO_ABSOLUTE_ROOT_PATHS` across `index.html` and `src/` for `/helix-reader-clone/` GitHub Pages subpath compatibility, plus `node --check` on all `src/js/*.js` files and `python3 verify_flow.py`.
- [x] **Milestone 10: Distraction-Free Reading Studio & Accessible Typography Upgrade**
  - Implemented all 7 dedicated reading themes (`Paper White`, `Warm Sepia`, `Soft Grey`, `Forest Green`, `Midnight Black`, `High Contrast`, `OLED Black`) + custom background tint selector in `src/css/themes.css` and `src/js/reader.js`.
  - Added full typographic & craft controls: `Lora`, `EB Garamond`, `Atkinson Hyperlegible` (accessible sans-serif / dyslexic spacing), `Inter`, `JetBrains Mono`; font size (`14–30px`), font weight (`400`/`500`/`600`), line height, paragraph spacing, page margins, width, alignment, optional drop caps, subtle page-turn animation, and auto-hiding minimal navigation bar.
  - Added Double-Page Spread mode on large displays (`>= 980px`) degrading cleanly on tablets/phones, Right-to-Left (`RTL`/`LTR`/`Auto`) direction support, and responsive mobile reader bar wrapping (`<= 768px`).
  - Expanded contextual selection tools (4 highlight colours, Note, Bookmark Passage, Search in Book, Copy with copyright guard, Define Word, and Optional Machine Translation popover) and added the non-destructive **Study Companion Drawer** (`Summary`, `Vocab`, `Characters & Notes`, `Questions` — explicitly labeled as optional assistance while leaving original text intact).
  - Upgraded TTS controls with previous/next paragraph stepping, language & voice pickers (honestly distinguishing `Local` vs `Online (Internet)` voices), active passage/word scroll sync, speed (`0.75x–1.75x`), and sleep timer (`5/15/30m` or end of chapter).
  - Persisted reading preferences cleanly under `helix_v2_reader_prefs` independently of per-book progress and verified all tools work out of the box in Guest mode.
  - Verified cleanly in headless Google Chrome (`verify_typography_studio.mjs`) across `1440x900` (desktop double spread), `768x1024` (tablet), and `375x844` (mobile): all 7 themes, independent preference survival across books & reload, contextual tools, Study Companion, zero horizontal overflow (`375 === 375`, `768 === 768`, `1440 >= 1433`), and `JS_ERRORS: NONE`.
- [x] **Milestone 11: Personal Library, Knowledge System, Authentic Statistics, Goals & Explainable Discovery**
  - Expanded My Library with all 7 shelves (`Currently Reading`, `Want to Read`, `Completed`, `Favorites`, `Downloaded`, `Recently Opened`, `Imported Books`), plus drag-and-drop custom bookshelves in `Collections` (`handleCollectionDrop` + dropzone highlighting & quick-remove controls).
  - Upgraded `src/js/importer.js` & `src/js/app.js` with file size & magic-byte validation (`validateImportFile`), embedded EPUB cover extraction (`coverDataUrl`), and duplicate detection (`findDuplicateImport`).
  - Built honest idle-filtered active reading tracker in `src/js/reader.js` & `src/js/app.js` (15s active heartbeats excluding idle/hidden browser time, real daily minutes chart, consecutive reading streaks, chapters completed, genre breakdown, and empty-state onboarding), plus configurable Daily/Monthly/Annual goals and optional Browser `Notification` reminders.
  - Built the searchable, book-filterable, taggable Personal Knowledge System (`renderKnowledgeSection`) with Markdown/JSON export (`exportPersonalKnowledge`) respecting content licences (redacting copyrighted quotes while keeping public-domain & personal excerpts intact).
  - Added multi-faceted Discovery (`Theme`, `Language`, `Length`, `Public Domain Only`) and explainable recommendation reason badges (`.reason-pill`) on Home & Discover.
  - Upgraded accessibility (`skip-link`, `<main>` landmark, `:focus-visible`, `aria-live="polite"`) and versioned schema migrations (`STATE_SCHEMA_VERSION = 2` via `migrateUserState`) + full local data wipe (`confirmDeleteAllLocalData`).
  - Verified cleanly in headless Google Chrome (`verify_advanced_features.mjs` on `127.0.0.1:8081`): schema v1->v2 migration, empty stats banner, all 7 library tabs, collection drag-and-drop, EPUB validation/embedded cover/duplicate blocking, Knowledge System filtering/tagging/licence-aware export, active time & streaks & goals, explainable discovery, full local data wipe, zero horizontal overflow across `1440px` and `375px`, and `JS_ERRORS: NONE`.
- [x] **Milestone 12: Security, Performance, Mobile/Tablet & Automated QA Hardening**
  - Removed all 3 unused/redundant third-party boot `<script>` tags (`PapaParse`, `JSZip`, `epub.js`) from `index.html`, added restrictive Content Security Policy `<meta>`, and added `rel="noopener noreferrer"` to external `target="_blank"` anchors in `presentation.html`.
  - Mitigated inline `onclick` JS string breakout across `src/js/app.js`, `src/js/reader.js`, and `src/js/ai_tools.js` (`data-*` + `escapeJsAttr`), hardened `sanitizeUrl()` against SVG script payloads, added streaming zip-bomb / path-traversal / DTD guards in `src/js/importer.js`, locked down PDF.js (`isEvalSupported: false`, `disableAutoFetch: true`, `disableStream: true`, task cancellation, bounded scroll canvases), and made local telemetry opt-in by default (`src/js/storage.js`).
  - Added dedicated Web Worker search (`src/js/search_worker.js`), cover lookup concurrency throttling (`4` max in `src/js/cover_resolver.js`), explicit card image dimensions (`180x270`), and touch selection vs swipe protection (`src/js/reader.js`, `src/css/styles.css`).
  - Committed automated E2E QA suite (`tests/qa_suite.mjs`) covering subpath deployment (`/helix-reader-clone/`), security payloads, cover accuracy, reader flows, EPUB/PDF imports, offline downloads, dark mode, and 5 responsive device viewports (`375px`, `412px`, `768px`, `1024px`, `1440px`), documenting all verified outcomes in `docs/QA_REPORT.md`.
- [x] **Milestone 13: Full 40/40 Public-Domain Bundling, Reader Emphasis Typography & Mid-Read Reload Recovery**
  - Expanded `scripts/ingest_public_domain.py` with Wikisource natural-ordered chapter ingestion (`download_wikisource_chapters`), bounded Gutenberg `[Illustration: ...]` caption normalization, duplicate TOC front-matter pruning, and clean heading bracket sanitization (`Chapter I]` → `Chapter I`).
  - Ingested all remaining public-domain classics into `data/books/*.json` and `data/books/manifest.json` (`40 / 40` verified complete public-domain classics ready offline with zero external runtime fetch required, including *The Art of War*, *Walden*, *The Odyssey*, *Don Quixote*, *The Tale of Genji*, *Leaves of Grass*, *The Wealth of Nations*, *The Interpretation of Dreams*, *Relativity*, *Narrative of the Life of Frederick Douglass*, and *Hamlet*).
  - Upgraded `src/js/reader.js` (`parseInlineEmphasisSegments`, `renderBlockHtml`) to render Project Gutenberg `_italics_` spans as clean semantic `<em>` elements (preserving TTS word-boundary `charPos` accuracy), render `[Illustration: ...]` plates cleanly as sibling `<figure>` elements rather than nested `<p>` tags, debounce `scroll` persistence (`240ms` + immediate flush on `closeReader`/`pagehide`), and restore continuous-scroll `scrollY` offsets reliably.
  - Added `#read/<bookId>` hash route synchronization in `src/js/app.js` so refreshing mid-chapter resumes active reading cleanly without returning to Home or Details.
  - Verified cleanly after all edits (`40/40` manifest bundles verified, italic `<em>` & `<figure>` DOM verified, `#read/<id>` reload recovery verified, `0` overflow across 5 viewports, and `JS_ERRORS: NONE`).
- [x] **Milestone 14: Feature Preservation Audit, Developer Control Centre, Cross-Tab Live Observability & Federated Search Upgrade**
  - Audited commit `8c4bc51` vs `helix-v2` across 17 feature areas (`docs/FEATURE_INVENTORY.md`) and updated `AGENTS.md` with permanent non-negotiable preserved feature rules.
  - Audited the legacy `"158,000,000+"` global index marketing claim (`docs/BOOK_PROVIDERS.md`); replaced static fabricated counts with honest live provider-reported index counts (`Open Library`, `Google Books`, `Gutendex`, `Wikisource`, `DOAB`) and added typo-tolerant fuzzy relevance scoring (`computeFuzzyScore`), publisher matching, 8-state availability classifications (`getAvailabilityLabel`), provider/publication-era filters, and paginated `Load More Global Editions`.
  - Built local observability subsystem (`src/js/telemetry.js`) with cross-tab `BroadcastChannel` + `localStorage` synchronization, bounded 250-event ring buffer, automatic privacy/secret redaction (`redactString`, `sanitizeMeta`), non-security feature flags, and JSON/CSV export.
  - Restored 5-click brand logo Developer Mode activation without hardcoded plaintext passcodes (`src/js/devtools.js`) + full **Developer Settings** page (`#developer-page`: System Info + live uptime, Feature Flags including Reader Diagnostics HUD & Offline Simulation, API Diagnostics table + live provider probe, Storage Management, Reader Diagnostics, Health Checks & Sanitized State Inspector).
  - Upgraded `monitor.html` into a visual-identity-matched real-time Live Telemetry Monitor featuring explicit Local Browser Observability labeling, 7 KPI cards, 6 real-data inline SVG performance charts, pause/resume/auto-scroll controls, search/severity/component/category filters, individual event copy, and JSON/CSV exports.
  - Restored `"Forgot Password?"` local PBKDF2-SHA256 account reset and `"or sign in with"` Google / GitHub UI buttons in `index.html` / `src/js/auth.js` without third-party password harvesting, plus AI Copilot commands (`developer mode`, `telemetry`, `bionic`) in `src/js/copilot.js`.
  - Verified cleanly after all edits (`node --check` on all `src/js/*.js` + `sw.js`, `python3 verify_flow.py`, and headless Chrome `node tests/qa_suite.mjs` including `DEV_MODE_AND_SETTINGS`, `PRIVACY_REDACTION_AND_AUTH`, `CROSS_TAB_LIVE_MONITOR`, and `BROWSE_FILTERS_FUZZY_AND_COPILOT` — `0` JS exceptions).
- [x] **Milestone 15: Clone-Isolated Firebase Authentication, Cloud Firestore / RTDB Sync, Custom Claim Admin RBAC & Telemetry Lifecycle**
  - Updated `AGENTS.md` to permanently preserve all 16 core features (Developer Settings, Developer Mode, Live Telemetry Logs, Firebase Authentication, Firebase-backed real-time monitoring, Original Login Layout, Global Book Discovery, Studio Reader, Bionic Reading, TTS, Dictionary, Highlights, Bookmarks, Quizzes, Personal Imports, Reading Progress).
  - Created clone-isolated Firebase configuration and rules scaffolding: `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `database.rules.json`, `src/js/firebase-config.example.js`, `src/js/firebase-config.js`, `scripts/set_admin_claim.mjs`, and `docs/FIREBASE_SETUP.md`.
  - Implemented `src/js/firebase.js` (`window.HelixFirebase`) supporting official Firebase Google OAuth (`signInWithPopup`/`signInWithRedirect`), Email/Password registration + login, Email Verification, Password Reset emails, Account Password Change, Persistent sessions (`LOCAL`), Anonymous Guest sign-in, UID-scoped Cloud Firestore library/progress sync (keeping private imported ebooks local by default and gating highlights/notes sync strictly on explicit `notesConsent`), rate-limited/batched Realtime Database telemetry with `ServerValue.TIMESTAMP`, and cryptographic rejection of the upstream production project ID.
  - Upgraded `src/js/telemetry.js`, `src/js/cover_resolver.js`, `src/js/reader.js`, `src/js/app.js`, and `monitor.html` to capture `APP_INIT`, `FIREBASE_STATUS`, `AUTH_STATE`, `COVER_LOAD`, `CONTENT_LOAD`, `READER_INIT`, `EPUB_RENDER`, `PDF_RENDER`, `SW_UPDATE`, and `CLOUD_SYNC` events, enforce centralized consent gating (`hasCloudConsent`), and require server-assigned Custom Claims (`admin === true`) to read/clear centralized Firebase RTDB logs.
  - Expanded Developer Settings (`src/js/devtools.js`) with **2b. Firebase Health, Auth & Database Diagnostics**, server claim status & token refresh, DB connectivity checks, and runtime clone Firebase / Emulator configuration.
  - Verified cleanly via `node tests/firebase_rules_test.mjs` (`4/4` rule & RBAC policy checks), `python3 verify_flow.py` (`5/5`), and headless Chrome `node tests/qa_suite.mjs` (`FIREBASE_INTEGRATION_AND_RBAC`, `CROSS_TAB_LIVE_MONITOR` including non-admin rejection — `0` JS exceptions). (Local machine lacks Java Runtime, so official Firebase Emulator JARs remain ready via `firebase.json` + `docs/FIREBASE_SETUP.md` while local fallback + rule test suite run cleanly.)
