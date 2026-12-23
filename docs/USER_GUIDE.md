# Helix Reader V3 — Complete Illustrated User & Operator Guide

Welcome to **Helix Reader** (`A thousand worlds await.`). This beginner-friendly guide walks you through **every page**, **profile option**, **reading control**, **signature tool**, **personal library workflow**, and **Developer Studio / Live Telemetry** operation using the exact buttons and menus on the website.

---

## 1. Getting Around: Navigation & Menus

### Desktop Navigation (Left Sidebar & Top Bar)
- **Top Search Bar (`Search title, author, genre, or ISBN...`)** + **`⌘K` Shortcut:** Press `⌘K` (Mac) or `Ctrl+K` (Windows/Linux) anywhere to open the **Command Palette** and jump straight to any book, page, or action.
- **Top-Right Action Controls:**
  - **Sync / Mode Pill (`Cloud Ready` / `Local Mode`):** Shows whether your session is using local device storage or synced with Firebase (`helix-reader-v2`).
  - **🌙 Quick Theme Toggle (`#quick-theme-btn`):** Switches instantly between Warm Atelier Ivory (light) and Deep Charcoal (dark).
  - **Offline Downloads Drawer (`📥`):** Quick access to offline downloaded volumes stored in your browser.
  - **Account Chip (`.profile-chip-btn`):** Opens your Profile Menu.

### Mobile Navigation (`<= 900px`)
- **Bottom Bar:** Quick taps for **Home**, **Discover**, **Browse**, **Library**, and **More**.
- **More Button:** Opens the **All Sections** grid with every secondary workspace (**⌘K Quick Palette**, **Helix Universe**, **Global Search**, **Continue Reading**, **Favorites**, **Collections**, **Reading Activity**, **Reading Wrapped**, **Reading Passport**, **Import Books**, **Knowledge Vault**, **Study Tools**, **Settings**, **Assistant**, and **Developer** when unlocked).

### Every Profile Menu Option (Top-Right Account Chip)
Your Profile Menu adapts cleanly depending on whether you are browsing as a Guest or signed in with an Account (Developer Telemetry links **never** appear here for ordinary readers):

| Mode | Profile Menu Options Available | What Each Option Does |
|---|---|---|
| **Guest Reader** | `Sign In` · `Create Account` · `My Library` · `Reading Activity` · `Settings` | Opens `#auth-page` on Sign In / Register tabs, or jumps straight to shelves, reading stats, and Settings. |
| **Signed-In User** | `My Profile` · `My Library` · `Reading Activity` · `Settings` · `Sign Out` | Opens your profile & goal card (`My Profile`), jumps to shelves/stats/settings, or signs out cleanly (and locks any active Developer session). |

---

## 2. Page-by-Page Walkthrough

### A. Editorial Homepage (`Home`)
![Helix Reader V3 Desktop Homepage](screenshots/v3_after_home_desktop.png)

1. **Hero Search Deck:** Filter searches by `All Fields`, `Title`, `Author`, `Subject`, or `ISBN`, or tap quick chips (`⌘K Quick Palette`, `Full-Text Classics`, `Philosophy`, `Helix Universe`, `Import EPUB / PDF`).
2. **Featured Exhibition Stage (Right / Top Obsidian Card):** Browse curated featured volumes with **Read Now**, **Save Book**, **Quick Preview**, **Explore Library**, and `<` / `>` slide arrows.
3. **Reading Desk (`Continue Reading` & `Reading Challenge`):** Resume your current book in one click, or adjust your annual book target using `-` / `+`.
4. **Curated Discovery Shelves:** Scroll through **Timeless Masterpieces**, **Discover Something New**, **Explore by Mood** (interactive mood chips), **Explore Genres**, **World Literature**, **Hidden Gems**, **Short Reads**, **Academic & Educational Books**, **Explore Authors**, and **Curated Reading Collections**.

---

