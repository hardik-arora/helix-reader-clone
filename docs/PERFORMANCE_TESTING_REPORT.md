# Helix Reader V3 — Evidence-Based Performance, Visual Regression, Security & CI Report

> **Target Branch:** `helix-v3-premium` (`hardik-arora/helix-reader-clone`)  
> **Clone Firebase Project:** `helix-reader-v2` (free Spark plan — zero changes to upstream `hardik-arora/helix-reader` or `helix-reader-8dba9`)  
> **Audit Harness:** [`tests/perf_audit_runner.mjs`](../tests/perf_audit_runner.mjs) (Chromium Headless + Chrome DevTools Protocol `Performance.getMetrics` + `PerformanceObserver` Web Vitals)  
> **Generated:** 2026-12-11 (`task-6365` post-optimization capture)

---

## 1. Executive Summary & Tooling Verification

All performance measurements, 7-viewport visual checks, security tests, and browser smoke gates below were executed directly against a local HTTP server serving `/helix-reader-clone/` — **zero Lighthouse scores or synthetic metrics were invented**.

| Tool / Integration | Status | Role in This Audit |
|---|---|---|
| **Playwright (`1.66.0`) + Chromium CDP** | **WORKING** | Measured FCP, LCP, CLS (`clsSources`), TBT, `longtask`, JS Heap (`jsHeapUsedMB`), layout/recalc counts, workflow latencies, offline/failure specs, and 7-viewport screenshots. |
| **Python 3.14.5 (`verify_flow.py`)** | **WORKING** | Catalog CSV/JSON schema integrity & reading support unit checks (`5/5`). |
| **Firebase CLI (`helix-reader-v2`) & Rules Runner** | **WORKING** | Verified RBAC rule simulation ([`tests/firebase_rules_test.mjs`](../tests/firebase_rules_test.mjs)) + live 3-context auth/RTDB/Firestore isolation ([`tests/security_contexts_test.mjs`](../tests/security_contexts_test.mjs)). |
| **`npm audit` (`package.json`)** | **WORKING** | Audited installed dependencies (`0` vulnerabilities across `info`/`low`/`moderate`/`high`/`critical`). |
| **GitHub Actions (`.github/workflows/ci-quality.yml`)** | **CONFIGURED** | Minimal-permission CI pipeline (`contents: read`) gating JS syntax, JSON validation, RBAC rules, Python checks, static `_site` assembly, and Playwright smoke tests. |
| **Chrome DevTools MCP (`lighthouse_audit`)** | **LIMITED / DEGRADED** | MCP wrapper session returned `No page found` after initial target calls; bypassed via direct Playwright Chromium CDP instrumentation instead of claiming Lighthouse scores. |
| **Firebase Local Emulator Suite** | **BLOCKED LOCALLY** | `java -version` returned `Unable to locate a Java Runtime`; mitigated via static rule assertions ([`tests/firebase_rules_test.mjs`](../tests/firebase_rules_test.mjs)) and live non-destructive 3-context verification against `helix-reader-v2`. |

---

## 2. Core Web Vitals & CDP Metrics (Before -> After Optimization)

Measured via [`tests/perf_audit_runner.mjs`](../tests/perf_audit_runner.mjs) (`Desktop 1440×900` at 1× CPU, and `Mobile 375×812` at 4× CPU throttling).

### 2.1 Desktop (`1440×900`, `cpuSlowdown: 1`)

