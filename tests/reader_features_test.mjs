#!/usr/bin/env node
/* ==========================================================================
   Helix Reader v2 — Reader Engine, EPUB Illustrations/Footnotes, Anchor Jump,
   TTS, Themes, PDF, and Offline Reading Verification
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
  '.pdf': 'application/pdf'
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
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
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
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

async function run() {
  const { server, port } = await startStaticServer();
  const cdpPort = 9350 + Math.floor(Math.random() * 400);
  const userDataDir = `/tmp/helix-reader-feat-${Date.now()}`;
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
        exceptions.push(msg.params?.exceptionDetails?.text || 'Runtime exception');
      }
    });

    function cdp(method, params = {}) {
      const id = msgId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    async function evalExpr(expression) {
      const res = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval failed');
      }
      return res.result ? res.result.value : undefined;
    }

    await cdp('Runtime.enable');
    await cdp('Page.enable');
    await sleep(1600);

    // Build real EPUB zip inside browser (uncompressed STORE zip) with embedded PNG image, cross-chapter footnote, inline footnote & blocked script tag
    const epubTest = await evalExpr(`(async () => {
      function makeStoreZip(entries) {
        const enc = new TextEncoder();
        const parts = [];
        const central = [];
        let offset = 0;
        for (const e of entries) {
          const nameBytes = enc.encode(e.name);
          const dataBytes = e.data instanceof Uint8Array ? e.data : enc.encode(e.data);
          const lh = new Uint8Array(30 + nameBytes.length);
          const lv = new DataView(lh.buffer);
          lv.setUint32(0, 0x04034b50, true);
          lv.setUint16(4, 20, true);
          lv.setUint16(8, 0, true);
          lv.setUint32(18, dataBytes.length, true);
          lv.setUint32(22, dataBytes.length, true);
          lv.setUint16(26, nameBytes.length, true);
          lh.set(nameBytes, 30);
          parts.push(lh, dataBytes);

          const ch = new Uint8Array(46 + nameBytes.length);
          const cv = new DataView(ch.buffer);
          cv.setUint32(0, 0x02014b50, true);
          cv.setUint16(4, 20, true);
          cv.setUint16(6, 20, true);
          cv.setUint32(20, dataBytes.length, true);
          cv.setUint32(24, dataBytes.length, true);
          cv.setUint16(28, nameBytes.length, true);
          cv.setUint32(42, offset, true);
          ch.set(nameBytes, 46);
          central.push(ch);
          offset += lh.length + dataBytes.length;
        }
        const cSize = central.reduce((s, c) => s + c.length, 0);
        const eocd = new Uint8Array(22);
        const ev = new DataView(eocd.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, cSize, true);
        ev.setUint32(16, offset, true);
        return new Uint8Array([...parts.flatMap((p) => Array.from(p)), ...central.flatMap((c) => Array.from(c)), ...Array.from(eocd)]);
      }

      const png1x1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
      const containerXml = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
      const opfXml = \`<?xml version="1.0" encoding="UTF-8"?>
        <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
          <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
            <dc:title>EPUB Feature Verification Edition</dc:title>
            <dc:creator>Ada Lovelace</dc:creator>
            <dc:language>en</dc:language>
          </metadata>
          <manifest>
            <item id="img1" href="images/cover.png" media-type="image/png" properties="cover-image"/>
            <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
            <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
          </manifest>
          <spine>
            <itemref idref="ch1"/>
            <itemref idref="ch2"/>
          </spine>
        </package>\`;
      const longFill = Array.from({ length: 18 }, (_, i) => '<p>Paragraph ' + (i + 1) + ' of the verified EPUB edition carefully balances analytical precision with poetic clarity across long multi-page chapters so pagination yields multiple pages cleanly.</p>').join('');
      const ch1Html = \`<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><body>
        <h2>Chapter I: Analytical Engine</h2>
        <figure><img src="../Images/Cover.PNG" alt="Analytical Plate"/><figcaption>Plate 1: Engine Diagram</figcaption></figure>
        <p>The Analytical Engine weaves algebraic patterns<sup><a href="ch2.xhtml#fn1">1</a></sup> just as the Jacquard loom weaves flowers and leaves [Footnote 2: Inline archival clarification note].</p>
        \${longFill}
        <script>window.__helixXssExecuted = true;</script>
      </body></html>\`;
      const ch2Html = \`<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><body>
        <h2>Chapter II: Notes & Endnotes</h2>
        <p>Notes upon the Memoir by L. F. Menabrea cover extensive mathematical sequences and Bernoulli numbers across printed tables.</p>
        <aside id="fn1">Cross-chapter endnote verified: Note A from Ada Lovelace.</aside>
      </body></html>\`;

      const zipBytes = makeStoreZip([
        { name: 'META-INF/container.xml', data: containerXml },
        { name: 'OEBPS/content.opf', data: opfXml },
        { name: 'OEBPS/images/cover.png', data: png1x1 },
        { name: 'OEBPS/text/ch1.xhtml', data: ch1Html },
        { name: 'OEBPS/text/ch2.xhtml', data: ch2Html }
      ]);

      const epubFile = new File([zipBytes], 'analytical-engine-test.epub', { type: 'application/epub+zip' });
      const parsed = await HelixImporter.importFile(epubFile);
      const book = HelixImporter.buildImportedBookObject(parsed);
      delete book._rawBuffer;
      book.printedPages = '248 pp. (1843 Taylor edition)';
      HelixApp.customBooks.unshift(book);
      await HelixStorage.saveCustomBook(book);
      await HelixReader.openBook(book.id, book);

      // Verify Single Page renders embedded image AND footnote controls AND XSS script is blocked
      HelixReader.setMode('paginated');
      await new Promise((r) => setTimeout(r, 150));
      const singleImgs = document.querySelectorAll('#reader-content-text img[src^="data:image/"], #reader-content-text img[src^="blob:"]').length;
      const singlePagerText = document.getElementById('reader-pager-bar')?.textContent || '';

      // Click cross-chapter footnote anchor (#fn1 inside ch2.xhtml while viewing ch1)
      const extAnchor = document.querySelector('#reader-content-text a[data-internal-anchor="fn1"]');
      if (extAnchor) extAnchor.click();
      const crossChapNoteText = document.getElementById('reader-footnote-popover')?.textContent || '';

      // Click inline footnote button [Footnote 2: ...]
      const inlineBtn = document.querySelector('#reader-content-text .fn-inline-btn');
      if (inlineBtn) inlineBtn.click();
      const inlineNoteText = document.getElementById('reader-footnote-popover')?.textContent || '';

      // Double Spread check
      HelixReader.setMode('double');
      await new Promise((r) => setTimeout(r, 150));
      const doubleCols = document.querySelectorAll('#reader-content-text .reader-double-columns').length;
      const doubleImgs = document.querySelectorAll('#reader-content-text img[src^="data:image/"], #reader-content-text img[src^="blob:"]').length;

      // Bookmark exact page/block jump check
      await HelixReader.nextStep();
      await new Promise((r) => setTimeout(r, 100));
      const savedBeforeBm = HelixReader.getReaderStateInfo();
      HelixReader.toggleBookmark();
      await HelixReader.goToChapter(1);
      await new Promise((r) => setTimeout(r, 100));
      HelixReader.toggleDrawer('notes');
      const bmBtn = document.querySelector('#reader-notes-list button');
      if (bmBtn) bmBtn.click();
      await new Promise((r) => setTimeout(r, 120));
      const restoredBm = HelixReader.getReaderStateInfo();

      // Bionic Reading toggle preserves position
      await HelixReader.setBionicIntensity(0.65);
      await new Promise((r) => setTimeout(r, 100));
      const bionicOnHtml = document.querySelectorAll('#reader-content-text strong').length;
      const afterBionicState = HelixReader.getReaderStateInfo();
      await HelixReader.toggleBionic();

      // All 7 Themes + Typography + RTL + Focus + Auto-hide
      const themes = ['paper', 'sepia', 'midnight', 'oled', 'forest', 'grey', 'highcontrast'];
      const themeClasses = [];
      for (const th of themes) {
        HelixReader.setSurface(th);
        if (document.getElementById('reader-shell')?.classList.contains('reader-surface-' + th)) {
          themeClasses.push(th);
        }
      }
      HelixReader.setFontSize(22);
      HelixReader.setLineHeight(1.9);
      HelixReader.setParaSpacing(1.5);
      HelixReader.setPageMargin(44);
      HelixReader.setMaxWidth(760);
      HelixReader.setTextAlign('justify');
      HelixReader.setFontWeight(500);
      HelixReader.setDyslexic(true);
      HelixReader.setDirection('rtl');
      const rtlDir = HelixReader.getReaderStateInfo().direction;
      HelixReader.setDirection('ltr');

      // In-book Worker Search
      const searchInput = document.getElementById('reader-search-input');
      searchInput.value = 'Bernoulli';
      HelixReader.runInBookSearch();
      await new Promise((r) => setTimeout(r, 250));
      const searchHitsText = document.getElementById('reader-search-results')?.textContent || '';

      // TTS & Soundscape Controls + Quick Dictionary
      HelixReader.toggleAudioBar();
      HelixReader.changeAudioSpeed(1.5);
      HelixReader.changeAudioLanguage('en-GB');
      HelixReader.setSleepTimer(15);
      HelixReader.changeSoundscape('rain');
      HelixReader.startAudio();
      HelixReader.nextAudioParagraph();
      HelixReader.prevAudioParagraph();
      HelixReader.pauseAudio();
      HelixReader.stopAudio();
      HelixReader.changeSoundscape('none');
      HelixReader.quickDefineWord('algebraic');
      HelixReader.quickSaveVocab('algebraic');

      return {
        xssBlocked: !window.__helixXssExecuted,
        singleImgs,
        singlePagerText,
        crossChapNoteText,
        inlineNoteText,
        doubleCols,
        doubleImgs,
        savedPage: savedBeforeBm.pageIdx,
        restoredChapter: restoredBm.chapterIdx,
        restoredPage: restoredBm.pageIdx,
        bionicOnHtml,
        bionicPreservedPage: afterBionicState.pageIdx === restoredBm.pageIdx && afterBionicState.chapterIdx === restoredBm.chapterIdx,
        themeCount: new Set(themeClasses).size,
        rtlDir,
        searchMatched: searchHitsText.includes('Bernoulli')
      };
    })()`);

    assert(epubTest.xssBlocked, 'Embedded EPUB <script> tag must not execute');
    assert(epubTest.singleImgs >= 1, 'Case-insensitive ZIP EPUB embedded image did not render in Single Page mode');
    assert(epubTest.singlePagerText.includes('Display Page') && epubTest.singlePagerText.includes('(Reflowable)'), 'Pager bar must label reflowable Display Pages: ' + epubTest.singlePagerText);
    assert(epubTest.crossChapNoteText.includes('Note A from Ada Lovelace'), 'Cross-chapter footnote popover failed: ' + epubTest.crossChapNoteText);
    assert(epubTest.inlineNoteText.includes('Inline archival clarification note'), 'Inline footnote button popover failed: ' + epubTest.inlineNoteText);
    assert(epubTest.doubleCols === 1 && epubTest.doubleImgs >= 1, 'Double spread failed to preserve rich EPUB illustration');
    assert(epubTest.restoredChapter === 0 && epubTest.restoredPage === epubTest.savedPage, `Bookmark jumpToMatch lost exact page (${epubTest.savedPage} -> ${epubTest.restoredPage})`);
    assert(epubTest.bionicOnHtml > 5 && epubTest.bionicPreservedPage, 'Bionic reading toggle or position preservation failed');
    assert(epubTest.themeCount === 7, 'Not all 7 reading themes applied');
    assert(epubTest.rtlDir === 'rtl', 'RTL direction switch failed');
    assert(epubTest.searchMatched, 'In-book search failed to match Bernoulli across chapters');
    console.log('✅ PASS [EPUB_RICH_FEATURES]:', JSON.stringify(epubTest));

    // Verify Offline Save + Delete workflow + Telemetry privacy check on catalog book
    const offlineCheck = await evalExpr(`(async () => {
      const targetBook = HelixApp.masterBooks.find((b) => /pride and prejudice/i.test(b.title)) || HelixApp.masterBooks.find((b) => b.public_domain);
      const targetId = targetBook.id;
      await HelixApp.startOfflineDownload(targetId);
      const statsBefore = await HelixStorage.getOfflineStorageStats();
      const payload = await HelixStorage.getBookText(targetId);
      await HelixReader.openBook(targetId);
      await new Promise((r) => setTimeout(r, 180));
      const catSubtitle = document.getElementById('reader-chapter-subtitle')?.textContent || '';
      await HelixApp.removeOfflineBook(targetId);
      const statsAfter = await HelixStorage.getOfflineStorageStats();
      const logs = HelixTelemetry.getLogs ? HelixTelemetry.getLogs(50) : [];
      const rawLeaked = JSON.stringify(logs).includes('It is a truth universally acknowledged');
      return {
        bookId: targetId,
        savedCount: (statsBefore && statsBefore.records ? statsBefore.records.length : 0),
        hasChapters: Boolean(payload && Array.isArray(payload.chapters) && payload.chapters.length >= 20),
        hasPrintPagesDistinction: catSubtitle.includes('print pp.'),
        removedCleanly: (statsAfter && statsAfter.records ? !statsAfter.records.some((r) => r.id === targetId) : false),
        rawLeaked
      };
    })()`);
    assert(offlineCheck.hasChapters, 'Pride & Prejudice offline bundle must have >= 20 chapters');
    assert(offlineCheck.hasPrintPagesDistinction, 'Catalog book subtitle must show printed edition page count (print pp.)');
    assert(offlineCheck.removedCleanly, 'Offline book removal failed');
    assert(!offlineCheck.rawLeaked, 'Private or book prose leaked into telemetry logs!');
    console.log('✅ PASS [OFFLINE_AND_TELEMETRY_PRIVACY]:', JSON.stringify(offlineCheck));

    // Verify synthetic valid 2-page PDF upload parses through PDF.js and renders canvas + zoom/page controls
    const pdfCheck = await evalExpr(`(async () => {
      function buildMinimalPdf(numPages) {
        const objs = [];
        objs.push('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj');
        const kids = Array.from({ length: numPages }, (_, i) => (3 + i * 2) + ' 0 R').join(' ');
        objs.push('2 0 obj << /Type /Pages /Kids [ ' + kids + ' ] /Count ' + numPages + ' >> endobj');
        for (let i = 0; i < numPages; i++) {
          const pageObj = 3 + i * 2;
          const contObj = 4 + i * 2;
          const streamStr = 'BT /F1 18 Tf 72 720 Td (Helix Reader PDF Verification Page ' + (i + 1) + ') Tj ET';
          objs.push(pageObj + ' 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ' + contObj + ' 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >> endobj');
          objs.push(contObj + ' 0 obj << /Length ' + streamStr.length + ' >> stream\\n' + streamStr + '\\nendstream endobj');
        }
        let body = '%PDF-1.4\\n';
        const offsets = [0];
        for (const o of objs) {
          offsets.push(body.length);
          body += o + '\\n';
        }
        const xrefStart = body.length;
        body += 'xref\\n0 ' + (objs.length + 1) + '\\n0000000000 65535 f \\n';
        for (let i = 1; i < offsets.length; i++) {
          body += String(offsets[i]).padStart(10, '0') + ' 00000 n \\n';
        }
        body += 'trailer << /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\\nstartxref\\n' + xrefStart + '\\n%%EOF';
        return new TextEncoder().encode(body);
      }

      const pdfFile = new File([buildMinimalPdf(2)], 'helix-test.pdf', { type: 'application/pdf' });
      const parsedPdf = await HelixImporter.importFile(pdfFile);
      const pdfBook = HelixImporter.buildImportedBookObject(parsedPdf);
      const rawBuf = pdfBook._rawBuffer;
      delete pdfBook._rawBuffer;
      if (rawBuf) {
        await HelixStorage.saveBookFile(pdfBook.id, rawBuf, { title: pdfBook.title, format: pdfBook.importFormat });
      }
      HelixApp.customBooks.unshift(pdfBook);
      await HelixStorage.saveCustomBook(pdfBook);
      await HelixReader.openBook(pdfBook.id, pdfBook);
      await new Promise((r) => setTimeout(r, 450));
      const hasCanvas = document.querySelectorAll('#reader-pdf-stage canvas').length > 0;
      const controlsVisible = document.getElementById('reader-pdf-controls')?.style.display !== 'none';
      const initialPdfPage = HelixReader.getReaderStateInfo().pdfPage;
      await HelixReader.nextStep();
      await new Promise((r) => setTimeout(r, 250));
      const nextPdfPage = HelixReader.getReaderStateInfo().pdfPage;
      await HelixReader.zoomPdf(0.2);
      await HelixReader.resetPdfZoom();
      await HelixReader.prevStep();
      return {
        pages: parsedPdf.chapters.length,
        hasCanvas,
        controlsVisible,
        turnedPage: initialPdfPage === 1 && nextPdfPage === 2,
        extractedPageText: parsedPdf.chapters[0]?.paragraphs?.join(' ') || ''
      };
    })()`);
    assert(pdfCheck.pages === 2 && pdfCheck.hasCanvas && pdfCheck.controlsVisible && pdfCheck.turnedPage, 'PDF import/canvas/page-turn failed: ' + JSON.stringify(pdfCheck));
    console.log('✅ PASS [PDF_IMPORT_RENDER_CONTROLS]:', JSON.stringify(pdfCheck));

    assert(exceptions.length === 0, `Uncaught page exceptions: ${exceptions.join('; ')}`);
    console.log('🎉 ALL READER ENGINE FEATURE CHECKS PASSED (ZERO CONSOLE EXCEPTIONS)');
  } finally {
    try { ws?.close(); } catch (_) {}
    chrome.kill('SIGKILL');
    server.close();
  }
}

run().catch((err) => {
  console.error('❌ READER FEATURES TEST FAILED:', err);
  process.exit(1);
});
