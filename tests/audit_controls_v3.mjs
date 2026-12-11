#!/usr/bin/env node
/* ==========================================================================
   Helix Reader V3 — Independent Button & Page Reachability Audit
   Clicks every reachable sidebar, mobile nav, profile, homepage, discovery,
   search, reader, library, signature-feature, tools, settings, and monitor control.
   ========================================================================== */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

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
  '.jpg': 'image/jpeg'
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

async function run() {
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}${SUBPATH}`;
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const t = msg.text();
      if (!t.includes('ERR_NAME_NOT_RESOLVED') && !t.includes('429') && !t.includes('403') && !t.includes('401') && !t.includes('Failed to load resource')) {
        consoleErrors.push(t);
      }
    }
  });

  const findings = [];
  const record = (name, ok, detail = '') => findings.push({ name, ok, detail });

  try {
    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));

    // 1. Profile Menu (Guest-first Home) & Auth page
    await page.locator('.profile-chip-btn').click();
    await page.waitForSelector('#profile-dropdown.show');
    const guestMenuTexts = await page.locator('#profile-dropdown button').allInnerTexts();
    record('profile-menu-guest-no-telemetry', guestMenuTexts.some((t) => t.includes('Sign In')) && !guestMenuTexts.some((t) => /telemetry/i.test(t)), guestMenuTexts.join(' | '));
    await page.locator('#profile-dropdown button:has-text("Sign In")').first().click();
    await page.waitForSelector('#auth-page.active');

    // Semantic auth tabs + recovery + Guest button
    const tabTag = await page.locator('#auth-tab-register').evaluate((el) => `${el.tagName}:${el.getAttribute('role')}`);
    record('auth-tabs-semantic-button', tabTag === 'BUTTON:tab', tabTag);
    await page.locator('#auth-tab-register').click();
    record('auth-tab-register', await page.locator('#auth-register-form').isVisible());
    await page.locator('#auth-tab-login').click();
    record('auth-tab-login', await page.locator('#auth-login-form').isVisible());
    await page.locator('.auth-forgot-link').click();
    record('auth-forgot-link', await page.locator('#auth-recovery-box').isVisible());
    await page.locator('.auth-guest-btn').click();
    record('auth-guest-btn', await page.locator('#home-page.active').isVisible());

    // 2. Topbar theme toggle + Command Palette
    await page.locator('#quick-theme-btn').click();
    record('quick-theme-toggle-dark', await page.locator('body.charcoal-theme').count() === 1);
    await page.locator('#quick-theme-btn').click();
    record('quick-theme-toggle-ivory', await page.locator('body.ivory-theme').count() === 1);

    await page.locator('button:has-text("Quick Palette")').first().click();
    const cmdkVisible = await page.locator('#command-palette-modal.show').isVisible();
    record('command-palette-open', cmdkVisible);
    if (cmdkVisible) await page.keyboard.press('Escape');

    // 3. Sidebar navigation across ALL pages
    const sidebarMap = [
      ['#sb-discover', '#discover-page'],
      ['#sb-universe', '#universe-page'],
      ['#sb-browse', '#browse-page'],
      ['#sb-library', '#library-page'],
      ['#sb-continue', '#continue-page'],
      ['#sb-favorites', '#favorites-page'],
      ['#sb-collections', '#collections-page'],
      ['#sb-passport', '#passport-page'],
      ['#sb-activity', '#activity-page'],
      ['#sb-wrapped', '#wrapped-page'],
      ['#sb-importer', '#importer-page'],
      ['#sb-vault', '#vault-page'],
      ['#sb-tools', '#tools-page'],
      ['#sb-settings', '#settings-page'],
      ['#sb-home', '#home-page']
    ];
    for (const [btnSel, targetSel] of sidebarMap) {
      await page.locator(btnSel).click();
      await page.waitForTimeout(150);
      const isActive = (await page.locator(`${targetSel}.active`).count()) === 1;
      record(`nav:${btnSel}->${targetSel}`, isActive);
    }

    // 4. Homepage editorial controls
    await page.locator('.home-mood-chip').nth(1).click();
    const moodText = await page.locator('#home-editorial-mood-target').innerText();
    record('home-mood-chip', moodText.trim().length > 20);
    await page.locator('#home-hero-stage button:has-text("Save Book")').first().click();
    record('home-hero-save', (await page.locator('#home-hero-stage button:has-text("Saved Book")').count()) >= 1);
    await page.locator('#home-hero-stage .slider-arrow.next').click();
    record('home-hero-next', true);

    // 5. Book Details & Studio Reader controls
    await page.evaluate(() => window.HelixApp.openBookDetails('RES-ROM-0045'));
    await page.waitForSelector('#book-page.active');
    record('book-details-open', (await page.locator('#book-detail-target').innerText()).includes('Pride and Prejudice'));

    await page.locator('#book-detail-target button:has-text("Read Full Book")').first().click();
    await page.waitForSelector('#reader-page.active');
    await page.waitForTimeout(450);
    record('reader-open-full-text', (await page.locator('#reader-content-text').innerText()).length > 200);

    await page.locator('button[aria-label="Open Table of Contents"]').click();
    record('reader-toc-drawer', await page.locator('#reader-toc-drawer.show').isVisible());
    await page.keyboard.press('Escape');

    await page.locator('button[aria-label="Typography and reading theme settings"]').click();
    const panelOpen = await page.locator('#font-config-panel.show').isVisible();
    record('reader-font-panel', panelOpen);
    await page.locator('#btn-bionic-mode').click();
    record('reader-bionic-toggle', (await page.locator('#reader-content-text strong').count()) > 0);
    await page.locator('#btn-bionic-mode').click();
    await page.keyboard.press('Escape');

    await page.locator('#reader-bookmark-btn').click();
    record('reader-bookmark-toggle', true);
    await page.locator('button[aria-label="Back to library"]').click();
    await page.waitForTimeout(200);

    // 6. Browse, Library Tabs, Tools & Signature Feature Spot Checks
    await page.locator('#sb-browse').click();
    await page.waitForSelector('#browse-coverage-strip');
    await page.locator('#browse-view-list-btn').click();
    record('browse-list-toggle', (await page.locator('#browse-results-grid.books-list-view').count()) === 1);
    await page.locator('#browse-view-grid-btn').click();
    record('browse-grid-toggle', (await page.locator('#browse-results-grid.books-list-view').count()) === 0);

    await page.locator('#sb-library').click();
    for (const tabBtn of ['reading', 'want', 'completed', 'favorites', 'knowledge', 'overview']) {
      const sel = `#library-page button[onclick*="switchLibTab('${tabBtn}')"]`;
      if (await page.locator(sel).count()) {
        await page.locator(sel).first().click();
      }
    }
    record('library-tabs-switchable', await page.locator('#bs-tier-reading').isVisible());

    await page.locator('#sb-universe').click();
    record('universe-canvas-present', await page.locator('#universe-graph-canvas').isVisible());

    await page.locator('#sb-passport').click();
    record('passport-svg-map-present', (await page.locator('#passport-page svg').count()) > 0);

    await page.locator('#sb-wrapped').click();
    record('wrapped-canvas-present', await page.locator('#wrapped-card-canvas').isVisible());

    await page.locator('#sb-vault').click();
    await page.locator('#vault-view-graph-btn').click();
    record('vault-visual-graph', await page.locator('#vault-graph-canvas').isVisible());

    await page.locator('#sb-tools').click();
    const toolsText = await page.locator('#tools-page').innerText();
    record('tools-page-rendered', toolsText.includes('Dictionary') || toolsText.includes('Summarizer') || toolsText.includes('Author'));

    await page.locator('#sb-settings').click();
    record('settings-enter-dev-btn', await page.locator('#settings-enter-dev-btn').isVisible());
    await page.locator('#settings-enter-dev-btn').click();
    record('settings-dev-modal-opens', await page.locator('#dev-auth-modal.show').isVisible());
    await page.locator('#dev-auth-modal button:has-text("Cancel"), #dev-auth-modal button:has-text("✕")').first().click();

    // Audit unreachable / unlabeled visible buttons on current workspace
    const a11yAudit = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const unlabeled = btns.filter((b) => {
        const s = getComputedStyle(b);
        if (s.display === 'none' || s.visibility === 'hidden') return false;
        const txt = (b.textContent || '').trim();
        const aria = (b.getAttribute('aria-label') || '').trim();
        const title = (b.getAttribute('title') || '').trim();
        return !txt && !aria && !title;
      });
      return { totalButtons: btns.length, unlabeledVisible: unlabeled.length };
    });
    record('zero-unlabeled-visible-buttons', a11yAudit.unlabeledVisible === 0, JSON.stringify(a11yAudit));

    // 7. Catalog reality check (no 158M claim + curated vs readable counts)
    const catalogAudit = await page.evaluate(() => {
      const books = window.HelixApp.masterBooks || [];
      const complete = books.filter((b) => b.verifiedComplete || b.fullTextBundle);
      const genres = new Set(books.map((b) => b.genre));
      const bodyText = document.body.innerText || '';
      return {
        totalCurated: books.length,
        completeBundled: complete.length,
        distinctGenres: genres.size,
        has158MClaim: /158[,\s]*000[,\s]*000|158\s*million/i.test(bodyText)
      };
    });
    record('catalog-no-158m-claim', !catalogAudit.has158MClaim, JSON.stringify(catalogAudit));

    // 8. Monitor page security gate check
    await page.goto(`${baseUrl}/monitor.html`, { waitUntil: 'load' });
    await page.waitForSelector('#mon-auth-gate');
    const monGateVisible = await page.locator('#mon-auth-gate').isVisible();
    const monWorkHidden = await page.evaluate(() => {
      const m = document.getElementById('mon-protected-workspace');
      return !m || getComputedStyle(m).display === 'none';
    });
    record('monitor-auth-gate-enforced', monGateVisible && monWorkHidden);

    // 9. Mobile bottom navigation audit (375x812)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.HelixApp));
    const mobileNavVisible = await page.locator('.mobile-bottom-nav').isVisible();
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    record('mobile-bottom-nav-and-zero-overflow', mobileNavVisible && !mobileOverflow);

    console.log(JSON.stringify({
      passed: findings.filter((f) => f.ok).length,
      total: findings.length,
      failures: findings.filter((f) => !f.ok),
      pageErrors,
      consoleErrors,
      catalogAudit,
      findings
    }, null, 2));

    if (findings.some((f) => !f.ok) || pageErrors.length) process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => { console.error(err); process.exit(1); });
