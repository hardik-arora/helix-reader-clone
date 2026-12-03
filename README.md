# Helix Reader — Editorial Digital Library & Ebook Studio

> **A thousand worlds await.**

Helix Reader V2 is a fast, privacy-first, static digital library and ebook reading studio inspired by dedicated e-readers. Browse verified literature, read complete public-domain editions inside the browser, import personal DRM-free ebooks privately on your device, and organize highlights, notes, vocabulary, and honest reading goals.

- **Deployed Clone URL**: **[https://hardik-arora.github.io/helix-reader-clone/](https://hardik-arora.github.io/helix-reader-clone/)**
- **Authorised Repository**: `https://github.com/hardik-arora/helix-reader-clone`

---

## Screenshots

### Editorial Desktop Workspace (Warm Ivory)
![Helix Reader Desktop Home](docs/screenshots/home-desktop.png)

### Distraction-Free Reading Studio (Warm Sepia Double Spread)
![Helix Reader Two-Page Spread](docs/screenshots/reader-studio.png)

### Responsive Mobile Library & Shelves (Deep Charcoal)
![Helix Reader Mobile Dark Library](docs/screenshots/mobile-library-dark.png)

---

## Core Features

- **Editorial Library Interface**: Desktop sidebar and responsive mobile bottom navigation across **Home**, **Discover**, **Browse Books**, **My Library**, **Continue Reading**, **Favorites**, **Collections**, **Reading Activity**, **Import Books**, **Study Tools**, and **Settings**.
- **40 Bundled Complete Public-Domain Classics + Multi-Registry Discovery**: Instant in-app full-text editions stored in static JSON bundles (`data/books/RES-*.json`, covering all 40 public-domain titles in `data/public_domain_catalog.json`) paired with 67 curated catalog works across 16 categories (`Fiction`, `Philosophy`, `Psychology`, `History`, `Science`, `Technology`, `Poetry`, `Mystery`, `Adventure`, `Romance`, `Horror`, `Biography`, `Economics`, `Education`, `Children's Literature`, `World Literature`), plus live search across Open Library, Gutendex, Google Books metadata, and Wikisource.
- **Intelligent 5-Tier Cover Resolution**: Exact ISBN, edition/CDN ID, verified title+author match, Wikimedia Commons licensed artwork, and crisp typographic SVG fallback jackets with source attribution.
- **Distraction-Free Reading Studio**:
  - 7 dedicated reading themes (**Paper White**, **Warm Sepia**, **Soft Grey**, **Forest Green**, **Midnight Black**, **High Contrast**, **OLED Black**) plus custom tint picker.
  - Reflowable typography (`Lora`, `EB Garamond`, `Atkinson Hyperlegible`, `Inter`, `JetBrains Mono`), font weight/size, margins, line/paragraph spacing, drop caps, RTL/LTR auto direction, single-page, double-page spread, continuous scroll, and fullscreen focus mode.
  - Persistent reading positions, touch swipe turning (with selection conflict protection), Web Worker in-book full-text search (`src/js/search_worker.js`), 4 highlight colors, margin notes, bookmarks, dictionary lookup, optional machine translation popover, Study Companion drawer, and Web Speech TTS with ambient soundscapes.
- **Personal Book Importer (100% Client-Side Private Storage)**: Drag-and-drop or select `.EPUB`, `.PDF`, `.HTML`, `.TXT`, or `.MD` files with magic-byte validation, zip-bomb decompression limits, embedded EPUB cover extraction, duplicate detection, and private IndexedDB persistence (`HelixReaderV2DB`).
- **Personal Knowledge System & Honest Analytics**: Searchable, filterable, and taggable highlights/notes with licence-aware Markdown/JSON export (redacting copyrighted excerpts); idle-filtered reading time tracking, streaks, chapters completed, and configurable daily/monthly/annual goals.
- **Offline Subpath PWA Support**: Scoped Service Worker (`sw.js`) under `./` with `404.html` subpath route recovery and IndexedDB offline downloads with quota tracking (`150 MB` soft limit).

---

## Local Installation & Running

No build step or server framework is required; Helix Reader runs directly as static HTML/CSS/JS over any local HTTP server:

```bash
git clone https://github.com/hardik-arora/helix-reader-clone.git
cd helix-reader-clone
python3 -m http.server 8080 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8080/index.html`.

Optional Python NLP / Streamlit tooling (existing CLI helpers):

```bash
python3 db_setup.py
python3 verify_flow.py
```

---

## GitHub Pages Deployment

Deployment is automated cleanly via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) exclusively for `hardik-arora/helix-reader-clone` when changes reach `main`:

