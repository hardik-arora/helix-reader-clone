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
│   ├── public_domain_catalog.json  # 32 verified public-domain metadata entries (16 genres, OLID/ISBN/Cover IDs)
│   └── public_domain_library.json  # Bundled legal public-domain full texts (instant/offline reading)
├── src/
│   ├── css/
│   │   ├── themes.css          # 28+ app themes + dedicated reader surface themes
│   │   └── styles.css          # Responsive layout, 2:3 editorial jackets, Kindle/Apple Books reader UI
│   └── js/
│       ├── security.js         # XSS sanitization, URL safety, Web Crypto password hashing
│       ├── storage.js          # localStorage + IndexedDB (v2 with coverCache store) & JSON backup
│       ├── catalog.js          # Canonical 16-category data model, deduplication, author directory
│       ├── cover_resolver.js   # 5-tier cover matcher, attribution tracker, low-bandwidth & OL rate-limit guard
│       ├── api.js              # Gutendex, Open Library, Google Books, Wikisource, Wikimedia, Dictionary APIs
│       ├── importer.js         # File & text importer (.txt, .md, .html, .epub) + chapter splitter
│       ├── reader.js           # Paginated & continuous reader, TOC, highlights, notes, bookmarks, TTS, soundscapes
│       ├── ai_tools.js         # Flesch-Kincaid NLP readability, summarizer, dictionary, quizzes, citations
│       ├── copilot.js          # Command palette / AI assistant & voice control
│       ├── auth.js             # Local-first accounts, Guest mode, profile sync/export
│       └── app.js              # SPA router, Discover shelves, Search & Browse, Book Detail, My Library
├── docs/
│   ├── ARCHITECTURE.md
│   └── PROGRESS.md
├── AGENTS.md
└── verify_flow.py / app.py / db_setup.py / search.py / reading_support.py / ai_tools.py
```

## 3. Data & Content Pipeline
### 3.1 Catalog, Taxonomy & Canonical Schema
1. **Curated 16-Category Local Catalog**: Merges `data/public_domain_catalog.json`, `books.json`, and `digital_library_starter.csv` with deterministic deduplication by normalized `(title, author)`, `title`, and `isbn`, preserving rich public-domain identifiers over legacy fields (`59` unique books across all `16` supported categories: `Fiction`, `Philosophy`, `Psychology`, `History`, `Science`, `Technology`, `Poetry`, `Mystery`, `Adventure`, `Romance`, `Horror`, `Biography`, `Economics`, `Education`, `Children's Literature`, `World Literature`).
2. **Canonical Book Data Model**: Every catalog and search record normalizes to a uniform schema containing `id`, `title`, `author`, `description`, `coverUrl`, `coverSource`, `editionId`, `isbn`, `publicationYear`, `language`, `genre`, `availableFormats`, `fullTextAvailable`, `availabilityStatus` (`full_text` | `preview_only` | `externally_borrowable` | `unavailable`), `contentSource`, `copyrightStatus`, and `licenceInfo`.
3. **Paginated Browse & On-Demand Remote Search**: Local catalog browsing uses client-side pagination (`24` cards/page) while live external search (`searchGlobalCatalog`) queries **Gutendex**, **Open Library**, **Wikisource**, and **Google Books** on demand with session result caching (`remoteSearchCache`) and strict metadata validation (`validateRemoteRecord`) — never bulk-downloading external catalogues.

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

### 3.3 Legal Full-Text Reading Pipeline
When a user clicks **Read Full Book**:
1. **Personal / Imported Ebooks**: Loaded immediately from IndexedDB (`HelixReaderDB`).
2. **Bundled Public-Domain Classics (`data/public_domain_library.json`)**: Flagship public-domain masterpieces load instantaneously with multi-chapter full text, zero CORS failure risk, and offline availability.
3. **Live CORS-Friendly Public-Domain Fetch**:
   - **Wikisource API (`en.wikisource.org/w/api.php?origin=*`)**: Fetches clean structured chapter/full text for public-domain works.
   - **Internet Archive / Open Library / Gutendex Links**: Resolves direct legal reading endpoints (`archive.org`, `gutenberg.org`, `openlibrary.org`) and caches fetched full text into IndexedDB for instant subsequent opens.
4. **Copyrighted Modern Titles**: Clearly marked as **Preview / Borrow Edition** with a built-in excerpt + NLP study guide inside the Helix Reader and direct legal links to Open Library Borrow / publisher purchase options.

## 4. Reading Engine (Kindle / Apple Books / Kobo Parity)
- **Paginated & Scrolled Modes**: CSS-column or chunked page-flip pagination with keyboard (`ArrowLeft`/`ArrowRight`, `Esc`), tap zones, and smooth scroll mode.
- **Table of Contents (TOC)**: Automatic chapter/heading detection + jump navigation + per-chapter progress.
- **Annotations**: Persistent inline text highlights (4 colors) re-applied via text-quote anchoring across reloads, margin notes, and bookmarks.
- **Typography & Accessibility**: Font families (`Lora`, `EB Garamond`, `Inter`, `Dyslexic Spacing`, `JetBrains Mono`), font size (`14px`–`30px`), line height, page width, text alignment, reader surface themes (`Match App`, `Paper`, `Sepia`, `Parchment`, `Night`, `OLED Black`), Bionic Reading, Reading Ruler, Easy Focus Mode, Web Speech TTS with word highlighting, and Web Audio ambient soundscapes.

## 5. Security & Privacy Model
- **Zero Upstream Mutations**: All writes to upstream Firebase (`helix-reader-8dba9`), CounterAPI (`helixreader`), and ExtendsClass (`ffaaeaa`) are removed.
- **Local-First Auth & Sync**: Passwords hashed via Web Crypto PBKDF2-SHA256 with random per-user salt; library state exportable/importable as portable JSON backups.
- **XSS Mitigation**: Strict `escapeHtml` rendering on all dynamic book metadata, search results, highlights, notes, and imported content; URL scheme allowlisting (`http:`, `https:`, `data:image/`).
