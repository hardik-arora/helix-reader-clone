# Helix Reader V2 — Summary of Major Additions & Enhancements

## Major New Capabilities Added in V2

1. **40 Unabridged Offline Public-Domain Classics (`data/books/`)**
   - Automated polite ingestion pipeline (`scripts/ingest_public_domain.py`) bundling `40` verified multi-chapter literary texts (`manifest.json`), eliminating fake chapters or empty readers.
2. **Modular 10-Provider Federated Discovery Engine (`src/js/api.js` + `catalog.js`)**
   - Adds live paginated adapters (Open Library, Internet Archive, Apple Books, Wikisource, OpenAlex, Crossref, Gutendex failover, circuit-guarded Google/DOAB/Standard Ebooks), 8-state access labeling, edition switching, and ISBN routing.
3. **5-Tier Authentic Cover Matcher (`src/js/cover_resolver.js`)**
   - ISBN/Cover ID/Title-Author/Wikimedia attribution matching with IndexedDB cover caching (`coverCache`), `saveData`/`2g` awareness, and typography SVG fallbacks.
4. **Hardened Personal Ebook Importer (`src/js/importer.js`) & PDF Canvas Engine (`reader.js`)**
   - Native EPUB ZIP decompression with path-traversal and 80 MB zip-bomb protections, embedded raster cover & image extraction, cross-chapter endnotes, plus `PDF.js 3.11.174` (`isEvalSupported: false`).
5. **Upgraded Studio Reader & Study Companion**
   - Double-spread layout, RTL/LTR text direction, 7 themes + custom tint, `Atkinson Hyperlegible`, Bionic intensity scaling (`0.3`–`0.6`), Web Worker in-book search (`search_worker.js`), `jumpToMatch` bookmarks, 4-color highlights, vocabulary tracker, and clearly badged offline chapter quizzes.
6. **Personal Reading Ecosystem**
   - Full library shelf tabs (`Currently Reading`, `Want to Read`, `Completed`, `Favorites`, `Downloaded`, `Recently Opened`, `Imported`), custom collections, configurable daily/monthly/yearly reading goals, streak/genre/monthly activity charts, JSON backup/restore, and consent-gated Firestore cross-device sync (`mergeStatesWithConflictResolution`).
7. **Luxury Editorial Interface Redesign**
   - Warm Ivory & Deep Charcoal palette, `"Every book is another life."` editorial masthead, Discover by Mood, Rotating Editorial Selections, Quick Edition Preview modal, and simplified 5-item profile menu across mobile (`375px`) to desktop (`1920px`).
8. **Server-Enforced Developer Mode & Live Telemetry Observability (`monitor.html` + `devtools.js`)**
   - Secondary Firebase auth (`devAppInst`), Custom Claim verification (`admin`/`developer`), `30m` TTL, 6-panel Developer Control Centre, `readerDiagnosticsOverlay` HUD, Singapore RTDB `telemetry_live` streaming, 7 SVG charts, PII redaction, and `scripts/set_admin_claim.mjs`.
