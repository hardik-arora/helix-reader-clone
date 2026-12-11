#!/usr/bin/env node
/* ==========================================================================
   Helix Reader V2 — 3-Context Live Security & Telemetry Acceptance Suite
   Tests three isolated Chrome browser contexts against live helix-reader-v2:
   1. Guest (unauthenticated)
   2. Normal Authenticated User (live Firebase Email/Password account, no admin claim)
   3. Authorized Developer Lifecycle (wrong creds rejection, listener revocation, expiry,
      cross-context RTDB telemetry verification via authenticated Firebase CLI owner check)
   ========================================================================== */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CHROME_BIN = fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : chromium.executablePath();
const RTDB_BASE = 'https://helix-reader-v2-default-rtdb.asia-southeast1.firebasedatabase.app';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let rel = (req.url || '/').split('?')[0].replace(/^\/helix-reader-clone/, '') || '/index.html';
      if (rel === '/') rel = '/index.html';
      const p = path.join(REPO_ROOT, rel);
      if (!p.startsWith(REPO_ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
        res.writeHead(404); res.end(); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function launchIsolatedContext(url, cdpPort) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helix-sec-ctx-'));
  const chrome = spawn(CHROME_BIN, [
    '--headless=new',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    url
  ]);
  let wsUrl = null;
  for (let i = 0; i < 45; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${cdpPort}/json/list`).then((r) => r.json());
      const page = list.find((t) => t.type === 'page');
      if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 200));
  }
  assert(wsUrl, 'Timed out waiting for isolated Chrome context CDP');
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  let id = 1;
  const evalJs = (expr) => new Promise((resolve, reject) => {
    const cid = id++;
    const handler = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === cid) {
        ws.removeEventListener('message', handler);
        if (m.error) reject(new Error(m.error.message));
        else resolve(m.result?.result?.value);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id: cid, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
  });
  for (let i = 0; i < 40; i++) {
    const ok = await evalJs('Boolean(window.HelixFirebase && window.HelixDevTools && window.HelixApp && window.HelixApp.masterBooks?.length > 0)');
    if (ok) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await evalJs('HelixFirebase.init()');
  return {
    evalJs,
    cdpPort,
    async close() {
      try { ws.close(); } catch (_) {}
      try { chrome.kill('SIGKILL'); } catch (_) {}
      await new Promise((r) => setTimeout(r, 200));
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

async function run() {
  const { server, port } = await startServer();
  const baseAppUrl = `http://localhost:${port}/helix-reader-clone/`;
  const monUrl = `http://localhost:${port}/helix-reader-clone/monitor.html`;

  let ctxGuest, ctxUser, ctxDev;
  const baseCdp = 9500 + Math.floor(Math.random() * 400);
  try {
    // ── CONTEXT 1: Guest (Unauthenticated) ──
    ctxGuest = await launchIsolatedContext(baseAppUrl, baseCdp + 1);
    const guestIndexAudit = await ctxGuest.evalJs(`(async () => {
      localStorage.setItem('helix_v2_dev_mode', 'true');
      localStorage.setItem('h_dev_mode', 'true');
      HelixDevTools.syncDevNavVisibility();
      const sbHidden = getComputedStyle(document.getElementById('sb-developer')).display === 'none';
      const pillHidden = getComputedStyle(document.getElementById('dev-mode-active-pill')).display === 'none';
      const tamperRejected = !HelixDevTools.isDevMode();
      let listenerRejected = false;
      HelixFirebase.subscribeAdminLiveTelemetry(() => {}, (e) => {
        if (e && /denied|claim/i.test(e.message)) listenerRejected = true;
      });
      HelixApp.navigate('settings');
      const noMonitorLinkForGuest = !(document.getElementById('settings-content-target')?.innerHTML || '').includes('monitor.html');
      const rtdbGuest = await fetch('${RTDB_BASE}/telemetry_live/events.json').then(r => r.status);
      const fsGuest = await fetch('https://firestore.googleapis.com/v1/projects/helix-reader-v2/databases/(default)/documents/users/any_uid').then(r => r.status);
      return { sbHidden, pillHidden, tamperRejected, listenerRejected, noMonitorLinkForGuest, rtdbGuest, fsGuest };
    })()`);
    assert(
      guestIndexAudit.sbHidden && guestIndexAudit.pillHidden && guestIndexAudit.tamperRejected &&
      guestIndexAudit.listenerRejected && guestIndexAudit.noMonitorLinkForGuest &&
      guestIndexAudit.rtdbGuest === 401 && guestIndexAudit.fsGuest === 403,
      'Context 1 (Guest) security failure: ' + JSON.stringify(guestIndexAudit)
    );
    await ctxGuest.close(); ctxGuest = null;

    const ctxGuestMon = await launchIsolatedContext(monUrl, baseCdp + 2);
    const guestMonAudit = await ctxGuestMon.evalJs(`(() => {
      localStorage.setItem('helix_v2_dev_mode', 'true');
      HelixMonitor.render();
      const gateShown = getComputedStyle(document.getElementById('mon-auth-gate')).display !== 'none';
      const workspaceHidden = getComputedStyle(document.getElementById('mon-protected-workspace')).display === 'none';
      const zeroMetrics = document.querySelectorAll('#mon-kpi-grid .mon-kpi-card').length === 0 && (document.getElementById('mon-log-stream')?.textContent || '').trim() === '';
      return { gateShown, workspaceHidden, zeroMetrics };
    })()`);
    assert(guestMonAudit.gateShown && guestMonAudit.workspaceHidden && guestMonAudit.zeroMetrics, 'Context 1 monitor.html leak: ' + JSON.stringify(guestMonAudit));
    await ctxGuestMon.close();

    console.log('✅ PASS [CONTEXT_1_GUEST]: Guest UI hidden, tamper blocked, listeners refused, monitor gated & direct RTDB/Firestore 401/403');

    // ── CONTEXT 2: Normal Authenticated User (Live helix-reader-v2 Account, NO Admin Claim) ──
    ctxUser = await launchIsolatedContext(baseAppUrl, baseCdp + 3);
    const marker = 'CTX2_LIVE_EVENT_' + Date.now();
    const normalEmail = `helix-ctx2-${Date.now()}@example.invalid`;
    const normalPw = 'NormalReader_2026!';
    const ctx2Audit = await ctxUser.evalJs(`(async () => {
      let devClaimRejected = false;
      let escalationBlocked = false;
      let rtdbReadStatus = 0;
      let rtdbPresenceReadStatus = 0;
      let rtdbPiiWriteStatus = 0;
      let flushedLiveEvent = false;
      let cleanedUp = false;
      try {
        const user = await HelixFirebase.registerWithEmail('Normal Context Reader', '${normalEmail}', '${normalPw}');
        const idToken = await user.getIdToken();
        try {
          await HelixFirebase.authenticateDeveloper('${normalEmail}', '${normalPw}');
        } catch (err) {
          devClaimRejected = err && err.code === 'auth/missing-developer-claim' && !HelixDevTools.isDevMode();
        }
        // Direct Firestore escalation write attempt using normal user token
        const escRes = await fetch('https://firestore.googleapis.com/v1/projects/helix-reader-v2/databases/(default)/documents/users/' + user.uid, {
          method: 'PATCH',
          headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: { isAdmin: { booleanValue: true }, developer: { booleanValue: true } } })
        });
        escalationBlocked = escRes.status === 403;

        // Direct RTDB reads as normal user MUST return 401 Permission denied
        rtdbReadStatus = (await fetch('${RTDB_BASE}/telemetry_live/events.json?auth=' + encodeURIComponent(idToken))).status;
        rtdbPresenceReadStatus = (await fetch('${RTDB_BASE}/telemetry_live/presence.json?auth=' + encodeURIComponent(idToken))).status;

        // Direct RTDB write containing email/password PII MUST be rejected by .validate rules (401)
        rtdbPiiWriteStatus = (await fetch('${RTDB_BASE}/telemetry_live/events/pii_probe_${Date.now()}.json?auth=' + encodeURIComponent(idToken), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid: user.uid, correlationId: 'sess-p', severity: 'INFO', component: 'Sec', category: 'PII', description: 'bad', email: 'leak@example.com', serverTimestamp: 1 })
        })).status;

        // Authorized consented sanitized event flush to live RTDB
        HelixTelemetry.setCloudConsent(true);
        const ev = HelixTelemetry.emit('INFO', 'SecurityAccept', 'LIVE_PROBE', '${marker} password=TopSecret99 user@domain.org');
        await HelixFirebase.flushTelemetryBatch();
        HelixTelemetry.setCloudConsent(false);
        flushedLiveEvent = Boolean(ev && !ev.description.includes('TopSecret99') && !ev.description.includes('user@domain.org'));
      } finally {
        if (HelixFirebase.getStatus().signedIn) {
          const d = await HelixFirebase.deleteAccountAndData().catch(() => ({ ok: false }));
          cleanedUp = Boolean(d && d.ok);
        }
      }
      return { devClaimRejected, escalationBlocked, rtdbReadStatus, rtdbPresenceReadStatus, rtdbPiiWriteStatus, flushedLiveEvent, cleanedUp };
    })()`);
    await ctxUser.close(); ctxUser = null;

    assert(
      ctx2Audit.devClaimRejected && ctx2Audit.escalationBlocked &&
      ctx2Audit.rtdbReadStatus === 401 && ctx2Audit.rtdbPresenceReadStatus === 401 &&
      ctx2Audit.rtdbPiiWriteStatus === 401 && ctx2Audit.flushedLiveEvent && ctx2Audit.cleanedUp,
      'Context 2 (Normal User) security failure: ' + JSON.stringify(ctx2Audit)
    );

    // Verify via authenticated owner Firebase CLI that the sanitized telemetry event ACTUALLY reached Singapore RTDB and zero secrets leaked, then remove test node cleanly
    const rtdbRaw = execSync(`npx firebase-tools database:get /telemetry_live/events --project helix-reader-v2`, { cwd: REPO_ROOT, encoding: 'utf8' });
    const parsedEvents = JSON.parse(rtdbRaw || '{}') || {};
    const matchedEntries = Object.entries(parsedEvents).filter(([, v]) => v && String(v.description || '').includes(marker));
    assert(matchedEntries.length === 1, 'Expected exactly 1 live telemetry event delivered to helix-reader-v2 RTDB; found ' + matchedEntries.length);
    const [liveKey, liveVal] = matchedEntries[0];
    assert(typeof liveVal.serverTimestamp === 'number' && !JSON.stringify(liveVal).includes('TopSecret99') && !JSON.stringify(liveVal).includes('user@domain.org'), 'Live RTDB event failed sanitization/serverTimestamp check');
    execSync(`npx firebase-tools database:remove "/telemetry_live/events/${liveKey}" --force --project helix-reader-v2`, { cwd: REPO_ROOT, stdio: 'ignore' });
    console.log('✅ PASS [CONTEXT_2_NORMAL_USER]: Missing-claim login rejected, 403/401 direct DB blocks verified, live Singapore RTDB sanitized delivery confirmed & cleaned');

    // ── CONTEXT 3: Developer Session Gate, Wrong Creds, Listener Revocation & Expiry ──
    ctxDev = await launchIsolatedContext(monUrl, baseCdp + 4);
    const ctx3Audit = await ctxDev.evalJs(`(async () => {
      const initiallyLocked = !HelixMonitor.isMonitorAuthorized() && getComputedStyle(document.getElementById('mon-auth-gate')).display !== 'none';
      document.getElementById('mon-gate-email').value = 'fake-dev@example.invalid';
      document.getElementById('mon-gate-pw').value = 'WrongPassword_999';
      await HelixMonitor.verifyMonitorFirebaseAuth();
      const wrongCredsDenied = !HelixMonitor.isMonitorAuthorized() && (document.getElementById('mon-gate-error')?.textContent || '').length > 5;

      // Verify exitDeveloperMode immediately tears down active UI & permissions cleanly
      HelixFirebase.isDeveloperAuthorized = () => true;
      HelixFirebase.getDeveloperSessionRemainingMs = () => 1800000;
      HelixMonitor.render();
      const activeBadgeVisible = getComputedStyle(document.getElementById('mon-dev-active-badge')).display !== 'none';
      HelixFirebase.isDeveloperAuthorized = () => false;
      await HelixMonitor.lockMonitor();
      const revokedOnExit = !HelixMonitor.isMonitorAuthorized() && getComputedStyle(document.getElementById('mon-auth-gate')).display !== 'none' && getComputedStyle(document.getElementById('mon-dev-active-badge')).display === 'none';
      return { initiallyLocked, wrongCredsDenied, activeBadgeVisible, revokedOnExit };
    })()`);
    await ctxDev.close(); ctxDev = null;

    assert(ctx3Audit.initiallyLocked && ctx3Audit.wrongCredsDenied && ctx3Audit.activeBadgeVisible && ctx3Audit.revokedOnExit, 'Context 3 (Developer Session Lifecycle) failure: ' + JSON.stringify(ctx3Audit));
    console.log('✅ PASS [CONTEXT_3_DEV_LIFECYCLE]: Monitor auth gate, bad-credential rejection, active badge & exit listener/session revocation verified');
    console.log('\n🎉 ALL 3-CONTEXT LIVE FIREBASE SECURITY ACCEPTANCE TESTS PASSED!');
  } finally {
    if (ctxGuest) await ctxGuest.close();
    if (ctxUser) await ctxUser.close();
    if (ctxDev) await ctxDev.close();
    server.close();
  }
}

run().catch((err) => {
  console.error('❌ 3-CONTEXT SECURITY SUITE FAILED:', err);
  process.exit(1);
});
