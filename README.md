# Helix Reader V3 — Editorial Digital Reading Platform & Live Observability Studio

> **A thousand worlds await.**

Helix Reader V3 is a modular, static-hostable digital reading platform inspired by Apple Books, Kindle, and international bookshops. Built on pure browser-native HTML, CSS, and JavaScript for zero-build GitHub Pages hosting, it pairs **40 verified unabridged classics** (`data/books/RES-*.json`) and **live federated global catalogue search** with a flagship **Studio Reader**, five signature literary tools (**Helix Universe**, **Knowledge Vault**, **Reading Passport**, **Reading Wrapped**, and **Smart Bookshelf**), clone-isolated **Firebase Authentication & Cloud Sync**, and a **server-enforced Developer Studio & Live Telemetry Console (`monitor.html`)**.

- **Live Website (GitHub Pages)**: **https://hardik-arora.github.io/helix-reader-clone/**
- **Live Telemetry Console**: https://hardik-arora.github.io/helix-reader-clone/monitor.html *(Developer Custom Claims required)*
- **Authorized Clone Repository**: `https://github.com/hardik-arora/helix-reader-clone`
- **Production & Development Branches**: `main` (live Pages release) · `helix-v3-premium` (active V3 development)
- **Authorized Clone Firebase Project**: `helix-reader-v2` (Free Spark Plan · Asia Southeast RTDB)

---

## Screenshots (V3 Before -> After & Core Workspaces)

### V3 Editorial Desktop Homepage (Atelier Ivory — Warm Paper, Forest & Antique Gold)
![Helix Reader V3 Desktop Home](docs/screenshots/v3_after_home_desktop.png)

### Studio Reader (Double-Page Spread, Bionic Text & Ergonomics Drawer)
![Helix Reader V3 Two-Page Spread](docs/screenshots/v3_reader_desktop_double.png)

### Signature Workspaces: Helix Universe Knowledge Graph & Live Observability Console
![Helix Universe Knowledge Graph](docs/screenshots/v3_universe_desktop.png)
![Developer Studio Live Telemetry Console](docs/screenshots/v3_monitor_desktop.png)

---

## Architecture Diagram

```mermaid
flowchart LR
  UI["Static SPA Shell (index.html, styles.css, themes.css)"] --> Router["HelixApp Router & Library Engine (app.js)"]
  Router --> Discovery["Federated Discovery (api.js, catalog.js, cover_resolver.js)"]
  Router --> Reader["Studio Reader Engine (reader.js, search_worker.js)"]
  Router --> Importer["Private Client Importer (importer.js)"]
  Router --> Account["Auth & Backup (auth.js, security.js)"]
  Reader --> Storage["IndexedDB (HelixReaderV2DB) & localStorage (storage.js)"]
  Importer --> Storage
  Account --> Firebase["Clone-Isolated Firebase Adapter (firebase.js)"]
  Firebase --> Auth["Firebase Auth (OAuth, Email/Pass, Guest)"]
  Firebase --> Firestore["Cloud Firestore (users/uid + consented annotations)"]
  DevTools["Developer Control Centre (devtools.js)"] --> Telemetry["Telemetry & Redaction Bus (telemetry.js)"]
  Telemetry --> Monitor["Live Telemetry Monitor (monitor.html via BroadcastChannel / Admin RTDB)"]
```

---

## Complete Feature List

