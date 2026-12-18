import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const APP_URL = 'http://127.0.0.1:4173/helix-reader-clone/';

const QUERIES_112 = [
  // 5 Required User Example Natural-Language Queries
  { category: 'example_nl', q: 'A novel about a man stranded on an island', expectPattern: /robinson crusoe|treasure island|island|castaway|shipwreck/i, remoteCheck: true },
  { category: 'example_nl', q: 'Books about developing self-discipline', expectPattern: /meditations|habits|discipline|stoic|walden|self/i, remoteCheck: true },
  { category: 'example_nl', q: 'A detective investigating a mysterious murder', expectPattern: /sherlock holmes|moonstone|crime and punishment|detective|murder|mystery/i, remoteCheck: true },
  { category: 'example_nl', q: 'Beginner-friendly books about artificial intelligence', expectPattern: /artificial intelligence|machine learning|neural|computer|intelligence|algorithm/i, remoteCheck: true },
  { category: 'example_nl', q: 'A story about a girl who falls into a magical world', expectPattern: /alice|wonderland|wizard|magic|fantasy|fairy/i, remoteCheck: true },

  // Remembered Plot Details & Descriptions (25)
  { category: 'plot_memory', q: 'scientist creates living creature in laboratory tragedy', expectPattern: /frankenstein/i },
  { category: 'plot_memory', q: 'man wrongly imprisoned escapes from island fortress for revenge', expectPattern: /monte cristo/i },
  { category: 'plot_memory', q: 'captain obsessed with hunting a giant white whale at sea', expectPattern: /moby[- ]dick/i },
  { category: 'plot_memory', q: 'young man whose painted portrait grows old and corrupt', expectPattern: /dorian gray/i },
  { category: 'plot_memory', q: 'transylvanian nobleman vampire moves to london', expectPattern: /dracula/i },
  { category: 'plot_memory', q: 'renaissance treatise on how a ruler maintains political power', expectPattern: /the prince|machiavelli/i },
  { category: 'plot_memory', q: 'greek warrior trying to return home after trojan war', expectPattern: /odyssey/i },
  { category: 'plot_memory', q: 'spanish gentleman who tilts at windmills thinking they are giants', expectPattern: /quixote/i },
  { category: 'plot_memory', q: 'orphan boy pip receives mysterious fortune in victorian london', expectPattern: /great expectations/i },
  { category: 'plot_memory', q: 'orphaned governess falls in love with mr rochester at thornfield', expectPattern: /jane eyre/i },
  { category: 'plot_memory', q: 'ghost of murdered king demands revenge from prince of denmark', expectPattern: /hamlet/i },
  { category: 'plot_memory', q: 'four march sisters growing up during the american civil war', expectPattern: /little women/i },
  { category: 'plot_memory', q: 'student commits murder and struggles with guilt in st petersburg', expectPattern: /crime and punishment/i },
  { category: 'plot_memory', q: 'boy raised by wolves and bear in the indian jungle', expectPattern: /jungle book/i },
  { category: 'plot_memory', q: 'two sisters pride social standing and first impressions in regency england', expectPattern: /pride and prejudice/i },
  { category: 'plot_memory', q: 'man builds small cabin by a pond for simple living in nature', expectPattern: /walden/i },
  { category: 'plot_memory', q: 'ancient military treatise on strategy tactics and victory without fighting', expectPattern: /art of war/i },
  { category: 'plot_memory', q: 'scientist invents machine to travel far into the distant future', expectPattern: /time machine/i },
  { category: 'plot_memory', q: 'martian aliens invade england with tripods and heat rays', expectPattern: /war of the worlds/i },
  { category: 'plot_memory', q: 'woman confined to room becomes obsessed with pattern on wall', expectPattern: /yellow wallpaper/i },
  { category: 'plot_memory', q: 'true autobiography of escaping american slavery to freedom', expectPattern: /frederick douglass/i },
  { category: 'plot_memory', q: 'naturalist sails aboard hms beagle and explains evolution by natural selection', expectPattern: /origin of species/i },
  { category: 'plot_memory', q: 'physicist explains big bang black holes and cosmology for general readers', expectPattern: /brief history of time/i },
  { category: 'plot_memory', q: 'how capitalism division of labor and free markets create national wealth', expectPattern: /wealth of nations/i },
  { category: 'plot_memory', q: 'socratic dialogues on justice the cave and the ideal state', expectPattern: /republic/i },

  // Characters, Themes, Genres & Keywords (22)
  { category: 'character_theme', q: 'Elizabeth Bennet and Fitzwilliam Darcy', expectPattern: /pride and prejudice/i },
  { category: 'character_theme', q: 'Sherlock Holmes Baker Street Watson', expectPattern: /sherlock holmes/i },
  { category: 'character_theme', q: 'Long John Silver Jim Hawkins pirate', expectPattern: /treasure island/i },
  { category: 'character_theme', q: 'Heathcliff Catherine Earnshaw moors obsession', expectPattern: /wuthering heights/i },
  { category: 'character_theme', q: 'Rodion Raskolnikov morality conscience', expectPattern: /crime and punishment/i },
  { category: 'character_theme', q: 'Edmond Dantes betrayal Chateau d If', expectPattern: /monte cristo/i },
  { category: 'character_theme', q: 'stoicism Roman emperor wisdom self-control', expectPattern: /meditations|aurelius/i },
  { category: 'character_theme', q: 'DNA genetics evolutionary biology', expectPattern: /selfish gene|double helix|origin of species/i },
  { category: 'character_theme', q: 'unconscious mind wish fulfillment dreams psychoanalysis', expectPattern: /interpretation of dreams/i },
  { category: 'character_theme', q: 'astronomy cosmos space exploration universe', expectPattern: /cosmos|brief history of time|relativity/i },
  { category: 'character_theme', q: 'pedagogy schools democracy and experiential learning', expectPattern: /democracy and education/i },
  { category: 'character_theme', q: 'Heian Japan court romance Murasaki', expectPattern: /tale of genji/i },
  { category: 'character_theme', q: 'haunted estate governess eerie ghosts', expectPattern: /turn of the screw/i },
  { category: 'character_theme', q: 'stolen Indian diamond Victorian detective cuff', expectPattern: /moonstone/i },
  { category: 'character_theme', q: 'apartheid memoir South Africa freedom', expectPattern: /long walk to freedom|mandela/i },
  { category: 'character_theme', q: 'commodity class struggle critique of capitalism', expectPattern: /das kapital/i },
  { category: 'character_theme', q: 'mississippi boyhood mischief Tom Huck', expectPattern: /tom sawyer/i },
  { category: 'character_theme', q: 'Mad Hatter White Rabbit Queen of Hearts', expectPattern: /alice/i },
  { category: 'character_theme', q: 'founding fathers treasury constitution biography', expectPattern: /hamilton/i },
  { category: 'character_theme', q: 'american transcendental poetry free verse soul', expectPattern: /leaves of grass/i },
  { category: 'character_theme', q: 'civil rights activism Malcolm autobiography', expectPattern: /malcolm x/i },
  { category: 'character_theme', q: 'Bengali spiritual devotional poetry nature', expectPattern: /gitanjali/i },

  // Misspelled Titles, Authors & Concepts (20)
  { category: 'typo', q: 'Prid and Prejudce', expectPattern: /pride and prejudice/i },
  { category: 'typo', q: 'Fankenstein Mary Sheley', expectPattern: /frankenstein/i },
  { category: 'typo', q: 'Sherlok Holms Conan Doyl', expectPattern: /sherlock holmes/i },
  { category: 'typo', q: 'Fedor Dostoyevski Crime Punishmnt', expectPattern: /crime and punishment/i },
  { category: 'typo', q: 'Charls Darwn Evolushun', expectPattern: /origin of species|darwin/i },
  { category: 'typo', q: 'Alis in Wondrland Lewis Carrol', expectPattern: /alice/i },
  { category: 'typo', q: 'Dracla Bram Stokr', expectPattern: /dracula/i },
  { category: 'typo', q: 'Meditashuns Markus Aurelus', expectPattern: /meditations|aurelius/i },
  { category: 'typo', q: 'Herman Melvil Moby Dik', expectPattern: /moby[- ]dick/i },
  { category: 'typo', q: 'Willam Shakspeare Hamlt', expectPattern: /hamlet/i },
  { category: 'typo', q: 'Emily Brnte Wutherng Heigts', expectPattern: /wuthering heights/i },
  { category: 'typo', q: 'Jane Austin', expectPattern: /pride and prejudice|jane austen/i },
  { category: 'typo', q: 'Nikolo Makiaveli Prince', expectPattern: /the prince|machiavelli/i },
  { category: 'typo', q: 'Stefen Hawkin Black Holes', expectPattern: /brief history of time|hawking/i },
  { category: 'typo', q: 'Albrt Einstin Relatvity', expectPattern: /relativity|einstein/i },
  { category: 'typo', q: 'Tresure Iland Stevnson', expectPattern: /treasure island/i },
  { category: 'typo', q: 'Don Qixote Cervants', expectPattern: /don quixote/i },
  { category: 'typo', q: 'Artifical Inteligence for begginers', expectPattern: /artificial intelligence|machine learning|computer/i, remoteCheck: true },
  { category: 'typo', q: 'Self disipline and habts', expectPattern: /atomic habits|meditations|discipline|habit/i },
  { category: 'typo', q: 'Karamazov Brothrs Dostoevski', expectPattern: /brothers karamazov/i },

  // Multilingual Search Queries (22)
  { category: 'multilingual', q: 'novela sobre un hombre perdido en una isla', expectPattern: /robinson crusoe|treasure island|island/i, remoteCheck: true },
  { category: 'multilingual', q: 'filosofía estoicismo autodisciplina', expectPattern: /meditations|stoic|discipline|atomic habits|walden/i },
  { category: 'multilingual', q: 'misterio detective asesinato', expectPattern: /sherlock holmes|moonstone|crime and punishment|mystery/i },
  { category: 'multilingual', q: 'inteligencia artificial introducción', expectPattern: /artificial intelligence|intelligence|machine learning|computer/i, remoteCheck: true },
  { category: 'multilingual', q: 'Orgullo y prejuicio', expectPattern: /pride|prejudice/i },
  { category: 'multilingual', q: 'histoire sur un meurtre détective', expectPattern: /sherlock holmes|crime|mystery|detective/i },
  { category: 'multilingual', q: 'livre philosophie stoïcisme habitudes', expectPattern: /meditations|habits|walden|republic/i },
  { category: 'multilingual', q: 'aventure sur une île naufrage', expectPattern: /treasure island|robinson|moby|island/i },
  { category: 'multilingual', q: 'intelligence artificielle science', expectPattern: /artificial intelligence|machine learning|computer/i, remoteCheck: true },
  { category: 'multilingual', q: 'Buch über Träume und Psychologie Freud', expectPattern: /interpretation of dreams|psychology/i },
  { category: 'multilingual', q: 'Künstliche Intelligenz Einführung', expectPattern: /artificial intelligence|intelligence|computer/i, remoteCheck: true },
  { category: 'multilingual', q: 'Geschichte Zauber Fantasie Mädchen', expectPattern: /alice|wonderland|magic|fantasy/i },
  { category: 'multilingual', q: 'Verbrechen und Strafe Dostojewski', expectPattern: /crime and punishment|dostoevsky/i },
  { category: 'multilingual', q: 'storia di un detective omicidio', expectPattern: /sherlock|mystery|crime/i },
  { category: 'multilingual', q: 'libro aventura isola mare', expectPattern: /treasure island|moby|odyssey|island/i },
  { category: 'multilingual', q: 'filosofia autodisciplina hábitos', expectPattern: /meditations|habits|walden|republic/i },
  { category: 'multilingual', q: 'ciencia evolución biología Darwin', expectPattern: /origin of species|darwin|selfish gene/i },
  { category: 'multilingual', q: 'economía capitalismo riqueza naciones', expectPattern: /wealth of nations|das kapital/i },
  { category: 'multilingual', q: 'terror vampiro gótico monstruo', expectPattern: /dracula|frankenstein|dorian gray/i },
  { category: 'multilingual', q: 'преступление', expectPattern: /crime|punishment|dostoevsky/i },
  { category: 'multilingual', q: 'философия', expectPattern: /philosophy|republic|meditations|prince|brothers karamazov/i },
  { category: 'multilingual', q: 'darshan india spiritual poetry', expectPattern: /gitanjali|tagore|philosophy/i },

  // Exact Titles, Authors, Field Prefixes & ISBNs (18)
  { category: 'exact_isbn', q: '9780141439518', expectPattern: /pride and prejudice/i },
  { category: 'exact_isbn', q: '978-0-14-043205-3', expectPattern: /origin of species/i },
  { category: 'exact_isbn', q: 'isbn:9780141439471', expectPattern: /frankenstein/i },
  { category: 'exact_isbn', q: 'author:Jane Austen', expectPattern: /pride and prejudice/i },
  { category: 'exact_isbn', q: 'author:Charles Dickens', expectPattern: /great expectations/i },
  { category: 'exact_isbn', q: 'title:The Republic', expectPattern: /the republic/i },
  { category: 'exact_isbn', q: 'title:The Art of War', expectPattern: /art of war/i },
  { category: 'exact_isbn', q: 'title:Walden', expectPattern: /walden/i },
  { category: 'exact_isbn', q: 'subject:Economics', expectPattern: /wealth of nations|das kapital/i },
  { category: 'exact_isbn', q: 'Dracula', expectPattern: /^dracula\b/i },
  { category: 'exact_isbn', q: 'Moby-Dick', expectPattern: /moby[- ]dick/i },
  { category: 'exact_isbn', q: 'Jane Eyre', expectPattern: /jane eyre/i },
  { category: 'exact_isbn', q: 'Wuthering Heights', expectPattern: /wuthering heights/i },
  { category: 'exact_isbn', q: 'Leaves of Grass', expectPattern: /leaves of grass/i },
  { category: 'exact_isbn', q: 'Great Expectations', expectPattern: /great expectations/i },
  { category: 'exact_isbn', q: '9780140449181', expectPattern: /art of war/i },
  { category: 'exact_isbn', q: '9780553380163', expectPattern: /brief history of time/i },
  { category: 'exact_isbn', q: 'author:Albert Einstein', expectPattern: /relativity/i }
];

