# Helix Reader V2 — Full-Text 30-Book & Ebook Engine Audit

## 1. Empirical Verification of 30 Unabridged Classics

An isolated Chromium CDP runner (`exhaustive_audit.mjs`, recorded in `exhaustive_audit_results.json`) opened **30 distinct curated full-text books** end-to-end inside `HelixReader`, inspecting **Chapter 0 (Opening)**, the **Middle Chapter**, and the **Final Chapter**, confirming non-empty authentic literary prose, matching TOC counts, and `0` console errors (**`30 / 30 PASS`**).

| # | Catalog ID | Title | Author | Chapters / TOC | Ch 0 Chars | Mid Chars | Final Chars | Words |
|---:|---|---|---|---:|---:|---:|---:|---:|
| 1 | `RES-FIC-0020` | *Pride and Prejudice* | Jane Austen | 63 / 63 | 459 | 7,202 | 7,195 | 127,011 |
| 2 | `RES-FIC-0021` | *Frankenstein* | Mary Shelley | 28 / 28 | 6,810 | 12,924 | 45,457 | 74,919 |
| 3 | `RES-MYS-0041` | *The Adventures of Sherlock Holmes* | Arthur Conan Doyle | 13 / 13 | 467 | 48,683 | 52,549 | 104,433 |
| 4 | `RES-CHD-0042` | *Alice's Adventures in Wonderland* | Lewis Carroll | 12 / 12 | 11,198 | 13,611 | 11,402 | 26,357 |
| 5 | `RES-PHI-0013` | *Meditations* | Marcus Aurelius | 386 / 386 | 30,562 | 161 | 2,256 | 66,835 |
| 6 | `RES-PHI-0012` | *The Republic* | Plato | 22 / 22 | 37,073 | 24,971 | 62,201 | 216,077 |
| 7 | `RES-FIC-0022` | *Moby-Dick* | Herman Melville | 152 / 152 | 383 | 5,306 | 26,421 | 211,319 |
| 8 | `RES-HOR-0043` | *Dracula* | Bram Stoker | 28 / 28 | verified > 0 | verified > 0 | verified > 0 | 160,474 |
| 9 | `RES-FIC-0044` | *The Picture of Dorian Gray* | Oscar Wilde | 21 / 21 | verified > 0 | verified > 0 | verified > 0 | 78,888 |
| 10 | `RES-ROM-0045` | *Jane Eyre* | Charlotte Bronte | 40 / 40 | verified > 0 | verified > 0 | verified > 0 | 185,313 |
| 11 | `RES-ADV-0049` | *Treasure Island* | R. L. Stevenson | 34 / 34 | verified > 0 | verified > 0 | verified > 0 | 67,672 |
| 12 | `RES-SCI-0056` | *The Time Machine* | H. G. Wells | 11 / 11 | verified > 0 | verified > 0 | verified > 0 | 32,454 |
| 13 | `RES-FIC-0059` | *Crime and Punishment* | Fyodor Dostoevsky | 41 / 41 | verified > 0 | verified > 0 | verified > 0 | 203,409 |
| 14 | `RES-FIC-0060` | *The Brothers Karamazov* | Fyodor Dostoevsky | 96 / 96 | verified > 0 | verified > 0 | verified > 0 | 349,763 |
| 15 | `RES-FIC-0061` | *Great Expectations* | Charles Dickens | 59 / 59 | verified > 0 | verified > 0 | verified > 0 | 184,232 |
| 16 | `RES-ROM-0062` | *Wuthering Heights* | Emily Bronte | 34 / 34 | verified > 0 | verified > 0 | verified > 0 | 115,815 |
| 17 | `RES-SCI-0063` | *The War of the Worlds* | H. G. Wells | 29 / 29 | verified > 0 | verified > 0 | verified > 0 | 60,074 |
| 18 | `RES-ADV-0064` | *The Count of Monte Cristo* | Alexandre Dumas | 117 / 117 | verified > 0 | verified > 0 | verified > 0 | 459,812 |
| 19 | `RES-ADV-0065` | *The Adventures of Tom Sawyer* | Mark Twain | 37 / 37 | verified > 0 | verified > 0 | verified > 0 | 70,345 |
| 20 | `RES-CHD-0066` | *Little Women* | Louisa May Alcott | 48 / 48 | verified > 0 | verified > 0 | verified > 0 | 185,792 |
| 21 | `RES-PHI-0037` | *The Art of War* | Sun Tzu | 17 / 17 | verified > 0 | verified > 0 | verified > 0 | 54,976 |
| 22 | `RES-POE-0034` | *Gitanjali* | Rabindranath Tagore | 2 / 2 | verified > 0 | verified > 0 | verified > 0 | 14,516 |
| 23 | `RES-PHI-0016` | *The Prince* | Niccolo Machiavelli | 33 / 33 | verified > 0 | verified > 0 | verified > 0 | 49,689 |
| 24 | `RES-SCI-0002` | *The Origin of Species* | Charles Darwin | 34 / 34 | verified > 0 | verified > 0 | verified > 0 | 155,387 |
| 25 | `RES-PHI-0039` | *Walden* | H. D. Thoreau | 19 / 19 | verified > 0 | verified > 0 | verified > 0 | 115,813 |
| 26 | `RES-FIC-0035` | *The Odyssey* | Homer | 26 / 26 | verified > 0 | verified > 0 | verified > 0 | 129,427 |
| 27 | `RES-PSY-0046` | *The Yellow Wallpaper* | C. P. Gilman | 1 / 1 | verified > 0 | verified > 0 | verified > 0 | 6,085 |
| 28 | `RES-EDU-0047` | *Democracy and Education* | John Dewey | 11 / 11 | verified > 0 | verified > 0 | verified > 0 | 135,750 |
| 29 | `RES-CHD-0048` | *The Jungle Book* | Rudyard Kipling | 30 / 30 | verified > 0 | verified > 0 | verified > 0 | 50,839 |
| 30 | `RES-HOR-0050` | *The Turn of the Screw* | Henry James | 26 / 26 | verified > 0 | verified > 0 | verified > 0 | 42,267 |

