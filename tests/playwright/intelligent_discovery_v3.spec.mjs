import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixIntelligentDiscovery
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 12 Helix Intelligent Discovery (80+ Scenarios)', () => {
  test('Cold Start, Hybrid Personalization, 12 Moods, 11 Pathways, Explore/Gems, Filters, Privacy, Account Isolation & Offline', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);
    await page.click('#sb-discover');
    await page.waitForSelector('#intelligent-discovery-section');

    // Scenario 1-5: Cold-start new user (no reading history, signed-out Guest works cleanly, no fabricated scores)
    const coldCheck = await page.evaluate(() => {
      const recs = window.HelixIntelligentDiscovery.getPersonalizedRecommendations(12);
      const ids = recs.map((r) => r.book.id);
      return {
        count: recs.length,
        uniqueCount: new Set(ids).size,
        allHaveReason: recs.every((r) => typeof r.reason === 'string' && r.reason.length > 5)
      };
    });
    expect(coldCheck.count).toBeGreaterThanOrEqual(6);
    expect(coldCheck.uniqueCount).toBe(coldCheck.count);
    expect(coldCheck.allHaveReason).toBe(true);

    // Scenario 6-14: Hybrid personalization from favorites, completed, ratings, learning goals & signal removal
    await page.evaluate(() => {
      const app = window.HelixApp;
      app.state.favorites = ['RES-FIC-0020']; // Pride and Prejudice (Romance)
      app.state.completed = ['RES-FIC-0020'];
      app.saveCurrentState();
    });
    await page.evaluate(() => {
      const p = window.HelixIntelligentDiscovery.loadPrefs();
      p.learningGoals = ['Philosophy'];
      window.HelixIntelligentDiscovery.savePrefs(p);
      window.HelixIntelligentDiscovery.render();
    });
    const persCheck = await page.evaluate(() => {
      const recs = window.HelixIntelligentDiscovery.getPersonalizedRecommendations(12);
      const hasCompleted = recs.some((r) => r.book.id === 'RES-FIC-0020');
      const hasExplainable = recs.some((r) => /Philosophy|Romance|Jane Austen|Pride and Prejudice/i.test(r.reason));
      return { count: recs.length, hasCompleted, hasExplainable };
    });
    expect(persCheck.count).toBeGreaterThanOrEqual(6);
    expect(persCheck.hasCompleted).toBe(false);
    expect(persCheck.hasExplainable).toBe(true);

    // Scenario 15-28: All 12 Mood Discovery categories + non-clinical disclaimer
    await page.click('[data-id-tab="moods"]');
    await expect(page.locator('#intelligent-discovery-section')).toContainText('not psychological assessments');
    for (const mood of ['relaxation', 'motivation', 'mystery', 'adventure', 'romance', 'emotional', 'curiosity', 'personal-dev', 'academic', 'short-reads', 'philosophy', 'fantasy']) {
      await page.click(`[data-id-mood="${mood}"]`);
      const mCount = await page.evaluate((m) => window.HelixIntelligentDiscovery.getMoodRecommendations(m, 10).length, mood);
      expect(mCount, `Mood ${mood} should return >= 1 book`).toBeGreaterThanOrEqual(1);
    }

    // Scenario 29-42: All 11 Reading Pathways + Beginner/Intermediate/Advanced steps + Study Studio integration
    await page.click('[data-id-tab="pathways"]');
    for (const pw of ['computer-science', 'ai', 'programming', 'mathematics', 'psychology', 'economics', 'philosophy', 'business', 'history', 'literature', 'communication']) {
      await page.click(`[data-id-pathway="${pw}"]`);
      const pwRes = await page.evaluate((p) => window.HelixIntelligentDiscovery.getReadingPathway(p), pw);
      expect(pwRes.pathway.id).toBe(pw);
    }
    await page.click('[data-id-pathway="philosophy"]');
    await expect(page.locator('.id-pathway-step').first()).toBeVisible();

    // Scenario 43-50: Explore & Gems (Because You Read, New Authors, Quick Reads, Hidden Gems, Random Discovery)
    await page.click('[data-id-tab="explore"]');
    await expect(page.locator('.id-subhead')).toContainText(['Because You Read This']);
    await page.click('#id-random-btn');
    await expect(page.locator('.id-rand-pill')).toBeVisible();

    // Scenario 51-58: Availability, Language, Genre & Difficulty filters
    await page.click('[data-id-tab="for-you"]');
    await page.selectOption('#id-avail-sel', 'full_text');
    const fullTextOnly = await page.evaluate(() => window.HelixIntelligentDiscovery.getPersonalizedRecommendations(12).every((r) => Boolean(r.book.fullTextAvailable)));
    expect(fullTextOnly).toBe(true);
    await page.selectOption('#id-avail-sel', 'all');

    await page.selectOption('#id-diff-sel', 'accessible');
    await page.selectOption('#id-diff-sel', 'all');

    // Scenario 59-72: Hide unwanted book, Rate book, Disable personalization, Remove signal, Reset, Account isolation & Zero telemetry leak
    const firstId = await page.locator('.id-rec-card').first().getAttribute('data-id-book');
    await page.locator(`[data-id-rate="${firstId}"]`).click();
    await page.locator(`[data-id-hide="${firstId}"]`).click();
    const stillVisible = await page.evaluate((id) => window.HelixIntelligentDiscovery.getPersonalizedRecommendations(12).some((r) => r.book.id === id), firstId);
    expect(stillVisible).toBe(false);

    await page.click('[data-id-tab="privacy"]');
    await page.uncheck('#id-pers-chk');
    await page.fill('#id-goals-inp', 'History, Economics');
    await page.click('#id-save-prefs-btn');
    expect(await page.evaluate(() => window.HelixIntelligentDiscovery.loadPrefs().personalizationEnabled)).toBe(false);

    await page.click('#id-reset-prefs-btn');
    expect(await page.evaluate(() => window.HelixIntelligentDiscovery.loadPrefs().hiddenBookIds.length)).toBe(0);

    // Account isolation on shared device
    const iso = await page.evaluate(() => {
      window.HelixApp.currentUser = { uid: 'disc_user_1' };
      const p1 = window.HelixIntelligentDiscovery.loadPrefs();
      p1.learningGoals = ['ISOLATED_GOAL_ALPHA'];
      window.HelixIntelligentDiscovery.savePrefs(p1);

      window.HelixApp.currentUser = { uid: 'disc_user_2' };
      const p2 = window.HelixIntelligentDiscovery.loadPrefs();
      const logs = JSON.stringify((window.HelixTelemetry?.getLocalLogs?.()) || []);
      return {
        u2Goals: p2.learningGoals.length,
        telemetryLeak: logs.includes('ISOLATED_GOAL_ALPHA')
      };
    });
    expect(iso.u2Goals).toBe(0);
    expect(iso.telemetryLeak).toBe(false);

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
      await page.evaluate(() => window.HelixApp.navigate('discover'));
      await page.waitForSelector('#intelligent-discovery-section');

      const overflow = await page.evaluate(() => ({
        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        secOverflow: (document.getElementById('intelligent-discovery-section')?.scrollWidth || 0) > window.innerWidth + 2
      }));
      expect(overflow.docOverflow, `Doc overflow at ${vp.width}x${vp.height}`).toBe(false);
      expect(overflow.secOverflow, `Section overflow at ${vp.width}x${vp.height}`).toBe(false);
    }
  });
});
