# Helix Reader V3 — Book Catalogue & Global Search Verification Report

- **Verification Date:** 2026-12-11
- **Authorized Repository / Firebase:** `hardik-arora/helix-reader-clone` (`helix-v3-premium` branch) · `helix-reader-v2`
- **Verified Suites:**
  - `node tests/discovery_100_test.mjs`: **`105/105` query matrix PASS**, **`8/8` live CORS federated queries PASS**
  - `npx playwright test tests/playwright/search_v3.spec.mjs`: **PASS** (`Grid/List` toggle, `Save to Library`, inline edition cluster support, exact normalized ISBN `9780141439518` match, Access Resolver `Dracula -> RES-HOR-0043`, zero PII raw query leakage in telemetry, zero mobile `375px` overflow)

---

## 1. Original "158 Million+" Catalogue Investigation (`8c4bc51`)

Inspection of the original baseline [`8c4bc51:index.html`](../index.html) confirmed lines `3495`, `3500`, and `6815` advertised:
> *"Combined global registry indexing 158,000,000+ digitized books"* and *"Search ... 158 Million Open Library catalog"*.

| Category | Historical Origin in `8c4bc51` | Verified Reality in Helix Reader V3 |
|---|---|---|
| **Static/Marketing "158M+" Claim** | Static copy estimating broad bibliographic volume across Open Library, Internet Archive, and Google Books indexes. | **MISLEADING as a local/full-text claim.** Removed static hardcoded total; UI now reports live provider-returned counts + exact local/readable counts via `#browse-coverage-strip`. |
| **Unique Bundled Works** | Hardcoded arrays mixed with procedural titles (`seedProceduralCatalog`). | **`67` curated unique titles** spanning all **`16` canonical genres**, zero synthetic filler. |
| **Complete Unabridged In-App Editions** | Only partial excerpts or external links in baseline. | **`40` verified complete unabridged JSON chapter bundles** (`data/books/RES-*.json`, beginning/middle/end chapters validated) plus live CORS Wikisource & Internet Archive PD full texts. |
| **Clustered Editions vs Unique Works** | Duplicate cross-provider records shown repeatedly. | Deduplicated by normalized ISBN and `(title, author)` inside `searchGlobalCatalog()`, surfacing multi-source `editions[]` switchers on List Rows & Book Details. |

---

## 2. Live Provider Verification & Limitations

Tested directly in headless Google Chrome (under repository CSP) and `curl` with `Origin: https://hardik-arora.github.io`:

| Provider | CORS / Auth Reality | Access States Produced | Verified Sample Query Result (`discovery_100_test.mjs`) | Guardrails & Limitations |
|---|---|---|---|---|
| **Open Library** | `200 OK` (`ACAO: *`) | `Public Domain`, `Borrow Available`, `Metadata Only` | `tolstoy` -> `12` hits; `isbn:9780141439518` -> Exact `Pride and Prejudice` | `<= 55 req / 5m`; bibliographic records without `ia` stay `Metadata Only`. |
| **Internet Archive** | `200 OK` (`ACAO: *`) | `Public Domain`, `Open Access`, `Borrow Available` | `frankenstein` -> `12` hits; `author:Austen` -> `12` hits | `<= 45 req / min`; supplies thumbnails (`archive.org/services/img/`) & PD DjVu text. |
| **Wikisource (13 langs)** | `200 OK` (`ACAO: *` via `?origin=*`) | `Public Domain` / `Complete Book Available` | `meditations` -> `4` hits (in-app full chapters) | `<= 45 req / min`; multilingual support (`en`, `fr`, `es`, `de`, `it`, `pt`, `ru`, `ar`, `zh`, `ja`, `hi`, `la`, `el`). |
| **OpenAlex (OA Books)** | `200 OK` (`ACAO: *`) | `Open Access` | `ethics` -> `6` hits (*Conceptual Engineering and Conceptual Ethics*) | `<= 30 req / min`; direct DOI & OA repository links. |
| **Crossref Monographs** | `200 OK` (`ACAO: *`) | `Metadata Only` / `Open Access` (if CC license present) | `algorithms` -> `5` hits (*Graphs, Networks and Algorithms*) | `<= 40 req / min`; scholarly bibliographic metadata only when OA absent. |
| **Apple Books (iTunes)** | `200 OK` (`ACAO: *`) | `Purchase Available` | `pride and prejudice` -> `3` hits | `<= 30 req / min`; store artwork never persisted permanently to IndexedDB. |
| **Gutendex / Project Gutenberg** | Public CORS; frequent `>12s` timeout under load | `Public Domain` / `Full Book Available` | Timeout triggers **automatic failure recovery** via IA `collection:gutenberg` (`archive.org`) | Automatic IA mirror fallback prevents empty classic results. |
| **Google Books** | Public CORS; anonymous shared quota `HTTP 429` possible | `Authorized Preview` / `Purchase Available` | `429` triggers `120s` circuit breaker + Apple Books companion fallback | Thumbnails session-only; never permanently cached. |
| **DOAB** | `HTTP 403` to anonymous browser clients | `Open Access` (when authorized) | Circuit-broken cleanly (`300s`); OpenAlex OA Books provides active OA coverage | No CORS bypass / proxy used per repository policy. |
| **Standard Ebooks** | `HTTP 401` on `/opds/all` (Patrons Circle auth) | `Public Domain` / `Open Access` | Circuit-broken cleanly (`300s`); bundled + Wikisource classics remain available | Preserves official Patron authentication requirement. |

---

## 3. Universal Book Access Resolver & Search Interface Upgrades

- **Universal Access Resolution (`HelixAPI.resolveUniversalAccess`):** Checks IndexedDB offline cache -> local bundled complete classics by normalized ISBN or `(title, author)` -> live Wikisource -> public-domain Internet Archive -> Open Access PDF/DOI -> Controlled Lending -> Google Preview -> Purchase Link -> Metadata Only. External Open Library records matching bundled complete classics automatically promote a working **`Read Full Book`** action directly inside Helix Studio Reader.
- **UI Prototypes & Implementation:** Designed [`V3 Universal Book Search & Access Resolver`](https://www.figma.com/design/jaKUH4yiRuVRDJWtlFSRLt?node-id=13-2) in Figma (`docs/screenshots/v3_figma_search_resolver.png`), implemented **`⊞ Grid View` / `☰ List View`** switching, inline **`Switch Edition`** selector on clustered results, direct **`+ Save to Library`**, **`Quick Preview`**, **`#browse-coverage-strip`**, **`#browse-author-companion`**, and **`#browse-related-strip`**, verified visually on desktop (`docs/screenshots/v3_search_list_desktop.png`) and mobile (`docs/screenshots/v3_search_grid_mobile.png`).

---

## 4. 105-Query Verification Matrix Breakdown

Run via `node tests/discovery_100_test.mjs`:
- **Total Queries:** `105` (`105/105 PASS`) covering:
  - Classics & Fiction, Epics, Philosophy, Science & Academic Textbooks (`OpenAlex`, `Crossref`)
  - Exact `isbn:` queries (`9780141439518`, ISBN-10/13 normalization)
  - Fielded `author:`, `title:`, `subject:`, `publisher:` queries
  - `12` languages & `5` historical eras (`<1800` through `2000+`)
  - Misspelled queries verifying `"Did you mean"` fuzzy suggestion (`editDistanceBounded <= 2`)
  - Empty / non-existent queries verifying graceful empty states without uncaught errors
  - Privacy assertion verifying zero raw search queries appear in telemetry (`HelixTelemetry`).
