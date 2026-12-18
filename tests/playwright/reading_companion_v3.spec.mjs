import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixReader &&
    window.HelixReadingCompanion
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 2 AI Reading Companion Verification (55+ Cases)', () => {
  test('55+ Grounded Questions Across Genres, Depth Levels, Citations, Spoiler Lock, Multilingual & Failure Recovery', async ({ page }) => {
    test.setTimeout(150000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    const results = await page.evaluate(async () => {
      const Companion = window.HelixReadingCompanion;
      const Reader = window.HelixReader;
      const report = [];

      async function askInOpenReader(bookId, chapterIdx, spec) {
        await Reader.openBook(bookId);
        const st = window.HelixApp.state;
        if (!st.readingLocations[bookId]) st.readingLocations[bookId] = {};
        if (!st.readingLocations[bookId].accessedRanges) st.readingLocations[bookId].accessedRanges = {};
        for (let c = 0; c <= chapterIdx; c++) {
          if (c > 0) await Reader.goToChapter(c);
          const curCh = Reader.getCompanionContext().chapters[c];
          if (curCh && curCh.totalCount > 0) {
            st.readingLocations[bookId].accessedRanges[String(c)] = `0-${curCh.totalCount - 1}`;
          }
        }
        window.scrollTo(0, 0);
        const ctx = Reader.getCompanionContext();
        const res = await Companion.answerQuestion({
          ...ctx,
          activeChapterIdx: ctx.chapterIdx,
          query: spec.query,
          mode: spec.mode || 'auto',
          level: spec.level || 'intermediate',
          language: spec.language || 'en',
          engine: spec.engine || 'grounded',
          selectionText: spec.selectionText || ''
        });
        return { ctx, res };
      }

      // 1. Fiction: Pride and Prejudice (RES-FIC-0020) — 10 queries
      const fictionCases = [
        { id: 'FIC-01', book: 'RES-FIC-0020', ch: 2, query: 'What is universally acknowledged about a single man in possession of a good fortune?', expectStatus: 'ok', expectSubstr: 'wife' },
        { id: 'FIC-02', book: 'RES-FIC-0020', ch: 2, mode: 'simplify_sentence', level: 'beginner', query: 'Explain the opening sentence in simple words.', expectStatus: 'ok', expectSubstr: '1.' },
        { id: 'FIC-03', book: 'RES-FIC-0020', ch: 2, mode: 'literary_devices', level: 'advanced', query: 'Identify irony and literary devices in Chapter 1.', expectStatus: 'ok', expectSubstr: 'Irony' },
        { id: 'FIC-04', book: 'RES-FIC-0020', ch: 2, mode: 'historical_cultural', query: 'Explain the social rules around estates and marriage.', expectStatus: 'ok', expectSubstr: 'English' },
        { id: 'FIC-05', book: 'RES-FIC-0020', ch: 3, mode: 'character_motivation', query: 'Why did Mr. Bennet visit Mr. Bingley early?', expectStatus: 'ok', expectSubstr: 'Bennet' },
        { id: 'FIC-06', book: 'RES-FIC-0020', ch: 3, mode: 'word_meaning', query: 'What does fortune mean in this passage?', expectStatus: 'ok', expectSubstr: 'fortune' },
        { id: 'FIC-07', book: 'RES-FIC-0020', ch: 2, mode: 'explain_paragraph', level: 'beginner', selectionText: 'My dear Mr. Bennet, said his lady to him one day, have you heard that Netherfield Park is let at last?', query: 'Explain this selected paragraph.', expectStatus: 'ok', expectSubstr: 'Netherfield' },
        { id: 'FIC-08', book: 'RES-FIC-0020', ch: 2, language: 'es', query: 'Explain Mrs. Bennet reaction to Netherfield.', expectStatus: 'ok', expectSubstr: 'capítulos 1–3' },
        { id: 'FIC-09', book: 'RES-FIC-0020', ch: 2, language: 'fr', query: 'Why does Mrs. Bennet care about Netherfield?', expectStatus: 'ok', expectSubstr: 'chapitres 1–3' },
        { id: 'FIC-10', book: 'RES-FIC-0020', ch: 2, query: 'Why did Voldemort attack Netherfield Park?', expectStatus: 'insufficient', expectSubstr: 'Insufficient' }
      ];

      // 2. Gothic Literature & Spoiler Progression: Frankenstein (RES-FIC-0021) — 10 queries
      const frankensteinCases = [
        { id: 'LIT-01', book: 'RES-FIC-0021', ch: 0, query: 'Who is Letter 1 addressed to and where was it sent from?', expectStatus: 'ok', expectSubstr: 'Saville' },
        { id: 'LIT-02', book: 'RES-FIC-0021', ch: 0, mode: 'historical_cultural', query: 'What historical ideas about expedition or natural philosophy shape this letter?', expectStatus: 'ok', expectSubstr: 'Chapters 1–1' },
        { id: 'LIT-03', book: 'RES-FIC-0021', ch: 0, query: 'Who is Clerval?', expectStatus: 'spoiler_blocked', expectSubstr: 'Chapter 1' },
        { id: 'LIT-04', book: 'RES-FIC-0021', ch: 0, query: 'What happens at Ingolstadt?', expectStatus: 'spoiler_blocked', expectSubstr: 'Chapter 1' },
        { id: 'LIT-05', book: 'RES-FIC-0021', ch: 0, query: 'Why was Justine accused?', expectStatus: 'spoiler_blocked', expectSubstr: 'Chapter 1' },
        { id: 'LIT-06', book: 'RES-FIC-0021', ch: 0, query: 'What happens in Chapter 15?', expectStatus: 'spoiler_blocked', expectSubstr: 'Chapter 15' },
        { id: 'LIT-07', book: 'RES-FIC-0021', ch: 0, query: 'How does the book end?', expectStatus: 'spoiler_blocked', expectSubstr: 'Chapter 1' },
        // Unlock through Chapter 10 (idx 9 -> after Ingolstadt & Clerval & Justine appear, before Safie idx 16)
        { id: 'LIT-08', book: 'RES-FIC-0021', ch: 9, query: 'What happens with Ingolstadt and Victor studies?', expectStatus: 'ok', expectSubstr: 'Ingolstadt' },
        { id: 'LIT-09', book: 'RES-FIC-0021', ch: 9, query: 'Who is Justine now that I read through Chapter 10?', expectStatus: 'ok', expectSubstr: 'Justine' },
        { id: 'LIT-10', book: 'RES-FIC-0021', ch: 9, query: 'Who is Safie in this story?', expectStatus: 'spoiler_blocked', expectSubstr: 'Chapter 10' }
      ];

      // 3. Mystery & Detective: Sherlock Holmes (RES-MYS-0041) — 6 queries
      const mysteryCases = [
        { id: 'MYS-01', book: 'RES-MYS-0041', ch: 1, query: 'How does Sherlock Holmes view Irene Adler in A Scandal in Bohemia?', expectStatus: 'ok', expectSubstr: 'woman' },
        { id: 'MYS-02', book: 'RES-MYS-0041', ch: 1, mode: 'historical_cultural', query: 'What Victorian London details appear here?', expectStatus: 'ok', expectSubstr: 'Victorian' },
        { id: 'MYS-03', book: 'RES-MYS-0041', ch: 1, mode: 'character_motivation', query: 'Why does Holmes stay reserved toward emotion?', expectStatus: 'ok', expectSubstr: 'Holmes' },
        { id: 'MYS-04', book: 'RES-MYS-0041', ch: 2, query: 'Explain The Red-Headed League opening.', expectStatus: 'ok', expectSubstr: 'Holmes' },
        { id: 'MYS-05', book: 'RES-MYS-0041', ch: 1, query: 'Why did Sherlock Holmes use an iPhone GPS tracker?', expectStatus: 'insufficient', expectSubstr: 'Insufficient' },
        { id: 'MYS-06', book: 'RES-MYS-0041', ch: 1, language: 'de', query: 'Explain Sherlock Holmes view.', expectStatus: 'ok', expectSubstr: 'Kapitel 1–2' }
      ];

      // 4. Science & Technical: Origin of Species (RES-SCI-0002) & Time Machine (RES-SCI-0056) — 10 queries
      const scienceCases = [
        { id: 'SCI-01', book: 'RES-SCI-0002', ch: 1, mode: 'academic_technical', level: 'beginner', query: 'Explain variation and struggle for existence in simple terms.', expectStatus: 'ok', expectSubstr: 'Plain technical takeaway' },
        { id: 'SCI-02', book: 'RES-SCI-0002', ch: 1, mode: 'academic_technical', level: 'advanced', query: 'Break down the scientific argument on natural selection.', expectStatus: 'ok', expectSubstr: 'Analytical structure' },
        { id: 'SCI-03', book: 'RES-SCI-0002', ch: 1, mode: 'historical_cultural', query: 'Explain the 19th-century scientific context of natural selection.', expectStatus: 'ok', expectSubstr: 'Natural History' },
        { id: 'SCI-04', book: 'RES-SCI-0002', ch: 2, query: 'How does Darwin discuss variation under domestication?', expectStatus: 'ok', expectSubstr: 'variation' },
        { id: 'SCI-05', book: 'RES-SCI-0002', ch: 2, mode: 'word_meaning', query: 'What does hypothesis or variety mean in this chapter?', expectStatus: 'ok', expectSubstr: 'Chapters 1–3' },
        { id: 'SCI-06', book: 'RES-SCI-0002', ch: 1, query: 'Does Darwin describe CRISPR gene editing plasmids?', expectStatus: 'insufficient', expectSubstr: 'Insufficient' },
        { id: 'SCI-07', book: 'RES-SCI-0056', ch: 1, mode: 'academic_technical', query: 'What argument does the Time Traveller make about the fourth dimension?', expectStatus: 'ok', expectSubstr: 'dimension' },
        { id: 'SCI-08', book: 'RES-SCI-0056', ch: 1, query: 'Who is Weena?', expectStatus: 'spoiler_blocked', expectSubstr: 'Chapter 2' },
        { id: 'SCI-09', book: 'RES-SCI-0056', ch: 6, query: 'Who are the Eloi and Weena?', expectStatus: 'ok', expectSubstr: 'Eloi' },
        { id: 'SCI-10', book: 'RES-SCI-0056', ch: 1, language: 'hi', query: 'Explain the fourth dimension discussion.', expectStatus: 'ok', expectSubstr: 'अध्याय 1–2' }
      ];

      // 5. Philosophy: Meditations (RES-PHI-0013), The Republic (RES-PHI-0012), The Prince (RES-PHI-0016) — 10 queries
      const philosophyCases = [
        { id: 'PHI-01', book: 'RES-PHI-0013', ch: 1, query: 'What virtues did Marcus Aurelius learn from his grandfather Verus and mother?', expectStatus: 'ok', expectSubstr: 'anger' },
        { id: 'PHI-02', book: 'RES-PHI-0013', ch: 1, mode: 'historical_cultural', query: 'Explain the Roman Stoic philosophy context.', expectStatus: 'ok', expectSubstr: 'Stoic' },
        { id: 'PHI-03', book: 'RES-PHI-0013', ch: 1, mode: 'word_meaning', query: 'What does temperance or passion mean here?', expectStatus: 'ok', expectSubstr: 'pass' },
        { id: 'PHI-04', book: 'RES-PHI-0013', ch: 1, level: 'beginner', mode: 'simplify_sentence', selectionText: 'Of my mother I have learned to be religious, and bountiful; and to forbear, not only to do, but to intend any evil; to content myself with a spare diet, and to fly all such excess as is incidental to great wealth.', query: 'Simplify this sentence.', expectStatus: 'ok', expectSubstr: '1.' },
        { id: 'PHI-05', book: 'RES-PHI-0012', ch: 1, mode: 'academic_technical', query: 'What Greek scene and themes open Book I of The Republic?', expectStatus: 'ok', expectSubstr: 'Plato' },
        { id: 'PHI-06', book: 'RES-PHI-0012', ch: 1, mode: 'historical_cultural', query: 'Explain Socrates and Athenian philosophy context.', expectStatus: 'ok', expectSubstr: 'Athenian' },
        { id: 'PHI-07', book: 'RES-PHI-0016', ch: 1, query: 'What does Machiavelli argue about principalities?', expectStatus: 'ok', expectSubstr: 'princip' },
        { id: 'PHI-08', book: 'RES-PHI-0016', ch: 1, mode: 'historical_cultural', query: 'What Renaissance political context matters in The Prince?', expectStatus: 'ok', expectSubstr: 'Renaissance' },
        { id: 'PHI-09', book: 'RES-PHI-0016', ch: 1, language: 'it', query: 'Explain Machiavelli on principalities.', expectStatus: 'ok', expectSubstr: 'capitoli 1–2' },
        { id: 'PHI-10', book: 'RES-PHI-0013', ch: 1, query: 'What did Marcus Aurelius write about Python microservices?', expectStatus: 'insufficient', expectSubstr: 'Insufficient' }
      ];

      // 6. Academic Economics & Epic Literature: Wealth of Nations (RES-PHI-0031), The Odyssey (RES-FIC-0035) + Literature Vocabulary — 10 queries
      const academicLitCases = [
        { id: 'ACA-01', book: 'RES-PHI-0031', ch: 0, mode: 'academic_technical', level: 'intermediate', query: 'Explain the division of labour argument.', expectStatus: 'ok', expectSubstr: 'labour' },
        { id: 'ACA-02', book: 'RES-PHI-0031', ch: 0, mode: 'historical_cultural', query: 'Explain the Enlightenment economic context of the division of labour.', expectStatus: 'ok', expectSubstr: 'Political Economy' },
        { id: 'ACA-03', book: 'RES-PHI-0031', ch: 0, mode: 'word_meaning', selectionText: 'countenance disdain sanguine', query: 'Define the archaic word disdain.', expectStatus: 'ok', expectSubstr: 'unworthy of respect' },
        { id: 'ACA-04', book: 'RES-PHI-0031', ch: 0, language: 'pt', query: 'Explain productive powers of labour.', expectStatus: 'ok', expectSubstr: 'capítulos 1–1' },
        { id: 'ACA-05', book: 'RES-PHI-0031', ch: 0, query: 'Explain cryptocurrency blockchain mining in Book I.', expectStatus: 'insufficient', expectSubstr: 'Insufficient' },
        { id: 'ACA-06', book: 'RES-FIC-0035', ch: 3, query: 'Who does the poet invoke at the opening of The Odyssey?', expectStatus: 'ok', expectSubstr: 'Muse' },
        { id: 'ACA-07', book: 'RES-FIC-0035', ch: 3, mode: 'literary_devices', query: 'Identify epic literary devices and themes here.', expectStatus: 'ok', expectSubstr: 'Chapters 1–4' },
        { id: 'ACA-08', book: 'RES-FIC-0035', ch: 3, mode: 'historical_cultural', query: 'Explain ancient Greek hospitality and Homeric context.', expectStatus: 'ok', expectSubstr: 'Homeric' },
        { id: 'ACA-09', book: 'RES-PHI-0037', ch: 1, query: 'What does Sun Tzu state about spies or warfare?', expectStatus: 'ok', expectSubstr: 'Chapters 1–2' },
        { id: 'ACA-10', book: 'RES-FIC-0059', ch: 1, mode: 'character_motivation', query: 'Explain the young man mental state in Crime and Punishment Chapter 1.', expectStatus: 'ok', expectSubstr: 'Chapters 1–2' }
      ];

      const allCases = [
        ...fictionCases,
        ...frankensteinCases,
        ...mysteryCases,
        ...scienceCases,
        ...philosophyCases,
        ...academicLitCases
      ];

      for (const tc of allCases) {
        const { res } = await askInOpenReader(tc.book, tc.ch, tc);
        const hay = `${res.headline}\n${res.body}\n${(res.bullets || []).join('\n')}\n${res.spoilerScope}\n${(res.citations || []).map(c => c.quote).join('\n')}`.toLowerCase();
        const statusOk = res.status === tc.expectStatus;
        const substrOk = !tc.expectSubstr || hay.includes(tc.expectSubstr.toLowerCase());
        const citeOk = tc.expectStatus !== 'ok' || (Array.isArray(res.citations) && res.citations.length >= 1 && res.citations.every(c => c.chapterIdx <= tc.ch));
        report.push({
          id: tc.id,
          ok: statusOk && substrOk && citeOk,
          status: res.status,
          expectStatus: tc.expectStatus,
          citationsCount: (res.citations || []).length,
          maxCitedChIdx: Math.max(-1, ...(res.citations || []).map(c => c.chapterIdx)),
          substrOk
        });
      }

      // 7. Extra Verifications: Depth distinction + AI Fallback + Private Custom Book Isolation
      await Reader.openBook('RES-FIC-0020');
      await Reader.goToChapter(2);
      const baseCtx = Reader.getCompanionContext();
      const begRes = await Companion.answerQuestion({ ...baseCtx, activeChapterIdx: baseCtx.chapterIdx, level: 'beginner', query: 'Why does Mrs. Bennet want Mr. Bennet to visit Bingley?' });
      const advRes = await Companion.answerQuestion({ ...baseCtx, activeChapterIdx: baseCtx.chapterIdx, level: 'advanced', query: 'Why does Mrs. Bennet want Mr. Bennet to visit Bingley?' });
      report.push({
        id: 'EXT-LEVELS',
        ok: begRes.status === 'ok' && advRes.status === 'ok' && begRes.headline !== advRes.headline && begRes.body !== advRes.body,
        begHeadline: begRes.headline,
        advHeadline: advRes.headline
      });

      // Chrome On-Device AI fallback (not present in headless Chromium)
      const chromeFailRes = await Companion.answerQuestion({ ...baseCtx, activeChapterIdx: baseCtx.chapterIdx, engine: 'chrome_ai', query: 'Summarize Mr. Bennet response.' });
      report.push({
        id: 'EXT-CHROME-AI-FALLBACK',
        ok: chromeFailRes.status === 'ok' && chromeFailRes.engine === 'grounded' && /unavailable/i.test(chromeFailRes.fallbackNotice || ''),
        engineLabel: chromeFailRes.engineLabel
      });

      // Gemini BYOK without key -> graceful fallback
      const geminiNoKeyRes = await Companion.answerQuestion({ ...baseCtx, activeChapterIdx: baseCtx.chapterIdx, engine: 'gemini_byok', query: 'Summarize Mr. Bennet response.' });
      report.push({
        id: 'EXT-GEMINI-NOKEY-FALLBACK',
        ok: geminiNoKeyRes.status === 'ok' && geminiNoKeyRes.engine === 'grounded' && /No Gemini/i.test(geminiNoKeyRes.fallbackNotice || ''),
        engineLabel: geminiNoKeyRes.engineLabel
      });

      // Private custom book fence against external Gemini transmission
      const privateRes = await Companion.answerQuestion({
        book: { id: 'PRIV-001', title: 'Private Journal Manuscript', author: 'User', isCustom: true },
        chapters: [{ title: 'Private Ch 1', paragraphs: ['This confidential manuscript describes an internal prototype experiment conducted in the laboratory.'] }],
        activeChapterIdx: 0,
        engine: 'gemini_byok',
        query: 'Explain this confidential manuscript.'
      });
      report.push({
        id: 'EXT-PRIVATE-FENCE',
        ok: privateRes.status === 'ok' && privateRes.engine === 'grounded' && /private imported books are blocked/i.test(privateRes.fallbackNotice || ''),
        engineLabel: privateRes.engineLabel
      });

      // Empty PDF / non-extractable text guard
      const pdfEmptyRes = await Companion.answerQuestion({
        book: { id: 'PDF-001', title: 'Scanned Document', author: 'Author', isCustom: true },
        chapters: [{ title: 'Page 1', paragraphs: [] }],
        activeChapterIdx: 0,
        query: 'What is in chapter 1?'
      });
      report.push({
        id: 'EXT-EMPTY-TEXT-GUARD',
        ok: pdfEmptyRes.status === 'insufficient',
        status: pdfEmptyRes.status
      });

      return report;
    });

    const failed = results.filter((r) => !r.ok);
    expect(failed, `Failed cases: ${JSON.stringify(failed)}`).toEqual([]);
    expect(results.length).toBeGreaterThanOrEqual(55);
    expect(errors).toEqual([]);
  });

  test('UI Drawer Interaction, Selection Toolbar "Explain", Clickable Citations & Responsive Desktop/Mobile Layout', async ({ page }) => {
    test.setTimeout(60000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    let capturedGeminiReq = null;
    // Mock Gemini 429 error to test browser-level API failure graceful handling
    await page.route('https://generativelanguage.googleapis.com/**', (route) => {
      capturedGeminiReq = {
        url: route.request().url(),
        hasHeaderKey: Boolean(route.request().headers()['x-goog-api-key'])
      };
      return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Quota exceeded in test' } }) });
    });

    await page.evaluate(async () => {
      await window.HelixReader.openBook('RES-FIC-0020');
      await window.HelixReader.goToChapter(2);
    });

    // Open Study Companion -> switch to AI Companion tab cleanly without breaking default Summary tab
    await page.click('#reader-page button[aria-label="Open Study Companion"]');
    await expect(page.locator('#reader-assist-drawer')).toHaveClass(/show/);
    await expect(page.locator('#reader-assist-body')).toContainText('Does Not Replace Original Text');
    await page.click('#reader-assist-body button:has-text("AI Companion")');
    await expect(page.locator('#helix-reading-companion')).toBeVisible();
    await expect(page.locator('#companion-spoiler-pill')).toContainText('Ch. 3 / 63');

    // Submit a real question via UI
    await page.fill('#companion-question-input', 'What does Mrs. Bennet say about Netherfield Park?');
    await page.click('#companion-submit-btn');
    await expect(page.locator('#companion-thread .companion-msg')).toHaveCount(1);
    await expect(page.locator('#companion-thread')).toContainText('Netherfield');

    // Verify clickable citation badge highlights & scrolls paragraph
    const citeBtn = page.locator('#companion-thread .companion-cite-btn').first();
    await expect(citeBtn).toBeVisible();
    await citeBtn.click();
    await expect(page.locator('.companion-cited-para')).toHaveCount(1);

    // Test "Explain" button on #text-highlight-toolbar triggers Companion with selection chip
    await page.evaluate(() => {
      window.HelixReader.toggleDrawer('reader-assist-drawer');
      const p = document.querySelector('#reader-content-text p[data-block-idx="0"]');
      if (p) {
        const range = document.createRange();
        range.selectNodeContents(p);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        window.HelixReader.handleSelection();
      }
    });
    const explainToolbarBtn = page.locator('#text-highlight-toolbar button:has-text("Explain")');
    await expect(explainToolbarBtn).toBeVisible();
    await explainToolbarBtn.click();
    await expect(page.locator('#companion-selection-chip')).toBeVisible();

    // Test Gemini BYOK 429 failure recovery in UI (session key stays out of localStorage)
    await page.click('#companion-setup-toggle-btn');
    await page.fill('#companion-gemini-key-input', 'AIzaTestFakeSessionKey123456');
    await page.click('#companion-save-key-btn');
    await page.selectOption('#companion-engine-select', 'gemini_byok');
    await page.fill('#companion-question-input', 'Why does Mrs. Bennet want Mr. Bennet to call on Bingley?');
    await page.click('#companion-submit-btn');
    await expect(page.locator('#companion-thread .companion-fallback-note').first()).toContainText('429');
    await expect(page.locator('#companion-thread .companion-engine-badge').first()).toContainText('AI Fallback');

    const securityAudit = await page.evaluate(() => {
      const ls = JSON.stringify(window.localStorage);
      const domVal = document.getElementById('companion-gemini-key-input')?.getAttribute('value') || '';
      const telem = window.HelixTelemetry?.getEvents ? JSON.stringify(window.HelixTelemetry.getEvents()) : '';
      return {
        localStorageLeak: ls.includes('AIzaTestFakeSessionKey'),
        domAttrLeak: domVal.includes('AIzaTestFakeSessionKey'),
        telemetryLeak: telem.includes('AIzaTestFakeSessionKey') || telem.includes('Netherfield') || telem.includes('Bingley')
      };
    });
    expect(capturedGeminiReq).not.toBeNull();
    expect(capturedGeminiReq.url.includes('AIza')).toBe(false);
    expect(capturedGeminiReq.url.includes('key=')).toBe(false);
    expect(capturedGeminiReq.hasHeaderKey).toBe(true);
    expect(securityAudit.localStorageLeak).toBe(false);
    expect(securityAudit.domAttrLeak).toBe(false);
    expect(securityAudit.telemetryLeak).toBe(false);

    // Desktop geometry: companion drawer does not overflow viewport horizontally
    const desktopMetrics = await page.evaluate(() => {
      const dr = document.getElementById('reader-assist-drawer')?.getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        drawerWidth: dr ? Math.round(dr.width) : 0,
        innerWidth: window.innerWidth
      };
    });
    expect(desktopMetrics.overflowX).toBe(false);
    expect(desktopMetrics.drawerWidth).toBeGreaterThan(330);
    expect(desktopMetrics.drawerWidth).toBeLessThanOrEqual(420);

    // Mobile 390x844 check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const mobileMetrics = await page.evaluate(() => {
      const dr = document.getElementById('reader-assist-drawer')?.getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        drawerWidth: dr ? Math.round(dr.width) : 0,
        submitVisible: Boolean(document.getElementById('companion-submit-btn')?.getBoundingClientRect().width)
      };
    });
    expect(mobileMetrics.overflowX).toBe(false);
    expect(mobileMetrics.drawerWidth).toBeLessThanOrEqual(390);
    expect(mobileMetrics.submitVisible).toBe(true);
    expect(errors).toEqual([]);
  });
});
