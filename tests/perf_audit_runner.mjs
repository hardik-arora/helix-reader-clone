#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SUBPATH = '/helix-reader-clone';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8'
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      let rel = reqPath.startsWith(SUBPATH) ? reqPath.slice(SUBPATH.length) : reqPath;
      if (!rel || rel === '/') rel = '/index.html';
      const filePath = path.join(REPO_ROOT, decodeURIComponent(rel));
      if (!filePath.startsWith(REPO_ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404); return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function injectVitalsProbe(context) {
  await context.addInitScript(() => {
      window.__helixVitals = {
        fcpMs: 0,
        lcpMs: 0,
        lcpElement: '',
        cls: 0,
        clsSources: [],
        longTaskCount: 0,
        tbtMs: 0
      };
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.name === 'first-contentful-paint') window.__helixVitals.fcpMs = Math.round(e.startTime);
        }
      }).observe({ type: 'paint', buffered: true });

      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) {
          window.__helixVitals.lcpMs = Math.round(last.startTime);
          const el = last.element;
          window.__helixVitals.lcpElement = el ? `${String(el.tagName || el.nodeName || 'el').toLowerCase()}${el.id ? '#' + el.id : ''}${el.className ? '.' + String(el.className).trim().split(/\s+/).slice(0, 2).join('.') : ''}` : '';
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });

      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) {
            window.__helixVitals.cls += e.value;
            const srcs = (e.sources || []).map((s) => s.node ? `${String(s.node.tagName || s.node.nodeName || 'node').toLowerCase()}${s.node.id ? '#' + s.node.id : ''}.${String(s.node.className || '').trim().split(/\s+/).slice(0, 2).join('.')}` : '?');
            window.__helixVitals.clsSources.push({ v: Math.round(e.value * 10000) / 10000, srcs });
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });

      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          window.__helixVitals.longTaskCount++;
          if (e.duration > 50) window.__helixVitals.tbtMs += Math.round(e.duration - 50);
        }
      }).observe({ type: 'longtask', buffered: true });
    } catch (_) {}
  });
}

