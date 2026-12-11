import { test, expect } from '@playwright/test';

async function openBrowse(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
  await page.locator('#sb-browse').click();
  await page.waitForSelector('#browse-page.active');
}

test.describe('Helix Reader V3 — Universal Search, Grid/List Views & Access Resolver', () => {
  test('Grid/List Switch, Save on Search Cards, ISBN & Language Filters, Author Companion & Resolver', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBrowse(page);

    // 1. Honest Coverage Strip & Grid View Save Button
    await expect(page.locator('#browse-coverage-strip')).toContainText('Honest Coverage');
    await expect(page.locator('#browse-coverage-strip')).toContainText('Unique Works');
    const saveGridBtn = page.locator('#browse-results-grid .card-save-mini').first();
    await expect(saveGridBtn).toBeVisible();
    await saveGridBtn.click();
    await expect(page.locator('#browse-results-grid .card-save-mini').first()).toContainText('Saved');

    // 2. Switch to List View & verify List Rows + Actions
    await page.locator('#browse-view-list-btn').click();
    await expect(page.locator('#browse-results-grid.books-list-view')).toBeVisible();
    const firstListRow = page.locator('#browse-results-grid .book-list-row').first();
    await expect(firstListRow).toBeVisible();
    await expect(firstListRow).toContainText(/Quick Preview/);

    // 3. Query Federated Search ("Einstein") & inspect Author Companion + Related Subjects
    await page.locator('#browse-search-input').fill('Einstein');
    await page.waitForTimeout(1600);
    await expect(page.locator('#browse-results-grid')).toContainText(/Einstein|Relativity/i);
    await expect(page.locator('#browse-author-companion')).toBeVisible();
    await expect(page.locator('#browse-related-strip')).toBeVisible();
    await page.screenshot({ path: 'docs/screenshots/v3_search_list_desktop.png' });

    // 4. Exact ISBN Match Check
    await page.locator('#browse-search-field').selectOption('isbn');
    await page.locator('#browse-search-input').fill('9780141439518');
    await page.waitForTimeout(600);
    await expect(page.locator('#browse-results-grid')).toContainText(/Pride and Prejudice/i);
    await page.locator('#browse-search-field').selectOption('all');

    // 5. Switch back to Grid View and test Universal Book Access Resolver on synthetic federated match
    await page.locator('#browse-view-grid-btn').click();
    const resolved = await page.evaluate(async () => {
      const syntheticOl = {
        id: 'ol-test-dracula',
        title: 'Dracula',
        author: 'Bram Stoker',
        public_domain: false,
        availabilityStatus: 'unavailable',
        contentSource: 'Open Library'
      };
      return window.HelixAPI.resolveUniversalAccess(syntheticOl, window.HelixApp.masterBooks);
    });
    expect(resolved.canReadInApp).toBeTruthy();
    expect(resolved.resolvedLocalBookId).toBe('RES-HOR-0043');

    // 6. Verify Telemetry Never Logs Raw Search Query ("9780141439518")
    const telDump = await page.evaluate(() => JSON.stringify(window.HelixTelemetry?.getEvents?.() || []));
    expect(telDump).not.toContain('9780141439518');

    // 7. Mobile (375px) Search Responsiveness
    await page.setViewportSize({ width: 375, height: 812 });
    await page.locator('#browse-search-input').fill('');
    await page.waitForTimeout(450);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBeFalsy();
    await page.screenshot({ path: 'docs/screenshots/v3_search_grid_mobile.png' });

    expect(errors).toEqual([]);
  });
});
