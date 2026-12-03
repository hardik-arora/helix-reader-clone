# Helix Reader V2 — Book Providers, Catalogue Scale & Licensing Audit

## 1. Investigation of Original "158 Million+" Claim (`8c4bc51`)

In the original repository (`8c4bc51:index.html` lines `3495`, `3500`, `6815`, and `README.md`), the UI displayed:
> *"Combined global registry indexing 158,000,000+ digitized books"* and *"Search ... 158 Million Open Library catalog"*

**Audit Conclusion**: That `158,000,000+` figure was a static string referencing broad historical estimates of total external bibliographic editions/records across Open Library, Internet Archive, and Google Books combined — **not** distinct unique readable full-text titles stored locally in the app. Displaying a static marketing count without distinguishing editions, metadata-only records, borrows, and readable texts is misleading.

**Honest Behaviour in Helix Reader V2**:
- The local workspace catalog holds **`67` curated works** spanning **all `16` categories**, including **`40` complete pre-verified public-domain JSON bundles** (`data/books/*.json`) derived from Project Gutenberg & Wikisource.
- Global searches dynamically query federated provider endpoints and display **live provider-reported totals** (`numFound` from Open Library, `totalItems` from Google Books, `count` from Gutendex, `totalhits` from Wikisource, `numberOfItems` from DOAB) clearly labeled as external metadata/edition hits alongside each provider's actual access model.

---

## 2. Federated Provider Adapters (`src/js/api.js`)

| Provider | Query Scope | Live Count Field | Default Access Classification | Legal / Rate-Limit / Cache Compliance |
| :--- | :--- | :--- | :--- | :--- |
| **Open Library** (`openlibrary.org/search.json`) | Global bibliographic works, editions, ISBN-10/13, publishers, languages, subjects | `docs` + `numFound` | `Borrow Available`, `Public Domain` (`public_scan_b` + `ia`), or `Metadata Only` | `AbortSignal` timeout, JSON fields projection, sliding-window rate guard (`<= 55 req / 5 min`), ISBN auto-routing, source link to Open Library / Archive |
| **Google Books API** (`www.googleapis.com/books/v1/volumes`) | Modern & classic trade editions, ISBNs, publishers, categories, descriptions | `items` + `totalItems` | `Preview Available`, `Purchase Available`, or `Metadata Only` | Unauthenticated public volume metadata projection only; rate-limited (`40 req/min`); thumbnails **never** stored permanently in IndexedDB; explicit attribution preserved |
| **Gutendex / Project Gutenberg** (`gutendex.com/books/`) | Public-domain classics in EPUB, plain text, HTML across languages (`?languages=`) | `results` + `count` | `Full Book Available` / `Public Domain` | Direct static/mirror links (`gutenberg.org`); rate-limited (`30 req/min`); core classics pre-bundled into verified `data/books/*.json` |
| **Wikisource** (`en.wikisource.org/w/api.php?origin=*`) | Public-domain literary works, essays, historical translations | `query.search` + `totalhits` | `Full Book Available` / `Public Domain` | Native CORS (`origin=*`) JSON API (`45 req/min`), clean article & subchapter parsing into in-app chapters |
| **Directory of Open Access Books (DOAB)** (`directory.doabooks.org/rest/search`) | Peer-reviewed open-access academic monographs & edited volumes | `records` / `numberOfItems` | `Open Access` (external verified repository link) | Official public REST metadata endpoint (`25 req/min`); respects Creative Commons licence notice per volume |
| **Standard Ebooks** (`standardebooks.org/opds/all?query=`) | Carefully formatted, proofread CC0/Public Domain EPUBs | OPDS Atom `<entry>` stream | `Open Access` / `Public Domain` | Official OPDS catalog query (`20 req/min`); graceful CORS degradation; links directly to verified Standard Ebooks edition pages |
| **Personal Importer** (IndexedDB) | User-supplied DRM-free `.epub`, `.pdf`, `.html`, `.txt`, `.md` | Local IndexedDB count | `Personal Import` | Processed 100% client-side with magic-byte + zip-bomb checks; private on device |

---

## 2b. Search Engine Architecture, Deduplication & Content Verification

- **No Bulk Repository Mirroring**: Never downloads bulk datasets into the browser or repository; fetches paginated slices on demand with `AbortController` cancellation on rapid typing (`300ms` debounce).
- **Edition Clustering (`editions[]`) & Switcher**: Matching records across Open Library, Gutendex, Google Books, Wikisource, Standard Ebooks, and DOAB cluster by ISBN and normalized `(title, author)` instead of cluttering search results with duplicate cards, while exposing an interactive edition selector on Book Details.
- **Content Source Validation**: Records claiming `Full Book Available` are strictly checked via `HelixCatalog.validateAvailabilitySource()` (`verifiedComplete`, `bundledChapters > 0`, `gutenbergId`, `wikisourceTitle`, `archiveId`, or local import `chapters`) before marking full text readable; unverified records downgrade cleanly to `Borrow Available`, `Preview Available`, or `Metadata Only`.

---

## 3. Book Availability Classification

Every result across Browse, Discover, Search Suggestions, and Book Details carries an explicit availability classification:

1. **`Full Book Available`** — Complete text opens directly inside Helix Studio Reader (`data/books/*.json`, live Wikisource/Archive, or IndexedDB offline copy).
2. **`Public Domain`** — Public-domain edition with jurisdiction note (`copyrightScope`: e.g., Worldwide vs pre-1928 United States).
3. **`Open Access`** — Openly licensed book (such as DOAB CC-licensed academic monographs or open-access editions).
4. **`Preview Available`** — In-copyright edition displaying authorised publisher synopsis/opening preview metadata + external preview link (offline download & passage copy disabled).
5. **`Borrow Available`** — In-copyright title available for controlled lending via Open Library / Internet Archive external reader.
6. **`Purchase Available`** — Commercial external lookup links (`View / Acquire Edition`) without unauthorized full text.
7. **`Metadata Only`** — Bibliographic catalog entry with ISBN/publication details.
8. **`Personal Import`** — Private user-imported file stored locally in IndexedDB (`HelixReaderV2DB`).
