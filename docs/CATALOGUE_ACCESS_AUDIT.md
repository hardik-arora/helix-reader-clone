# Helix Reader — Global Catalogue & Full-Text Access Audit

- **Audit & Implementation Date:** 2026-12-18
- **Authorized Repository / Branch:** `https://github.com/hardik-arora/helix-reader-clone` · `helix-v3-premium`
- **Recovery Checkpoint Tag:** `v3.1-pre-catalogue-overhaul` (`121e7ec`)
- **Upstream Boundary:** Zero changes made to `hardik-arora/helix-reader` or original Firebase `helix-reader-8dba9` (clone uses `helix-reader-v2` only).
- **Zero Unrelated UI Changes:** Verified via `git diff --stat v3.1-pre-catalogue-overhaul` — only `index.html` (CSP + Literary Origin dropdown), `src/js/catalog.js`, `src/js/api.js`, `src/js/app.js`, `sw.js`, plus test/doc artifacts were modified. All layouts, themes, typography, 3D WebGL stages, authentication, Firebase rules, Developer Studio, telemetry, Universe, Passport, Vault, Library, and Studio Reader controls remain intact.

---

## 1. Root Cause: Why Browse Previously Displayed Only 67 Titles

Inspection of `src/js/app.js` and `src/js/api.js` before this fix revealed four compounding defects:

1. **Local-Only Initial Pool (`src/js/app.js`):** When `App.activeSearchQuery` was empty, `renderBrowsePage()` skipped appending `App.dynamicSearchCache` and only included `[...App.masterBooks, ...App.customBooks]` (`67` curated books + `0` imported).
2. **Misleading Heading (`src/js/app.js`):** When `App.activeSearchQuery` was empty, `#browse-heading` unconditionally rendered `Browse Catalog (67 titles)`, implying the curated local archive represented the entire library.
3. **Empty-Query Block in Search (`src/js/app.js` & `src/js/api.js`):** `searchGlobalCatalog()` exited early on `!cleanQ`, and `renderBrowsePage()` only triggered `runLiveGlobalSearch()` when `App.activeSearchQuery` was truthy — blocking external browsing by Genre, Country/Origin, Language, Era, or Full-Text availability without typing a keyword.
4. **4-Page Auto-Scroll Cap & Missing `hasMore` Tracking:** `initBrowseInfiniteScroll()` hard-stopped automatic pagination at `globalSearchPage >= 4`, `loadMoreGlobalResults()` was disabled unless `activeSearchQuery` was non-empty, and several Internet Archive Gutenberg collection records (`collection:gutenberg`) were misclassified as `externally_borrowable` whenever `year` or `licenseurl` was absent in search projection fields.

---

## 2. Exact Corrections Implemented

### A. Browse Page & Federated Discovery (`index.html`, `src/js/app.js`, `src/js/catalog.js`, `src/js/api.js`)
- **Empty-Query Worldwide Browse (`browseMode: true`):** Opening **Browse Books** now queries external open registries immediately using active filters (Genre/Subject, Country/Origin, Language, Publication Era, Provider, Availability) without requiring a search term.
- **Explicit Distinction in `#browse-heading` & `#browse-coverage-strip`:** Clearly separates **Local Curated (`67`)**, **Imported (`0+`)**, **Loaded Global Works**, **Clustered Editions**, **Public Domain / In-App Eligible**, **Verified Full Text**, **Open Access**, and **largest single-provider indexed count** without fabricating a deduplicated 158M figure.
- **Added Country / Literary Origin Filtering:** Added `#browse-country-select` (`index.html`), `HelixCatalog.inferOriginCountry` (`src/js/catalog.js`), and Open Library `place:"..."` / Internet Archive subject mapping (`src/js/api.js`).
- **Removed Artificial 4-Page Limit & Fixed `hasMore`:** Removed the `>= 4` page cap in `initBrowseInfiniteScroll()`, added explicit per-provider `hasMore` tracking (`getLastSearchHasMore()`), enabled `Load More Global Editions` cleanly for both empty-query Browse and keyword searches until providers exhaust results (with a soft `600`-item auto-scroll memory guard while keeping manual `Load More` active beyond `600`), and capped `browsePageSize` display density safely without loading millions of records into RAM.
- **Provider-Level Availability Filtering:** Applied server-side filters (`ebook_access:public` on Open Library, `-access-restricted-item:true` + `(collection:(gutenberg) OR year:[1000 TO 1927])` on Internet Archive, `&filter=free-ebooks` on Google Books, `is_oa:true` on OpenAlex) and fixed Internet Archive `collection:gutenberg` classification by fetching `fl[]=collection`.

