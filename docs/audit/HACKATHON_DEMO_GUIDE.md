# Helix Reader V2 — Live Hackathon Demonstration Guide

Use this 5-minute step-by-step script to show judges every standout capability reliably, cleanly, and honestly.

---

## Pre-Demo 2-Minute Checklist

1. Open **`https://hardik-arora.github.io/helix-reader-clone/`** *(or `http://localhost:8080/helix-reader-clone/` via `python3 -m http.server 8080`)*.
2. **Pre-provision once (optional, only if demoing Live Cloud Telemetry):** Make sure your Firebase developer account UID has `{ admin: true, developer: true }` via `scripts/set_admin_claim.mjs` (see [DEVELOPER_MODE_GUIDE.md](DEVELOPER_MODE_GUIDE.md)).
3. Have a sample `.epub` or `.pdf` file ready on your Desktop for Step 3.
4. Keep **Tab 1** on the main Helix Reader app and **Tab 2** ready for `monitor.html`.

---

## 5-Minute Live Demo Script

### Minute 1 — Luxury Editorial Library & Honest Global Search
1. Show the warm ivory **Home** masthead (`"Every book is another life."`), daily literary quote, and featured classic slider (`docs/audit/screenshots/audit_home_1440.png`).
2. Highlight **honest engineering**: point out that Helix replaced inflated synthetic counts with `40` verified complete public-domain classics + live federated search across **Open Library, Internet Archive, Wikisource, Apple Books, OpenAlex, and Crossref** (`8` clear access labels: Full Text, Public Domain, Open Access, Borrow, Preview, Purchase, Metadata Only, Personal Import).
3. Search **`meditations`** or **`frankenstein`** in the top bar and switch **Language** or **Provider** filters cleanly.

### Minute 2 — Reading Studio & Accessibility Superpowers
1. Click **Read Now** on *Pride and Prejudice* (opens real Chapter 1 prose immediately!).
2. Toggle **Bionic Reading** (sparkles icon top-right) — notice bold leading word stems appear instantly **without losing your reading spot**.
3. Open **Typography (`Aa`)** and switch to **Forest Green** or **Midnight Black**, pick **Atkinson Hyperlegible** (accessibility font), or toggle **Double Page Spread** — show instant editorial adaptation.
4. Highlight any sentence to demonstrate **4-Color Highlights**, **Margin Notes**, **Instant Dictionary Lookup**, and **Study Companion Chapter Quiz**.

### Minute 3 — Personal Private Library & Offline First
1. Navigate to **Import Books** (`#sb-importer`) and drag in your sample `.epub` or `.pdf`. Point out **privacy & security**: ZIP-bomb capped, scripts sanitized, PDF.js sandboxed (`isEvalSupported: false`), and private files **never leave the browser** (denied in `firestore.rules`).
2. Go back to a public-domain classic's **Book Details** page (`audit_details_1440.png`), click **Save Offline**, and show it stored in **My Library → Downloaded**.

### Minute 4 — Real Firebase Auth & Privacy-First Cloud Sync
1. Open the login view (`audit_auth_1440.png`) showing **Continue with Google**, **Continue with GitHub**, **Email/Password**, **Forgot Password?**, and **`Clone Firebase Connected · helix-reader-v2`**.
2. Sign into your demo account (or show **Settings**) and toggle a **Theme / Reading Goal** — point out the top-right **☁️ Synced** badge syncing exclusively to `users/{uid}` in Firestore while Notes/Highlights wait for explicit user consent.

### Minute 5 — Secure Developer Mode & Live Telemetry Dashboard (`monitor.html`)
1. First visit `monitor.html` in a fresh guest/ordinary tab (`audit_monitor_gate_1440.png`) to prove `#mon-auth-gate` **blocks ordinary users** and Firebase security rules reject direct unauthorized reads (`401`/`403`) — zero hardcoded passcodes!
2. In **Settings → Developer Access**, click **Enter Developer Mode**, sign in with your custom-claim developer account, and show the **`🛠️ Dev Mode Active`** pill + 6 real diagnostic panels (Firebase latency, Provider API health, Storage inspector, Feature flags).
3. Open **Live Monitor (`monitor.html`)** -> watch live sanitized Singapore RTDB events, KPI cards, and 7 SVG charts update cleanly in real time while private search queries, emails, tokens, and book text remain strictly redacted (`[REDACTED]`).
4. Click **Exit Developer Mode** at the end to demonstrate automatic RTDB listener teardown and session lock!