test.describe('Helix Reader Semantic Smart Search Verification (112+ Queries, Autocomplete, UI & Regression)', () => {
  test.setTimeout(240000);

  test('Verifies 112 semantic queries (NL, plots, typos, characters, multilingual, ISBN/exact), live remote examples, autocomplete, recommendations & mobile UI', async ({ page }) => {
    const consoleErrors = [];
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        const ignoreExternal =
          /Failed to load resource: the server responded with a status of (401|403|429|404)/.test(txt) ||
          /Access to fetch at 'https:\/\/(api\.crossref\.org|api\.openalex\.org|www\.googleapis\.com|directory\.doabooks\.org|standardebooks\.org)/.test(txt) ||
          /firebasedatabase\.app\/.*violates the following Content Security Policy directive/.test(txt) ||
          txt === 'Failed to load resource: net::ERR_FAILED';
        if (!ignoreExternal) consoleErrors.push(txt);
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.book-card', { timeout: 12000 });
    await page.waitForFunction(() => window.HelixSemanticSearch && (window.HelixApp?.masterBooks || []).length >= 67, null, { timeout: 12000 });

    // 1. Test Header & Hero Autocomplete with Natural Language & Typo Queries
    const headerInput = page.locator('#header-search-input');
    await headerInput.click();
    await headerInput.fill('a girl who falls into a magical world');
    await page.waitForSelector('#header-suggestions.show .suggestion-row', { timeout: 6000 });
    const headerSugText = await page.locator('#header-suggestions').innerText();
    expect(headerSugText).toMatch(/Alice|Wonderland/i);

    await headerInput.fill('Prid and Prejudce');
    await page.waitForSelector('#header-suggestions.show .suggestion-row', { timeout: 6000 });
    const typoSugText = await page.locator('#header-suggestions').innerText();
    expect(typoSugText).toMatch(/Pride and Prejudice/i);

    // Dismiss suggestions cleanly before interactive search
    await headerInput.fill('');
    await page.keyboard.press('Escape');

    // 2. Test Live End-to-End UI Browse Searches for the 5 Required Example Queries (using real federated APIs + local corpus!)
    const liveUiExamples = [];
    for (const ex of QUERIES_112.filter((x) => x.remoteCheck)) {
      await page.evaluate((query) => window.HelixApp.searchQuery(query), ex.q);
      await page.waitForSelector('#browse-page.active');
      await page.waitForFunction(() => !window.HelixApp.isGlobalSearching && document.querySelectorAll('#browse-results-grid .book-card').length > 0, null, { timeout: 20000 });
      const snap = await page.evaluate(() => {
        const titles = Array.from(document.querySelectorAll('#browse-results-grid .book-card .book-card-title')).slice(0, 6).map((el) => el.textContent.trim());
        return {
          heading: document.getElementById('browse-heading')?.textContent || '',
          count: document.querySelectorAll('#browse-results-grid .book-card').length,
          topTitles: titles,
          relatedStrip: document.getElementById('browse-related-strip')?.innerText || ''
        };
      });
      const matched = snap.topTitles.some((t) => ex.expectPattern.test(t));
      expect(matched, `Expected live UI top results for "${ex.q}" to match ${ex.expectPattern}, got: ${JSON.stringify(snap.topTitles)}`).toBe(true);
      liveUiExamples.push({ query: ex.q, ...snap, matched });
    }

    // 3. Test ⌘K Command Palette Smart Query
    await page.evaluate(() => window.HelixApp.openCommandPalette());
    await expect(page.locator('#command-palette-modal.show')).toBeVisible();
    await page.locator('#cmdk-input').fill('detective investigating murder');
    await expect(page.locator('#cmdk-results')).toContainText(/Sherlock Holmes|Moonstone|Crime and Punishment/i);
    await page.keyboard.press('Escape');

    // 4. Execute Complete 112-Query Hybrid Ranking Benchmark against Local + Live Cached Pool (no fabricated records)
    const matrixReport = await page.evaluate(async (queries) => {
      // Seed realistic global books for AI & Crusoe via one live federated pass if not already cached
      await Promise.all([
        window.HelixAPI.searchGlobalCatalog('robinson crusoe island', undefined, null, { page: 1 }),
        window.HelixAPI.searchGlobalCatalog('artificial intelligence machine learning', undefined, null, { page: 1 })
      ]);
      const extraCrusoe = await window.HelixAPI.searchGlobalCatalog('robinson crusoe island', undefined, null, { page: 1 });
      const extraAi = await window.HelixAPI.searchGlobalCatalog('artificial intelligence machine learning', undefined, null, { page: 1 });
      const masterIds = new Set(window.HelixApp.masterBooks.map((b) => b.id));
      const poolMap = new Map();
      for (const b of [...window.HelixApp.masterBooks, ...window.HelixApp.customBooks, ...extraCrusoe, ...extraAi, ...(window.HelixApp.dynamicSearchCache || [])]) {
        if (b && b.id && !poolMap.has(b.id)) poolMap.set(b.id, b);
      }
      const pool = Array.from(poolMap.values());
      window.HelixSemanticSearch.ensureIndex(pool);

      const t0 = performance.now();
      const details = [];
      let passed = 0;
      const byCategory = {};

      for (const item of queries) {
        const parsed = window.HelixAPI.parseSearchQuery(item.q, 'all');
        const ranked = window.HelixSemanticSearch.rankPool(item.q, pool, { field: parsed.field, minScore: 10, limit: 8 });
        const topTitles = ranked.items.map((x) => `${x.book.title} (${x.book.author})`);
        const re = new RegExp(item.patternSource, item.patternFlags);
        const hitTop8 = topTitles.some((t) => re.test(t));
        const allGenuine = ranked.items.every((x) => Boolean(x.book.id && x.book.title));
        const ok = hitTop8 && allGenuine;
        if (ok) passed++;
        byCategory[item.category] = byCategory[item.category] || { total: 0, passed: 0 };
        byCategory[item.category].total++;
        if (ok) byCategory[item.category].passed++;
        details.push({
          category: item.category,
          q: item.q,
          ok,
          top3: ranked.items.slice(0, 3).map((x) => ({ title: x.book.title, author: x.book.author, score: x.score, reasons: x.reasons, curated: masterIds.has(x.book.id) })),
          concepts: (ranked.analyzed.matchedConcepts || []).map((c) => c.label),
          corrected: ranked.analyzed.correctedDisplay || ''
        });
      }

      return {
        elapsedMs: Math.round(performance.now() - t0),
        poolSize: pool.length,
        total: queries.length,
        passed,
        byCategory,
        failures: details.filter((d) => !d.ok),
        sampleHits: details.slice(0, 12)
      };
    }, QUERIES_112.map((q) => ({ category: q.category, q: q.q, patternSource: q.expectPattern.source, patternFlags: q.expectPattern.flags })));

    expect(matrixReport.total).toBeGreaterThanOrEqual(100);
    expect(matrixReport.failures).toEqual([]);
    expect(matrixReport.passed).toBe(matrixReport.total);

    // 5. Verify Mobile Responsiveness & Natural-Language Search on Mobile (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.HelixApp.searchQuery('A detective investigating a mysterious murder'));
    await page.waitForSelector('#browse-page.active .book-card', { timeout: 12000 });
    await page.waitForFunction(() => !window.HelixApp.isGlobalSearching, null, { timeout: 15000 });
    const mobileSnap = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      cards: document.querySelectorAll('#browse-results-grid .book-card').length,
      topTitle: document.querySelector('#browse-results-grid .book-card .book-card-title')?.textContent?.trim() || ''
    }));
    expect(mobileSnap.overflowX).toBe(false);
    expect(mobileSnap.cards).toBeGreaterThan(0);
    expect(mobileSnap.topTitle).toMatch(/Sherlock Holmes|Moonstone|Crime and Punishment/i);

    expect(consoleErrors).toEqual([]);

    const outPath = path.resolve(process.cwd(), 'docs/semantic_search_metrics.json');
    fs.writeFileSync(outPath, JSON.stringify({
      generatedAt: new Date().toISOString(),
      liveUiExamples,
      matrixReport,
      mobileSnap,
      consoleErrors
    }, null, 2));
  });
});