### B. Full-Text Access Pipeline & Content Verification (`src/js/api.js`)
- **Official Project Gutenberg OPDS Integration:** Integrated `https://www.gutenberg.org/ebooks/search.opds/` (HTTP `200`, `ACAO: *`) as primary Gutenberg discovery + pagination feed (CSP updated in `index.html`), falling back to `gutendex.com` and the Internet Archive `collection:gutenberg` mirror only when needed. Zero-hit OPDS responses return cleanly without wasteful timeout cascades.
- **Verified Chapter Structure (`verifyFullTextChapters`):** Enforces real readable content (minimum length/paragraphs, rejects HTML error pages and single tiny cover stubs) before treating any remote stream as complete readable text inside Studio Reader.
- **Internet Archive Access Verification (`inspectInternetArchiveTextFile`):** Inspects `https://archive.org/metadata/<id>` to block `access-restricted-item: true` and private files (`private: true`), selects public `.txt` / `-0.txt` / `_djvu.txt` files, streams cleanly with `parseChaptersFromPlainText` (stripping multiline Project Gutenberg header banners and grouping short TOC fragments so chapters remain substantive).
- **Wikisource On-Demand Lazy Chapters:** Resolves exact matching titles (`resolveWikisourceTitle`), loads the opening chapters upfront, and lazy-loads subsequent acts/chapters cleanly via `ensureChapterLoaded()` with `redirects=1`.

---

## 3. Provider Verification Matrix (Tested 2026-12-18 from `https://hardik-arora.github.io` Origin & Chromium)

| Provider | CORS / Auth Reality | Current Verified Status | Sample Indexed / Returned Count | Limitation & Handling |
|---|---|---|---|---|
| **Open Library** | `HTTP 200`, `ACAO: *` | **WORKING** (Search, `/subjects/*.json`, `place:`, `isbn:`, `ebook_access:public`) | `410,940` full-text `fiction` records; `294,022` `Japan` origin records; `15,113` `fantasy` subject works | `q=*` requires `>=3` chars (`422`); bibliographic items without `ia` stay `Metadata Only`. |
| **Internet Archive** | `HTTP 200`, `ACAO: *` | **WORKING** (Texts search, `collection:gutenberg`, metadata check, public `.txt` streaming) | **`53,790,622` total digitized texts** (`12,194,171` PD-dated/licensed query; `56,051` in `collection:gutenberg`) | Items flagged `access-restricted-item:true` are strictly excluded from in-app full-text reading (`Borrow Available` only). |
| **Project Gutenberg (OPDS)** | `HTTP 200`, `ACAO: *` | **WORKING** (`https://www.gutenberg.org/ebooks/search.opds/` + language `l.<code>` + pagination) | **~75,000+ eBooks**; verified `start_index` pagination (`25/page`) & French/German/etc. feeds | Direct `www.gutenberg.org/cache/epub/*.txt` lacks `ACAO: *`, so full texts resolve transparently via IA `collection:gutenberg` mirror (`ACAO: *`) or Wikisource. |
| **Gutendex API** | `gutendex.com` timed out (`>8s`) under test | **DEGRADED UPSTREAM -> RECOVERED** | `0` direct due to upstream timeout | Replaced as primary by official **Project Gutenberg OPDS** feed; Gutendex retained only as secondary fallback before IA Gutenberg Mirror. |
| **Wikisource (13 langs)** | `HTTP 200`, `ACAO: *` (`?origin=*`) | **WORKING** (Search, redirects=1, subpage chapters, lazy chapter loading) | **`1,145,689` articles/texts** on `en.wikisource.org` | Includes non-book index/sonnet pages unless filtered; short fragments are filtered before classifying complete chapters. |
| **OpenAlex (Books)** | `HTTP 200`, `ACAO: *` | **WORKING** (`type:book`, `is_oa:true`; shares anonymous daily IP budget) | **`7,445,218` total books** (`1,317,494` Open Access books, including DOAB-indexed works) | Anonymous IP budget can return `HTTP 429` under heavy bursts; handled via circuit breaker (`120s`) & Crossref fallback. |
| **Crossref Monographs** | `HTTP 200`, `ACAO: *` | **WORKING** (`type:book,type:monograph`, DOI & CC-license detection) | **`801,368` book/monograph DOI records** | Primarily bibliographic metadata (`Metadata Only`) unless CC license (`open_access`) is present. |
| **Apple Books** | `HTTP 200`, `ACAO: *` | **WORKING** (`itunes.apple.com/search?media=ebook`, max offset `200`) | Commercial storefront previews/links (`2–10` per paginated slice up to `offset=200`) | Commercial purchase/store metadata only (`Purchase Available`, never full in-app reading). |
| **Google Books** | `HTTP 429`, `ACAO: https://hardik-arora.github.io` | **QUOTA LIMITED ON SHARED IP** | `Quota exceeded (HTTP 429)` for anonymous unkeyed IP | No API key committed per repo security rules; triggers `120s` circuit breaker cleanly so other providers continue uninterrupted. |
| **DOAB (`directory.doabooks.org`)** | `HTTP 403` on `/rest/search` & `/discover` (missing `ACAO` / bot gate) | **BROWSER RESTRICTED (`403`)** (OAI-PMH returns `200` without `ACAO`) | Restricted for anonymous direct browser REST calls | **DOAB Open Access books remain discoverable via OpenAlex** (`primary_location.source.id:S4306401271`, `HTTP 200`, `ACAO: *`). Direct DOAB REST call runs only when user explicitly filters by `DOAB`. |
| **Standard Ebooks** | `HTTP 401` on `/opds/all` (`ACA0: *`); RSS returns `200` without `ACAO` | **PATRON AUTH REQUIRED (`401`)** | Gated behind Standard Ebooks Patrons Circle login | Auth gate respected (never bypassed); matching classics remain readable via Project Gutenberg IA mirror & Wikisource. Runs only when explicitly filtered by `Standard Ebooks`. |

