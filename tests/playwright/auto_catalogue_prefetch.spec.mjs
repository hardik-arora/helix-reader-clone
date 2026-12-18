import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const APP_URL = 'http://127.0.0.1:4173/helix-reader-clone/';

test.describe('Automatic Catalogue Loading, Prefetching, IndexedDB Cache & Seamless Infinite Scroll', () => {
  test.setTimeout(180000);

  test('Preloads on homepage init, hydrates instantly from IndexedDB on reload, infinite-scrolls cleanly on desktop & mobile without manual Load More buttons', async ({ page }) => {
    const consoleErrors = [];
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        const isExternalApiNoise =
          /Failed to load resource: the server responded with a status of (401|403|429|404)/.test(txt) ||
          /Access to fetch at 'https:\/\/(api\.crossref\.org|api\.openalex\.org|www\.googleapis\.com|directory\.doabooks\.org|standardebooks\.org)/.test(txt) ||
          /firebasedatabase\.app\/.*violates the following Content Security Policy directive/.test(txt) ||
          txt === 'Failed to load resource: net::ERR_FAILED';
        if (!isExternalApiNoise) {
          consoleErrors.push(txt);
        }
      }
    });

    // Clear prior IndexedDB catalogCache before testing cold boot preload
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.book-card', { timeout: 12000 });

    // 1. Wait on HOMEPAGE (never clicking Browse yet) until boot preloader populates dynamicSearchCache & IndexedDB
    await page.waitForFunction(() => (window.HelixApp?.dynamicSearchCache || []).length >= 25, null, { timeout: 25000 });
    await expect.poll(async () => {
      return await page.evaluate(async () => {
        const snap = await window.HelixStorage.getCachedBrowseSnapshot();
        return (snap?.books || []).length;
      });
    }, { timeout: 25000 }).toBeGreaterThanOrEqual(20);

    const preBrowseState = await page.evaluate(async () => {
      const snap = await window.HelixStorage.getCachedBrowseSnapshot();
      const cache = window.HelixApp.dynamicSearchCache || [];
      const ids = cache.map((b) => b.id);
      return {
        currentPage: window.HelixApp.currentPage,
        preloadedRamCount: cache.length,
        uniqueIdCount: new Set(ids).size,
        idbCount: (snap?.books || []).length,
        idbMaxPage: snap?.maxPage || 0
      };
    });
    expect(preBrowseState.currentPage).toBe('home');
    expect(preBrowseState.preloadedRamCount).toBeGreaterThanOrEqual(25);
    expect(preBrowseState.uniqueIdCount).toBe(preBrowseState.preloadedRamCount);
    expect(preBrowseState.idbCount).toBeGreaterThanOrEqual(20);

    // 2. Navigate to Browse: books are ALREADY populated & zero manual Load More / Previous / Next buttons exist
    await page.locator('#sb-browse').click();
    await page.waitForSelector('#browse-page.active');

    const immediateBrowse = await page.evaluate(() => ({
      renderedCards: document.querySelectorAll('#browse-results-grid .book-card').length,
      loadMoreBtnCount: document.querySelectorAll('#browse-load-more-btn').length,
      pagerBtns: document.querySelectorAll('#browse-pagination-bar button').length,
      heading: document.getElementById('browse-heading')?.textContent || '',
      hasMore: Boolean(window.HelixApp.hasMoreGlobalPages)
    }));
    expect(immediateBrowse.renderedCards).toBeGreaterThanOrEqual(24);
    expect(immediateBrowse.loadMoreBtnCount).toBe(0);
    expect(immediateBrowse.pagerBtns).toBe(0);
    expect(immediateBrowse.heading).toContain('Global Catalog & Curated Collection');

    // 3. Scroll seamlessly down BEFORE hitting bottom — should auto-expand visible cards & prefetch more without clicking anything
    const initialCardCount = immediateBrowse.renderedCards;
    for (let step = 0; step < 3; step++) {
      await page.evaluate(() => {
        window.scrollTo(0, Math.max(0, document.documentElement.scrollHeight - window.innerHeight - 350));
      });
      await page.waitForTimeout(600);
      await page.evaluate(() => {
        const s = document.getElementById('browse-infinite-sentinel');
        if (s) s.scrollIntoView({ behavior: 'instant', block: 'end' });
      });
      await page.waitForTimeout(900);
    }

    await page.waitForFunction((startCount) => {
      return document.querySelectorAll('#browse-results-grid .book-card').length > startCount;
    }, initialCardCount, { timeout: 22000 });

    const afterScrollState = await page.evaluate(() => {
      const cache = window.HelixApp.dynamicSearchCache || [];
      const uniqueIds = new Set(cache.map((b) => b.id));
      const domCards = document.querySelectorAll('#browse-results-grid .book-card').length;
      const chunks = document.querySelectorAll('#browse-results-grid .browse-virtual-chunk').length;
      return {
        domCards,
        chunks,
        ramCount: cache.length,
        uniqueCount: uniqueIds.size,
        globalPage: window.HelixApp.globalSearchPage
      };
    });
    expect(afterScrollState.domCards).toBeGreaterThan(initialCardCount);
    expect(afterScrollState.uniqueCount).toBe(afterScrollState.ramCount);
    expect(afterScrollState.globalPage).toBeGreaterThanOrEqual(2);

    // 4. Reload page & verify IndexedDB hydrates books IMMEDIATELY (before remote fetch finishes)
    await page.goto(`${APP_URL}#browse`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#browse-page.active .book-card', { timeout: 8000 });
    const postReload = await page.evaluate(() => {
      const cache = window.HelixApp.dynamicSearchCache || [];
      return {
        ramCount: cache.length,
        uniqueIds: new Set(cache.map((b) => b.id)).size,
        domCards: document.querySelectorAll('#browse-results-grid .book-card').length,
        loadMoreBtnCount: document.querySelectorAll('#browse-load-more-btn').length
      };
    });
    expect(postReload.ramCount).toBeGreaterThanOrEqual(25);
    expect(postReload.uniqueIds).toBe(postReload.ramCount);
    expect(postReload.domCards).toBeGreaterThanOrEqual(24);
    expect(postReload.loadMoreBtnCount).toBe(0);

    // 4b. Verify Stale IndexedDB cache triggers silent background refresh while keeping visible books intact
    await page.evaluate(async () => {
      const dbReq = indexedDB.open('HelixReaderV2DB', 4);
      await new Promise((resolve) => {
        dbReq.onsuccess = (e) => {
          const db = e.target.result;
          const tx = db.transaction('catalogCache', 'readwrite');
          const store = tx.objectStore('catalogCache');
          const req = store.getAll();
          req.onsuccess = () => {
            for (const r of (req.result || [])) {
              r.fetchedAt = Date.now() - (2 * 60 * 60 * 1000); // backdate 2 hours
              store.put(r);
            }
          };
          tx.oncomplete = () => resolve(true);
        };
      });
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#browse-page.active .book-card', { timeout: 8000 });
    const staleImmediateCount = await page.evaluate(() => document.querySelectorAll('#browse-results-grid .book-card').length);
    expect(staleImmediateCount).toBeGreaterThanOrEqual(24);
    await expect.poll(async () => {
      return await page.evaluate(async () => {
        const snap = await window.HelixStorage.getCachedBrowseSnapshot();
        return Boolean(snap && !snap.hasStale && (snap.books || []).length >= 20);
      });
    }, { timeout: 22000 }).toBe(true);

    // 5. Verify filters & search still work smoothly alongside auto-catalogue
    await page.locator('#browse-genre-chips .filter-chip[data-genre="Philosophy"]').click();
    await page.waitForFunction(() => !window.HelixApp.isGlobalSearching && (window.HelixApp.dynamicSearchCache || []).length > 0, null, { timeout: 18000 });
    const philCount = await page.evaluate(() => document.querySelectorAll('#browse-results-grid .book-card').length);
    expect(philCount).toBeGreaterThanOrEqual(5);

    // 6. Verify Mobile Viewport (390x844) automatic scroll & zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#browse-genre-chips .filter-chip[data-genre="All"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#browse-results-grid .book-card').length >= 24, null, { timeout: 18000 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight - 200));
    await page.waitForTimeout(800);
    const mobileMetrics = await page.evaluate(() => ({
      docWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      cards: document.querySelectorAll('#browse-results-grid .book-card').length,
      manualBtns: document.querySelectorAll('#browse-pagination-bar button').length
    }));
    expect(mobileMetrics.overflowX).toBe(false);
    expect(mobileMetrics.cards).toBeGreaterThanOrEqual(24);
    expect(mobileMetrics.manualBtns).toBe(0);
    expect(consoleErrors).toEqual([]);

    const reportPath = path.resolve(process.cwd(), 'docs/auto_catalogue_metrics.json');
    fs.writeFileSync(reportPath, JSON.stringify({
      generatedAt: new Date().toISOString(),
      preBrowseState,
      immediateBrowse,
      afterScrollState,
      postReload,
      philCount,
      mobileMetrics,
      consoleErrors
    }, null, 2));
  });
});
