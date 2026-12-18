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

      // ── Suite B: Real Multi-Genre Classics, Long Books, Nonfiction & Position Sync (28 cases) ──
      async function runBookRecap(bookId, chIdx, mode, format, extra = {}) {
        await Reader.openBook(bookId);
        if (chIdx > 0) await Reader.goToChapter(chIdx);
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
      // Switch to paginated mode on Chapter I of Pride and Prejudice (multiple display pages inside one chapter)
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

    // Click the optional quick Recap button right inside #reader-page toolbar
    const recapQuickBtn = page.locator('#reader-recap-quick-btn');
    await expect(recapQuickBtn).toBeVisible();
    await recapQuickBtn.click();

    await expect(page.locator('#reader-assist-drawer')).toHaveClass(/show/);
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