- **Editorial Discovery & Catalogue**:
  - **"Every book is another life." Editorial Masthead** with prominent Hero Global Search + live typeahead suggestions, **Daily Reading Inspiration** quote folio, deep forest-obsidian **Cinematic Featured-Book Hero**, interactive **Discover by Mood** filters, **Rotating Editorial Selections**, **Explore World Literature**, **Curated Classics**, **Author Profiles**, **Book Details** (edition switcher, citations & full vs preview CTA split), and card hover **Quick Preview**.
  - `67` curated canonical catalog titles across all `16` genres (`Fiction`, `Philosophy`, `Psychology`, `History`, `Science`, `Technology`, `Poetry`, `Mystery`, `Adventure`, `Romance`, `Horror`, `Biography`, `Economics`, `Education`, `Children's Literature`, `World Literature`), including **`40` verified complete public-domain full-text JSON bundles** (`data/books/RES-*.json`) loaded strictly on demand (`0 B` fetched on startup).
  - Federated global discovery & automatic boot preloading across **Open Library**, **Internet Archive**, **Project Gutenberg OPDS / Gutendex**, **Wikisource**, **Wikimedia Commons (PDF)**, **Standard Ebooks (CC0 GitHub)**, **OpenStax**, **Open Textbook Library**, **ERIC**, **HathiTrust**, **OpenAlex**, **Crossref**, **Apple Books**, and **Google Books** (`HTTP 429` quota/circuit-guarded) — backed by **IndexedDB stale-while-revalidate caching**, lookahead cover preloading, and **seamless virtualized infinite scroll** without manual Load More controls, typo-tolerant fuzzy scoring, ISBN auto-detection, edition clustering, and 8 explicit availability classes.
  - **5-Tier Cover Resolution**: Exact ISBN, CDN Cover ID / IA thumbnail, verified Title+Author match, licensed Wikimedia Commons artwork, and typographic SVG fallback jackets.
- **Studio Reader (`src/js/reader.js`)**:
  - 7 dedicated reading surfaces (**Paper White**, **Warm Sepia**, **Soft Grey**, **Forest Green**, **Midnight Black**, **High Contrast**, **OLED Black**) + custom color picker.
  - Reflowable typography (`Lora`, `EB Garamond`, `Atkinson Hyperlegible`, `Inter`, `JetBrains Mono`), font size/weight, line/paragraph spacing, drop caps, RTL/LTR auto direction, Single-Page, Double-Page Spread (`>= 980px`), Continuous Scroll, Focus Mode, Auto-Hiding Toolbar, and Fullscreen.
  - **Bionic Reading** with adjustable emphasis intensity (`Light 30%`, `Balanced 45%`, `Strong 60%`) preserving selectable text and structural reading anchors.
  - **Web Speech TTS** (play, pause, prev/next paragraph, voice & language selection, `0.75x–1.75x` speed, sleep timer, ambient soundscapes).
  - **Selection & Study Tools**: 4 highlight colors, margin notes, bookmarks, Web Worker in-book full-text search, copyright-guarded copy, Dictionary lookup + Vocabulary collection, optional translation popover, and offline **Study Companion** (chapter summary, character notes, close-reading exercises, interactive chapter quizzes badged `Original Text Unchanged`).
- **Personal Reading Ecosystem**:
  - **My Library**: `Currently Reading`, `Want to Read`, `Completed`, `Favorites`, `Downloaded`, `Recently Opened`, `Imported Books`, custom drag-and-drop/searchable/sortable **Collections**, and **Knowledge Center** (highlight color/book/tag filtering, inline Vocab Review, copyright-aware Markdown/JSON export).
  - **Reading Analytics & Goals**: Idle-filtered active reading time, daily 7-day & 6-month reading history, consecutive streaks, genre distribution, daily/monthly/annual goals, and optional reminders.
  - **Private Book Imports**: Client-side `.EPUB`, `.PDF` (`PDF.js` canvas + index), `.HTML`, `.TXT`, and `.MD` ingestion with magic-byte checks, streaming ZIP bomb limits, XXE stripping, HTML sanitization, embedded cover extraction, and local-only IndexedDB persistence.
- **Authentication, Firebase Cloud Sync & Profile Menu**:
  - Original split-card `#auth-page` preserved with official Google & GitHub OAuth buttons (popup + popup-blocked redirect handling + credential account linking), Email/Password sign-in & registration, verification emails, password reset, persistent sessions, PBKDF2-SHA256 local profiles, Guest mode, clean 5-action profile dropdown (zero telemetry links inside ordinary user menus), JSON backup/restore, and full Account Deletion.
  - UID-scoped Cloud Firestore sync (`helix-reader-v2`) with timestamp/progress conflict resolution (`mergeStatesWithConflictResolution`), exponential backoff offline retry queueing, header sync status indicator, and explicit `notesConsent` gating for personal highlights/notes/vocab/characterNotes.