---

## 4. Verification of the Original "158 Million+" Claim

Historical commit `8c4bc51` (`index.html` lines 3495, 3500, 6815) advertised:
> *"Combined global registry indexing 158,000,000+ digitized books"* and *"Search ... 158 Million Open Library catalog"*.

### Authoritative Evidence Disproving the Blanket "158M Readable Books" Claim
1. **Not Unique Deduplicated Books or In-Site Full Texts:**
   - **Internet Archive (`mediatype:texts`):** Reports **`53,790,622` digitized text records** (includes periodicals, pamphlets, scanned microfiche, borrow-only in-copyright scans, and multiple editions of identical works — NOT `53.7M` distinct readable books). Only ~`12.19M` match public-domain/pre-1928 scan criteria, and `56,051` belong to `collection:gutenberg`.
   - **Open Library:** Indexes roughly ~**35M–40M editions / ~20M+ works** (`410,940` fiction records flagged `has_fulltext=true` in our subject test, many shared from IA controlled lending).
   - **OpenAlex Books:** **`7,445,218` scholarly book records**, of which **`1,317,494`** are Open Access.
   - **Crossref Monographs:** **`801,368` DOI monograph records** (mostly paid publisher metadata).
   - **Wikisource (`en.wikisource.org`):** **`1,145,689` text pages** (chapters, essays, poems, plays, books across subpages).
   - **Project Gutenberg:** **~75,000** public-domain eBooks.
   - **Google Books:** Historically estimated ~40M+ scanned/bibliographic volumes (often cited alongside OCLC/IA estimates to arrive at loose `130M–158M` "records across ecosystems" figures), but unauthenticated anonymous browser queries are quota-blocked (`HTTP 429`) and only preview snippets or public-domain links are permitted even when active.
2. **Overlap & Restrictions:** Adding raw record totals across Open Library, Internet Archive, Google Books, OpenAlex, and Crossref double/triple-counts the same works and editions while conflating **metadata records**, **controlled library lending scans**, **commercial store listings**, and **public-domain full texts**.

---

## 5. Observed Playwright Acceptance & Regression Metrics (`2026-12-18`)

