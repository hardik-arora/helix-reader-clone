# Helix Reader v2 — System Architecture

## 1. Overview
Helix Reader v2 upgrades the monolithic single-file prototype into a modular, static-hostable (GitHub Pages compatible) digital reading platform inspired by Kindle, Apple Books, and Kobo while preserving Helix Reader's multi-theme identity, accessibility focus tools, and study suite.

## 2. Directory Layout
```text
helix-reader-clone/
├── index.html                  # Clean semantic application shell
├── monitor.html                # Local-only telemetry & reading activity monitor (decoupled from upstream)
├── books.json                  # Curated catalog metadata (40+ real classics)
├── digital_library_starter.csv # Starter CSV dataset aligned with SQLite/Python tools
├── data/
│   ├── public_domain_catalog.json  # 40 verified public-domain metadata entries (16 genres, OLID/ISBN/Cover IDs, translator & copyrightScope)
│   └── books/                      # 40 unabridged public-domain JSON editions + manifest.json (ingested via scripts/ingest_public_domain.py)
├── scripts/
│   └── ingest_public_domain.py     # Polite static mirror ingestion pipeline with completeness verification & licence metadata
├── src/
│   ├── css/
│   │   ├── themes.css          # 28+ app themes + dedicated reader surface themes
│   │   └── styles.css          # Responsive layout, 2:3 editorial jackets, Kindle/Apple Books reader UI
│   └── js/
│       ├── security.js         # XSS sanitization, sanitizeBookHtml() allowlist, URL safety, PBKDF2 hashing
│       ├── telemetry.js        # BroadcastChannel cross-tab observability, redaction (emails/tokens/cookies), sync metrics & 7d retention
│       ├── storage.js          # localStorage + IndexedDB (v4: bookTexts, customBooks, coverCache, bookFiles, catalogCache) & offline quota stats
│       ├── catalog.js          # Canonical 16-category data model, 8-state availability labels, deduplication
│       ├── cover_resolver.js   # 5-tier cover matcher, attribution tracker, low-bandwidth & OL rate-limit guard
│       ├── semantic_search.js  # Client-side hybrid BM25 + semantic concept + multilingual + typo smart search
│       ├── reading_companion.js# Phase 2 Book-Aware AI Reading Companion (spoiler-safe, BM25 + optional BYOK/Chrome AI)
│       ├── reading_recap.js    # Phase 3 Spoiler-Free Reading Recaps (accessedRanges session & progress tracking)
│       ├── character_universe.js# Phase 4 Interactive Character Universe (Canvas network, aliases, relations, Accessible List)
│       ├── story_timeline.js   # Phase 5 Interactive Story Timelines (grounded events, chronology, flashbacks, locations)
│       ├── universal_translator.js# Phase 6 Universal Language Reader (23 languages, RTL, local/MyMemory cascade, IDB cache)
│       ├── immersive_environments.js# Phase 7 Cinematic Immersive Environments (15 WebP scenes, particles, Web Audio)
│       ├── audiobook_player.js # Phase 8 Intelligent Audiobook System (SpeechSynthesis extension, LibriVox stream matching, mini-player, ambient ducking)
│       ├── library_3d.js       # Phase 9 My 3D Library (lazy-loaded Three.js 6-environment personal library, instanced overflow, 2D fallback)
│       ├── study_studio.js     # Phase 10 Helix AI Study Studio (SM-2 flashcards, 7-type adaptive quizzes, knowledge maps, study notes)
│       ├── reading_rooms.js    # Phase 11 Helix Reading Rooms (real-time RTDB book clubs, spoiler shield, polls, RBAC moderation)
│       ├── intelligent_discovery.js # Phase 12 Helix Intelligent Discovery (hybrid personalized recommendations, 12 moods, 11 reading pathways, privacy controls)
│       ├── pwa_offline.js      # Phase 13 PWA & Offline Engine (installability, Download Manager, quota, per-user sync queue, safe SW updates)
│       ├── api.js              # Federated adapters (OL, IA, PG OPDS/Gutendex, Wikimedia PDF, Standard Ebooks CC0, OpenStax, OTL, ERIC, HathiTrust, Wikisource, OpenAlex, Crossref, Apple/Google Books), prefetch & deduplication
│       ├── importer.js         # EPUB (zip bomb guarded, embedded images/CSS), PDF (PDF.js), HTML, MD, TXT importer
│       ├── reader.js           # Paginated & continuous reader, remote/local PDF.js canvas, HUD diagnostics, TOC, highlights, notes, bookmarks, TTS
│       ├── ai_tools.js         # Flesch-Kincaid NLP readability, summarizer, dictionary, quizzes, citations
│       ├── copilot.js          # Command palette / AI assistant (incl. developer, telemetry, bionic) & voice control
│       ├── auth.js             # Local-first salted PBKDF2 accounts, local recovery, Guest mode & non-harvesting OAuth notice
│       ├── devtools.js         # 5-click Developer Mode unlock & 6-panel Developer Settings control centre
│       └── app.js              # SPA router (#developer support), boot catalog preloading, virtualized infinite Browse stream, Details, My Library
├── docs/
│   ├── ARCHITECTURE.md
│   ├── FEATURE_INVENTORY.md
│   ├── BOOK_PROVIDERS.md
│   ├── PROGRESS.md
│   └── QA_REPORT.md
├── AGENTS.md
└── verify_flow.py / app.py / db_setup.py / search.py / reading_support.py / ai_tools.py
```

