import { test, expect } from '@playwright/test';
import fs from 'node:fs';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60 && window.HelixWrapped));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Signature Feature 4: Reading Wrapped', () => {
  test('Monthly & Annual Summaries, Zero Fabrication, Canvas Poster Themes, Explicit Download & Privacy Redaction', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // 1. Open Reading Wrapped from Sidebar & verify zero-fabrication initial state
    await page.locator('#sb-wrapped').click();
    await expect(page.locator('#wrapped-page')).toHaveClass(/active/);
    await expect(page.locator('#wrapped-card-canvas')).toBeVisible();

    const initMetrics = await page.evaluate(() => window.HelixWrapped.getMetrics());
    expect(initMetrics.booksCompleted).toBe(0);
    expect(initMetrics.readingMinutes).toBe(0);
    expect(initMetrics.currentStreak).toBe(0);
    expect(initMetrics.vocabCount).toBe(0);

    // 2. Seed genuine reading activity + private sensitive notes/email that MUST NEVER leak
    const todayIso = new Date().toISOString().slice(0, 10);
    const yesterdayIso = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    await page.evaluate(({ todayIso, yesterdayIso }) => {
      const app = window.HelixApp;
      app.state.userEmail = 'private-user@example.com';
      app.state.readingGoal = 10;
      app.state.readingStats = app.state.readingStats || {};
      app.state.readingStats.dailyMinutesGoal = 20;
      app.state.readingStats.monthlyBooksGoal = 4;
      app.state.readingStats.dailySeconds = {
        [yesterdayIso]: 1800,
        [todayIso]: 2400
      };
      app.state.vocab = [
        { word: 'ephemeral', meaning: 'lasting for a very short time' },
        { word: 'liminal', meaning: 'occupying a position at a boundary' }
      ];
      app.state.notes = {
        'RES-HOR-0043': [
          { id: 'n1', text: 'Secret Private Journal Entry Must Never Leak', chapter: 'Chapter 1' }
        ]
      };
      app.state.highlights = {
        'RES-HOR-0043': [
          { id: 'h1', quote: 'Private Highlight Line Never Share', color: 'gold' }
        ]
      };
      app.toggleCompleted('RES-HOR-0043'); // Dracula (Horror, Bram Stoker, English, Europe)
      app.toggleCompleted('RES-WLD-0054'); // The Tale of Genji (World Classics, Murasaki Shikibu, Japanese, Asia)
      window.HelixWrapped.render();
    }, { todayIso, yesterdayIso });

    // Verify annual metrics match genuine seeded records
    const annualMetrics = await page.evaluate(() => window.HelixWrapped.getMetrics());
    expect(annualMetrics.booksCompleted).toBe(2);
    expect(annualMetrics.readingMinutes).toBe(70); // (1800 + 2400) / 60
    expect(annualMetrics.currentStreak).toBeGreaterThanOrEqual(2);
    expect(annualMetrics.vocabCount).toBe(2);
    expect(annualMetrics.goalTarget).toBe(10);
    expect(annualMetrics.goalPct).toBe(20);
    expect(annualMetrics.languagesExplored).toEqual(expect.arrayContaining(['English', 'Japanese']));
    expect(annualMetrics.regionsExplored).toEqual(expect.arrayContaining(['Europe', 'Asia']));

    await expect(page.locator('#wrapped-page')).toContainText('Bram Stoker');
    await expect(page.locator('#wrapped-page')).toContainText('Murasaki Shikibu');
    await expect(page.locator('#wrapped-page')).toContainText('70m');

    // 3. Test Monthly Mode toggle & back to Annual
    await page.locator('#wrapped-mode-monthly').click();
    await expect(page.locator('#wrapped-month-select')).toBeVisible();
    const monthlyMetrics = await page.evaluate(() => window.HelixWrapped.getMetrics());
    expect(monthlyMetrics.booksCompleted).toBe(2);
    expect(monthlyMetrics.goalTarget).toBe(4);
    expect(monthlyMetrics.goalPct).toBe(50);

    await page.locator('#wrapped-mode-annual').click();
    await expect(page.locator('#wrapped-year-select')).toBeVisible();

    // 4. Test Poster Themes & Canvas Pixel Output
    await page.locator('[data-wtheme="ivory"]').click();
    await page.locator('[data-wtheme="midnight"]').click();
    await page.locator('[data-wtheme="forest"]').click();
    await page.waitForTimeout(100);

    const canvasInfo = await page.evaluate(() => {
      const c = document.getElementById('wrapped-card-canvas');
      const ctx = c.getContext('2d');
      const px = ctx.getImageData(60, 80, 1, 1).data;
      return { width: c.width, height: c.height, alpha: px[3] };
    });
    expect(canvasInfo.width).toBe(760);
    expect(canvasInfo.height).toBe(980);
    expect(canvasInfo.alpha).toBe(255);

    // 5. Privacy Redaction Check: No private notes, highlights, or email in sanitized summary or page
    const summaryText = await page.evaluate(() => window.HelixWrapped.getSanitizedSummary());
    expect(summaryText).toContain('Books Completed: 2 / 10 (20%)');
    expect(summaryText).not.toContain('Secret Private Journal Entry Must Never Leak');
    expect(summaryText).not.toContain('Private Highlight Line Never Share');
    expect(summaryText).not.toContain('private-user@example.com');
    await expect(page.locator('#wrapped-page')).not.toContainText('Secret Private Journal Entry Must Never Leak');
    await expect(page.locator('#wrapped-page')).not.toContainText('private-user@example.com');

    // 6. Explicit Download Trigger -> Valid PNG File
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#wrapped-download-btn').click()
    ]);
    expect(download.suggestedFilename()).toMatch(/^helix-reading-wrapped-.*\.png$/);
    const dlPath = await download.path();
    const buf = fs.readFileSync(dlPath);
    expect(buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
    expect(buf.length).toBeGreaterThan(5000);

    // Desktop Screenshot
    await page.screenshot({ path: 'docs/screenshots/v3_wrapped_desktop.png' });

    // 7. Activity page cross-link button -> Wrapped
    await page.locator('#sb-activity').click();
    await expect(page.locator('#activity-page')).toHaveClass(/active/);
    await page.locator('#activity-open-wrapped-btn').click();
    await expect(page.locator('#wrapped-page')).toHaveClass(/active/);

    // 8. Responsive checks at Tablet (768px) and Mobile (375px)
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(150);
    const tabOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(tabOverflow).toBe(false);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    const mobOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(mobOverflow).toBe(false);
    await page.screenshot({ path: 'docs/screenshots/v3_wrapped_mobile.png' });

    expect(errors).toEqual([]);
  });
});
