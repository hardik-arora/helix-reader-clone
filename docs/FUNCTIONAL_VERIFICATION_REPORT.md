# Helix Reader — Exhaustive Functional Verification Report

**Audit Date:** 2026-12-24  
**Repository:** `https://github.com/hardik-arora/helix-reader-clone` (branch `helix-v3-premium`)  
**Recovery Checkpoint:** `v3.31-pre-exhaustive-bugfix-audit`  
**Firebase Project:** `helix-reader-v2` (Spark free plan)

---

## 1. Control & Handler Inventory Summary

- **Total Interactive Buttons in DOM (`audit_controls_v3.mjs`)**: `1,190` (`0` unlabeled visible buttons)
- **Honest Control Testing Breakdown**:
  - **Individually Functionally Clicked & Outcome-Verified**: ~`185` unique controls across all 13 phases (all `17` sidebar navigation items, all `18` Studio Reader topbar/navigation buttons, all `16` font/surface/bionic/mode controls, all `8` audio/TTS controls, all `11` Library tabs, all `12` Mood & `11` Pathway chips, Download Manager queue/search/delete, 3D Library room/material/lighting/camera/fallback controls, Study Studio deck/quiz/map controls, Reading Rooms chat/poll/moderation controls, Auth/Settings/Developer Studio/Monitor controls).
  - **Inspected for Labels, Visibility & Live Handler Binding Only**: ~`1,005` repeated per-card action buttons (Favorite `♡`, Quick Preview, Save/Move across `67`+ rendered catalog/shelf cards) where representative cards were clicked and the remaining identical template instances were verified via DOM/handler audit (`97` unique inline `Helix*` handlers, `0` missing/undefined handlers, `0` duplicate IDs).
- **Broken Controls Discovered & Corrected**: `3` (Reader Sound Bar viewport positioning, Reader Eye/Focus Mode clarity + feedback, Personal 3D Library `l3d-fallback-btn` `renderSeq` race)
- **Real Browser SpeechSynthesis Verification**: Verified on desktop Chromium with `180` system voices (`Rishi` active), `#audio-pause-btn` visible, and `speechSynthesis.speaking || pending === true` without mocking `speechSynthesis`.

---

## 2. Reported & Discovered Bugs — Root Cause & Corrections

| # | Control / Component | Expected Behavior | Actual Behavior Before Fix | Root Cause | Correction | Status |
|---|---|---|---|---|---|---|
| 1 | **Reader Sound Button (`#reader-audio-btn`)** | Opens `#audio-controls-bar` visibly at the bottom of the viewport | Clicking opened `.show` off-screen at `y = 1470px` (`bottom: 1557px` on a `900px` viewport), appearing to do nothing | `.page.active` used `animation: helixPageReveal ... both` with `transform: translateY(0)`. Any `transform` on `#reader-page.active` creates a new containing block for `position: fixed` descendants (`#audio-controls-bar`, `.reader-drawer`), anchoring them to `#reader-page` height instead of the viewport | Changed `@keyframes helixPageReveal` in `src/css/styles.css` to animate `opacity` only (removing `transform`), raised `.audio-controls-bar` `z-index` to `260`, and added `id="reader-audio-btn"` in `index.html`. Verified `#audio-controls-bar` now renders at `top: 793px, bottom: 880px` inside `900px` viewport | **FIXED AND VERIFIED** |
| 2 | **Reader Eye Icon (`#reader-easy-mode-btn`)** | Toggles visual Paragraph Focus Mode (`prefs.easyMode`) without enabling vocal/audio narration | `title="Focus Mode"` gave no toast feedback when switching to `Segment 1 of N`, causing confusion near audio controls | `toggleEasyMode()` toggled `prefs.easyMode` silently with a generic `Focus Mode` title | Updated `title` & `aria-label` in `index.html` to `Paragraph Focus Mode (visual single-passage view)`, added clear toast feedback in `src/js/reader.js`, and added regression assertions confirming `audioBar: false`, `audiobook: false`, `speaking: false` | **FIXED AND VERIFIED** |
| 3 | **3D Library Fallback Button (`#l3d-fallback-btn`)** | Deterministically switches 3D view to `#l3d-2d-fallback` | Intermittently reverted to 3D canvas under load | Clicking `#l3d-fallback-btn` did not increment `renderSeq`, allowing an earlier in-flight async `render()` to overwrite `overlay.innerHTML` | Incremented `renderSeq++` in `l3d-fallback-btn` click handler in `src/js/library_3d.js` | **FIXED AND VERIFIED** |

---

## 3. Control-by-Control Verification Matrix

