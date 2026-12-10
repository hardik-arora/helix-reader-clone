# Helix Reader V3 — Design Directions, Token System & Component Evaluation

- **Figma Live File:** [`Helix Reader V3 Design System` (`jaKUH4yiRuVRDJWtlFSRLt`)](https://www.figma.com/design/jaKUH4yiRuVRDJWtlFSRLt)
- **Active Branch:** `helix-v3-premium` (branched safely from `v2-recovery-checkpoint` / `49d77fc`)
- **Implementation Policy:** Static HTML + CSS Custom Properties + modular Vanilla JS (`src/js/*.js`), **0** React migration, **100%** GitHub Pages compatible, all Firebase (`helix-reader-v2`) & mandatory security features preserved.

---

## 1. Three Distinct Design Directions (Homepage + Reader Prototypes Built in Figma)

### Concept A — **The Grand Library** *(Warm Editorial Heirloom)*
- **Visual Captures:** [`Homepage`](screenshots/v3_figma_homepage_proposal_a.png) · [`Studio Reader`](screenshots/v3_concept_a_reader.png)
- **Inspiration:** Classic literary quarterlies, leather-bound folios, Apple Books warmth, flagship independent bookshops.
- **Surfaces & Palette:** Warm Ivory (`#FAF6EE`), Elevated Parchment (`#FFFDF9`), Forest Obsidian Plinth (`#13211B`), Deep Forest Accent (`#163C30`), Restrained Antique Gold (`#A27D42`), Rich Charcoal Night Theme (`#121110`).
- **Typography:** Expressive `Cormorant Garamond` serif display (`62px` / `34px`) paired with `Lora` long-form reading sheets, `Plus Jakarta Sans` eyebrows, and `JetBrains Mono` folio pagination.
- **Homepage & Reader Highlights:** Wide museum top navigation bar, asymmetric gallery hero + Obsidian plinth spotlight, tactile 2:3 hardcover folio shelves, plus an open two-page book spread with center gutter hairline and detached right-side Margin Notes & Quiz card.
- **Best For:** Deep literary immersion, academic/humanities feel, unforgettable brand distinctiveness vs generic white/blue apps.

---

### Concept B — **The Literary Universe** *(Cinematic Knowledge Explorer)*
- **Visual Captures:** [`Homepage`](screenshots/v3_concept_b_home.png) · [`Studio Reader`](screenshots/v3_concept_b_reader.png)
- **Inspiration:** Netflix/MUBI dark exhibition rows, Spotify ambient mood discovery, night-first OLED typography.
- **Surfaces & Palette:** Deep Obsidian Canvas (`#0A0D10`), Slate Theatre (`#10171D`), Ice Parchment Ink (`#F5F2EB`), Luminous Brass (`#D4AE6A`), Emerald Discovery Accent (`#4C9178`) *(paired cleanly with Warm Ivory light mode toggle)*.
- **Typography:** Bold editorial serif titles (`48px`) popping over deep cinema containers paired with crisp `Plus Jakarta Sans` / `JetBrains Mono` metadata tags.
- **Homepage & Reader Highlights:** Full-bleed dark theatre spotlight (*Frankenstein*) linking curated world literature & philosophical constellations, paired with a pure distraction-free Midnight Reader featuring a subtle bottom-floating capsule toolbar (`Prev`, `Chapters`, `Bionic`, `Voice`, `Midnight OLED`, `Quiz`, `Next`).
- **Best For:** Moody evening reading sessions, genre/constellation discovery, immediate cinematic "wow factor" on wide monitors.

---

### Concept C — **The Modern Reading Studio** *(Ergonomic Minimalist Precision)*
- **Visual Captures:** [`Homepage`](screenshots/v3_concept_c_home.png) · [`Studio Reader`](screenshots/v3_concept_c_reader.png)
- **Inspiration:** Linear × Apple Books × Notion — calm architectural daylight, disciplined `⌘K` command navigation, maximum breathing room.
- **Surfaces & Palette:** Clean Daylight White Canvas (`#FCFCFA` / `#FFFFFF`), Warm Studio Stone (`#F5F4F0`), Crisp Graphite (`#141413`), Quiet Sage Hairline (`#163C30`), soft Charcoal Dark Mode (`#121110`).
- **Typography:** High-clarity UI sans (`Plus Jakarta Sans`) + **Atkinson Hyperlegible** ergonomics for zero-strain reading beside `Cormorant Garamond` cover art.
- **Homepage & Reader Highlights:** Top-centered `⌘K` command search bar, single calm "Currently Reading" horizontal desk strip (`42%`, synced timestamp), airy 5-column sharp cover wall, and a Notion-inspired collapsible left Table of Contents rail alongside a sleek pill Studio toolbar.
- **Best For:** High-productivity study readers, textbook/research workflows, maximum visual clarity on laptops and iPads.

---

## 2. Side-by-Side Comparison Matrix

| Dimension | Concept A · Grand Library | Concept B · Literary Universe | Concept C · Modern Studio |
|---|---|---|---|
| **Primary Mood** | Warm heirloom literary salon | Cinematic dark knowledge stage | Crisp architectural reading tool |
| **Default Surface** | Warm Ivory (`#FAF6EE`) | Deep Obsidian (`#0A0D10`) | Daylight Stone (`#FCFCFA`) |
| **Book Card Style** | Sculptural hardcover plinth shadows (`4px` sharp radius) | Dramatic dark-lit cinema jackets | Whisper-clean daylight folio tiles |
| **Reader Layout Signature** | Two-page open book spread + detached margin note sheet | Full-bleed midnight text + bottom capsule dock | Collapsible left TOC rail + floating top studio pill |
| **Navigation Pattern** | Museum horizontal header + `⌘K` quick search | Dark top theatre bar + Constellation rows | `⌘K` center command bar + calm strip |

---

## 3. Target Design System Architecture (Token Contract Once Approved)

Whichever direction is approved will drive clean CSS variables inside [`src/css/themes.css`](../src/css/themes.css) and [`src/css/styles.css`](../src/css/styles.css) without breaking existing functionality:
- **Themes & Modes:** Full Warm Light + Deep Charcoal Dark + 7 Studio Reader surfaces (`Paper White`, `Warm Sepia`, `Soft Grey`, `Forest Green`, `Midnight Black`, `High Contrast`, `OLED Black`).
- **Typography Scale:** `Display (62px)`, `H1 (34–40px)`, `H2 (22–26px)`, `Card Title (17–20px)`, `Studio Prose (18px, 1.75 lh)`, `UI Control (13–14px)`, `Eyebrow Uppercase (11px, 0.14em tracking)`, `Mono Metrics (12px tabular-nums)`.
- **8px Spatial & Breakpoint Grid:** `375px` (Mobile bottom nav + touch targets `>= 44px`), `768–820px` (Tablet adaptive grid), `1024px` (Compact laptop gutter), `1440px+` (`1328px` gallery max width, `720px` reading prose max width).
- **States & Components (100% Native Vanilla Implementation — Zero React Migration):**
  - *Adopted Patterns (Evaluated conceptually from Figma/modern web standards):* Command-K (`⌘K`) animated global search modal, subtle `clamp`-safe book cover tilt/elevation hover, animated shelf scrolling, accessible ARIA tabs/dialogs (`focus-visible`, `Escape` handling, `prefers-reduced-motion` bypass), tabular KPI skeletons, empty/error states with honest provider diagnostics, and SVG telemetry charts in `monitor.html`.
  - *Rejected Bloat:* No React/Tailwind runtime dependency, no heavy WebGL shaders, no neon/glassmorphism cards obscuring literary contrast.