### B. Discover & Universal Search (`Discover`, `Browse Books`, `Global Search`)
1. Open **Browse Books** (or type into any search bar) to query **curated full texts** plus **live open-access global catalogues** (**Open Library**, **Internet Archive**, **OpenAlex OA Books**, **Crossref**, **Wikisource**, **Apple Books**, **Google Books**, and **Gutendex / IA Gutenberg Mirror**).
2. **Switch Views:** Toggle **`⊞ Grid View`** or **`☰ List View`**. In List View, books with multiple editions include an inline **`Switch Edition`** selector.
3. **Filter Results:** Narrow by Field (`All Fields`, `Title`, `Author`, `Subject`, `ISBN`, `Publisher`), **Genre**, **Language**, **Publication Era**, and **Availability**.
4. **Honest Availability Strip & 8 Access Badges:** Every result honestly separates searchable metadata from readable text:
   - `Full Book Available` / `Public Domain` → Opens complete chapters directly inside **Studio Reader** (e.g., all 40 bundled `RES-*.json` classics + live Wikisource/IA full texts).
   - `Open Access` → Verified open PDF/OA monograph link or reader view.
   - `Authorized Preview` → Official publisher/Google preview.
   - `Borrow Available` → External lending link (e.g., Internet Archive Open Library borrow).
   - `Purchase Available` → External bookstore link (e.g., Apple Books / Google Books).
   - `Metadata Only` → Bibliographic record only (never faked as a readable book).
   - `Personal Import` → Your private local EPUB/PDF/HTML/MD/TXT import.

---

### C. Book Details (`Click Any Cover / Title`)
- Shows edition-matched cover art, author & era metadata, **8-state availability badge**, legal reading links, edition switcher, academic citation preview (`APA / MLA / Chicago`), comprehension quiz shortcut, and **`Explore in Universe`** launch button.
- Action buttons adapt honestly: **`Read Full Book`** appears only when verified complete chapters exist; otherwise you see **`Read Preview`**, **`Borrow Online`**, or bibliographic metadata links.

---

### D. Flagship Studio Reader (`Read Full Book` / `Read Preview`)
![Studio Reader Double Spread](screenshots/v3_reader_desktop_double.png)

#### Top Reader Toolbar (Left to Right)
- `← Back`: Exits Reader cleanly while saving exact reading position.
- `☰ Chapters`: Opens **Table of Contents** drawer for instant chapter navigation.
- Progress bar & estimated remaining chapter/book time (`% · ~Xh Ym left`).
- `🔍`: **Search Inside Book** (runs fast Web Worker search across all chapters).
- `🔖`: **Bookmark** the current chapter & position.
- `📝`: Opens **Bookmarks & Notes** drawer.
- `✨`: Opens offline **Study Companion** (chapter extractive summary, vocabulary, character notes, and comprehension quiz — clearly badged `Original Text Unchanged`).
- `🔊`: Opens **Narration & Soundscapes** (Web Speech **Text-to-Speech**: Play/Pause, Next/Previous paragraph, Voice & Language selector, `0.75x–1.75x` speed, Sleep Timer, and ambient rain/library soundscapes).
- `Aa`: Opens sticky **Studio Design & Ergonomics** drawer:
  - **7 Reading Surfaces:** *Paper White*, *Warm Sepia*, *Soft Grey*, *Forest Green*, *Midnight Black*, *High Contrast*, *OLED Black* + custom background swatch + **Reset** button.
  - **Typography & Layout:** *Lora*, *EB Garamond*, *Atkinson Hyperlegible*, *Plus Jakarta Sans*, *JetBrains Mono*; Font Size (`14px–30px`); Font Weight; Line/Paragraph Spacing; Margins; Width; Left/Justify alignment; **Single Page**, **Double Spread** (`>= 980px`), or **Continuous Scroll**; Drop Caps; Page-Turn Motion; Auto-Hide Bar; Dyslexic Spacing; **Bionic Reading** (`Light 30%`, `Balanced 45%`, `Strong 60%`); and adjustable **Reading Ruler**.
- `📜`: Generates **APA / MLA / Chicago** citations.
- `👁️` / `⛶`: **Focus Mode** & **Fullscreen**.

