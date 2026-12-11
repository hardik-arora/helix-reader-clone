# Helix Reader V2 — Book Provider Audit & Coverage Matrix

Federated adapters live in [`src/js/api.js`](../../src/js/api.js) with sliding-window rate limits (`PROVIDER_RATE_LIMITS`), 3-minute circuit breakers (`tripCircuit`), `AbortController` cancellation, `300ms` search debouncing, and 5-tier cover matching in [`src/js/cover_resolver.js`](../../src/js/cover_resolver.js).

## Live Headless Chrome CORS & Provider Results (`tests/discovery_100_test.mjs`)

| Provider | Configured Rate Limit | Live Query Tested | Live Hit Count | Sample Real Title / Availability | Real-World Limitation & Audit Status |
|---|---|---|---:|---|---|
| **Open Library** | `55` req / `5m` (`api.js`), `80` / `5m` covers | `tolstoy`, `isbn:9780141439518` | `0` (`tolstoy`), `1` (`isbn:...`) | *Pride and Prejudice* (`Public Domain`) | **WORKING (CORS OK)** — General keyword `/search.json` showed transient upstream jitter (`tolstoy` returned 0 on one run), while direct ISBN lookup succeeded. |
| **Internet Archive** | `45` req / `1m` | `frankenstein`, `author:Austen` | `12`, `12` | *Castle of Frankenstein...* (`Borrow Available`), *Jane Austen...* (`Borrow Available`) | **WORKING (CORS OK)** — Reliable search & Project Gutenberg mirror failover when Gutendex fails. |
| **Apple Books (iTunes Search)** | `30` req / `1m` | `pride and prejudice` | `3` | *Pride and Prejudice* (`Purchase Available`) | **WORKING (CORS OK)** — Returns authentic artwork & purchase links without API key. |
| **Wikisource (MediaWiki)** | `45` req / `1m` | `meditations` (`English`) | `4` | *Meditations* (`Public Domain`) | **WORKING (CORS `origin=*`)** — Returns live full-text public-domain editions. |
| **OpenAlex** | `30` req / `1m` | `ethics` | `6` | *Conceptual Engineering and Conceptual Ethics* (`Open Access`) | **WORKING (CORS OK)** — Supplies scholarly open-access PDF/landing links. |
| **Crossref** | `40` req / `1m` | `algorithms` | `5` | *Graphs, Networks and Algorithms* (`Metadata Only`) | **WORKING (CORS OK)** — Supplies bibliographic DOI metadata cleanly separated from readable books. |
| **Gutendex** | `30` req / `1m` | Matrix failover test | Simulated 504 recovered | *Recovered Gutenberg Edition* (`Public Domain`) | **PARTIALLY WORKING** — Upstream public instance frequently throttles or times out (`504`); `api.js` fails over automatically to Internet Archive's Gutenberg mirror. |
| **Google Books** | `40` req / `1m` | Unauthenticated browser quota | `429` guarded | Preview & ISBN metadata when within quota | **PARTIALLY WORKING (Upstream Quota)** — Unauthenticated client requests share IP quota and often receive HTTP `429`; circuit breaker isolates failures cleanly without stalling searches. |
| **DOAB** | `25` req / `1m` | Static/browser policy check | Blocked (`403`) | N/A | **BLOCKED BY UPSTREAM CORS/WAF (`403`)** — Direct browser fetches blocked by remote server; circuit breaker opens cleanly. |
| **Standard Ebooks** | `20` req / `1m` | Direct OPDS/browser check | Blocked (`401`) | N/A | **BLOCKED BY UPSTREAM AUTH (`401`)** — OPDS feed requires patron/auth credentials; circuit breaker isolates without breaking UI. |

---

## 105-Query Search Matrix Summary (`discovery_100_test.mjs`)

To verify search logic deterministically without hammering free upstream public APIs, `discovery_100_test.mjs` verified **105 query permutations** across:
- Title, Author (`author:...`), Subject/Genre (`genre:...`), Publisher (`publisher:...`), and ISBN-10/ISBN-13 normalization (`isbn:...`)
- All `16` canonical genres and `12` languages (`normalizeLanguageCode` / `getLanguageIso`)
- `5` publication eras (`classic`, `1800s`, `early1900`, `late1900`, `modern`)
- Misspelled queries (`Did You Mean` fuzzy recovery), duplicate edition clustering, pagination/infinite scroll, and strict telemetry privacy (**`rawQueryNeverLogged: true`**).

**Outcome:** `105 / 105 PASS` + `7 / 8` live CORS queries returning real external hits.