## 3. Data & Content Pipeline
### 3.1 Catalog, Taxonomy & Canonical Schema
1. **Curated 16-Category Local Catalog**: Merges `data/public_domain_catalog.json`, `books.json`, and `digital_library_starter.csv` with deterministic deduplication by normalized `(title, author)`, `title`, and `isbn`, preserving rich public-domain identifiers (`67` curated unique books across all `16` categories, with `40` verified complete public-domain full-text JSON bundles).
2. **Canonical Book Data Model & 8-State Availability**: Every catalog and federated record normalizes via `normalizeBook()` with `id`, `title`, `author`, `publisher`, `description`, `coverUrl`, `coverSource`, `editionId`, `editions[]`, `isbn`, `publicationYear`, `language`, `genre`, `availableFormats`, `fullTextAvailable`, `availabilityStatus`, `availabilityLabel` (`Full Book Available` | `Public Domain` | `Open Access` | `Preview Available` | `Borrow Available` | `Purchase Available` | `Metadata Only` | `Personal Import`), `contentSource`, `copyrightStatus`, and `licenceInfo`. Strict validation (`validateAvailabilitySource`) prevents marking unverified metadata records as `full_text`.
3. **Automatic Boot Preloading, IndexedDB Caching & Seamless Infinite Discovery (`searchGlobalCatalog` + `startAutomaticCataloguePreload`)**: Queries **Open Library**, **Internet Archive**, **Project Gutenberg OPDS / Gutendex**, **Wikisource**, **Wikimedia Commons (PDF)**, **Standard Ebooks (CC0 GitHub)**, **OpenStax**, **Open Textbook Library**, **ERIC**, **HathiTrust**, **OpenAlex**, **Crossref**, **Apple Books**, and **Google Books** with in-flight promise deduplication (`inflightSearchMap`), IndexedDB read-through caching (`catalogCache` 1h fresh / 7d retained stale-while-revalidate), lookahead prefetching (`prefetchCatalogPage`), throttled cover warming (`preloadBookCovers`), sliding-window rate limits, circuit breakers, ISBN/language/country routing, typo-tolerant fuzzy scoring, edition clustering (`editions[]`), and `24`-card virtualized chunk infinite scrolling — never downloading bulk external dumps into RAM.

### 3.2 Real Book Cover Resolution & Licensing Compliance
Implemented in `src/js/cover_resolver.js` using a 5-tier accuracy pipeline that rejects mismatched editions via `titlesMatch()` and `authorsMatch()`:
1. **Tier 1 (Exact ISBN)**: Queries Open Library ISBN covers (guarded by a sliding client-side rate limiter capping calls at `<= 80` requests per `5` minutes) or Google Books ISBN lookup with title confirmation.
2. **Tier 2 (Edition / CDN Cover ID)**: Uses verified Open Library `cover_id` CDN endpoints (`/b/id/{cover_id}-{size}.jpg?default=false`) and Gutendex cover URLs without counting against Open Library ISBN rate limits.
3. **Tier 3 (Exact Title & Author Match)**: Queries `openlibrary.org/search.json` and verifies both normalized title and author match before accepting `cover_i`.
4. **Tier 4 (Licensed Wikimedia Commons Artwork)**: Searches `commons.wikimedia.org/w/api.php` metadata (`iiprop=url|extmetadata`) and accepts strictly verified Public Domain / CC0 / CC-BY / CC-BY-SA covers with artist and licence attribution.
5. **Tier 5 (Original Typographic Fallback)**: Renders a bespoke SVG jacket via `HelixSecurity.getFallbackCoverSvg()` featuring the book's actual title, author, and genre palette.

Additional safeguards:
- **Caching & Attribution**: IndexedDB (`HelixReaderV2DB`, `coverCache` store, 7-day TTL) caches verified Open Library / Wikimedia / Project Gutenberg cover descriptors locally while excluding Google Books thumbnails from long-term persistence; Detail pages display clickable attribution and source links (`#detail-cover-attribution`).
- **Low-Bandwidth Support**: Detects `navigator.connection?.saveData` or `2g`/`slow-2g` connections to prefer `-S.jpg` covers, paired with `loading="lazy"`, `decoding="async"`, and skeleton/SVG underlay frames.

