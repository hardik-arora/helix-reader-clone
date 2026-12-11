# Helix Reader V2 — Cybersecurity & Privacy Audit Report

## 1. Security Rules Verification (`firestore.rules`, `database.rules.json`, `firebase_rules_test.mjs`)

- **Clone Isolation (`src/js/firebase.js`):** SHA-256 comparison rejects `helix-reader-8dba9` before SDK initialization (`blockedUpstream: true`). Zero API calls go to upstream CounterAPI or ExtendsClass bins.
- **Cloud Firestore (`13 / 13` RBAC checks passing):**
  - `users/{uid}` strictly requires `request.auth.uid == uid` and allowlists fields (`!('isAdmin' in data) && !('developer' in data) && !('customBooks' in data) && !('password' in data)`). Live escalation attempts (`{ isAdmin: true }`, cross-UID read) returned `403`.
  - `users/{uid}/annotations/{docId}` additionally enforces `notesConsent == true`.
  - `users/{uid}/importedBooks/{bookId}` denies all cloud reads/writes (`false`), keeping personal imported ebooks private on device.
  - `telemetry/{eventId}` allows consenting create (`uid == request.auth.uid && serverTimestamp == request.time`), rejects `update`, and restricts `read, delete` to Custom Claim admins (`request.auth.token.admin == true || developer == true`).
- **Realtime Database:** Global root `.read: false`, `.write: false`; `telemetry_live/events` & `telemetry_live/presence` restrict reads to `admin`/`developer` Custom Claims (`401`/`403` confirmed on Guest and ordinary accounts), validate `severity` enum & `<= 350` char descriptions, and forbid top-level AND nested `meta.*` PII fields (`email`, `password`, `pin`, `token`, `rawQuery`, `keystrokes`, `content`). Presence updates/deletions require `data.child('uid').val() === auth.uid`.

---

## 2. Client-Side & Document Parsing Hardening (`qa_suite.mjs` `SECURITY_HARDENING`)

| Threat Surface | Control & Code Mechanism | Verification |
|---|---|---|
| **DOM XSS & Attribute Breakout** | `escapeHtml()` + `escapeJsAttr()` + refactored `data-*` attributes + CSP (`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`). | **PASS** (`evil';window.__xssTriggered=true;//\\` payload neutralized) |
| **Untrusted EPUB & ZIP Bombs** | Native ZIP reader enforces `MAX_ZIP_ENTRIES = 2500`, `MAX_ENTRY_INFLATED_BYTES = 12 MB`, streaming cap `MAX_ARCHIVE_INFLATED_BYTES = 80 MB`, `isSafeArchiveEntryPath()` traversal guard, DTD/ENTITY stripping, and strict HTML allowlist `sanitizeBookHtml()`. | **PASS** (`bombRejected: true`, `noScriptInHtml: true`, `xssBlocked: true`) |
| **Malicious SVGs & URLs** | `sanitizeUrl()` permits `http:`, `https:`, and non-scripted data images while rejecting `<script`, `on*=`, `javascript:`, `<foreignObject`, and `<iframe` inside SVG URIs. | **PASS** (`blockedSvg: true`) |
| **Untrusted PDFs** | Checks `%PDF-` magic header before parsing; loads `PDF.js` with `isEvalSupported: false, disableAutoFetch: true, disableStream: true`. | **PASS** (`badPdfRejected: true`) |
| **Password Storage & Secrets** | Zero plaintext or hardcoded passwords in repo; local optional accounts use Web Crypto PBKDF2-SHA256 (`100,000` iterations) via `HelixSecurity.hashPassword()`. | **PASS** (`git` & static grep confirmed zero leaked keys/passwords; `firebaseConfig.apiKey` is Firebase's public client identifier, not a secret) |
| **Service Worker Scope** | `sw.js` enforces `isOwnScopeRequest()` rejecting sibling `/helix-reader/` upstream paths on `hardik-arora.github.io`. | **PASS** |
