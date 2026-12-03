# Clone-Specific Firebase Setup Guide (Helix Reader V2)

Follow these steps to connect a **clone-specific Firebase project** (free Spark plan) to your fork/clone without touching the upstream repository.

---

## 1. Create a Clone Firebase Project
1. Go to the [Firebase Console](https://console.firebase.google.com/) and create a brand-new project (for example `helix-reader-clone-v2`).
2. Keep the project on the **Spark (Free)** plan — do **not** enable billing unless you explicitly decide to scale beyond free quotas.
3. Click **Web (`</>`)** to register a Web App and copy the public `firebaseConfig` object.
   > **Note:** Firebase Web `apiKey` / `appId` values identify your client app and are designed to be public; real data security comes from **Firestore Security Rules**, **Realtime Database Rules**, and **Firebase Auth Custom Claims**. **Never** commit Admin Service Account JSON private keys to this repository.

---

## 2. Enable Firebase Authentication Providers & GitHub OAuth App
1. Open **Build → Authentication → Sign-in method**.
2. Enable **Email/Password** (Email link passwordless can stay off unless needed).
3. Enable **Google** OAuth and set a project support email.
4. **Configure Dedicated GitHub OAuth Application (Required for "Continue with GitHub")**:
   1. In Firebase Console under **Sign-in method → Add new provider → GitHub**, copy the exact **Authorization callback URL** displayed by Firebase (format: `https://<YOUR-CLONE-PROJECT-ID>.firebaseapp.com/__/auth/handler` — also visible inside **Developer Settings → 2b. Firebase Health**).
   2. Open [GitHub Developer Settings → OAuth Apps → New OAuth App](https://github.com/settings/developers).
   3. Set **Application name** (`Helix Reader Clone`), **Homepage URL** (`https://hardik-arora.github.io/helix-reader-clone/`), and paste Firebase's exact **Authorization callback URL** (`https://<YOUR-CLONE-PROJECT-ID>.firebaseapp.com/__/auth/handler`).
   4. Generate a **Client Secret** on GitHub, and paste **only inside Firebase Console → Sign-in method → GitHub** (`Client ID` and `Client secret`). **NEVER** commit the GitHub Client Secret or Service Account credentials to frontend source files (`src/js/`).
   5. Click **Save** in Firebase Console.
5. *(Optional)* Enable **Anonymous** sign-in if you want guest sessions tracked anonymously.
6. Under **Authentication → Settings → Authorized domains**, verify BOTH of the following are present:
   - `127.0.0.1` and `localhost` (local development & headless browser tests)
   - `hardik-arora.github.io` (GitHub Pages clone deployment)
7. *(Account Linking Behavior)* Under **Authentication → Settings → User account linking**, keep **"Link accounts that use the same email"** or rely on Helix Reader's built-in `auth/account-exists-with-different-credential` resolution (`linkOAuthProvider` / `completePendingAccountLink`).

---

## 3. Create Cloud Firestore & Realtime Database
1. **Cloud Firestore**: Click **Create database**, start in production mode, and deploy `firestore.rules` + `firestore.indexes.json` from this repository.
2. **Realtime Database**: Click **Create Database**, choose your region, and deploy `database.rules.json` from this repository.

Deploy rules cleanly via Firebase CLI:
```bash
npm install -g firebase-tools
firebase login
firebase use --add   # select YOUR clone project
firebase deploy --only firestore:rules,firestore:indexes,database
```

---

## 4. Assign Administrator Custom Claims (Required for `monitor.html` Cloud Logs)
Client-side Developer Mode toggles or `localStorage` flags **never** grant administrator privileges. Centralized telemetry logs in both Firestore (`/telemetry/*`) and Realtime Database (`/telemetry_live/*`) enforce `auth.token.admin === true` on Firebase servers.

1. Sign in once in Helix Reader using your admin Google or verified Email/Password account and note your Firebase `uid` from **Authentication → Users** (or Developer Settings → Firebase & Auth Diagnostics).
2. Download a clone-project Service Account key locally **outside the repo** (e.g. `~/secrets/helix-clone-sa.json`).
3. Run:
```bash
export GOOGLE_APPLICATION_CREDENTIALS="$HOME/secrets/helix-clone-sa.json"
npm install firebase-admin --no-save
node scripts/set_admin_claim.mjs <YOUR_FIREBASE_UID> true
```
4. Sign out and sign back in (or click **Refresh Auth Token** in Developer Settings) to pick up the new Custom Claim.

---

## 5. Connect the App to Your Clone Config
You have two options:
- **Option A (Code Config for GitHub Pages Deployment)**: Update `src/js/firebase-config.js` with your clone project's `firebaseConfig` (leaving `useEmulators: false`). The app automatically rejects the upstream production project ID.
- **Option B (Runtime Developer Config)**: Open **Developer Settings → Firebase & Clone Configuration**, paste your clone project's `firebaseConfig` JSON (saved locally in your browser's `localStorage`), and click **Connect / Test Firebase**.

---

## 6. Local Firebase Emulator Suite (Optional Offline Dev)
Running official Firebase emulators requires **Java 17+** and **Firebase CLI**:
```bash
firebase emulators:start --project demo-helix-clone
```
Then toggle **Use Firebase Emulators** inside Developer Settings or set `useEmulators: true` in `src/js/firebase-config.js`. Note: if Java / Firebase CLI is not installed on your machine, Helix Reader automatically operates in clearly labeled **Local Mode** (`BroadcastChannel` cross-tab telemetry + salted PBKDF2 local profiles + IndexedDB storage) while validating security rules locally via `node tests/firebase_rules_test.mjs`.
