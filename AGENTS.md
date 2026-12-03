# AGENTS.md — Persistent Development Instructions for Helix Reader v2

## Repository & Deployment Boundaries
- **Authorised Repository ONLY**: `https://github.com/hardik-arora/helix-reader-clone`
- **Active Development Branch**: `helix-v2`
- **Strictly Forbidden**:
  - NEVER modify, commit, push, deploy, or alter configuration for `hardik-arora/helix-reader` (the original upstream repository).
  - NEVER write to, mutate, or connect to the original project's production Firebase (`helix-reader-8dba9`), CounterAPI (`helixreader`), or ExtendsClass bin (`ffaaeaa`).
  - NEVER commit secrets, API keys, passcodes, or credentials.
  - NEVER force-push, delete branches, or bypass repository protections.
  - NEVER merge to `main` or deploy without explicit user authorization.

## Mandatory Preserved Features (Non-Negotiable)
No future development milestone may remove, hide permanently, or disable **Developer Settings**, **Developer Mode**, **Live Telemetry Logs**, the **Monitoring Dashboard (`monitor.html`)**, **Global Federated Book Search**, the **Studio Reader** (including **Bionic Reading**, **Text-to-Speech**, **Dictionary**, **Highlights & Notes**, **Bookmarks**, **Reading Progress**, **Reading Customization**, **Comprehension Quizzes**, and **Personal Book Imports**), or the legitimate **Login Experience** without explicit user authorization.
- **Developer Access & Safety**: Maintain clean Developer Mode unlock (including 5-click logo trigger and Settings access) without hardcoded plaintext developer passcodes. Feature flags must never bypass security controls, sanitization, authentication, or copyright restrictions.
- **Observability Privacy**: Telemetry tools diagnose software health strictly in local/clone-authorized storage (`BroadcastChannel` + bounded `localStorage`) and must NEVER record or expose passwords, PINs, tokens, cookies, API keys, private document contents, highlights, notes, raw search strings, keystrokes, or precise locations. Do not portray local browser metrics as global worldwide traffic.
- **Global Search Truthfulness**: Never fabricate or hardcode unverified global catalogue counts (such as `"158,000,000+"`). Only surface live provider-reported index totals alongside explicit provider attribution and accurate 8-state availability labels.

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
4. Update `docs/PROGRESS.md` and `docs/ARCHITECTURE.md`.
5. Commit changes with descriptive messages and push `helix-v2` exclusively to `origin` (`hardik-arora/helix-reader-clone`).