1. Ensure GitHub Pages source is set to **GitHub Actions** (`build_type: workflow`).
2. The workflow verifies JS syntax (`node --check src/js/*.js`) and Python integration tests (`python3 verify_flow.py`), packages static runtime files (`_site/`), and deploys via `actions/deploy-pages@v4`.
3. Relative paths (`./`, `src/...`, `data/...`) and [`404.html`](404.html) + [`sw.js`](sw.js) ensure the site operates cleanly at subpath `/helix-reader-clone/` without affecting any other repository paths.

---

## Book Data Sources & Content Licensing

| Source | Usage & Licensing Notes |
| :--- | :--- |
| **Project Gutenberg (via PGLAF mirror / `scripts/ingest_public_domain.py`)** | Verified complete public-domain full-text JSON bundles (`data/books/RES-*.json`, US public domain; worldwide status noted per edition in `copyrightScope`). |
| **Open Library & Covers API** | Edition metadata, cover IDs, ISBN lookups, and external borrowing links. |
| **Wikisource & Wikimedia Commons** | CORS-enabled public-domain full texts (`origin=*`) and verified CC0 / CC-BY / Public Domain frontispiece cover artwork with attribution. |
| **Gutendex & Google Books API** | Dynamic catalog discovery metadata and preview-only links (Google Books cover thumbnails are kept session-transient only with mandatory attribution). |
| **Personal Imported Ebooks** | Processed locally inside the user's browser and stored privately in IndexedDB; never uploaded to external servers. |

> **Jurisdiction Notice**: Public-domain status varies by country (for example, pre-1928 US works). Each full-text edition displays its explicit `copyrightStatus`, `copyrightScope`, and `licenceNotice`. Copyrighted books open strictly in Metadata/Preview mode with external library borrow links and have full-text offline caching and passage export disabled.

---

## Automated Testing

Run both the Python integration suite and the headless Chrome DevTools security, performance, functional, and responsive QA suite:

```bash
# 1. JS module syntax verification
for f in src/js/*.js; do node --check "$f"; done

# 2. Python catalog, SQLite & NLP integration tests
python3 verify_flow.py

# 3. Full headless Chrome E2E, security, worker, subpath, & responsive suite
node tests/qa_suite.mjs
```

See [docs/QA_REPORT.md](docs/QA_REPORT.md) for detailed test matrices and security/performance audit results.

---

## Known Limitations

- **Client-Side PDF Canvas Rendering (`PDF.js`)**: To avoid committing multi-megabyte binary workers directly to git, `PDF.js 3.11.174` is loaded on-demand from `cdnjs.cloudflare.com` when a user imports or opens a `.pdf` file. In strictly offline sessions before CDN caching, `.pdf` books fall back cleanly to their extracted searchable text chapters.
- **External Registry Availability**: Dynamic global search (`Open Library`, `Gutendex`, `Google Books`, `Wikisource`), dictionary definitions (`DictionaryAPI` / `Datamuse`), and optional translation (`MyMemory`) depend on browser network connectivity; all 40 bundled classics, local shelves, imported ebooks, and IndexedDB offline books continue working offline.
- **Local-Only User Profiles**: Accounts use client-side salted PBKDF2-SHA256 hashing (`localStorage`) and portable `.json` library backup export/import rather than centralized cloud authentication.
