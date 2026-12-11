# Helix Reader V2 — Beginner User & Operator Manual

Welcome! This plain-English guide explains how to open Helix Reader V2 and use every feature safely.

---

## 1. Opening the Website

- **Deployed Public Clone Website:** `https://hardik-arora.github.io/helix-reader-clone/`
- **Local Testing Server (from your computer):**
  ```bash
  cd /path/to/helix-reader-clone
  python3 -m http.server 8080
  ```
  Then open **`http://localhost:8080/helix-reader-clone/`** in Chrome/Safari *(recommended: use `localhost` instead of `127.0.0.1` when testing Google/GitHub sign-in popups, because `localhost` is an authorized Firebase domain)*.

---

## 2. Signing In, Guest Mode & Account Safety

1. On the Login screen *(or by clicking **Guest Reader** top-right → **Sign In**)*:
   - **Continue as Guest Reader →**: Starts immediately with zero sign-up. Books, bookmarks, highlights, and imported files save privately inside your browser.
   - **Email & Password (`Sign In` / `Create Account`)**: Syncs your reading progress, library shelves, collections, and reading goals to your private Firebase account (`helix-reader-v2`).
   - **Forgot Password?**: Sends an official Firebase password reset email.
   - **Continue with Google / Continue with GitHub**: Opens an official Firebase OAuth popup window.
2. **Important Privacy Controls (`Settings` top-left sidebar → scroll down):**
   - Highlights & Notes stay **off the cloud by default** unless you tick **Consent to Sync Highlights & Notes to Cloud Firestore**.
   - Telemetry logs are also **off by default** unless you tick **Consent to Send Sanitized Diagnostic Logs**.
   - Your personal imported `.epub` / `.pdf` / `.txt` books **never leave your computer**.

![Helix Reader Authentication Screen](screenshots/audit_auth_1440.png)

---

## 3. Finding & Opening Books (Home, Discover & Global Search)

1. **Home Screen:** Browse the `"Every book is another life."` spotlight slider, click **Quick Preview** for an instant opening excerpt, **Book Details** for editions and licenses, or **Read Now** to begin reading immediately.
2. **Global Search & Browse Books (`#sb-browse` / top search bar):**
   - Type any title, author, topic, or `isbn:9780141439518` / `author:Austen` prefix.
   - Filter results by **Language**, **Provider**, **Era**, **Genre chip**, or **Availability** (`Full Book Available`, `Public Domain`, `Open Access`, `Borrow Available`, `Preview Available`, `Purchase Available`, `Metadata Only`, `Personal Import`).
   - Look for honest availability badges: clicking **Read Full Book** opens complete verified chapters in Studio Reader; **Borrow** or **Preview** links safely to external Open Library / Internet Archive / Google Books pages.

![Home Page at 1440px](screenshots/audit_home_1440.png)

![Browse Catalog Filters & Grid](screenshots/audit_browse_1440.png)

![Book Details & Actions](screenshots/audit_details_1440.png)

---

## 4. Importing Your Own Ebooks (`Import Books`)

1. Click **Import Books** in the left sidebar (`#sb-importer`).
2. Drag & drop (or pick) any `.epub`, `.pdf`, `.txt`, `.html`, or `.md` file from your device.
3. Wait a second while Helix safely extracts chapters, metadata, and the cover artwork (malicious scripts and oversized zip archives are blocked automatically).
4. Click **Read** — your private file opens straight into Studio Reader!

---

## 5. Mastering Studio Reader Controls

![Studio Reader with Bionic Reading](screenshots/audit_reader_1440.png)

When any book is open:
- **Turn Pages & Navigate:** Use `←` / `→` keyboard arrows, click left/right page arrows, swipe on mobile/tablet, or tap **`☰ Chapters`** (top-left) to jump to any chapter.
- **Themes & Typography (`Aa` & palette icon, top-right):**
  - Switch between `7` reading themes (`Paper White`, `Warm Sepia`, `Soft Grey`, `Forest Green`, `Midnight Black`, `High Contrast`, `OLED Black`) or pick a custom background tint.
  - Pick from `5` fonts including **`Atkinson Hyperlegible`** (accessibility-first typeface), adjust size (`14px`–`30px`), line height, margins, alignment, Single Page vs Double Book Spread vs Continuous Scroll, and LTR/RTL direction. Your reading location stays anchored when changing settings!
- **Bionic Reading (Sparkles Icon):** Highlights leading word stems (`Light` / `Balanced` / `Strong` intensity) to help eye tracking.
- **Listen Aloud (Speaker Icon):** Uses your browser's built-in voice synthesis (`Play`/`Pause`, speed `0.75x`–`1.75x`, sleep timer, next/previous paragraph).
- **Highlights, Notes, Dictionary & Bookmarks:** Select any text in a book to highlight it in 4 colors, attach a margin note, save to your Vocabulary list, define words, or pin exact passage bookmarks (`🔖`).
- **Search Inside Book (`🔍`):** Searches across every chapter via background Worker without freezing the screen.
- **Read Offline:** On any Full Book Details page, click **Save Offline** (`Book Details -> Save Offline`) to cache it inside IndexedDB so you can read on flights or without Wi-Fi (`audit_library_1440.png` shows the **Downloaded** tab).

![My Library Shelves](screenshots/audit_library_1440.png)

---

## 6. Mobile & Tablet Use

On phones (`375px`) and iPads (`768px`–`820px`), the left sidebar automatically folds into a thumb-friendly bottom bar (**Home**, **Discover**, **Browse**, **Library**, **More**):

![Mobile Home View 375px](screenshots/audit_mobile_375.png)

![Tablet View 820px](screenshots/audit_ipad_820.png)

---

## 7. Entering Developer Mode & Live Telemetry (Administrators Only)

1. Ordinary users will never see Developer Tools or telemetry feeds in their profile menu.
2. To open Developer Mode as an administrator:
   - First ensure your Firebase account UID has `{ admin: true, developer: true }` assigned once on your local machine via `scripts/set_admin_claim.mjs` (full steps in [DEVELOPER_MODE_GUIDE.md](DEVELOPER_MODE_GUIDE.md)).
   - Open **Settings**, scroll to **Developer Access** at the bottom, click **Enter Developer Mode** *(or click the sidebar **HELIX READER** logo 5 times)*.
   - Enter your authorized Developer Email & Password and click **Enter Developer Mode**.
3. You now unlock the **Developer Settings** workspace (`🛠️ Dev Mode Active` badge) and **Open Live Monitor ↗** (`monitor.html`), which automatically relock after `30 minutes` or when clicking **Exit Developer Mode**.

![Developer Authorization Dialog in Settings](screenshots/audit_settings_1440.png)

![Monitor Auth Gate at monitor.html](screenshots/audit_monitor_gate_1440.png)
