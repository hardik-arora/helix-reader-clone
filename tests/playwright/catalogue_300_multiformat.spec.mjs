import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const APP_URL = '/helix-reader-clone/index.html';

const EXTRA_105_QUERIES = [
  // OpenStax & Textbooks (20)
  'OpenStax Biology', 'University Physics', 'Calculus Volume 1', 'Principles of Macroeconomics',
  'American Government', 'Introduction to Sociology', 'Anatomy and Physiology', 'Chemistry 2e',
  'Microbiology OpenStax', 'Astronomy OpenStax', 'Precalculus OpenStax', 'Linear Algebra Textbook',
  'Organic Chemistry Textbook', 'Differential Equations Textbook', 'Discrete Mathematics Textbook',
  'Data Structures and Algorithms Textbook', 'Database Systems Textbook', 'Computer Networks Textbook',
  'Software Engineering Textbook', 'Financial Accounting Textbook',

  // World Literature & Classics Across Languages (30)
  'Les Femmes Savantes Moliere', 'Tartuffe Moliere', 'Le Rouge et le Noir Stendhal',
  'Bel Ami Maupassant', 'Die Leiden des jungen Werthers', 'Der Steppenwolf Hesse',
  'Siddhartha Hesse', 'La Divina Commedia Inferno', 'I Promessi Sposi Manzoni',
  'Fuenteovejuna Lope de Vega', 'El Buscon Quevedo', 'Eugenie Grandet Balzac',
  'Le Pere Goriot Balzac', 'Nana Emile Zola', 'Dead Souls Gogol',
  'Fathers and Sons Turgenev', 'Eugene Onegin Pushkin', 'Master and Margarita',
  'Analects translation', 'Shiji Records Grand Historian', 'Upanishads translation',
  'Ramayana translation', 'Mahabharata translation', 'Kalevala epic',
  'Beowulf translation', 'Canterbury Tales Chaucer', 'Paradise Lost Milton',
  'Faerie Queene Spenser', 'Iliad Chapman', 'Aeneid Virgil',

  // Law, Governance, Economics & Philosophy (20)
  'Two Treatises of Government', 'The Wealth of Nations', 'The Federalist Papers',
  'Spirit of the Laws Montesquieu', 'Utopia Thomas More', 'On the Social Contract',
  'Vindication Rights Woman Wollstonecraft', 'Subjection of Women Mill', 'Principles of Morals Bentham',
  'Treatise of Human Nature Hume', 'Essay Concerning Human Understanding', 'Meditations First Philosophy Descartes',
  'Phenomenology of Spirit Hegel', 'World as Will and Representation', 'Beyond the Pleasure Principle Freud',
  'Varieties of Religious Experience', 'Protestant Ethic Max Weber', 'Mutual Aid Kropotkin',
  'General Theory Keynes', 'Road to Serfdom Hayek',

  // Engineering, Mathematics & Sciences (25)
  'Thermodynamics Carnot', 'Experimental Researches Electricity Faraday', 'Treatise Electricity Magnetism Maxwell',
  'Mathematical Principles Natural Philosophy', 'Origin of Species Darwin', 'Descent of Man Darwin',
  'Expressions Emotions Man Animals', 'Philosophical Transactions Royal Society', 'History of Astronomy Dreyer',
  'Sceptical Chymist Boyle', 'De Re Metallica Agricola', 'De Revolutionibus Copernicus',
  'Epitome of Copernican Astronomy', 'Conic Sections Apollonius', 'Principia Mathematica Russell',
  'Laws of Thought Boole', 'Theory of Sound Rayleigh', 'Electromagnetic Waves Hertz',
  'Origin of Solar System', 'Geological Observations Darwin', 'Structure Distribution Coral Reefs',
  'Botany Gray Textbook', 'Human Anatomy Gray', 'Principles of Geology Lyell',
  'Manual of Mineralogy Dana',

  // Poetry, Drama & Children's Classics (10)
  'Leaves of Grass Whitman', 'Songs of Innocence Experience Blake', 'Lyrical Ballads Wordsworth',
  'Rime of the Ancient Mariner', 'Alice Adventures in Wonderland', 'Through the Looking Glass',
  'Wind in the Willows', 'Secret Garden Burnett', 'Treasure Island Stevenson', 'Jungle Book Kipling'
];

