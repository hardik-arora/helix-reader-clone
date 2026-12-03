# Helix Reader V2 — Cybersecurity Architecture & Audit Documentation

**Repository:** `https://github.com/hardik-arora/helix-reader-clone` (`helix-v2` branch)  
**Audit Scope:** Client Application, Authentication, EPUB/PDF Ingestion, Service Worker, Telemetry Privacy, and Firebase Rules.

---

## 1. Upstream Clone Isolation

- **CSP Network Lock (`index.html`, `monitor.html`)**: Restricts `connect-src`, `script-src`, `object-src 'none'`, `base-uri 'self'`, and `form-action 'self'`. Zero requests or mutations can reach legacy upstream endpoints (`helix-reader-8dba9`, `counterapi`, or `extendsclass`).
- **Cryptographic Project Guard (`src/js/firebase.js`)**: Computes SHA-256 of candidate `projectId`, `authDomain`, and `databaseURL` prefixes against `FORBIDDEN_PROJECT_SHA256` before initializing any Firebase app instance, throwing immediately if an upstream identifier is supplied.
- **Scoped Service Worker (`sw.js`)**: Operates strictly within clone deployment paths and actively blocks upstream `/helix-reader/` assets.

---

## 2. Authentication, Credentials & Access Control

- **Zero Third-Party Password Harvesting**: External OAuth providers use official Firebase Auth popup/redirect flows or honest unconfigured availability notices (`HelixAuth.attemptExternalOAuth`) and never request external Google/GitHub passwords or PINs.
- **Password Storage**: Local profiles derive keys via Web Crypto `PBKDF2` + SHA-256 (`100,000` iterations, random 16-byte salt per user) in `HelixSecurity.hashPassword()`. No hardcoded passcodes exist in any client script.
- **Authorization Separation (`firestore.rules`, `database.rules.json`)**:
  - Client-side `Developer Mode` flags live strictly in `localStorage` and **never** confer server administrator rights.
  - `/users/{uid}` permits read/write/delete solely for `request.auth.uid == uid` and blocks privilege escalation fields (`isAdmin`, `role`, `admin`) plus private binaries (`customBooks`, `bookFiles`).
  - `/users/{uid}/annotations/{docId}` rejects writes unless `request.resource.data.notesConsent == true`.
  - Centralized `/telemetry/*` (Firestore) and `/telemetry_live/events` (RTDB) enforce `request.auth.token.admin == true` / `auth.token.admin === true` set strictly out-of-band via `scripts/set_admin_claim.mjs` (`firebase-admin` SDK).

---

## 3. Untrusted Content, XSS & Document Ingestion Hardening

- **DOM Rendering**: All dynamic strings use `escapeHtml()` or DOM `textContent`; dynamic action handlers use `data-*` attributes + `this.dataset.*` (`escapeJsAttr`) rather than inline string interpolation.
- **URL Validation (`HelixSecurity.sanitizeUrl`)**: Permits only `http:`, `https:`, and raster `data:image/` URLs while rejecting `javascript:`, `data:text/html`, and active SVG script/foreignObject/event payloads.
- **EPUB Archive Hardening (`src/js/importer.js`)**:
  - Checks `PK` magic bytes and enforces `<= 60 MB` file cap.
  - Streaming ZIP decompression inside `inflateRaw()` enforces `MAX_ZIP_ENTRIES = 2500`, `MAX_ENTRY_INFLATED_BYTES = 12 MB`, and cumulative `MAX_ARCHIVE_INFLATED_BYTES = 80 MB`.
  - Filters directory traversal (`../`, null bytes), strips `<!DOCTYPE>` / `<!ENTITY>` XXE patterns from XML OPF/NCX, and sanitizes all extracted HTML through `sanitizeBookHtml()`.
- **PDF Handling (`src/js/reader.js`, `src/js/importer.js`)**: Validates `%PDF-` signature, lazy-loads `PDF.js` strictly when opening a PDF, and passes `{ isEvalSupported: false, disableAutoFetch: true, disableStream: true }`.

---

## 4. Telemetry Privacy & Data Minimization

- **Automatic Redaction (`src/js/telemetry.js`)**: `redactString()` and `sanitizeMeta()` automatically mask emails (`[REDACTED_EMAIL]`), session cookies (`cookie`, `set-cookie`, `connect.sid`), bearer tokens, GitHub/Google API keys, PINs, passwords, raw search queries (`q=`, `srsearch=`), highlights, notes, and private book locations before writing to `localStorage`, `BroadcastChannel`, or Firebase RTDB.
- **Consent & Retention**: Local session logging defaults off (`HelixStorage.isTelemetryEnabled() === false`); cloud telemetry requires explicit opt-in (`HelixTelemetry.hasCloudConsent()`), enforces client rate limiting (`60 events/min`), and auto-prunes events older than 7 days (max `250` buffered events).

---

## 5. Verification Summary

- Verified via `node tests/firebase_rules_test.mjs` (`4/4` rule, isolation & `13/13` RBAC matrix assertions) and headless Chrome `tests/qa_suite.mjs` (`SECURITY_HARDENING`, `PRIVACY_REDACTION_AND_AUTH`, `FIREBASE_INTEGRATION_AND_RBAC`, `OBSERVABILITY_PLATFORM_AND_MOBILE_MONITOR`).
- Note: Local runtime lacks `firebase-tools` CLI; Firestore & RTDB security rules were validated against our automated rule/RBAC verifier mirroring the production rule predicates.
