import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixBookshelf &&
    window.HelixReader
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 9 My 3D Library (60+ Scenarios)', () => {
  test('Lazy Loading, Empty State, All 6 Environments, Customization, Rearrangement, Reader/Audiobook, Instancing, Fallback & Persistence', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // Scenario 1-3: Lazy loading — HelixLibrary3D NOT loaded on boot or on #library-page default 2D view
    const beforeOpen = await page.evaluate(() => typeof window.HelixLibrary3D);
    expect(beforeOpen).toBe('undefined');

    await page.click('#sb-library');
    await page.waitForSelector('#library-page.active');
    await expect(page.locator('#bs-enter-3d-library-btn')).toBeVisible();
    const stillLazy = await page.evaluate(() => typeof window.HelixLibrary3D);
    expect(stillLazy).toBe('undefined');

    // Scenario 4-6: Empty library state inside 3D Library (never fabricates fake reading history)
    await page.click('#bs-enter-3d-library-btn');
    await page.waitForSelector('#library-3d-overlay #l3d-empty-state', { timeout: 10000 });
    const emptyCount = await page.evaluate(() => window.HelixLibrary3D.getState().totalBooksCount);
    expect(emptyCount).toBe(0);
    await page.click('#l3d-close-btn');

    // Scenario 7-13: Populate real user collections (Reading, Favorites, Want, Completed, Saved, Custom Import, Preview-Only)
    await page.evaluate(() => {
      const app = window.HelixApp;
      const sampleIds = app.masterBooks.filter((b) => b.id !== 'RES-FIC-0020').slice(0, 3).map((b) => b.id);
      app.state.reading = ['RES-FIC-0020'];
      app.state.favorites = [sampleIds[0]];
      app.state.wantToRead = [sampleIds[1]];
      app.state.completed = [sampleIds[2]];
      app.state.progress['RES-FIC-0020'] = 42;
      app.state.progress[sampleIds[2]] = 100;
      app.masterBooks.push({
        id: 'MOCK-PREVIEW-L3D',
        title: 'Copyrighted Preview Edition',
        author: 'Preview Author',
        isFullText: false,
        fullTextAvailable: false,
        availabilityStatus: 'preview_only',
        availabilityLabel: 'Preview Available',
        genre: 'Fiction',
        pages: 210
      });
      app.state.libraryBooks = ['RES-FIC-0020', sampleIds[0], sampleIds[1], sampleIds[2], 'MOCK-PREVIEW-L3D'];
      app.customBooks.push({
        id: 'CUSTOM-L3D-1',
        title: 'Personal Field Notes',
        author: 'Local Reader',
        genre: 'Nonfiction',
        pages: 48,
        isCustom: true,
        fullTextAvailable: true,
        availabilityLabel: 'Personal Import',
        chapters: [{ title: 'Chapter 1', paragraphs: ['Personal imported note content.'] }]
      });
      app.saveCurrentState();
    });

    await page.click('#bs-enter-3d-library-btn');
    await page.waitForSelector('#library-3d-overlay .l3d-canvas', { timeout: 10000 });
    const loadedState = await page.evaluate(() => window.HelixLibrary3D.getState());
    expect(loadedState.totalBooksCount).toBe(6);
    expect(loadedState.open).toBe(true);
    expect(loadedState.lastLoadMs).toBeGreaterThanOrEqual(0);

    // Scenario 14-19: Switch across all 6 environments cleanly
    for (const envId of ['dark-academia', 'modern-minimalist', 'victorian-mansion', 'futuristic-space', 'cozy-cabin', 'medieval-grand']) {
      await page.selectOption('#l3d-env-sel', envId);
      await page.waitForTimeout(80);
      const curEnv = await page.evaluate(() => window.HelixLibrary3D.getState().environment);
      expect(curEnv).toBe(envId);
    }

    // Scenario 20-31: Material, Lighting, Intensity, Atmosphere, Arrangement, Organization, Filter, Low-Perf, Ambient Sound
    await page.selectOption('#l3d-mat-sel', 'marble');
    await page.selectOption('#l3d-light-sel', 'emerald-study');
    await page.locator('#l3d-light-range').fill('1.4');
    await page.locator('#l3d-light-range').dispatchEvent('input');
    await page.selectOption('#l3d-atmo-sel', 'day');
    await page.selectOption('#l3d-arr-sel', 'grand-rotunda');
    await page.selectOption('#l3d-org-sel', 'genre');
    await page.selectOption('#l3d-org-sel', 'author');
    await page.selectOption('#l3d-org-sel', 'title');
    await page.selectOption('#l3d-org-sel', 'collections');
    await page.selectOption('#l3d-org-sel', 'status');
    await page.selectOption('#l3d-filter-sel', 'favorites');
    await expect(page.locator('#l3d-count-badge')).toContainText('(1 volume)');
    expect(await page.evaluate(() => window.HelixLibrary3D.getState().totalBooksCount)).toBe(1);
    await page.selectOption('#l3d-filter-sel', 'all');
    await expect(page.locator('#l3d-count-badge')).toContainText('(6 volumes)');
    expect(await page.evaluate(() => window.HelixLibrary3D.getState().totalBooksCount)).toBe(6);
    await page.check('#l3d-lowperf-chk');
    await page.selectOption('#l3d-sound-sel', 'library');
    await page.selectOption('#l3d-sound-sel', 'none');

    // Scenario 32-38: Book selection, inspector metadata, availability gating, rearrangement
    await page.evaluate(() => window.HelixLibrary3D.selectBook('RES-FIC-0020'));
    await expect(page.locator('#l3d-insp-card')).toContainText('Pride and Prejudice');
    await expect(page.locator('#l3d-insp-card')).toContainText('42%');
    await expect(page.locator('#l3d-read-btn')).toBeVisible();
    await expect(page.locator('#l3d-listen-btn')).toBeVisible();
    await expect(page.locator('#l3d-details-btn')).toBeVisible();

    await page.click('#l3d-move-right-btn');
    await page.waitForTimeout(80);
    const customOrderLen = await page.evaluate(() => window.HelixLibrary3D.getState().customOrder.length);
    expect(customOrderLen).toBe(6);

    // Preview-only unavailable book omits Read & Listen
    await page.evaluate(() => window.HelixLibrary3D.selectBook('MOCK-PREVIEW-L3D'));
    await expect(page.locator('#l3d-insp-card')).toContainText('Copyrighted Preview Edition');
    await expect(page.locator('#l3d-read-btn')).toHaveCount(0);
    await expect(page.locator('#l3d-listen-btn')).toHaveCount(0);
    await expect(page.locator('#l3d-insp-card .l3d-unavail-note')).toBeVisible();

    // Scenario 39-44: Camera modes (Overview vs First-Person), WASD/pad navigation, Fullscreen, 2D Fallback
    await page.click('#l3d-cam-mode-btn');
    expect(await page.evaluate(() => window.HelixLibrary3D.getState().cameraMode)).toBe('first-person');
    await page.keyboard.press('w');
    await page.click('#l3d-nav-in');
    await page.click('#l3d-nav-left');
    await page.click('#l3d-nav-right');
    await page.click('#l3d-nav-out');
    await page.click('#l3d-cam-mode-btn');
    expect(await page.evaluate(() => window.HelixLibrary3D.getState().cameraMode)).toBe('overview');

    await page.click('#l3d-fullscreen-btn');
    await expect(page.locator('#l3d-shell')).toHaveClass(/is-fullscreen/);
    await page.click('#l3d-fullscreen-btn');
    await expect(page.locator('#l3d-shell')).not.toHaveClass(/is-fullscreen/);

    await page.click('#l3d-fallback-btn');
    await expect(page.locator('#l3d-2d-fallback')).toBeVisible();
    await page.click('#l3d-fallback-btn');
    await expect(page.locator('#library-3d-overlay .l3d-canvas')).toBeVisible();

    // Scenario 45-48: Persistence across close/reopen
    await page.keyboard.press('Escape');
    await expect(page.locator('#library-3d-overlay')).toBeHidden();
    await page.click('#bs-enter-3d-library-btn');
    await page.waitForSelector('#library-3d-overlay .l3d-canvas');
    const persisted = await page.evaluate(() => window.HelixLibrary3D.getState());
    expect(persisted.environment).toBe('medieval-grand');
    expect(persisted.material).toBe('marble');
    expect(persisted.arrangement).toBe('grand-rotunda');
    expect(persisted.lowPerfMode).toBe(true);

    // Scenario 49-53: Reader & Audiobook direct integration
    await page.evaluate(() => window.HelixLibrary3D.selectBook('RES-FIC-0020'));
    await page.click('#l3d-read-btn');
    await page.waitForSelector('#reader-page.active', { timeout: 10000 });
    await page.click('button[aria-label="Back to library"]');
    await page.waitForFunction(() => !document.getElementById('reader-page')?.classList.contains('active'));
    await page.click('#sb-library');
    await page.waitForSelector('#library-page.active');

    await page.click('#bs-enter-3d-library-btn');
    await page.waitForSelector('#library-3d-overlay .l3d-canvas');
    await page.evaluate(() => window.HelixLibrary3D.selectBook('RES-FIC-0020'));
    await page.click('#l3d-listen-btn');
    await page.waitForSelector('#audiobook-player-modal.show', { timeout: 10000 });
    await page.keyboard.press('Escape');
    await page.click('button[aria-label="Back to library"]');
    await page.waitForFunction(() => !document.getElementById('reader-page')?.classList.contains('active'));
    await page.click('#sb-library');
    await page.waitForSelector('#library-page.active');

    // Scenario 54-56: Large library (>65 books) caps interactive meshes at 60 + uses InstancedMesh for overflow
    await page.evaluate(() => {
      const ids = window.HelixApp.masterBooks.slice(0, 67).map((b) => b.id);
      window.HelixApp.state.libraryBooks = ids;
      window.HelixApp.saveCurrentState();
    });
    await page.click('#bs-enter-3d-library-btn');
    await page.waitForSelector('#library-3d-overlay .l3d-canvas');
    const largeStats = await page.evaluate(() => window.HelixLibrary3D.getState());
    expect(largeStats.totalBooksCount).toBeGreaterThanOrEqual(65);
    expect(largeStats.renderedInteractiveCount).toBe(60);
    expect(largeStats.instancedOverflowCount).toBeGreaterThanOrEqual(5);

    // Scenario 57: WebGL failure recovery switches gracefully to 2D fallback
    await page.evaluate(() => {
      const canvas = document.querySelector('#library-3d-overlay .l3d-canvas');
      if (canvas) canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    await expect(page.locator('#l3d-2d-fallback')).toBeVisible();
    await page.click('#l3d-close-btn');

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
      await page.evaluate(() => {
        window.HelixApp.state.reading = ['RES-FIC-0020'];
        window.HelixApp.state.libraryBooks = ['RES-FIC-0020'];
        window.HelixApp.saveCurrentState();
        window.HelixApp.navigate('library');
      });
      await page.waitForSelector('#bs-enter-3d-library-btn');
      await page.click('#bs-enter-3d-library-btn');
      await page.waitForSelector('#library-3d-overlay .l3d-shell');

      const overflow = await page.evaluate(() => ({
        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        shellOverflow: (document.getElementById('l3d-shell')?.scrollWidth || 0) > window.innerWidth + 2
      }));
      expect(overflow.docOverflow, `Doc overflow at ${vp.width}x${vp.height}`).toBe(false);
      expect(overflow.shellOverflow, `Shell overflow at ${vp.width}x${vp.height}`).toBe(false);
    }
  });
});
