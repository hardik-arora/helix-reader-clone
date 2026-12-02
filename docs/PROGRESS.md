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
- [ ] **Milestone 2: Modular CSS & Public-Domain Full-Text Library Data**
  - Build `src/css/themes.css` and `src/css/styles.css` with responsive mobile-first design, Kindle/Apple Books reader layout, and 3D hardcover cards.
  - Create `data/public_domain_library.json` with real, legally public-domain full texts (multi-chapter classics) + expanded curated catalog metadata.
- [ ] **Milestone 3: Core Security, Storage & API Layers**
  - Implement `src/js/security.js` (XSS escaping, URL validation, Web Crypto salted PBKDF2 hashing).
  - Implement `src/js/storage.js` (IndexedDB `HelixReaderDB` for full texts/imported ebooks/bookmarks/notes + `localStorage` state + JSON backup export/import).
  - Implement `src/js/catalog.js` and `src/js/api.js` (Gutendex + Open Library + Wikisource + Google Books + Dictionary API + clean cover pipeline).
- [ ] **Milestone 4: Premium Reader Engine & Ebook Importer**
  - Implement `src/js/reader.js` (Paginated & Continuous modes, TOC, persistent inline highlights, margin notes, bookmarks, in-book search, typography studio, reader themes, Bionic Reading, Reading Ruler, Easy Focus Mode, TTS with word sync, ambient soundscapes).
  - Implement `src/js/importer.js` (drag-and-drop & file upload for `.epub`, `.txt`, `.md`, `.html` + paste editor + auto chapter extraction + IndexedDB storage).
- [ ] **Milestone 5: Study Tools, Copilot, Local Auth, UI Shell & Monitor Decoupling**
  - Implement `src/js/ai_tools.js`, `src/js/copilot.js`, `src/js/auth.js`, and `src/js/app.js`.
  - Rebuild `index.html` and decouple `monitor.html` from upstream external databases.
- [ ] **Milestone 6: Verification, Browser Inspection & PR Readiness**
  - Run `verify_flow.py` and automated headless Chrome DOM/console/responsive tests on local server.
  - Review all files, fix issues, update docs, commit and push `helix-v2` to `helix-reader-clone`, and prepare PR summary.
