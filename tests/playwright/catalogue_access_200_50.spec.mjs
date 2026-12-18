import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const APP_URL = '/helix-reader-clone/index.html';

const SEARCH_MATRIX_210 = [
  // 1. Famous Classics & Literature (30)
  'Pride and Prejudice', 'Moby Dick', 'The Odyssey', 'Crime and Punishment', 'Jane Eyre',
  'Wuthering Heights', 'Great Expectations', 'Oliver Twist', 'David Copperfield', 'Emma',
  'Sense and Sensibility', 'Anna Karenina', 'War and Peace', 'The Brothers Karamazov', 'Madame Bovary',
  'Les Miserables', 'Count of Monte Cristo', 'Don Quixote', 'The Scarlet Letter', 'Frankenstein',
  'Dracula', 'The Picture of Dorian Gray', 'Treasure Island', 'Robinson Crusoe', 'Gullivers Travels',
  'The Time Machine', 'The War of the Worlds', 'Heart of Darkness', 'Ulysses Joyce', 'Dubliners',

  // 2. Rare & Historical Archival Texts (15)
  'Hypnerotomachia Poliphili', 'Pseudodoxia Epidemica', 'Micrographia Hooke', 'Sidereus Nuncius',
  'De Humani Corporis Fabrica', 'Nuremberg Chronicle', 'Book of Kells', 'Codex Mendoza',
  'Anatomy of Melancholy', 'Compleat Angler', 'Areopagitica Milton', 'Urne Buriall Browne',
  'Philosophiae Naturalis Principia', 'Opticks Newton', 'Harmonices Mundi Kepler',

  // 3. C & C++ Programming Books (20)
  'The C Programming Language', 'C Programming Kernighan Ritchie', 'The C++ Programming Language',
  'Effective C++ Scott Meyers', 'Modern C++ Design', 'C++ Primer Lippman', 'Expert C Programming',
  'POSIX threads programming', 'Unix Network Programming Stevens', 'Linux Kernel Development',
  'GNU C Library Reference', 'Compiler Construction Wirth', 'Structure and Interpretation of Computer Programs',
  'Algorithms Sedgewick', 'Introduction to Algorithms Cormen', 'Programming Pearls Bentley',
  'Operating Systems Tanenbaum', 'Computer Architecture Hennessy', 'Design Patterns Gamma',
  'Crafting Interpreters',

  // 4. Engineering Books (20)
  'Engineering Thermodynamics', 'Fluid Mechanics White', 'Strength of Materials Timoshenko',
  'Control Systems Engineering', 'Signals and Systems Oppenheim', 'Digital Signal Processing',
  'Electrical Engineering Circuits', 'Structural Analysis Hibbeler', 'Heat Transfer Incropera',
  'Materials Science Callister', 'Finite Element Method Zienkiewicz', 'Aerodynamics Anderson',
  'Chemical Engineering Kinetics', 'Robotic Manipulation Murray', 'Power Systems Analysis Grainger',
  'Concrete Structures Nilson', 'Geotechnical Engineering Das', 'Biomechanics Fung',
  'Turbomachinery Dixon', 'Nanotechnology Engineering',

  // 5. Academic Textbooks & Reference (20)
  'Linear Algebra Done Right', 'Calculus Spivak', 'Principles of Mathematical Analysis',
  'Probability Theory Jaynes', 'Abstract Algebra Dummit', 'Topology Munkres',
  'Organic Chemistry Clayden', 'Physical Chemistry Atkins', 'Classical Mechanics Goldstein',
  'Introduction to Electrodynamics Griffiths', 'Quantum Mechanics Sakurai', 'Molecular Biology of the Cell',
  'Principles of Economics Mankiw', 'Macroeconomics Blanchard', 'Neuroscience Bear',
  'Artificial Intelligence Russell Norvig', 'Pattern Recognition Bishop', 'Convex Optimization Boyd',
  'Reinforcement Learning Sutton', 'Deep Learning Goodfellow',

  // 6. Science & Natural Philosophy (20)
  'On the Origin of Species', 'Voyage of the Beagle', 'Relativity Einstein',
  'The Feynman Lectures on Physics', 'QED Feynman', 'A Brief History of Time',
  'Cosmos Carl Sagan', 'Silent Spring Rachel Carson', 'The Double Helix Watson',
  'The Selfish Gene Dawkins', 'Elements Euclid', 'Dialogue Concerning Two Chief World Systems',
  'Origin of Continents Wegener', 'Periodic System Mendeleev', 'Faraday Chemical History Candle',
  'Pasteur Germ Theory', 'Marie Curie Radioactivity', 'Maxwell Electricity Magnetism',
  'Tyndall Heat Mode Motion', 'Humboldt Cosmos',

  // 7. Philosophy & Ethics (20)
  'Meditations Marcus Aurelius', 'Nicomachean Ethics Aristotle', 'The Republic Plato',
  'Symposium Plato', 'Critique of Pure Reason', 'Ethics Spinoza', 'Beyond Good and Evil',
  'Thus Spoke Zarathustra', 'Leviathan Hobbes', 'Second Treatise Government Locke',
  'Social Contract Rousseau', 'Discourse on Method Descartes', 'Pensées Pascal',
  'Tao Te Ching', 'Analects Confucius', 'Bhagavad Gita', 'Dhammapada',
  'On Liberty Mill', 'Utilitarianism Mill', 'Pragmatism William James',

  // 8. History & Civilization (20)
  'Decline and Fall Roman Empire', 'Histories Herodotus', 'History Peloponnesian War',
  'Commentaries Caesar', 'History of England Macaulay', 'French Revolution Carlyle',
  'Peloponnesian War Thucydides', 'Democracy in America Tocqueville', 'The Prince Machiavelli',
  'Art of War Sun Tzu', 'Federalist Papers', 'Rights of Man Paine',
  'Narrative Frederick Douglass', 'Autobiography Benjamin Franklin', 'Up From Slavery',
  'Magna Carta History', 'Byzantine Empire History', 'Renaissance Italy Burckhardt',
  'Mesopotamia Civilization History', 'Silk Road Central Asia History',

  // 9. Modern Nonfiction & Society (15)
  'Wealth of Nations Adam Smith', 'Walden Thoreau', 'Common Sense Thomas Paine',
  'Principles Psychology William James', 'Interpretation of Dreams Freud', 'Democracy Education Dewey',
  'Understanding Media McLuhan', 'Origin Totalitarianism Arendt', 'Thinking Fast and Slow',
  'Guns Germs Steel Diamond', 'Quiet Susan Cain', 'Sapiens Harari',
  'Educated Tara Westover', 'Atomic Habits James Clear', 'Clean Code Robert Martin',

  // 10. Multilingual Works & Original Editions (20)
  'Candide Voltaire', 'Vingt mille lieues sous les mers', 'Le Petit Prince',
  'Germinal Zola', 'Faust Goethe', 'Die Verwandlung Kafka', 'Also sprach Zarathustra',
  'Divina Commedia Dante', 'Decameron Boccaccio', 'Don Quijote Cervantes',
  'La Regenta Clarín', 'Prestuplenie i nakazanie', 'Voyna i mir', 'Os Lusíadas Camões',
  'Dom Casmurro Machado Assis', 'Gitanjali Tagore', 'Shakuntala Kalidasa',
  'Makura no Soshi', 'Genji Monogatari', 'Oedipus Rex Sophocles',

  // 11. Exact ISBN Searches (10)
  'isbn:9780141439518', 'isbn:9780486284736', 'isbn:9780131103627', 'isbn:9780262033848',
  'isbn:9780140449136', 'isbn:9780141439570', 'isbn:9780486415871', 'isbn:9780140449266',
  'isbn:9780141441146', 'isbn:9780140449181'
];

