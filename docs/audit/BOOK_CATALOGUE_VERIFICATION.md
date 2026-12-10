# Helix Reader V2 — Book Catalogue & 158 Million+ Claim Verification

## 1. Final Determination on the "158 Million+ Books" Claim

- **Original Baseline (`8c4bc51` & read-only `helix-reader`):** **MISLEADING / UNSUPPORTED MARKETING CLAIM.**
  - Inspection of initial commit `8c4bc51:index.html` (`lines 3495, 3500, 6815`) and the live read-only upstream page revealed static copy claiming *"Combined global registry indexing 158,000,000+ digitized books"*.
  - Under the hood, that version called `seedProceduralCatalog()`, generating `14,982` repetitive synthetic records cycling a tiny cover array with placeholder template descriptions (*"A scholarly edition compiled to explore..."*), plus a single-provider `fetchGlobalSearch()` call capped at `maxResults=15` against Google Books. Neither 158 million unique works nor full-text reading existed.
- **Current `helix-v2` Implementation:** **CORRECTED TO HONEST, VERIFIABLE METRICS.**
  - Helix Reader V2 removes fabricated `"158,000,000+"` badges from the UI and explicitly distinguishes curated local titles from live external API discovery.

---

## 2. Verified Catalogue Composition (`helix-v2`)

Direct file inspection (`data/public_domain_catalog.json`, `data/books/manifest.json`, `books.json`, `digital_library_starter.csv`) and runtime DOM verification (`HelixApp.masterBooks`) establish:

| Metric Category | Exact Observed Count | Explanation |
|---|---:|---|
| **Curated Local Catalogue (`HelixApp.masterBooks`)** | **`67` unique titles** | Deduplicated union across `data/public_domain_catalog.json` (`40`), `books.json` (`40`), and `digital_library_starter.csv` (`40` rows) spanning all `16` supported genres. |
| **Pre-Bundled Offline Complete Texts (`data/books/*.json`)** | **`40` complete unabridged books** | Verbatim matched against `data/books/manifest.json` (`verifiedCount: 40`), ingested cleanly from public-domain sources (`gutenberg.pglaf.org`). |
| **Federated External Discovery Reach** | **Paginated remote APIs (millions of external records)** | Live paginated queries against Open Library (`numFound`), Internet Archive, Wikisource, OpenAlex, Crossref, and Apple Books are fetched on demand — **never mirrored locally** and never falsely added together as unique readable books. |
| **Personal Imported Books** | **User-owned (`IndexedDB`)** | Unlimited within browser storage quota for `.epub`, `.pdf`, `.txt`, `.html`, `.md` files imported locally by the user. |

---

## 3. Clear 8-State Book Access Model

Every catalog record and search result normalizes through [`validateAvailabilitySource()`](../../src/js/catalog.js) so metadata-only results can never spoof full-text access:

1. **Full Book Available:** Verified bundled JSON chapters (`40` classics) ready immediately in Studio Reader.
2. **Public Domain:** Verified external/open full text (e.g., Open Library IA public scan or Wikisource full edition).
3. **Open Access:** Legally open-access scholarly works (OpenAlex / DOAB where reachable) linking cleanly to PDF/HTML reader or overview.
4. **Preview Available:** Copyrighted titles displaying publisher snippet/metadata + official Google/Apple preview links.
5. **Borrow Available:** Controlled digital lending options linked legally to Internet Archive / Open Library borrow pages (checked empirically on `Beyond Good and Evil` / `RES-PHI-0014`).
6. **Purchase Available:** Commercial listings linked to Apple Books / Google Play / bookstores (never falsely labeled free full text).
7. **Metadata Only:** Bibliographic citations (e.g., Crossref DOI records without open full text) displaying publication metadata & citation tools.
8. **Personal Import:** Private `.epub`/`.pdf`/`.txt` ebooks stored strictly in browser IndexedDB (never uploaded to cloud servers).
