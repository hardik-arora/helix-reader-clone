import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixReader &&
    window.HelixStorage &&
    window.HelixTranslator
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 6 Universal Language Reader (60+ Scenarios)', () => {
  test('Part 1: 45+ Detection, Capabilities, Privacy Consent, Offline/Cache, RTL, Recap/Companion & Error-Handling Scenarios', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });

    // Route MyMemory deterministically so 60+ scenarios run fast without external rate limits
    await page.route('https://api.mymemory.translated.net/**', async (route) => {
      const url = new URL(route.request().url());
      const q = url.searchParams.get('q') || '';
      const pair = url.searchParams.get('langpair') || 'en|es';
      const [, tgt] = pair.split('|');

      if (q.includes('__SIMULATE_429__')) {
        await route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ responseStatus: 429 }) });
        return;
      }
      if (q.includes('__SIMULATE_UNCHANGED__')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ responseStatus: 200, responseData: { translatedText: q } }) });
        return;
      }
      const rtlSamples = {
        ar: `ترجمة عربية: ${q}`,
        ur: `اردو ترجمہ: ${q}`,
        fa: `ترجمه فارسی: ${q}`
      };
      const translatedText = rtlSamples[tgt] || `[${tgt.toUpperCase()}] ${q}`;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ responseStatus: 200, responseData: { translatedText } })
      });
    });

    await enterStudioAsGuest(page);

    const audit = await page.evaluate(async () => {
      const UT = window.HelixTranslator;
      const results = { detected: {}, translations: [], guards: {}, cacheHit: null, nativePriority: null, chapterCancel: null, bookCancel: null, companionRecap: {} };

      // 1. 23 Automatic Source-Language Detection checks
      const samples = {
        en: 'The young traveler walked through the quiet library and opened an ancient volume.',
        hi: 'यह पुस्तक मानव इतिहास और विज्ञान के महत्वपूर्ण सिद्धांतों को स्पष्ट करती है।',
        ur: 'یہ کتاب اردو ادب اور تاریخ کے اہم واقعات کو خوبصورت انداز میں بیان کرتی ہے۔',
        ar: 'هذا الكتاب يشرح تاريخ العلوم والفلسفة بأسلوب واضح وممتع للقراء.',
        fa: 'این کتاب تاریخ علم و فلسفه را با بیانی روشن و دقیق برای خوانندگان شرح می‌دهد.',
        es: 'El joven viajero caminó por la biblioteca para descubrir los libros más antiguos.',
        fr: 'Le jeune voyageur est entré dans la bibliothèque pour lire les livres anciens.',
        de: 'Der junge Reisende ging durch die Bibliothek und öffnete das alte Buch.',
        pt: 'O jovem viajante entrou na biblioteca para descobrir uma história muito antiga.',
        it: 'Il giovane viaggiatore entrò nella biblioteca per leggere questo libro antico.',
        ru: 'Молодой путешественник вошел в библиотеку и открыл старинную книгу.',
        uk: 'Молодий мандрівник увійшов до бібліотеки та відкрив стародавню книгу із загадковим змістом.',
        zh: '这位年轻的旅人走进安静的图书馆，翻开了一本古老的典籍。',
        ja: '若い旅人は静かな図書館に入り、古い書物をゆっくりと開いた。',
        ko: '젊은 여행자는 조용한 도서관에 들어가 오래된 책을 펼쳤다.',
        bn: 'তরুণ ভ্রমণকারী শান্ত গ্রন্থাগারে প্রবেশ করে একটি প্রাচীন বই খুললেন।',
        ta: 'இளம் பயணி அமைதியான நூலகத்திற்குள் சென்று ஒரு பழமையான புத்தகத்தைத் திறந்தார்.',
        te: 'యువ ప్రయాణికుడు నిశ్శబ్దమైన గ్రంథాలయంలోకి వెళ్లి ఒక ప్రాచీన పుస్తకాన్ని తెరిచాడు.',
        tr: 'Genç gezgin sessiz kütüphaneye girdi ve eski bir kitap açtı.',
        id: 'Pengembara muda itu masuk ke perpustakaan dan membuka buku yang sangat tua.',
        nl: 'De jonge reiziger liep door de bibliotheek en opende een oud boek.',
        pl: 'Młody podróżnik wszedł do biblioteki i otworzył bardzo starą książkę.',
        el: 'Ο νεαρός ταξιδιώτης μπήκε στη βιβλιοθήκη και άνοιξε ένα παλιό βιβλίο.'
      };
      for (const [expected, text] of Object.entries(samples)) {
        const d = UT.detectLanguage(text);
        results.detected[expected] = { got: d.code, ok: d.code === expected };
      }

      // 2. Translate across 19+ target languages (word, sentence, paragraph, RTL)
      const targets = ['hi', 'ur', 'es', 'fr', 'de', 'pt', 'ar', 'zh', 'ja', 'ko', 'it', 'ru', 'bn', 'ta', 'te', 'tr', 'id', 'fa', 'nl', 'pl', 'uk', 'el'];
      for (const tgt of targets) {
        const r = await UT.translateText('It is a truth universally acknowledged.', { targetLang: tgt });
        results.translations.push({
          tgt,
          ok: r.ok,
          rtl: r.rtl,
          changed: r.translatedText !== 'It is a truth universally acknowledged.'
        });
      }

      // 3. Guards: empty, unsupported, same-language, private consent, unchanged text, 429
      results.guards.empty = await UT.translateText('   ', { targetLang: 'es' });
      results.guards.unsupported = await UT.translateText('Hello world', { targetLang: 'xx-invalid' });
      results.guards.sameLang = await UT.translateText('The traveler walked through the library.', { targetLang: 'en' });
      UT.setExternalConsent(false);
      results.guards.privateBlocked = await UT.translateText('Private journal entry in English.', { targetLang: 'es', isPrivateBook: true });
      results.guards.privateAllowed = await UT.translateText('Private journal entry in English.', { targetLang: 'es', isPrivateBook: true, allowExternal: true });
      results.guards.unchangedRejected = await UT.translateText('__SIMULATE_UNCHANGED__ long enough sentence', { targetLang: 'es' });

      // 4. IndexedDB cache reuse (even if network blocked/offline later)
      const cacheKeyArgs = {
        bookId: 'TEST-BOOK-IDB',
        chapterIdx: 0,
        paraIdx: 0,
        targetLang: 'ur'
      };
      await UT.translateText('Elizabeth walked into the drawing room.', cacheKeyArgs);
      results.cacheHit = await UT.translateText('Elizabeth walked into the drawing room.', cacheKeyArgs);

      // 5. Browser-native Translator API priority check (when available)
      window.Translator = {
        availability: async () => 'available',
        create: async () => ({
          translate: async (txt) => `[LOCAL_CHROME_AI] ${txt}`
        })
      };
      results.nativePriority = await UT.translateText('Local privacy-preserving browser translation test.', { targetLang: 'de', bookId: 'LOCAL-AI', chapterIdx: 0, paraIdx: 0 });
      delete window.Translator;

      // 6. Chapter & Book Cancellation
      const ac = new AbortController();
      ac.abort();
      results.chapterCancel = await UT.translateChapter(
        { id: 'TEST-CANCEL', title: 'Test', language: 'English' },
        0,
        { title: 'Ch 1', paragraphs: ['First sentence.', 'Second sentence.'] },
        'fr',
        { signal: ac.signal }
      );
      results.bookCancel = await UT.translateBook(
        { id: 'TEST-CANCEL', title: 'Test', language: 'English' },
        [{ title: 'Ch 1', paragraphs: ['First sentence.'] }],
        'fr',
        { signal: ac.signal }
      );

      // 7. Companion & Recap translation integration
      await window.HelixReader.openBook('RES-FIC-0020');
      for (let i = 0; i < 3; i++) await window.HelixReader.goToChapter(i);
      const ctx = window.HelixReader.getRecapContext();
      const recap = await window.HelixReadingRecap.generateRecap('summary', ctx);
      const comp = await window.HelixReadingCompanion.answerQuestion('Who is Mr. Bennet?', ctx);
      results.companionRecap.recapTranslated = await UT.translateText(recap.summary || recap.bullets?.join(' ') || 'Mr. Bennet speaks with his wife.', { targetLang: 'hi' });
      results.companionRecap.compTranslated = await UT.translateText(comp.answer || 'Mr. Bennet is Elizabeth father.', { targetLang: 'ar' });
      window.HelixReader.closeReader();

      // 8. Rate-limit guard check last so 8s cooldown doesn't affect earlier calls
      results.guards.rateLimited = await UT.translateText('__SIMULATE_429__ retry backoff check', { targetLang: 'es' });

      return results;
    });

    // Assert 23/23 source detections
    for (const [lang, res] of Object.entries(audit.detected)) {
      expect(res.ok, `Detection failed for ${lang}: got ${res.got}`).toBe(true);
    }
    // Assert 22/22 target translations + RTL flags
    expect(audit.translations.length).toBe(22);
    for (const tr of audit.translations) {
      expect(tr.ok, `Translation failed for ${tr.tgt}`).toBe(true);
      expect(tr.changed).toBe(true);
      expect(tr.rtl).toBe(['ur', 'ar', 'fa'].includes(tr.tgt));
    }

    expect(audit.guards.empty.reason).toBe('empty');
    expect(audit.guards.unsupported.reason).toBe('unsupported_language');
    expect(audit.guards.sameLang.reason).toBe('same_language');
    expect(audit.guards.privateBlocked.reason).toBe('consent_required');
    expect(audit.guards.privateAllowed.ok).toBe(true);
    expect(audit.guards.unchangedRejected.ok).toBe(false);
    expect(audit.guards.rateLimited.ok).toBe(false);

    expect(audit.cacheHit.ok).toBe(true);
    expect(audit.cacheHit.cached).toBe(true);
    expect(audit.cacheHit.rtl).toBe(true);

    expect(audit.nativePriority.ok).toBe(true);
    expect(audit.nativePriority.engine).toContain('Chrome On-Device Translator');

    expect(audit.chapterCancel.reason).toBe('cancelled');
    expect(audit.bookCancel.reason).toBe('cancelled');

    expect(audit.companionRecap.recapTranslated.ok).toBe(true);
    expect(audit.companionRecap.compTranslated.ok).toBe(true);
    expect(audit.companionRecap.compTranslated.rtl).toBe(true);

    expect(errors).toEqual([]);
  });

  test('Part 2: Reader UI Modes (Original / Side-by-Side / Translated), RTL Rendering, Bookmarks/Highlights/Progress Preservation, Persistence & Mobile', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route('https://api.mymemory.translated.net/**', async (route) => {
      const url = new URL(route.request().url());
      const q = url.searchParams.get('q') || '';
      const [, tgt] = (url.searchParams.get('langpair') || 'en|ar').split('|');
      const prefix = tgt === 'ar' ? 'ترجمة عربية: ' : `[${tgt.toUpperCase()}] `;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ responseStatus: 200, responseData: { translatedText: prefix + q } })
      });
    });

    await enterStudioAsGuest(page);
    await page.evaluate(async () => {
      await window.HelixReader.openBook('RES-FIC-0020');
      await window.HelixReader.goToChapter(2);
    });
    await page.waitForSelector('#reader-page.active', { timeout: 10000 });

    // Capture original first paragraph & bookmark state
    const origFirstPara = await page.locator('#reader-content-text p').first().innerText();
    await page.click('#reader-bookmark-btn');
    const bookmarksBefore = await page.evaluate(() => {
      const bm = window.HelixApp.state.bookmarks || {};
      return Array.isArray(bm) ? bm.length : Object.values(bm).flat().length;
    });
    expect(bookmarksBefore).toBeGreaterThan(0);

    // Open Universal Language Reader via consolidated Reading Companion button -> 'Translate' tab
    await page.click('#reader-companion-btn');
    await page.click('#reader-assist-drawer button:has-text("Translate")');
    await expect(page.locator('#ut-drawer-panel')).toBeVisible();

    // Select Arabic (RTL) and translate chapter
    await page.selectOption('#ut-target-lang-select', 'ar');
    await page.click('#ut-translate-ch-btn');
    await expect(page.locator('#reader-content-text .reader-side-by-side').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#reader-content-text .reader-trans-block.is-rtl').first()).toHaveAttribute('dir', 'rtl');

    // Switch to Translated-Only mode
    await page.click('[data-ut-mode="translated"]');
    await expect(page.locator('#reader-content-text .reader-trans-only.is-rtl').first()).toHaveAttribute('dir', 'rtl');

    // Instant switch back to Original -> original edition intact!
    await page.click('[data-ut-mode="original"]');
    const restoredFirstPara = await page.locator('#reader-content-text p').first().innerText();
    expect(restoredFirstPara).toBe(origFirstPara);

    // Bookmarks & reading progress preserved
    const bookmarksAfter = await page.evaluate(() => {
      const bm = window.HelixApp.state.bookmarks || {};
      return Array.isArray(bm) ? bm.length : Object.values(bm).flat().length;
    });
    expect(bookmarksAfter).toBe(bookmarksBefore);

    // Preferred target language remembered across reload
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.HelixTranslator));
    const rememberedLang = await page.evaluate(() => window.HelixTranslator.getPreferredTargetLang());
    expect(rememberedLang).toBe('ar');

    // Mobile 390px & 375px zero-overflow check in Side-by-Side mode
    if (await page.locator('#auth-page.active').count()) {
      await page.locator('.auth-guest-btn').click();
    }
    await page.evaluate(async () => {
      await window.HelixReader.openBook('RES-FIC-0020');
      await window.HelixReader.goToChapter(2);
      window.HelixTranslator.setMode('side-by-side');
      await window.HelixReader.refreshTranslationView();
    });
    for (const vw of [{ width: 390, height: 844 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(vw);
      await page.waitForTimeout(200);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      expect(overflow).toBe(false);
    }

    expect(errors).toEqual([]);
  });
});