#### Keyboard Shortcuts & Text Selection
- **Keyboard:** `ArrowLeft`/`ArrowRight` (turn page/scroll), `b` (toggle Bionic Reading), `t` (Table of Contents), `m` (Bookmark), `[` / `]` (decrease/increase font size), `f` (Fullscreen), `Esc` (close panels).
- **Select Any Text Passage:** Pops up the floating Selection Toolbar (`Yellow / Green / Blue / Pink Highlight`, `Note`, `Bookmark`, `Search in Book`, `Copy`, `Dictionary Lookup`).

---

### E. Personal Library, Smart Bookshelf, Importer & Analytics

![Smart Bookshelf Desktop View](screenshots/v3_bookshelf_desktop.png)

- **My Library (`#library-page`):** Opens directly onto **Smart Bookshelf (Visual Bookshelves)**:
  - Drag and drop book cards onto **Currently Reading**, **Want to Read**, **Completed**, **Favorites**, or **Custom Collections** (or use the accessible **`Move ▾`** menu on each card).
  - Manage **Downloaded (Offline Copies)** and **Imported Books (Local Private)** stored safely inside your browser's `IndexedDB`.
  - Switch top tabs for **Highlights & Notes**, **Vocabulary**, and **Achievements**, or export a full **Library Backup (`.json`)**.
- **Collections (`#collections-page`):** Dedicated view for creating, renaming, filtering, and curating custom bookshelves.
- **Import Books (`#importer-page`):** Import private `.EPUB` (with illustrations & cross-chapter endnotes), `.PDF` (`PDF.js` page rendering + text layer), `.HTML`, `.MD`, or `.TXT` files. **Privacy Guarantee:** Personal imported files remain strictly local in your browser (`IndexedDB`) and are never uploaded to servers.
- **Reading Activity (`#activity-page`):** View active reading minutes, streaks, daily 7-day & 6-month charts, and customize daily/annual goals.
- **Study Tools (`#tools-page`):** Standalone **Book Summarizer & Readability**, **Lexical Dictionary**, and **Author Explorer**.

---

## 3. Signature Features Guide

### 1. Helix Universe (`Sidebar -> Helix Universe`)
![Helix Universe Knowledge Graph](screenshots/v3_universe_desktop.png)
- Explore books, authors, genres, subjects, and historical periods in an interactive **Force-Directed Canvas** (or toggle **`Structured List`** for keyboard/screen-reader navigation).
- **Verified vs. Inferred Clarity:** Solid links represent factual metadata (`Author`, `Genre`, `Subject`, `Era`); dashed links represent contextual/thematic groupings (never claimed as direct historical influence).
- Click **`+ Expand Network (+1 Hop)`**, **`Discover Live Neighbors`** (Open Library), or add your own **Personal Knowledge Connection** in the right inspector.

### 2. Knowledge Vault (`Sidebar -> Knowledge Vault`)
![Knowledge Vault Visual Graph](screenshots/v3_vault_desktop_graph.png)
- Unifies your Highlights, Margin Notes, Bookmarks, Saved Vocabulary, and Custom Reading Insights into one searchable Personal Knowledge workspace.
- Switch between **`Unified Stream`**, **`By Book`**, and **`Visual Vault Graph`**; link insights across different books; click **`Open in Reader`** to jump directly to the saved passage; export safely to Markdown (`.md`) or JSON (`.json`).

### 3. Reading Passport (`Sidebar -> Reading Passport`)
![Reading Passport World Map](screenshots/v3_passport_desktop.png)
- Interactive 22-pin World Literature SVG Atlas.
- Use **Map Lens** buttons (**`All Geography`**, **`Author Nationality`**, **`Publication Origin`**, **`Fictional Setting`**) or the Original Language dropdown to explore regional classics without fabricated origins.
- Completing real volumes automatically stamps countries and advances **Continents**, **Countries**, and **Languages** milestones.