### 3.3 Legal Full-Text Reading & Ingestion Pipeline
1. **Reproducible Static Ingestion (`scripts/ingest_public_domain.py`)**: Downloads verified public-domain editions from Project Gutenberg's official PGLAF mirror (`gutenberg.pglaf.org`) with explicit polite `User-Agent` and `2.0s` inter-request delay, verifies non-empty first, middle, and final chapters (`verifiedComplete: true`), attaches edition/translator/jurisdiction copyright notices (`copyrightScope`), and stores per-book JSON bundles under `data/books/{id}.json` alongside `data/books/manifest.json`.
2. **Client Resolution Order (`HelixAPI.fetchLegalFullText`)**:
   - **Personal / Imported Books**: EPUB (native ZIP parser + sanitized chapter HTML + embedded raster cover & base64 images + CFI base), PDF (`PDF.js` canvas pages with `isEvalSupported: false` + searchable text index from `bookFiles`), HTML, Markdown, and Plain Text.
   - **IndexedDB Offline Editions (`bookTexts`)**: Explicitly downloaded public-domain editions saved via `ReadableStream` progress + `AbortController` cancellation within a `150 MB` soft quota.
   - **Verified Static Bundles (`data/books/{id}.json`)**: Relative-path static JSON loaded cleanly under both root and `/helix-reader-clone/` GitHub Pages base paths without external CORS issues.
   - **Live Public-Domain & Open-Access APIs**: Wikisource (`origin=*`, paginated up to `1,200` subpages), Internet Archive public-domain texts (up to `6 MB` unabridged streams), Wikimedia Commons CORS PDFs rendered in Studio `PDF.js` canvas, Standard Ebooks CC0 XHTML chapters + offline caching, and HathiTrust / OpenStax / Open Textbook Library / ERIC authorized links.
   - **Copyrighted Titles**: Preview metadata/excerpt plus authorized external library borrowing links (`Open Library Borrow`, `Google Books`) — offline caching is blocked.

## 4. Reading Engine (Distraction-Free Accessible Reading Studio)
- **7 Dedicated Reading Themes & Custom Tint**: `Paper White`, `Warm Sepia`, `Soft Grey`, `Forest Green`, `Midnight Black`, `High Contrast`, `OLED Black`, plus custom background colour picker with luminance-based foreground contrast adjustment.
- **Accessible Typography & Book Craft**: Font families (`Lora Serif`, `EB Garamond`, `Atkinson Hyperlegible` [SIL OFL accessible sans], `Inter`, `JetBrains Mono`), font size (`14px`–`30px`), font weight (`400`/`500`/`600`), line height, paragraph spacing, adjustable page margins (`tight`/`balanced`/`generous`), reading width (`580px`/`720px`/`920px`), alignment, optional drop caps, subtle page-turn transitions (honoring `prefers-reduced-motion`), and optional auto-hiding navigation bar.
- **Layouts & Directions**: Single-page (`paginated`), Double-page book spread (`double`, 2-column spread on desktop widths `>= 980px` degrading smoothly on tablet/mobile), Continuous scrolling (`scroll`), Full-screen focus mode, and Right-to-Left (`auto`/`ltr`/`rtl`) support.
- **Contextual Selection & Study Companion**: Highlight (`yellow`/`green`/`blue`/`pink`), Margin Notes, Bookmark Passage, Search Within Book, Copy Selected Text (copyright-guarded), Optional Authorized Translation (`MyMemory API` with explicit machine-translation notice), Define Word, adjustable Bionic Reading intensity (`30%`/`45%`/`60%`), plus the non-destructive Study Companion drawer (`Summary` + study notes, `Vocab` collection with one-click chapter term saving, `Characters` with detected chapter entities & theme notes, and `Quiz & Study` featuring 100% offline interactive chapter comprehension quizzes and close-reading exercises — clearly badged without modifying source text).
- **Studio Reader & Study Companion**: Supports reflowable typography, double-column spread, EPUB/PDF.js local rendering, Bionic Reading, Web Speech TTS, highlights, margin notes, flashcards/comprehension quizzes, the **Book-Aware AI Reading Companion** (`src/js/reading_companion.js`), **Spoiler-Free Reading Recaps** (`src/js/reading_recap.js`), and the **Interactive Character Universe** (`src/js/character_universe.js`, integrated into `#reader-assist-drawer` `'Char. Map'` tab & `#reader-universe-quick-btn` modal via `src/js/reader.js`), sharing unified per-chapter accessed-range tracking (`accessedRanges`), skipped-chapter exclusion (`skippedChapters`), conservative legacy fallback (`legacyMigratedFromUncertainHistory`), cross-device range union sync (`firebase.js`), session history (`lastSession`), BM25 grounding, clickable `[Ch. X · ¶Y]` citations, procedural Canvas character sigils + keyboard Accessible List, 7-language output, and privacy-isolated optional `LanguageModel` / tab-session Gemini BYOK synthesis.
- **Reader Diagnostics & Telemetry**: Tracks `loadDurationMs`, `renderDurationMs`, `paginationStatus`, `cacheStatus` (`IndexedDB Offline Cache`, `Verified Static Bundle`, `Personal Import`, `Live Provider Cache`), and sanitized `renderErrors` across reflowable, EPUB, and PDF.js canvas pipelines without logging private user text or notes.
- **Text-to-Speech Studio**: Paragraph-level navigation (`prevAudioParagraph`/`nextAudioParagraph`), language & voice selection (explicitly labeling `Local` vs `Online (Internet)` voices), speed control (`0.75x`–`1.75x`), active paragraph & word synchronized highlighting + scroll tracking, sleep timer (`5/15/30 min` or `End of Chapter`), and ambient soundscapes.
- **Independent Preference Persistence**: Preferences store cleanly under `helix_v2_reader_prefs` (in `src/js/storage.js`) alongside guest/user state so typography/theme preferences persist across different books and browser reloads independently of reading progress.
- **Sanitized Rendering (`HelixSecurity.sanitizeBookHtml`)**: All imported HTML/EPUB content passes through an allowlist DOM sanitizer stripping `<script>`, `<iframe>`, `on*` handlers, and `javascript:` URLs.

