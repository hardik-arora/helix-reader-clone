import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60 && window.HelixUniverse));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Signature Feature 1: Helix Universe Knowledge Graph', () => {
  test('Explore Book in Graph, Verified vs Inferred Labels, Expand, Filter, Personal Link & Responsive Layout', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // 1. Open Frankenstein Book Details and launch Helix Universe directly
    await page.evaluate(() => window.HelixApp.openBookDetails('RES-FIC-0021'));
    await page.waitForSelector('#book-detail-target');
    await page.locator('#book-detail-target button:has-text("Explore in Universe")').click();
    await page.waitForSelector('#universe-page.active');
    await page.waitForTimeout(300);

    // 2. Verify Canvas dimensions & Inspector separation of Verified Factual vs Inferred links
    const snap1 = await page.evaluate(() => {
      const c = document.getElementById('universe-graph-canvas');
      return {
        ...window.HelixUniverse.getSnapshot(),
        canvasW: c ? c.width : 0,
        canvasH: c ? c.height : 0
      };
    });
    expect(snap1.focalId).toBe('book:RES-FIC-0021');
    expect(snap1.canvasW).toBeGreaterThan(200);
    expect(snap1.canvasH).toBeGreaterThan(200);
    expect(snap1.nodeCount).toBeGreaterThan(10);
    expect(snap1.factualEdges).toBeGreaterThan(3);
    expect(snap1.inferredEdges).toBeGreaterThan(0);

    await expect(page.locator('#universe-inspector')).toContainText('Frankenstein');
    await expect(page.locator('#universe-inspector')).toContainText('Verified Metadata');
    await expect(page.locator('#universe-inspector')).toContainText('Inferred · Not Historical Influence');

    // 3. Desktop Screenshot
    await page.screenshot({ path: 'docs/screenshots/v3_universe_desktop.png' });

    // 4. Filter Relationships (toggle Inferred off & back on) + Search + Expand
    await page.locator('[data-edge-filter="inferred"]').click();
    const snapNoInferred = await page.evaluate(() => window.HelixUniverse.getSnapshot());
    expect(snapNoInferred.inferredEdges).toBe(0);
    await page.locator('[data-edge-filter="inferred"]').click();

    await page.locator('#universe-expand-btn').click();
    const snapExpanded = await page.evaluate(() => window.HelixUniverse.getSnapshot());
    expect(snapExpanded.nodeCount).toBeGreaterThan(snap1.nodeCount);

    await page.locator('#universe-search-input').fill('Mary Shelley');
    await expect(page.locator('#universe-inspector')).toContainText('Mary Shelley');

    // 5. Switch to Accessible Structured List & back to Canvas
    await page.locator('#universe-view-list-btn').click();
    await expect(page.locator('#universe-structured-list')).toBeVisible();
    await page.locator('#universe-view-canvas-btn').click();
    await expect(page.locator('#universe-graph-canvas')).toBeVisible();

    // 6. Save Book to Library inside Inspector + Create & Delete Personal Knowledge Connection
    await page.locator('#universe-search-input').fill('');
    await page.evaluate(() => window.HelixUniverse.selectNode('book:RES-FIC-0021'));
    await page.locator('#universe-save-book-btn').click();
    await expect(page.locator('#universe-save-book-btn')).toContainText('✓ Saved');

    const secretNote = 'Comparative study of scientific hubris';
    await page.locator('#universe-connect-label').fill(secretNote);
    await page.locator('#universe-inspector button:has-text("+ Create Personal Link")').click();
    const snapWithUser = await page.evaluate(() => window.HelixUniverse.getSnapshot());
    expect(snapWithUser.userEdges).toBe(1);
    await expect(page.locator('#universe-inspector')).toContainText(secretNote);

    // Privacy check: personal knowledge connection note must NEVER leak to telemetry
    const telDump = await page.evaluate(() => JSON.stringify(window.HelixTelemetry?.getEvents?.() || []));
    expect(telDump).not.toContain('scientific hubris');

    // Delete personal link
    await page.locator('#universe-inspector button[aria-label="Remove user connection"]').click();
    const snapAfterDel = await page.evaluate(() => window.HelixUniverse.getSnapshot());
    expect(snapAfterDel.userEdges).toBe(0);

    // 7. Live Federated Discovery button works without uncaught JS errors
    await page.locator('#universe-live-expand-btn').click();
    await expect(page.locator('#universe-live-expand-btn')).toBeEnabled({ timeout: 10000 });

    // 8. Responsive iPad (768px) & Mobile (375px) zero-overflow check + Screenshot
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      const el = document.querySelector('.universe-studio-grid');
      if (el) el.scrollIntoView({ block: 'start' });
    });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true);
    await page.screenshot({ path: 'docs/screenshots/v3_universe_mobile.png' });

    expect(errors).toEqual([]);
  });
});
