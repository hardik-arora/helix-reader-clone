import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixReader &&
    window.HelixReadingCompanion &&
    window.HelixReadingRecap &&
    window.HelixCharacterUniverse &&
    window.HelixStoryTimeline
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 5 Interactive Story Timelines (30+ Books)', () => {
  test('25+ Diverse Bundled Classics + 6 Specialized Fixtures (31+ Total): Event Extraction, Chronology, Flashbacks, Locations & Spoiler Protection', async ({ page }) => {
    test.setTimeout(150000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    const results = await page.evaluate(async () => {
      const Reader = window.HelixReader;
      const ST = window.HelixStoryTimeline;
      const report = [];

      const bookIds = [
        'RES-FIC-0020', // Pride and Prejudice
        'RES-FIC-0021', // Frankenstein
        'RES-MYS-0041', // Sherlock Holmes
        'RES-CHD-0042', // Alice in Wonderland
        'RES-PHI-0013', // Meditations
        'RES-PHI-0012', // Republic
        'RES-FIC-0022', // Moby-Dick
        'RES-HOR-0043', // Dracula
        'RES-FIC-0044', // Great Expectations
        'RES-ROM-0045', // Jane Eyre
        'RES-ADV-0049', // Treasure Island
        'RES-SCI-0056', // Origin of Species
        'RES-FIC-0059', // Crime and Punishment
        'RES-FIC-0060', // Tale of Two Cities
        'RES-FIC-0061', // Dorian Gray
        'RES-ROM-0062', // Wuthering Heights
        'RES-SCI-0063', // Time Machine
        'RES-ADV-0064', // Count of Monte Cristo
        'RES-ADV-0065', // Odyssey
        'RES-CHD-0066', // Little Women
        'RES-PHI-0037', // Art of War
        'RES-POE-0034', // Iliad
        'RES-PHI-0016', // Nicomachean Ethics
        'RES-SCI-0002', // Relativity / Science
        'RES-PSY-0046', // Psychology
        'RES-EDU-0047'  // Education
      ];

      for (const id of bookIds) {
        await Reader.openBook(id);
        const st = window.HelixApp.state;
        const baseCtx = Reader.getRecapContext();
        const visitCount = Math.min(4, baseCtx.chapters.length);
        if (!st.readingLocations[id]) st.readingLocations[id] = {};
        if (!st.readingLocations[id].accessedRanges) st.readingLocations[id].accessedRanges = {};
        for (let c = 0; c < visitCount; c++) {
          const pLen = baseCtx.chapters[c]?.totalCount || 30;
          st.readingLocations[id].accessedRanges[String(c)] = `0-${Math.max(0, pLen - 1)}`;
          if (c < visitCount - 1) await Reader.goToChapter(c + 1);
        }
        const ctx = Reader.getRecapContext();
        const tl = ST.extractStoryTimeline(ctx);
        report.push({
          id,
          status: tl.status,
          eventCount: tl.events?.length || 0,
          visited: tl.visitedChaptersCount || 0
        });
        Reader.closeReader();
      }

      // Fixture 1: Nonlinear & Flashback Narrative (1924 -> 1912 -> 1924)
      const nonlinearCtx = {
        book: { id: 'FIX-NONLINEAR', title: 'Shadows of 1924', genre: 'Fiction' },
        chapterIdx: 2,
        totalChapters: 3,
        visitedChapters: [0, 1, 2],
        skippedChapters: [],
        chapters: [
          {
            chapterIdx: 0,
            chapterNumber: 1,
            title: 'London Arrival',
            accessedItems: [
              { paraIdx: 0, paraNumber: 1, text: 'In October 1924, Inspector Arthur arrived in London to examine the locked ledger.' }
            ]
          },
          {
            chapterIdx: 1,
            chapterNumber: 2,
            title: 'The Geneva Memory',
            accessedItems: [
              { paraIdx: 0, paraNumber: 1, text: 'Twelve years earlier, in 1912, Arthur had met Clara in Geneva during the winter storm.' }
            ]
          },
          {
            chapterIdx: 2,
            chapterNumber: 3,
            title: 'Paris Confrontation',
            accessedItems: [
              { paraIdx: 0, paraNumber: 1, text: 'By December 1924, Arthur traveled to Paris and confronted Victor about the forged seal.' }
            ]
          }
        ]
      };
      const nonlinearTl = ST.extractStoryTimeline(nonlinearCtx);

      // Fixture 2: Historical & Biographical Chronology (explicit Month Day, Year + BC)
      const historyCtx = {
        book: { id: 'FIX-HISTORY', title: 'Chronicles of Science', genre: 'History' },
        chapterIdx: 1,
        totalChapters: 2,
        visitedChapters: [0, 1],
        skippedChapters: [],
        chapters: [
          {
            chapterIdx: 0,
            chapterNumber: 1,
            title: 'Modern Era',
            accessedItems: [
              { paraIdx: 0, paraNumber: 1, text: 'On November 24, 1859, Charles Darwin published his landmark treatise in London.' },
              { paraIdx: 1, paraNumber: 2, text: 'Earlier, in 350 BC, Aristotle wrote foundational biological observations in Athens.' }
            ]
          },
          {
            chapterIdx: 1,
            chapterNumber: 2,
            title: 'Twentieth Century',
            accessedItems: [
              { paraIdx: 0, paraNumber: 1, text: 'In May 1953, researchers in Cambridge described the double-helix structure.' }
            ]
          }
        ]
      };
      const historyTl = ST.extractStoryTimeline(historyCtx);

      // Fixture 3: Educational / Science Concepts without characters
      const eduCtx = {
        book: { id: 'FIX-EDU', title: 'Foundations of Mechanics', genre: 'Science' },
        chapterIdx: 0,
        totalChapters: 1,
        visitedChapters: [0],
        skippedChapters: [],
        chapters: [
          {
            chapterIdx: 0,
            chapterNumber: 1,
            title: 'Laws of Motion',
            accessedItems: [
              { paraIdx: 0, paraNumber: 1, text: 'The experiment demonstrated that acceleration depends directly on net applied force.' },
              { paraIdx: 1, paraNumber: 2, text: 'This principle concluded decades of astronomical observation across Europe.' }
            ]
          }
        ]
      };
      const eduTl = ST.extractStoryTimeline(eduCtx);

      // Fixture 4: Spoiler & Skipped Chapter Protection (jump Ch. 1 -> Ch. 4, Ch. 2-3 skipped, Ch. 5 unread)
      if (window.HelixApp?.state?.readingLocations) {
        delete window.HelixApp.state.readingLocations['RES-FIC-0020'];
      }
      await Reader.openBook('RES-FIC-0020');
      await Reader.goToChapter(0); // Ch 1
      await Reader.goToChapter(3); // Jump directly to Ch 4 (skipping Ch 2 & 3)
      const spoilerCtx = Reader.getRecapContext();
      const spoilerTl = ST.extractStoryTimeline(spoilerCtx);
      Reader.closeReader();

      // Fixture 5: Undated Narrative (honest narrative order without fabricated dates)
      const undatedCtx = {
        book: { id: 'FIX-UNDATED', title: 'The Silent Harbor', genre: 'Fiction' },
        chapterIdx: 0,
        totalChapters: 1,
        visitedChapters: [0],
        skippedChapters: [],
        chapters: [
          {
            chapterIdx: 0,
            chapterNumber: 1,
            title: 'Opening',
            accessedItems: [
              { paraIdx: 0, paraNumber: 1, text: 'Elena walked down to the quiet harbor and unlocked the wooden boathouse.' },
              { paraIdx: 1, paraNumber: 2, text: 'She discovered a sealed brass compass hidden beneath the floorboards.' }
            ]
          }
        ]
      };
      const undatedTl = ST.extractStoryTimeline(undatedCtx);

      // Fixture 6: Empty / Insufficient Prose -> Honest Unavailable State
      const emptyTl = ST.extractStoryTimeline({
        book: { id: 'FIX-EMPTY', title: 'Blank Plate', genre: 'Fiction' },
        chapters: [{ chapterIdx: 0, chapterNumber: 1, title: 'Plate', accessedItems: [] }]
      });

      return {
        report,
        nonlinearTl,
        historyTl,
        eduTl,
        spoilerCheck: {
          skippedChapters: spoilerCtx.skippedChapters,
          eventChapters: (spoilerTl.events || []).map((e) => e.chapterNumber)
        },
        undatedTl,
        emptyTl
      };
    });

    expect(results.report.length).toBeGreaterThanOrEqual(25);
    const okBooks = results.report.filter((r) => r.status === 'ok' && r.eventCount >= 2);
    expect(okBooks.length).toBeGreaterThanOrEqual(23);

    // Nonlinear & Flashback checks
    expect(results.nonlinearTl.status).toBe('ok');
    expect(results.nonlinearTl.flashbackCount).toBeGreaterThanOrEqual(1);
    expect(results.nonlinearTl.hasGroundedChronology).toBe(true);
    expect(results.nonlinearTl.locations).toEqual(expect.arrayContaining(['London', 'Geneva', 'Paris']));

    // Historical chronology checks
    expect(results.historyTl.status).toBe('ok');
    expect(results.historyTl.events.some((e) => e.year === -350)).toBe(true);
    expect(results.historyTl.events.some((e) => e.year === 1859)).toBe(true);
    expect(results.historyTl.events.some((e) => e.year === 1953)).toBe(true);

    // Educational concept check
    expect(results.eduTl.status).toBe('ok');
    expect(results.eduTl.events.some((e) => e.category === 'concept')).toBe(true);

    // Spoiler & Skipped chapter protection: Ch 2 & Ch 3 skipped, Ch 5+ unread -> never in timeline!
    expect(results.spoilerCheck.skippedChapters).toEqual(expect.arrayContaining([2, 3]));
    expect(results.spoilerCheck.eventChapters).not.toContain(2);
    expect(results.spoilerCheck.eventChapters).not.toContain(3);
    expect(results.spoilerCheck.eventChapters.every((chNum) => chNum === 1 || chNum === 4)).toBe(true);

    // Undated narrative check: zero fabricated years
    expect(results.undatedTl.status).toBe('ok');
    expect(results.undatedTl.hasGroundedChronology).toBe(false);
    expect(results.undatedTl.events.every((e) => e.year === null)).toBe(true);

    // Empty prose check
    expect(results.emptyTl.status).toBe('unavailable');
    expect(results.emptyTl.events.length).toBe(0);

    expect(errors).toEqual([]);
  });

  test('Interactive Controls: Horizontal/Vertical Layout, Chronology Sort, Filters, Passage Jump, Character Universe Handoff, Fullscreen, Accessible List, Reduced-Motion & Mobile', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // Open Pride and Prejudice & read first 4 chapters
    await page.evaluate(async () => {
      await window.HelixReader.openBook('RES-FIC-0020');
      for (let i = 0; i < 4; i++) {
        await window.HelixReader.goToChapter(i);
      }
    });
    await page.waitForSelector('#reader-page.active', { timeout: 10000 });

    // 1. Open Story Timeline via toolbar button
    await page.click('#reader-timeline-quick-btn');
    await expect(page.locator('#story-timeline-modal')).toHaveClass(/show/);
    await expect(page.locator('#st-timeline-track')).toHaveClass(/st-track-horizontal/);
    const cardCount = await page.locator('#st-timeline-track .st-event-card').count();
    expect(cardCount).toBeGreaterThanOrEqual(4);

    // 2. Zoom controls
    await page.click('#st-zoom-in-btn');
    await expect(page.locator('.st-zoom-hud')).toContainText('115%');
    await page.click('#st-zoom-out-btn');
    await expect(page.locator('.st-zoom-hud')).toContainText('100%');

    // 3. Chronological mode toggle (honest fallback if undated)
    await page.click('#st-sort-chrono');
    await expect(page.locator('#st-sort-chrono')).toHaveClass(/active/);
    await page.click('#st-sort-narrative');
    await expect(page.locator('#st-sort-narrative')).toHaveClass(/active/);

    // 4. Expand event card details & verify passage quote
    await page.locator('#st-timeline-track .st-expand-btn').first().click();
    await expect(page.locator('#st-timeline-track .st-card-detail').first()).toBeVisible();

    // 5. Filter by chapter & search
    const firstChVal = await page.locator('#st-chapter-filter option').nth(1).getAttribute('value');
    expect(firstChVal).toBeTruthy();
    await page.selectOption('#st-chapter-filter', firstChVal);
    const ch1Count = await page.locator('#st-timeline-track .st-event-card').count();
    expect(ch1Count).toBeGreaterThan(0);
    await page.selectOption('#st-chapter-filter', 'ALL');

    // 6. Character integration: click a character chip -> opens Character Universe focused on that character
    const firstCharChip = page.locator('#st-timeline-track .st-char-chip').first();
    if (await firstCharChip.count()) {
      const charText = (await firstCharChip.textContent()).replace('👤', '').trim();
      await firstCharChip.click();
      await expect(page.locator('#character-universe-modal')).toHaveClass(/show/);
      await expect(page.locator('#cu-inspector-panel')).toContainText(charText);
      // Return to Story Timeline via Character Universe "Timeline Events" button
      await page.locator('#cu-inspector-panel .cu-open-timeline-char').click();
      await expect(page.locator('#story-timeline-modal')).toHaveClass(/show/);
      await page.selectOption('#st-char-filter', 'ALL');
    }

    // 7. Fullscreen toggle
    await page.click('#st-fullscreen-btn');
    await expect(page.locator('#story-timeline-modal')).toHaveClass(/is-st-fullscreen/);
    await page.click('#st-fullscreen-btn');
    await expect(page.locator('#story-timeline-modal')).not.toHaveClass(/is-st-fullscreen/);

    // 8. Accessible List mode + keyboard focus
    await page.click('#st-view-toggle-btn');
    await expect(page.locator('#st-accessible-list')).toBeVisible();
    const listRows = await page.locator('#st-accessible-list .st-list-row').count();
    expect(listRows).toBeGreaterThanOrEqual(4);
    await page.click('#st-view-toggle-btn');

    // 9. Passage jump citation closes modal and navigates reader
    await page.locator('#st-timeline-track .st-jump-cite').first().click();
    await expect(page.locator('#story-timeline-modal')).not.toHaveClass(/show/);

    // 10. Reopen & test Escape key
    await page.click('#reader-timeline-quick-btn');
    await expect(page.locator('#story-timeline-modal')).toHaveClass(/show/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#story-timeline-modal')).not.toHaveClass(/show/);

    // 11. Reduced-Motion Accessibility Support
    await page.click('#reader-timeline-quick-btn');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.click('#st-zoom-reset-btn');
    await expect(page.locator('#st-workspace .st-honesty-note')).toContainText('Reduced motion active');
    await page.keyboard.press('Escape');

    // 12. Reader Assist Drawer 'Timeline' tab
    await page.click('button[aria-label="Open Study Companion"]');
    await page.click('#reader-assist-drawer button:has-text("Timeline")');
    await expect(page.locator('#reader-timeline-mount #st-workspace')).toBeVisible();
    await page.click('#reader-assist-drawer button[aria-label="Close Study Companion"]');

    // 13. Mobile 390px & 375px zero-overflow vertical timeline verification
    for (const vw of [{ width: 390, height: 844 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(vw);
      await page.click('#reader-timeline-quick-btn');
      await expect(page.locator('#story-timeline-modal')).toHaveClass(/show/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      expect(overflow).toBe(false);
      await page.click('#st-close-modal-btn');
    }

    expect(errors).toEqual([]);
  });
});