Evidence files saved in [`docs/catalogue_search_210_metrics.json`](catalogue_search_210_metrics.json) and [`docs/catalogue_reader_50_metrics.json`](catalogue_reader_50_metrics.json):

### A. Empty-Query Browse, Filters & Pagination (`tests/playwright/catalogue_access_200_50.spec.mjs`)
- **Browse without search query:** Heading rendered `Global Catalog & Curated Collection (81 works loaded)` (`67` local + `14–16` initial global works); zero `"67 titles"` claim.
- **Genre & Country Browse without query:** Philosophy filter loaded `75` works; Full-Text filter returned `24` visible page-1 results; France origin filter returned `24` visible page-1 results.
- **Pagination Beyond 4 Pages (`Load More Global Editions`):**
  - Page 2: `83` cached remote works
  - Page 3: `150` cached remote works
  - Page 4: `218` cached remote works
  - Page 5: `268` cached remote works
  - Page 6: `331` cached remote works (`hasMore: true`)

### B. 210 Representative Book Searches (`SEARCH_MATRIX_210`)
- **Total Queries Executed:** **`210`** (covering famous classics, rare archival works, C/C++ programming books, engineering, academic textbooks, science, philosophy, history, modern nonfiction, 20 multilingual works, and 10 exact `isbn:` lookups).
- **Queries Returning Live Matches:** **`210 / 210` (`100%`)**, `0` zero-hit queries, **`4,684` unique works** discovered across the matrix (`consoleErrors: []`).
- **Per-Provider Hits Across 210 Queries:**
  - `Crossref`: `208` queries hit (max single-query index `37,836`)
  - `Wikisource`: `208` queries hit (max single-query index `52,630`)
  - `Open Library`: `207` queries hit (max single-query index `44,668`)
  - `Gutendex / Project Gutenberg OPDS`: `166` queries hit (max `100`+)
  - `Apple Books`: `80` queries hit
  - `Internet Archive`: `53` queries hit (max single-query index `1,210,771`)

### C. 52 Non-Bundled Complete Books Verified Inside Studio Reader
- **Bundled Editions Tested:** `40` verified complete books (`data/books/RES-*.json`) remain intact and verified by `helix.spec.mjs` & `reader_v3.spec.mjs`.
- **Non-Bundled Remote Complete Books Tested (`catalogue_access_200_50.spec.mjs` Part 2):**
  - **Attempted:** `78` candidates (all non-bundled IDs; local title duplicates excluded)
  - **Verified Opening Inside Studio Reader with Start, Middle & Final Chapter Navigation:** **`52` complete books PASS** (`consoleErrors: []`):
    - **Internet Archive (`collection:gutenberg`):** `34` books (including *Gobseck* `19 ch`, *At the Earth's Core* `33 ch`, *Mansfield Park* `16 ch`, *Empire* `77 ch`, *Aventures extraordinaires d'un savant russe* `91 ch`, *A Bold Stroke for a Husband* `8 ch`, *Above the Snow Line* `18 ch`, *Madame Chrysantheme* `37 ch`, etc.)
    - **Wikisource:** `17` books (including *Winter's Tale (Shakespeare)* `32 ch`, *Plutarch's Lives (Clough)* `60 ch`, *Nicomachean Ethics* `11 ch`, *The Works of Aristotle* `6 ch`, *Symposium (Plato)*, *The Iliad of Homer (Pope)* `26 ch`, *The fables of Aesop by William Caxton (Jacobs)* `59 ch`, etc.)
    - **Project Gutenberg OPDS -> IA Mirror:** `1` book (*Moby Dick; Or, The Whale* `pg-2701`, `29 ch`: `start=21,761`, `mid=4,318`, `end=5,098` chars)
  - **Failures Rejected Cleanly (never faked):** `26` candidates that hit an OCR scan lacking clean text length, short poem/TOC-only Wikisource page, or non-streamable item within timeout — rejected by `verifyFullTextChapters` rather than mislabeled.
- **Copyrighted Modern Books Verified Non-Readable In-Site:**
  - *Summary of James Clear's Atomic Habits* (`2021`) -> `purchase_available` (`canReadInApp: false`)
  - *Robert C. Martin Clean Code Collection* (`2011`) -> `purchase_available` (`canReadInApp: false`)
  - *Dune 1 (1965) Frank Herbert* -> `externally_borrowable` (`canReadInApp: false`)
  - *The Pragmatic Programmer* (`1999`) -> `externally_borrowable` (`canReadInApp: false`)