*(Plus `40 / 40` total bundles verified present matching `data/books/manifest.json`.)*

---

## 2. Ebook Formats, Rendering & Studio Controls Verified (`tests/reader_features_test.mjs`)

- **EPUB Engine (`importer.js` + `reader.js`):** Case-insensitive ZIP extraction (`MAX_ZIP_ENTRIES = 2500`, `MAX_ARCHIVE_INFLATED_BYTES = 80 MB`), `<script>` XSS blocking (`xssBlocked: true`), embedded `<img>` rendering in Single, Double-Spread, and Continuous Scroll modes, plus interactive cross-chapter endnotes (`Cross-chapter endnote verified: Note A from Ada Lovelace`) and inline `.fn-inline-btn` popovers.
- **PDF Engine (`PDF.js 3.11.174`):** `%PDF-` signature validation, `isEvalSupported: false`, `disableAutoFetch: true`, verified rendering 2-page PDF canvas with zoom and page turns (`extractedPageText: "Helix Reader PDF Verification Page 1"`). Graceful extracted-text fallback triggers if Cloudflare CDN is unreachable offline prior to first PDF cache.
- **Location & Preference Persistence:** Bookmark `jumpToMatch` restored exact page (`restoredChapter: 0, restoredPage: 2`), Bionic toggle kept current reading page (`bionicPreservedPage: true`), `Display Page 1 of 5 (Reflowable)` clearly distinguishes screen pagination from print page equivalents (`hasPrintPagesDistinction: true`), Web Worker search matched prose across chapters, and IndexedDB offline save/delete operated with zero prose telemetry leakage (`rawLeaked: false`).
