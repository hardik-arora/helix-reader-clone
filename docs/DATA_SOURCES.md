# Helix Reader V2 — Data Sources, APIs & Content Licensing

This document catalogs every dataset and external integration used by Helix Reader V2, along with legal status, rate limits, and caching policies. See also [BOOK_PROVIDERS.md](./BOOK_PROVIDERS.md).

---

## 1. Bundled Local Datasets

| File | Records / Scope | Purpose | Licence / Verification |
| :--- | :--- | :--- | :--- |
| `data/public_domain_catalog.json` | 40 verified public-domain classics spanning all 16 genres | Primary canonical metadata with OLID, ISBN, Wikimedia/Open Library Cover IDs, translators & `copyrightScope` | Public Domain (verified via Project Gutenberg PGLAF / Wikisource) |
| `data/books/RES-*.json` + `manifest.json` | 40 unabridged JSON chapter bundles (`~31 MB` total on-disk, loaded strictly on demand — `0 B` at startup) | Full-text in-app reading offline or over static GitHub Pages | Verified via `scripts/ingest_public_domain.py` (`verifiedComplete: true`) |
| `books.json` & `digital_library_starter.csv` | Curated modern & classic library metadata (combined total: `67` unique catalog works) | Starter library discovery + SQLite/Python search compatibility (`library.db`, `verify_flow.py`) | Bibliographic metadata + external preview/borrow links |

---

## 2. Live Federated Search, Covers & Reading Enrichment Services

| Service | Usage | Rate / Concurrency Protection | Caching & Attribution Policy |
| :--- | :--- | :--- | :--- |
| **Open Library API** (`openlibrary.org`, `covers.openlibrary.org`) | Federated search (`search.json` fielded `title`/`author`/`subject`/`isbn`/`publisher`), ISBN/OLID covers | Sliding client guard (`<= 55 search req / 5m`, `<= 80 ISBN cover req / 5m`); direct `cover_id` CDN where known | Permanent local cover descriptor cache (`IndexedDB coverCache`, 7d TTL); links back to Open Library editions |
| **Internet Archive API** (`archive.org/advancedsearch.php`, `archive.org/services/img/`) | Digitized texts, public-domain DjVu text retrieval, Project Gutenberg mirror recovery, item thumbnails | Sliding rate guard (`45 req / min`), `AbortSignal` timeout | Permanent PD/OA cover descriptors; explicit public-domain vs controlled-borrow distinction |
| **Google Books API** (`www.googleapis.com/books/v1/volumes`) | Modern metadata (`intitle`, `inauthor`, `subject`, `isbn`), preview availability | Sliding rate guard (`40 req / min`) + `120s` cooldown on `HTTP 429` | Transient memory cache only — thumbnails **never** saved permanently in IndexedDB; explicit attribution preserved |
| **Apple Books / iTunes Search** (`itunes.apple.com/search?media=ebook`) | Commercial ebook pricing, release metadata & `Purchase Available` edition actions | Sliding rate guard (`30 req / min`) | Transient memory cache only — commercial artwork **never** stored permanently in IndexedDB |
| **Gutendex** (`gutendex.com/books/`) | Public-domain search (`?languages=`, `?topic=`) | Sliding rate guard (`30 req / min`) + automatic IA Gutenberg mirror recovery on timeout/failure | Session memory cache + links to Project Gutenberg / Archive mirror editions |
| **Wikisource API** (`{lang}.wikisource.org/w/api.php?origin=*`) | Public-domain full-text resolution across 13 language subdomains | Sliding rate guard (`45 req / min`), native CORS | IndexedDB offline opt-in only for public-domain works |
| **OpenAlex Books** (`api.openalex.org/works?filter=type:book,is_oa:true`) | Peer-reviewed open-access monographs, DOIs & OA URLs | Sliding rate guard (`30 req / min`), `is_oa:true` filter | External verified OA repository / DOI links |
| **Crossref Monographs** (`api.crossref.org/works?filter=type:book,type:monograph`) | Global DOI book bibliographic metadata (`Metadata Only` or CC `Open Access`) | Sliding rate guard (`40 req / min`) | External DOI record links; never falsely marked as readable full text |
| **DOAB** (`directory.doabooks.org/rest/search`) | Directory of Open Access Books (currently `HTTP 403` to unauthenticated browser clients) | Sliding rate guard (`25 req / min`) + `300s` circuit breaker on `403` | External verified OA repository links when accessible; OpenAlex supplies working in-browser OA coverage |
| **Standard Ebooks** (`standardebooks.org/opds/all`) | Proofread CC0/Public Domain EPUB metadata (currently `HTTP 401` Patron auth required) | Sliding rate guard (`20 req / min`) + `300s` circuit breaker on `401` | External verified OPDS edition links when authorized |
| **Wikimedia Commons / Wikipedia API** | Verified PD/CC artwork & author bios | Attribution & licence (`extmetadata`) checked before display | Displays licence & artist attribution inside `#detail-cover-attribution` |
| **DictionaryAPI / Datamuse / MyMemory** | Studio Reader dictionary lookup & optional passage translation | Executed strictly on user tap; never alters original book prose | Explicit external machine-translation notice |

---

## 3. Privacy & Bulk-Scraping Boundaries

- **Zero Bulk Mirrors**: External catalogs are queried incrementally via paginated API requests with `300ms` debounce and `AbortController` cancellation.
- **No Unverified Full-Text Claims**: `HelixCatalog.validateAvailabilitySource()` rejects any external metadata entry lacking a verified readable source, classifying books accurately across 8 states (`Full Book Available`, `Public Domain`, `Open Access`, `Preview Available`, `Borrow Available`, `Purchase Available`, `Metadata Only`, `Personal Import`).
- **Private Imports Stay Local**: User-supplied `.epub`, `.pdf`, `.html`, `.md`, and `.txt` files remain solely inside browser IndexedDB (`HelixReaderV2DB`) and are never transmitted to Firebase or remote servers.
