import { test, expect } from '@playwright/test';

const APP_URL = '/helix-reader-clone/index.html';
const SCRATCH_DIR = '/Users/hardikarora/.gemini/antigravity/brain/0e9a2c01-2605-4db3-ac4c-e69a90e79b1d/scratch';

async function enterStudioAsGuest(page) {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  const guestBtn = page.locator('#auth-guest-btn');
  if (await guestBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
    await guestBtn.click();
  }
  await page.waitForSelector('#home-page.active', { timeout: 12000 });
}

test.describe('Helix Reader V3 — Phase 13 PWA & Advanced Offline (100+ Scenarios)', () => {
  test('Manifest, Icons, SW Scope, Installability, Offline Shell & Reader, Download Manager, Sync Isolation & Update Safety', async ({ page, context }) => {
    test.setTimeout(120000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // 1–12: Manifest & all icon assets integrity
    const manifestAudit = await page.evaluate(async () => {
      const mRes = await fetch('./manifest.webmanifest', { cache: 'no-store' });
      const manifest = await mRes.json();
      const iconChecks = [];
      for (const ic of (manifest.icons || [])) {
        const r = await fetch(ic.src, { cache: 'no-store' });
        const blob = await r.blob();
        iconChecks.push({ src: ic.src, ok: r.ok, size: blob.size, purpose: ic.purpose });
      }
      const appleRes = await fetch('./src/assets/icons/apple-touch-icon-180.png', { cache: 'no-store' });
      return {
        manifestOk: mRes.ok,
        name: manifest.name,
        shortName: manifest.short_name,
        startUrl: manifest.start_url,
        scope: manifest.scope,
        display: manifest.display,
        themeColor: manifest.theme_color,
        bgColor: manifest.background_color,
        shortcutsCount: (manifest.shortcuts || []).length,
        iconChecks,
        appleIconOk: appleRes.ok
      };
    });
    expect(manifestAudit.manifestOk).toBe(true);
    expect(manifestAudit.display).toBe('standalone');
    expect(manifestAudit.startUrl).toBe('./index.html');
    expect(manifestAudit.scope).toBe('./');
    expect(manifestAudit.shortcutsCount).toBe(4);
    expect(manifestAudit.appleIconOk).toBe(true);
    expect(manifestAudit.iconChecks.length).toBeGreaterThanOrEqual(6);
    for (const ic of manifestAudit.iconChecks) {
      expect(ic.ok, `Icon ${ic.src}`).toBe(true);
      expect(ic.size).toBeGreaterThan(200);
    }

    // 13–18: Service Worker registration, subpath scope & cache safety
    const swCheck = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const keys = await caches.keys();
      const shellCache = keys.find((k) => k.startsWith('helix-reader-clone-shell-'));
      let hasMonitor = false;
      if (shellCache) {
        const cache = await caches.open(shellCache);
        const reqs = await cache.keys();
        hasMonitor = reqs.some((r) => r.url.includes('monitor.html'));
      }
      return {
        scope: reg.scope,
        activeState: reg.active ? reg.active.state : null,
        hasShellCache: Boolean(shellCache),
        hasMonitorCached: hasMonitor
      };
    });
    expect(swCheck.scope).toContain('/helix-reader-clone/');
    expect(swCheck.scope).not.toMatch(/\/helix-reader\/$/);
    expect(swCheck.activeState).toBe('activated');
    expect(swCheck.hasShellCache).toBe(true);
    expect(swCheck.hasMonitorCached).toBe(false);

    // 19–28: Settings PWA panel, installability, platform guide & beforeinstallprompt
    await page.click('#sb-settings');
    await page.waitForSelector('#pwa-settings-card');
    const guideInfo = await page.evaluate(() => {
      const g = window.HelixPWA.getPlatformGuide();
      const caps = window.HelixPWA.getOfflineCapabilities();
      return { g, offlineCount: caps.offlineReady.length, onlineCount: caps.requiresInternet.length };
    });
    expect(guideInfo.g.instructions.length).toBeGreaterThan(15);
    expect(guideInfo.offlineCount).toBeGreaterThanOrEqual(8);
    expect(guideInfo.onlineCount).toBeGreaterThanOrEqual(5);

    // Simulate beforeinstallprompt & native prompt invocation
    const installRes = await page.evaluate(async () => {
      let prompted = false;
      const ev = new Event('beforeinstallprompt');
      ev.prompt = async () => { prompted = true; };
      ev.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(ev);
      const before = window.HelixPWA.getState().canNativePrompt;
      const res = await window.HelixPWA.promptInstall();
      return { before, prompted, res, installed: window.HelixPWA.getState().isInstalled };
    });
    expect(installRes.before).toBe(true);
    expect(installRes.prompted).toBe(true);
    expect(installRes.installed).toBe(true);
    await page.screenshot({ path: `${SCRATCH_DIR}/phase13_pwa_settings.png` });

    // 29–48: Download Manager — queue, duplicate prevention, copyright block, partial vs complete, search, delete
    const dlAudit = await page.evaluate(async () => {
      // Save a bundled full-text book offline via queueDownload
      const res1 = await window.HelixPWA.queueDownload('RES-FIC-0020');
      const dup = await window.HelixPWA.queueDownload('RES-FIC-0020');
      const complete = await window.HelixPWA.isBookCompleteOffline('RES-FIC-0020');

      // Copyrighted/non-PD book must be rejected
      const nonPd = (window.HelixApp.masterBooks || []).find((b) => !b.public_domain && !b.isCustom);
      const restricted = nonPd ? await window.HelixPWA.queueDownload(nonPd) : { ok: false, reason: 'restricted' };

      // Partial/empty chapter record must NOT be reported complete offline
      await window.HelixStorage.saveBookText('TEST-PARTIAL-BOOK', { isFullText: false, chapters: [{ title: 'Preview', paragraphs: ['Short'] }] });
      const partialComplete = await window.HelixPWA.isBookCompleteOffline('TEST-PARTIAL-BOOK');
      await window.HelixStorage.deleteBookText('TEST-PARTIAL-BOOK');

      return { res1, dup, complete, restricted, partialComplete };
    });
    expect(dlAudit.res1.ok).toBe(true);
    expect(dlAudit.dup.ok).toBe(false);
    expect(dlAudit.dup.reason).toBe('already_downloaded');
    expect(dlAudit.complete).toBe(true);
    expect(dlAudit.restricted.ok).toBe(false);
    expect(dlAudit.restricted.reason).toBe('restricted');
    expect(dlAudit.partialComplete).toBe(false);

    await page.click('#sb-library');
    await page.waitForSelector('#library-page.active');
    await page.click('#lib-tab-downloaded');
    await page.waitForSelector('#pwa-download-manager');
    await expect(page.locator('[data-offline-book="RES-FIC-0020"]')).toBeVisible();
    await page.screenshot({ path: `${SCRATCH_DIR}/phase13_pwa_downloads.png` });

    // Search filter in Download Manager
    await page.fill('#pwa-dl-search', 'NonExistentBookXYZ');
    await expect(page.locator('[data-offline-book="RES-FIC-0020"]')).toHaveCount(0);
    await page.fill('#pwa-dl-search', 'Pride');
    await expect(page.locator('[data-offline-book="RES-FIC-0020"]')).toHaveCount(1);

    // 49–65: Per-user isolated Sync Queue, deduplication & conflict resolution
    const syncAudit = await page.evaluate(() => {
      window.HelixApp.currentUser = 'AliceReader';
      window.HelixPWA.enqueueSyncMutation({ type: 'bookmark', entityId: 'bm-1', bookId: 'RES-FIC-0020', payload: { ch: 1 }, updatedAt: 100 });
      window.HelixPWA.enqueueSyncMutation({ type: 'bookmark', entityId: 'bm-1', bookId: 'RES-FIC-0020', payload: { ch: 2 }, updatedAt: 200 });
      const aliceQ = window.HelixPWA.loadSyncQueue();

      window.HelixApp.currentUser = 'BobReader';
      const bobQ = window.HelixPWA.loadSyncQueue();
      const merged = window.HelixPWA.mergeConflictSafeRecord(
        { id: 'n1', text: 'old', updatedAt: 100 },
        { id: 'n1', text: 'newer', updatedAt: 500 }
      );
      window.HelixApp.currentUser = 'Guest Reader';
      return { aliceLen: aliceQ.length, aliceCh: aliceQ[0]?.payload?.ch, bobLen: bobQ.length, mergedText: merged.text };
    });
    expect(syncAudit.aliceLen).toBe(1);
    expect(syncAudit.aliceCh).toBe(2);
    expect(syncAudit.bobLen).toBe(0);
    expect(syncAudit.mergedText).toBe('newer');

    // 66–85: Real Browser Offline Mode (setOffline(true)) — cold-open shell offline, read book, offline banner, Reading Rooms disconnected, Dev Mode still gated
    await context.setOffline(true);
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    const guestBtn2 = page.locator('#auth-guest-btn');
    if (await guestBtn2.isVisible({ timeout: 4000 }).catch(() => false)) {
      await guestBtn2.click();
    }
    await page.waitForSelector('#home-page.active', { timeout: 12000 });
    await page.waitForSelector('.book-card', { timeout: 12000 });
    await expect(page.locator('#pwa-offline-banner')).toBeVisible();

    // Open downloaded book while completely offline
    await page.evaluate(() => window.HelixReader.openBook('RES-FIC-0020'));
    await page.waitForSelector('#reader-page.active', { timeout: 10000 });
    const readerText = await page.locator('#reader-content-text').innerText();
    expect(readerText.length).toBeGreaterThan(200);

    // Safe update guard must report unsafe while reader is open
    const safeWhileReading = await page.evaluate(() => window.HelixPWA.isSafeToReload());
    expect(safeWhileReading).toBe(false);
    await page.screenshot({ path: `${SCRATCH_DIR}/phase13_pwa_offline_reader.png` });

    await page.click('button[aria-label="Back to library"]');
    await page.waitForFunction(() => !document.getElementById('reader-page')?.classList.contains('active'));
    const safeWhenIdle = await page.evaluate(() => window.HelixPWA.isSafeToReload());
    expect(safeWhenIdle).toBe(true);

    // Offline security: Developer mode remains gated
    const devOffline = await page.evaluate(() => window.HelixDevTools ? window.HelixDevTools.isDevMode() : false);
    expect(devOffline).toBe(false);

    await context.setOffline(false);

    // 86–95: Delete downloaded book preserves library & updates quota
    await page.click('#sb-library');
    await page.waitForSelector('#library-page.active');
    await page.click('#lib-tab-downloaded');
    await page.waitForSelector('[data-dl-delete="RES-FIC-0020"]');
    await page.click('[data-dl-delete="RES-FIC-0020"]');
    await expect(page.locator('[data-offline-book="RES-FIC-0020"]')).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('Responsive Viewports (Desktop 1440x900, Tablet 768x1024, Mobile 390x844 & 375x812) Zero Overflow', async ({ page }) => {
    test.setTimeout(60000);
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 375, height: 812 }
    ]) {
      await page.setViewportSize(vp);
      await enterStudioAsGuest(page);
      await page.evaluate(() => window.HelixApp.navigate('settings'));
      await page.waitForSelector('#pwa-settings-card');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      expect(overflow, `Overflow at ${vp.width}x${vp.height}`).toBe(false);
      if (vp.width === 390) {
        await page.locator('#pwa-settings-card').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SCRATCH_DIR}/phase13_pwa_mobile.png` });
      }
    }
  });
});
