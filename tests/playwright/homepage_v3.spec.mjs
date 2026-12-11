import { test, expect } from '@playwright/test';

async function enterHome(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
  await page.waitForSelector('#home-page.active');
}

test.describe('Helix Reader V3 — Homepage Functional, Visual & DevTools QA', () => {
  test('V3 Homepage Hero, Global Search, 11 Discovery Shelves, ⌘K Palette & Helix Universe', async ({ page }) => {
    const pageErrors = [];
    const failedLocalReqs = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('response', (res) => {
      if (res.url().startsWith('http://127.0.0.1') && res.status() >= 400) {
        failedLocalReqs.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await enterHome(page);
    await page.waitForTimeout(500);

    // 1. Hero Split Stage & Featured Controls
    await expect(page.locator('#v3-editorial-hero')).toBeVisible();
    await expect(page.locator('#home-page h1')).toContainText('Every book is');
    await expect(page.locator('#home-hero-stage .hero-artwork-layer')).toBeAttached();
    await page.locator('#home-hero-stage').hover();
    await page.locator('#slider-dots-target .slider-dot').first().click();
    await expect(page.locator('#home-hero-stage .featured-slide.active')).toContainText('Pride and Prejudice');

    // Interactive Save Book toggle on Hero (persists without leaving Homepage)
    const saveBtn = page.locator('#home-hero-stage .featured-slide.active .btn-hero-save-toggle');
    await expect(saveBtn).toContainText('Save Book');
    await saveBtn.click();
    await expect(saveBtn).toContainText('Saved Book');

    // Hero Carousel Navigation
    await page.locator('#home-hero-stage .slider-arrow.next').click();
    await expect(page.locator('#home-hero-stage .featured-slide.active')).toContainText('Dracula');
    await page.locator('#home-hero-stage .slider-arrow.prev').click();
    await expect(page.locator('#home-hero-stage .featured-slide.active')).toContainText('Pride and Prejudice');

    // Quick Preview works cleanly
    await page.locator('#home-hero-stage .featured-slide.active button:has-text("Quick Preview")').click();
    await expect(page.locator('#quick-preview-modal.show')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#quick-preview-modal.show')).toHaveCount(0);

    // Wait briefly so notification toast clears before clean desktop screenshot
    await page.evaluate(() => { const t = document.getElementById('toast-notify'); if (t) t.classList.remove('show'); });
    await page.waitForTimeout(150);

    // 2. Capture Desktop Light After Screenshot
    await page.screenshot({ path: 'docs/screenshots/v3_after_home_desktop.png' });

    // 3. Dark Charcoal Toggle & Screenshot
    await page.locator('#quick-theme-btn').click();
    await expect(page.locator('body.charcoal-theme')).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'docs/screenshots/v3_after_home_desktop_dark.png' });
    await page.locator('#quick-theme-btn').click();
    await expect(page.locator('body.ivory-theme')).toBeVisible();

    // 4. All Discovery Shelves Populated from Real Data
    const counts = await page.evaluate(() => ({
      classics: document.querySelectorAll('#home-shelf-classics .book-card').length,
      recentAdded: document.querySelectorAll('#home-shelf-recent-added .book-card').length,
      showcaseSections: document.querySelectorAll('#home-showcase-shelves .shelf-section').length,
      hiddenGems: document.querySelectorAll('#home-shelf-hidden-gems .book-card').length,
      shortReads: document.querySelectorAll('#home-shelf-short-reads .book-card').length,
      academic: document.querySelectorAll('#home-shelf-academic .book-card').length,
      recommended: document.querySelectorAll('#home-shelf-recommended .book-card').length,
      genres: document.querySelectorAll('#home-genre-grid .genre-card').length,
      authors: document.querySelectorAll('#home-author-shelf .author-card').length,
      challenge: document.getElementById('home-top-grid')?.innerText || ''
    }));
    expect(counts.classics).toBeGreaterThanOrEqual(6);
    expect(counts.recentAdded).toBeGreaterThanOrEqual(6);
    expect(counts.showcaseSections).toBeGreaterThanOrEqual(3);
    expect(counts.hiddenGems).toBeGreaterThanOrEqual(6);
    expect(counts.shortReads).toBeGreaterThanOrEqual(6);
    expect(counts.academic).toBeGreaterThanOrEqual(6);
    expect(counts.recommended).toBeGreaterThanOrEqual(6);
    expect(counts.genres).toBeGreaterThanOrEqual(8);
    expect(counts.authors).toBeGreaterThanOrEqual(6);
    expect(counts.challenge).toMatch(/Reading Challenge/i);

    // Interactive Mood Tabs + Collection Save + Reading Challenge Adjuster
    await page.locator('.home-mood-chip[data-mood="gothic"]').click();
    await expect(page.locator('#home-mood-desc')).toContainText('Candlelit');
    await page.locator('#home-rotating-folio button:has-text("+ Save Collection")').click();
    await expect(page.locator('#sb-count-collections')).toHaveText('2');

    // 5. Homepage Global Search + Command Palette (⌘K)
    await page.locator('#home-global-search-input').fill('Dracula');
    await expect(page.locator('#home-hero-suggestions.show')).toBeVisible();
    await expect(page.locator('#home-hero-suggestions')).toContainText('Dracula');
    await page.locator('body').click({ position: { x: 8, y: 8 } });

    await page.locator('#header-cmdk-btn').click();
    await expect(page.locator('#command-palette-modal.show')).toBeVisible();
    await page.locator('#cmdk-input').fill('Frankenstein');
    await expect(page.locator('#cmdk-results')).toContainText('Frankenstein');
    await page.keyboard.press('Escape');
    await expect(page.locator('#command-palette-modal.show')).toHaveCount(0);

    // 6. Helix Universe Explorer
    await page.locator('#sb-universe').click();
    await expect(page.locator('#universe-page.active')).toBeVisible();
    await expect(page.locator('#universe-page')).toContainText('World Literature Atlas');
    await page.locator('#universe-page button[data-cont="Asia"]').click();
    await expect(page.locator('#universe-page')).toContainText('Gitanjali');
    await page.screenshot({ path: 'docs/screenshots/v3_after_universe_desktop.png' });

    // Return Home for Tablet & Mobile Verification + Captures
    await page.locator('#sb-home').click();
    await expect(page.locator('#home-page.active')).toBeVisible();

    for (const [label, w, h] of [
      ['tablet', 768, 1024],
      ['mobile', 375, 812]
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `Horizontal overflow at ${w}px`).toBeFalsy();
      await page.screenshot({ path: `docs/screenshots/v3_after_home_${label}.png` });
    }

    // Performance & DevTools Sanity Metrics
    const perf = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return {
        domInteractiveMs: nav ? Math.round(nav.domInteractive) : 0,
        domNodes: document.querySelectorAll('*').length
      };
    });
    expect(perf.domNodes).toBeGreaterThan(200);
    expect(failedLocalReqs).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