## 5. Security, Accessibility & Data Management
- **Zero Upstream Mutations & Strict CSP**: All writes to upstream Firebase (`helix-reader-8dba9`), CounterAPI (`helixreader`), and ExtendsClass (`ffaaeaa`) are removed and blocked at browser level via Content Security Policy `connect-src` allowlisting (`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`).
- **Private Local Imports (`importer.js` + IndexedDB)**: Enforces size (`<= 60 MB`) and magic-byte validation (`PK` ZIP / `%PDF-`), streaming Zip-bomb decompression caps (`12 MB/entry`, `80 MB` total archive, `2500` entries max), path traversal filtering, XML DTD/ENTITY stripping, embedded EPUB cover extraction, duplicate detection, and strict local-only IndexedDB persistence.
- **Web Worker Search (`search_worker.js`) & Concurrency Controls**: Non-blocking full-book search runs in a dedicated Web Worker, while cover resolution enforces a 4-slot concurrency queue and low-bandwidth/offline bypass.
- **Opt-In Local Session Logs**: Unnecessary automatic session logging is disabled by default (`HelixStorage.isTelemetryEnabled() === false`) and controllable in Settings alongside full local wipe (`deleteAllLocalData()`).
- **Versioned Storage Schema (`STATE_SCHEMA_VERSION = 2`)**: `HelixStorage.migrateUserState()` safely upgrades legacy library state preserving progress, notes, highlights, and collections while adding `wantToRead`, `readingStats` (idle-filtered active reading time, daily seconds, streaks, completed chapters, daily/monthly goals), and `tags`. Supports full JSON backup export/restore.
- **Clone-Isolated Firebase Integration (`src/js/firebase.js`, `src/js/firebase-config.js`, `firestore.rules`, `database.rules.json`)**: Connects exclusively to clone Firebase project `helix-reader-v2` (`https://helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app`, blocking upstream `helix-reader-8dba9` hashes cryptographically at runtime) via `firebase-app/auth/firestore/database-compat` v10.14.1 with CSP allowlisting for `apis.google.com`, `*.firebaseapp.com`, and `*.firebasedatabase.app`. Implements official Google, GitHub, and Email/Password authentication, account linking, UID-owned Firestore docs (`users/{uid}` including `displayName`, `readingGoal`, progress, bookmarks, favorites, shelves, stats), multi-device conflict resolution, exponential backoff offline sync retries, explicit `notesConsent` for `annotations`, zero private imported book syncing, rate-limited/batched RTDB telemetry (`telemetry_live/events`) & presence monitoring (`telemetry_live/presence`, `.info/connected`) with server timestamps, account deletion cleanup, and server-verified Custom Claim (`auth.token.admin === true`) access control inside both `#dev-auth-modal` and `monitor.html`.
- **Accessibility & XSS Mitigation**: Skip-to-content landmark (`#main-content`), `:focus-visible` outlines, `aria-live` notifications, RTL reading support, high-contrast reader theme, reduced-motion CSS overrides, strict `escapeHtml()` / `data-*` attribute passing / `sanitizeBookHtml()` filtering, and URL scheme allowlisting (`http:`, `https:`, raster `data:image/`, and sanitized SVG fallback).
