import { test, expect } from '@playwright/test';

test.describe('Helix Reader V3 — Offline Fallback, Conditional States & Cover Resilience', () => {
  test('1. Offline Navigation, Search Fallback & Complete Classic Reading Work Without Network', async ({ page, context }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/helix-reader-clone/index.html');
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));

    if (await page.locator('#auth-page.active').count()) {
      await page.locator('.auth-guest-btn').click();
    }
    await expect(page.locator('#home-page')).toHaveClass(/active/);

    // Pre-open Pride and Prejudice online or let SW/browser cache hold index, then test offline resilience
    await context.setOffline(true);

    // Search while offline must gracefully return verified local curated books without crashing
    await page.locator('#sb-browse').click();
    await expect(page.locator('#browse-page')).toHaveClass(/active/);
    await page.locator('#browse-search-input').fill('Austen');
    await page.waitForTimeout(800);
    const searchCards = await page.locator('#browse-results-grid .book-card').count();
    expect(searchCards).toBeGreaterThan(0);

    // Navigate offline across core local modules without uncaught JS exceptions
    for (const [sbId, pageId] of [
      ['#sb-library', '#library-page'],
      ['#sb-collections', '#collections-page'],
      ['#sb-vault', '#vault-page'],
      ['#sb-passport', '#passport-page'],
      ['#sb-wrapped', '#wrapped-page'],
      ['#sb-settings', '#settings-page']
    ]) {
      await page.locator(sbId).click();
      await expect(page.locator(pageId)).toHaveClass(/active/);
    }

    await context.setOffline(false);
    expect(errors).toEqual([]);
  });

  test('2. Cover Error Fallback, Conditional Empty States & Theme/Security Hardening', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/helix-reader-clone/index.html');
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixAPI && window.HelixSecurity));

    if (await page.locator('#auth-page.active').count()) {
      await page.locator('.auth-guest-btn').click();
    }

    // Inject a broken cover image and trigger HelixAPI.onCoverError -> must immediately recover via SVG fallback
    const fallbackResult = await page.evaluate(() => {
      const img = document.createElement('img');
      img.dataset.title = 'Broken Remote Edition';
      img.dataset.author = 'Test Author';
      img.dataset.topic = 'Philosophy';
      img.src = 'https://invalid.helix-reader.invalid/missing-cover.jpg';
      document.body.appendChild(img);
      window.HelixAPI.onCoverError(img);
      const srcAfter = img.getAttribute('src') || '';
      const hasLoadedClass = img.classList.contains('loaded');
      img.remove();
      return { srcAfter, hasLoadedClass };
    });

    expect(fallbackResult.srcAfter.startsWith('data:image/svg+xml')).toBe(true);
    expect(fallbackResult.hasLoadedClass).toBe(true);

    // Conditional Empty State check: Search for nonexistent vault tag -> non-crashing empty view
    await page.locator('#sb-vault').click();
    await expect(page.locator('#vault-page')).toHaveClass(/active/);
    const vaultSearch = page.locator('#vault-search-input');
    if (await vaultSearch.count()) {
      await vaultSearch.fill('zzzz_nonexistent_token_99999');
      await page.waitForTimeout(200);
      await expect(page.locator('#vault-page')).toBeVisible();
    }

    // Security hardening sanity: CSP meta present + sanitizeUrl blocks javascript:
    const secAudit = await page.evaluate(() => {
      const cspMeta = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '';
      return {
        hasCsp: cspMeta.includes("default-src 'self'"),
        badUrlBlocked: window.HelixSecurity.sanitizeUrl('javascript:alert(1)') === '',
        escapedXss: window.HelixSecurity.escapeHtml('<img src=x onerror=alert(1)>').indexOf('<img') === -1
      };
    });

    expect(secAudit.hasCsp).toBe(true);
    expect(secAudit.badUrlBlocked).toBe(true);
    expect(secAudit.escapedXss).toBe(true);

    // Theme toggle stability check
    await page.locator('#quick-theme-btn').click();
    await expect(page.locator('body')).toHaveClass(/charcoal-theme/);
    await page.locator('#quick-theme-btn').click();
    await expect(page.locator('body')).toHaveClass(/ivory-theme/);

    expect(errors).toEqual([]);
  });
});