### 4. Reading Wrapped (`Sidebar -> Reading Wrapped`)
![Reading Wrapped Annual Poster](screenshots/v3_wrapped_desktop.png)
- Generates **Monthly** and **Annual** reading summaries strictly from your recorded completions, minutes, streaks, genres, authors, languages, and regions.
- Pick from 3 Share Card themes (**Forest Obsidian**, **Atelier Ivory**, **Midnight Ink**) and export via **`Download Share Card (.png)`** or **`Copy Summary`** — private notes and personal account identifiers are stripped automatically.

---

## 4. Authentication, Cloud Sync & Account Settings

1. Click **`Account Chip -> Sign In`** (or `Create Account`) to open `#auth-page`.
2. Sign in with **Google OAuth**, **GitHub OAuth**, or **Email & Password**, reset forgotten passwords (`Forgot Password?`), or continue as **Guest Reader**.
   - If you already signed up with Email and later click Google/GitHub with the same email, follow the on-screen **Duplicate Email Detected** banner to link both providers cleanly (`Settings -> Link Google Account / Link GitHub Account`).
3. Inside **Settings (`#settings-page`)**:
   - Update your Display Name or Account Password, trigger **`Sync Cloud Now`**, resend Firebase verification email, or **Export / Restore** JSON backups.
   - Manage the three clear privacy consent checkboxes:
     1. *Optional Local Sign-In Log (offline only)*
     2. *Consent to Sync Highlights & Notes to Cloud Firestore*
     3. *Consent to Send Sanitized Diagnostic Logs* (stripped of emails, passwords, tokens, notes, highlights, and search queries).
   - Permanently erase data anytime with **`Delete All Local Data`** or **`Delete Account`**.

---

## 5. Developer Mode, Account Provisioning & Live Telemetry (`monitor.html`)

![Live Observability Console](screenshots/v3_monitor_desktop.png)

### Why Developer Mode Cannot Be Bypassed by Visitors
Helix Reader enforces **server-side Firebase Custom Claims** (`admin === true || developer === true`) on project `helix-reader-v2`. Ordinary visitors, guests, and browser `localStorage` tweaks cannot unlock Developer Settings or read centralized Firebase Realtime Database telemetry logs.

### One-Time Developer Account Provisioning
1. Register a real Email + Password account on the website (`#auth-page -> Create Account`).
2. Locate your **User UID** (or email) in **Firebase Console → `helix-reader-v2` → Authentication → Users**.
3. Download a temporary Service Account JSON key (*Project Settings → Service Accounts → Generate New Private Key*) to a private directory **outside** the repository (never commit keys!).
4. Assign the custom claim from your terminal:
   ```bash
   export GOOGLE_APPLICATION_CREDENTIALS="/path/to/private-helix-reader-v2-key.json"
   npm --prefix /tmp/helix-admin install --no-save firebase-admin
   NODE_PATH=/tmp/helix-admin/node_modules node scripts/set_admin_claim.mjs "<YOUR_EMAIL_OR_UID>" true
   ```

### Entering, Operating & Exiting Developer Mode
1. **Enter:** Go to **Settings → Developer Access → `Enter Developer Mode`** (or click the top-left **Helix Reader** logo 5 times) and sign in with your provisioned Firebase Developer Email + Password.
2. **Developer Control Centre (`Sidebar -> Developer`):**
   - **System Information:** Version (`3.0.0`), build release, Service Worker scope.
   - **Feature Flags:** Toggle diagnostics HUD, debug logs, optical typography experiments, or offline simulation.
   - **Firebase & API Diagnostics:** Run live round-trip health checks and inspect provider circuit breakers.
   - **Storage & Cache Inspector:** Inspect redacted `localStorage`, IndexedDB offline books, Cache Storage buckets, or export sanitized JSON diagnostics.
3. **Live Observability Console (`Open Live Monitor Dashboard (monitor.html)`):**
   - Switch between **Local Browser Channel** (same-browser live cross-tab feed) and **Firebase RTDB Live Stream** (live multi-session diagnostics from `helix-reader-v2`).
   - Inspect 8 KPI cards, `p50 / p95` latencies, 6 real-data SVG charts, Provider Health Matrix, Severity/Component/Time filters, Search (`/`), Pause (`p`), and sanitized CSV/JSON exports.
