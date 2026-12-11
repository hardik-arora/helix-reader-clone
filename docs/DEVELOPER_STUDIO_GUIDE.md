# Helix Developer Studio — Setup & Operator Guide

This guide explains in plain language how **Developer Mode**, **Developer Settings**, and the **Live Observability Console (`monitor.html`)** work on the authorized clone project (`helix-reader-v2`).

---

## 1. Security Model (Why Client Toggles Never Unlock Developer Mode)

- Editing browser `localStorage` flags (`helix_v2_dev_mode`) does **not** unlock Developer Mode or grant database read permissions.
- Developer privileges require a real **Firebase Email/Password sign-in** on `helix-reader-v2` whose account holds a **server-assigned Firebase Custom Claim** (`admin === true` or `developer === true`).
- Both `firestore.rules` and `database.rules.json` reject centralized telemetry reads (`401 Permission Denied`) for guests and ordinary signed-in users.
- Developer sessions expire automatically after **30 minutes** (`DEV_SESSION_TTL_MS`), and clicking **Exit Developer Mode** immediately revokes listeners and signs out the privileged auth session.

---

## 2. Step-by-Step Developer Account Provisioning (One-Time Setup)

1. Open your clone website (`index.html#auth`) and switch to **Create Account**.
2. Register your developer account with **Email + Password** (note the confirmation email sent by Firebase `helix-reader-v2`).
3. Open Firebase Console -> **helix-reader-v2** -> **Build -> Authentication -> Users** and copy your account **User UID** (or use your email).
4. Download a temporary **Service Account JSON** key for **helix-reader-v2** (*Project Settings -> Service Accounts -> Generate New Private Key*) to a private folder **outside** this Git repository (never commit keys!).
5. Assign the server-side `admin` + `developer` Custom Claims locally using the included helper:
   ```bash
   export GOOGLE_APPLICATION_CREDENTIALS="/path/to/private-helix-reader-v2-key.json"
   npm --prefix /tmp/helix-admin install --no-save firebase-admin
   NODE_PATH=/tmp/helix-admin/node_modules node scripts/set_admin_claim.mjs <YOUR_EMAIL_OR_UID> true
   ```
6. You can revoke the privilege anytime by passing `false` instead of `true`.

---

## 3. Entering & Exiting Developer Mode

### Entering Developer Mode
1. Open the website and click **Settings** in the left sidebar (or **More -> Settings** on mobile).
2. Scroll to **Developer Access** and click **Enter Developer Mode** (shortcut: click the top-left **Helix Reader** brand logo 5 times).
3. Sign in with your provisioned Firebase developer **Email** and **Password**.
4. Once verified, the header badge (`🛠️ Dev Mode Active`) and sidebar link **Developer** unlock for 30 minutes.

### Exiting Developer Mode
- Click **Exit Developer Mode** at the top of **Developer Control Centre**, inside **Settings -> Developer Access**, or inside `monitor.html`.
- This tears down all privileged Realtime Database listeners, clears developer session state, and locks `monitor.html` behind `#mon-auth-gate`.

---

## 4. Operating Every Developer Studio Panel

### Developer Control Centre (`index.html#developer`)
- **System Information:** Shows App Version (`3.0.0`), Build ID, Git branch/release (`helix-v3-premium (v3.0.0-rc1)`), environment, browser/OS, uptime, and Service Worker registration scope.
- **Feature Flags:** Toggle `Debug Logging`, `Performance Monitoring`, `Reader Diagnostics HUD`, `Experimental Open Access Sources`, `Experimental Optical Kerning`, or `Offline Fetch Simulation`.
- **Firebase Health & Auth Diagnostics:** Runs live round-trip latency probes to Firestore & Singapore RTDB, checks server custom claims, or allows connecting a local Firebase Emulator (`127.0.0.1:9099/8080/9000`).
- **API Diagnostics:** Probes external book providers (`Open Library`, `Google Books`, `Gutendex`, `Wikisource`, `DOAB`, `Standard Ebooks`, etc.) and resets cooldown circuit breakers.
- **Storage & Cache Inspector:** Inspects sanitized `localStorage` keys (automatically redacting user state, emails, tokens, notes, highlights, and searches), IndexedDB offline book bytes, and Service Worker Cache Storage buckets.
- **Reader Diagnostics & Health Checks:** Shows active reading engine, anchor position, pagination count, load/render duration, HTML sanitizer self-test, CSP check, and Service Worker isolation check.
- **Sanitized Exports:** Downloads `helix-diagnostics-YYYY-MM-DD.json` or full `helix-health-report-YYYY-MM-DD.json` without any PII.

### Live Observability Console (`monitor.html`)
- **Source Selector:** Switch between **Local Browser Channel** (same-origin cross-tab updates via `BroadcastChannel`) and **Firebase RTDB Live Stream** (cross-device live diagnostics from consenting sessions on `helix-reader-v2`).
- **KPI Strip (8 Tiles):** Firebase connection state, active sessions & event buffer count, API requests (`OK / Fail`), Latency `p50 / p95` percentiles, Cache Efficiency %, Reader init average, Cloud Sync status, and error totals.
- **Charts & Provider Health Matrix:** Real measured SVG area/bar visualizations for API Latency, Error Rate, Search Volume, Reader Init Speed, Cache Efficiency Ratio, and Event Frequency plus per-provider adapter status cards.
- **Log Inspector & Controls:** Filter by free-text search (shortcut `/`), Severity (`DEBUG`–`CRITICAL`), Component, Category, and Time Window (`5m`, `1h`, `24h`, `All`); Pause/Resume (shortcut `p`), toggle Auto-Scroll, inspect sanitized JSON payload modals (`Details`), or export redacted JSON / CSV.

---

## 5. Observability Privacy Guarantees

- Centralized telemetry only uploads if a user opts in via Settings consent checkbox.
- Telemetry strictly records **non-identifying** `correlationId` (`sess-xxxxxxxx`) and `serverTimestamp`.
- Both client sanitization (`HelixTelemetry.sanitizeMeta`) and server security rules (`database.rules.json` + `firestore.rules`) reject and strip passwords, PINs, tokens, secrets, raw search queries, emails, keystrokes, private notes, highlights, and book contents.