---

## 6. Direct Answers to the 7 Audit Questions

1. **Can users explore global books without searching?**
   **Yes.** Navigating directly to **Browse Books** (with an empty search input) immediately queries Open Library, Project Gutenberg OPDS, Internet Archive, Wikisource, OpenAlex (when within anonymous quota), Crossref, and Apple Books using active Genre/Subject, Country/Origin, Language, Era, Provider, and Availability filters.
2. **Are users restricted to 67 titles?**
   **No.** The `67` titles are strictly the bundled curated offline catalog (`#home` shelves / Local filter). Browse now combines those `67` works (+ any personal imports) with live paginated remote results (`81` works loaded on initial empty-query open, scaling to `331+` across 6 pages without a search query, and `4,684` unique works observed across the 210-query test).
3. **Are users restricted to 40 complete books?**
   **No.** In addition to the `40` verified complete bundled JSON books (`data/books/RES-*.json`) and unlimited user-imported `.EPUB/.PDF/.TXT/.MD` files, `fetchLegalFullText` dynamically retrieves and verifies complete public-domain chapters from Project Gutenberg (via Internet Archive public-domain mirrors), Internet Archive texts, and Wikisource — proven by `52` additional non-bundled books opened directly in Studio Reader.
4. **How many books can actually be discovered?**
   On demand, users can search and paginate across **tens of millions of external bibliographic, open-access, borrowable, and public-domain records** (upstream indexes reporting ~`53.79M` digitized IA texts, ~`7.45M` OpenAlex books, ~`1.15M` Wikisource texts, `801K` Crossref monographs, ~`75K` Gutenberg eBooks, and millions of Open Library editions). Client memory stays bounded via paginated on-demand loading (`Load More Global Editions`) rather than importing bulk dumps into browser state.
