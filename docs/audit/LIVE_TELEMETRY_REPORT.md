# Helix Reader V2 — Live Telemetry & Monitoring Dashboard Report

## 1. Architecture (`telemetry.js` + `monitor.html` + Singapore RTDB)

- **Endpoint:** `https://helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app` (`telemetry_live/events` & `telemetry_live/presence`).
- **Two Sources Supported in `monitor.html`:**
  1. **`Local Browser Channel`**: Live cross-tab `BroadcastChannel('helix_reader_v2_telemetry')` + `localStorage` sync for local opt-in browser events (`MAX_EVENTS = 250`, `EVENT_RETENTION_MS = 7d`).
  2. **`Live Firebase RTDB`**: Initialized **only** after verifying a custom-claim developer/admin token behind `#mon-auth-gate` (`docs/audit/screenshots/audit_monitor_gate_1440.png`).

---

## 2.Privacy, Consent & Redaction Guarantees

Verified by `PRIVACY_REDACTION_AND_AUTH`, `OBSERVABILITY_PLATFORM_AND_MOBILE_MONITOR`, `database.rules.json`, and `firestore.rules`:
- **Opt-In by Default:** Local telemetry and cloud telemetry upload checkboxes in Settings both default to **OFF** (`telemetryEmptyByDefault: true`, `CLOUD_CONSENT_KEY = false`).
- **Rate Control & Retention:** Batched `MAX_BATCH_SIZE = 10`, rate-limited at `MAX_EVENTS_PER_MIN = 60`, non-identifying `sess-xxxxxxxx` random correlation IDs + `ServerValue.TIMESTAMP`.
- **Automatic PII Scrubbing (`redactString` + `sanitizeMeta`):** Strips `?token=...`, `password=...`, emails (`[REDACTED_EMAIL]`), `Bearer ...`, `AIza...` keys, `ghp_...` GitHub tokens, cookies, raw search queries (`rawQueryNeverLogged: true`), and private book prose/highlights/notes (`rawLeaked: false`). Server rules reject any write carrying `email`, `password`, `token`, `rawQuery`, `keystrokes`, or invalid `severity` values (`DEBUG`, `INFO`, `SUCCESS`, `WARNING`, `ERROR`, `CRITICAL`).
- **Sanitized Exports:** `sanitizeRemoteExport()` scrubs `_fbKey` & `uid` before JSON or CSV download in `monitor.html`.

---

## 3. Observed Dashboard & Control Results

| Capability | Verified Evidence | Status |
|---|---|---|
| **Gate Protection on Direct URL (`/monitor.html`)** | `#mon-auth-gate` displayed, `#mon-protected-workspace` kept hidden (`display: none`), zero RTDB listeners attached before auth (`security_contexts_test.mjs`). | **PASS** |
| **Live RTDB Event Delivery Without Refresh** | Consenting Context-2 user wrote real event with server timestamp; verified directly against Singapore RTDB endpoint & across live tabs (`CROSS_TAB_LIVE_MONITOR`). | **PASS** |
| **8 KPI Cards & 7 Real-Data SVG Charts** | Verified real counts, latency, cache hit rate, sync performance, and event frequency rendering dynamically (`kpiCount: 8, chartCount: 7`) with clean empty states. | **PASS** |
| **Filters, Pause/Resume & Export** | Search text, severity, component, category, and fixed `serverTimestamp`-aware time-range filter (`5m`/`1h`/`24h`), Pause/Resume stream, Auto-Scroll, JSON/CSV download passed. | **PASS** |
| **Mobile Responsiveness (`monitor.html` @ `375px`)** | Zero horizontal overflow (`scrollWidth <= clientWidth`). | **PASS** |