- **Developer Settings & Live Telemetry (`devtools.js`, `telemetry.js`, `monitor.html`)**:
  - Server-enforced Developer Mode (unlockable via Firebase Email/Password authentication with server-assigned `admin === true || developer === true` Custom Claims and 30-minute session TTL) + Developer Control Centre (`System Information`, `Feature Flags`, `Firebase Health & Cloud Sync Diagnostics`, `API Diagnostics`, `Storage Management`, `Reader Diagnostics`, `Health Checks`).
  - Redesigned `monitor.html` behind `#mon-auth-gate`: `8` KPI cards, `7` real-data SVG charts, cross-tab `BroadcastChannel` + `storage` stream, Pause/Resume/Auto-Scroll, Time-Range/Severity/Component/Category/Search filters, Event Detail inspection modal, redacted JSON/CSV exports, and Firebase Admin Custom Claim RTDB streaming.

---

## Firebase Setup & Administrator Access

Helix Reader V2 is mathematically isolated from the upstream production project (`FORBIDDEN_PROJECT_SHA256` guard in `src/js/firebase.js`) and connects exclusively to the authorized free Spark-plan clone project **`helix-reader-v2`** (`https://helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app`):

1. `firestore.rules` and `database.rules.json` are deployed to `helix-reader-v2` via `npx firebase-tools` with strict UID ownership, nested `meta` PII prohibition, and server-side custom claim enforcement (`admin === true || developer === true`).
2. See **[docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md)** for full instructions on provisioning out-of-band server Admin Custom Claims via `scripts/set_admin_claim.mjs` using your local Firebase Admin Service Account key.
3. See **[docs/SECURITY.md](docs/SECURITY.md)** and **[docs/FINAL_ACCEPTANCE_REPORT.md](docs/FINAL_ACCEPTANCE_REPORT.md)** for complete CSP allowlists, EPUB/PDF ingestion limits, privacy redaction policies, and empirical verification results.

---

## Local Installation & Running

Zero build step or server runtime is required:

```bash
git clone https://github.com/hardik-arora/helix-reader-clone.git
cd helix-reader-clone
python3 -m http.server 8080 --bind 127.0.0.1
```

Open `http://127.0.0.1:8080/index.html` (or `monitor.html`).  
Optional Python SQLite & NLP tools:

```bash
python3 db_setup.py
python3 verify_flow.py
```

---

## Deployment Instructions (GitHub Pages Exclusive to Clone)

Deployment runs exclusively for `https://github.com/hardik-arora/helix-reader-clone` via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml):

1. GitHub Pages is configured to deploy from GitHub Actions (`build_type: workflow`).
2. Pushing or merging a verified PR into `main` runs JS & Service Worker syntax verification, Firebase rules/RBAC tests, Python catalog verification, builds the clean static `_site/` artifact, and publishes to `https://hardik-arora.github.io/helix-reader-clone/`.
3. Service Worker ([`sw.js`](sw.js)) and subpath fallback ([`404.html`](404.html)) scope strictly under `/helix-reader-clone/` and block upstream `/helix-reader/` requests.

---

## Data Providers & Content Licensing

See **[docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)** and **[docs/BOOK_PROVIDERS.md](docs/BOOK_PROVIDERS.md)** for complete provider tables, rate-limit budgets, and availability rules. Full-text offline caching and passage export are enabled strictly for verified public-domain or user-imported works; in-copyright editions open only as metadata, publisher previews, or authorized external library links.

---

## Signature V3 Capabilities