5. **How many books can legally be read in full?**
   Any **public-domain text** matching the verified bundled (`40` classics), Project Gutenberg (`~75,000` catalog items, readable in-app when a clean `.txt` file resolves via CORS on IA mirror or Wikisource), Wikisource (`~1.14M` public-domain pages/subpages), or Internet Archive unrestricted public-domain `.txt` holdings (portion of IA's `~12.19M` PD/pre-1928 text queries with clean public OCR/plain text), **plus** `~1.32M` Open Access books linked legally via external publisher PDF/web readers (OpenAlex/DOAB) and any personal DRM-free `.EPUB/.PDF/.TXT/.MD` files uploaded by the user. In-copyright commercial and textbook titles cannot legally be scraped or stripped of DRM and therefore remain external Preview, Library Borrow, or Purchase actions.
6. **Which complete books can be read directly inside Helix?**
   - All **`40` bundled verified unabridged classics** (`data/books/RES-*.json`),
   - **Verified public-domain remote works** resolved dynamically from Wikisource subpages/pages and Internet Archive public-domain / Gutenberg `.txt` holdings (`52` sampled and verified end-to-end above), and
   - **Any user-imported local `.EPUB`, `.PDF`, `.HTML`, `.TXT`, or `.MD` book** stored privately in IndexedDB.
7. **Is the 158 million+ claim independently supportable?**
   **No.** While loose sums of overlapping external library catalogs (IA `53.7M` texts + Open Library editions + Google Books + academic DOI databases) can exceed 100M+ *metadata/scan records*, claiming **"158 million unique books"** or **"158 million readable books inside Helix"** is false because external registries share massive duplicate editions, include magazines/abstracts/unreadable metadata, impose API quota limits (`Google Books 429`), and lock most post-1927 books under copyright or controlled lending. Helix Reader therefore keeps honest, live per-provider metrics instead of reviving any fabricated static number.

---

## 7. V3.2 Expansion: 100k–200k+ Multi-Source Full-Text Pipeline, Multi-Format Reading & Truncation Removal

- **Recovery Checkpoint Tag:** `v3.2-pre-100k-expansion` (`059fdca`)
- **Minimal Code Diff (`git diff --stat v3.2-pre-100k-expansion -- index.html src/ sw.js`):** Strictly `6` files touched (`index.html`, `src/js/api.js`, `src/js/app.js`, `src/js/catalog.js`, `src/js/reader.js`, `sw.js`) — **zero CSS, layout, 3D scene, authentication, Firebase, telemetry, Passport, Universe, Vault, or theme changes**.

### A. Newly Integrated & Upgraded Open-Access / Public-Domain Sources
1. **Wikimedia Commons PDF (`commons.wikimedia.org`, `upload.wikimedia.org`):**
   - `HTTP 200`, `ACAO: *`; indexes **`7,163,356` PDF files** (public-domain books, historical scores, illustrated works).
   - Binary PDF downloads return `HTTP 200`/`206` with `ACAO: *`, allowing `HelixReader.tryOpenPdfBinary` (`src/js/reader.js`) to stream authorized CORS PDFs directly into the existing **PDF.js Studio Canvas Reader** with page navigation and zoom.
2. **Standard Ebooks Public CC0 GitHub Organization (`api.github.com/orgs/standardebooks` & `raw.githubusercontent.com`):**
   - While `/opds/all` requires Patron credentials (`HTTP 401`, respected), Standard Ebooks publishes **`1,560` complete CC0 XHTML book repositories** publicly on GitHub with `ACAO: *`.
   - `fetchFromStandardEbooksGitHub` discovers chapter XHTML paths (`text/chapter-*.xhtml`), streams them on demand via `ensureChapterLoaded`, and supports full **offline IndexedDB caching**.
3. **OpenStax (`openstax.org/apps/cms/api/v2/pages/`):** **`130`** peer-reviewed CC-BY university textbooks (`ACAO: https://hardik-arora.github.io` / `*`; external PDF/web reader access because `assets.openstax.org` omits CORS headers).
4. **Open Textbook Library (`open.umn.edu/opentextbooks/textbooks.json`):** **`2,061`** peer-reviewed open textbooks (`ACAO: *`, paginated `207` pages).
5. **ERIC (`api.ies.ed.gov/eric/`):** **`5,289`** full-text open-access education books (`142,878` docs; `ACAO: *`, external PDF links since `files.eric.ed.gov` omits CORS).
6. **HathiTrust Bibliographic Brief API (`catalog.hathitrust.org/api/volumes/brief/`):** `HTTP 200`, `ACAO: *` enrichment inside `resolveUniversalAccess` distinguishing genuine `Full view` (`pd`) volumes from `Limited (search-only)` (`ic`) holdings.
7. **Internet Archive Expanded PD Collections:** Expanded search query across `collection:(gutenberg OR americana OR toronto OR millionbooks OR europeanlibraries OR biodiversity)` + `year:[1000 TO 1927]` + `licenseurl:*publicdomain*` (`~12,039,242` PD/pre-1928 text records, including `11,119,954` with `DjVuTXT` / `.txt` readable over `ACAO: *`).
8. **OAPEN & DOAB Audit Result:** Both `/rest/search` REST APIs return `HTTP 403` (`You address is not allowed to access this API`) in browser requests without CORS headers; OAI-PMH returns `HTTP 200` without `ACAO`. Both remain surfaced cleanly through **OpenAlex** (`is_oa:true`, `~1,317,494` OA book works) without fabricating direct API bypasses.

### B. Full-Text Truncation Removal Verified (`>500`-Page Unabridged Books)
- Raised `fetchFromInternetArchive` text stream cap from **`262 KB` (`256 KB`) -> `6,000,000` bytes (`6 MB`)** and timeout `14s -> 22s`, enabling full unabridged novels exceeding 1,200 print pages without mid-book clipping.
- Replaced Wikisource `aplimit=60` single-page subpage fetch with **`aplimit=500` + `apcontinue` loop up to `1,200` subpages** (skipping `/Chapters$` stub indexes).

### C. Consolidated Catalogue Coverage Breakdown (Honest Deduplicated vs Indexed)
| Category | Realistic / Measured Coverage | Reading Mode |
|---|---|---|
| **Local Curated Library + Bundled Complete Editions** | `67` curated catalog titles (**`40`** unabridged bundled JSON books in `data/books/`) + unlimited user `.EPUB/.PDF/.HTML/.TXT/.MD` imports | **Direct In-Site Studio Reader + Offline IndexedDB** |
| **Internet Archive Unrestricted Public-Domain Texts (`.txt`/`_djvu.txt`)** | **`~11.12M`** searchable IA text records matching pre-1928/PD filter with `DjVuTXT` (`~5.66M` across core historical book collections including `56,051` Gutenberg items) | **Direct In-Site Studio Reader + Offline IndexedDB** (CORS `200`, up to `6 MB`) |
| **Wikisource Multilingual Texts (13 Editions)** | **`>9.0M`** articles/subpages across top 9 editions (`en`: `1.15M`, `zh`: `5.47M`, `fr`: `731K`, `de`: `659K`, `ru`: `641K`, `it`: `228K`, `ar`: `95K`, `es`: `90K`, `la`: `23K`) — note: includes chapter subpages, poems & works | **Direct In-Site Studio Reader (lazy chapters + pagination up to 1,200 subpages)** |
| **Wikimedia Commons Public-Domain PDFs** | **`7,163,356`** CORS-readable PDF files (`filemime:pdf`; includes scanned books, scores, leaflets & documents) | **Direct In-Site PDF.js Canvas Studio Reader** |
| **Standard Ebooks Open-Source CC0 GitHub Corpus** | **`1,560`** professionally typeset public-domain books (`api.github.com/orgs/standardebooks`) | **Direct In-Site Studio Reader (XHTML) + Offline IndexedDB** |
| **Open-Access Books & Peer-Reviewed Textbooks** | **`~1,317,494`** OpenAlex OA book records + **`2,061`** Open Textbook Library + **`5,289`** ERIC Books + **`130`** OpenStax | **Authorized Publisher Reader / External OA PDF** (CORS missing on third-party CDN PDFs) |
| **Externally Borrowable / Preview / Commercial / Metadata** | IA borrow-only scans (`~41.7M` of IA's `53.79M` `mediatype:texts`), Open Library bibliographic editions (`~35M–40M` overlapping IA), Crossref book DOIs (`801,368`), Apple Books commercial previews (`<=200/query`), Google Books (`HTTP 429` shared anonymous quota) | **External Borrow / Preview / Purchase** (`canReadInApp: false`) |
| **Realistic Unique Complete In-App Books Target** | **Hundreds of thousands to millions of distinct public-domain works/documents** across IA PD texts + Project Gutenberg (`~75K`) + Wikisource + Wikimedia Commons PDFs + Standard Ebooks (`1,560`) — far exceeding `100,000–200,000` without ever claiming an unverified `158M` | Dynamically searched & streamed on demand (never loaded all into RAM) |

### D. Post-Final-Edit Test Summary (`tests/playwright/catalogue_300_multiformat.spec.mjs` + Full Suite)
- **`catalogue_300_multiformat.spec.mjs` (PASS, `0` console errors):**
  - `OpenStax`: `8` returned (`130` indexed)
  - `Open Textbook Library`: `10` returned (`2,061` indexed)
  - `ERIC`: `8` returned (`416` query-matched; `5,289` Books corpus)
  - `Wikimedia Commons`: `6` returned (`57,978` query-matched of `7.16M` PDFs); *Shakespeare - Julio Cezaro, 1906, Lambert* rendered inside **PDF.js Studio Canvas Reader** (`pdfOpenedInStudioReader: true`).
  - `Standard Ebooks CC0`: `6` matched; *Pride and Prejudice* opened (`63` XHTML chapters, `openedInReader: true`, `offlineSaved: true` in IndexedDB).
  - **`>500`-Page Unabridged Long Book:** *War and Peace* opened with **`370` chapters**, verified substantive start (`11,873` chars), middle (`6,676` chars), and final chapter (`4,948` chars) content inside Studio Reader.
  - **105 Extra Diverse Queries (`210` prior + `105` new = `315` total searches executed across both matrices):** `105/105` queries returned hits (`0` zero-hit queries), discovering `3,159` unique works in `58.4s` (combined `315/315` search pass).
- **Full Regression Suite After Final Code Edit:** `27/27` Playwright tests (`tests/playwright/*.spec.mjs`), `47/47` interactive control audits (`1,094` buttons, `0` unlabeled), `13/13` Firebase RBAC tests, `3/3` live `helix-reader-v2` security context tests, `5/5` Python integration checks, CDP performance & visual screenshot parity verified (`docs/screenshots/v3_beyond_*.png`).
