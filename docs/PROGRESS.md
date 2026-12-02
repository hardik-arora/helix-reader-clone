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
- [ ] **Milestone 5: Study Tools, Copilot, Local Auth, UI Shell & Monitor Decoupling**
  - Implement `src/js/ai_tools.js`, `src/js/copilot.js`, `src/js/auth.js`, and `src/js/app.js`.
  - Rebuild `index.html` and decouple `monitor.html` from upstream external databases.
- [ ] **Milestone 6: Verification, Browser Inspection & PR Readiness**
  - Run `verify_flow.py` and automated headless Chrome DOM/console/responsive tests on local server.
  - Review all files, fix issues, update docs, commit and push `helix-v2` to `helix-reader-clone`, and prepare PR summary.
