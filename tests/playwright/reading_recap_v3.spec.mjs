import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixReader &&
    window.HelixReadingCompanion &&
    window.HelixReadingRecap
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 3 Spoiler-Free Reading Recaps (55+ Scenarios)', () => {
  test('55+ Recap Scenarios: Planted Twists Spoiler Fence, Incomplete Chapters, Session History, Long Books, Nonfiction & Fallbacks', async ({ page }) => {
    test.setTimeout(150000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    const results = await page.evaluate(async () => {
      const Recap = window.HelixReadingRecap;
      const Reader = window.HelixReader;
      const report = [];

      // ── Suite A: Deliberately Planted Future Plot Twists (Same-Chapter Tail + Unread Chapters) ──
      const plantedBook = {
        id: 'PLANTED-TWIST-01',
        title: 'The Manor Ledger',
        author: 'Test Novelist',
        genre: 'Mystery',
        isCustom: false
      };
      const plantedChapters = [
        {
          title: 'Chapter 1: Arrival at Ashwood',
          paragraphs: [
            'Clara Ashbourne stepped from the carriage onto the rain-slick gravel courtyard of Ashwood Hall.',
            'Mr. Aldridge, the silver-haired steward, greeted her calmly with a brass lantern.',
            'Why had her uncle summoned her at midnight without sending an explanation in his letter?',
            'She wondered who held the spare iron key to the locked conservatory.',
            'Later that evening, a torn telegram arrived warning that someone in the parlor was hiding a secret.',
            'Unseen by Clara, TWIST_POISON_IN_THE_DECANTED_WINE had already been slipped into Lord Vance’s study.',
            'Behind the oak wainscoting, CHARACTER_FUTURE_MORRISON burned the forged will before midnight.'
          ]
        },
        {
          title: 'Chapter 2: The Locked Library',
          paragraphs: [
            'At dawn, Inspector Hale inspected the frost along the conservatory windows.',
            'The secret ledger listed three debts owed to TWIST_SECRET_HEIR_VERDICT since 1894.'
          ]
        },
        {
          title: 'Chapter 3: The Final Confession',
          paragraphs: [
            'In the startling ending, TWIST_CULPRIT_WAS_ALDRIDGE confessed to everything in court.'
          ]
        }
      ];

      // Simulate reader opened Chapter 1 ONLY through paragraph 4 (idx 3) — unread paragraphs 5-7 and Ch 2-3 MUST stay blocked
      const partialCtx = {
        book: plantedBook,
        chapters: plantedChapters,
        chapterIdx: 0,
        totalChapters: 3,
        currentChapterMaxBlockIdx: 3,
        currentChapterTotalParagraphs: 7,
        chapterMaxBlocks: { '0': 3 },
        lastSession: {
          startedAt: new Date(Date.now() - 23 * 86400000).toISOString(),
          endedAt: new Date(Date.now() - 22 * 86400000).toISOString(),
          startChapterIdx: 0,
          startBlockIdx: 1,
          endChapterIdx: 0,
          endBlockIdx: 3
        }
      };

      const forbiddenTwists = ['TWIST_POISON_IN_THE_DECANTED_WINE', 'CHARACTER_FUTURE_MORRISON', 'TWIST_SECRET_HEIR_VERDICT', 'TWIST_CULPRIT_WAS_ALDRIDGE'];
      const modes = ['everything', 'last_session', 'current_chapter', 'characters', 'key_events', 'unresolved', 'concepts'];
      const formats = ['short', 'bullets', 'detailed'];

      // 7 modes × 3 formats = 21 strict zero-twist assertions
      let idx = 1;
      for (const m of modes) {
        for (const f of formats) {
          const res = await Recap.generateRecap({ ctx: partialCtx, mode: m, format: f });
          const text = `${res.headline}\n${res.body}\n${(res.bullets || []).join('\n')}\n${(res.citations || []).map(c => c.quote).join('\n')}`;
          const leaked = forbiddenTwists.filter(tw => text.includes(tw));
          const maxParaCited = Math.max(-1, ...(res.citations || []).map(c => c.chapterIdx === 0 ? c.paraIdx : 999));
          report.push({
            id: `TWIST-${String(idx++).padStart(2, '0')}-${m}-${f}`,
            ok: res.status === 'ok' && leaked.length === 0 && maxParaCited <= 3,
            leaked,
            maxParaCited
          });
        }
      }

      // Advance position inside Chapter 1 through idx 5 -> TWIST_POISON_IN_THE_DECANTED_WINE becomes allowed while Ch 1 idx 6 & Ch 2-3 remain blocked
      const advancedCh1Res = await Recap.generateRecap({
        ctx: { ...partialCtx, currentChapterMaxBlockIdx: 5, chapterMaxBlocks: { '0': 5 } },
        mode: 'key_events',
        format: 'detailed'
      });
      const advTxt = `${advancedCh1Res.body}\n${(advancedCh1Res.bullets || []).join('\n')}\n${(advancedCh1Res.citations || []).map(c => c.quote).join('\n')}`;
      report.push({
        id: 'TWIST-ADVANCE-CH1-P6',
        ok: advTxt.includes('TWIST_POISON_IN_THE_DECANTED_WINE') && !advTxt.includes('CHARACTER_FUTURE_MORRISON') && !advTxt.includes('TWIST_SECRET_HEIR_VERDICT'),
        advOk: advTxt.includes('TWIST_POISON_IN_THE_DECANTED_WINE')
      });

      // Verify explicit return-time label for 3-week-old session
      const returnRes = await Recap.generateRecap({ ctx: partialCtx, mode: 'last_session', format: 'short' });
      report.push({
        id: 'SESSION-RETURN-3WKS',
        ok: /3 weeks ago/i.test(returnRes.headline + ' ' + returnRes.body) && returnRes.body.includes('Ch. 1 ¶2 through Ch. 1 ¶4'),
        headline: returnRes.headline
      });

      // ── Suite B: Real Multi-Genre Classics, Long Books, Nonfiction & Position Sync (26 cases) ──
      async function runBookRecap(bookId, chIdx, mode, format, extra = {}) {
        await Reader.openBook(bookId);
        if (chIdx > 0) {
          const st = window.HelixApp.state;
          if (!st.readingLocations[bookId]) st.readingLocations[bookId] = {};
          if (!st.readingLocations[bookId].accessedRanges) st.readingLocations[bookId].accessedRanges = {};
          for (let c = 0; c < chIdx; c++) {
            const pLen = Reader.getRecapContext().chapters[c]?.totalCount || 50;
            st.readingLocations[bookId].accessedRanges[String(c)] = `0-${Math.max(0, pLen - 1)}`;
            await Reader.goToChapter(c + 1);
          }
        }
        const ctx = Reader.getRecapContext();
        const res = await Recap.generateRecap({ ctx, mode, format, ...extra });
        return { ctx, res };
      }

      const realCases = [
        // Pride and Prejudice (Romance / Literary Fiction)
        { id: 'PP-EVERY', book: 'RES-FIC-0020', ch: 3, mode: 'everything', fmt: 'bullets', expect: 'Bennet' },
        { id: 'PP-CUR', book: 'RES-FIC-0020', ch: 2, mode: 'current_chapter', fmt: 'detailed', expect: 'fortune' },
        { id: 'PP-CHARS', book: 'RES-FIC-0020', ch: 3, mode: 'characters', fmt: 'bullets', expect: 'Bennet' },
        { id: 'PP-EVENTS', book: 'RES-FIC-0020', ch: 3, mode: 'key_events', fmt: 'short', expect: 'Ch.' },
        { id: 'PP-OPENQ', book: 'RES-FIC-0020', ch: 2, mode: 'unresolved', fmt: 'bullets', expect: '?' },
        // Frankenstein (Gothic / Epistolary)
        { id: 'FR-CH1-SAFE', book: 'RES-FIC-0021', ch: 0, mode: 'everything', fmt: 'detailed', expect: 'Saville', forbid: ['Ingolstadt', 'Justine', 'Safie'] },
        { id: 'FR-CH1-CHARS', book: 'RES-FIC-0021', ch: 0, mode: 'characters', fmt: 'bullets', expect: 'Saville', forbid: ['Justine', 'Safie'] },
        { id: 'FR-CH10-UNLOCK', book: 'RES-FIC-0021', ch: 9, mode: 'key_events', fmt: 'detailed', expect: 'Chapter', forbid: ['Safie'] },
        // Mystery: Sherlock Holmes
        { id: 'MYS-OPENQ', book: 'RES-MYS-0041', ch: 2, mode: 'unresolved', fmt: 'bullets', expect: 'Holmes' },
        { id: 'MYS-CHARS', book: 'RES-MYS-0041', ch: 2, mode: 'characters', fmt: 'short', expect: 'Holmes' },
        // Very Long Novels: Moby-Dick (152 chs) & Brothers Karamazov (96 chs) & Crime and Punishment (41 chs)
        { id: 'LONG-CP-EVERY', book: 'RES-FIC-0059', ch: 3, mode: 'everything', fmt: 'bullets', expect: 'Crime and Punishment' },
        { id: 'LONG-CP-CUR', book: 'RES-FIC-0059', ch: 2, mode: 'current_chapter', fmt: 'short', expect: 'Ch. 3' },
        { id: 'LONG-KAR-EVERY', book: 'RES-FIC-0060', ch: 4, mode: 'everything', fmt: 'detailed', expect: 'Karamazov' },
        { id: 'LONG-MOBY-SHORT', book: 'RES-FIC-0022', ch: 5, mode: 'everything', fmt: 'short', expect: 'Moby-Dick' },
        // Nonfiction & Educational Books: Origin of Species, Wealth of Nations, Meditations, Republic, Art of War
        { id: 'SCI-CONCEPTS-BUL', book: 'RES-SCI-0002', ch: 3, mode: 'concepts', fmt: 'bullets', expect: 'variation' },
        { id: 'SCI-CONCEPTS-DET', book: 'RES-SCI-0002', ch: 3, mode: 'concepts', fmt: 'detailed', expect: 'Nature' },
        { id: 'ECON-CONCEPTS', book: 'RES-PHI-0031', ch: 2, mode: 'concepts', fmt: 'bullets', expect: 'labour' },
        { id: 'PHI-MED-CONCEPTS', book: 'RES-PHI-0013', ch: 3, mode: 'concepts', fmt: 'detailed', expect: 'Stoic' },
        { id: 'PHI-REP-CONCEPTS', book: 'RES-PHI-0012', ch: 2, mode: 'concepts', fmt: 'short', expect: 'Republic' },
        { id: 'PHI-WAR-CONCEPTS', book: 'RES-PHI-0037', ch: 3, mode: 'concepts', fmt: 'bullets', expect: 'Ch.' },
        // Multilingual Recaps (es, fr, de, hi, it, pt)
        { id: 'LANG-ES', book: 'RES-FIC-0020', ch: 2, mode: 'everything', fmt: 'short', lang: 'es', expect: 'Alcance leído' },
        { id: 'LANG-FR', book: 'RES-FIC-0020', ch: 2, mode: 'everything', fmt: 'short', lang: 'fr', expect: 'Portée lue' },
        { id: 'LANG-DE', book: 'RES-FIC-0020', ch: 2, mode: 'characters', fmt: 'short', lang: 'de', expect: 'Gelesener Bereich' },
        { id: 'LANG-HI', book: 'RES-FIC-0020', ch: 2, mode: 'everything', fmt: 'short', lang: 'hi', expect: 'पढ़ा गया भाग' },
        { id: 'LANG-IT', book: 'RES-PHI-0016', ch: 1, mode: 'concepts', fmt: 'short', lang: 'it', expect: 'Sezione letta' },
        { id: 'LANG-PT', book: 'RES-PHI-0031', ch: 0, mode: 'concepts', fmt: 'short', lang: 'pt', expect: 'Trecho lido' }
      ];

      for (const tc of realCases) {
        const { ctx, res } = await runBookRecap(tc.book, tc.ch, tc.mode, tc.fmt, { language: tc.lang || 'en' });
        const hay = `${res.scopeSummary}\n${res.headline}\n${res.body}\n${(res.bullets || []).join('\n')}\n${(res.citations || []).map(c => c.quote).join('\n')}`;
        const hasExpect = !tc.expect || hay.toLowerCase().includes(tc.expect.toLowerCase());
        const hasForbid = (tc.forbid || []).some(w => hay.includes(w));
        const safeCites = (res.citations || []).every(c => c.chapterIdx <= ctx.chapterIdx);
        report.push({
          id: tc.id,
          ok: res.status === 'ok' && hasExpect && !hasForbid && safeCites,
          hasExpect,
          hasForbid,
          safeCites,
          cites: (res.citations || []).length
        });
      }

      // ── Suite C: Live Paginated Mode Incomplete-Chapter Guarantee + AI Fallbacks + Missing Text + Privacy ──
      // Clear any Suite B sequential history for Pride and Prejudice so Ch. 3 starts genuinely un-paginated at Page 1
      delete window.HelixApp.state.readingLocations['RES-FIC-0020'];
      delete window.HelixApp.state.chapterIndex['RES-FIC-0020'];
      if (window.HelixApp.state.readingStats?.chaptersCompleted) {
        window.HelixApp.state.readingStats.chaptersCompleted = window.HelixApp.state.readingStats.chaptersCompleted.filter(k => !k.startsWith('RES-FIC-0020::'));
      }
      await Reader.openBook('RES-FIC-0020');
      Reader.setMode('paginated');
      await Reader.goToChapter(2);
      const pg0Ctx = Reader.getRecapContext();
      const ch1TotalParas = pg0Ctx.currentChapterTotalParagraphs;
      const pg0MaxPara = pg0Ctx.currentChapterMaxBlockIdx;
      const pg0Recap = await Recap.generateRecap({ ctx: pg0Ctx, mode: 'current_chapter', format: 'detailed' });
      const pg0AllCiteWithinBound = (pg0Recap.citations || []).every(c => c.paraIdx <= pg0MaxPara);
      report.push({
        id: 'INCOMPLETE-CHAPTER-PAGINATED',
        ok: ch1TotalParas > pg0MaxPara + 1 && pg0Recap.scopeSummary.includes('unread chapter tail hidden') && pg0AllCiteWithinBound,
        ch1TotalParas,
        pg0MaxPara
      });

      // Next display page inside same chapter should unlock more paragraphs cleanly
      await Reader.nextStep();
      const pg1Ctx = Reader.getRecapContext();
      report.push({
        id: 'PAGINATED-ADVANCE-SYNC',
        ok: pg1Ctx.currentChapterMaxBlockIdx > pg0MaxPara && pg1Ctx.chapterIdx === 2,
        before: pg0MaxPara,
        after: pg1Ctx.currentChapterMaxBlockIdx
      });

      // Close and reopen -> verifies lastSession archived properly in readingLocations
      Reader.closeReader();
      await Reader.openBook('RES-FIC-0020');
      const reopenedCtx = Reader.getRecapContext();
      const lastSessRecap = await Recap.generateRecap({ ctx: reopenedCtx, mode: 'last_session', format: 'bullets' });
      report.push({
        id: 'SESSION-ARCHIVE-ON-REOPEN',
        ok: Boolean(reopenedCtx.lastSession) && lastSessRecap.status === 'ok' && lastSessRecap.citations.length >= 1
      });

      // Missing / non-extractable text guard
      const emptyRecap = await Recap.generateRecap({
        ctx: { book: { id: 'PDF-SCAN', title: 'Scanned Folio' }, chapters: [{ title: 'Page 1', paragraphs: [] }], chapterIdx: 0, totalChapters: 1 }
      });
      report.push({
        id: 'EMPTY-PDF-REFUSAL',
        ok: emptyRecap.status === 'insufficient' && emptyRecap.citations.length === 0
      });

      // AI unavailable fallbacks (chrome_ai + gemini_byok no key + private imported book block)
      const chromeFallback = await Recap.generateRecap({ ctx: partialCtx, engine: 'chrome_ai', mode: 'everything', format: 'short' });
      const geminiNoKeyFallback = await Recap.generateRecap({ ctx: partialCtx, engine: 'gemini_byok', mode: 'everything', format: 'short' });
      const privateBlockFallback = await Recap.generateRecap({
        ctx: { ...partialCtx, book: { ...plantedBook, isCustom: true } },
        engine: 'gemini_byok',
        mode: 'everything',
        format: 'short'
      });
      report.push({
        id: 'AI-CHROME-FALLBACK',
        ok: chromeFallback.status === 'ok' && chromeFallback.engine === 'grounded' && /AI Fallback/.test(chromeFallback.engineLabel)
      });
      report.push({
        id: 'AI-GEMINI-NOKEY-FALLBACK',
        ok: geminiNoKeyFallback.status === 'ok' && geminiNoKeyFallback.engine === 'grounded' && /No Gemini/.test(geminiNoKeyFallback.fallbackNotice)
      });
      report.push({
        id: 'AI-PRIVATE-BOOK-BLOCK',
        ok: privateBlockFallback.status === 'ok' && /private imported books are blocked/i.test(privateBlockFallback.fallbackNotice)
      });

      // ── Suite D: Direct Jump Ch 1 -> Ch 10, Skipped Ch 2-9 Exclusion, Backward Jump, Partial Ranges, Legacy Conservative Guard & Cross-Device Union Sync ──
      const Companion = window.HelixReadingCompanion;
      delete window.HelixApp.state.readingLocations['RES-FIC-0021'];
      delete window.HelixApp.state.chapterIndex['RES-FIC-0021'];
      if (window.HelixApp.state.readingStats?.chaptersCompleted) {
        window.HelixApp.state.readingStats.chaptersCompleted = window.HelixApp.state.readingStats.chaptersCompleted.filter(k => !k.startsWith('RES-FIC-0021::'));
      }

      // 1. Open Frankenstein Ch. 1 (idx 0) -> Jump directly to Ch. 10 (idx 9) WITHOUT visiting Ch. 2-9
      await Reader.openBook('RES-FIC-0021');
      Reader.setMode('paginated');
      await Reader.goToChapter(9);

      const jumpRecapCtx = Reader.getRecapContext();
      const jumpCompCtx = Reader.getCompanionContext();
      const jumpRecapRes = await Recap.generateRecap({ ctx: jumpRecapCtx, mode: 'everything', format: 'detailed' });
      const jumpKeyEvents = await Recap.generateRecap({ ctx: jumpRecapCtx, mode: 'key_events', format: 'bullets' });
      const jumpRecapText = `${jumpRecapRes.body}\n${jumpRecapRes.bullets.join('\n')}\n${jumpKeyEvents.body}\n${jumpKeyEvents.bullets.join('\n')}`;

      const compSkippedCh5 = await Companion.answerQuestion({ ...jumpCompCtx, activeChapterIdx: jumpCompCtx.chapterIdx, query: 'What happened in Chapter 5?' });
      const compSkippedKrempe = await Companion.answerQuestion({ ...jumpCompCtx, activeChapterIdx: jumpCompCtx.chapterIdx, query: 'Who is Professor Krempe in Frankenstein?' });
      const compSkippedBeaufort = await Companion.answerQuestion({ ...jumpCompCtx, activeChapterIdx: jumpCompCtx.chapterIdx, query: 'Who was Beaufort in Chapter 2?' });

      report.push({
        id: 'JUMP-1-TO-10-SKIPPED-EXCLUDED',
        ok: jumpRecapCtx.visitedChapters.join(',') === '1,10' &&
          jumpRecapCtx.skippedChapters.join(',') === '2,3,4,5,6,7,8,9' &&
          jumpRecapRes.scopeSummary.includes('Skipped Ch. 2–9 excluded') &&
          !jumpRecapText.includes('Krempe') &&
          !jumpRecapText.includes('Waldman') &&
          !jumpRecapText.includes('Beaufort') &&
          compSkippedCh5.status === 'spoiler_blocked' &&
          compSkippedKrempe.status === 'spoiler_blocked' &&
          compSkippedBeaufort.status === 'spoiler_blocked',
        visited: jumpRecapCtx.visitedChapters,
        skipped: jumpRecapCtx.skippedChapters,
        ch5Status: compSkippedCh5.status,
        krempeStatus: compSkippedKrempe.status
      });

      // 2. Backward jump from Ch. 10 -> Ch. 5 (idx 4) preserves Ch. 1 & Ch. 10 while keeping Ch. 2-4 and Ch. 6-9 strictly skipped
      await Reader.goToChapter(4);
      const backCtx = Reader.getRecapContext();
      const backCompCtx = Reader.getCompanionContext();
      const compBackCh8 = await Companion.answerQuestion({ ...backCompCtx, activeChapterIdx: backCompCtx.chapterIdx, query: 'What happened in Chapter 8?' });
      report.push({
        id: 'BACKWARD-JUMP-PRESERVES-VISITED',
        ok: backCtx.visitedChapters.join(',') === '1,5,10' &&
          backCtx.skippedChapters.includes(2) &&
          backCtx.skippedChapters.includes(3) &&
          !backCtx.skippedChapters.includes(5) &&
          compBackCh8.status === 'spoiler_blocked',
        visited: backCtx.visitedChapters,
        skipped: backCtx.skippedChapters,
        ch8Status: compBackCh8.status
      });

      // 3. Reopen book after closing preserves accessedRanges & skippedChapters
      Reader.closeReader();
      await Reader.openBook('RES-FIC-0021');
      const reopenJumpCtx = Reader.getRecapContext();
      report.push({
        id: 'REOPEN-PRESERVES-RANGES',
        ok: reopenJumpCtx.visitedChapters.join(',') === '1,5,10' &&
          reopenJumpCtx.chapters[2].isSkipped === true &&
          Boolean(reopenJumpCtx.lastSession)
      });

      // 4. Legacy progress record (old user save WITHOUT accessedRanges) triggers conservative spoiler-free fallback
      const stLegacy = window.HelixApp.state;
      stLegacy.readingLocations['RES-FIC-0021'] = {
        chapterIdx: 9,
        blockIdx: 0,
        pageIdx: 0,
        pct: 36,
        updatedAt: '2025-05-01T10:00:00.000Z'
      };
      await Reader.openBook('RES-FIC-0021');
      const legacyRecapCtx = Reader.getRecapContext();
      const legacyCompCtx = Reader.getCompanionContext();
      const legacyRecap = await Recap.generateRecap({ ctx: legacyRecapCtx, mode: 'everything', format: 'short' });
      const legacyCompJustine = await Companion.answerQuestion({ ...legacyCompCtx, activeChapterIdx: legacyCompCtx.chapterIdx, query: 'Why was Justine accused?' });
      report.push({
        id: 'LEGACY-CONSERVATIVE-GUARD',
        ok: legacyRecapCtx.isLegacyConservative === true &&
          legacyRecapCtx.skippedChapters.includes(5) &&
          legacyRecap.scopeSummary.includes('Conservative legacy mode') &&
          legacyCompJustine.status === 'spoiler_blocked',
        isLegacy: legacyRecapCtx.isLegacyConservative,
        legacyCompJustine: legacyCompJustine.status
      });

      // 5. Cross-device synchronization merges visited chapter/paragraph intervals across Device A & Device B without dropping either or unlocking skipped chapters
      const deviceA = {
        updatedAt: '2026-12-18T10:00:00.000Z',
        readingLocations: {
          'RES-FIC-0021': {
            chapterIdx: 0,
            blockIdx: 3,
            pct: 4,
            accessedRanges: { '0': '0-3' },
            chapterMaxBlocks: { '0': 3 },
            updatedAt: '2026-12-18T10:00:00.000Z'
          }
        },
        progress: { 'RES-FIC-0021': 4 },
        chapterIndex: { 'RES-FIC-0021': 0 }
      };
      const deviceB = {
        updatedAt: '2026-12-18T12:00:00.000Z',
        readingLocations: {
          'RES-FIC-0021': {
            chapterIdx: 9,
            blockIdx: 2,
            pct: 36,
            accessedRanges: { '0': '4-6', '9': '0-2' },
            chapterMaxBlocks: { '0': 6, '9': 2 },
            updatedAt: '2026-12-18T12:00:00.000Z'
          }
        },
        progress: { 'RES-FIC-0021': 36 },
        chapterIndex: { 'RES-FIC-0021': 9 }
      };
      const mergedSync = window.HelixFirebase.mergeStatesWithConflictResolution(deviceA, deviceB);
      const syncedLoc = mergedSync.readingLocations['RES-FIC-0021'];
      report.push({
        id: 'CROSS-DEVICE-UNION-SYNC',
        ok: syncedLoc.chapterIdx === 9 &&
          syncedLoc.accessedRanges['0'] === '0-6' &&
          syncedLoc.accessedRanges['9'] === '0-2' &&
          syncedLoc.accessedRanges['4'] === undefined,
        syncedRanges: syncedLoc.accessedRanges
      });

      return report;
    });

    const failed = results.filter(r => !r.ok);
    expect(failed, `Failed cases: ${JSON.stringify(failed)}`).toEqual([]);
    expect(results.length).toBeGreaterThanOrEqual(50);
    expect(errors).toEqual([]);
  });

  test('Reader Toolbar Recap Control, Drawer Tabs, Mode/Format Switching, Citations & Mobile 390px Layout', async ({ page }) => {
    test.setTimeout(60000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // Mock Gemini 429 error and ensure x-goog-api-key header + scrubbed error in UI
    let geminiUrlChecked = '';
    await page.route('https://generativelanguage.googleapis.com/**', (route) => {
      geminiUrlChecked = route.request().url();
      return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Quota exceeded AIzaLeakyEcho' } }) });
    });

    await page.evaluate(async () => {
      await window.HelixReader.openBook('RES-FIC-0020');
      await window.HelixReader.goToChapter(3);
    });

    // Click the consolidated Reading Companion button inside #reader-page toolbar -> 'Recap' tab
    const companionBtn = page.locator('#reader-companion-btn');
    await expect(companionBtn).toBeVisible();
    await companionBtn.click();
    await expect(page.locator('#reader-assist-drawer')).toHaveClass(/show/);
    await page.click('#reader-assist-drawer button:has-text("Recap")');
    await expect(page.locator('#helix-reading-recap')).toBeVisible();
    await expect(page.locator('#recap-position-pill')).toContainText('Ch. 4/63');

    // Generate Recap + switch modes & formats
    await page.click('#recap-generate-btn');
    await expect(page.locator('#recap-result-card')).toBeVisible();
    await expect(page.locator('#recap-result-card')).toContainText('Bennet');

    await page.selectOption('#recap-format-select', 'detailed');
    await page.click('[data-recap-mode="characters"]');
    await expect(page.locator('#recap-result-card')).toContainText('Important Characters');

    // Click citation pill -> jumps & highlights paragraph cleanly
    const citeBtn = page.locator('#recap-output-area .companion-cite-btn').first();
    await expect(citeBtn).toBeVisible();
    await citeBtn.click();
    await expect(page.locator('.companion-cited-para')).toHaveCount(1);

    // Test Gemini 429 fallback & key sanitization in Recap UI
    await page.evaluate(() => sessionStorage.setItem('helix_companion_gemini_key_session', 'AIzaPhase3FakeKey999'));
    await page.selectOption('#recap-engine-select', 'gemini_byok');
    await page.click('#recap-generate-btn');
    await expect(page.locator('#recap-result-card .companion-fallback-note')).toContainText('429');
    const noteTxt = await page.locator('#recap-result-card .companion-fallback-note').innerText();
    expect(noteTxt).not.toContain('AIzaLeakyEcho');
    expect(noteTxt).not.toContain('AIzaPhase3FakeKey999');
    expect(geminiUrlChecked).not.toContain('key=');

    // Desktop & Mobile 390px / 375px zero-overflow check
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(desktopOverflow).toBe(false);

    for (const vw of [390, 375]) {
      await page.setViewportSize({ width: vw, height: 844 });
      await page.waitForTimeout(150);
      const mob = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        genBtnVisible: Boolean(document.getElementById('recap-generate-btn')?.getBoundingClientRect().width)
      }));
      expect(mob.overflowX).toBe(false);
      expect(mob.genBtnVisible).toBe(true);
    }

    expect(errors).toEqual([]);
  });
});