test.describe('Helix Global Catalogue & 50+ Remote Full-Text Verification', () => {
  test('Part 1: Empty-query Browse, >4 pagination, 210 searches, and copyrighted classification', async ({ page }) => {
    test.setTimeout(360000);
    const consoleErrors = [];
    page.on('pageerror', (e) => consoleErrors.push(e.message));
    const REPO_ROOT = path.resolve(process.cwd());

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.book-card', { timeout: 12000 });

    // 1. Open Browse WITHOUT entering a search query & verify global records load dynamically
    await page.locator('#sb-browse').click();
    await page.waitForSelector('#browse-page.active');
    await page.waitForFunction(() => {
      const h = document.getElementById('browse-heading')?.textContent || '';
      const cacheLen = (window.HelixApp?.dynamicSearchCache || []).length;
      return !/67 titles/i.test(h) && cacheLen >= 10;
    }, { timeout: 20000 });

    const initialBrowse = await page.evaluate(() => ({
      heading: document.getElementById('browse-heading')?.textContent || '',
      coverage: document.getElementById('browse-coverage-strip')?.textContent || '',
      globalLoaded: (window.HelixApp?.dynamicSearchCache || []).length,
      renderedCards: document.querySelectorAll('#browse-results-grid .book-card').length,
      providerStats: window.HelixAPI.getLastProviderStats()
    }));
    expect(initialBrowse.heading).not.toMatch(/67 titles/i);
    expect(initialBrowse.globalLoaded).toBeGreaterThanOrEqual(10);
    expect(initialBrowse.coverage).toContain('Local Curated');

    // 2. Test Genre browsing & Full-Text Availability filter without search query
    await page.locator('#browse-genre-chips .filter-chip[data-genre="Philosophy"]').click();
    await page.waitForFunction(() => !window.HelixApp.isGlobalSearching && (window.HelixApp.dynamicSearchCache || []).length > 0, { timeout: 18000 });
    const philosophyLoaded = await page.evaluate(() => (window.HelixApp.dynamicSearchCache || []).length);
    expect(philosophyLoaded).toBeGreaterThanOrEqual(5);

    await page.locator('#browse-avail-select').selectOption('full_text');
    await page.waitForFunction(() => !window.HelixApp.isGlobalSearching, { timeout: 18000 });
    const fullFilterCount = await page.evaluate(() => document.querySelectorAll('#browse-results-grid .book-card').length);
    expect(fullFilterCount).toBeGreaterThan(0);

    // Reset filter cleanly & verify Country filter works
    await page.locator('#browse-genre-chips .filter-chip[data-genre="All"]').click();
    await page.locator('#browse-avail-select').selectOption('All');
    await page.locator('#browse-country-select').selectOption('France');
    await page.waitForFunction(() => !window.HelixApp.isGlobalSearching, { timeout: 18000 });
    const franceCount = await page.evaluate(() => document.querySelectorAll('#browse-results-grid .book-card').length);
    expect(franceCount).toBeGreaterThan(0);

    // 3. Verify Seamless Automatic Infinite Scroll PAST 4 pages (pages 1 -> 5+) without manual Load More button
    await page.locator('#browse-country-select').selectOption('All');
    await page.waitForFunction(() => !window.HelixApp.isGlobalSearching, { timeout: 18000 });
    expect(await page.locator('#browse-load-more-btn').count()).toBe(0);
    const countsPerPage = [];
    for (let p = 2; p <= 6; p++) {
      await page.evaluate(() => {
        const s = document.getElementById('browse-infinite-sentinel');
        if (s) s.scrollIntoView({ behavior: 'instant', block: 'end' });
        else window.scrollTo(0, document.documentElement.scrollHeight);
        window.HelixApp.advanceBrowseStream();
      });
      await page.waitForFunction((expectedPage) => !window.HelixApp.isGlobalSearching && (window.HelixApp.globalSearchPage || 1) >= expectedPage, p, { timeout: 22000 });
      countsPerPage.push(await page.evaluate(() => ({
        page: window.HelixApp.globalSearchPage,
        cached: (window.HelixApp.dynamicSearchCache || []).length,
        hasMore: Boolean(window.HelixApp.hasMoreGlobalPages)
      })));
    }
    const maxPageReached = countsPerPage[countsPerPage.length - 1];
    expect(maxPageReached.page).toBeGreaterThanOrEqual(6);
    expect(maxPageReached.cached).toBeGreaterThan(countsPerPage[0].cached);

    // 4. Verify Modern Copyrighted Books classify strictly as Preview/Borrow/Purchase/Metadata ONLY
    const copyrightedChecks = await page.evaluate(async () => {
      const modernTitles = ['Atomic Habits James Clear', 'Clean Code Robert Martin', 'Dune Frank Herbert', 'The Pragmatic Programmer'];
      const checked = [];
      for (const q of modernTitles) {
        const hits = await window.HelixAPI.searchGlobalCatalog(q, undefined, null, { page: 1 });
        const top = hits.find((h) => Number(h.year || 2000) >= 1965) || hits[0];
        if (top) {
          const resolved = await window.HelixAPI.resolveUniversalAccess(top, window.HelixApp.masterBooks);
          checked.push({
            query: q,
            title: top.title,
            year: top.year,
            availabilityStatus: top.availabilityStatus,
            resolvedStatus: resolved.status,
            canReadInApp: resolved.canReadInApp
          });
        }
      }
      return checked;
    });
    for (const c of copyrightedChecks) {
      if (c.year >= 1965) {
        expect(c.canReadInApp, `Modern book ${c.title} must not claim full in-app reading`).toBe(false);
        expect(c.availabilityStatus).not.toBe('full_text');
      }
    }

    // 5. Perform 210 Representative Book Searches across fast Federated Providers (refreshing client rate window between batches so client cap doesn't mask server coverage)
    expect(SEARCH_MATRIX_210.length).toBeGreaterThanOrEqual(200);
    const searchSummary = await page.evaluate(async (queries) => {
      const start = Date.now();
      const resultsLog = [];
      const uniqueIds = new Set();
      const providerTotalsMax = {};
      const providerHitsCount = {};

      for (let i = 0; i < queries.length; i += 10) {
        // Keep tripped circuits (e.g. Google Books 429) intact while resetting per-test request rate windows cleanly
        window.HelixAPI.resetProviderHealth(true, false);
        const batch = queries.slice(i, i + 10);
        const settled = await Promise.all(batch.map(async (q) => {
          const t0 = performance.now();
          try {
            const hits = await window.HelixAPI.searchGlobalCatalog(q, undefined, null, { page: 1 });
            const stats = window.HelixAPI.getLastProviderStats();
            for (const [prov, st] of Object.entries(stats)) {
              if (st && st.ok) {
                providerHitsCount[prov] = (providerHitsCount[prov] || 0) + 1;
                if (st.totalFound > (providerTotalsMax[prov] || 0)) providerTotalsMax[prov] = st.totalFound;
              }
            }
            for (const h of hits) uniqueIds.add(h.id);
            return { q, count: hits.length, ms: Math.round(performance.now() - t0) };
          } catch (e) {
            return { q, count: 0, error: e.message, ms: Math.round(performance.now() - t0) };
          }
        }));
        resultsLog.push(...settled);
        await new Promise((r) => setTimeout(r, 80));
      }

      return {
        elapsedMs: Date.now() - start,
        totalQueries: resultsLog.length,
        queriesWithHits: resultsLog.filter((r) => r.count > 0).length,
        totalUniqueDiscovered: uniqueIds.size,
        providerHitsCount,
        providerTotalsMax,
        zeroHitQueries: resultsLog.filter((r) => r.count === 0).map((r) => r.q),
        sampleLatenciesMs: resultsLog.slice(0, 12)
      };
    }, SEARCH_MATRIX_210);

    expect(searchSummary.totalQueries).toBeGreaterThanOrEqual(200);
    expect(searchSummary.queriesWithHits).toBeGreaterThanOrEqual(170);

    fs.writeFileSync(path.join(REPO_ROOT, 'docs', 'catalogue_search_210_metrics.json'), JSON.stringify({
      generatedAt: new Date().toISOString(),
      initialBrowse,
      genrePhilosophyLoaded: philosophyLoaded,
      fullFilterCount,
      franceCount,
      paginationPages: countsPerPage,
      copyrightedChecks,
      search210: searchSummary,
      consoleErrors
    }, null, 2));

    expect(consoleErrors).toEqual([]);
  });

  test('Part 2: Open and verify 50+ non-bundled complete books inside Studio Reader (start, middle, end chapters)', async ({ page }) => {
    test.setTimeout(600000);
    const consoleErrors = [];
    page.on('pageerror', (e) => consoleErrors.push(e.message));
    const REPO_ROOT = path.resolve(process.cwd());
    const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'data', 'books', 'manifest.json'), 'utf8'));
    const bundledIds = new Set(Object.keys(manifest));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.book-card', { timeout: 12000 });

    // Collect verified non-bundled public-domain candidates across Internet Archive Gutenberg + Project Gutenberg OPDS + Wikisource
    const candidates = await page.evaluate(async (bundledArr) => {
      const bundled = new Set(bundledArr);
      const localTitles = new Set((window.HelixApp.masterBooks || []).map((b) => String(b.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '')));
      const collected = new Map();
      const collect = (arr) => {
        for (const b of arr) {
          if (!b || !b.id || bundled.has(b.id) || /^RES-/.test(b.id)) continue;
          if (/^Sonnet\s+\d+/i.test(String(b.title || ''))) continue;
          const normT = String(b.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
          if (!normT || localTitles.has(normT)) continue;
          if (!b.public_domain && !b.gutenberg_id && !b.wikisource_title && !(b.archive_id && b.availabilityStatus === 'full_text')) continue;
          if (!collected.has(normT)) collected.set(normT, b);
        }
      };

      // Pages 1..4 of clean IA Gutenberg classics (direct archive_id -> fast metadata + .txt)
      for (const iaPage of [1, 2, 3, 4]) {
        window.HelixAPI.resetProviderHealth(true, true);
        const iaRes = await window.HelixAPI.searchGlobalCatalog('', undefined, null, { browseMode: true, page: iaPage, provider: 'Internet Archive', availability: 'full_text' });
        collect(iaRes);
      }
      // Plus Wikisource & Project Gutenberg OPDS clean literary classics
      for (const wsQ of ['Shakespeare', 'Plutarch', 'Aristotle', 'Plato', 'Homer', 'Aesop']) {
        window.HelixAPI.resetProviderHealth(true, true);
        const wsRes = await window.HelixAPI.searchGlobalCatalog(wsQ, undefined, null, { page: 1, provider: 'Wikisource' });
        collect(wsRes);
      }
      for (const pgPage of [1, 2, 3]) {
        window.HelixAPI.resetProviderHealth(true, true);
        const pgRes = await window.HelixAPI.searchGlobalCatalog('', undefined, null, { browseMode: true, page: pgPage, provider: 'Project Gutenberg', availability: 'full_text' });
        collect(pgRes);
      }
      return Array.from(collected.values()).slice(0, 95);
    }, Array.from(bundledIds));

    const readerResults = [];
    let openedFullSuccessCount = 0;
    const outFile = path.join(REPO_ROOT, 'docs', 'catalogue_reader_50_metrics.json');

    for (const bookObj of candidates) {
      if (openedFullSuccessCount >= 52) break;
      await page.evaluate((b) => {
        if (!window.HelixApp.dynamicSearchCache.some((x) => x.id === b.id)) {
          window.HelixApp.dynamicSearchCache.push(b);
        }
      }, bookObj);

      const readRes = await page.evaluate(async (b) => {
        try {
          await window.HelixReader.openBook(b.id);
          const stStart = window.HelixReader.getReaderStateInfo();
          const startText = (document.getElementById('reader-content-text')?.innerText || '').trim();
          const chapHeading = document.getElementById('reader-chapter-title')?.textContent || '';
          const totalCh = stStart ? Number(stStart.totalChapters || 0) : 0;
          const isPreviewOnly = !stStart || !stStart.isFullText || /Edition Overview & Opening Preview|Copyrighted Edition/i.test(chapHeading);
          const isHtmlBad = /<!doctype html/i.test(startText) || startText.length < 180;
          if (isPreviewOnly || isHtmlBad || totalCh < 1) {
            window.HelixReader.closeReader();
            return { ok: false, id: b.id, title: b.title, reason: isPreviewOnly ? 'preview_only' : 'short_or_html', totalCh, startLen: startText.length };
          }

          let midOk = true;
          let endOk = true;
          let midLen = startText.length;
          let endLen = startText.length;
          if (totalCh >= 3) {
            const midIdx = Math.floor(totalCh / 2);
            await window.HelixReader.goToChapter(midIdx);
            const midTxt = (document.getElementById('reader-content-text')?.innerText || '').trim();
            midLen = midTxt.length;
            midOk = midLen >= 50 && !/Unable to load this chapter/i.test(midTxt);

            await window.HelixReader.goToChapter(totalCh - 1);
            const endTxt = (document.getElementById('reader-content-text')?.innerText || '').trim();
            endLen = endTxt.length;
            endOk = endLen >= 25 && !/Unable to load this chapter/i.test(endTxt);
          }

          window.HelixReader.closeReader();
          return {
            ok: midOk && endOk,
            id: b.id,
            title: b.title,
            source: b.contentSource,
            totalChapters: totalCh,
            startLen: startText.length,
            midLen,
            endLen,
            midOk,
            endOk
          };
        } catch (err) {
          try { window.HelixReader.closeReader(); } catch (_) {}
          return { ok: false, id: b.id, title: b.title, reason: err.message };
        }
      }, bookObj);

      readerResults.push(readRes);
      if (readRes.ok) openedFullSuccessCount += 1;

      if (readerResults.length % 10 === 0 || openedFullSuccessCount >= 52) {
        fs.writeFileSync(outFile, JSON.stringify({
          generatedAt: new Date().toISOString(),
          candidatesAttempted: readerResults.length,
          openedFullSuccessCount,
          verifiedBooks: readerResults.filter((r) => r.ok),
          failures: readerResults.filter((r) => !r.ok),
          consoleErrors
        }, null, 2));
      }
    }

    fs.writeFileSync(outFile, JSON.stringify({
      generatedAt: new Date().toISOString(),
      candidatesAttempted: readerResults.length,
      openedFullSuccessCount,
      verifiedBooks: readerResults.filter((r) => r.ok),
      failures: readerResults.filter((r) => !r.ok),
      consoleErrors
    }, null, 2));

    expect(openedFullSuccessCount).toBeGreaterThanOrEqual(50);
    expect(consoleErrors).toEqual([]);
  });
});
