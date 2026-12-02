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
│   └── public_domain_library.json  # Bundled legal public-domain full texts (instant/offline reading)
├── src/
│   ├── css/
│   │   ├── themes.css          # 28+ app themes + dedicated reader surface themes
│   │   └── styles.css          # Responsive layout, 3D book jackets, Kindle/Apple Books reader UI
│   └── js/
│       ├── security.js         # XSS sanitization, URL safety, Web Crypto password hashing
│       ├── storage.js          # localStorage + IndexedDB persistence & library JSON backup/restore
│       ├── catalog.js          # Curated catalog loader, collections, author directory
│       ├── api.js              # Gutendex, Open Library, Wikisource, Google Books, Dictionary APIs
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
### 3.1 Catalog & Discovery
1. **Curated Local Catalog**: Merged from `books.json`, `digital_library_starter.csv`, and an enriched public-domain classics registry (removing the 14,982 synthetic placeholder books from v1).
2. **Live Global Registry Search**:
   - **Gutendex (`https://gutendex.com/books`)**: 70,000+ legal public-domain ebooks with real cover art, download counts, languages, subjects, and Project Gutenberg IDs.
   - **Open Library (`https://openlibrary.org/search.json`)**: Broad global catalog of modern & classic works with cover IDs, ISBNs, and Open Library borrow/read links.
   - **Google Books API**: Supplementary metadata and descriptions when available.

### 3.2 Real Cover Art Resolution
1. Uses verified `cover_url` / Gutendex JPEG / Open Library Cover ID or ISBN (`-L.jpg?default=false`).
2. Secondary fallback to Google Books thumbnail by ISBN.
3. Final fallback to a deterministic, typographic SVG/CSS hardcover jacket displaying the book's actual title, author, and genre palette (eliminating the v1 bug where broken covers displayed Nietzsche's cover or threw `ReferenceError: getFallbackSvg is not defined`).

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
