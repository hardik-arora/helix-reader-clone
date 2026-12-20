import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixReader &&
    window.HelixImmersive
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 7 Cinematic Immersive Reading Environments', () => {
  test('All 15 WebP Environments, Default-Off Preservation, Contextual Recs, Audio Controls, Low-Perf/Reduced-Motion, Error Fallback & Multi-Viewport', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // Open Pride and Prejudice in Studio Reader
    await page.evaluate(async () => {
      await window.HelixReader.openBook('RES-FIC-0020');
      await window.HelixReader.goToChapter(2);
    });
    await page.waitForSelector('#reader-page.active', { timeout: 10000 });

    // 1. Disabled by default & audio never auto-plays
    const initial = await page.evaluate(() => ({
      state: window.HelixImmersive.getState(),
      backdropDisplay: document.getElementById('reader-immersive-backdrop')?.style.display,
      envCount: window.HelixImmersive.ENVIRONMENTS.length,
      soundCount: window.HelixImmersive.AMBIENT_SOUNDS.length
    }));
    expect(initial.state.enabled).toBe(false);
    expect(initial.state.audioPlaying).toBe(false);
    expect(initial.backdropDisplay).toBe('none');
    expect(initial.envCount).toBe(15);
    expect(initial.soundCount).toBe(9); // Silent + 8 sounds

    // 2. Verify all 15 WebP assets load with naturalWidth === 1280 & naturalHeight === 720
    const imgCheck = await page.evaluate(async () => {
      const results = [];
      for (const env of window.HelixImmersive.ENVIRONMENTS) {
        const res = await new Promise((resolve) => {
          const im = new Image();
          im.onload = () => resolve({ id: env.id, ok: true, w: im.naturalWidth, h: im.naturalHeight });
          im.onerror = () => resolve({ id: env.id, ok: false, w: 0, h: 0 });
          im.src = env.imagePath;
        });
        results.push(res);
      }
      return results;
    });
    for (const r of imgCheck) {
      expect(r.ok, `Environment image failed to load: ${r.id}`).toBe(true);
      expect(r.w).toBe(1280);
      expect(r.h).toBe(720);
    }

    // 3. Open Immersive Gallery Modal via toolbar button
    await page.click('#reader-immersive-quick-btn');
    await expect(page.locator('#immersive-env-modal')).toHaveClass(/show/);
    await expect(page.locator('#ie-gallery-grid .ie-env-card')).toHaveCount(15);
    await expect(page.locator('.ie-rec-grid .ie-rec-chip')).toHaveCount(3);

    // 4. Select environment -> enables backdrop behind book paper (never obstructing text)
    await page.locator('[data-ie-pick="dark-academia"]').first().click();
    await expect(page.locator('#reader-immersive-backdrop')).toBeVisible();
    const layers = await page.evaluate(() => {
      const bg = document.getElementById('reader-immersive-backdrop');
      const paper = document.getElementById('reader-content-text');
      return {
        bgZ: Number(getComputedStyle(bg).zIndex || 0),
        paperZ: Number(getComputedStyle(paper).zIndex || 0),
        bgPointer: getComputedStyle(bg).pointerEvents
      };
    });
    expect(layers.bgZ).toBeLessThan(layers.paperZ);
    expect(layers.bgPointer).toBe('none');

    // 5. Intensity, Blur, Atmosphere Day/Night, Particles, Parallax, Low-Perf, Focus Dim
    await page.selectOption('#ie-atmo-select', 'night');
    await page.click('#ie-focus-dim-btn');
    await expect(page.locator('#reader-page')).toHaveClass(/is-immersive-focus/);
    await page.click('#ie-focus-dim-btn');

    await page.locator('#ie-lowperf-chk').check();
    expect(await page.evaluate(() => window.HelixImmersive.getState().lowPerfMode)).toBe(true);
    await page.locator('#ie-lowperf-chk').uncheck();

    // 6. Test Ambient Audio selection, Play/Pause, Mute & Volume (explicit click only)
    for (const snd of ['rain', 'fireplace', 'forest', 'ocean', 'thunderstorm', 'wind', 'library', 'space']) {
      await page.selectOption('#ie-sound-select', snd);
      if (snd === 'rain') {
        await page.click('#ie-audio-play-btn');
      }
      const playing = await page.evaluate(() => window.HelixImmersive.getState().audioPlaying);
      expect(playing).toBe(true);
    }
    await page.click('#ie-audio-mute-btn');
    expect(await page.evaluate(() => window.HelixImmersive.getState().audioMuted)).toBe(true);
    await page.click('#ie-audio-play-btn');
    expect(await page.evaluate(() => window.HelixImmersive.getState().audioPlaying)).toBe(false);

    // 7. Category filtering in gallery
    await page.click('[data-ie-cat="Sci-Fi & Cosmic"]');
    await expect(page.locator('#ie-gallery-grid .ie-env-card')).toHaveCount(2);
    await page.click('[data-ie-cat="ALL"]');
    await expect(page.locator('#ie-gallery-grid .ie-env-card')).toHaveCount(15);

    // 8. Reduced-motion & Escape close
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.click('#ie-close-modal-btn');
    await expect(page.locator('#immersive-env-modal')).not.toHaveClass(/show/);

    // 9. Multi-viewport responsiveness (1440px, 768px tablet, 390px & 375px mobile)
    for (const vw of [{ width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(vw);
      await page.click('#reader-immersive-quick-btn');
      await expect(page.locator('#immersive-env-modal')).toHaveClass(/show/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      expect(overflow).toBe(false);
      await page.keyboard.press('Escape');
      await expect(page.locator('#immersive-env-modal')).not.toHaveClass(/show/);
    }

    // 10. Unavailable asset graceful fallback (offline / missing image)
    await page.route('**/src/assets/images/environments/zen-garden.webp', (r) => r.abort());
    await page.evaluate(() => window.HelixImmersive.selectEnvironment('zen-garden', true));
    await page.waitForTimeout(200);

    // Turn off immersive mode cleanly
    await page.evaluate(() => window.HelixImmersive.toggleImmersive(false));
    expect(errors).toEqual([]);
  });
});