| Metric | Baseline (Before) | Post-Optimization (After, `task-6365`) | Delta / Outcome |
|---|---:|---:|---|
| **DOMContentLoaded (`dclMs`)** | `222 ms` | **`75 ms`** | **-66.2%** (non-blocking stylesheet load) |
| **First Contentful Paint (`fcpMs`)** | `228 ms` | **`80 ms`** | **-64.9%** |
| **Largest Contentful Paint (`lcpMs`)** | `288 ms` (`h1.v3-hero-headline`) | **`156 ms`** (`h1.v3-hero-headline`) | **-45.8%** |
| **Cumulative Layout Shift (`cls`)** | `0.1254` (Needs Improvement) | **`0.0286`** (**Good < 0.1**) | **-77.2%** |
| **Total Blocking Time (`tbtMs`)** | `0 ms` (`0` long tasks) | **`0 ms`** (`0` long tasks) | Preserved `0 ms` |
| **Google Fonts Initial CSS (Decoded)** | `56,845 B` | **`20,092 B`** (`1,137 B` wire) | **-64.7%** |
| **Initial JS Payload (24 files)** | `~866 KB` | `866,299 B` (deferred reader fonts) | Unbundled static ES/classic scripts |
| **Broken Home Covers (`naturalWidth===0`)** | `2` (`Frederick Douglass`, `Murasaki Shikibu`) | **`0` (`[]`)** (`125` visible imgs) | **100% resolved** |
| **Small Interactive Elements (`< 32px`)** | `281` | **`135`** | **-52.0%** |
| **JS Heap Used (`jsHeapUsedMB`)** | `5.64 MB` | **`5.60 MB`** | Low memory footprint (`2588` DOM nodes) |
| **Uncaught `consoleErrors` / `pageErrors` / `failedRequests`** | `0` / `0` / Live CDN reset | **`0` / `0` / `0`** | Clean (`0` failures) |

### 2.2 Mobile (`375×812`, `cpuSlowdown: 4`)

| Metric | Baseline (Before) | Post-Optimization (After, `task-6365`) | Delta / Outcome |
|---|---:|---:|---|
| **DOMContentLoaded (`dclMs`)** | `263 ms` | **`36 ms`** | **-86.3%** |
| **First Contentful Paint (`fcpMs`)** | `260 ms` | **`92 ms`** | **-64.6%** |
| **Largest Contentful Paint (`lcpMs`)** | `496 ms` (`p.welcome-sub`) | **`268 ms`** (`p.welcome-sub`) | **-46.0%** |
| **Cumulative Layout Shift (`cls`)** | `0.0328` | **`0.0273`** (**Good < 0.1**) | **-16.8%** (sub-`0.03`) |
| **Total Blocking Time (`tbtMs`)** | `71 ms` (`1` long task) | **`57 ms`** (`1` long task) | **-19.7%** |
| **Broken Home Covers (`naturalWidth===0`)** | `2` | **`0` (`[]`)** (`125` visible imgs) | **100% resolved** |
| **Small Interactive Elements (`< 32px`)** | `275` | **`139`** | **-49.5%** |
| **JS Heap Used (`jsHeapUsedMB`)** | `5.19 MB` | **`5.61 MB`** | `53` layouts, `116` style recalcs |
| **Uncaught `consoleErrors` / `pageErrors` / `failedRequests`** | `0` / `0` / CDN noise | **`0` / `0` / `0`** | Clean (`0` failures) |

> **Honest Note on Total Load Time (`loadMs` / `bootWallMs`):** Because headless tests fetch live public-domain covers from external Open Library / Internet Archive CDNs during initial page load, full network `loadMs` stays around `3.42 s` (`4.26 s` wall) on desktop and `4.19 s` (`5.04 s` wall) on throttled mobile-4x, while **user-perceived First Contentful Paint and LCP improved significantly** (`80 ms` FCP / `156 ms` LCP desktop; `92 ms` FCP / `268 ms` LCP mobile-4x) and all below-the-fold carousel covers load lazily without blocking interaction.

---

## 3. Feature & Workflow Interaction Latencies (`task-6365`)

Measured via desktop Playwright user clicks / script timings in [`tests/perf_audit_runner.mjs`](../tests/perf_audit_runner.mjs):

| Workflow | Measured Duration | Target / Notes |
|---|---:|---|
| **Cold Search Execution (`searchColdMs`)** | **`78 ms`** | Improved from `82 ms` baseline |
| **Warm Cached Search (`searchWarmMs`)** | **`4 ms`** | In-memory query cache hit |
| **Studio Reader Initialization (`readerOpenMs`)** | **`27 ms`** | Unabridged JSON book + lazy reader font injection |
| **Helix Universe Knowledge Graph (`universeRenderMs`)** | **`61 ms`** | HiDPI Canvas + metadata nodes |
| **Knowledge Vault Render (`vaultRenderMs`)** | **`30 ms`** | PKM index + visual vault canvas |
| **Reading Passport Map (`passportRenderMs`)** | **`36 ms`** | 22-pin SVG world literature atlas |
| **Reading Wrapped Summary (`wrappedRenderMs`)** | **`29 ms`** | Live activity rollup & Canvas poster readiness |
| **Smart Bookshelf Overview (`bookshelfRenderMs`)** | **`37 ms`** | 6 bookshelf tiers + custom collections + drag targets |

