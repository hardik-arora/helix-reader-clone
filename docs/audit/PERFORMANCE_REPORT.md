# Helix Reader V2 — Performance & Resource Efficiency Audit

All timing, bundle size, memory, and network measurements below were recorded directly in headless Chromium on `http://127.0.0.1` serving the static `/helix-reader-clone/` directory, and via `ls -la` / Node checks on repo assets. **(Zero fabricated Lighthouse scores.)**

## 1. Static Footprint & Boot Architecture

- **Initial Boot External CDNs:** `0` (`thirdPartyScriptCount: 0` on boot — removed legacy unbundled `PapaParse`, `JSZip`, and `epub.js` `<script>` tags; `PDF.js 3.11.174` loads lazily only when opening/importing a `.pdf`, and Firebase v10.14.1 loads cleanly on auth/sync initialization).
- **Pre-Bundled Full Texts (`data/books/`):** Stored as individual per-book JSON bundles (`40` classics) loaded **strictly on demand** (`bookBundlesLoadedCount: 0` on initial Home boot).
- **Client Source Breakdown (`src/`):**
  - `src/css/`: `themes.css` (`4,848 B`), `styles.css` (`54,121 B`)
  - `src/js/`: 17 modular vanilla scripts (~`582 KB` uncompressed across all deferred modules including `app.js`, `reader.js`, `api.js`, `firebase.js`, `devtools.js`, `importer.js`, `auth.js`, `catalog.js`, `ai_tools.js`, `telemetry.js`, `cover_resolver.js`, `storage.js`, `security.js`, `copilot.js`, `search_worker.js`, `firebase-config.js`, `firebase-config.example.js`).

---

## 2. Empirical Runtime & Network Measurements

| Metric | Observed Measurement | Source Test |
|---|---|---|
| **DOM Ready / Load on Local Static Server** | `domReadyMs: 26 ms`, `loadMs: 27 ms` | Latest live run of `qa_suite.mjs` (`A11Y_PERF_AND_REGRESSION_AUDIT`) |
| **Heap / JS Memory Check After Auditing Books** | `memMB: 63.63` | `exhaustive_audit.mjs` (`offlineCheck`) |
| **In-Book Search Threading** | Web Worker (`src/js/search_worker.js`) returned `40` hits for `"Bennet"` across 63 chapters of *Pride and Prejudice* without UI main-thread freeze. | `qa_suite.mjs` |
| **Cover Resolution Concurrency** | Capped via semaphore (`MAX_CONCURRENT_COVERS = 4`), explicit `width="180" height="270"` sizing preventing CLS, `loading="lazy"`, and `saveData`/`2g` `-S.jpg` short-circuiting. | `src/js/cover_resolver.js` + `QA_REPORT.md` |
| **EPUB / PDF Yield & Bounds** | Inline image extraction capped (`MAX_INLINE_IMAGES = 40`), PDF continuous scroll bounded to `3` active canvases with cancelled `RenderTask`s on rapid navigation. | `src/js/importer.js` + `src/js/reader.js` |
| **Offline Mode & Caching** | IndexedDB (`HelixReaderV2DB`) + Service Worker (`helix-reader-clone-shell-v7`) verified opening bundled classic cleanly while offline (`offlineBundledOk: true`, `150 MB` soft quota). | `exhaustive_audit.mjs` + `sw.js` |
| **Spark Free Plan Firebase Efficiency** | Telemetry events batched (`max 10`), client-capped (`60/min`), `7d` retention, and `monitor.html` attaches RTDB listeners only for active authorized Developer sessions (`0` idle listener load for normal users/guests). | `src/js/firebase.js` |
