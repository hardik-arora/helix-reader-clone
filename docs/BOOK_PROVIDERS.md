# Helix Reader V2 — Book Providers, Catalogue Scale & Licensing Audit

## 1. Investigation of Original "158 Million+" Claim (`8c4bc51`)

In the original repository (`8c4bc51:index.html` lines `3495`, `3500`, `6815`, and original `README.md`), the UI displayed:
> *"Combined global registry indexing 158,000,000+ digitized books"* and *"Search ... 158 Million Open Library catalog"*

**Audit Conclusion**:
- That `158,000,000+` figure was a **static marketing string** referencing broad historical combined bibliographic volume estimates across external indexes (Open Library works/editions, Internet Archive texts, and Google Books metadata). It did **not** represent 158 million unique readable full-text ebooks stored inside the repository or browser.
- **Honest Representation in Helix Reader V2**:
  - Locally bundled corpus: **`67` curated books** across **all `16` genres**, including **`40` complete unabridged public-domain JSON bundles** (`data/books/RES-*.json`) loaded on demand.
  - External federated discovery: Queries live paginated APIs and reports **real provider-returned totals** per query (e.g., `numFound`, `totalItems`, `count`, `totalhits`, `meta.count`, `total-results`, `resultCount`) cleanly distinguishing unique works, clustered `editions[]`, bibliographic metadata records, borrowable volumes, purchasable commercial editions, and verified full-text books.

---

## 2. Live Provider Empirical Audit & Access Limitations

Direct browser CORS/CSP and HTTP verification (`tests/discovery_100_test.mjs`) established the current status of every integrated provider:

| Provider | Endpoint & Query Support | CORS / Auth Reality (Verified) | Default Access Classification | Rate Guard & Failure Recovery |
| :--- | :--- | :--- | :--- | :--- |
| **Open Library** | `openlibrary.org/search.json` (`q`, `title`, `author`, `subject`, `isbn`, `publisher`, `language`, `first_publish_year`) | **`200 OK` · `ACAO: *`** (Public CORS) | `Full Book Available` / `Public Domain` (`public_scan_b` + `ia`), `Borrow Available` (`ia` scan), or `Metadata Only` (bibliographic record without `ia`) | `<= 55 req / 5 min`, `AbortController`, ISBN routing |
| **Internet Archive** | `archive.org/advancedsearch.php` (`title`, `creator`, `subject`, `isbn`, `publisher`, `language`, `year`) | **`200 OK` · `ACAO: *`** (Public CORS) | `Public Domain` (PD license/pre-1928), `Open Access` (CC license), or `Borrow Available` | `<= 45 req / min`, provides item thumbnails (`archive.org/services/img/<id>`) & full DjVu TXT resolution |
| **Wikisource** | `{lang}.wikisource.org/w/api.php?origin=*` (13 language subdomains: `en`, `fr`, `es`, `de`, `it`, `pt`, `ru`, `ar`, `zh`, `ja`, `hi`, `la`, `el`) | **`200 OK` · `ACAO: *`** (Native CORS) | `Public Domain` / `Full Book Available` | `<= 45 req / min`, multi-chapter in-app reader & offline download |
| **OpenAlex (OA Books)** | `api.openalex.org/works?filter=type:book,is_oa:true` (year, language filters) | **`200 OK` · `ACAO: *`** (Public CORS; shared anonymous IP budget notice) | `Open Access` (`openAccessUrl` / DOI) | `<= 30 req / min`, direct peer-reviewed OA repository links |
| **Crossref Monographs** | `api.crossref.org/works?filter=type:book,type:monograph` (`query.title`, `query.author`, `from-pub-date`, `until-pub-date`) | **`200 OK` · `ACAO: *`** (Public CORS) | `Open Access` (when CC license URL present) or `Metadata Only` (`DOI` record) | `<= 40 req / min`, academic bibliographic metadata |
| **Apple Books (iTunes Search)** | `itunes.apple.com/search?media=ebook` (`term`, `titleTerm`, `authorTerm`, pagination offset) | **`200 OK` · `ACAO: *`** (Public CORS) | `Purchase Available` (`formattedPrice` + store URL) | `<= 30 req / min`; artwork kept session-only (not persisted to IndexedDB) |
| **Gutendex / Project Gutenberg** | `gutendex.com/books/` (`search`, `topic`, `languages`, `page`) | Public API, but frequently throttled / slow (`>12s` timeout observed) | `Full Book Available` / `Public Domain` | `<= 30 req / min` + **Automatic Failure Recovery** via Internet Archive Gutenberg collection (`collection:gutenberg`) |
| **Google Books API** | `www.googleapis.com/books/v1/volumes` (`intitle`, `inauthor`, `subject`, `isbn`, `inpublisher`, `langRestrict`, `startIndex`) | Public CORS, though shared anonymous IP quota may return **`429 Quota exceeded`** | `Preview Available` or `Purchase Available` | `<= 40 req / min` + circuit breaker cooldown (`120s` on `429`), Apple Books purchase companion, thumbnails **never** cached permanently |
| **DOAB** | `directory.doabooks.org/rest/search` | Currently returns **`403`** ("Your address is not allowed to access this API") to public unauthenticated clients; OAI-PMH lacks `ACAO` CORS headers | `Open Access` (when accessible) | Circuit breaker (`300s` cooldown on `403`); OpenAlex OA Books supplies working in-browser OA book discovery alongside DOAB |
| **Standard Ebooks** | `standardebooks.org/opds/all` | OPDS feed currently returns **`401`** (requires Patrons Circle credentials); Atom RSS lacks `ACAO` CORS headers | `Open Access` / `Public Domain` (when accessible) | Circuit breaker (`300s` cooldown on `401`) |
| **Personal Importer** | Client-side IndexedDB (`HelixReaderV2DB`) | 100% Local | `Personal Import` | Encrypted/private to browser; ZIP-bomb & PDF signature validated |

---

## 3. Search Engine Architecture & 8-State Availability Clarity

- **Zero Bulk Mirroring**: All remote registries fetch bounded paginated slices (`page=1..N`) with `300ms` input debounce, `AbortController` request cancellation, session cache, and progressive partial rendering.
- **Edition Clustering (`editions[]`) & Switcher**: Duplicate records across Open Library, Internet Archive, Gutendex, Google Books, Apple Books, Wikisource, OpenAlex, and Crossref merge cleanly into a single card by normalized ISBN and `(title, author)` while letting readers switch editions on Book Details (`#detail-edition-select`).
- **8-State Availability Validation**: `HelixCatalog.validateAvailabilitySource()` and `getAvailabilityLabel()` strictly enforce honest labels and working actions across all 8 states:
  1. `Full Book Available` -> Opens full verified text in Helix Studio Reader + Save Offline.
  2. `Public Domain` -> Opens public-domain text in-app (Wikisource / Internet Archive / Gutenberg) + source links.
  3. `Open Access` -> Direct verified CC/OA repository link (`↗ Read Open Access`) + overview.
  4. `Preview Available` -> Authorised synopsis/preview reader + external Google Books / preview link.
  5. `Borrow Available` -> Direct Open Library / Internet Archive controlled-lending borrow action (`↗ Borrow Edition`).
  6. `Purchase Available` -> Direct external store purchase link (`↗ Purchase Edition`) with price display where provided.
  7. `Metadata Only` -> External DOI / catalog record inspection link (`↗ Inspect Catalog Record`); never falsely labeled as readable full book or preview.
  8. `Personal Import` -> Private local file reader from IndexedDB.