- **Helix Universe (`src/js/universe.js`)**: Interactive HiDPI force-directed Literary Knowledge Graph + Accessible List View separating verified factual metadata from contextual inferred similarity and private user connections.
- **Knowledge Vault (`src/js/vault.js`)**: Unified Personal Knowledge workspace linking Highlights, Margin Notes, Bookmarks, Vocabulary, and Custom Insights across books with Visual Graph navigation and copyright-guarded `.md`/`.json` export.
- **Reading Passport (`src/js/passport.js`)**: 22-pin World Literature SVG Atlas strictly separating Author Nationality, Publication Origin, and Fictional Setting alongside real activity milestones.
- **Reading Wrapped (`src/js/wrapped.js`)**: Monthly & Annual summaries calculated strictly from recorded reading activity with HiDPI Canvas share posters (3 themes, private notes excluded).
- **Smart Bookshelf (`src/js/bookshelf.js`)**: Visual drag-and-drop shelves, accessible `Move ▾` controls, custom collections, offline downloads, and local private imports.
- **Universal Search & Access Resolver (`src/js/api.js`, `⌘K` Palette)**: Grid/List switch, inline edition switcher, honest `#browse-coverage-strip` separating curated books (`67`) & unabridged bundles (`40`) from live external providers, and 8-state access classification.

---

## Testing & Verification Instructions

```bash
# 1. JS, Module, SW & CI syntax checks
for f in src/js/*.js sw.js scripts/*.mjs tests/*.mjs; do node --check "$f" || exit 1; done

# 2. Firebase Security Rules, Clone Isolation & RBAC Policy Matrix
node tests/firebase_rules_test.mjs

# 3. Python SQLite catalog & NLP reading support verification
python3 verify_flow.py

# 4. Playwright Full E2E Regression (25 specs), Control Reachability & CDP Performance Audit
npx playwright test --reporter=list
node tests/audit_controls_v3.mjs
node tests/perf_audit_runner.mjs

# 5. Live 3-Context Firebase Security, Reader Engine & Federated Discovery Suites
node tests/security_contexts_test.mjs
CHROME_BIN="<path-to-chromium>" node tests/reader_features_test.mjs
CHROME_BIN="<path-to-chromium>" node tests/discovery_100_test.mjs
```

Key Documentation & Release Audits:
- **[User & Operator Manual](docs/USER_GUIDE.md)** | **[Developer Studio Guide](docs/DEVELOPER_STUDIO_GUIDE.md)**
- **[Independent Product & Release Audit](docs/INDEPENDENT_RELEASE_AUDIT.md)** | **[Performance & CI Report](docs/PERFORMANCE_TESTING_REPORT.md)**
- **[Hackathon Readiness & Demo Playbook](docs/HACKATHON_PITCH.md)** | **[Catalogue Verification](docs/BOOK_CATALOGUE_VERIFICATION.md)** | **[Progress Log](docs/PROGRESS.md)**

---

## Known Limitations

- **Interactive Google & GitHub OAuth Browser Sign-In**: Provider SDK calls (`GoogleAuthProvider`, `GithubAuthProvider`), Firebase Auth handler (`HTTP 200`), Identity Toolkit provider config, CSP allowlisting, popup/redirect fallback, and credential linking are verified, while interactive browser OAuth sign-in/account creation requires live user credentials/2FA and remains untested inside automated headless runs (see [docs/FINAL_ACCEPTANCE_REPORT.md](docs/FINAL_ACCEPTANCE_REPORT.md)).
- **Service Account Provisioning for Developer Custom Claims**: Server-side `{ admin: true, developer: true }` Firebase Custom Claims must be provisioned out-of-band using `scripts/set_admin_claim.mjs` with your local Firebase Admin Service Account key (no privileged credentials are ever committed to the repository).
- **On-Demand PDF.js Worker**: `PDF.js 3.11.174` loads lazily from `cdnjs.cloudflare.com` on first `.pdf` open to keep the repository lightweight; offline `.pdf` opens gracefully fall back to extracted text chapters stored locally at import time.
- **External Catalog & Dictionary CORS Services**: Live global search providers (`DOAB` returns HTTP `403`, `Standard Ebooks` OPDS HTTP `401`, and `Google Books` unauthenticated quotas HTTP `429` are protected by automatic circuit breakers and `Open Library` / `Internet Archive` / `Wikisource` / `OpenAlex` / `Crossref` / `Apple Books` adapters), Wikimedia covers, DictionaryAPI, and MyMemory translations depend on network availability, whereas all `40` bundled classics, imported books, highlights/notes, and offline IndexedDB downloads work 100% offline.
