import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60 && window.HelixPassport));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Signature Feature 3: Reading Passport', () => {
  test('World Map, Author vs Publication vs Setting Distinction, Real Stamps, Challenges & Mobile', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // 1. Open Reading Passport from Sidebar
    await page.locator('#sb-passport').click();
    await expect(page.locator('#passport-page')).toHaveClass(/active/);
    await expect(page.locator('#passport-page svg.passport-world-svg')).toBeVisible();

    // Verify honest zero-fabrication initial state
    const initSnap = await page.evaluate(() => window.HelixPassport.getSnapshot());
    expect(initSnap.completedBooks).toBe(0);
    expect(initSnap.stampedCountries).toEqual([]);

    const unverifiedGeo = await page.evaluate(() => window.HelixPassport.getBookGeo({ id: 'unverified-1', title: 'X', author: 'Anon' }));
    expect(unverifiedGeo.verified).toBe(false);
    expect(unverifiedGeo.authorLabel).toContain('Not Verified');

    // 2. Test Distinction: Author Nationality vs Fictional Setting
    // Romania appears under Fictional Setting (Dracula), NOT Author Nationality
    await page.locator('[data-lens="setting"]').click();
    await page.locator('[data-pcountry="RO"]').click();
    await expect(page.locator('#passport-page')).toContainText('Dracula');
    await expect(page.locator('#passport-page')).toContainText('Ireland (Bram Stoker)');
    await expect(page.locator('#passport-page')).toContainText('Transylvania (Romania)');

    await page.locator('[data-lens="author"]').click();
    await expect(page.locator('.passport-books-geo-grid')).not.toContainText('Dracula');

    // Ireland under Author Nationality contains Dracula & Dorian Gray
    await page.locator('[data-pcountry="IE"]').click();
    await expect(page.locator('.passport-books-geo-grid')).toContainText('Dracula');
    await expect(page.locator('.passport-books-geo-grid')).toContainText('The Picture of Dorian Gray');

    // Denmark under Fictional Setting contains Hamlet
    await page.locator('[data-lens="setting"]').click();
    await page.locator('[data-pcountry="DK"]').click();
    await expect(page.locator('.passport-books-geo-grid')).toContainText('Hamlet');

    // 3. Language Filter -> Japanese -> The Tale of Genji
    await page.locator('[data-lens="all"]').click();
    await page.locator('#passport-page button:has-text("Show All Countries")').click();
    await page.locator('#passport-lang-select').selectOption('Japanese');
    await expect(page.locator('.passport-books-geo-grid')).toContainText('The Tale of Genji');

    // 4. Mark two genuine books completed and verify authentic Country Stamps + Challenges update
    await page.locator('#passport-lang-select').selectOption('All');
    await page.evaluate(() => {
      window.HelixApp.toggleCompleted('RES-HOR-0043'); // Dracula (IE / UK / RO)
      window.HelixApp.toggleCompleted('RES-WLD-0054'); // The Tale of Genji (JP)
      window.HelixPassport.render();
    });

    const afterSnap = await page.evaluate(() => window.HelixPassport.getSnapshot());
    expect(afterSnap.completedBooks).toBe(2);
    expect(afterSnap.stampedCountries).toEqual(expect.arrayContaining(['IE', 'UK', 'RO', 'JP']));
    expect(afterSnap.stampedContinents).toEqual(expect.arrayContaining(['Europe', 'Asia']));
    expect(afterSnap.stampedLanguages).toEqual(expect.arrayContaining(['English', 'Japanese']));
    await expect(page.locator('#passport-stamps-list')).toContainText('Ireland');
    await expect(page.locator('#passport-stamps-list')).toContainText('Japan');

    // Customize goal input
    await page.locator('#passport-countries-goal').fill('10');
    await page.locator('#passport-countries-goal').dispatchEvent('change');
    await expect(page.locator('#passport-challenge-panel')).toContainText('/ 10');

    // Desktop Screenshot
    await page.screenshot({ path: 'docs/screenshots/v3_passport_desktop.png' });

    // 5. Live Worldwide Discovery on Japan
    await page.locator('[data-pcountry="JP"]').click();
    await page.locator('#passport-live-discover-btn').click();
    await expect(page.locator('#passport-live-discover-btn')).toBeEnabled({ timeout: 10000 });

    // 6. Tablet (768px) & Mobile (375px) zero-overflow check + Screenshot
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true);
    await page.screenshot({ path: 'docs/screenshots/v3_passport_mobile.png' });

    expect(errors).toEqual([]);
  });
});