### A. Studio Reader Topbar & Controls (`#reader-page`)
| Control | Selector / Handler | Expected Action | Desktop (1440×900) | Mobile (390×844 / 375×812) | Status |
|---|---|---|---|---|---|
| Back | `HelixReader.closeReader()` | Saves position, closes reader | PASS | PASS | **PASS** |
| Chapters | `toggleDrawer('reader-toc-drawer')` | Opens TOC inside viewport | PASS | PASS | **PASS** |
| Search in Book | `toggleDrawer('reader-search-drawer')` | Opens Web Worker search drawer | PASS | PASS | **PASS** |
| Bookmark | `#reader-bookmark-btn` | Bookmarks current chapter | PASS | PASS | **PASS** |
| Notes | `toggleDrawer('reader-notes-drawer')` | Opens Bookmarks & Notes | PASS | PASS | **PASS** |
| Study Companion | `toggleDrawer('reader-assist-drawer')` | Opens Companion / Summary / Quiz | PASS | PASS | **PASS** |
| Spoiler-Free Recap | `#reader-recap-quick-btn` | Opens Recap tab (progress-locked) | PASS | PASS | **PASS** |
| Character Universe | `#reader-universe-quick-btn` | Opens Character Graph modal | PASS | PASS | **PASS** |
| Story Timeline | `#reader-timeline-quick-btn` | Opens Story Timeline modal | PASS | PASS | **PASS** |
| Translator | `#reader-translate-quick-btn` | Opens 23-lang Translate drawer | PASS | PASS | **PASS** |
| Immersive Env | `#reader-immersive-quick-btn` | Opens 15-scene Env modal | PASS | PASS | **PASS** |
| Sound / TTS Bar | `#reader-audio-btn` (`toggleAudioBar()`) | Opens `#audio-controls-bar` in viewport | PASS (`top:793..880`) | PASS | **FIXED AND VERIFIED** |
| Audiobook Player | `#reader-audiobook-quick-btn` | Opens Audiobook modal | PASS | PASS | **PASS** |
| Study Studio | `#reader-study-quick-btn` | Opens Flashcards/Quiz/Map modal | PASS | PASS | **PASS** |
| Typography (`Aa`) | `toggleFontConfig()` | Opens surface/font config panel | PASS | PASS | **PASS** |
| Cite | `openCitationModal()` | Opens APA/MLA/Chicago modal | PASS | PASS | **PASS** |
| Eye (Focus Mode) | `#reader-easy-mode-btn` | Toggles single-passage focus (no audio) | PASS | PASS | **FIXED AND VERIFIED** |
| Fullscreen | `#reader-fullscreen-btn` | Toggles fullscreen (`F`) | PASS | PASS | **PASS** |

### B. Website Pages, Auth, Developer Mode & Catalogue
| System | Verification | Status | Notes |
|---|---|---|---|
| **All 17 Sidebar Destinations** | All visible sidebar items activate target `.page.active` with `0` page errors | **PASS** | `#sb-search` intentionally hidden in desktop sidebar in favor of top search bar |
| **Homepage, Browse, Semantic Search, Discovery** | `helix.spec.mjs`, `auto_catalogue_prefetch.spec.mjs`, `semantic_search_v3.spec.mjs`, `intelligent_discovery_v3.spec.mjs` | **PASS** | Zero console/page errors on fast specs |
| **Personal Library, 3D Library, Importer, Vault, Universe, Passport, Wrapped** | `bookshelf_v3.spec.mjs`, `library_3d_v3.spec.mjs`, `vault_v3.spec.mjs`, `universe_v3.spec.mjs`, `passport_v3.spec.mjs`, `wrapped_v3.spec.mjs` | **PASS** | `library_3d_v3.spec.mjs` 2/2 PASS after `renderSeq` fix |
| **Reading Rooms, Auth, Developer Mode & `monitor.html`** | `reading_rooms_v3.spec.mjs`, `developer_studio_v3.spec.mjs`, `firebase_rules_test.mjs` (`13/13`), `security_contexts_test.mjs` (`3/3`) | **PASS** | Strictly isolated to `helix-reader-v2`; Reading Rooms uses RBAC-enforcing Playwright bridge |
| **PWA & Offline Mode** | `pwa_offline_v3.spec.mjs` (`2/2`) | **PASS** | Manifest, icons, SW v38, offline cold-load & Studio Reader |
| **Remote 50-Book Stress Test** | `catalogue_access_200_50.spec.mjs` | **BLOCKED BY EXTERNAL SERVICE** | Part 1 PASS; Part 2 verified 30/50 non-bundled books before live `archive.org` rate limiting |
| **WebKit, Firefox & Physical Mobile Hardware** | Local Playwright binaries / hardware | **NOT TESTED** | Only macOS Chromium + viewport simulations (`1440×900`, `768×1024`, `390×844`, `375×812`) executed |
