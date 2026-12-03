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
| **Open Library API** (`openlibrary.org`, `covers.openlibrary.org`) | Federated search (`search.json`), ISBN/OLID covers | Sliding client guard (`<= 55 search req / 5m`, `<= 80 ISBN cover req / 5m`); direct `cover_id` CDN where known | Permanent local cover descriptor cache (`IndexedDB coverCache`, 7d TTL); links back to Open Library editions |
| **Google Books API** (`www.googleapis.com/books/v1/volumes`) | Modern metadata, ISBN lookup, preview availability | Sliding rate guard (`40 req / min`), short projection fields | Transient memory cache only — thumbnails **never** saved permanently in IndexedDB; explicit attribution preserved |
| **Gutendex** (`gutendex.com/books/`) | Multi-language public-domain search (`?languages=`) | Sliding rate guard (`30 req / min`) | Session memory cache + links to Project Gutenberg editions |
| **Wikisource API** (`en.wikisource.org/w/api.php?origin=*`) | Public-domain full-text resolution for search hits & classics | Sliding rate guard (`45 req / min`), native CORS | IndexedDB offline opt-in only for public-domain works |
| **DOAB** (`directory.doabooks.org/rest/search`) | Peer-reviewed open-access academic books | Sliding rate guard (`25 req / min`), optional Experimental Sources flag | External verified OA repository links |
| **Standard Ebooks** (`standardebooks.org/opds/all`) | Proofread CC0/Public Domain EPUB metadata | Sliding rate guard (`20 req / min`) | External verified OPDS edition links (CORS-tolerant fallback) |
| **Wikimedia Commons / Wikipedia API** | Verified PD/CC artwork & author bios | Attribution & licence (`extmetadata`) checked before display | Displays licence & artist attribution inside `#detail-cover-attribution` |
| **DictionaryAPI / Datamuse / MyMemory** | Studio Reader dictionary lookup & optional passage translation | Executed strictly on user tap; never alters original book prose | Explicit external machine-translation notice |

---

## 3. Privacy & Bulk-Scraping Boundaries

- **Zero Bulk Mirrors**: External catalogs are queried incrementally via paginated API requests with `300ms` debounce and `AbortController` cancellation.
- **No Unverified Full-Text Claims**: `HelixCatalog.validateAvailabilitySource()` rejects any external metadata entry lacking a verified readable source, classifying books accurately across 8 states (`Full Book Available`, `Public Domain`, `Open Access`, `Preview Available`, `Borrow Available`, `Purchase Available`, `Metadata Only`, `Personal Import`).
- **Private Imports Stay Local**: User-supplied `.epub`, `.pdf`, `.html`, `.md`, and `.txt` files remain solely inside browser IndexedDB (`HelixReaderV2DB`) and are never transmitted to Firebase or remote servers.
