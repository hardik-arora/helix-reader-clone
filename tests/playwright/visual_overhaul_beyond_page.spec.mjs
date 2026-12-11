import { test, expect } from '@playwright/test';

test.describe('Helix Reader — HELIX BEYOND THE PAGE Visual & 3D Asset Verification', () => {
  test('1. 3D GLB Models, Bespoke Scene Assets, Dark Discovery vs Warm Ivory Reader & Zero Overflow', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/helix-reader-clone/index.html');
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60 && window.Helix3D));

    // Verify Dark Forest-Green discovery shell palette & local visual asset loads
    const discoveryTone = await page.evaluate(() => {
      const bg = getComputedStyle(document.body).backgroundColor;
      const heroBg = getComputedStyle(document.querySelector('.v3-editorial-hero')).backgroundImage;
      return { bg, heroBg };
    });
    expect(discoveryTone.heroBg).toContain('hero-observatory.jpg');
    expect(discoveryTone.bg).not.toBe('rgb(250, 246, 238)'); // Not flat beige!

    // Verify Hero 3D Tome WebGL Canvas mounted and painted first frame
    await page.waitForSelector('#home-hero-3d-tome canvas.helix-3d-canvas[data-ready="1"]', { timeout: 10000 });
    await page.waitForTimeout(450);
    const hero3dBox = await page.locator('#home-hero-3d-tome canvas.helix-3d-canvas').boundingBox();
    expect(hero3dBox.width).toBeGreaterThan(100);
    expect(hero3dBox.height).toBeGreaterThan(100);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_home_desktop.png' });
    await page.screenshot({ path: 'docs/screenshots/v3_home_recomposed_viewport_1440x900.png', fullPage: false });
    await page.screenshot({ path: 'docs/screenshots/v3_home_recomposed_full.png', fullPage: true });

    // Verify all 8 Enter Another World picture portals loaded with real local imagery and route to discovery
    const portalAudit = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#home-genre-grid .genre-portal-card'));
      const names = cards.map((c) => c.dataset.genre);
      const loadedImgs = cards.filter((c) => {
        const img = c.querySelector('img.genre-portal-img');
        return img && img.complete && img.naturalWidth > 100;
      }).length;
      return { names, loadedImgs, total: cards.length };
    });
    expect(portalAudit.total).toBe(8);
    expect(portalAudit.loadedImgs).toBe(8);
    expect(portalAudit.names).toEqual(['Fantasy', 'Mystery', 'Romance', 'Science Fiction', 'History', 'Horror', 'Philosophy', 'Adventure']);

    // Verify Collection Wing Switcher & Section 5/6 Intro Banners
    await page.locator('.home-wing-tab[data-wing="hidden"]').click();
    await expect(page.locator('.home-wing-panel[data-wing-panel="hidden"].active')).toBeVisible();
    await page.locator('.home-wing-tab[data-wing="recent"]').click();
    await expect(page.locator('#home-universe-spotlight')).toContainText('The Universe of Knowledge');
    await expect(page.locator('#home-library-sanctuary')).toContainText('Your Personal Library');

    // Verify Genre Portal opens corresponding discovery results (test Philosophy & Science Fiction portals)
    await page.locator('#home-genre-grid .genre-portal-card[data-genre="Philosophy"]').click();
    await page.waitForSelector('#browse-page.active');
    await expect(page.locator('#browse-results-grid')).toContainText('Meditations');
    await page.locator('#sb-home').click();
    await page.waitForSelector('#home-page.active');
    await page.locator('#home-genre-grid .genre-portal-card[data-genre="Science Fiction"]').click();
    await page.waitForSelector('#browse-page.active');
    await expect(page.locator('#browse-results-grid')).toContainText(/Time Machine|War of the Worlds|Frankenstein/);
    await page.locator('#sb-home').click();
    await page.waitForSelector('#home-page.active');

    // Book Details 3D Edition Viewer
    await page.evaluate(() => window.HelixApp.openBookDetails('RES-FIC-0020'));
    await page.waitForSelector('#book-page.active');
    await page.waitForSelector('#detail-3d-tome canvas.helix-3d-canvas[data-ready="1"]', { timeout: 10000 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_book_details_desktop.png' });

    // Studio Reader Warm Ivory Sanctuary Contrast Verification
    await page.locator('#book-detail-target button:has-text("Read Full Book")').first().click();
    await page.waitForSelector('#reader-page.active');
    await page.waitForTimeout(1200);
    const readerBg = await page.evaluate(() => getComputedStyle(document.getElementById('reader-shell')).backgroundColor);
    expect(readerBg).toMatch(/rgb\(246,\s*239,\s*224\)|rgb\(253,\s*250,\s*242\)/);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_reader_ivory_desktop.png' });
    await page.evaluate(() => window.HelixReader.closeReader());

    // Personal Library Reading Room
    await page.locator('#sb-library').click();
    await page.waitForSelector('#library-page.active');
    await page.waitForTimeout(450);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_library_desktop.png' });

    // Helix Universe 3D Celestial Backdrop + Transparent Graph
    await page.locator('#sb-universe').click();
    await page.waitForSelector('#universe-page.active');
    await page.waitForSelector('#universe-3d-backdrop canvas.universe-nebula-canvas[data-ready="1"]', { timeout: 10000 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_universe_desktop.png' });

    // Reading Passport 3D Illuminated Globe + Synced SVG
    await page.locator('#sb-passport').click();
    await page.waitForSelector('#passport-page.active');
    await page.waitForSelector('#passport-globe-stage canvas.passport-globe-canvas[data-ready="1"]', { timeout: 10000 });
    await expect(page.locator('#passport-page svg.passport-world-svg')).toBeVisible();
    await page.waitForTimeout(450);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_passport_desktop.png' });

    // Login Sanctuary Artwork Page
    await page.evaluate(() => window.HelixApp.navigate('auth'));
    await page.waitForSelector('#auth-page.active');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_login_desktop.png' });

    // Mobile 390x844 Overflow + Home Render Check
    await page.evaluate(() => window.HelixApp.navigate('home'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const mobOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(mobOverflow).toBe(false);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_home_mobile.png' });

    expect(errors).toEqual([]);
  });
});