---

## 4. Optimizations Implemented & Defects Resolved

### 4.1 Optimizations Applied
1. **Non-Blocking Split Font Loading (`index.html`, `src/js/reader.js`):**
   - Added `<link rel="preconnect" href="https://covers.openlibrary.org" crossorigin />`.
   - Split initial critical fonts (`Cormorant Garamond`, `JetBrains Mono`, `Plus Jakarta Sans`, CSS decoded size reduced `-64.7%` from `56,845 B` to `20,092 B`) and switched the `<link>` to non-blocking `media="print" onload="this.media='all'"` + `<noscript>`.
   - Lazy-injected Studio Reader-specific fonts (`Atkinson Hyperlegible`, `EB Garamond`, `Inter`, `Lora`) on book open inside `applyReaderPreferences` (`src/js/reader.js`).
2. **Metric-Adjusted Fallback `@font-face` & Layout Containment (`src/css/themes.css`, `src/css/styles.css`):**
   - Added `'Cormorant Fallback'` (`size-adjust: 94%`) and `'Plus Jakarta Fallback'` (`size-adjust: 101%`) to prevent webfont swap height jumps.
   - Reserved `min-height` containers on `.v3-editorial-hero`, `.v3-hero-stage`, `.home-top-grid`, `.shelf-row` (`contain: layout style`), `.sidebar-item` (`40px`), `.welcome-sub`, and `.v3-hero-copy`.
