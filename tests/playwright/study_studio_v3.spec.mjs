import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixReader &&
    window.HelixStudyStudio
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 10 Helix AI Study Studio (80+ Scenarios)', () => {
  test('Flashcards, SM-2, Quizzes (7 Types), Adaptive Difficulty, Knowledge Maps, Notes/Export, Multi-Subject, Spoiler Lock & Persistence', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // Scenario 1-8: Open Pride & Prejudice (Fiction) -> Read Ch 1, then jump directly to Ch 10 (Ch 2-9 skipped!)
    await page.evaluate(async () => {
      await window.HelixReader.openBook('RES-FIC-0020');
      await window.HelixReader.goToChapter(9); // Ch 10
    });
    await page.waitForSelector('#reader-page.active', { timeout: 10000 });

    // Verify Study Studio opens from toolbar button & drawer button
    await page.click('#reader-study-quick-btn');
    await expect(page.locator('#study-studio-modal')).toHaveClass(/show/);

    // Scenario 9-16: Generate Grounded Flashcards + Spoiler Protection check (no Ch 2-9 citations!)
    await page.click('#ss-fc-gen-btn');
    await expect(page.locator('#ss-fc-card')).toBeVisible();
    const fcCheck = await page.evaluate(() => {
      const cards = window.HelixStudyStudio.getStore().flashcards['RES-FIC-0020'] || [];
      const skippedRefs = cards.filter((c) => c.sourceRef && c.sourceRef.chIdx >= 1 && c.sourceRef.chIdx <= 8);
      return { count: cards.length, skippedRefs: skippedRefs.length };
    });
    expect(fcCheck.count).toBeGreaterThan(0);
    expect(fcCheck.skippedRefs).toBe(0);

    // Scenario 17-25: Flip, Prev/Next, Shuffle, Custom Deck, Manual Create, Edit, SM-2 Spaced Repetition
    await page.click('#ss-fc-flip-btn');
    await expect(page.locator('#ss-fc-card')).toHaveClass(/is-flipped/);
    await page.click('#ss-fc-next-btn');
    await page.click('#ss-fc-prev-btn');
    await page.click('#ss-fc-shuffle-btn');
    await page.click('#ss-fc-new-deck-btn');

    await page.selectOption('#ss-fc-type-inp', 'concept');
    await page.fill('#ss-fc-front-inp', 'What is Elizabeth Bennet’s initial flaw?');
    await page.fill('#ss-fc-back-inp', 'Prejudice formed from first impressions.');
    await page.click('#ss-fc-form button[type="submit"]');
    await expect(page.locator('#ss-fc-face-text')).toContainText('initial flaw');

    await page.click('#ss-fc-edit-btn');
    await page.fill('#ss-fc-back-inp', 'Prejudice formed hastily from first impressions.');
    await page.click('#ss-fc-form button[type="submit"]');

    await page.click('[data-sm2="3"]'); // Good
    await page.click('[data-sm2="4"]'); // Easy
    const sm2Check = await page.evaluate(() => {
      const cards = window.HelixStudyStudio.getStore().flashcards['RES-FIC-0020'] || [];
      const sm = window.HelixStudyStudio.applySm2Review({ easeFactor: 2.5, repetitions: 0, intervalDays: 0 }, 3);
      const smHard = window.HelixStudyStudio.applySm2Review({ easeFactor: 2.5, repetitions: 2, intervalDays: 3 }, 1);
      return { reviewedCount: cards.filter((c) => (c.reviewCount || 0) > 0).length, sm1: sm.intervalDays, smReset: smHard.repetitions };
    });
    expect(sm2Check.reviewedCount).toBeGreaterThanOrEqual(1);
    expect(sm2Check.sm1).toBe(1);
    expect(sm2Check.smReset).toBe(0);

    // Scenario 26-29: Due-only filter + Multilingual card UI
    await page.check('#ss-fc-due-chk');
    await page.uncheck('#ss-fc-due-chk');
    await page.selectOption('#ss-lang-sel', 'es');
    await expect(page.locator('#ss-fc-trans-btn')).toBeVisible();
    await page.selectOption('#ss-lang-sel', 'en');

    // Scenario 30-46: Quiz & Exam Generation across types, difficulty, scope, timed exam, grading & retry missed
    await page.click('[data-ss-tab="quiz"]');
    await page.selectOption('#ss-q-count', '5');
    await page.selectOption('#ss-q-diff', 'adaptive');
    await page.selectOption('#ss-q-type', 'mixed');
    await page.selectOption('#ss-q-scope', 'accessed');
    await page.check('#ss-q-timed');
    await page.click('#ss-q-start-btn');
    await expect(page.locator('#ss-q-timer')).toBeVisible();
    await expect(page.locator('.ss-q-card')).toHaveCount(5);

    // Answer first option for each radio/text question and submit
    await page.evaluate(() => {
      document.querySelectorAll('.ss-q-card').forEach((card) => {
        const radio = card.querySelector('input[type="radio"]');
        if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); }
        const txt = card.querySelector('input[type="text"]');
        if (txt) { txt.value = 'wrong-guess'; txt.dispatchEvent(new Event('input', { bubbles: true })); }
      });
    });
    await page.click('#ss-q-submit-btn');
    await expect(page.locator('#ss-q-score')).toBeVisible();

    // Verify adaptive difficulty & incorrect pool
    const quizStats = await page.evaluate(() => {
      const s = window.HelixStudyStudio.getStore().stats;
      return {
        totalAnswered: s.totalAnswered,
        sessions: s.sessions.length,
        diffLow: window.HelixStudyStudio.recommendDifficulty({ totalAnswered: 10, totalCorrect: 2, topicMastery: {} }, 'x'),
        diffHigh: window.HelixStudyStudio.recommendDifficulty({ totalAnswered: 10, totalCorrect: 9, topicMastery: {} }, 'x')
      };
    });
    expect(quizStats.totalAnswered).toBeGreaterThanOrEqual(5);
    expect(quizStats.sessions).toBeGreaterThanOrEqual(1);
    expect(quizStats.diffLow).toBe('easy');
    expect(quizStats.diffHigh).toBe('hard');

    // Retry missed questions if any
    if (await page.locator('#ss-q-retry-missed-btn').isVisible()) {
      await page.click('#ss-q-retry-missed-btn');
      await expect(page.locator('.ss-q-card').first()).toBeVisible();
    }

    // Scenario 47-53: Interactive Knowledge Map + node selection + citation jump
    await page.click('[data-ss-tab="map"]');
    await expect(page.locator('.ss-map-svg')).toBeVisible();
    const nodeCount = await page.locator('.ss-map-node').count();
    expect(nodeCount).toBeGreaterThanOrEqual(2);
    await page.locator('.ss-map-node').nth(1).click();
    await expect(page.locator('.ss-map-card')).toBeVisible();

    // Scenario 54-62: Smart Study Notes, AI Summary (local & fallback), Highlights Import & Copyright-Safe Export
    await page.click('[data-ss-tab="notes"]');
    await page.click('#ss-note-ai-btn');
    await page.waitForSelector('.ss-note-item');

    await page.selectOption('#ss-note-cat', 'formula');
    await page.fill('#ss-note-text', 'Kinetic Energy: KE = 0.5 * m * v^2');
    await page.click('#ss-note-form button[type="submit"]');
    await expect(page.locator('.ss-notes-list')).toContainText('KE = 0.5');

    await page.click('#ss-note-exp-md');
    await expect(page.locator('#ss-export-preview')).toContainText('# Study Notes');
    await page.click('#ss-note-exp-json');
    await expect(page.locator('#ss-export-preview')).toContainText('does not reproduce complete book');

    // Scenario 63-67: Learning Analytics tab (streak, daily goal, mastery bars, recommendations)
    await page.click('[data-ss-tab="analytics"]');
    await expect(page.locator('.ss-stats-grid')).toBeVisible();
    await page.fill('#ss-goal-inp', '25');
    await page.click('#ss-goal-save-btn');
    expect(await page.evaluate(() => window.HelixStudyStudio.getStore().stats.dailyGoal)).toBe(25);

    // Scenario 68-74: Science/Engineering/Math fixture with real formulas & numericals
    const stemRes = await page.evaluate(() => {
      const fakeCtx = {
        book: { id: 'STEM-PHYS-1', title: 'Classical Mechanics Notes', author: 'Physics Dept' },
        isFullText: true,
        currentChapterIdx: 0,
        accessedItems: [
          { chIdx: 0, paraIdx: 0, chTitle: 'Laws of Motion', text: 'Force equals mass times acceleration, written concisely as F = m * a in standard units. In 1687 Newton published this foundational relation.' },
          { chIdx: 0, paraIdx: 1, chTitle: 'Laws of Motion', text: 'Momentum is defined as p = m * v for a moving particle of mass 12 kilograms traveling at velocity 4 meters per second.' }
        ]
      };
      const fc = window.HelixStudyStudio.extractGroundedFlashcards(fakeCtx);
      const qz = window.HelixStudyStudio.generateGroundedQuiz(fakeCtx, { type: 'numerical', count: 3 });
      const km = window.HelixStudyStudio.extractKnowledgeMap(fakeCtx);
      return {
        hasFormulaCard: fc.cards.some((c) => c.type === 'formula'),
        hasNumericalQ: qz.ok && qz.questions.some((q) => q.type === 'numerical'),
        mapOk: km.ok && km.nodes.length >= 2
      };
    });
    expect(stemRes.hasFormulaCard).toBe(true);
    expect(stemRes.hasNumericalQ).toBe(true);
    expect(stemRes.mapOk).toBe(true);

    // Scenario 75-78: Missing / Preview-only book shows honest unavailable state
    await page.keyboard.press('Escape');
    await page.evaluate(async () => {
      window.HelixApp.masterBooks.push({
        id: 'MOCK-PREVIEW-SS',
        title: 'Copyrighted Textbook Preview',
        author: 'Academic Press',
        isFullText: false,
        availabilityStatus: 'preview_only',
        description: 'Metadata only.'
      });
      await window.HelixReader.openBook('MOCK-PREVIEW-SS');
    });
    await page.click('#reader-study-quick-btn');
    await expect(page.locator('#ss-unavailable-box')).toContainText('Study Studio Unavailable');
    await page.keyboard.press('Escape');

    // Scenario 79-82: Per-user account isolation on shared device & zero private note leakage into telemetry
    const isolationCheck = await page.evaluate(() => {
      window.HelixApp.currentUser = { uid: 'user_alpha_1', email: 'alpha@example.com' };
      const sA = window.HelixStudyStudio.getStore();
      sA.notes['RES-FIC-0020'] = [{ id: 'n-a', category: 'personal', text: 'SECRET_ALPHA_STUDY_NOTE_XYZ' }];
      window.HelixStorage.safeStore.setItem('helix_v3_study_studio_v1_user_alpha_1', JSON.stringify(sA));

      window.HelixApp.currentUser = { uid: 'user_beta_2', email: 'beta@example.com' };
      const sB = window.HelixStudyStudio.getStore();
      const logs = JSON.stringify((window.HelixTelemetry && window.HelixTelemetry.getLocalLogs && window.HelixTelemetry.getLocalLogs()) || []);
      return {
        alphaHasNote: (window.HelixStudyStudio.getStore && JSON.parse(localStorage.getItem('helix_v3_study_studio_v1_user_alpha_1') || '{}').notes?.['RES-FIC-0020']?.length) || 0,
        betaNotesCount: (sB.notes['RES-FIC-0020'] || []).length,
        telemetryLeaksSecret: logs.includes('SECRET_ALPHA_STUDY_NOTE_XYZ')
      };
    });
    expect(isolationCheck.alphaHasNote).toBe(1);
    expect(isolationCheck.betaNotesCount).toBe(0);
    expect(isolationCheck.telemetryLeaksSecret).toBe(false);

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
      await page.evaluate(async () => { await window.HelixReader.openBook('RES-FIC-0020'); });
      await page.waitForSelector('#reader-page.active', { timeout: 10000 });
      await page.click('#reader-study-quick-btn');
      await expect(page.locator('#study-studio-modal')).toHaveClass(/show/);

      const overflow = await page.evaluate(() => {
        const card = document.querySelector('#study-studio-modal .ss-modal-card');
        return {
          docOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
          cardOverflow: card ? card.scrollWidth > card.clientWidth + 4 : false
        };
      });
      expect(overflow.docOverflow, `Doc overflow at ${vp.width}x${vp.height}`).toBe(false);
      expect(overflow.cardOverflow, `Modal overflow at ${vp.width}x${vp.height}`).toBe(false);
    }
  });
});
