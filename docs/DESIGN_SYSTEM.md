# Helix Reader V3 — Design System & Editorial Architecture

- **Figma Source of Truth:** [`Helix Reader V3 Design System` (`jaKUH4yiRuVRDJWtlFSRLt`)](https://www.figma.com/design/jaKUH4yiRuVRDJWtlFSRLt)
- **Visual Captures:** [`v3_figma_design_system.png`](screenshots/v3_figma_design_system.png) · [`v3_figma_homepage_proposal_a.png`](screenshots/v3_figma_homepage_proposal_a.png)
- **Development Branch:** `helix-v3-premium` (branched cleanly from `v2-recovery-checkpoint` / `49d77fc`)

---

## 1. Baseline Critique (`helix-v2` Measured Audit)

Live Chrome CDP audit of the current V2 homepage (`v3_baseline_metrics.mjs` on `http://localhost:8080/helix-reader-clone/`) recorded:
- `domElements: 2101`, `homeBookCards: 82`, `homeSections: 12`, `sidebarW: 256px`, `transferKB: 792 KB`, `resourceCount: 26`, `consoleErrors: []`.
- **Visual Diagnosis:** While V2 introduced authentic literary colors, stacking `12` dense sections inside rounded bordered cards next to a permanent `256px` left SaaS sidebar causes visual repetition and makes the canvas feel cluttered like an admin dashboard rather than a calm international literary platform (Apple Books × Literary Hub × MUBI).

---

## 2. V3 Aesthetic Direction — "Architectural Literary Gallery"

1. **Spatial Rhythm (`8px` Base Grid):** Generous gallery margins (`56px` desktop page gutter, `1328px` max gallery width vs `720px` serene reading column), using `1px` warm hairlines (`--border`) instead of nesting bordered rounded boxes inside cards.
2. **Surface & Color Tokens** *(synced directly with Figma Variable Collection `Helix V3 / Colors`)*:
   - **Warm Ivory Light Mode:** Canvas `#FAF6EE`, Recessed `#F2ECE0`, Elevated Surface `#FFFDF9`, Hairline `#E3DACB`, Ink Primary `#1C1915`, Ink Secondary `#524A42`, Ink Muted `#655D53`.
   - **Deep Charcoal Dark Mode:** Canvas `#121110`, Elevated `#1C1B18`, Hairline `#2C2924`, Ink Primary `#F4EFE6`, Ink Muted `#A1988C`.
   - **Brand Accents:** Forest Green Primary `#163C30` (Dark Sage `#4C9178`), Antique Gold `#A27D42` (Dark Gold `#C6A464`), Obsidian Hero Plinth `#13211B`.
   - **Reading Studio Surfaces (All 7 Preserved):** `Paper White`, `Warm Sepia`, `Soft Grey`, `Forest Green`, `Midnight Black`, `High Contrast`, `OLED Black`.
3. **Editorial Typography Scale** *(synced with `8` Figma Text Styles)*:
   - `Cormorant Garamond Bold`: Display (`62px` / `105%` lh / `-2.5%` ls), Section Headers (`30px`), Jacket Titles (`20–34px`).
   - `Cormorant Garamond Italic`: Author bylines & literary quotes.
   - `Lora Regular`: Default long-form literary body (`18px` / `175%` lh), paired with `EB Garamond`, `Atkinson Hyperlegible`, `Inter`, and `JetBrains Mono`.
   - `Plus Jakarta Sans`: Crisp uppercase eyebrows (`11px`, `14%` tracking), navigation & buttons (`13–14px`), tabular numerals.
4. **Core Component Rules:**
   - **Architectural `BookPlate (2:3)`:** Sharp `4px` cover corners (`radius/plate-sharp`) with tactile book-plinth shadow (`0 12px 24px rgba(20,15,10,0.22)`), quiet hairline typography underneath, subtle cover scale on hover (`transform` respecting `prefers-reduced-motion`), and honest 8-state access tag (`Full Book Available`, `Public Domain`, `Open Access`, `Preview Available`, `Borrow Available`, `Purchase Available`, `Metadata Only`, `Personal Import`).
   - **Zero Unnecessary Card Borders:** Remove nested boxes; elevate only primary hero stages, active covers, and popovers.

---

## 3. Screen 1 Proposal (Awaiting Approval Before Implementation)

Per the V3 Screen-by-Screen Workflow, **`Proposal A · Editorial Gallery Homepage`** has been drafted in Figma ([`v3_figma_homepage_proposal_a.png`](screenshots/v3_figma_homepage_proposal_a.png)):
- **What Changes in Screen 1 (Desktop & Mobile):**
  1. **Slim Architectural Top Bar (replacing permanent `256px` sidebar clutter on Home/Discovery):** Clean horizontal rail (`HELIX READER` · `Reading Room` · `Global Catalogue` · `Collections` · `Import Ebooks` · `Activity` · `⌘K Search` trigger + `Account` pill), freeing the full `1328px` canvas while keeping slide-out Drawer / mobile bottom bar for shelf counts and Developer access. *(Optional alternative **Proposal B**: keep collapsible slim left icon rail `72px` expandable on click if preferred!)*
  2. **Asymmetric Exhibition Hero:** Spacious `"Every book is another life."` editorial masthead + 2 crisp CTAs (`Read Featured Classic →`, `Global Catalogue`) on the left, balanced against the **Deep Obsidian Folio Plinth** (`#13211B`) showcasing *Pride and Prejudice* with gold hairline framing on the right.
  3. **Disciplined Curated Rhythm:** Streamlines the 12 cluttered V2 sections into `4–5` high-impact bands (`Resume Reading / Desk`, `Curated Complete Classics Folio`, `Mood & Genre Atelier`, `Explore World Literature`) without losing any underlying discoverability, Personalized Recommendations, Challenge tracker, or Showcase shelves (`#home-showcase-shelves`).

*Next Step: Approve **Proposal A (Full-Canvas Top Rail)** or **Proposal B (Collapsible Slim Sidebar)** before code implementation begins on Screen 1.*
