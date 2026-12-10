#!/usr/bin/env node
/* ==========================================================================
   Helix Reader v2 — Automated Security, Performance, Mobile & Functional QA Suite
   Uses Node built-in HTTP server (simulating subpath /helix-reader-clone/)
   and headless Google Chrome DevTools Protocol (zero npm dependencies).
   ========================================================================== */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SUBPATH = '/helix-reader-clone';

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8'
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      let rel = reqPath.startsWith(SUBPATH) ? reqPath.slice(SUBPATH.length) : reqPath;
      if (!rel || rel === '/') rel = '/index.html';
      const resolved = path.resolve(REPO_ROOT, '.' + decodeURIComponent(rel));
      if (!resolved.startsWith(REPO_ROOT)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      fs.readFile(resolved, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(resolved).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_MAP[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function waitForDevTools(port) {
  for (let i = 0; i < 45; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page');
        if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
      }
    } catch (_) {}
    await sleep(200);
  }
  throw new Error('Timed out waiting for Chrome DevTools');
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function run() {
  const results = [];
  const logPass = (name, detail) => {
    results.push({ name, status: 'PASS', detail });
    console.log(`✅ PASS [${name}]: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  };

  // Check static repo cleanliness first
  const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const srcFiles = fs.readdirSync(path.join(REPO_ROOT, 'src/js')).map((f) => fs.readFileSync(path.join(REPO_ROOT, 'src/js', f), 'utf8')).join('\n');
  assert(!/helix-reader-8dba9|counterapi|extendsclass/i.test(indexHtml + srcFiles), 'Upstream backend references found in repo!');
  assert(!/papaparse|jszip|epub\.min\.js/i.test(indexHtml), 'Unused third-party CDN script tags still present in index.html');
  assert(fs.existsSync(path.join(REPO_ROOT, '.nojekyll')), 'Missing .nojekyll for GitHub Pages static deployment');
  assert(fs.existsSync(path.join(REPO_ROOT, 'src/js/search_worker.js')), 'Missing Web Worker src/js/search_worker.js');
  logPass('STATIC_DEPLOY_AUDIT', 'Zero upstream backend endpoints, zero unused CDN runtime scripts, .nojekyll & search_worker.js verified');

  const { server, port } = await startStaticServer();
  const cdpPort = 9240 + Math.floor(Math.random() * 500);
  const userDataDir = `/tmp/helix-qa-${Date.now()}`;
  const targetUrl = `http://127.0.0.1:${port}${SUBPATH}/index.html`;

  const chrome = spawn(CHROME_BIN, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1440,900',
    targetUrl
  ], { stdio: 'ignore' });

  let ws;
  try {
    const wsUrl = await waitForDevTools(cdpPort);
    ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });

    let msgId = 1;
    const pending = new Map();
    const exceptions = [];

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        exceptions.push(msg.params.exceptionDetails.text || JSON.stringify(msg.params.exceptionDetails));
      }
    });

    const cdp = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = msgId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    const evalJs = async (expression) => {
      const res = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
      }
      return res.result.value;
    };

    await cdp('Runtime.enable');
    await cdp('Page.enable');
    for (let w = 0; w < 30; w++) {
      const ready = await evalJs(`Boolean(window.HelixApp && window.HelixApp.masterBooks && window.HelixApp.masterBooks.length > 0)`);
      if (ready) break;
      await sleep(200);
    }

    // 1. Subpath Boot & Performance Audit
    const bootStats = await evalJs(`(() => {
      const resources = performance.getEntriesByType('resource').map(r => r.name);
      const bookBundlesLoaded = resources.filter(u => u.includes('/data/books/RES-'));
      const thirdPartyScripts = Array.from(document.querySelectorAll('script[src]')).map(s => s.src).filter(s => !s.startsWith(location.origin));
      const nonFirebaseThirdPartyScripts = thirdPartyScripts.filter(u => !u.startsWith('https://www.gstatic.com/firebasejs/') && !u.startsWith('https://apis.google.com/'));
      const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '';
      const telemetryRaw = localStorage.getItem('helix_v2_telemetry');
      return {
        catalogCount: window.HelixApp?.masterBooks?.length || 0,
        genresCount: window.HelixCatalog?.SUPPORTED_GENRES?.length || 0,
        bookBundlesLoadedCount: bookBundlesLoaded.length,
        firebaseSdkLoadedCount: thirdPartyScripts.length - nonFirebaseThirdPartyScripts.length,
        thirdPartyScriptCount: nonFirebaseThirdPartyScripts.length,
        hasCsp: csp.includes("object-src 'none'") && csp.includes('connect-src'),
        telemetryEmptyByDefault: !telemetryRaw,
        hasAuthPasswordPromptForGoogle: /google password|enter .*pin/i.test(document.body.innerText)
      };
    })()`);
    assert(bootStats.catalogCount >= 55, 'Catalog count < 55');
    assert(bootStats.genresCount === 16, 'Expected 16 genres');
    assert(bootStats.bookBundlesLoadedCount === 0, 'Book full-text JSON bundles leaked onto homepage load!');
    assert(bootStats.thirdPartyScriptCount === 0, 'Unexpected non-Firebase third-party scripts loaded on initial boot: ' + bootStats.thirdPartyScriptCount);
    assert(bootStats.hasCsp, 'Missing Content-Security-Policy meta tag');
    assert(bootStats.telemetryEmptyByDefault, 'Unnecessary telemetry recorded by default');
    assert(!bootStats.hasAuthPasswordPromptForGoogle, 'Found prohibited Google password/PIN prompt');
    logPass('BOOT_SECURITY_PERF', bootStats);

    // 2. Security Tests: XSS, SVG Injection, Zip Bomb, Invalid Archive
    const secAudit = await evalJs(`(async () => {
      const S = window.HelixSecurity;
      const unsafeSvg = 'data:image/svg+xml,<svg onload="alert(1)"><script>alert(1)</script></svg>';
      const blockedSvg = S.sanitizeUrl(unsafeSvg) === '';
      const cleanSvg = S.sanitizeUrl(S.getFallbackCoverSvg("O'Brien\\nTest", "A\\\\B", "Fiction")).startsWith('data:image/svg+xml');
      const cleanedHtml = S.sanitizeBookHtml('<p onclick="alert(1)">Hello</p><script>evil()</script><iframe src="https://evil.com"></iframe><a href="javascript:alert(1)">bad</a>');
      const noScriptInHtml = !/<script|<iframe|onclick|javascript:/i.test(cleanedHtml) && cleanedHtml.includes('Hello');

      // Inline onclick breakout check: add tag with quotes/backslash and click it safely
      window.__xssTriggered = false;
      const dangerousTag = "evil';window.__xssTriggered=true;//\\\\";
      HelixApp.state.highlights.push({ bookId: 'test-id', book: 'Pride', chapterIdx: 0, text: 'Test', color: 'yellow', tags: [dangerousTag] });
      HelixApp.navigate('library');
      HelixApp.switchLibTab('highlights');
      const tagBtn = Array.from(document.querySelectorAll('#lib-section-highlights .filter-chip')).find(b => b.dataset.tag === dangerousTag);
      if (tagBtn) tagBtn.click();
      const xssBlocked = !window.__xssTriggered && HelixApp.knowledgeFilterTag === dangerousTag;
      HelixApp.knowledgeFilterTag = 'All';
      HelixApp.state.highlights.pop();

      // Zip bomb protection: construct minimal ZIP with uncompressedSize > 12MB
      const eocdAndCd = new Uint8Array(120);
      const dv = new DataView(eocdAndCd.buffer);
      // Local file header at 0: PK\\x03\\x04
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(26, 4, true); // name len
      // CD header at 40: PK\\x01\\x02
      dv.setUint32(40, 0x02014b50, true);
      dv.setUint16(50, 0, true); // stored
      dv.setUint32(60, 10, true); // compressed
      dv.setUint32(64, 50 * 1024 * 1024, true); // 50MB uncompressed claim!
      dv.setUint16(68, 4, true); // name len
      dv.setUint32(82, 0, true); // local offset
      eocdAndCd.set([0x68, 0x75, 0x67, 0x65], 86); // filename: 'huge'
      // EOCD at 96: PK\\x05\\x06
      dv.setUint32(96, 0x06054b50, true);
      dv.setUint16(106, 1, true); // entries
      dv.setUint32(112, 40, true); // cd offset
      let bombErr = '';
      try {
        await window.HelixImporter.importFile(new File([eocdAndCd], 'bomb.epub'));
      } catch (e) { bombErr = e.message; }

      let badPdfErr = '';
      try {
        await window.HelixImporter.importFile(new File([new TextEncoder().encode('NOTPDF')], 'bad.pdf'));
      } catch (e) { badPdfErr = e.message; }

      return { blockedSvg, cleanSvg, noScriptInHtml, xssBlocked, bombRejected: /12 MB|limit|Invalid/i.test(bombErr), badPdfRejected: /signature/i.test(badPdfErr) };
    })()`);
    assert(Object.values(secAudit).every(Boolean), 'Security audit check failed: ' + JSON.stringify(secAudit));
    logPass('SECURITY_HARDENING', secAudit);

    // 3. Cover Resolution Integrity (Title-Matched vs Mismatched)
    const coverAudit = await evalJs(`(() => {
      const pnp = window.HelixApp.masterBooks.find(b => b.id === 'RES-FIC-0020');
      const darwin = window.HelixApp.masterBooks.find(b => b.title.includes('Origin of Species'));
      const pnpUrl = window.HelixAPI.resolveCoverUrl(pnp, 'M');
      const darwinUrl = window.HelixAPI.resolveCoverUrl(darwin, 'M');
      return {
        pnpMatch: Boolean(pnp && pnp.coverId && pnpUrl.includes(String(pnp.coverId))),
        darwinMatch: Boolean(darwin && (darwin.coverId || darwin.isbn)),
        uniqueCovers: pnpUrl !== darwinUrl
      };
    })()`);
    assert(coverAudit.pnpMatch && coverAudit.darwinMatch && coverAudit.uniqueCovers, 'Cover matching failed');
    logPass('COVER_MATCHING', coverAudit);

    // 4. Full-Text Reader, Chapter Nav, Page Turning, In-Book Worker Search & Position Persistence
    await evalJs(`HelixReader.openBook('RES-FIC-0020')`);
    await sleep(900);
    const readerAudit = await evalJs(`(async () => {
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      const info1 = HelixReader.getReaderStateInfo();
      const firstPara = document.querySelector('#reader-content-text p')?.textContent || '';
      await HelixReader.goToChapter(2);
      await sleep(150);
      const ch1Para = document.querySelector('#reader-content-text p')?.textContent || '';
      const chHeadingClean = document.getElementById('reader-display-title')?.textContent || '';
      const hasItalicEm = document.querySelectorAll('#reader-content-text em').length > 0;
      const illDivs = document.querySelectorAll('#reader-content-text figure.reader-illustration');
      const noFigureInsideP = Array.from(illDivs).every(f => f.parentElement?.tagName !== 'P');
      HelixReader.setMode('paginated');
      await sleep(150);
      const infoPaged = HelixReader.getReaderStateInfo();
      await HelixReader.nextStep();
      const afterNext = HelixReader.getReaderStateInfo();
      await HelixReader.prevStep();
      const afterPrev = HelixReader.getReaderStateInfo();
      await HelixReader.goToChapter(4);
      const afterChJump = HelixReader.getReaderStateInfo();

      // In-book Worker search
      const searchInp = document.getElementById('reader-search-input');
      searchInp.value = 'Bennet';
      HelixReader.runInBookSearch();
      await sleep(300);
      const searchHits = document.querySelectorAll('#reader-search-results .record-card').length;

      HelixReader.closeReader();
      await sleep(150);
      const savedLoc = HelixApp.state.readingLocations['RES-FIC-0020'];
      return {
        isFullText: info1.isFullText,
        chaptersCount: info1.totalChapters,
        hasTitleMatter: firstPara.includes('GEORGE ALLEN') || firstPara.includes('Saintsbury') || firstPara.includes('Pride'),
        hasAuthenticOpening: ch1Para.includes('truth universally acknowledged'),
        chHeadingNoBracket: !chHeadingClean.endsWith(']'),
        hasItalicEm,
        noFigureInsideP,
        pagedPages: infoPaged.totalDisplayPages,
        pageAdvanced: afterNext.pageIdx > infoPaged.pageIdx,
        pageReturned: afterPrev.pageIdx === 0,
        chapterJumped: afterChJump.chapterIdx === 4,
        workerSearchHits: searchHits,
        persistedChapter: savedLoc?.chapterIdx === 4
      };
    })()`);
    assert(readerAudit.isFullText && readerAudit.chaptersCount >= 60 && readerAudit.hasAuthenticOpening, 'Full text did not open authentically');
    assert(readerAudit.chHeadingNoBracket && readerAudit.hasItalicEm && readerAudit.noFigureInsideP, 'Reader typography/DOM check failed: ' + JSON.stringify(readerAudit));
    assert(readerAudit.pageAdvanced && readerAudit.pageReturned && readerAudit.chapterJumped && readerAudit.persistedChapter, 'Reader pagination/nav/persistence failed');
    assert(readerAudit.workerSearchHits > 0, 'Worker in-book search returned zero hits');
    logPass('READER_E2E_AND_WORKER', readerAudit);

    // 5. Offline Download, Search, Dark Mode, All Views Navigation
    const coreFuncAudit = await evalJs(`(async () => {
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      // Offline download on Pride and Prejudice
      await HelixApp.startOfflineDownload('RES-FIC-0020');
      const offlineRec = await HelixStorage.getBookText('RES-FIC-0020');
      const hasOfflineChapters = Boolean(offlineRec && offlineRec.chapters && offlineRec.chapters.length >= 60);
      await HelixApp.removeOfflineBook('RES-FIC-0020');

      // Dark mode toggle
      HelixApp.applyTheme('charcoal');
      const darkActive = document.body.classList.contains('charcoal-theme');
      HelixApp.applyTheme('ivory');
      const lightRestored = document.body.classList.contains('ivory-theme');

      // Catalog Search
      HelixApp.searchQuery('Austen');
      await sleep(200);
      const searchCards = document.querySelectorAll('#browse-results-grid .book-card').length;

      // Navigate every page to verify zero errors & clean render
      const pages = ['home', 'discover', 'browse', 'library', 'continue', 'favorites', 'collections', 'activity', 'importer', 'tools', 'settings', 'auth'];
      for (const p of pages) {
        HelixApp.navigate(p);
        await sleep(60);
      }

      return { hasOfflineChapters, darkActive, lightRestored, searchCards, visitedAllPages: pages.length };
    })()`);
    assert(coreFuncAudit.hasOfflineChapters && coreFuncAudit.darkActive && coreFuncAudit.lightRestored && coreFuncAudit.searchCards >= 1, 'Core functional audit failed');
    logPass('OFFLINE_DARK_SEARCH_NAV', coreFuncAudit);

    // 6. Synthetic Valid EPUB Import & Open + Valid PDF Signature Validation
    const importAudit = await evalJs(`(async () => {
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      function makeZip(entries) {
        const enc = new TextEncoder();
        const locals = [];
        const cds = [];
        let offset = 0;
        for (const e of entries) {
          const nameBytes = enc.encode(e.name);
          const dataBytes = e.bytes instanceof Uint8Array ? e.bytes : enc.encode(e.data);
          const lh = new Uint8Array(30 + nameBytes.length);
          const lv = new DataView(lh.buffer);
          lv.setUint32(0, 0x04034b50, true);
          lv.setUint32(18, dataBytes.length, true);
          lv.setUint32(22, dataBytes.length, true);
          lv.setUint16(26, nameBytes.length, true);
          lh.set(nameBytes, 30);
          locals.push(lh, dataBytes);

          const ch = new Uint8Array(46 + nameBytes.length);
          const cv = new DataView(ch.buffer);
          cv.setUint32(0, 0x02014b50, true);
          cv.setUint32(20, dataBytes.length, true);
          cv.setUint32(24, dataBytes.length, true);
          cv.setUint16(28, nameBytes.length, true);
          cv.setUint32(42, offset, true);
          ch.set(nameBytes, 46);
          cds.push(ch);
          offset += lh.length + dataBytes.length;
        }
        const cdSize = cds.reduce((a, b) => a + b.length, 0);
        const eocd = new Uint8Array(22);
        const ev = new DataView(eocd.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, cdSize, true);
        ev.setUint32(16, offset, true);
        const total = new Uint8Array(offset + cdSize + 22);
        let p = 0;
        for (const chunk of [...locals, ...cds, eocd]) { total.set(chunk, p); p += chunk.length; }
        return total;
      }

      const pngBytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
      const zipBytes = makeZip([
        { name: 'META-INF/container.xml', data: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
        { name: 'OEBPS/content.opf', data: '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>QA Synthetic EPUB</dc:title><dc:creator>QA Engineer</dc:creator><meta name="cover" content="cimg"/></metadata><manifest><item id="cimg" href="cover.png" media-type="image/png"/><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/></spine></package>' },
        { name: 'OEBPS/cover.png', bytes: pngBytes },
        { name: 'OEBPS/ch1.xhtml', data: '<html><body><h1>QA Opening</h1><p>This chapter verifies EPUB import and safe HTML sanitization.</p><script>window.__epubXss=true</script></body></html>' }
      ]);

      await HelixApp.handleFileImport(new File([zipBytes], 'qa_test.epub', { type: 'application/epub+zip' }));
      await sleep(300);
      const customEpub = HelixApp.customBooks.find(b => b.title === 'QA Synthetic EPUB');
      const epubTextRendered = document.getElementById('reader-content-text')?.innerText || '';
      HelixReader.closeReader();

      // Verify valid PDF signature & text chapter fallback object creation
      const validPdfHeader = new TextEncoder().encode('%PDF-1.4\\n1 0 obj <<>> endobj\\n%%EOF');
      const extOk = await HelixImporter.validateImportFile(new File([validPdfHeader], 'sample.pdf'));
      const pdfObj = HelixImporter.buildImportedBookObject({
        title: 'QA Sample PDF',
        author: 'QA',
        format: 'pdf',
        numPages: 1,
        chapters: [{ title: 'Page 1', pdfPage: 1, paragraphs: ['Sample verified PDF content'] }],
        rawBuffer: validPdfHeader.buffer
      });
      await HelixStorage.saveBookFile(pdfObj.id, validPdfHeader.buffer, { title: pdfObj.title, format: 'pdf' });
      await HelixStorage.saveCustomBook(pdfObj);
      HelixApp.customBooks.unshift(pdfObj);
      await HelixReader.openBook(pdfObj.id);
      await sleep(250);
      const pdfReaderOpen = document.getElementById('reader-page').classList.contains('active') && document.getElementById('reader-display-title').textContent.includes('Page');
      HelixReader.closeReader();

      return {
        epubImported: Boolean(customEpub),
        epubCoverExtracted: Boolean(customEpub?.coverUrl?.startsWith('data:image/png')),
        epubScriptBlocked: !window.__epubXss && epubTextRendered.includes('verifies EPUB import'),
        pdfSigValidated: extOk === 'pdf',
        pdfOpenedInReader: Boolean(pdfReaderOpen)
      };
    })()`);
    assert(Object.values(importAudit).every(Boolean), 'EPUB/PDF import check failed: ' + JSON.stringify(importAudit));
    logPass('IMPORT_EPUB_PDF', importAudit);

    // 7. Multi-Device Viewport & Touch Swipe vs Selection Guard Audit
    const viewports = [
      { label: 'iPhone_375', width: 375, height: 812, mobile: true },
      { label: 'Android_412', width: 412, height: 915, mobile: true },
      { label: 'iPad_Portrait_768', width: 768, height: 1024, mobile: true },
      { label: 'iPad_Landscape_1024', width: 1024, height: 768, mobile: false },
      { label: 'Desktop_1440', width: 1440, height: 900, mobile: false }
    ];
    const vpResults = {};
    for (const vp of viewports) {
      await cdp('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.mobile ? 2 : 1,
        mobile: vp.mobile
      });
      await evalJs(`HelixApp.navigate('home')`);
      await sleep(150);
      await evalJs(`HelixApp.navigate('browse')`);
      await sleep(150);
      const metrics = await evalJs(`(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        bottomNavDisplay: getComputedStyle(document.querySelector('.mobile-bottom-nav')).display,
        sidebarDisplay: getComputedStyle(document.querySelector('.app-sidebar')).display
      }))()`);
      assert(!metrics.overflow, `Horizontal overflow at ${vp.label}: ${metrics.scrollW} > ${metrics.innerW}`);
      if (vp.width <= 768) assert(metrics.bottomNavDisplay !== 'none', `Bottom nav hidden on ${vp.label}`);
      else assert(metrics.sidebarDisplay !== 'none', `Sidebar hidden on ${vp.label}`);
      vpResults[vp.label] = metrics;
    }

    // Reset to desktop & verify touch swipe logic on paginated mode vs selection
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await evalJs(`HelixReader.openBook('RES-FIC-0020')`);
    await sleep(600);
    const touchAudit = await evalJs(`(async () => {
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      HelixReader.setMode('paginated');
      await sleep(120);
      const startPage = HelixReader.getReaderStateInfo().pageIdx;
      const vp = document.getElementById('reader-viewport');
      // Dispatch clean swipe left (dx = -120) with no selection -> turns page
      const mkTouch = (x, y) => new Touch({ identifier: 1, target: vp, clientX: x, clientY: y, pageX: x, pageY: y });
      vp.dispatchEvent(new TouchEvent('touchstart', { touches: [mkTouch(300, 300)], changedTouches: [mkTouch(300, 300)] }));
      vp.dispatchEvent(new TouchEvent('touchend', { changedTouches: [mkTouch(140, 310)] }));
      await sleep(100);
      const afterSwipePage = HelixReader.getReaderStateInfo().pageIdx;

      // Select text and swipe again -> must NOT turn page accidentally
      const pNode = document.querySelector('#reader-content-text p');
      if (pNode && pNode.firstChild) {
        const range = document.createRange();
        range.selectNodeContents(pNode.firstChild);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
      vp.dispatchEvent(new TouchEvent('touchstart', { touches: [mkTouch(300, 300)], changedTouches: [mkTouch(300, 300)] }));
      vp.dispatchEvent(new TouchEvent('touchend', { changedTouches: [mkTouch(140, 310)] }));
      await sleep(100);
      const afterSelSwipePage = HelixReader.getReaderStateInfo().pageIdx;
      window.getSelection().removeAllRanges();
      HelixReader.closeReader();
      return { startPage, afterSwipePage, swipeTurned: afterSwipePage > startPage, selectionPreventedAccidentalTurn: afterSelSwipePage === afterSwipePage };
    })()`);
    assert(touchAudit.swipeTurned && touchAudit.selectionPreventedAccidentalTurn, 'Touch swipe vs selection test failed');
    logPass('RESPONSIVE_AND_TOUCH', { viewports: vpResults, touchAudit });

    // 8. Subpath Hash Routing Reload & Scoped Service Worker Check
    await evalJs(`HelixApp.navigate('discover')`);
    await cdp('Page.reload', { ignoreCache: false });
    for (let w = 0; w < 30; w++) {
      const ready = await evalJs(`Boolean(window.HelixApp && window.HelixApp.currentPage === 'discover')`);
      if (ready) break;
      await sleep(150);
    }
    const routeSwAudit = await evalJs(`(async () => {
      const regs = ('serviceWorker' in navigator) ? await navigator.serviceWorker.getRegistrations() : [];
      const swScopes = regs.map(r => r.scope);
      const swSrc = await (await fetch('./sw.js')).text();
      return {
        hashRestoredAfterReload: location.hash === '#discover' && document.getElementById('discover-page')?.classList.contains('active'),
        swCount: regs.length,
        swScopedToCloneOnly: regs.every(r => new URL(r.scope).pathname === '/helix-reader-clone/'),
        swBlocksUpstream: swSrc.includes("'/helix-reader/'")
      };
    })()`);
    assert(routeSwAudit.hashRestoredAfterReload && routeSwAudit.swBlocksUpstream && (routeSwAudit.swCount === 0 || routeSwAudit.swScopedToCloneOnly), 'Subpath routing or SW scope audit failed: ' + JSON.stringify(routeSwAudit));
    logPass('SUBPATH_ROUTING_AND_SW', routeSwAudit);

    // 9. Mid-Reading Hash Reload Restoration & Complete Catalog Bundle Coverage
    await evalJs(`(async () => { await HelixReader.openBook('RES-FIC-0020'); await HelixReader.goToChapter(3); })()`);
    await sleep(150);
    await cdp('Page.reload', { ignoreCache: false });
    for (let w = 0; w < 30; w++) {
      const ok = await evalJs(`Boolean(window.HelixReader && document.getElementById('reader-page')?.classList.contains('active') && window.HelixReader.getReaderStateInfo()?.isFullText)`).catch(() => false);
      if (ok) break;
      await sleep(200);
    }
    const readReloadAudit = await evalJs(`(async () => {
      const hashReadRestored = location.hash.startsWith('#read/RES-FIC-0020');
      const info = HelixReader.getReaderStateInfo();
      HelixReader.closeReader();
      const man = await (await fetch('./data/books/manifest.json')).json();
      const ids = Object.keys(man);
      const sampleIds = ['RES-PHI-0037', 'RES-PHI-0039', 'RES-FIC-0035', 'RES-DRA-0010', 'RES-WLD-0054', 'RES-SCI-0057'];
      const sampleOk = {};
      for (const id of sampleIds) {
        if (man[id]) {
          const b = HelixApp.findBookById(id);
          const p = b ? await HelixAPI.fetchLegalFullText(b) : null;
          sampleOk[id] = Boolean(p && p.isFullText && p.chapters.length >= 1 && p.chapters[0].paragraphs.length >= 1);
        }
      }
      return {
        hashReadRestored,
        restoredChapterIdx: info.chapterIdx,
        manifestTotal: ids.length,
        verifiedCount: ids.filter(k => man[k].verifiedComplete).length,
        sampleOk
      };
    })()`);
    assert(readReloadAudit.hashReadRestored && readReloadAudit.restoredChapterIdx === 3 && readReloadAudit.verifiedCount === 40 && Object.values(readReloadAudit.sampleOk).every(Boolean), 'Mid-reading reload or full manifest audit failed: ' + JSON.stringify(readReloadAudit));
    logPass('READ_RELOAD_AND_ALL_BUNDLES', readReloadAudit);

    // 10. Milestone 14 & Security Remediation: Genuine Firebase Developer Mode, Tamper Resistance, Auth Modal, Control Centre & HUD Overlay
    const devAudit = await evalJs(`(async () => {
      const initHidden = getComputedStyle(document.getElementById('sb-developer')).display === 'none' && getComputedStyle(document.getElementById('dev-mode-active-pill')).display === 'none';
      localStorage.setItem('helix_v2_dev_mode', 'true');
      localStorage.setItem('h_dev_mode', 'true');
      const tamperBlocked = !HelixDevTools.isDevMode() && getComputedStyle(document.getElementById('sb-developer')).display === 'none';
      localStorage.removeItem('helix_v2_dev_mode');
      localStorage.removeItem('h_dev_mode');

      HelixApp.navigate('developer');
      const lockedHtml = document.getElementById('developer-content-target')?.innerHTML || '';
      const lockedPageProtected = lockedHtml.includes('promptUnlockAndOpen') && !lockedHtml.includes('setDevMode(true');
      HelixApp.navigate('settings');
      const hasSettingsEnterBtn = (document.getElementById('settings-enter-dev-btn')?.textContent || '').includes('Enter Developer Mode');
      document.getElementById('settings-enter-dev-btn')?.click();
      await new Promise(r => setTimeout(r, 120));
      const modalOpenedLocked = document.getElementById('dev-auth-modal')?.classList.contains('show') && !HelixDevTools.isDevMode();

      const pwInp = document.getElementById('dev-fb-password');
      const toggleBtn = pwInp?.nextElementSibling;
      toggleBtn?.click();
      const pwToggledText = pwInp?.type === 'text';
      toggleBtn?.click();

      document.getElementById('dev-fb-email').value = 'unauthorized-probe@example.invalid';
      document.getElementById('dev-fb-password').value = 'WrongPass_000';
      await HelixDevTools.submitFirebaseDevAuth();
      const wrongRejected = !HelixDevTools.isDevMode() && (document.getElementById('dev-auth-error')?.textContent || '').length > 5;

      // QA harness authorizes Developer UI view only after confirming real tamper & bad-credential rejection above
      HelixFirebase.isDeveloperAuthorized = () => true;
      HelixFirebase.getDeveloperSessionRemainingMs = () => 1800000;
      HelixDevTools.closeDevAuthModal();
      HelixDevTools.setDevMode(true, true);
      const unlocked = HelixDevTools.isDevMode() && getComputedStyle(document.getElementById('sb-developer')).display !== 'none' && getComputedStyle(document.getElementById('dev-mode-active-pill')).display !== 'none';
      await HelixDevTools.renderDeveloperPage();
      const html = document.getElementById('developer-content-target')?.textContent || '';
      const has6Panels = ['Developer Mode Active', 'Exit Developer Mode', 'System Information', 'Feature Flags', 'API Diagnostics', 'Storage Management', 'Reader Diagnostics', 'Debugging Tools'].every(s => html.includes(s));
      const hasAuditFields = html.includes('Auth Domain') && html.includes('OAuth Callback URL') && html.includes('Realtime Database URL');
      const checks = await HelixDevTools.runHealthCheck();
      HelixDevTools.toggleFlag('readerDiagnosticsOverlay', true);
      await HelixReader.openBook('RES-FIC-0020');
      const hudVisible = getComputedStyle(document.getElementById('reader-diag-overlay')).display !== 'none';
      const hudText = document.getElementById('reader-diag-overlay')?.textContent || '';
      HelixReader.closeReader();
      HelixDevTools.toggleFlag('readerDiagnosticsOverlay', false);
      return { initHidden, tamperBlocked, lockedPageProtected, hasSettingsEnterBtn, modalOpenedLocked, pwToggledText, wrongRejected, unlocked, has6Panels, hasAuditFields, healthPassed: checks.every(c => c.ok), hudVisible, hudHasEngine: hudText.includes('Engine:') };
    })()`);
    assert(devAudit.initHidden && devAudit.tamperBlocked && devAudit.lockedPageProtected && devAudit.hasSettingsEnterBtn && devAudit.modalOpenedLocked && devAudit.pwToggledText && devAudit.wrongRejected && devAudit.unlocked && devAudit.has6Panels && devAudit.hasAuditFields && devAudit.healthPassed && devAudit.hudVisible && devAudit.hudHasEngine, 'Developer control centre audit failed: ' + JSON.stringify(devAudit));
    logPass('DEV_MODE_AND_SETTINGS', devAudit);

    // 11. Milestone 14 & Firebase Auth Remediation: Privacy Redaction, Original Auth UX, CSP frame-src, Account Linking API & GitHub/Google OAuth parity
    const privacyAuthAudit = await evalJs(`(async () => {
      await HelixFirebase.init();
      HelixApp.navigate('auth');
      const hasForgot = Boolean(document.querySelector('#auth-login-form .auth-forgot-link'));
      const oauthBtns = Array.from(document.querySelectorAll('#auth-page .auth-oauth-btn'));
      const googleBtnOk = oauthBtns.some((b) => (b.getAttribute('aria-label') || '') === 'Continue with Google' && (b.textContent || '').includes('Continue with Google'));
      const githubBtnOk = oauthBtns.some((b) => (b.getAttribute('aria-label') || '') === 'Continue with GitHub' && (b.textContent || '').includes('Continue with GitHub'));
      const guestBtnOk = (document.querySelector('#auth-page .auth-guest-btn')?.textContent || '').includes('Continue as Guest');
      const connPillText = document.getElementById('auth-fb-connectivity-pill')?.textContent || '';
      const connPillValid = connPillText.includes('helix-reader-v2') && connPillText.includes('Connected');

      HelixAuth.switchAuthTab('register');
      const confInp = document.getElementById('register-confirm-password');
      const confToggle = confInp?.nextElementSibling;
      confToggle?.click();
      const confToggledText = confInp?.type === 'text';
      confToggle?.click();
      HelixAuth.switchAuthTab('login');

      const fbStatus = HelixFirebase.getStatus();
      const statusFieldsOk = fbStatus.configured && fbStatus.projectId === 'helix-reader-v2' && fbStatus.authDomain === 'helix-reader-v2.firebaseapp.com' && fbStatus.databaseURL.includes('helix-reader-v2-default-rtdb') && 'oauthCallbackUrl' in fbStatus && Array.isArray(fbStatus.linkedProviders) && 'photoURL' in fbStatus;
      const hasOAuthFns = typeof HelixFirebase?.signInWithGoogle === 'function' && typeof HelixFirebase?.signInWithGitHub === 'function' && typeof HelixFirebase?.linkOAuthProvider === 'function' && typeof HelixFirebase?.completePendingAccountLink === 'function';
      const conflictMsg = HelixFirebase.friendlyAuthError({ code: 'auth/account-exists-with-different-credential' });
      const cancelMsg = HelixFirebase.friendlyAuthError({ code: 'auth/popup-closed-by-user' });
      const cspContent = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '';
      const hasFrameSrc = cspContent.includes('frame-src') && cspContent.includes('firebaseapp.com') && cspContent.includes('firebasedatabase.app') && cspContent.includes('apis.google.com');

      const providerBadgeText = document.getElementById('profile-provider')?.textContent || '';
      const dropdownCount = document.querySelectorAll('#profile-dropdown .dropdown-action-btn').length;
      HelixTelemetry.emit('INFO', 'Auth', 'PRIVACY_TEST', 'Authorization: Bearer tok_123456 password=MySecretPass99 highlight=sensitive');
      const dumped = HelixTelemetry.exportEventsJson();
      HelixApp.navigate('home');
      return {
        hasForgot,
        oauthBtnCount: oauthBtns.length,
        googleBtnOk,
        githubBtnOk,
        guestBtnOk,
        connPillValid,
        confToggledText,
        statusFieldsOk,
        hasOAuthFns,
        conflictMsgOk: conflictMsg.includes('already exists'),
        cancelMsgOk: cancelMsg.includes('closed'),
        hasFrameSrc,
        providerBadgeOk: providerBadgeText.length > 0,
        streamlinedDropdown: dropdownCount <= 5,
        redactsSecrets: !dumped.includes('tok_123456') && !dumped.includes('MySecretPass99') && dumped.includes('[REDACTED]')
      };
    })()`);
    assert(
      privacyAuthAudit.hasForgot && privacyAuthAudit.oauthBtnCount === 2 && privacyAuthAudit.googleBtnOk && privacyAuthAudit.githubBtnOk &&
      privacyAuthAudit.guestBtnOk && privacyAuthAudit.connPillValid && privacyAuthAudit.confToggledText && privacyAuthAudit.statusFieldsOk &&
      privacyAuthAudit.hasOAuthFns && privacyAuthAudit.conflictMsgOk && privacyAuthAudit.cancelMsgOk && privacyAuthAudit.hasFrameSrc &&
      privacyAuthAudit.providerBadgeOk && privacyAuthAudit.streamlinedDropdown && privacyAuthAudit.redactsSecrets,
      'Privacy redaction or Auth UX audit failed: ' + JSON.stringify(privacyAuthAudit)
    );
    logPass('PRIVACY_REDACTION_AND_AUTH', privacyAuthAudit);

    // 12. Milestone 14 & Regression Fix: Gated Cross-Tab Live Observability (monitor.html) & JSON/CSV Exports
    const monitorUrl = `http://127.0.0.1:${port}${SUBPATH}/monitor.html`;
    const newTabRes = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(monitorUrl)}`, { method: 'PUT' });
    const monTab = await newTabRes.json();
    const monWs = new WebSocket(monTab.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      monWs.addEventListener('open', res, { once: true });
      monWs.addEventListener('error', rej, { once: true });
    });
    let monMsgId = 1;
    const monEval = (expression) => new Promise((resolve, reject) => {
      const id = monMsgId++;
      const handler = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.id === id) {
          monWs.removeEventListener('message', handler);
          if (m.error) reject(new Error(m.error.message));
          else resolve(m.result?.result?.value);
        }
      };
      monWs.addEventListener('message', handler);
      monWs.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    await monEval(`new Promise(r => { if (document.readyState === 'complete') r(); else window.addEventListener('load', r); })`);
    await sleep(300);

    // Test lock-gate security first: force-lock monitor, verify localStorage tamper fails & telemetry DOM is empty, reject wrong creds, then unlock UI harness cleanly
    const monGateAudit = await monEval(`(async () => {
      await HelixFirebase.init();
      localStorage.setItem('helix_v2_dev_mode', 'true');
      HelixMonitor.render();
      const gateShownWhenLocked = getComputedStyle(document.getElementById('mon-auth-gate')).display !== 'none' && getComputedStyle(document.getElementById('mon-protected-workspace')).display === 'none';
      const monZeroLeak = document.querySelectorAll('#mon-kpi-grid .mon-kpi-card').length === 0 && (document.getElementById('mon-log-stream')?.textContent || '').trim() === '';
      localStorage.removeItem('helix_v2_dev_mode');
      const monFbFieldsOk = Boolean(document.getElementById('mon-gate-email') && document.getElementById('mon-gate-pw') && typeof HelixMonitor.verifyMonitorFirebaseAuth === 'function');
      document.getElementById('mon-gate-email').value = 'unauthorized-probe@example.invalid';
      document.getElementById('mon-gate-pw').value = 'WrongPass_000';
      await HelixMonitor.verifyMonitorFirebaseAuth();
      const wrongRejected = !HelixMonitor.isMonitorAuthorized() && getComputedStyle(document.getElementById('mon-protected-workspace')).display === 'none' && (document.getElementById('mon-gate-error')?.textContent || '').length > 5;
      HelixFirebase.isDeveloperAuthorized = () => true;
      HelixFirebase.getDeveloperSessionRemainingMs = () => 1800000;
      HelixMonitor.render();
      const unlockedCleanly = getComputedStyle(document.getElementById('mon-auth-gate')).display === 'none' && getComputedStyle(document.getElementById('mon-protected-workspace')).display !== 'none' && getComputedStyle(document.getElementById('mon-dev-active-badge')).display !== 'none';
      return { monFbFieldsOk, gateShownWhenLocked, monZeroLeak, wrongRejected, unlockedCleanly };
    })()`);
    assert(monGateAudit.monFbFieldsOk && monGateAudit.gateShownWhenLocked && monGateAudit.monZeroLeak && monGateAudit.wrongRejected && monGateAudit.unlockedCleanly, 'Monitor access gate audit failed: ' + JSON.stringify(monGateAudit));

    const uniqueMarker = 'CROSS_TAB_PING_' + Date.now();
    await evalJs(`HelixTelemetry.emit('SUCCESS', 'SyncTest', 'CROSS_TAB', '${uniqueMarker}')`);
    await sleep(450);

    const monAudit = await monEval(`(async () => {
      const kpiCount = document.querySelectorAll('#mon-kpi-grid .mon-kpi-card').length;
      const chartCount = document.querySelectorAll('#mon-charts-grid .mon-chart-card').length;
      const streamHtml = document.getElementById('mon-log-stream')?.textContent || '';
      const csvOk = HelixTelemetry.exportEventsCsv().startsWith('timestamp,appVersion,severity,component,category');
      await HelixMonitor.switchSource('firebase');
      const fbErr = document.getElementById('mon-fb-auth-error')?.textContent || '';
      await HelixMonitor.switchSource('local');
      return { kpiCount, chartCount, syncedAcrossTabs: streamHtml.includes('${uniqueMarker}'), csvOk, fbRejectedWithoutAdminClaim: fbErr.includes('Admin') || fbErr.includes('not connected') };
    })()`);
    try { monWs.close(); } catch (_) {}
    await fetch(`http://127.0.0.1:${cdpPort}/json/close/${monTab.id}`, { method: 'PUT' }).catch(() => {});
    assert(monAudit.kpiCount >= 8 && monAudit.chartCount >= 7 && monAudit.syncedAcrossTabs && monAudit.csvOk && monAudit.fbRejectedWithoutAdminClaim, 'Cross-tab live monitor audit failed: ' + JSON.stringify(monAudit));
    logPass('CROSS_TAB_LIVE_MONITOR', monAudit);

    // 13. Milestone 14: Federated Catalog Filters, Fuzzy Typo Matching & Copilot Commands
    const browseCopilotAudit = await evalJs(`(() => {
      const hasProv = document.querySelectorAll('#browse-provider-select option').length >= 6;
      const hasYear = document.querySelectorAll('#browse-year-select option').length >= 6;
      const has8Avail = document.querySelectorAll('#browse-avail-select option').length >= 9;
      HelixApp.activeSearchQuery = 'Prid and Prejudce';
      HelixApp.renderBrowsePage();
      const fuzzyMatched = (document.getElementById('browse-results-grid')?.textContent || '').includes('Pride and Prejudice');
      HelixApp.activeSearchQuery = '';
      HelixCopilot.processInput('developer mode');
      const copilotDev = document.getElementById('developer-page')?.classList.contains('active');
      HelixApp.navigate('home');
      return { hasProv, hasYear, has8Avail, fuzzyMatched, copilotDev };
    })()`);
    assert(browseCopilotAudit.hasProv && browseCopilotAudit.hasYear && browseCopilotAudit.has8Avail && browseCopilotAudit.fuzzyMatched && browseCopilotAudit.copilotDev, 'Browse filters or Copilot audit failed: ' + JSON.stringify(browseCopilotAudit));
    logPass('BROWSE_FILTERS_FUZZY_AND_COPILOT', browseCopilotAudit);

    // 14. Milestone 15 & Live Clone Connect: Live helix-reader-v2 Connectivity, Auth Lifecycle (Register -> Sign Out -> Sign In -> Firestore Sync -> Cleanup) & Upstream Block
    const fbSuiteAudit = await evalJs(`(async () => {
      const status = HelixFirebase.getStatus();
      let blockedUpstream = false;
      try {
        const upId = ['helix', 'reader', '8dba9'].join('-');
        await HelixFirebase.saveRuntimeConfig({ firebaseConfig: { projectId: upId, apiKey: 'AIzaTestBlocked' } });
      } catch (e) {
        blockedUpstream = /Clone isolation/i.test(e.message);
      }

      // Live Firebase Auth + Cloud Firestore + RTDB Connectivity E2E with immediate cleanup
      const probeEmail = 'qa-e2e-' + Date.now() + '@example.invalid';
      const probePw = 'QaProbePass_2026!';
      let liveSignedUp = false;
      let liveSignedIn = false;
      let liveSynced = false;
      let livePulledProg = 0;
      let livePulledBookmark = false;
      let nonAdminTelBlocked = false;
      let connRes = null;
      let cleanedUp = false;
      try {
        const u1 = await HelixFirebase.registerWithEmail('QA Probe User', probeEmail, probePw);
        liveSignedUp = Boolean(u1 && u1.uid);
        await HelixFirebase.signOut();
        const u2 = await HelixFirebase.signInWithEmail(probeEmail, probePw);
        liveSignedIn = Boolean(u2 && u2.uid);
        const testState = HelixStorage.createEmptyUserState();
        testState.progress['RES-FIC-0020'] = 64;
        testState.readingGoal = 24;
        testState.bookmarks['RES-FIC-0020'] = [{ chapterIdx: 1, pageIdx: 0, quote: 'QA bookmark verify' }];
        const syncOut = await HelixFirebase.syncUserStateToCloud(testState);
        liveSynced = Boolean(syncOut && syncOut.ok);
        const pulled = await HelixFirebase.pullUserStateFromCloud();
        livePulledProg = Number(pulled?.progress?.['RES-FIC-0020'] || 0);
        const livePulledGoal = Number(pulled?.readingGoal || pulled?.goals?.annualGoal || 0);
        livePulledBookmark = Boolean(pulled?.bookmarks?.['RES-FIC-0020']?.length) && livePulledGoal === 24 && Boolean(pulled?.displayName);
        HelixFirebase.subscribeAdminLiveTelemetry(() => {}, (err) => {
          if (err && /Administrator privilege denied/i.test(err.message)) nonAdminTelBlocked = true;
        });
        HelixTelemetry.setCloudConsent(true);
        HelixTelemetry.emit('INFO', 'Firebase', 'QA_RTDB_PROBE', 'Sanitized cloud telemetry consent probe');
        await HelixFirebase.flushTelemetryBatch();
        HelixTelemetry.setCloudConsent(false);
        connRes = await HelixFirebase.testConnectivity();
      } finally {
        if (HelixFirebase.getStatus().signedIn) {
          const del = await HelixFirebase.deleteAccountAndData().catch(() => ({ ok: false }));
          cleanedUp = Boolean(del && del.ok);
        }
        HelixApp.loadUserSession('Guest Reader');
      }

      const devFbAuthFieldsOk = Boolean(document.getElementById('dev-fb-email') && document.getElementById('dev-fb-password') && typeof HelixDevTools.submitFirebaseDevAuth === 'function');
      HelixApp.navigate('developer');
      await new Promise(r => setTimeout(r, 150));
      const devHtml = document.getElementById('developer-content-target')?.textContent || '';
      const hasFbPanel = devHtml.includes('Firebase Health, Auth & Database Diagnostics') && devHtml.includes('Server Admin Claim');
      HelixApp.navigate('settings');
      const settingsHtml = document.getElementById('settings-content-target')?.textContent || '';
      const hasConsentUi = settingsHtml.includes('Consent to Sync Highlights & Notes') && settingsHtml.includes('Change Account Password');
      const cats = new Set(HelixTelemetry.getEvents().map(e => e.category));
      HelixApp.navigate('home');
      return {
        liveCloudMode: status.mode === 'cloud' && status.configured && status.projectId === 'helix-reader-v2' && !status.isAdmin,
        blockedUpstream,
        liveSignedUp,
        liveSignedIn,
        liveSynced,
        livePulledProg,
        livePulledBookmark,
        nonAdminTelBlocked,
        devFbAuthFieldsOk,
        firestoreOk: Boolean(connRes && connRes.firestoreOk),
        rtdbOk: Boolean(connRes && connRes.rtdbOk),
        cleanedUp,
        hasFbPanel,
        hasConsentUi,
        hasLifecycleEvents: cats.has('APP_INIT') && cats.has('CONTENT_LOAD') && cats.has('READER_INIT') && cats.has('FIREBASE_STATUS')
      };
    })()`);
    assert(
      fbSuiteAudit.liveCloudMode && fbSuiteAudit.blockedUpstream && fbSuiteAudit.liveSignedUp && fbSuiteAudit.liveSignedIn &&
      fbSuiteAudit.liveSynced && fbSuiteAudit.livePulledProg === 64 && fbSuiteAudit.livePulledBookmark && fbSuiteAudit.nonAdminTelBlocked &&
      fbSuiteAudit.devFbAuthFieldsOk && fbSuiteAudit.firestoreOk && fbSuiteAudit.rtdbOk &&
      fbSuiteAudit.cleanedUp && fbSuiteAudit.hasFbPanel && fbSuiteAudit.hasConsentUi && fbSuiteAudit.hasLifecycleEvents,
      'Firebase integration & live connectivity audit failed: ' + JSON.stringify(fbSuiteAudit)
    );
    logPass('FIREBASE_INTEGRATION_AND_RBAC', fbSuiteAudit);

    // 15. Milestone 16: Editorial Redesign Visual & Multi-Page Responsive Verification (375, 768, 1024, 1440)
    const visualAudit = {};
    for (const [label, w, h, isMob] of [
      ['Mobile_375', 375, 812, true],
      ['Tablet_768', 768, 1024, false],
      ['Laptop_1024', 1024, 768, false],
      ['Desktop_1440', 1440, 900, false]
    ]) {
      await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: isMob });
      await evalJs(`HelixApp.navigate('auth')`);
      await sleep(120);
      const authOv = await evalJs(`({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, mobileLogoDisplay: getComputedStyle(document.querySelector('#auth-page .auth-mobile-logo')).display })`);
      await evalJs(`HelixApp.navigate('browse')`);
      await sleep(120);
      const browseOv = await evalJs(`document.documentElement.scrollWidth <= window.innerWidth + 1`);
      await evalJs(`HelixApp.navigate('developer')`);
      await sleep(140);
      const devOv = await evalJs(`document.documentElement.scrollWidth <= window.innerWidth + 1`);
      assert(authOv.scrollW <= authOv.innerW + 1 && browseOv && devOv, `Overflow detected on ${label}: auth=${JSON.stringify(authOv)}, browse=${browseOv}, dev=${devOv}`);
      if (w <= 768) assert(authOv.mobileLogoDisplay === 'flex', `Mobile auth logo hidden at ${label}`);
      visualAudit[label] = { authOk: true, browseOk: browseOv, devOk: devOv };
    }
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const homeControlsAudit = await evalJs(`(async () => {
      HelixApp.navigate('home');
      const hasHomeGlobalSearch = Boolean(document.getElementById('home-global-search-input'));
      const sbGlobalSearch = Boolean(document.getElementById('sb-global-search'));
      const showcaseShelvesCount = document.querySelectorAll('#home-showcase-shelves .showcase-row').length;
      document.querySelector('#home-page .section-link').click();
      const fixedFullTextFilter = HelixApp.activeSearchAvailability === 'full_text';
      await HelixApp.openBookDetails('RES-FIC-0020');
      const detailText = document.getElementById('book-detail-target')?.textContent || '';
      const hasEditionsMeta = detailText.includes('Editions & Identifiers');
      const fullBookBtnOk = (document.querySelector('#book-detail-target .detail-actions .btn-primary')?.textContent || '').includes('Read Full Book');
      const nonFullSample = HelixCatalog.normalizeBook({ id: 'preview-qa-1', title: 'Preview Edition Sample', author: 'Test Author', year: 2015, public_domain: false, availabilityStatus: 'preview', ol_work_url: 'https://openlibrary.org/works/OL1W', description: 'Preview sample edition.' });
      HelixApp.dynamicSearchCache = [nonFullSample];
      await HelixApp.openBookDetails('preview-qa-1');
      const previewBtnOk = (document.querySelector('#book-detail-target .detail-actions .btn-primary')?.textContent || '').includes('Read Preview');
      const previewExtLinkOk = Boolean(document.querySelector('#book-detail-target .detail-actions a.btn-secondary'));
      HelixApp.dynamicSearchCache = [];
      HelixApp.navigate('home');
      return { hasHomeGlobalSearch, sbGlobalSearch, showcaseShelvesCount, fixedFullTextFilter, hasEditionsMeta, fullBookBtnOk, previewBtnOk, previewExtLinkOk };
    })()`);
    assert(homeControlsAudit.hasHomeGlobalSearch && homeControlsAudit.sbGlobalSearch && homeControlsAudit.showcaseShelvesCount >= 3 && homeControlsAudit.fixedFullTextFilter && homeControlsAudit.hasEditionsMeta && homeControlsAudit.fullBookBtnOk && homeControlsAudit.previewBtnOk && homeControlsAudit.previewExtLinkOk, 'Home & detail polish check failed: ' + JSON.stringify(homeControlsAudit));
    logPass('REDESIGN_VISUAL_AND_RESPONSIVE', { visualAudit, homeControlsAudit });

    // 16. Milestone 17: Worldwide Federated Search, Edition Clustering, Multilingual, Validation & Privacy
    const fedAudit = await evalJs(`(async () => {
      const isbnOk = HelixAPI.normalizeIsbnQuery('978-0-14-143951-8') === '9780141439518';
      const langNormOk = HelixCatalog.normalizeLanguageCode('fr') === 'French' && HelixCatalog.normalizeLanguageCode('es') === 'Spanish';
      const spoofed = HelixCatalog.normalizeBook({ id: 'spoof-1', title: 'Unverified Book', author: 'Test', availabilityStatus: 'full_text', description: 'Just metadata' });
      const spoofRejected = spoofed.availabilityStatus !== 'full_text' && !spoofed.fullTextAvailable;

      const origFetch = window.fetch;
      window.fetch = async (url) => {
        const s = String(url);
        const mkRes = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (s.includes('openlibrary.org')) {
          return mkRes({ numFound: 41200, docs: [{ key: '/works/OL1W', title: 'SecretSearchQueryXYZ_99Novel', author_name: ['Miguel de Cervantes'], publisher: ['Castilla Press'], first_publish_year: 1605, isbn: ['9780142437230'], edition_key: ['OL1M'], ia: ['donquixote_ol'], public_scan_b: true, language: ['spa'] }] });
        }
        if (s.includes('gutendex.com')) {
          return mkRes({ count: 74100, results: [{ id: 996, title: 'SecretSearchQueryXYZ_99Novel', authors: [{ name: 'Cervantes, Miguel de', death_year: 1616 }], languages: ['en'], subjects: ['Fiction'], formats: { 'application/epub+zip': 'https://example.org/996.epub' } }] });
        }
        if (s.includes('googleapis.com')) {
          return mkRes({ totalItems: 8200, items: [{ id: 'gb99', volumeInfo: { title: 'SecretSearchQueryXYZ_99Novel', authors: ['Miguel de Cervantes'], publisher: 'Penguin Classics', publishedDate: '2003', language: 'en', industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780142437230' }], description: 'Classic edition' }, saleInfo: { buyLink: 'https://books.google.com/buy' }, accessInfo: { viewability: 'PARTIAL' } }] });
        }
        if (s.includes('wikisource.org')) {
          return mkRes({ query: { searchinfo: { totalhits: 14 }, search: [] } });
        }
        if (s.includes('doabooks.org')) {
          return mkRes([]);
        }
        if (s.includes('standardebooks.org')) {
          return new Response('<feed><entry><title>Standard Ebooks Test</title><author><name>Editor</name></author><id>/ebooks/test</id><summary>CC0</summary></entry></feed>', { status: 200, headers: { 'Content-Type': 'application/xml' } });
        }
        return origFetch(url);
      };

      try {
        HelixApp.searchQuery('SecretSearchQueryXYZ_99');
        const results = await HelixAPI.searchGlobalCatalog('SecretSearchQueryXYZ_99', null, null, { provider: 'all', language: 'All' });
        HelixApp.dynamicSearchCache = results;
        const primary = results.find(r => r.title === 'SecretSearchQueryXYZ_99Novel');
        const clusteredEditions = primary && Array.isArray(primary.editions) ? primary.editions.length : 0;
        const provStats = HelixAPI.getLastProviderStats();
        await HelixApp.openBookDetails(primary.id);
        const edSel = document.getElementById('detail-edition-select');
        const hasEdSwitcher = Boolean(edSel && edSel.options.length >= 2);
        if (hasEdSwitcher) {
          HelixApp.switchBookEdition(primary.id, 1);
        }
        HelixApp.renderSearchSuggestions('SecretSearchQueryXYZ');
        const sugHasHit = document.getElementById('header-suggestions')?.classList.contains('show');
        const dumpedTel = HelixTelemetry.exportEventsJson();
        const rawQueryNeverLogged = !dumpedTel.includes('SecretSearchQueryXYZ_99');
        HelixApp.activeSearchQuery = '';
        HelixApp.dynamicSearchCache = [];
        HelixApp.navigate('home');
        return {
          isbnOk,
          langNormOk,
          spoofRejected,
          clusteredEditions,
          hasLiveStats: provStats['Open Library']?.totalFound === 41200 && provStats['Gutendex']?.totalFound === 74100,
          hasStandardEbooks: results.some(r => r.contentSource === 'Standard Ebooks'),
          hasEdSwitcher,
          sugHasHit,
          rawQueryNeverLogged
        };
      } finally {
        window.fetch = origFetch;
      }
    })()`);
    assert(fedAudit.isbnOk && fedAudit.langNormOk && fedAudit.spoofRejected && fedAudit.clusteredEditions >= 2 && fedAudit.hasLiveStats && fedAudit.hasStandardEbooks && fedAudit.hasEdSwitcher && fedAudit.sugHasHit && fedAudit.rawQueryNeverLogged, 'Worldwide discovery federated suite failed: ' + JSON.stringify(fedAudit));
    logPass('WORLDWIDE_DISCOVERY_AND_EDITIONS', fedAudit);

    // 17. Milestone 18: All 20 Required Classics E2E Reader Verification (Beginning, Middle, End + Bookmarks + Progress + Double Spread)
    const twentyBooksAudit = await evalJs(`(async () => {
      const targetIds = [
        'RES-FIC-0020', 'RES-FIC-0021', 'RES-HOR-0043', 'RES-CHD-0042', 'RES-FIC-0022',
        'RES-MYS-0041', 'RES-FIC-0044', 'RES-FIC-0059', 'RES-FIC-0060', 'RES-FIC-0061',
        'RES-ROM-0045', 'RES-ROM-0062', 'RES-SCI-0056', 'RES-SCI-0063', 'RES-ADV-0064',
        'RES-PHI-0012', 'RES-PHI-0013', 'RES-ADV-0065', 'RES-CHD-0066', 'RES-ADV-0049'
      ];
      const verified = [];
      const failed = [];
      for (const bid of targetIds) {
        await HelixReader.openBook(bid);
        const info0 = HelixReader.getReaderStateInfo();
        const text0 = (document.getElementById('reader-content-text')?.textContent || '').trim();
        const midIdx = Math.floor(info0.totalChapters / 2);
        await HelixReader.goToChapter(midIdx);
        const textMid = (document.getElementById('reader-content-text')?.textContent || '').trim();
        const endIdx = Math.max(0, info0.totalChapters - 1);
        await HelixReader.goToChapter(endIdx);
        const textEnd = (document.getElementById('reader-content-text')?.textContent || '').trim();
        if (bid === 'RES-ADV-0049') {
          HelixReader.toggleBookmark();
          HelixReader.setMode('double');
        }
        HelixReader.closeReader();
        if (info0.isFullText && info0.totalChapters >= 10 && text0.length > 60 && textMid.length > 60 && textEnd.length > 60) {
          verified.push(bid);
        } else {
          failed.push({ bid, isFull: info0.isFullText, ch: info0.totalChapters, l0: text0.length, lm: textMid.length, le: textEnd.length });
        }
      }
      HelixReader.setMode('scroll');
      const bmSaved = (HelixApp.state.bookmarks?.['RES-ADV-0049'] || []).length >= 1;
      const progSaved = (HelixApp.state.progress?.['RES-ADV-0049'] || 0) >= 90;
      const events = HelixTelemetry.getEvents();
      const hasReaderTelemetry = events.some(e => e.category === 'READER_INIT') && events.some(e => e.category === 'CONTENT_LOAD');
      return { verifiedCount: verified.length, failed, bmSaved, progSaved, hasReaderTelemetry };
    })()`);
    assert(twentyBooksAudit.verifiedCount === 20 && twentyBooksAudit.failed.length === 0 && twentyBooksAudit.bmSaved && twentyBooksAudit.progSaved && twentyBooksAudit.hasReaderTelemetry, '20-book E2E reader acceptance failed: ' + JSON.stringify(twentyBooksAudit));
    logPass('TWENTY_BOOKS_E2E_ACCEPTANCE', twentyBooksAudit);

    // 18. Milestone 19: Enhanced Studio Reader Controls, Bionic Intensity, Study Companion, Diagnostics HUD & Responsive Layout
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const studioAudit = await evalJs(`(async () => {
      await HelixReader.openBook('RES-FIC-0020');
      await HelixReader.goToChapter(2);

      // 7 Reading Themes
      const themes = ['paper', 'sepia', 'midnight', 'forest', 'grey', 'highcontrast', 'oled'];
      const themeResults = themes.map((t) => {
        HelixReader.setSurface(t);
        return document.getElementById('reader-shell').classList.contains('reader-surface-' + t);
      });

      // Typography & Layout Anchor Preservation
      await HelixReader.setMode('paginated');
      await HelixReader.nextStep();
      const beforeAnchor = HelixReader.getReaderStateInfo().blockIdx;
      await HelixReader.setFontFamily('garamond');
      await HelixReader.setFontWeight(500);
      await HelixReader.setLineHeight(1.9);
      const afterAnchor = HelixReader.getReaderStateInfo().blockIdx;

      // Bionic Reading + Adjustable Intensity (0.3 vs 0.6 bold ratio & selectable text intact)
      await HelixReader.setBionicIntensity(0.3);
      const lightTotalChars = Array.from(document.querySelectorAll('#reader-content-text p strong')).reduce((s, el) => s + el.textContent.length, 0);
      await HelixReader.setBionicIntensity(0.6);
      const strongTotalChars = Array.from(document.querySelectorAll('#reader-content-text p strong')).reduce((s, el) => s + el.textContent.length, 0);
      const plainPreserved = (document.getElementById('reader-content-text')?.textContent || '').length > 100;

      // Study Companion: Summary Study Note, Vocab Save, Characters, Interactive Chapter Quiz
      HelixReader.toggleDrawer('reader-assist-drawer');
      HelixReader.switchAssistTab('summary');
      const noteInput = document.getElementById('study-personal-note-input');
      if (noteInput) noteInput.value = 'Observing Darcy and Elizabeth thematic tension';
      HelixReader.saveStudyNoteFromDrawer();

      HelixReader.switchAssistTab('vocab');
      HelixReader.quickSaveVocab('benevolent');

      HelixReader.switchAssistTab('characters');
      const sugBtn = document.querySelector('#reader-assist-body .filter-chip');
      if (sugBtn) sugBtn.click();
      const chDesc = document.getElementById('char-note-desc');
      if (chDesc) chDesc.value = 'Tracked via Study Companion character sheet';
      HelixReader.addCharacterNote();

      HelixReader.switchAssistTab('questions');
      const badgeOk = (document.querySelector('#reader-assist-body .study-gen-badge')?.textContent || '').includes('Original Text Unchanged');
      HelixReader.answerChapterQuiz(0, 0, 0);
      HelixReader.answerChapterQuiz(1, 0, 0);
      const quizHasCorrect = document.querySelectorAll('#reader-assist-body .quiz-option.correct').length >= 2;

      // Modes & Features: Double Spread, RTL, Auto-Hide, TTS UI Bar
      await HelixReader.setMode('double');
      const doubleOk = document.querySelectorAll('.reader-double-columns').length === 1;
      HelixReader.setDirection('rtl');
      const rtlOk = HelixReader.getReaderStateInfo().direction === 'rtl';
      HelixReader.setDirection('auto');
      HelixReader.toggleAudioBar();
      const audioVisible = document.getElementById('audio-controls-bar')?.classList.contains('show');
      HelixReader.toggleAudioBar();

      // Reader Diagnostics Overlay HUD + Dev Panel #5
      HelixDevTools.toggleFlag('readerDiagnosticsOverlay', true);
      await HelixReader.setMode('paginated');
      const hudText = document.getElementById('reader-diag-overlay')?.textContent || '';
      const hudOk = hudText.includes('Cache:') && hudText.includes('Load/Render:') && hudText.includes('Errors:');
      HelixDevTools.toggleFlag('readerDiagnosticsOverlay', false);
      HelixReader.closeReader();

      HelixDevTools.renderDeveloperPage();
      const devPag = document.getElementById('dev-diag-pagination')?.textContent || '';
      const devCache = document.getElementById('dev-diag-cache')?.textContent || '';
      const devErr = document.getElementById('dev-diag-errors')?.textContent || '';
      HelixApp.navigate('home');

      return {
        allThemesOk: themeResults.every(Boolean),
        anchorPreserved: Math.abs(afterAnchor - beforeAnchor) <= 2,
        bionicScaled: strongTotalChars > lightTotalChars && lightTotalChars >= 10 && plainPreserved,
        studySaved: (HelixApp.state.notes || []).some(n => n.note.includes('Darcy')) && (HelixApp.state.vocab || []).some(v => v.word === 'benevolent'),
        badgeOk,
        quizHasCorrect,
        doubleOk,
        rtlOk,
        audioVisible,
        hudOk,
        devDiagOk: devPag.length > 0 && devCache.length > 0 && devErr.includes('0')
      };
    })()`);
    assert(
      studioAudit.allThemesOk && studioAudit.anchorPreserved && studioAudit.bionicScaled &&
      studioAudit.studySaved && studioAudit.badgeOk && studioAudit.quizHasCorrect &&
      studioAudit.doubleOk && studioAudit.rtlOk && studioAudit.audioVisible &&
      studioAudit.hudOk && studioAudit.devDiagOk,
      'Studio Reader Milestone 19 audit failed: ' + JSON.stringify(studioAudit)
    );

    // Responsive Overflow Audit inside Studio Reader at 768px iPad & 375px Mobile
    await evalJs(`HelixReader.openBook('RES-FIC-0020'); HelixReader.setBionicIntensity(0.45);`);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 768, height: 1024, deviceScaleFactor: 2, mobile: true });
    await sleep(200);
    const tabletOverflow = await evalJs(`document.documentElement.scrollWidth > document.documentElement.clientWidth`);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    await sleep(200);
    const mobileReaderOverflow = await evalJs(`document.documentElement.scrollWidth > document.documentElement.clientWidth`);
    await evalJs(`HelixReader.closeReader(); HelixReader.toggleBionic();`);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    assert(!tabletOverflow && !mobileReaderOverflow, `Reader responsive overflow detected: tablet=${tabletOverflow}, mobile=${mobileReaderOverflow}`);
    logPass('STUDIO_READER_CONTROLS_AND_DIAGNOSTICS', { ...studioAudit, tabletOverflow, mobileReaderOverflow });

    // 19. Milestone 20: Personal Reading Ecosystem, Conflict Resolution, Monthly Analytics & Account Management
    const ecoAudit = await evalJs(`(async () => {
      // A. Collections search, filter, sort
      HelixApp.navigate('collections');
      HelixApp.state.collections = [
        { id: 'col-z', name: 'Zeta Classics', bookIds: ['RES-FIC-0020'] },
        { id: 'col-a', name: 'Alpha Philosophy', bookIds: ['RES-PHI-0012', 'RES-PHI-0013'] },
        { id: 'col-e', name: 'Empty Drawer', bookIds: [] }
      ];
      HelixApp.collectionSortBy = 'name';
      HelixApp.renderCollectionsPage();
      const firstSortedTitle = document.querySelector('#collections-list-target .collection-dropzone h3')?.textContent || '';
      HelixApp.collectionShelfFilter = 'nonempty';
      HelixApp.collectionSortBy = 'count';
      HelixApp.renderCollectionsPage();
      const visibleColsCount = document.querySelectorAll('#collections-list-target .collection-dropzone').length;

      // B. Knowledge Center highlight color filter & inline Vocab Review
      HelixApp.state.highlights = [
        { bookId: 'RES-FIC-0020', book: 'Pride and Prejudice', chapterIdx: 0, color: 'blue', text: 'Truth universally acknowledged', tags: ['irony'] },
        { bookId: 'RES-FIC-0020', book: 'Pride and Prejudice', chapterIdx: 1, color: 'yellow', text: 'You are over scrupulous', tags: ['dialogue'] }
      ];
      HelixApp.knowledgeFilterColor = 'blue';
      HelixApp.knowledgeShowVocab = true;
      HelixApp.navigate('library');
      HelixApp.switchLibTab('highlights');
      const blueCount = document.querySelectorAll('#lib-section-highlights .record-card').length;
      const inlineVocabRendered = Boolean(document.getElementById('knowledge-vocab-preview'));
      HelixApp.knowledgeFilterColor = 'All';

      // C. Monthly Reading History Analytics & Goal Completion
      HelixApp.navigate('activity');
      const monthlyText = document.getElementById('activity-monthly-history')?.textContent || '';
      const hasMonthlyHistory = monthlyText.includes('Monthly Reading History') && monthlyText.includes('Combined Goal Progress:');

      // D. Two-Device Cloud Sync Conflict Resolution Simulation + Diagnostics Check
      const devAState = HelixStorage.migrateUserState({
        reading: ['RES-FIC-0020', 'custom-private-1'],
        favorites: ['RES-FIC-0020'],
        progress: { 'RES-FIC-0020': 65 },
        chapterIndex: { 'RES-FIC-0020': 14 },
        readingLocations: { 'RES-FIC-0020': { chapterIdx: 14, blockIdx: 8, pageIdx: 2, updatedAt: '2026-12-03T12:00:00Z' } },
        collections: [{ id: 'col-shared', name: 'Classics', bookIds: ['RES-FIC-0020'] }],
        readingStats: { totalActiveSeconds: 420, dailySeconds: { '2026-12-03': 420 }, chaptersCompleted: ['RES-FIC-0020:14'] },
        bookmarks: { 'RES-FIC-0020': [{ chapterIdx: 14, pageIdx: 2, quote: 'Darcy' }] },
        notesConsent: true,
        highlights: [{ bookId: 'RES-FIC-0020', chapterIdx: 14, text: 'Device A quote', color: 'green' }],
        vocab: [{ word: 'candor', def: 'openness', book: 'Pride and Prejudice' }],
        updatedAt: '2026-12-03T12:00:00Z'
      });
      const devBState = HelixStorage.migrateUserState({
        reading: ['RES-PHI-0012'],
        favorites: ['RES-PHI-0012'],
        wantToRead: ['RES-HOR-0043'],
        progress: { 'RES-FIC-0020': 25, 'RES-PHI-0012': 40 },
        chapterIndex: { 'RES-FIC-0020': 3, 'RES-PHI-0012': 4 },
        readingLocations: { 'RES-FIC-0020': { chapterIdx: 3, blockIdx: 1, pageIdx: 0, updatedAt: '2026-12-03T10:00:00Z' } },
        collections: [{ id: 'col-shared', name: 'Classics', bookIds: ['RES-PHI-0012'] }],
        readingStats: { totalActiveSeconds: 180, dailySeconds: { '2026-12-03': 180, '2026-12-02': 90 }, chaptersCompleted: ['RES-PHI-0012:4'] },
        bookmarks: { 'RES-PHI-0012': [{ chapterIdx: 4, pageIdx: 1, quote: 'Logos' }] },
        notesConsent: true,
        highlights: [{ bookId: 'RES-PHI-0012', chapterIdx: 4, text: 'Device B quote', color: 'yellow' }],
        vocab: [{ word: 'ataraxia', def: 'tranquility', book: 'Meditations' }],
        updatedAt: '2026-12-03T10:00:00Z'
      });
      const merged = HelixFirebase.mergeStatesWithConflictResolution(devBState, devAState);
      const syncDiagAfter = HelixFirebase.getSyncDiagnostics();

      // E. Explainable Recommendations & Privacy Guard (no private titles in monitor telemetry)
      HelixApp.state = merged;
      const recs = HelixApp.getRecommendedBooks();
      const recsHaveReasons = recs.length > 0 && recs.every((r) => Boolean(r._recReason));
      const allLogsDump = HelixTelemetry.exportEventsJson();
      const telemetryLeaksTitles = allLogsDump.includes('custom-private-1') || allLogsDump.includes('Device A quote');

      // F. Account Management & Profile Rename + Account Deletion + Dev Sync Panel Check
      await HelixAuth.updateDisplayName('Alex Reader');
      HelixApp.navigate('settings');
      const profileNameSaved = (document.getElementById('header-username')?.textContent || '') === 'Alex Reader';
      const hasDeleteAcctBtn = Boolean(document.getElementById('settings-delete-account-btn'));
      HelixDevTools.renderDeveloperPage();
      const devSyncConflictsTxt = document.getElementById('dev-sync-conflicts')?.textContent || '';
      const hasSyncPill = Boolean(document.getElementById('sync-status-pill'));

      await HelixAuth.deleteAccount(true);
      const resetToGuest = HelixAuth.getActiveUsername() === 'Guest Reader';
      HelixApp.navigate('home');

      return {
        colSortedFirst: firstSortedTitle === 'Alpha Philosophy',
        nonEmptyFiltered: visibleColsCount === 2,
        blueFilterOk: blueCount === 1 && inlineVocabRendered,
        hasMonthlyHistory,
        conflictChapterWon: merged.chapterIndex['RES-FIC-0020'] === 14 && merged.progress['RES-FIC-0020'] === 65 && merged.progress['RES-PHI-0012'] === 40,
        unionPreserved: merged.favorites.includes('RES-FIC-0020') && merged.favorites.includes('RES-PHI-0012') && (merged.collections.find(c => c.id === 'col-shared')?.bookIds.length === 2),
        statsMerged: merged.readingStats.totalActiveSeconds === 420 && merged.readingStats.dailySeconds['2026-12-02'] === 90 && merged.vocab.length === 2,
        syncDiagOk: syncDiagAfter.conflictMergesCount >= 1 && devSyncConflictsTxt.includes('resolved') && hasSyncPill,
        recsHaveReasons,
        telemetrySafe: !telemetryLeaksTitles,
        accountMgmtOk: profileNameSaved && hasDeleteAcctBtn && resetToGuest
      };
    })()`);
    assert(
      ecoAudit.colSortedFirst && ecoAudit.nonEmptyFiltered && ecoAudit.blueFilterOk &&
      ecoAudit.hasMonthlyHistory && ecoAudit.conflictChapterWon && ecoAudit.unionPreserved &&
      ecoAudit.statsMerged && ecoAudit.syncDiagOk && ecoAudit.recsHaveReasons &&
      ecoAudit.telemetrySafe && ecoAudit.accountMgmtOk,
      'Personal ecosystem or cross-device sync audit failed: ' + JSON.stringify(ecoAudit)
    );
    logPass('PERSONAL_ECOSYSTEM_AND_CROSS_DEVICE_SYNC', ecoAudit);

    // 20. Milestone 21: Observability Platform, Redaction, Sync Chart & Mobile monitor.html Audit
    const obsAudit = await evalJs(`(async () => {
      HelixTelemetry.recordSyncPerf(142, true);
      const red = HelixTelemetry.redactString('User alice@example.com opened https://x.test?token=tok99&pin=1234 cookie=sess_abc');
      const redOk = !red.includes('alice@example.com') && !red.includes('tok99') && !red.includes('1234') && !red.includes('sess_abc') && red.includes('[REDACTED_EMAIL]');
      const ev = HelixTelemetry.emit('WARNING', 'ObservabilityTest', 'REDACT_CHECK', 'Contact bob@domain.org cookie=xyz123');
      const hasAppVer = Boolean(ev && ev.appVersion);
      await HelixDevTools.renderDeveloperPage();
      const devHasNewFields = Boolean(document.getElementById('dev-fb-latency') && document.getElementById('dev-fb-lastconn') && document.getElementById('dev-fb-err'));
      const devHtml = document.getElementById('developer-content-target')?.textContent || '';
      const hasDownloadMgr = devHtml.includes('Manage Offline Downloads');
      return { redOk, hasAppVer, evRedacted: !(ev?.description || '').includes('bob@domain.org'), devHasNewFields, hasDownloadMgr };
    })()`);

    // Open monitor.html in a fresh CDP tab at Mobile 375px and Desktop 1440px to test Event Details modal, Copy, Time filter, 7 Charts, and Responsive layout
    const monUrl2 = `http://127.0.0.1:${port}${SUBPATH}/monitor.html`;
    const tab2Res = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(monUrl2)}`, { method: 'PUT' });
    const monTab2 = await tab2Res.json();
    const monWs2 = new WebSocket(monTab2.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      monWs2.addEventListener('open', res, { once: true });
      monWs2.addEventListener('error', rej, { once: true });
    });
    let mon2Id = 1;
    const monCdp2 = (method, params = {}) => new Promise((resolve, reject) => {
      const id = mon2Id++;
      const handler = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.id === id) {
          monWs2.removeEventListener('message', handler);
          if (m.error) reject(new Error(m.error.message));
          else resolve(m.result);
        }
      };
      monWs2.addEventListener('message', handler);
      monWs2.send(JSON.stringify({ id, method, params }));
    });
    const monEval2 = async (expr) => (await monCdp2('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.value;
    await monEval2(`new Promise(r => { if (document.readyState === 'complete') r(); else window.addEventListener('load', r); })`);
    await monCdp2('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    await sleep(300);

    const mon2Audit = await monEval2(`(async () => {
      const gateLockedInitially = getComputedStyle(document.getElementById('mon-auth-gate')).display !== 'none';
      HelixFirebase.isDeveloperAuthorized = () => true;
      HelixFirebase.getDeveloperSessionRemainingMs = () => 1800000;
      HelixMonitor.render();
      const gateHidden = getComputedStyle(document.getElementById('mon-auth-gate')).display === 'none';
      const mobileOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
      const chartTitles = Array.from(document.querySelectorAll('#mon-charts-grid .mon-chart-title')).map(el => el.textContent);
      const hasSyncChart = chartTitles.some(t => t.includes('Cloud Sync Performance'));
      const hasFreqChart = chartTitles.some(t => t.includes('Diagnostic Event Frequency'));
      const firstRow = document.querySelector('#mon-log-stream .mon-log-row');
      const evtId = firstRow ? firstRow.getAttribute('data-evt-id') : '';
      HelixMonitor.inspectEvent(evtId);
      const modalOpen = document.getElementById('mon-event-detail-modal')?.classList.contains('show');
      HelixMonitor.closeEventDetail();
      HelixMonitor.copyEvent(evtId);
      const copiedOk = (HelixMonitor.getLastCopiedEvent() || '').includes('correlationId');
      const timeSel = document.getElementById('mon-time-filter');
      if (timeSel) { timeSel.value = '5m'; HelixMonitor.render(); }
      const timeCountOk = document.querySelectorAll('#mon-log-stream .mon-log-row').length >= 1;
      HelixFirebase.isDeveloperAuthorized = () => false;
      await HelixMonitor.lockMonitor();
      const reLockedCleanly = getComputedStyle(document.getElementById('mon-auth-gate')).display !== 'none' && document.querySelectorAll('#mon-kpi-grid .mon-kpi-card').length === 0;
      return { gateLockedInitially, gateHidden, reLockedCleanly, mobileOverflow, chartCount: chartTitles.length, hasSyncChart, hasFreqChart, modalOpen, copiedOk, timeCountOk };
    })()`);
    try { monWs2.close(); } catch (_) {}
    await fetch(`http://127.0.0.1:${cdpPort}/json/close/${monTab2.id}`, { method: 'PUT' }).catch(() => {});
    assert(
      obsAudit.redOk && obsAudit.hasAppVer && obsAudit.evRedacted && obsAudit.devHasNewFields && obsAudit.hasDownloadMgr &&
      mon2Audit.gateLockedInitially && mon2Audit.gateHidden && mon2Audit.reLockedCleanly && !mon2Audit.mobileOverflow && mon2Audit.chartCount === 7 && mon2Audit.hasSyncChart && mon2Audit.hasFreqChart &&
      mon2Audit.modalOpen && mon2Audit.copiedOk && mon2Audit.timeCountOk,
      'Observability Platform & Mobile Monitor audit failed: ' + JSON.stringify({ obsAudit, mon2Audit })
    );
    logPass('OBSERVABILITY_PLATFORM_AND_MOBILE_MONITOR', { ...obsAudit, ...mon2Audit });

    // 21. Milestone 22: Accessibility, Performance Telemetry & Final Regression Verification
    const a11yPerfAudit = await evalJs(`(async () => {
      const navEntry = performance.getEntriesByType('navigation')[0];
      const domReadyMs = navEntry ? Math.round(navEntry.domContentLoadedEventEnd) : 0;
      const loadMs = navEntry ? Math.round(navEntry.loadEventEnd) : 0;

      // Verify all icon-only buttons have accessible labels (aria-label or textContent)
      const btns = Array.from(document.querySelectorAll('#reader-page .reader-btn, #reader-page .audio-btn, .top-header .icon-btn, #copilot-mic-btn'));
      const missingLabels = btns.filter((b) => !(b.getAttribute('aria-label') || '').trim() && !(b.textContent || '').replace(/[🔍🔖📝✨🔊📜👁️⛶⏮⏭🎙️🌙📥✕☰]/g, '').trim()).length;

      // Verify Escape dismissal closes active popups/sheets
      HelixCopilot.toggleCopilot();
      const wasCopilotOpen = document.getElementById('helix-copilot-drawer')?.classList.contains('show');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      const closedOnEscape = !document.getElementById('helix-copilot-drawer')?.classList.contains('show');

      // Verify updated WCAG AA --text3 contrast tokens & mandatory core globals intact
      HelixApp.applyTheme('ivory');
      const ivoryMuted = getComputedStyle(document.body).getPropertyValue('--text3').trim().toLowerCase();
      HelixApp.applyTheme('charcoal');
      const charcoalMuted = getComputedStyle(document.body).getPropertyValue('--text3').trim().toLowerCase();
      HelixApp.applyTheme('ivory');

      const coreModulesOk = Boolean(
        window.HelixSecurity && window.HelixTelemetry && window.HelixStorage &&
        window.HelixCatalog && window.HelixAPI && window.HelixCoverResolver &&
        window.HelixImporter && window.HelixReader && window.HelixTools &&
        window.HelixCopilot && window.HelixAuth && window.HelixDevTools &&
        window.HelixFirebase && window.HelixApp
      );

      return {
        domReadyMs,
        loadMs,
        missingLabels,
        wasCopilotOpen,
        closedOnEscape,
        contrastTokensUpdated: ivoryMuted === '#655d53' && charcoalMuted === '#a1988c',
        coreModulesOk
      };
    })()`);
    assert(
      a11yPerfAudit.missingLabels === 0 && a11yPerfAudit.wasCopilotOpen &&
      a11yPerfAudit.closedOnEscape && a11yPerfAudit.contrastTokensUpdated && a11yPerfAudit.coreModulesOk,
      'A11y, Perf & Regression audit failed: ' + JSON.stringify(a11yPerfAudit)
    );
    logPass('A11Y_PERF_AND_REGRESSION_AUDIT', a11yPerfAudit);

    // Optional real screenshot capture for README documentation
    if (process.env.CAPTURE_SCREENSHOTS === '1') {
      const shotDir = path.join(REPO_ROOT, 'docs', 'screenshots');
      fs.mkdirSync(shotDir, { recursive: true });
      await evalJs(`(async () => {
        await HelixStorage.deleteAllLocalData(HelixApp.currentUser);
        HelixApp.state = HelixStorage.createEmptyUserState();
        HelixApp.customBooks = [];
        HelixApp.state.reading = ['RES-FIC-0020', 'RES-PHI-0012'];
        HelixApp.state.favorites = ['RES-FIC-0020', 'RES-PHI-0012'];
        HelixApp.state.progress['RES-FIC-0020'] = 28;
        HelixApp.state.progress['RES-PHI-0012'] = 14;
        const hInp = document.getElementById('header-search-input');
        if (hInp) hInp.value = '';
        const toast = document.getElementById('toast-notify');
        if (toast) toast.classList.remove('show');
        HelixApp.switchLibTab('reading');
        HelixApp.saveCurrentState();
      })()`);
      await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await evalJs(`HelixApp.applyTheme('ivory'); HelixApp.navigate('home');`);
      await sleep(900);
      await evalJs(`document.getElementById('toast-notify')?.classList.remove('show');`);
      const homeShot = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(shotDir, 'home-desktop.png'), Buffer.from(homeShot.data, 'base64'));

      await evalJs(`HelixReader.openBook('RES-FIC-0020');`);
      await sleep(900);
      await evalJs(`HelixReader.goToChapter(2); HelixReader.setSurface('sepia'); HelixReader.setMode('double');`);
      await sleep(500);
      const readerShot = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(shotDir, 'reader-studio.png'), Buffer.from(readerShot.data, 'base64'));
      await evalJs(`HelixReader.closeReader();`);

      await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await evalJs(`HelixApp.applyTheme('charcoal'); HelixApp.switchLibTab('reading'); HelixApp.navigate('library');`);
      await sleep(700);
      const mobileShot = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(shotDir, 'mobile-library-dark.png'), Buffer.from(mobileShot.data, 'base64'));
      logPass('SCREENSHOTS_CAPTURED', 'Saved home-desktop.png, reader-studio.png, mobile-library-dark.png');
    }

    assert(exceptions.length === 0, 'Runtime JS exceptions detected: ' + exceptions.join(' | '));
    logPass('ZERO_JS_EXCEPTIONS', '0 uncaught runtime exceptions across entire suite');
    console.log('\n🎉 ALL QA SUITE CHECKS PASSED CLEANLY!');
  } finally {
    if (ws) try { ws.close(); } catch (_) {}
    try { chrome.kill('SIGKILL'); } catch (_) {}
    try { server.close(); } catch (_) {}
    await sleep(250);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
}

run().catch((err) => {
  console.error('❌ QA SUITE FAILED:', err);
  process.exit(1);
});
