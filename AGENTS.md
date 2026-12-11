# AGENTS.md — Persistent Development Instructions for Helix Reader

## Repository & Deployment Boundaries
- **Authorised Repository ONLY**: `https://github.com/hardik-arora/helix-reader-clone`
- **Active Development Branches**: `helix-v3-premium` (V3 redesign branched from `helix-v2` at `49d77fc` / tag `v2-recovery-checkpoint`) & `helix-v2`
- **Authorised Clone Firebase Project ONLY**: `helix-reader-v2` (`https://helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app`, free Spark plan ONLY)
- **Strictly Forbidden**:
  - NEVER modify, commit, push, deploy, or alter configuration for `hardik-arora/helix-reader` (the original upstream repository).
  - NEVER write to, mutate, or connect to the original project's production Firebase (`helix-reader-8dba9`), CounterAPI (`helixreader`), or ExtendsClass bin (`ffaaeaa`).
  - NEVER enable paid Firebase billing/Blaze resources without explicit user permission.
  - NEVER commit secrets, Service Account keys, GitHub Client Secrets, passcodes, or credentials.
  - NEVER force-push, delete branches, or bypass repository protections.
  - NEVER merge to `main` or deploy without explicit user authorization.

## Mandatory Preserved Features (Non-Negotiable)
No future development milestone may remove, hide permanently, or disable any of the following features without explicit user authorization:
- **Developer Settings** & **Authenticated Developer Mode** (unlockable ONLY via genuine Firebase Email/Password Authentication or Reauthentication with server-verified Firebase Custom Claims `admin === true || developer === true` + bounded session TTL & active listener revocation on exit — never client-side toggles, hardcoded passcodes, or self-enrolled local passkeys)
- **Live Telemetry Logs** & **Protected Monitoring Dashboard (`monitor.html`)** (including **Firebase-backed real-time monitoring** via `https://helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app`, gated behind `#mon-auth-gate` requiring active Firebase Custom Claims `admin === true || developer === true` before initializing RTDB listeners — never publicly exposed or client-bypassable)
- **Firebase Authentication** & the **Original Login Page Layout** (Google OAuth & GitHub OAuth with popup-blocked redirect handling, Email/Password sign-in & registration, email verification, forgot/reset password, persistent sessions with provider badge, logout, guest mode, clean account management — never imitating third-party credential entry or asking for third-party passwords/PINs)
- **Global Book Discovery** (federated search across Open Library, Google Books, Project Gutenberg/Gutendex, Standard Ebooks, Wikisource, and DOAB without fabricated counts like `"158,000,000+"`, honest provider totals, 8-state availability labels, full-text Internet Archive search resolution for public domain books, and clear `Read Full Book` vs `Read Preview` + external borrow/preview actions)
- **Studio Reader** & reading tools: **Bionic Reading**, **Text-to-Speech**, **Dictionary**, **Highlights**, **Bookmarks**, **Comprehension Quizzes**, **Personal Book Imports**, **Reading Progress**, curated Home genre showcase shelves (`#home-showcase-shelves`), and reading customization.

- **Administrator Security & Clone Isolation**: Client-side Developer Mode toggles or LocalStorage flags are UI convenience ONLY and NEVER constitute administrator security. Centralized telemetry reads must require Firebase Auth server-enforced Custom Claims (`request.auth.token.admin == true` / `auth.token.admin === true`). Connect ONLY to a clone-specific Firebase project or Emulator; never connect to `helix-reader-8dba9`.
- **Observability Privacy & Consent**: Centralized telemetry runs only for consenting users. Telemetry events use non-identifying session correlation IDs and server timestamps, and must NEVER record passwords, auth tokens, API keys, personal emails in logs, keystrokes, private document contents, highlights, notes, or raw search queries (enforced in both `firestore.rules` and `database.rules.json`, including nested `meta` PII prohibition, `severity` allowlist validation, and strict `uid === auth.uid` presence record ownership). Do not portray local browser metrics as global traffic.

## Technical Constraints & Stack
- **Static Hosting**: Must remain 100% compatible with GitHub Pages static hosting (no mandatory server runtime or build step required to open `index.html`).
- **Modular Vanilla Architecture**: Keep `index.html` clean and modularized into `src/css/*.css`, `src/js/*.js`, and `data/*.json` using standard browser-native JavaScript (`defer` or ES modules/classic scripts compatible with both HTTP servers and static hosts) and CSS custom properties.
- **Preserved Python Tooling**: Keep existing Python files (`app.py`, `db_setup.py`, `search.py`, `reading_support.py`, `ai_tools.py`, `verify_flow.py`) working and aligned with `books.json` / `digital_library_starter.csv`.

## Security Standards
- Always escape user-supplied and external API strings with `escapeHtml()` before rendering into DOM HTML.
- Always validate and sanitize external URLs (`http:`/`https:` only) before assigning `href` or `src`.
- Never embed hardcoded developer passcodes or plaintext passwords. Use Web Crypto (`crypto.subtle`) salted PBKDF2/SHA-256 hashing for local account authentication.
- Store large full-text books and imported ebooks in IndexedDB (`HelixReaderDB`), not `localStorage`, to avoid quota failures.

## Verification Checklist (Per Milestone)
1. Review all modified and created files.
2. Run Python verification tests (`python3 verify_flow.py`) if catalog/Python files change, plus automated JS syntax/DOM/browser verification via headless Google Chrome against a local HTTP server.
3. Inspect rendered desktop and mobile viewports for layout, cover rendering, reader functionality, and console errors.
4. Update `docs/PROGRESS.md`, `docs/ARCHITECTURE.md`, and `docs/FINAL_ACCEPTANCE_REPORT.md` (with strict honest PASS/FAIL/BLOCKED/NOT TESTED reporting).
5. Commit changes with descriptive messages and push `helix-v2` exclusively to `origin` (`hardik-arora/helix-reader-clone`).