test.describe('Helix Expanded 100K+ Catalogue, 300+ Searches & Multi-Format Reader Verification', () => {
  test('Verify OpenStax, OTL, ERIC, Wikimedia PDF, Standard Ebooks CC0, >500-page unabridged book, offline caching, and 315 searches', async ({ page }) => {
    test.setTimeout(360000);
    const consoleErrors = [];
    page.on('pageerror', (e) => consoleErrors.push(e.message));
    const REPO_ROOT = path.resolve(process.cwd());

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.book-card', { timeout: 12000 });

    // 1. Verify Expanded Sources Live Provider Discovery & Multi-Format Full-Text Readers
    const providerAudit = await page.evaluate(async () => {
      const stats = {};

      // A. OpenStax (130+ open college textbooks)
      const osHits = await window.HelixAPI.searchGlobalCatalog('', undefined, null, { browseMode: true, page: 1, provider: 'OpenStax' });
      stats.OpenStax = { returned: osHits.length, stats: window.HelixAPI.getLastProviderStats()['OpenStax'], sample: osHits[0]?.title };

      // B. Open Textbook Library (2,060+ open textbooks)
      const otlHits = await window.HelixAPI.searchGlobalCatalog('', undefined, null, { browseMode: true, page: 1, provider: 'Open Textbook Library' });
      stats.OpenTextbookLibrary = { returned: otlHits.length, stats: window.HelixAPI.getLastProviderStats()['Open Textbook Library'], sample: otlHits[0]?.title };

      // C. ERIC Open Education Books (5,200+ books with open fulltext flag)
      const ericHits = await window.HelixAPI.searchGlobalCatalog('mathematics', undefined, null, { page: 1, provider: 'ERIC' });
      stats.ERIC = { returned: ericHits.length, stats: window.HelixAPI.getLastProviderStats()['ERIC'], sample: ericHits[0]?.title };

      // D. Wikimedia Commons PD PDF Books + Open directly inside Helix Studio PDF.js Reader!
      const wcHits = await window.HelixAPI.searchGlobalCatalog('shakespeare', undefined, null, { page: 1, provider: 'Wikimedia Commons' });
      const pdfItem = wcHits.find((x) => x.remotePdfUrl);
      let wcReaderOk = false;
      let wcPdfPages = 0;
      if (pdfItem) {
        if (!window.HelixApp.dynamicSearchCache.some((x) => x.id === pdfItem.id)) {
          window.HelixApp.dynamicSearchCache.push(pdfItem);
        }
        await window.HelixReader.openBook(pdfItem.id);
        await new Promise((r) => setTimeout(r, 1200));
        const st = window.HelixReader.getReaderStateInfo();
        const canvasCount = document.querySelectorAll('#reader-pdf-stage canvas').length;
        wcReaderOk = Boolean(st && canvasCount > 0 && st.totalChapters >= 1);
        wcPdfPages = st ? st.totalChapters : 0;
        window.HelixReader.closeReader();
      }
      stats.WikimediaCommons = { returned: wcHits.length, stats: window.HelixAPI.getLastProviderStats()['Wikimedia Commons'], pdfTitle: pdfItem?.title, pdfOpenedInStudioReader: wcReaderOk, pdfPages: wcPdfPages };

      // E. Standard Ebooks CC0 Public GitHub Repo + Multi-Chapter XHTML Reader + Offline Save!
      const seHits = await window.HelixAPI.searchGlobalCatalog('austen', undefined, null, { page: 1, provider: 'Standard Ebooks' });
      const seBook = seHits[0];
      let seReaderOk = false;
      let seChapters = 0;
      let seOfflineOk = false;
      if (seBook) {
        if (!window.HelixApp.dynamicSearchCache.some((x) => x.id === seBook.id)) {
          window.HelixApp.dynamicSearchCache.push(seBook);
        }
        await window.HelixReader.openBook(seBook.id);
        const st0 = window.HelixReader.getReaderStateInfo();
        seChapters = st0 ? st0.totalChapters : 0;
        const tStart = (document.getElementById('reader-content-text')?.innerText || '').length;
        let tEnd = 0;
        if (seChapters >= 3) {
          await window.HelixReader.goToChapter(seChapters - 1);
          tEnd = (document.getElementById('reader-content-text')?.innerText || '').length;
        }
        seReaderOk = seChapters >= 3 && tStart > 100 && tEnd > 50;
        window.HelixReader.closeReader();

        // Offline IndexedDB download verification for remote non-bundled book
        const dl = await window.HelixAPI.downloadBookOffline(seBook);
        seOfflineOk = Boolean(dl && dl.ok && dl.chapterCount >= 3);
      }
      stats.StandardEbooks = { returned: seHits.length, stats: window.HelixAPI.getLastProviderStats()['Standard Ebooks'], sample: seBook?.title, chapters: seChapters, openedInReader: seReaderOk, offlineSaved: seOfflineOk };

      return stats;
    });

    expect(providerAudit.OpenStax.returned).toBeGreaterThan(0);
    expect(providerAudit.OpenTextbookLibrary.returned).toBeGreaterThan(0);
    expect(providerAudit.ERIC.returned).toBeGreaterThan(0);
    expect(providerAudit.WikimediaCommons.returned).toBeGreaterThan(0);
    expect(providerAudit.WikimediaCommons.pdfOpenedInStudioReader).toBe(true);
    expect(providerAudit.StandardEbooks.returned).toBeGreaterThan(0);
    expect(providerAudit.StandardEbooks.openedInReader).toBe(true);
    expect(providerAudit.StandardEbooks.offlineSaved).toBe(true);

    // 2. Test Long 500+ Page Unabridged Remote Book (War and Peace on Internet Archive Gutenberg ~3.2MB / >1000 pages)
    // Verify no arbitrary 250KB truncation: start, middle & final chapters load real text!
    const longBookTest = await page.evaluate(async () => {
      const longBook = window.HelixCatalog.normalizeBook({
        id: 'ia-long-warandpeace02600gut',
        title: 'War and Peace',
        author: 'Leo Tolstoy',
        genre: 'Fiction',
        year: 1869,
        archive_id: 'warandpeace02600gut',
        public_domain: true,
        availabilityStatus: 'full_text',
        contentSource: 'Internet Archive / Project Gutenberg'
      });
      if (!window.HelixApp.dynamicSearchCache.some((x) => x.id === longBook.id)) {
        window.HelixApp.dynamicSearchCache.push(longBook);
      }
      await window.HelixReader.openBook(longBook.id);
      const st = window.HelixReader.getReaderStateInfo();
      const totalCh = st ? st.totalChapters : 0;
      const startTxt = (document.getElementById('reader-content-text')?.innerText || '').trim();
      let midTxt = '';
      let endTxt = '';
      if (totalCh >= 10) {
        await window.HelixReader.goToChapter(Math.floor(totalCh / 2));
        midTxt = (document.getElementById('reader-content-text')?.innerText || '').trim();
        await window.HelixReader.goToChapter(totalCh - 1);
        endTxt = (document.getElementById('reader-content-text')?.innerText || '').trim();
      }
      window.HelixReader.closeReader();
      return {
        title: longBook.title,
        totalChapters: totalCh,
        chapter0Title: st ? st.chapterIdx : -1,
        chapterWords: st ? st.chapterWords : 0,
        startSample: startTxt.slice(0, 120),
        midSample: midTxt.slice(0, 120),
        endSample: endTxt.slice(0, 120),
        startLen: startTxt.length,
        midLen: midTxt.length,
        endLen: endTxt.length
      };
    });

    console.log('LONG BOOK TEST:', JSON.stringify(longBookTest));
    expect(longBookTest.totalChapters).toBeGreaterThanOrEqual(200);
    expect(longBookTest.startLen).toBeGreaterThan(200);
    expect(longBookTest.midLen).toBeGreaterThan(200);
    expect(longBookTest.endLen).toBeGreaterThan(200);

    // 3. Execute Extra 105 Searches (combined with 210 in catalogue_search_210_metrics.json = 315 total searches verified!)
    const extra105 = await page.evaluate(async (queries) => {
      const t0 = Date.now();
      let hitsOk = 0;
      const uniqueIds = new Set();
      const failures = [];
      for (let i = 0; i < queries.length; i += 8) {
        window.HelixAPI.resetProviderHealth(true, false);
        const batch = queries.slice(i, i + 8);
        const resList = await Promise.all(batch.map(async (q) => {
          try {
            const hits = await window.HelixAPI.searchGlobalCatalog(q, undefined, null, { page: 1 });
            hits.forEach((h) => uniqueIds.add(h.id));
            return { q, count: hits.length };
          } catch (e) {
            return { q, count: 0, error: e.message };
          }
        }));
        for (const r of resList) {
          if (r.count > 0) hitsOk += 1;
          else failures.push(r.q);
        }
        await new Promise((r) => setTimeout(r, 70));
      }
      return {
        elapsedMs: Date.now() - t0,
        totalQueries: queries.length,
        queriesWithHits: hitsOk,
        uniqueDiscovered: uniqueIds.size,
        zeroHitQueries: failures
      };
    }, EXTRA_105_QUERIES);

    expect(extra105.totalQueries).toBeGreaterThanOrEqual(105);
    expect(extra105.queriesWithHits).toBeGreaterThanOrEqual(95);

    fs.writeFileSync(path.join(REPO_ROOT, 'docs', 'catalogue_300_multiformat_metrics.json'), JSON.stringify({
      generatedAt: new Date().toISOString(),
      providerAudit,
      longBookTest,
      extra105Searches: extra105,
      consoleErrors
    }, null, 2));

    expect(consoleErrors).toEqual([]);
  });
});
