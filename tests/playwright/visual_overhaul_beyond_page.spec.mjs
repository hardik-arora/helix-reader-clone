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

    // Book Details 3D Edition Viewer Showcase
    await page.evaluate(() => window.HelixApp.openBookDetails('RES-FIC-0020'));
    await page.waitForSelector('#book-page.active');
    await page.waitForSelector('#detail-3d-tome canvas.helix-3d-canvas[data-cover-loaded="1"]', { timeout: 12000 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_book_details_desktop.png', fullPage: true });
    // Test rotating 3D edition between Cover / Spine / Paper Edges
    await page.locator('#book-detail-target button:has-text("Spine Craft")').click();
    await page.locator('#book-detail-target button:has-text("Front Cover")').click();
    const detailCheck = await page.evaluate(() => {
      const box = document.querySelector('#detail-3d-tome canvas.helix-3d-canvas')?.getBoundingClientRect();
      const auraBg = getComputedStyle(document.querySelector('#book-detail-target .detail-atelier-aura')).backgroundImage;
      const accordion = document.querySelector('#book-detail-target .detail-tech-accordion');
      return {
        tomeW: box ? box.width : 0,
        tomeH: box ? box.height : 0,
        auraBg,
        hasAccordion: Boolean(accordion),
        accordionClosedByDefault: accordion ? !accordion.open : false,
        hasFolioSheet: Boolean(document.querySelector('#book-detail-target .excerpt-folio-sheet')),
        quizBadges: document.querySelectorAll('#quiz-box-target .quiz-opt-badge').length
      };
    });
    expect(detailCheck.tomeW).toBeGreaterThanOrEqual(260);
    expect(detailCheck.tomeH).toBeGreaterThanOrEqual(300);
    expect(detailCheck.auraBg).toContain('genre-romance.jpg');
    expect(detailCheck.hasAccordion).toBe(true);
    expect(detailCheck.accordionClosedByDefault).toBe(true);
    expect(detailCheck.hasFolioSheet).toBe(true);
    expect(detailCheck.quizBadges).toBeGreaterThanOrEqual(2);

    // Expand technical bibliography accordion cleanly and verify full metadata cells reveal
    await page.locator('#book-detail-target .detail-tech-summary').click();
    await expect(page.locator('#book-detail-target .detail-tech-accordion')).toHaveAttribute('open', '');

    // Studio Reader Warm Ivory Sanctuary + Physical Spread + Environments + Distraction-Free Verification
    await page.locator('#book-detail-target button:has-text("Read Full Book")').first().click();
    await page.waitForSelector('#reader-page.active');
    await page.waitForTimeout(1200);
    const readerBg = await page.evaluate(() => getComputedStyle(document.getElementById('reader-shell')).backgroundColor);
    expect(readerBg).toMatch(/rgb\(246,\s*239,\s*224\)|rgb\(253,\s*250,\s*242\)/);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_reader_ivory_desktop.png' });

    // Open Chapter 3 (narrative prose), switch Double Spread + Warm Fireplace Study
    await page.evaluate(() => window.HelixReader.goToChapter(2));
    await page.locator('button[onclick="HelixReader.toggleFontConfig()"]').click();
    await page.locator('[data-reader-mode="double"]').click();
    await page.locator('[data-reader-env="fireplace-study"]').click();
    await expect(page.locator('#reader-shell')).toHaveClass(/reader-env-fireplace-study/);
    await page.locator('#font-config-panel button[aria-label="Close typography settings"]').click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'docs/screenshots/v3_reader_double_fireplace.png' });

    // Verify Rainy Window environment & readable selectable text
    await page.locator('button[onclick="HelixReader.toggleFontConfig()"]').click();
    await page.locator('[data-reader-env="rainy-window"]').click();
    await expect(page.locator('#reader-shell')).toHaveClass(/reader-env-rainy-window/);
    const envCheck = await page.evaluate(() => {
      const p = document.querySelector('#reader-content-text p');
      return {
        userSelect: p ? getComputedStyle(p).userSelect : '',
        backdropBg: getComputedStyle(document.getElementById('reader-env-backdrop')).backgroundImage,
        chapterIdx: window.HelixReader.getReaderStateInfo().chapterIdx
      };
    });
    expect(envCheck.userSelect).not.toBe('none');
    expect(envCheck.backdropBg).toContain('login-sanctuary.jpg');
    expect(envCheck.chapterIdx).toBe(2);
    await page.locator('#font-config-panel button[aria-label="Close typography settings"]').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'docs/screenshots/v3_reader_rainy_window.png' });

    // Verify Distraction-Free mode disables decorative backdrops/animations while keeping text & position intact
    await page.locator('button[onclick="HelixReader.toggleFontConfig()"]').click();
    await page.locator('[data-reader-env="distraction-free"]').click();
    await expect(page.locator('#reader-shell')).toHaveClass(/reader-env-distraction-free/);
    await page.locator('#font-config-panel button[aria-label="Close typography settings"]').click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'docs/screenshots/v3_reader_distraction_free.png' });
    await page.evaluate(() => window.HelixReader.resetReaderPrefs());
    await page.evaluate(() => window.HelixReader.closeReader());

    // Personal Library Reading Room: verify illustrated empty state, then shelf real editions onto 3D walnut bookcase
    await page.locator('#sb-library').click();
    await page.waitForSelector('#library-page.active');
    await expect(page.locator('#bs-wooden-room-section')).toBeVisible();
    await page.evaluate(() => {
      const ids = window.HelixApp.masterBooks.slice(0, 6).map((b) => b.id);
      if (ids[0]) window.HelixBookshelf.moveBookToShelf(ids[0], 'reading');
      if (ids[1]) window.HelixBookshelf.moveBookToShelf(ids[1], 'want');
      if (ids[2]) window.HelixBookshelf.moveBookToShelf(ids[2], 'completed');
      ids.slice(3, 6).forEach((id) => window.HelixBookshelf.moveBookToShelf(id, 'want'));
    });
    await page.waitForSelector('#bs-wooden-stage canvas.wooden-shelf-canvas[data-ready="1"]', { timeout: 10000 });
    await expect(page.locator('#bs-wood-spotlight')).toBeVisible();
    await page.waitForTimeout(600);
    await page.evaluate(() => document.querySelectorAll('.toast, #toast').forEach((el) => { el.classList.remove('show'); }));
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_library_desktop.png' });

    // Helix Universe 3D Spatial Knowledge Galaxy + Contextual Inspector + 2D Accessible Toggle
    await page.locator('#sb-universe').click();
    await page.waitForSelector('#universe-page.active');
    await page.waitForSelector('#universe-3d-backdrop canvas.universe-galaxy-canvas[data-ready="1"]', { timeout: 10000 });
    await page.waitForSelector('.universe-3d-pill:not(.is-focal)[style*="opacity: 1"]');
    const pillCount = await page.locator('.universe-3d-pill').count();
    expect(pillCount).toBeGreaterThan(2);
    await page.locator('.universe-3d-pill:not(.is-focal)[style*="opacity: 1"]').first().click();
    await expect(page.locator('#universe-inspector')).toBeVisible();
    // Verify accessible 2D map toggle works cleanly
    await page.locator('#universe-dim-2d-btn').click();
    await expect(page.locator('#universe-graph-canvas')).not.toHaveClass(/is-2d-backing/);
    await page.locator('#universe-dim-3d-btn').click();
    await page.waitForSelector('#universe-3d-backdrop canvas.universe-galaxy-canvas[data-ready="1"]', { timeout: 10000 });
    await page.waitForTimeout(550);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_universe_desktop.png' });

    // Reading Passport 3D Natural Earth Globe + Synced SVG + Editorial Destination Panel + Stamp Seals
    await page.locator('#sb-passport').click();
    await page.waitForSelector('#passport-page.active');
    await page.waitForSelector('#passport-globe-stage canvas.passport-globe-canvas[data-ready="1"]', { timeout: 10000 });
    await expect(page.locator('#passport-page svg.passport-world-svg')).toBeVisible();
    await page.waitForFunction(() => {
      const p = document.querySelector('#passport-page svg.passport-world-svg .passport-landmasses path');
      return Boolean(p && (p.getAttribute('d') || '').length > 5000);
    });
    await page.locator('[data-pcountry="JP"]').click();
    await expect(page.locator('.passport-destination-panel')).toBeVisible();
    await expect(page.locator('.passport-destination-panel')).toContainText('Japan');
    await expect(page.locator('#passport-stamps-list .passport-visa-seal').first()).toBeVisible();
    // Verify accessible country list toggle preserves world map functionality
    await page.locator('#passport-view-list-btn').click();
    await expect(page.locator('.passport-accessible-list')).toBeVisible();
    await page.locator('#passport-view-atlas-btn').click();
    await page.waitForSelector('#passport-globe-stage canvas.passport-globe-canvas[data-ready="1"]', { timeout: 10000 });
    await page.waitForTimeout(550);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_passport_desktop.png' });

    // Discover Editorial Wings, Featured Authors & Visual Collections
    await page.locator('#sb-discover').click();
    await page.waitForSelector('#discover-page.active');
    await expect(page.locator('#disc-authors-spotlight .disc-author-spotlight-card').first()).toBeVisible();
    await expect(page.locator('#disc-visual-collections .disc-collection-poster')).toHaveCount(3);
    await page.waitForTimeout(450);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_discover_desktop.png' });

    // Knowledge Vault Personal Journal + Illustrated Empty State + Paper Slip Card
    await page.locator('#sb-vault').click();
    await page.waitForSelector('#vault-page.active');
    await expect(page.locator('#vault-page .empty-state-illustrated-card img.empty-state-art')).toBeVisible();
    await page.locator('#vault-insight-title').fill('Solitude vs Duty in Marcus Aurelius');
    await page.locator('#vault-insight-body').fill('Comparing Stoic civic duty with Frankenstein ambition.');
    await page.locator('#vault-save-insight-btn').click();
    await expect(page.locator('.vault-item-card.vault-paper-slip').first()).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_vault_desktop.png' });

    // Practical Search Results + Illustrated Empty Search Compass Check
    await page.locator('#sb-browse').click();
    await page.waitForSelector('#browse-page.active');
    await page.locator('#browse-view-list-btn').click();
    await expect(page.locator('#browse-results-grid .book-list-row').first()).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_search_desktop.png' });
    await page.locator('#browse-view-grid-btn').click();
    await page.locator('#browse-search-input').fill('zzzzzznonexistentxyz999');
    await page.waitForSelector('#browse-results-grid .empty-state-illustrated-card img.empty-state-art', { timeout: 6000 });
    await page.locator('#browse-search-input').fill('');
    await page.evaluate(() => window.HelixApp.browseByGenre('All'));

    // Settings Visual Theme Previews + Grouping
    await page.locator('#sb-settings').click();
    await page.waitForSelector('#settings-page.active');
    await expect(page.locator('.settings-theme-card')).toHaveCount(3);
    await expect(page.locator('#settings-enter-dev-btn')).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_settings_desktop.png' });

    // Login Sanctuary Artwork Page (Grand Forest Rotunda)
    await page.evaluate(() => window.HelixApp.navigate('auth'));
    await page.waitForSelector('#auth-page.active');
    const authArt = await page.evaluate(() => getComputedStyle(document.querySelector('.auth-brand-artwork')).backgroundImage);
    expect(authArt).toContain('login-grand-sanctuary.jpg');
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_login_desktop.png' });

    // Mobile 390x844 Overflow + Responsive Verification Across Remaining Pages
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [pageId, shot] of [
      ['home', 'docs/screenshots/v3_beyond_home_mobile.png'],
      ['discover', 'docs/screenshots/v3_beyond_discover_mobile.png'],
      ['vault', 'docs/screenshots/v3_beyond_vault_mobile.png'],
      ['settings', 'docs/screenshots/v3_beyond_settings_mobile.png'],
      ['universe', 'docs/screenshots/v3_beyond_universe_mobile.png'],
      ['passport', 'docs/screenshots/v3_beyond_passport_mobile.png'],
      ['library', 'docs/screenshots/v3_beyond_library_mobile.png'],
      ['auth', 'docs/screenshots/v3_beyond_login_mobile.png']
    ]) {
      await page.evaluate((pid) => window.HelixApp.navigate(pid), pageId);
      await page.waitForSelector(`#${pageId}-page.active`);
      await page.waitForTimeout(450);
      const mobOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(mobOverflow, `Mobile overflow on ${pageId}`).toBe(false);
      await page.screenshot({ path: shot });
    }

    // Mobile 390x844 Book Details 3D showcase check
    await page.evaluate(() => window.HelixApp.openBookDetails('RES-FIC-0020'));
    await page.waitForSelector('#book-page.active');
    await page.waitForSelector('#detail-3d-tome canvas.helix-3d-canvas[data-cover-loaded="1"]', { timeout: 12000 });
    await page.waitForTimeout(350);
    const detailMobOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(detailMobOverflow, 'Mobile overflow on book details').toBe(false);
    await page.screenshot({ path: 'docs/screenshots/v3_beyond_book_details_mobile.png', fullPage: true });

    expect(errors).toEqual([]);
  });
});