4. **Exit:** Click **`Exit Developer Mode`** in Developer Control Centre, Settings, or `monitor.html` (sessions also auto-expire after **30 minutes**). Exiting revokes RTDB listeners and re-locks `monitor.html`.

---

## 6. Quick Troubleshooting

- **A book shows `Borrow Available` or `Metadata Only` instead of `Read Full Book`:** Only public-domain works with verified open full text open directly in Studio Reader; copyrighted titles link legally to publisher previews, external lending, or stores.
- **Google or GitHub popup didn't finish:** Popups blocked on strict mobile browsers automatically fall back to `signInWithRedirect`; return to the same origin tab to finish sign-in. Also verify `helix-reader-v2.firebaseapp.com` is listed in your authorized OAuth domains.
- **`Missing Developer Claim` error when entering Developer Mode:** Your Firebase account exists, but hasn't yet been granted `admin` / `developer` custom claims via `scripts/set_admin_claim.mjs`.
- **Running locally without Python / Server:** For full ES/fetch/SW support, run `node tests/playwright/serve_subpath.mjs` and open `http://127.0.0.1:4173/helix-reader-clone/index.html`.

---

## 7. V3.0 Complete Feature Directory (Phases 1–13)

| Phase | Feature | How to Open & Use It |
|---|---|---|
| **1** | **Semantic Smart Search** | Type natural-language plot descriptions, themes, typos, or ISBNs into the Top Search Bar or **Browse Books**. Autocomplete & relevance ranking work automatically. |
| **2** | **AI Reading Companion** | Inside **Studio Reader**, click the **✨ Assistant** toolbar button (or select text → **Explain**) to ask questions at Beginner/Intermediate/Advanced depth with `[Ch. X · ¶Y]` citations. |
| **3** | **Spoiler-Free Recaps** | Inside **Studio Reader**, open the **Recap** tab in the Reading Assistant drawer to summarize what you have read so far without spoiling skipped or unread chapters. |
| **4** | **Interactive Character Universe** | Inside **Studio Reader**, click the **Characters** button to view an interactive, spoiler-safe relationship graph (or toggle the accessible Character List). |
| **5** | **Interactive Story Timelines** | Inside **Studio Reader**, click **Timeline** to explore chronological or reading-order events, jump to `[Ch. X · ¶Y]` passages, or inspect characters. |
| **6** | **Universal Language Reader** | Inside **Studio Reader**, click **Translate** to switch between Original, Side-by-Side, and Translated views across 23 supported languages (with RTL support and IndexedDB caching). |
| **7** | **Cinematic Immersive Reading** | Inside **Studio Reader**, choose an atmosphere from the **Env** selector (15 scenes + optional ambient audio, blur/intensity, and reduced-motion toggle). |
| **8** | **Intelligent Audiobooks** | Inside **Studio Reader**, click **🔊 Listen** to play continuous chapter narration with speed/voice controls, sleep timer, and LibriVox support where available. |
| **9** | **Personal 3D Library** | Go to **My Library → `🏛️ Enter My 3D Library`**, choose from 6 3D rooms, click books to inspect/open, or toggle **2D Fallback** / **Return to Conventional Library**. |
| **10** | **Helix AI Study Studio** | Inside **Studio Reader**, click **🎓 Study Studio** to generate grounded SM-2 flashcards, 7-type adaptive quizzes, concept maps, and study notes. |
| **11** | **Collaborative Reading Rooms** | Sign in with Firebase Auth, open **Sidebar → Reading Rooms**, create a public/private room or join by invite code, chat, run polls, and share flashcards with Spoiler Shield. |
| **12** | **Intelligent Discovery** | Open **Sidebar → Discover** to browse **For You** (explainable picks), **Mood Discovery** (12 moods), **Reading Pathways** (11 subjects), **Explore & Gems**, and **Preferences & Privacy**. |
| **13** | **Installable PWA & Offline Mode** | Open **Settings → Install App & Offline Capabilities** to install Helix Reader on supported platforms. Open **My Library → Downloaded** to manage offline queues, storage quota, and offline reading. |
