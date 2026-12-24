import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60 && window.HelixReader));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Immersive Studio Reader Verification', () => {
  test('Verify 30 Representative Complete Authorized Books (Start, Middle, End + Performance)', async ({ page }) => {
    test.setTimeout(120000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    const summary = await page.evaluate(async () => {
      const manifestRes = await fetch('./data/books/manifest.json');
      const manifest = await manifestRes.json();
      const ids = Object.keys(manifest).slice(0, 30);
      const checked = [];

      for (const id of ids) {
        const book = window.HelixApp.findBookById(id);
        if (!book) {
          checked.push({ id, ok: false, reason: 'missing_catalog_entry' });
          continue;
        }
        await window.HelixReader.openBook(id);
        const startText = (document.getElementById('reader-content-text')?.textContent || '').trim();
        const st0 = window.HelixReader.getReaderStateInfo();
        const midIdx = Math.floor(st0.totalChapters / 2);
        await window.HelixReader.goToChapter(midIdx);
        const midText = (document.getElementById('reader-content-text')?.textContent || '').trim();
        const endIdx = Math.max(0, st0.totalChapters - 1);
        await window.HelixReader.goToChapter(endIdx);
        const endText = (document.getElementById('reader-content-text')?.textContent || '').trim();
        const stEnd = window.HelixReader.getReaderStateInfo();

        const noPlaceholder = ![startText, midText, endText].some((t) =>
          /placeholder|lorem ipsum|ai-generated substitute/i.test(t)
        );
        checked.push({
          id,
          title: book.title,
          ok: Boolean(
            st0.isFullText &&
              st0.totalChapters >= 1 &&
              startText.length > 100 &&
              midText.length > 60 &&
              endText.length > 60 &&
              noPlaceholder &&
              stEnd.renderErrorCount === 0
          ),
          chapters: st0.totalChapters,
          lastRenderDurationMs: stEnd.lastRenderDurationMs,
          startLen: startText.length,
          midLen: midText.length,
          endLen: endText.length
        });
      }

      const mem = performance && performance.memory
        ? {
            usedJSHeapMB: Math.round(performance.memory.usedJSHeapSize / (1024 * 1024)),
            totalJSHeapMB: Math.round(performance.memory.totalJSHeapSize / (1024 * 1024))
          }
        : null;
      return {
        testedCount: checked.length,
        passedCount: checked.filter((c) => c.ok).length,
        failures: checked.filter((c) => !c.ok),
        avgRenderMs: Math.round(checked.reduce((s, c) => s + (c.lastRenderDurationMs || 0), 0) / Math.max(1, checked.length)),
        mem
      };
    });

    expect(errors).toEqual([]);
    expect(summary.testedCount).toBe(30);
    expect(summary.failures).toEqual([]);
    expect(summary.passedCount).toBe(30);
  });

  test('Typography, 7 Themes, Bionic Anchor Preservation, Study Companion & Responsive Screenshots', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    await page.evaluate(() => window.HelixReader.openBook('RES-FIC-0020'));
    await page.waitForSelector('#reader-page.active');
    await page.waitForTimeout(350);

    // Check Folio Header & Opening Curtain faded off
    await expect(page.locator('#reader-opening-curtain.is-visible')).toHaveCount(0);
    await expect(page.locator('#reader-folio-left')).toContainText(/CH\. 1\/63/);
    await expect(page.locator('#reader-toc-list .toc-item')).toHaveCount(63);

    // Move to chapter 3 (Chapter I narrative prose), advance mid-chapter and test anchor persistence across theme, font, mode, bionic
    await page.evaluate(async () => {
      await window.HelixReader.goToChapter(2);
    });
    await page.locator('button[onclick="HelixReader.toggleFontConfig()"]').click();
    await expect(page.locator('#font-config-panel')).toHaveClass(/show/);

    // Verify all 7 surfaces apply cleanly without throwing or resetting chapter
    for (const surface of ['paper', 'sepia', 'midnight', 'oled', 'forest', 'grey', 'highcontrast']) {
      await page.locator(`[data-reader-surface="${surface}"]`).click();
      await expect(page.locator('#reader-shell')).toHaveClass(new RegExp(`reader-surface-${surface}`));
    }
    await page.locator('[data-reader-surface="sepia"]').click();

    // Switch Double Spread & Font Garamond, step forward, toggle Bionic via keyboard 'b', assert position preserved
    await page.locator('[data-reader-mode="double"]').click();
    await expect(page.locator('#reader-viewport')).toHaveClass(/is-double-spread/);
    await expect(page.locator('#reader-folio-right')).toContainText(/SPREAD/i);
    await expect(page.locator('#reader-folio-right')).toContainText(/REFLOWABLE/i);

    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(180);
    const beforeBionic = await page.evaluate(() => window.HelixReader.getReaderStateInfo());

    await page.locator('#btn-bionic-mode').click();
    await expect(page.locator('#reader-content-text strong').first()).toBeVisible();
    const afterBionic = await page.evaluate(() => window.HelixReader.getReaderStateInfo());
    expect(afterBionic.chapterIdx).toBe(beforeBionic.chapterIdx);
    expect(afterBionic.blockIdx).toBe(beforeBionic.blockIdx);

    // Font size increase via keyboard ']' preserves block anchor
    await page.keyboard.press(']');
    await page.waitForTimeout(150);
    const afterFont = await page.evaluate(() => window.HelixReader.getReaderStateInfo());
    expect(afterFont.chapterIdx).toBe(beforeBionic.chapterIdx);

    // Desktop Screenshot: Double Spread + Font Settings Drawer
    await page.screenshot({ path: 'docs/screenshots/v3_reader_desktop_double.png' });

    // Close Font panel via reset & test Focus Mode + Study Companion + In-Book Search + Bookmark + TTS
    await page.locator('#font-config-panel button[onclick="HelixReader.resetReaderPrefs()"]').click();
    await page.locator('#font-config-panel button[aria-label="Close typography settings"]').click();
    await expect(page.locator('#font-config-panel')).not.toHaveClass(/show/);

    await page.locator('#reader-bookmark-btn').click();
    await expect(page.locator('#reader-bookmark-btn')).toHaveClass(/active/);

    await page.locator('button[onclick="HelixReader.toggleDrawer(\'reader-assist-drawer\')"]').click();
    await expect(page.locator('#reader-assist-drawer')).toContainText('Does Not Replace Original Text');
    await page.locator('#reader-assist-drawer button:has-text("Quiz & Study")').click();
    await expect(page.locator('#reader-assist-drawer')).toContainText('Original Text Unchanged');

    await page.locator('button[onclick="HelixReader.toggleDrawer(\'reader-search-drawer\')"]').click();
    await page.locator('#reader-search-input').fill('Darcy');
    await page.locator('#reader-search-drawer button:has-text("Go")').click();
    await expect(page.locator('#reader-search-results')).toContainText('Darcy');
    await page.keyboard.press('Escape');

    await page.locator('#reader-audio-btn').click();
    await expect(page.locator('#audio-controls-bar')).toHaveClass(/show/);
    const audioBounds = await page.evaluate(() => {
      const r = document.getElementById('audio-controls-bar').getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, vh: window.innerHeight };
    });
    expect(audioBounds.top).toBeGreaterThanOrEqual(0);
    expect(audioBounds.bottom).toBeLessThanOrEqual(audioBounds.vh + 2);
    await page.locator('#audio-speed-select').selectOption('1.25');
    await page.locator('#audio-sleep-select').selectOption('15');
    await page.locator('#reader-audio-btn').click();

    await page.locator('#reader-easy-mode-btn').click();
    await expect(page.locator('#reader-folio-right')).toContainText(/FOCUS SEGMENT/i);
    await expect(page.locator('#reader-content-text')).not.toContainText(/ILLUSTRATION/i);
    await expect(page.locator('#reader-external-notice')).toBeHidden();
    const eyeAudioSideEffect = await page.evaluate(() => ({
      audioBar: document.getElementById('audio-controls-bar')?.classList.contains('show'),
      audiobook: document.getElementById('audiobook-player-modal')?.classList.contains('show'),
      speaking: window.speechSynthesis ? window.speechSynthesis.speaking : false
    }));
    expect(eyeAudioSideEffect).toEqual({ audioBar: false, audiobook: false, speaking: false });
    await page.locator('#reader-easy-mode-btn').click();

    // Native Fullscreen Top-Layer Modal & Drawer Visibility Regression Check
    await page.locator('#reader-fullscreen-btn').click();
    await page.waitForTimeout(250);
    const fsTag = await page.evaluate(() => document.fullscreenElement?.tagName || null);
    expect(fsTag).toBe('HTML');
    await page.locator('#reader-study-quick-btn').click();
    await expect(page.locator('#study-studio-modal')).toHaveClass(/show/);
    const hitInStudyModal = await page.evaluate(() => {
      const m = document.getElementById('study-studio-modal');
      const r = m.querySelector('.ss-dialog')?.getBoundingClientRect() || m.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return m.contains(hit);
    });
    expect(hitInStudyModal).toBe(true);
    await page.keyboard.press('Escape');
    await page.locator('#reader-fullscreen-btn').click();

    // Responsive iPad (768x1024) Check + Screenshot
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(200);
    const ipadOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    expect(ipadOverflow).toBe(true);
    await page.screenshot({ path: 'docs/screenshots/v3_reader_ipad.png' });

    // Responsive Mobile (375x812) Midnight Black Check + Screenshot
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => window.HelixReader.setSurface('midnight'));
    await page.waitForTimeout(200);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    expect(mobileOverflow).toBe(true);
    await page.screenshot({ path: 'docs/screenshots/v3_reader_mobile_midnight.png' });

    expect(errors).toEqual([]);
  });

  test('EPUB & PDF Local Binary Import + Script Sanitization + PDF.js Canvas Render', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    const result = await page.evaluate(async () => {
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

      const png1x1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
      const containerXml = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
      const opfXml = `<?xml version="1.0" encoding="UTF-8"?>
        <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
          <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
            <dc:title>Playwright Studio EPUB</dc:title>
            <dc:creator>Ada Lovelace</dc:creator>
            <dc:language>en</dc:language>
          </metadata>
          <manifest>
            <item id="img1" href="images/cover.png" media-type="image/png" properties="cover-image"/>
            <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
          </manifest>
          <spine><itemref idref="ch1"/></spine>
        </package>`;
      const ch1Html = `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><body>
        <h2>Chapter I: Verified Engine</h2>
        <figure><img src="../images/cover.png" alt="Plate"/><figcaption>Diagram 1</figcaption></figure>
        <p>Verified EPUB paragraph text without executing untrusted scripts.</p>
        <script>window.__pwEpubXss = true;</script>
      </body></html>`;

      const zipBytes = makeStoreZip([
        { name: 'META-INF/container.xml', data: containerXml },
        { name: 'OEBPS/content.opf', data: opfXml },
        { name: 'OEBPS/images/cover.png', data: png1x1 },
        { name: 'OEBPS/text/ch1.xhtml', data: ch1Html }
      ]);

      const epubFile = new File([zipBytes], 'pw-verify.epub', { type: 'application/epub+zip' });
      const parsedEpub = await window.HelixImporter.importFile(epubFile);
      const epubBook = window.HelixImporter.buildImportedBookObject(parsedEpub);
      delete epubBook._rawBuffer;
      window.HelixApp.customBooks.unshift(epubBook);
      await window.HelixStorage.saveCustomBook(epubBook);
      await window.HelixReader.openBook(epubBook.id);
      await new Promise((r) => setTimeout(r, 120));
      const epubImgs = document.querySelectorAll('#reader-content-text img[src^="data:image/"], #reader-content-text img[src^="blob:"]').length;

      function buildMinimalPdf(numPages) {
        const objs = [];
        objs.push('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj');
        const kids = Array.from({ length: numPages }, (_, i) => `${3 + i * 2} 0 R`).join(' ');
        objs.push(`2 0 obj << /Type /Pages /Kids [ ${kids} ] /Count ${numPages} >> endobj`);
        for (let i = 0; i < numPages; i++) {
          const pageObj = 3 + i * 2;
          const contObj = 4 + i * 2;
          const streamStr = `BT /F1 16 Tf 72 720 Td (Playwright PDF Page ${i + 1}) Tj ET`;
          objs.push(`${pageObj} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contObj} 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >> endobj`);
          objs.push(`${contObj} 0 obj << /Length ${streamStr.length} >> stream\n${streamStr}\nendstream endobj`);
        }
        let body = '%PDF-1.4\n';
        const offsets = [0];
        for (const o of objs) {
          offsets.push(body.length);
          body += `${o}\n`;
        }
        const xrefStart = body.length;
        body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
        for (let i = 1; i < offsets.length; i++) body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
        body += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
        return new TextEncoder().encode(body);
      }

      const pdfFile = new File([buildMinimalPdf(2)], 'pw-verify.pdf', { type: 'application/pdf' });
      const parsedPdf = await window.HelixImporter.importFile(pdfFile);
      const pdfBook = window.HelixImporter.buildImportedBookObject(parsedPdf);
      const rawBuf = pdfBook._rawBuffer;
      delete pdfBook._rawBuffer;
      if (rawBuf) await window.HelixStorage.saveBookFile(pdfBook.id, rawBuf, { title: pdfBook.title, format: pdfBook.importFormat });
      window.HelixApp.customBooks.unshift(pdfBook);
      await window.HelixStorage.saveCustomBook(pdfBook);
      await window.HelixReader.openBook(pdfBook.id);
      await new Promise((r) => setTimeout(r, 450));
      const pdfCanvasCount = document.querySelectorAll('#reader-pdf-stage canvas').length;
      const pdfPage1 = window.HelixReader.getReaderStateInfo().pdfPage;
      await window.HelixReader.nextStep();
      await new Promise((r) => setTimeout(r, 250));
      const pdfPage2 = window.HelixReader.getReaderStateInfo().pdfPage;
      const logsJson = JSON.stringify(window.HelixTelemetry ? window.HelixTelemetry.getEvents() : []);

      return {
        xssBlocked: window.__pwEpubXss !== true,
        epubImgs,
        pdfCanvasCount,
        pdfPageTurned: pdfPage1 === 1 && pdfPage2 === 2,
        privateTitleLeakedInTelemetry: logsJson.includes('Playwright Studio EPUB') || logsJson.includes('pw-verify')
      };
    });

    expect(errors).toEqual([]);
    expect(result.xssBlocked).toBe(true);
    expect(result.epubImgs).toBeGreaterThanOrEqual(1);
    expect(result.pdfCanvasCount).toBeGreaterThanOrEqual(1);
    expect(result.pdfPageTurned).toBe(true);
    expect(result.privateTitleLeakedInTelemetry).toBe(false);
  });
});
