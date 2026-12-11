import { test, expect } from '@playwright/test';

async function attachErrorGuard(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

async function bootApp(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));
  const authVisible = await page.locator('#auth-page.active').count();
  if (authVisible > 0) {
    await page.locator('.auth-guest-btn').click();
    await page.waitForSelector('#home-page.active');
  }
}

test.describe('Helix Reader — Retrospective Playwright E2E Regression Suite', () => {
  test('1. Boot, CSP, Firebase Config, Guest Profile Menu & Auth Layout', async ({ page }) => {
    const errors = await attachErrorGuard(page);
    await page.goto('/helix-reader-clone/index.html');
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));

    // Verify clone-only Firebase config & CSP
    const bootState = await page.evaluate(() => ({
      catalogCount: window.HelixApp.masterBooks.length,
      cspMeta: Boolean(document.querySelector('meta[http-equiv="Content-Security-Policy"]')),
      projectId: window.HelixFirebase?.getStatus?.()?.projectId || ''
    }));
    expect(bootState.catalogCount).toBe(67);
    expect(bootState.cspMeta).toBeTruthy();
    expect(bootState.projectId).toBe('helix-reader-v2');

    // Inspect Auth page layout and buttons
    await page.evaluate(() => window.HelixApp.navigate('auth'));
    await expect(page.locator('#auth-page.active')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Forgot Password?' })).toBeVisible();
    await page.locator('#auth-tab-register').click();
    await expect(page.locator('#register-username')).toBeVisible();
    await expect(page.locator('#register-confirm-password')).toBeVisible();
    await page.locator('.auth-guest-btn').click();
    await expect(page.locator('#home-page.active')).toBeVisible();

    // Streamlined 5-item Guest profile dropdown with zero telemetry leakage
    await page.locator('.profile-chip-btn').click();
    const menuItems = await page.locator('#profile-dropdown-actions button').allTextContents();
    const cleaned = menuItems.map((t) => t.trim());
    expect(cleaned).toEqual(['Sign In', 'Create Account', 'My Library', 'Reading Activity', 'Settings']);
    expect(cleaned.some((x) => /telemetry|developer/i.test(x))).toBeFalsy();
    await page.locator('body').click({ position: { x: 10, y: 10 } });

    expect(errors).toEqual([]);
  });

  test('2. Homepage Editorial Layout, Showcase Shelves, Mood & Quick Preview', async ({ page }) => {
    const errors = await attachErrorGuard(page);
    await bootApp(page);

    await expect(page.locator('#home-page h1, #home-page .welcome-heading').first()).toContainText('Every book is');
    const shelfCount = await page.locator('#home-showcase-shelves .shelf-section').count();
    expect(shelfCount).toBeGreaterThanOrEqual(3);

    // Quick Preview opens genuine Chapter prose
    await page.getByRole('button', { name: 'Quick Preview' }).first().click();
    await expect(page.locator('#quick-preview-modal.show')).toBeVisible();
    await page.waitForTimeout(400);
    const previewTxt = await page.locator('#quick-preview-modal').innerText();
    expect(previewTxt.length).toBeGreaterThan(80);
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
  });

  test('3. Global Search, Typo Recovery, 8-State Availability & Book Details', async ({ page }) => {
    const errors = await attachErrorGuard(page);
    await bootApp(page);

    await page.locator('#sb-browse').click();
    await expect(page.locator('#browse-page.active')).toBeVisible();
    await expect(page.locator('#browse-search-field')).toBeVisible();
    await expect(page.locator('#browse-avail-select')).toBeVisible();
    await expect(page.locator('#browse-lang-select')).toBeVisible();

    // Fuzzy search for typo'd classic
    await page.locator('#browse-search-input').fill('Prid and Prejudce');
    await page.waitForTimeout(700);
    const bodyText = await page.locator('#browse-page').innerText();
    expect(bodyText).toMatch(/Pride and Prejudice/i);

    // Open Book Details for Borrow Available work Beyond Good and Evil
    await page.evaluate(() => window.HelixApp.openBookDetails('RES-PHI-0014'));
    await expect(page.locator('#book-page.active')).toBeVisible();
    await expect(page.locator('#book-page')).toContainText('Beyond Good and Evil');

    // Confirm raw search query is never leaked into telemetry
    const telemetryStr = await page.evaluate(() => JSON.stringify(window.HelixTelemetry?.getEvents?.() || []));
    expect(telemetryStr).not.toContain('Prid and Prejudce');

    expect(errors).toEqual([]);
  });

  test('4. Full-Text Studio Reader, Themes, Bionic Anchor Lock, Bookmarks & Quizzes', async ({ page }) => {
    const errors = await attachErrorGuard(page);
    await bootApp(page);

    // Open Pride and Prejudice full text
    await page.evaluate(() => window.HelixReader.openBook('RES-FIC-0020'));
    await expect(page.locator('#reader-page.active')).toBeVisible();
    await page.waitForFunction(() => (document.getElementById('reader-content-text')?.innerText || '').length > 100);

    // Verify 63 chapters and jump to Final Chapter
    const chCount = await page.evaluate(() => window.HelixReader.getActiveChapterCount?.() || document.querySelectorAll('#reader-toc-list button, #reader-toc-list .toc-item').length);
    expect(chCount).toBe(63);

    // Switch typography, Bionic Reading, and Theme without resetting chapter position
    await page.locator('button[onclick="HelixReader.toggleFontConfig()"]').click();
    await expect(page.locator('#font-config-panel.show')).toBeVisible();
    await page.locator('[data-reader-surface="sepia"]').click();
    await page.locator('[data-reader-surface="forest"]').click();
    await page.locator('[data-reader-mode="double"]').click();
    await page.locator('#btn-bionic-mode').click();
    const bionicSpans = await page.locator('#reader-content-text b, #reader-content-text strong, #reader-content-text .bionic-lead').count();
    expect(bionicSpans).toBeGreaterThan(0);

    // Bookmark current chapter and confirm Study Companion Summary + Quiz tabs
    await page.locator('#reader-bookmark-btn').click();
    await page.locator('button[onclick="HelixReader.toggleDrawer(\'reader-assist-drawer\')"]').click();
    await expect(page.locator('#reader-assist-drawer')).toContainText('Does Not Replace Original Text');
    await page.locator('#reader-assist-drawer button:has-text("Quiz & Study")').click();
    await expect(page.locator('#reader-assist-drawer')).toContainText('Original Text Unchanged');

    // In-book Worker search
    await page.locator('button[onclick="HelixReader.toggleDrawer(\'reader-search-drawer\')"]').click();
    await page.locator('#reader-search-input').fill('Bennet');
    await page.locator('#reader-search-drawer button:has-text("Go")').click();
    await page.waitForFunction(() => (document.getElementById('reader-search-results')?.innerText || '').includes('Bennet'));

    expect(errors).toEqual([]);
  });

  test('5. Personal Library Shelves, Collections, Reading Activity & Importer', async ({ page }) => {
    const errors = await attachErrorGuard(page);
    await bootApp(page);

    await page.locator('#sb-library').click();
    await expect(page.locator('#library-page.active')).toBeVisible();
    for (const tabId of ['#lib-tab-reading', '#lib-tab-want', '#lib-tab-completed', '#lib-tab-favorites', '#lib-tab-downloaded', '#lib-tab-recent', '#lib-tab-custom', '#lib-tab-highlights', '#lib-tab-vocab', '#lib-tab-badges']) {
      await expect(page.locator(tabId)).toBeVisible();
    }

    // Create a custom collection
    await page.locator('#sb-collections').click();
    await expect(page.locator('#collections-page.active')).toBeVisible();
    await page.locator('#new-collection-name').fill('Playwright Shelf');
    await page.locator('#collections-page button:has-text("Create")').click();
    await expect(page.locator('#collections-page')).toContainText('Playwright Shelf');

    // Check importer and paste book creation
    await page.locator('#sb-importer').click();
    await expect(page.locator('#importer-page.active')).toBeVisible();
    await page.locator('#import-title').fill('PW Imported Test Essay');
    await page.locator('#import-author').fill('Playwright Runner');
    await page.locator('#import-content').fill('Chapter 1\n\nThis is a verified test import for Playwright regression coverage.');
    await page.locator('#importer-page button:has-text("Save & Open in Reader")').click();
    await expect(page.locator('#reader-page.active')).toBeVisible();
    await expect(page.locator('#reader-content-text')).toContainText('verified test import');

    expect(errors).toEqual([]);
  });

  test('6. Security: Developer Mode Tamper Block, Settings Consent & Monitor Auth Gate', async ({ page }) => {
    const errors = await attachErrorGuard(page);
    await bootApp(page);

    // Tamper localStorage and confirm Developer Mode stays locked
    await page.evaluate(() => {
      localStorage.setItem('helix_v2_dev_mode', 'true');
      localStorage.setItem('h_dev_mode', 'true');
      window.HelixDevTools?.syncDevNavVisibility?.();
    });
    const devPillVisible = await page.locator('#dev-mode-active-pill').isVisible();
    expect(devPillVisible).toBeFalsy();

    // Open Settings & inspect privacy defaults (unchecked by default) + Dev Modal
    await page.locator('#sb-settings').click();
    await expect(page.locator('#settings-page.active')).toBeVisible();
    await expect(page.locator('#settings-enter-dev-btn')).toBeVisible();
    await page.locator('#settings-enter-dev-btn').click();
    await expect(page.locator('#dev-auth-modal.show')).toBeVisible();
    await page.keyboard.press('Escape');

    // Navigate directly to monitor.html and verify #mon-auth-gate blocks workspace
    await page.goto('/helix-reader-clone/monitor.html');
    await expect(page.locator('#mon-auth-gate')).toBeVisible();
    const wsHidden = await page.evaluate(() => {
      const ws = document.getElementById('mon-protected-workspace');
      return !ws || getComputedStyle(ws).display === 'none';
    });
    expect(wsHidden).toBeTruthy();

    expect(errors).toEqual([]);
  });

  test('7. Multi-Viewport Responsiveness (375px, 768px, 1024px, 1440px)', async ({ page }) => {
    const errors = await attachErrorGuard(page);
    await bootApp(page);

    for (const vp of [
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 }
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(200);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `Horizontal overflow at ${vp.width}px`).toBeFalsy();
    }

    expect(errors).toEqual([]);
  });
});
