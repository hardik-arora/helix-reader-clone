# Helix Reader V3 — Design Directions, Token System & Component Evaluation

- **Figma Live File:** [`Helix Reader V3 Design System` (`jaKUH4yiRuVRDJWtlFSRLt`)](https://www.figma.com/design/jaKUH4yiRuVRDJWtlFSRLt)
- **Active Branch:** `helix-v3-premium` (branched safely from `v2-recovery-checkpoint` / `49d77fc`)
- **Design Tool Inputs Used Live:**
  - **Figma (`figma-dev-mode-mcp-server`)**: Token variables (`Helix V3 / Colors`, `Helix V3 / Spacing & Radius`), `8` text styles, `BookPlate` component, plus Desktop (`1440px`), Tablet (`768px`), and Mobile (`375px`) Homepage + Studio Reader prototypes across all 3 concepts.
  - **21st.dev (`21st` MCP)**: Live component, inspiration, and CSS theme exploration (`Taranom Emerald Gold`, `Reading Morph Card`, `Book`, `Command Palette`, `3D Book Carousel Reading Mode`, `3D Journal Page Carousel`, `Chart`, `Discrete Tab`, `Tooltip`, `Skeleton`, `Context Menu`).
  - **v0 (`v0` MCP · chat `nyEt77nnZNm`)**: 3-layer CSS Custom Property contract (`Primitives -> Semantic -> Theme Scopes [data-theme="a|b|c"]`) and cross-concept contrast/density guidelines.
- **Implementation Policy:** Static HTML + CSS Custom Properties + modular Vanilla JS (`src/js/*.js`), **0** React migration, **100%** GitHub Pages compatible, all Firebase (`helix-reader-v2`) & mandatory security features preserved.

---

## 1. Three Distinct Design Directions (Desktop `1440px`, Tablet `768px`, Mobile `375px` in Figma)

### Concept A — **The Grand Library** *(Warm Editorial Heirloom)*
- **Visual Captures:** [`Desktop Homepage`](screenshots/v3_figma_homepage_proposal_a.png) · [`Desktop Studio Reader`](screenshots/v3_concept_a_reader.png) · [`Tablet (768px)`](screenshots/v3_concept_a_tablet_home.png) · [`Mobile (375px)`](screenshots/v3_concept_a_mobile_home.png)
- **Inspiration:** Classic literary quarterlies, cloth-bound folios, Apple Books warmth, flagship independent bookshops.
- **Surfaces & Palette:** Warm Ivory (`#FAF6EE`), Elevated Parchment (`#FFFDF9`), Forest Obsidian Plinth (`#13211B`), Deep Forest Accent (`#163C30`), Restrained Antique Gold (`#A27D42`), Rich Charcoal Night Theme (`#121110`).
- **Typography:** Expressive `Cormorant Garamond` serif display (`62px` / `34px`) paired with `Lora` / `EB Garamond` long-form reading sheets, `Plus Jakarta Sans` UI navigation, and `JetBrains Mono` folio pagination.
- **Homepage & Reader Highlights:** Museum horizontal top bar, asymmetric gallery hero + Obsidian plinth spotlight, tactile 2:3 hardcover folio shelves (`3-col` tablet, `2-up` mobile + bottom dock), and an open two-page spread (`62ch` measure) with center hairline and detached right-side Margin Notes & Quiz sheet.
- **Best For:** Deep literary immersion, academic/humanities atmosphere, unmistakable literary identity vs generic web apps.

---

### Concept B — **The Literary Universe** *(Cinematic Knowledge Explorer)*
- **Visual Captures:** [`Desktop Homepage`](screenshots/v3_concept_b_home.png) · [`Desktop Studio Reader`](screenshots/v3_concept_b_reader.png) · [`Tablet (768px)`](screenshots/v3_concept_b_tablet_home.png) · [`Mobile (375px)`](screenshots/v3_concept_b_mobile_home.png)
- **Inspiration:** Cinema/MUBI dark exhibition rows, Spotify ambient mood discovery, OLED low-glare reading typography.
- **Surfaces & Palette:** Deep Obsidian Canvas (`#0A0D10`), Slate Theatre (`#10171D`), Ice Parchment Ink (`#F5F2EB`), Luminous Brass (`#D4AE6A`), Emerald Discovery Accent (`#4C9178`) *(with Warm Ivory light toggle available)*.
- **Typography:** Crisp `Cormorant Garamond` editorial display (`48px`) over deep dark theatre backdrops paired with `Plus Jakarta Sans` UI metadata and `JetBrains Mono` chapter telemetry.
- **Homepage & Reader Highlights:** Dark spotlight hero (*Frankenstein*) linking world literature & philosophical constellations, paired with a pure distraction-free Midnight OLED Reader anchored by a compact bottom capsule dock (`Prev`, `Chapters`, `Bionic`, `Voice`, `Midnight OLED`, `Quiz`, `Next`).
- **Best For:** Moody night reading sessions, constellation/genre discovery, dramatic visual impact on laptops & monitors.

---

### Concept C — **The Modern Reading Studio** *(Ergonomic Minimalist Precision)*
- **Visual Captures:** [`Desktop Homepage`](screenshots/v3_concept_c_home.png) · [`Desktop Studio Reader`](screenshots/v3_concept_c_reader.png) · [`Tablet (768px)`](screenshots/v3_concept_c_tablet_home.png) · [`Mobile (375px)`](screenshots/v3_concept_c_mobile_home.png)
- **Inspiration:** Linear × Notion × Apple Books — calm architectural daylight, disciplined `⌘K` command search, maximum breathing room.
- **Surfaces & Palette:** Clean Daylight White Canvas (`#FCFCFA` / `#FFFFFF`), Warm Studio Stone (`#F5F4F0`), Crisp Graphite (`#141413`), Quiet Forest Hairline (`#163C30`) *(note: rejected `v0`'s default generic blue `#2563eb` in favor of restrained Sage/Graphite to keep Helix Reader distinctive)*.
- **Typography:** High-clarity `Plus Jakarta Sans` UI + **Atkinson Hyperlegible** ergonomics for zero-strain reading beside `Cormorant Garamond` cover art.
- **Homepage & Reader Highlights:** Top-centered `⌘K` command search pill, calm "Currently Reading" horizontal desk strip (`42%`, Firebase sync timestamp), airy 5-column sharp cover wall (`3-col` tablet, `2-up` mobile), and a collapsible left Table of Contents rail alongside a sleek Studio pill toolbar.
- **Best For:** Study sessions, textbook/research workflows, crisp readability across desktop and iPad.

---

## 2. Side-by-Side Comparison Matrix

| Dimension | Concept A · Grand Library | Concept B · Literary Universe | Concept C · Modern Studio |
|---|---|---|---|
| **Primary Mood** | Warm heirloom literary salon | Cinematic dark knowledge stage | Crisp architectural reading tool |
| **Default Surface** | Warm Ivory (`#FAF6EE`) | Deep Obsidian (`#0A0D10`) | Daylight Stone (`#FCFCFA`) |
| **Responsive Nav** | Top museum bar -> `⌘K` mobile bar + 4-tab bottom dock | Dark universe bar -> compact tablet -> 3-tab vault dock | Centered `⌘K` bar -> tablet pill -> 4-tab mobile studio dock |
| **Book Card Style** | Sculptural hardcover plinth shadows (`4px` sharp radius) | Dramatic dark-lit cinema jackets | Whisper-clean daylight folio tiles |
| **Reader Signature** | Two-page open spread + detached margin note sheet | Full-bleed midnight text + bottom capsule dock | Collapsible left TOC rail + floating top studio pill |
| **Contrast Target** | `~14:1` ink on Warm Ivory (`>= 4.5:1` muted) | `~16:1` Ice Cream on Obsidian (`~7:1` muted) | `~17:1` Graphite on Daylight White |

---

## 3. Connected Tool Component & Theme Evaluation (`21st.dev` & `v0`)

Per Helix Reader’s static architecture ([`index.html`](../index.html), [`src/css/themes.css`](../src/css/themes.css), [`src/css/styles.css`](../src/css/styles.css), and 16 vanilla JS modules under [`src/js/`](../src/js/)), React/Tailwind dependencies are **NOT** introduced. Instead, we evaluated live `21st.dev` components and `v0` CSS contracts (`nyEt77nnZNm`) to adapt their best UX mechanics cleanly in pure CSS custom properties + Vanilla JS:

| Candidate / Resource | Source (`21st.dev` / `v0`) | Evaluated Behavior & Visual Merit | Helix V3 Decision (Static Vanilla Adaptation) |
|---|---|---|---|
| **Reading Morph Card** (`id: 49105`) & **Book** (`id: 3712`) | `21st.dev` (`search` + `get_inspiration`) | Dual-state tactile book cover hover/peek reveals quick edition status & reading action without crowding the resting 2:3 jacket. | **Adopt behavior in Vanilla CSS**: Subtle `translateY(-4px)` elevation + quick action reveal on `:hover`/`:focus-within`, disabled under `prefers-reduced-motion`. |
| **Hero Carousel** (`id: 24752`) & **3D Book Carousel** (`id: 45927`) | `21st.dev` (`search`) | Filmstrip shelf focus & smooth scroll-snap navigation for rotating editorial selections. | **Adopt snap shelf CSS**: Horizontal `scroll-snap-type: x mandatory` gallery shelves with accessible Prev/Next buttons; skip heavy 3D JS transforms on mobile. |
| **Command Palette** (`id: 40104` react-aria, `id: 47858`) | `21st.dev` (`search`) | Instant `⌘K` / `Ctrl+K` modal search with keyboard arrow navigation, grouped book/provider/action hits, and `Escape` restore. | **Adopt UX & ARIA pattern**: Bind to our existing federated `Global Search` (`#sb-global-search`) + keyboard shortcuts in pure Vanilla JS. |
| **Discrete Tab** (`id: 10463`), **Context Menu** (`id: 23560`), **Tooltip** (`id: 213`), **Skeleton** (`id: 3256`) | `21st.dev` (`search`) | Animated sliding underline tabs, long-press/selection reading menu (Highlight, Define, Note, Bookmark), keyboard-accessible tooltips, clean skeleton placeholders. | **Adopt mechanics in Vanilla JS/CSS**: Upgrades Library tabs, Reader text-selection popover toolbar, hover hints, and slow remote API cover loading skeletons cleanly. |
| **Chart** (`id: 43970`) | `21st.dev` (`search`) | Crisp themed chart card with single takeaway + SVG plots (matches `monitor.html` & `Reading Activity` needs). | **Adopt SVG visual hierarchy**: Keeps existing SVG telemetry charts & reading streak bars clean, tabular-nums aligned, and zero-dependency. |
| **Taranom Emerald Gold** (`e983bc25-...`) + **v0 Token Contract** (`nyEt77nnZNm`) | `21st.dev` `get_theme` + `v0` `chats.create` | Confirms 3-layer CSS token isolation (`Primitives -> Semantic -> [data-theme]`) with Deep Emerald + Antique Gold hierarchy; flags `v0`'s generic `#2563eb` blue for replacement. | **Adopt 3-layer architecture inside `src/css/themes.css`** once the user picks Concept A, B, C, or a blend — replacing every placeholder blue with Helix Forest Green & Antique Gold. |

---

## 4. Target Design System Architecture (Implemented Only After Approval)

When the user selects **Concept A**, **Concept B**, **Concept C**, or a **blend**, we will formalize the full token contract inside [`src/css/themes.css`](../src/css/themes.css) and [`src/css/styles.css`](../src/css/styles.css):
- **Light, Dark & 7 Studio Surfaces:** Default Light + Dark app chrome, plus 7 Studio Reader reading sheets (`Paper White`, `Warm Sepia`, `Soft Grey`, `Forest Green`, `Midnight Black`, `High Contrast`, `OLED Black`).
- **Typography Scale:** `Display (clamp 2.25rem–3.875rem)`, `H1 (34–40px)`, `H2 (22–26px)`, `Card Title (17–20px)`, `Studio Prose (18px, 1.75 line-height, 58–66ch measure)`, `UI Control (13–14px)`, `Eyebrow Uppercase (11px, 0.14em tracking)`, `Mono Metrics (12px tabular-nums)`.
- **Responsive Breakpoints (`375px`, `768px`, `1024px`, `1440px`):** Verified mobile bottom dock (`>= 44px` hit areas), tablet `3-col` / collapsible drawer (`768px`), compact laptop (`1024px`), and museum wide gallery (`1440px`) with strict horizontal overflow prevention.
- **Required Preservation:** Original Login structure & genuine Firebase Auth (Google/GitHub/Email), Developer Settings & Custom Claim Developer Mode, `monitor.html` Live Telemetry, Federated Global Search, Studio Reader (`Bionic`, `TTS`, `Dictionary`, `Highlights`, `Bookmarks`, `Quizzes`, `EPUB/PDF/TXT` imports), and `verify_flow.py` compatibility remain 100% intact.
