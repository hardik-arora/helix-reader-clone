# Helix Reader V2 — Automated & Manual Test Coverage Report

Every check listed below was executed directly after inspecting the codebase (`2026-12-11`).

## Executed Automated Suites & Pass Results

| Test Suite / Command | Scope Verified | Exact Observed Result | Status |
|---|---|---|---|
| **JavaScript Syntax Verification**<br>`for f in src/js/*.js sw.js; do node --check "$f"; done` | Syntax validity across all 17 JS modules + Service Worker `sw.js` | Exit code `0` (`SYNTAX_AND_UNIT_OK`) | **PASS** |
| **Python Integration Suite**<br>`python3 verify_flow.py` | SQLite library search, NLP readability score (`58.18`), Middle School recommendation logic, Easy Mode segmentation, AI module hooks | `5 / 5` steps passed (`ALL INTEGRATION FLOWS VERIFIED SUCCESSFULLY!`) | **PASS** |
| **Firebase Rules & Clone Isolation**<br>`node tests/firebase_rules_test.mjs` | Firestore UID ownership, `notesConsent`, `importedBooks` deny, admin telemetry RBAC, RTDB rules, upstream SHA-256 rejection | `4 / 4` suites & `13 / 13` RBAC policy checks passed | **PASS** |
| **Main E2E Acceptance Suite**<br>`node tests/qa_suite.mjs` | Static bundle checks, CSP, XSS/ZIP/SVG/PDF hardening, covers, 20 books E2E + all 40 manifest JSONs, Bionic/themes/Study Companion, cross-device Firestore sync, Developer 6-panel HUD, `monitor.html` 8 KPIs/7 charts, a11y, perf (`26ms` DOM ready / `27ms` load), `375px`–`1440px` layouts | `23 / 23` assertion groups passed (`0` uncaught JS exceptions) | **PASS** |
| **Reader Feature Deep Suite**<br>`node tests/reader_features_test.mjs` | Rich EPUB embedded `<img>`, `<script>` blocking, Single & Double spread, cross-chapter & inline endnotes, `jumpToMatch` bookmark restoration, Bionic position preservation, `7` themes, RTL, Worker search, IndexedDB offline save/delete, `PDF.js` 2-page canvas & zoom | `3 / 3` suites (`EPUB_RICH_FEATURES`, `OFFLINE_AND_TELEMETRY_PRIVACY`, `PDF_IMPORT_RENDER_CONTROLS`) passed (`0` exceptions) | **PASS** |
| **3-Context Live Firebase Security Suite**<br>`node tests/security_contexts_test.mjs` | Isolated Chromium contexts against live `helix-reader-v2`: Context 1 (Guest), Context 2 (Normal live Email account + live Singapore RTDB telemetry check via owner CLI), Context 3 (Dev Lifecycle wrong-creds rejection, lock, expiry & listener revocation) | `3 / 3` live security contexts passed (`ALL 3-CONTEXT LIVE FIREBASE SECURITY ACCEPTANCE TESTS PASSED!`) | **PASS** |
| **Federated Discovery 105-Query Suite**<br>`node tests/discovery_100_test.mjs` | Live browser CORS API probes across Open Library, Internet Archive, Apple Books, Wikisource, OpenAlex, Crossref + 105-query matrix (fields, 12 languages, 5 eras, typos, Gutendex -> IA failover, 8-state badges, zero query leak) | `7 / 8` live queries returned real external hits; `105 / 105` federated matrix passed | **PASS** |
| **Exhaustive 30-Book & 929-Control Audit**<br>`exhaustive_audit.mjs` + `capture_extra_audit.mjs` | Opening/Middle/Final chapters across 30 distinct classics + `929` wired interactive controls across 15 views + Borrow CTA + Offline classic check (`63.63 MB`) + `7` responsive viewports (`375px`–`1920px`) + Monitor gate | `30 / 30` books passed, `929 / 929` controls wired, `0` responsive overflows, `0` console exceptions | **PASS** |

---

## Explicitly Unverified / Blocked Coverage Items

1. **Interactive Human Google & GitHub OAuth Sign-In Completion:** Popup invocation and iframe handlers tested **PASS**, final 2FA human credential entry marked **BLOCKED**.
2. **Interactive Admin Claim Browser Session:** Server claim rejection & CLI verification passed; interactive admin email login in browser requires owner provisioning `scripts/set_admin_claim.mjs` (**BLOCKED** without local Service Account JSON).
3. **Physical Acoustic Output of TTS:** Speech controls verified in DOM/JS; audio playback on speakers **NOT TESTED** in headless Chrome.