async function measureProfile(browser, baseUrl, label, viewport, cpuSlowdown = 1) {
  const ctx = await browser.newContext({ viewport });
  await injectVitalsProbe(ctx);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  if (cpuSlowdown > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuSlowdown });
  }

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.stack || e.message));
  page.on('requestfailed', (req) => {
    // Abort on external abort signals ignored, collect true network failures
    if (req.failure()?.errorText !== 'net::ERR_ABORTED') {
      failedRequests.push(`${req.url()} (${req.failure()?.errorText || 'failed'})`);
    }
  });

  const t0 = Date.now();
  await page.goto(`${baseUrl}${SUBPATH}/index.html`, { waitUntil: 'load', timeout: 45000 });
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
  await page.waitForSelector('#v3-editorial-hero', { state: 'visible' });
  await page.waitForTimeout(800);
  const bootWallMs = Date.now() - t0;

  const cdpMetricsRaw = await cdp.send('Performance.getMetrics');
  const cdpMap = Object.fromEntries((cdpMetricsRaw.metrics || []).map((m) => [m.name, m.value]));

  const metrics = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    const byType = {};
    let totalBytes = 0;
    let totalTransfer = 0;
    for (const r of res) {
      const ext = (r.name.split('?')[0].split('.').pop() || 'other').toLowerCase();
      const bucket = ['js', 'css', 'json', 'png', 'jpg', 'svg', 'woff2'].includes(ext) ? ext : (r.initiatorType || 'other');
      if (!byType[bucket]) byType[bucket] = { count: 0, encodedBytes: 0, decodedBytes: 0 };
      byType[bucket].count++;
      byType[bucket].encodedBytes += r.encodedBodySize || 0;
      byType[bucket].decodedBytes += r.decodedBodySize || 0;
      totalTransfer += r.transferSize || 0;
      totalBytes += r.decodedBodySize || 0;
    }
    const imgs = Array.from(document.querySelectorAll('#home-page img'));
    const brokenImgs = imgs.filter((im) => im.complete && im.naturalWidth === 0).map((im) => im.alt || im.src.slice(0, 60));
    const smallTargets = Array.from(document.querySelectorAll('#home-page button, .app-sidebar button'))
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.height < 32 || r.width < 32);
      }).length;

    return {
      dclMs: nav ? Math.round(nav.domContentLoadedEventEnd) : 0,
      loadMs: nav ? Math.round(nav.loadEventEnd) : 0,
      vitals: {
        ...window.__helixVitals,
        cls: Math.round(window.__helixVitals.cls * 10000) / 10000
      },
      resourceCount: res.length,
      totalTransferKB: Math.round(totalTransfer / 1024),
      totalDecodedKB: Math.round(totalBytes / 1024),
      byType,
      visibleHomeImgs: imgs.length,
      brokenHomeImgs: brokenImgs,
      smallTouchTargets: smallTargets,
      domNodes: document.getElementsByTagName('*').length
    };
  });

  // Workflow latency timings (desktop profile runs full interactive suite)
  const workflows = {};
  if (label === 'desktop') {
    // Search timing (cold + warm cache hit)
    const ts0 = performance.now();
    await page.locator('#sb-browse').click();
    await page.waitForSelector('#browse-page.active');
    await page.locator('#browse-search-input').fill('Pride and Prejudice');
    await page.locator('#browse-search-input').press('Enter');
    await page.waitForFunction(() => (document.querySelectorAll('#browse-results-grid .book-card, #browse-results-grid .book-list-row').length) >= 1);
    workflows.searchColdMs = Math.round(performance.now() - ts0);

    const ts1 = performance.now();
    await page.locator('#browse-search-input').fill('Pride and Prejudice');
    await page.locator('#browse-search-input').press('Enter');
    await page.waitForFunction(() => (document.querySelectorAll('#browse-results-grid .book-card, #browse-results-grid .book-list-row').length) >= 1);
    workflows.searchWarmMs = Math.round(performance.now() - ts1);

    // Reader initialization timing (await first verified complete local full-text book)
    const tr0 = performance.now();
    await page.evaluate(async () => {
      const target = window.HelixApp.masterBooks.find((b) => b.verifiedComplete || b.bundledChapters) || window.HelixApp.masterBooks[0];
      await window.HelixReader.openBook(target.id);
    });
    await page.waitForSelector('#reader-page.active #reader-content-text');
    workflows.readerOpenMs = Math.round(performance.now() - tr0);
    await page.evaluate(() => (window.HelixReader.exitReader ? window.HelixReader.exitReader() : window.HelixApp.navigate('home')));
    await page.waitForSelector('#sb-universe', { state: 'visible' });

    // Helix Universe graph render
    const tu0 = performance.now();
    await page.locator('#sb-universe').click();
    await page.waitForSelector('#universe-canvas-stage canvas, #universe-page-body');
    workflows.universeRenderMs = Math.round(performance.now() - tu0);

    // Knowledge Vault render
    const tv0 = performance.now();
    await page.locator('#sb-vault').click();
    await page.waitForSelector('#vault-page.active');
    workflows.vaultRenderMs = Math.round(performance.now() - tv0);

    // Reading Passport render
    const tp0 = performance.now();
    await page.locator('#sb-passport').click();
    await page.waitForSelector('#passport-page.active svg.passport-world-svg');
    workflows.passportRenderMs = Math.round(performance.now() - tp0);

    // Reading Wrapped render
    const tw0 = performance.now();
    await page.locator('#sb-wrapped').click();
    await page.waitForSelector('#wrapped-page.active #wrapped-card-canvas');
    workflows.wrappedRenderMs = Math.round(performance.now() - tw0);

    // Smart Bookshelf render
    const tb0 = performance.now();
    await page.locator('#sb-library').click();
    await page.waitForSelector('#library-page.active #bs-tier-reading');
    workflows.bookshelfRenderMs = Math.round(performance.now() - tb0);
  }

  await ctx.close();
  return {
    label,
    viewport,
    cpuSlowdown,
    bootWallMs,
    ...metrics,
    cdp: {
      jsHeapUsedMB: Math.round(((cdpMap.JSHeapUsedSize || 0) / (1024 * 1024)) * 100) / 100,
      scriptDurationMs: Math.round((cdpMap.ScriptDuration || 0) * 1000),
      layoutCount: cdpMap.LayoutCount || 0,
      recalcStyleCount: cdpMap.RecalcStyleCount || 0
    },
    workflows,
    consoleErrors,
    pageErrors,
    failedRequests
  };
}

async function runViewportSweep(browser, baseUrl, captureScreenshots = false) {
  const widths = [375, 390, 768, 820, 1024, 1440, 1920];
  const results = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));

  await page.goto(`${baseUrl}${SUBPATH}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
  await page.waitForSelector('#v3-editorial-hero');

  for (const w of widths) {
    const h = w >= 1024 ? 900 : 844;
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(180);
    const check = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    }));
    if (captureScreenshots) {
      await page.screenshot({ path: `docs/screenshots/audit_vp_${w}.png` });
    }
    results.push({ width: w, ...check });
  }
  await ctx.close();
  return { results, errors: errs };
}

async function main() {
  const captureMode = process.argv.includes('--capture');
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const desktop = await measureProfile(browser, baseUrl, 'desktop', { width: 1440, height: 900 }, 1);
    const mobile = await measureProfile(browser, baseUrl, 'mobile-4x', { width: 375, height: 812 }, 4);
    const viewports = await runViewportSweep(browser, baseUrl, captureMode);
    const reportJson = JSON.stringify({ measuredAt: new Date().toISOString(), desktop, mobile, viewports }, null, 2);
    const outFlag = process.argv.find((a) => a.startsWith('--out='));
    if (outFlag) {
      fs.writeFileSync(outFlag.slice(6), reportJson, 'utf8');
    }
    console.log(reportJson);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