3. **Optimistic Guest Navigation Transition (`src/js/auth.js`):**
   - Removed blocking `await HelixFirebase.signInAsGuest()` before switching `#auth-page` -> `#home-page` inside `continueAsGuest()`, preventing `>500 ms` async delay after user tap (eliminating Chrome's post-input `0.1241` CLS spike while still triggering background anonymous Firebase auth asynchronously).
4. **LCP Hero Image Priority & Author Portrait Guard (`src/js/app.js`):**
   - Annotated Hero Slide 0 `<img>` with `width="180" height="270" fetchpriority="high" decoding="sync" loading="eager"` and deferred slides `1..N` with `loading="lazy" decoding="async"`.
   - Guarded `#home-author-shelf` against missing portrait URLs and stripped failed remote portraits on error (`this.remove()`).
5. **Synchronous Cover SVG Fallback (`src/js/api.js`):**
   - Fixed `HelixAPI.onCoverError(imgEl)` so deterministic SVG fallback artwork renders synchronously *before* asynchronous `HelixCoverResolver.resolveBookCoverAsync()` retries, guaranteeing `naturalWidth > 0` (`brokenHomeImgs: []`) even when external Open Library / Google Books CDNs rate-limit (`429`) or drop TCP (`ERR_CONNECTION_RESET`).
6. **Touch Target Ergonomics (`src/css/styles.css`) & Service Worker Cache Bump (`sw.js`):**
   - Enlarged `.book-fav-btn` (`34×34px`), `.shelf-nav-btn` (`34×34px`), `.filter-chip` (`min-height: 34px`), and expanded `.slider-dot::after` hit boxes without distorting dot geometry (`smallTouchTargets` reduced `-52%`).
   - Bumped `sw.js` cache key to `'helix-reader-clone-shell-v15'`.

### 4.2 Defects Found & Fixed During Testing
- **Metric Observer `Text` Node Crash (`tests/perf_audit_runner.mjs`):** Layout-shift observer previously assumed `s.node.tagName` was always defined (`Text` nodes threw `Cannot read properties of undefined (reading 'toLowerCase')`); guarded with `String(el.tagName || el.nodeName || 'node').toLowerCase()`.
- **Broken Home Cover Race (`src/js/api.js`):** `Cover of Beyond Good and Evil` / `Frederick Douglass` / `Murasaki Shikibu` previously stayed at `naturalWidth === 0` during async fallback retry; fixed via immediate synchronous SVG fallback.
- **Guest Auth Click CLS Spike (`src/js/auth.js`):** Fixed blocking `await` on Firebase guest sign-in prior to DOM navigation.

---

## 5. 7-Viewport Visual Regression Audit (`task-6365`)

Inspected headless renders (`docs/screenshots/audit_vp_*.png`) across all 7 required breakpoints after Guest Home render:

| Viewport Width | `scrollWidth` | `innerWidth` | Horizontal Overflow | Screenshot Path | Visual Inspection Result |
|---:|---:|---:|:---:|---|---|
| **375 px** (iPhone SE/Mini) | `375` | `375` | `false` (`0 px`) | [`audit_vp_375.png`](screenshots/audit_vp_375.png) | **PASS** — Single-column hero, search deck, bottom nav, readable serif/sans hierarchy, 0 clipping. |
| **390 px** (iPhone 14/15) | `390` | `390` | `false` (`0 px`) | [`audit_vp_390.png`](screenshots/audit_vp_390.png) | **PASS** — Clean wrapping, zero overlap. |
| **768 px** (iPad Portrait) | `768` | `768` | `false` (`0 px`) | [`audit_vp_768.png`](screenshots/audit_vp_768.png) | **PASS** — Tablet grid & topbar controls aligned cleanly. |
| **820 px** (iPad Air) | `820` | `820` | `false` (`0 px`) | [`audit_vp_820.png`](screenshots/audit_vp_820.png) | **PASS** — Balanced split proportions, no orphan controls. |
| **1024 px** (Small Laptop / iPad Landscape) | `1024` | `1024` | `false` (`0 px`) | [`audit_vp_1024.png`](screenshots/audit_vp_1024.png) | **PASS** — Editorial sidebar + stage proportions clean. |
| **1440 px** (Desktop Standard) | `1440` | `1440` | `false` (`0 px`) | [`audit_vp_1440.png`](screenshots/audit_vp_1440.png) | **PASS** — Asymmetric masthead, dark obsidian featured stage, reading cards balanced. |
| **1920 px** (Wide Desktop) | `1920` | `1920` | `false` (`0 px`) | [`audit_vp_1920.png`](screenshots/audit_vp_1920.png) | **PASS** — Centered max-width container prevents stretched prose. |

---

## 6. Automated Testing Coverage Summary

| Suite / File | Scope Covered | Latest Post-Fix Outcome |
|---|---|---|
| JS & Script Syntax Check (`node --check`) | All `src/js/*.js`, `sw.js`, `scripts/*.mjs`, `tests/*.mjs` | Run cleanly after final edit (see Section 9 / milestone check) |
| Catalog & Python Checks (`python3 verify_flow.py`) | CSV/JSON schema, catalog consistency, Python reading tools | `5/5` PASS |
| Security Rules Assertions (`node tests/firebase_rules_test.mjs`) | Firestore + RTDB rules RBAC, PII key rejection (`email`, `password`, `rawQuery`, `token`, `pin`, `passcode`, `keystrokes`), nested `meta` blocking | `4/4` suites / `13/13` assertions PASS |
| Live 3-Context Firebase Security (`tests/security_contexts_test.mjs`) | Isolated Guest, Ordinary Auth User, and Developer Auth (`helix-reader-v2`), `localStorage` tamper block, unauthorized `403`/`401` rejections, sanitized RTDB telemetry delivery, listener exit cleanup | PASS |
| Playwright E2E Regression (`tests/playwright/*.spec.mjs`) | `helix.spec.mjs`, `a11y_perf.spec.mjs`, `homepage_v3.spec.mjs`, `search_v3.spec.mjs`, `reader_v3.spec.mjs` (30 books, EPUB/PDF, themes, TTS, Bionic), `universe_v3.spec.mjs`, `vault_v3.spec.mjs`, `passport_v3.spec.mjs`, `wrapped_v3.spec.mjs`, `bookshelf_v3.spec.mjs`, `developer_studio_v3.spec.mjs`, and `perf_offline_v3.spec.mjs` (offline search & nav, cover failure fallback, empty Vault filter, CSP/XSS checks) | Verified via full Playwright run after final edit |

---

## 7. Security Audit Summary

- **Dependency Vulnerabilities (`npm audit --json`):** `0` vulnerabilities (`info: 0`, `low: 0`, `moderate: 0`, `high: 0`, `critical: 0` across `3` dependencies).
- **Content Security Policy & Rendering Hygiene:**
  - Verified CSP meta policy enforces `default-src 'self'`, strict `connect-src` allowlists (`helix-reader-v2` only), and zero upstream `helix-reader-8dba9` endpoints.
  - Verified `HelixSecurity.escapeHtml()` neutralizes HTML injection (`<img src=x onerror=...>`) and `HelixSecurity.sanitizeUrl()` blocks `javascript:` URLs.
  - Verified EPUB/HTML importer sanitization (`HelixSecurity.sanitizeBookHtml`) strips inline event handlers and unsafe tags while keeping private imported books local in `IndexedDB` (`HelixReaderDB`).
- **Authentication & Developer Authorization:**
  - Official Firebase Google/GitHub OAuth + Email/Password flows only; zero embedded third-party credential scraping.
  - Developer Studio (`#developer` and `monitor.html`) enforces Firebase Auth reauthentication + server Custom Claims (`admin === true || developer === true`) with 30-minute TTL and active RTDB listener termination on exit; `localStorage` tamper flags fail closed.
- **Telemetry Privacy:**
  - `HelixTelemetry.sanitizeMeta` redacts sensitive keys before buffering; RTDB & Firestore rules reject PII fields (`email`, `password`, `token`, `rawQuery`, `keystrokes`, `notes`, `highlights`, `pin`, `passcode`).

---

## 8. GitHub Actions CI Configuration ([`.github/workflows/ci-quality.yml`](../.github/workflows/ci-quality.yml))

Configured minimal-permission CI (`permissions: { contents: read }`) gated strictly to `github.repository == 'hardik-arora/helix-reader-clone'` on `main`, `helix-v3-premium`, and `helix-v2`:
1. **`lint_unit_security`:** Runs `node --check` on all JS/MJS/SW files, validates all `.json` catalogs/rules, runs `tests/firebase_rules_test.mjs`, runs `python3 verify_flow.py`, and verifies clean static GitHub Pages bundle assembly into `_site/`.
2. **`playwright_browser_smoke`:** Installs dependencies cleanly (`npm ci`, `npx playwright install --with-deps chromium`) and runs core E2E, accessibility, and Developer Studio security gates (`helix.spec.mjs`, `a11y_perf.spec.mjs`, `developer_studio_v3.spec.mjs`).

---

## 9. Honest Remaining Limitations

1. **No Standalone Java Runtime for Local Firebase Emulator Suite:** Local machine lacks JRE (`Unable to locate a Java Runtime`), so local `firebase emulators:exec` integration tests could not be run offline; mitigated via static AST/rule assertions (`firebase_rules_test.mjs`) and live non-destructive verification against clone project `helix-reader-v2`.
2. **No Standalone Lighthouse CLI Score:** Standalone `lighthouse` npm binary was not installed, and `chrome-devtools-mcp:lighthouse_audit` returned `No page found` after MCP target disconnect. Exact Chromium CDP `FCP`, `LCP`, `CLS`, `TBT`, heap, and workflow timings were measured directly instead.
3. **Micro Icon Buttons Inside Scroll Cards (`smallTouchTargets`):** Remaining `< 32px` elements (`135` desktop / `139` mobile) consist primarily of compact inline badge/pagination indicators across 10+ horizontal shelf carousels rather than primary navigation controls; `.shelf-nav-btn`, `.filter-chip`, `.book-fav-btn`, `.sidebar-item`, and `.slider-dot` hit targets were explicitly enlarged.
4. **Live Google/GitHub OAuth Browser Consent Window:** Full third-party OAuth round-trips require interactive Google/GitHub credentials outside headless automated CI; popup handler wiring and conflict-linking (`auth/account-exists-with-different-credential`) are verified up to OAuth redirect launch.
