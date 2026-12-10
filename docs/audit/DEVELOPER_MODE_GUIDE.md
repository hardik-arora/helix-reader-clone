# Helix Reader V2 — Developer Mode Security & Complete Access Guide

## How Developer Mode Works (No Hardcoded Passwords)

In the initial baseline (`8c4bc51`), Developer Mode relied on a legacy hardcoded plaintext passcode directly inside frontend JavaScript. **That vulnerability has been completely removed.**

Now, Developer Mode uses **dual-layer isolated authentication** (`src/js/firebase.js` + `src/js/devtools.js`):
1. Clicking **Enter Developer Mode** opens an isolated Firebase Secondary Auth instance (`devAppInst` / `helixDevAdmin`), so unlocking Developer Mode never interferes with an ordinary reading session (or vice versa).
2. Firebase issues an ID token, and Helix checks server-enforced **Firebase Custom Claims** (`token.claims.admin === true || token.claims.developer === true`).
3. Ordinary registered users **cannot** unlock Developer Mode or read RTDB telemetry (`auth/missing-developer-claim`), and editing `localStorage.setItem('helix_v2_dev_mode', 'true')` is ignored (`CONTEXT_1_GUEST` & `CONTEXT_2_NORMAL_USER` verified).
4. Developer sessions auto-expire after **`30` minutes** (`DEV_SESSION_TTL_MS`), and clicking **Exit Developer Mode** immediately revokes all `activeAdminTelemetryUnsubs` RTDB listeners.

---

## Step-by-Step Beginner Guide: Provisioning & Using Your Developer Account

### Step 1 — Create Your Account in Firebase (One Time Only)
1. Open the website locally (`http://localhost:8080/helix-reader-clone/`) or live (`https://hardik-arora.github.io/helix-reader-clone/`).
2. Click **Guest Reader** (top-right) → **Sign In** → **Create Account** tab.
3. Register with your **Email + Password** (or check Firebase Console → **Authentication → Users** in project `helix-reader-v2` to copy your account's **User UID**).

### Step 2 — Grant Yourself Server-Side Developer Privileges (Private Local Machine Only)
*(Never commit any `.json` key file to GitHub!)*
1. Go to [Firebase Console (`helix-reader-v2`)](https://console.firebase.google.com/project/helix-reader-v2/settings/serviceaccounts/adminsdk) → **Project Settings → Service accounts → Generate new private key** and save the `.json` file outside your Git repository (for example `~/Downloads/helix-reader-v2-adminsdk.json`).
2. Run in terminal inside `helix-reader-clone`:
   ```bash
   npm install firebase-admin --no-save
   GOOGLE_APPLICATION_CREDENTIALS=~/Downloads/helix-reader-v2-adminsdk.json \
     node scripts/set_admin_claim.mjs YOUR_FIREBASE_USER_UID true
   ```
3. You should see confirmation: `Updated custom claims ... { admin: true, developer: true }`.

### Step 3 — Enter & Use Developer Mode
- **Option A (Recommended UI Path):** Scroll to the bottom of **Settings** (`#sb-settings`) → click **Enter Developer Mode** → sign in with that developer email & password in the modal (`docs/audit/screenshots/audit_settings_1440.png`).
- **Option B (Shortcut):** Rapidly click the **HELIX READER** logo in the top-left sidebar **5 times**, then enter your developer email & password.
- Once unlocked:
  - A **`🛠️ Dev Mode Active`** pill appears in the top bar.
  - **Developer Settings** appears in the sidebar (`#sb-developer`) showing 6 panels: System Info, Firebase Diagnostics, API Provider Health, Storage & Offline Manager, Reader Diagnostics, and Feature Flags.
  - **Open Live Monitor ↗** opens `monitor.html` into centralized Singapore RTDB streaming.
- **To Exit:** Click **Exit Developer Mode** inside Settings, Developer Settings, or the **Lock** button inside `monitor.html`.

---

## Security Acceptance Results (`tests/security_contexts_test.mjs`)

| Test Context | Tested Behavior | Verification Result |
|---|---|---|
| **Context 1: Guest** | Sidebar `Developer Settings` & topbar pill hidden; `localStorage` tamper ignored; `#mon-auth-gate` locks workspace; unauthenticated Firestore (`403`) & RTDB (`401`) denied. | **PASS** |
| **Context 2: Ordinary Signed-In User** | Real email user without `admin`/`developer` claim receives `auth/missing-developer-claim`; direct RTDB telemetry read rejected (`401`/`403`); sanitized RTDB write from consenting session verified via CLI. | **PASS** |
| **Context 3: Developer Lifecycle** | Wrong password rejected; gate stays active until claim confirmed; active badge & `30m` session TTL + Exit listener revocation verified. | **PASS (Interactive Claim Login BLOCKED without local owner key)** |
