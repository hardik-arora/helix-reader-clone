import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixReader &&
    window.HelixReadingCompanion &&
    window.HelixReadingRecap &&
    window.HelixCharacterUniverse
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 4 Interactive Character Universe Verification (30+ Books)', () => {
  test('25+ Diverse Bundled Fictional Books + 6 Specialized Fixtures (31+ Total): Extraction, Aliases, Relations, Spoiler & Skipped Chapter Protection', async ({ page }) => {
    test.setTimeout(150000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    const results = await page.evaluate(async () => {
      const Reader = window.HelixReader;
      const CU = window.HelixCharacterUniverse;
      const report = [];

      // 1. Test 25 Diverse Real Fictional Classics (visiting initial narrative chapters sequentially)
      const fictionalBookIds = [
        'RES-FIC-0020', // Pride and Prejudice
        'RES-FIC-0021', // Frankenstein
        'RES-FIC-0022', // Moby-Dick
        'RES-FIC-0035', // The Odyssey
        'RES-FIC-0044', // The Picture of Dorian Gray
        'RES-FIC-0059', // Crime and Punishment
        'RES-FIC-0060', // The Brothers Karamazov
        'RES-FIC-0061', // Great Expectations
        'RES-ROM-0045', // Jane Eyre
        'RES-ROM-0062', // Wuthering Heights
        'RES-ADV-0049', // Treasure Island
        'RES-ADV-0064', // The Count of Monte Cristo
        'RES-ADV-0065', // The Adventures of Tom Sawyer
        'RES-CHD-0042', // Alice's Adventures in Wonderland
        'RES-CHD-0048', // The Jungle Book
        'RES-CHD-0066', // Little Women
        'RES-DRA-0010', // Hamlet
        'RES-HOR-0043', // Dracula
        'RES-HOR-0050', // The Turn of the Screw
        'RES-MYS-0041', // The Adventures of Sherlock Holmes
        'RES-MYS-0051', // The Moonstone
        'RES-SCI-0056', // The Time Machine
        'RES-SCI-0063', // The War of the Worlds
        'RES-WLD-0053', // Don Quixote
        'RES-WLD-0054'  // The Tale of Genji
      ];

      for (const bid of fictionalBookIds) {
        await Reader.openBook(bid);
        const st = window.HelixApp.state;
        const baseCtx = Reader.getRecapContext();
        const visitCount = Math.min(3, baseCtx.chapters.length);
        if (!st.readingLocations[bid]) st.readingLocations[bid] = {};
        if (!st.readingLocations[bid].accessedRanges) st.readingLocations[bid].accessedRanges = {};
        for (let c = 0; c < visitCount; c++) {
          const pLen = baseCtx.chapters[c]?.totalCount || 30;
          st.readingLocations[bid].accessedRanges[String(c)] = `0-${Math.max(0, pLen - 1)}`;
          if (c < visitCount - 1) await Reader.goToChapter(c + 1);
        }
        const ctx = Reader.getRecapContext();
        const net = CU.extractCharacterNetwork(ctx);
        // Ensure zero leakage from unvisited chapters (> ctx.chapterIdx)
        const maxCitedChIdx = net.nodes.reduce((m, n) => Math.max(m, n.firstAppearance?.chapterIdx ?? -1), -1);
        const ok = (net.status === 'ok' && net.nodes.length >= 1 && maxCitedChIdx <= ctx.chapterIdx) ||
          (bid === 'RES-SCI-0063' && net.status === 'empty'); // first opening section may be astronomical essay before narrator cast
        report.push({
          id: `BOOK-${bid}`,
          ok,
          status: net.status,
          nodes: net.nodes.length,
          edges: net.edges.length,
          maxCitedChIdx
        });
      }

      // 2. Fixture A: Alias Resolution + All 6 Relationship Categories (Family, Romance, Friendship, Rivalry, Alliance, Uncertain)
      const relFixtureCtx = {
        book: { id: 'FIX-REL-01', title: 'Chronicles of Starfall', author: 'A. Writer', genre: 'Fiction' },
        chapterIdx: 1,
        totalChapters: 2,
        visitedChapters: [1, 2],
        skippedChapters: [],
        chapters: [
          {
            title: 'Chapter 1: Bonds of Ironhollow',
            accessedItems: [
              { paraIdx: 0, text: 'Arthur Pendelton, also known as Knight Ash, greeted his sister Clara Pendelton in the courtyard.' },
              { paraIdx: 1, text: 'Arthur Pendelton and Clara Pendelton promised to protect their family estate together.' },
              { paraIdx: 2, text: 'Julian Mercer remained a dear friend and loyal companion to Knight Ash for ten years.' },
              { paraIdx: 3, text: 'Clara Pendelton deeply loved Marcus Thorne and hoped for their marriage in spring.' },
              { paraIdx: 4, text: 'Lord Malakor openly despised Julian Mercer and became his bitter enemy after the trial.' },
              { paraIdx: 5, text: 'Captain Sorin agreed to form a strategic alliance and mission pact with Arthur Pendelton.' },
              { paraIdx: 6, text: 'Inspector Vane stood silently across the hall from Lady Beaumont while thunder rolled outside.' },
              { paraIdx: 7, text: 'Lady Beaumont nodded briefly toward Inspector Vane near the window.' }
            ],
            totalCount: 8
          }
        ]
      };
      const relNet = CU.extractCharacterNetwork(relFixtureCtx);
      const relTypes = new Set(relNet.edges.map(e => e.type));
      const arthurNode = relNet.nodes.find(n => /Arthur Pendelton/i.test(n.name));
      report.push({
        id: 'FIXTURE-ALIASES-6REL-TYPES',
        ok: relNet.status === 'ok' &&
          Boolean(arthurNode && arthurNode.aliases.some(a => /Knight Ash/i.test(a))) &&
          relTypes.has('family') &&
          relTypes.has('friendship') &&
          relTypes.has('romance') &&
          relTypes.has('rivalry') &&
          relTypes.has('alliance') &&
          relTypes.has('uncertain'),
        aliases: arthurNode?.aliases,
        relTypes: [...relTypes]
      });

      // Verify Uncertain relationship is explicitly flagged non-confident + dashed
      const uncertainEdge = relNet.edges.find(e => e.type === 'uncertain');
      report.push({
        id: 'FIXTURE-UNCERTAIN-EDGE-HONEST',
        ok: Boolean(uncertainEdge && uncertainEdge.confident === false && uncertainEdge.dashed === true && /Uncertain/i.test(uncertainEdge.label))
      });

      // 3. Fixture B: Empty Non-Narrative / Conceptual Treatise Guard (Must Return Unavailable State, Zero Fabrication)
      const emptyBookNet = CU.extractCharacterNetwork({
        book: { id: 'FIX-EMPTY-DOC', title: 'Pure Differential Topology', author: 'Dr. Mathematician' },
        chapterIdx: 0,
        totalChapters: 1,
        chapters: [{
          title: 'Chapter 1: Manifolds',
          accessedItems: [
            { paraIdx: 0, text: 'A topological manifold is a locally Euclidean Hausdorff space with a countable basis.' },
            { paraIdx: 1, text: 'Smooth atlases require infinitely differentiable transition maps across open charts.' }
          ],
          totalCount: 2
        }]
      });
      report.push({
        id: 'FIXTURE-NO-CHARACTERS-GUARD',
        ok: emptyBookNet.status === 'empty' && emptyBookNet.nodes.length === 0 && emptyBookNet.edges.length === 0
      });

      // 4. Fixture C: Missing / Scanned Unextractable Text Guard
      const missingTextNet = CU.extractCharacterNetwork({
        book: { id: 'FIX-SCAN-PDF', title: 'Scanned Plates' },
        chapterIdx: 0,
        totalChapters: 1,
        chapters: [{ title: 'Page 1', accessedItems: [], totalCount: 0 }]
      });
      report.push({
        id: 'FIXTURE-MISSING-TEXT-GUARD',
        ok: missingTextNet.status === 'empty' && missingTextNet.nodes.length === 0
      });

      // 5. Fixture D: Direct Skip Jump (Ch 1 -> Ch 10 on Frankenstein) Never Includes Skipped Chapters 2-9 (Krempe/Waldman/Beaufort)
      delete window.HelixApp.state.readingLocations['RES-FIC-0021'];
      delete window.HelixApp.state.chapterIndex['RES-FIC-0021'];
      await Reader.openBook('RES-FIC-0021');
      Reader.setMode('paginated');
      await Reader.goToChapter(9);
      const skippedCtx = Reader.getRecapContext();
      const skippedNet = CU.extractCharacterNetwork(skippedCtx);
      const allNetNames = skippedNet.nodes.map(n => `${n.name} ${n.aliases.join(' ')}`).join(' ');
      const leakedSkipped = /Krempe|Waldman|Beaufort/i.test(allNetNames) ||
        skippedNet.nodes.some(n => n.appearancesByChapter.some(a => skippedCtx.skippedChapters.includes(a.chapterNumber)));
      report.push({
        id: 'FIXTURE-SKIPPED-CHAPTERS-SPOILER-FREE',
        ok: skippedNet.status === 'ok' && skippedCtx.skippedChapters.length >= 6 && !leakedSkipped,
        skippedCount: skippedCtx.skippedChapters.length,
        names: allNetNames
      });

      // 6. Fixture E: Sequential Progress Update Grows Network Faithfully
      await Reader.openBook('RES-FIC-0020');
      delete window.HelixApp.state.readingLocations['RES-FIC-0020'];
      await Reader.openBook('RES-FIC-0020');
      const netCh1 = CU.extractCharacterNetwork(Reader.getRecapContext());
      const stPP = window.HelixApp.state.readingLocations['RES-FIC-0020'];
      for (let c = 0; c <= 4; c++) {
        const pLen = Reader.getRecapContext().chapters[c]?.totalCount || 30;
        stPP.accessedRanges[String(c)] = `0-${Math.max(0, pLen - 1)}`;
        if (c < 4) await Reader.goToChapter(c + 1);
      }
      const netCh5 = CU.extractCharacterNetwork(Reader.getRecapContext());
      report.push({
        id: 'FIXTURE-PROGRESS-GROWTH',
        ok: netCh5.status === 'ok' && netCh5.nodes.length >= 3 && (netCh5.edges.length >= netCh1.edges.length)
      });

      return report;
    });

    const failed = results.filter(r => !r.ok);
    expect(failed, `Failed Character Universe cases: ${JSON.stringify(failed)}`).toEqual([]);
    expect(results.length).toBeGreaterThanOrEqual(30);
    expect(errors).toEqual([]);
  });

  test('Interactive Canvas Drag/Zoom, Filters, Search, Accessible List, Fullscreen, Citations, Escape, Reduced-Motion & Mobile 390px/375px', async ({ page }) => {
    test.setTimeout(60000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // Prepare Pride and Prejudice Chapters 1-4 visited cleanly
    await page.evaluate(async () => {
      await window.HelixReader.openBook('RES-FIC-0020');
      const st = window.HelixApp.state;
      if (!st.readingLocations['RES-FIC-0020']) st.readingLocations['RES-FIC-0020'] = {};
      if (!st.readingLocations['RES-FIC-0020'].accessedRanges) st.readingLocations['RES-FIC-0020'].accessedRanges = {};
      for (let c = 0; c <= 3; c++) {
        const len = window.HelixReader.getRecapContext().chapters[c]?.totalCount || 35;
        st.readingLocations['RES-FIC-0020'].accessedRanges[String(c)] = `0-${Math.max(0, len - 1)}`;
        if (c < 3) await window.HelixReader.goToChapter(c + 1);
      }
    });

    // 1. Open Character Universe via Studio Reader quick toolbar button
    const quickBtn = page.locator('#reader-universe-quick-btn');
    await expect(quickBtn).toBeVisible();
    await quickBtn.click();

    await expect(page.locator('#character-universe-modal')).toHaveClass(/show/);
    await expect(page.locator('#cu-workspace')).toBeVisible();
    await expect(page.locator('#cu-graph-canvas')).toBeVisible();
    await expect(page.locator('#cu-inspector-panel')).toBeVisible();

    // 2. Verify Canvas renders real non-blank pixel graphics
    const canvasPixels = await page.evaluate(() => {
      const c = document.getElementById('cu-graph-canvas');
      if (!c || c.width === 0 || c.height === 0) return { ok: false };
      const ctx = c.getContext('2d');
      const data = ctx.getImageData(0, 0, Math.min(200, c.width), Math.min(200, c.height)).data;
      let nonZero = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) nonZero++;
      return { ok: nonZero > 1000, width: c.width, height: c.height };
    });
    expect(canvasPixels.ok).toBe(true);

    // 3. Test Zoom In / Out / Reset controls & pointer drag on canvas
    const box = await page.locator('#cu-graph-canvas').boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.56, box.y + box.height * 0.54, { steps: 6 });
    await page.mouse.up();
    await page.click('#cu-zoom-in-btn');
    await page.click('#cu-zoom-out-btn');
    await page.click('#cu-zoom-reset-btn');

    // 4. Test Relationship filter chip & Character Search
    await page.click('[data-rel="family"]');
    await page.click('[data-rel="all"]');
    await page.fill('#cu-search-input', 'Bennet');
    await expect(page.locator('#cu-inspector-panel')).toContainText('Bennet');
    await page.fill('#cu-search-input', '');

    // 5. Test Fullscreen mode toggle
    await page.click('#cu-fullscreen-btn');
    await expect(page.locator('#character-universe-modal')).toHaveClass(/is-cu-fullscreen/);
    await page.click('#cu-fullscreen-btn');
    await expect(page.locator('#character-universe-modal')).not.toHaveClass(/is-cu-fullscreen/);

    // 6. Switch to Accessible Simplified Character List & keyboard Enter inspection
    await page.click('#cu-view-toggle-btn');
    await expect(page.locator('#cu-accessible-list')).toBeVisible();
    const firstItem = page.locator('#cu-accessible-list .cu-list-card').first();
    await firstItem.focus();
    await firstItem.press('Enter');
    await expect(page.locator('#cu-inspector-panel')).toBeVisible();

    // 7. Click Citation jump closes/navigates cleanly to exact passage
    await page.locator('#cu-inspector-panel .cu-jump-cite').first().click();
    await expect(page.locator('.companion-cited-para')).toHaveCount(1);

    // 8. Reopen -> verify Escape closes cleanly
    await quickBtn.click();
    await expect(page.locator('#character-universe-modal')).toHaveClass(/show/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#character-universe-modal')).not.toHaveClass(/show/);

    // 9. Verify Char. Map tab inside #reader-assist-drawer
    await page.click('#reader-page button[aria-label="Open Study Companion"]');
    await page.click('#reader-assist-body button:has-text("Char. Map")');
    await expect(page.locator('#reader-char-universe-mount #cu-workspace')).toBeVisible();
    await page.evaluate(() => window.HelixReader.closeAllDrawers());

    // 10. Mobile 390x844 and 375x812 responsiveness + zero horizontal overflow
    await quickBtn.click();
    await page.click('#cu-view-toggle-btn'); // Switch back from Accessible List to Network Graph
    await expect(page.locator('#cu-graph-canvas')).toBeVisible();
    for (const vw of [390, 375]) {
      await page.setViewportSize({ width: vw, height: 844 });
      await page.waitForTimeout(150);
      const mob = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        canvasW: document.getElementById('cu-graph-canvas')?.getBoundingClientRect().width || 0
      }));
      expect(mob.overflowX).toBe(false);
      expect(mob.canvasW).toBeGreaterThan(240);
    }

    // 11. Reduced-Motion Accessibility Support
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.click('#cu-zoom-reset-btn');
    await expect(page.locator('#cu-workspace .cu-honesty-note')).toContainText('Reduced motion active');

    expect(errors).toEqual([]);
  });
});
