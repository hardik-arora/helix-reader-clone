/* ==========================================================================
   Helix Reader v2 — Full-Featured Reflowable & Fixed-Layout Reading Engine
   Supports EPUB (CFI/CSS/Images), PDF (PDF.js Canvas), Sanitized HTML, and
   Plain Text; Layout-Aware Paginated & Continuous Scroll modes; Reading
   Location Anchors; Touch Swipe; Keyboard Nav; Time Remaining; Footnotes;
   Bookmarks; Highlights; Margin Notes; Fullscreen; TTS & Soundscapes.
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml, sanitizeUrl, sanitizeBookHtml } = global.HelixSecurity;

  let activeBook = null;
  let activePayload = null;
  let activeChapterIdx = 0;
  let activePageIdx = 0;
  let activeAnchorBlockIdx = 0;
  let chapterPages = []; // Array of arrays of { idx, text, html? }
  let easyActiveIdx = 0;

  // PDF State
  let activePdfDoc = null;
  let activePdfPage = 1;
  let activePdfScale = 1.0;

  // TTS & Audio State
  const ttsSynth = global.speechSynthesis || null;
  let isAudioPlaying = false;
  let isAudioPaused = false;
  let spokenParagraphs = [];
  let activeSpokenIndex = 0;
  let audioSpeed = 1.0;
  let selectedVoiceGender = 'female';
  let availableVoices = [];

  // Web Audio Soundscape State
  let audioCtx = null;
  let soundNodes = [];
  let soundMasterGain = null;

  // Selection & Touch State
  let lastSelectionText = '';
  let touchStartX = 0;
  let touchStartY = 0;
  let resizeTimer = null;

  function getApp() {
    return global.HelixApp;
  }

  function getState() {
    return getApp().state;
  }

  function getPrefs() {
    const st = getState();
    if (!st.readerPrefs) {
      st.readerPrefs = { ...global.HelixStorage.defaultReaderPrefs };
    }
    return st.readerPrefs;
  }

  function applyReaderPreferences() {
    const prefs = getPrefs();
    const shell = document.getElementById('reader-shell');
    const contentEl = document.getElementById('reader-content-text');
    if (!shell || !contentEl) return;

    shell.classList.remove(
      'reader-surface-paper',
      'reader-surface-ivory',
      'reader-surface-sepia',
      'reader-surface-parchment',
      'reader-surface-sage',
      'reader-surface-charcoal',
      'reader-surface-slate',
      'reader-surface-oled'
    );
    if (prefs.surface && prefs.surface !== 'match') {
      shell.classList.add(`reader-surface-${prefs.surface}`);
    }

    const fontMap = {
      lora: "'Lora', Georgia, serif",
      garamond: "'EB Garamond', Georgia, serif",
      inter: "'Inter', sans-serif",
      mono: "'JetBrains Mono', monospace"
    };
    shell.style.setProperty('--reader-active-font', fontMap[prefs.fontFamily] || fontMap.lora);
    shell.style.setProperty('--reader-max-width', `${prefs.maxWidth || 720}px`);

    contentEl.style.fontSize = `${prefs.fontSize || 19}px`;
    contentEl.style.lineHeight = String(prefs.lineHeight || 1.85);
    contentEl.style.textAlign = prefs.textAlign || 'left';
    contentEl.classList.toggle('dyslexic-font', Boolean(prefs.dyslexic));

    const fsLabel = document.getElementById('font-size-val');
    if (fsLabel) fsLabel.textContent = `${prefs.fontSize || 19}px`;

    const rulerHeightLbl = document.getElementById('ruler-height-val-panel');
    if (rulerHeightLbl) rulerHeightLbl.textContent = `${prefs.rulerHeight || 48}px`;

    const ruler = document.getElementById('focus-ruler-overlay');
    if (ruler) {
      ruler.style.height = `${prefs.rulerHeight || 48}px`;
      ruler.style.display = prefs.ruler ? 'block' : 'none';
    }

    syncControlButtons();
  }

  function syncControlButtons() {
    const prefs = getPrefs();
    document.querySelectorAll('[data-reader-surface]').forEach((el) => {
      el.classList.toggle('active', el.dataset.readerSurface === prefs.surface);
    });
    document.querySelectorAll('[data-reader-font]').forEach((el) => {
      el.classList.toggle('active', el.dataset.readerFont === prefs.fontFamily);
    });
    document.querySelectorAll('[data-reader-spacing]').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.readerSpacing) === Number(prefs.lineHeight));
    });
    document.querySelectorAll('[data-reader-width]').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.readerWidth) === Number(prefs.maxWidth));
    });
    document.querySelectorAll('[data-reader-align]').forEach((el) => {
      el.classList.toggle('active', el.dataset.readerAlign === prefs.textAlign);
    });
    document.querySelectorAll('[data-reader-mode]').forEach((el) => {
      el.classList.toggle('active', el.dataset.readerMode === prefs.mode);
    });

    const btnDys = document.getElementById('profile-dys');
    const btnStd = document.getElementById('profile-std');
    if (btnDys) btnDys.classList.toggle('active', Boolean(prefs.dyslexic));
    if (btnStd) btnStd.classList.toggle('active', !prefs.dyslexic);

    const btnBionic = document.getElementById('btn-bionic-mode');
    if (btnBionic) btnBionic.classList.toggle('active', Boolean(prefs.bionic));

    const btnRuler = document.getElementById('btn-focus-ruler');
    if (btnRuler) btnRuler.classList.toggle('active', Boolean(prefs.ruler));

    const btnEasy = document.getElementById('reader-easy-mode-btn');
    if (btnEasy) btnEasy.classList.toggle('active', Boolean(prefs.easyMode));

    const btnFs = document.getElementById('reader-fullscreen-btn');
    if (btnFs) btnFs.classList.toggle('active', Boolean(document.fullscreenElement));
  }

  // ── Layout-Aware Reflowable Pagination ──
  function computeViewportBudgetHeight() {
    return Math.max(360, Math.min(920, (window.innerHeight || 800) - 245));
  }

  function computeLayoutPages(blocks, prefs) {
    if (!blocks || blocks.length === 0) return [[]];
    const widthPx = Math.min((prefs.maxWidth || 720), Math.max(280, (window.innerWidth || 800) - 48));
    const fontSize = prefs.fontSize || 19;
    const lineHeight = prefs.lineHeight || 1.85;
    const linePx = fontSize * lineHeight;
    const avgCharWidth = fontSize * (prefs.dyslexic ? 0.56 : 0.49);
    const charsPerLine = Math.max(22, Math.floor(widthPx / avgCharWidth));
    const budgetPx = computeViewportBudgetHeight();
    const paraGapPx = Math.round(fontSize * 0.95);

    const pages = [];
    let current = [];
    let usedPx = 0;

    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const len = (b.text || '').length;
      const estLines = Math.max(1, Math.ceil(len / charsPerLine));
      const blockPx = estLines * linePx + paraGapPx;

      if (current.length > 0 && usedPx + blockPx > budgetPx) {
        pages.push(current);
        current = [b];
        usedPx = blockPx;
      } else {
        current.push(b);
        usedPx += blockPx;
      }
    }
    if (current.length > 0) pages.push(current);
    return pages.length > 0 ? pages : [[]];
  }

  function findPageIndexForBlock(pages, blockIdx) {
    if (!pages || pages.length === 0) return 0;
    for (let p = 0; p < pages.length; p++) {
      if (pages[p].some((b) => b.idx === blockIdx)) return p;
      const lastInPage = pages[p][pages[p].length - 1];
      if (lastInPage && lastInPage.idx >= blockIdx) return p;
    }
    return 0;
  }

  function captureVisibleBlockAnchor() {
    if (activeBook && activeBook.importFormat === 'pdf') return activePdfPage;
    const prefs = getPrefs();
    if (prefs.mode === 'paginated' && chapterPages[activePageIdx] && chapterPages[activePageIdx][0]) {
      return chapterPages[activePageIdx][0].idx;
    }
    if (prefs.easyMode) return easyActiveIdx;

    const nodes = document.querySelectorAll('#reader-content-text [data-block-idx]');
    for (const n of nodes) {
      const rect = n.getBoundingClientRect();
      if (rect.bottom >= 72) {
        const val = parseInt(n.dataset.blockIdx, 10);
        return isNaN(val) ? 0 : val;
      }
    }
    return activeAnchorBlockIdx || 0;
  }

  function persistReadingLocation(pct) {
    if (!activeBook || !activePayload) return;
    const st = getState();
    if (!st.readingLocations) st.readingLocations = {};
    if (!st.chapterIndex) st.chapterIndex = {};
    st.chapterIndex[activeBook.id] = activeChapterIdx;

    const blockIdx = captureVisibleBlockAnchor();
    activeAnchorBlockIdx = blockIdx;
    const ch = activePayload.chapters[activeChapterIdx] || {};
    const cfi = ch.cfiBase ? `${ch.cfiBase}/4/${(blockIdx + 1) * 2}` : '';

    st.readingLocations[activeBook.id] = {
      chapterIdx: activeChapterIdx,
      blockIdx,
      pageIdx: activePageIdx,
      totalDisplayPages: chapterPages.length || 1,
      pdfPage: activePdfPage,
      cfi,
      pct,
      scrollY: Math.round(window.scrollY || 0),
      updatedAt: new Date().toISOString()
    };
    st.progress[activeBook.id] = pct;
    getApp().saveCurrentState();
  }

  function formatBionicText(plainText) {
    return plainText
      .split(/(\s+)/)
      .map((tok) => {
        if (/^\s+$/.test(tok) || tok.length <= 1) return escapeHtml(tok);
        const splitIdx = Math.max(1, Math.ceil(tok.length * 0.45));
        return `<strong>${escapeHtml(tok.slice(0, splitIdx))}</strong>${escapeHtml(tok.slice(splitIdx))}`;
      })
      .join('');
  }

  function renderParagraphHtml(text, paraIdx, bookHighlights) {
    const illMatch = String(text || '').match(/^\[Illustration(?::\s*(.+?))?\]$/i);
    if (illMatch) {
      const cap = (illMatch[1] || 'Editorial Illustration Plate').trim();
      return `<figure class="reader-illustration"><div class="ill-badge">🖼 Illustration</div><figcaption>${escapeHtml(cap)}</figcaption></figure>`;
    }

    const prefs = getPrefs();
    if (prefs.bionic) {
      return formatBionicText(text);
    }

    const matches = bookHighlights.filter((h) => h.text && text.includes(h.text));
    if (matches.length > 0) {
      let safe = escapeHtml(text);
      for (const hl of matches) {
        const safeQuote = escapeHtml(hl.text);
        const colorCls = ['yellow', 'green', 'blue', 'pink'].includes(hl.color) ? hl.color : 'yellow';
        safe = safe.replace(
          safeQuote,
          `<mark class="helix-hl helix-hl-${colorCls}" title="Saved highlight">${safeQuote}</mark>`
        );
      }
      return safe;
    }

    const tokens = text.split(/(\s+)/);
    let charPos = 0;
    return tokens
      .map((tok) => {
        if (/^\s+$/.test(tok) || !tok) {
          charPos += tok.length;
          return tok;
        }
        const len = tok.length;
        const html = `<span class="reader-word" id="rw-${paraIdx}-${charPos}" data-char="${charPos}" data-len="${len}">${escapeHtml(tok)}</span>`;
        charPos += len;
        return html;
      })
      .join('');
  }

  function computeRemainingBookStats() {
    if (!activePayload || !activePayload.chapters) return { totalWords: 0, remainingWords: 0, estTotalMin: 0, estRemMin: 0 };
    let totalWords = 0;
    let remainingWords = 0;
    const chLen = activePayload.chapters.length;
    const prefs = getPrefs();

    for (let i = 0; i < chLen; i++) {
      const c = activePayload.chapters[i];
      const cw = c.wordCount || (Array.isArray(c.paragraphs) ? c.paragraphs.join(' ').split(/\s+/).filter(Boolean).length : 450);
      totalWords += cw;
      if (i > activeChapterIdx) {
        remainingWords += cw;
      } else if (i === activeChapterIdx) {
        let ratioLeft = 1;
        if (prefs.mode === 'paginated' && chapterPages.length > 0) {
          ratioLeft = Math.max(0, (chapterPages.length - activePageIdx) / chapterPages.length);
        } else if (prefs.easyMode && Array.isArray(c.paragraphs) && c.paragraphs.length > 0) {
          ratioLeft = Math.max(0, (c.paragraphs.length - easyActiveIdx) / c.paragraphs.length);
        }
        remainingWords += Math.round(cw * ratioLeft);
      }
    }
    return {
      totalWords,
      remainingWords,
      estTotalMin: Math.max(1, Math.round(totalWords / 220)),
      estRemMin: Math.max(1, Math.round(remainingWords / 220))
    };
  }

  function formatDurationLabel(mins) {
    if (mins < 60) return `~${mins} min left`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return `~${hrs}h ${rem}m left`;
  }

  // ── Open Book Entry Point ──
  async function openBook(bookId) {
    const app = getApp();
    const book = app.findBookById(bookId);
    if (!book) return;

    activeBook = book;
    activePdfDoc = null;
    const st = getState();
    if (!st.reading.includes(bookId)) st.reading.unshift(bookId);
    if (!st.libraryBooks) st.libraryBooks = [];
    if (!st.libraryBooks.includes(bookId)) st.libraryBooks.unshift(bookId);
    if (!st.recentBooks) st.recentBooks = [];
    st.recentBooks = [bookId, ...st.recentBooks.filter((id) => id !== bookId)].slice(0, 12);

    const savedLoc = (st.readingLocations && st.readingLocations[bookId]) || null;
    activeChapterIdx = savedLoc ? (savedLoc.chapterIdx || 0) : (st.chapterIndex[bookId] || 0);
    activeAnchorBlockIdx = savedLoc ? (savedLoc.blockIdx || 0) : 0;
    activePageIdx = savedLoc ? (savedLoc.pageIdx || 0) : 0;
    activePdfPage = savedLoc ? (savedLoc.pdfPage || 1) : 1;
    easyActiveIdx = savedLoc && getPrefs().easyMode ? (savedLoc.blockIdx || 0) : 0;
    app.saveCurrentState();

    document.body.classList.add('in-reader');
    app.showReaderView();
    applyReaderPreferences();

    document.getElementById('reader-book-title').textContent = book.title;
    document.getElementById('reader-display-title').textContent = book.title;
    document.getElementById('reader-chapter-subtitle').textContent = `${book.author} · Loading edition...`;

    const contentEl = document.getElementById('reader-content-text');
    const pdfStage = document.getElementById('reader-pdf-stage');
    const pdfCtrls = document.getElementById('reader-pdf-controls');
    if (pdfStage) { pdfStage.style.display = 'none'; pdfStage.innerHTML = ''; }
    if (pdfCtrls) pdfCtrls.style.display = 'none';
    contentEl.style.display = 'block';
    contentEl.innerHTML = `
      <div style="text-align:center; padding: 3.5rem 1rem;">
        <div class="spinner"></div>
        <p style="opacity:0.75; font-size:0.9rem;">Retrieving verified edition &amp; calibrating reading layout...</p>
      </div>
    `;

    activePayload = await global.HelixAPI.fetchLegalFullText(book);
    if (!activeBook || activeBook.id !== book.id) return;

    // PDF Binary Handling via PDF.js
    if (book.importFormat === 'pdf') {
      const openedPdf = await tryOpenPdfBinary(book);
      if (openedPdf) {
        renderTocDrawer();
        renderAnnotationsDrawer();
        updateBookmarkButton();
        return;
      }
    }

    if (activeChapterIdx >= activePayload.chapters.length) {
      activeChapterIdx = 0;
      activeAnchorBlockIdx = 0;
      activePageIdx = 0;
    }

    await renderActiveChapter(Boolean(savedLoc && savedLoc.blockIdx > 0));
    renderTocDrawer();
    renderAnnotationsDrawer();
    updateBookmarkButton();
  }

  // ── PDF.js Canvas Renderer ──
  async function tryOpenPdfBinary(book) {
    try {
      const fileRec = book._rawBuffer
        ? { buffer: book._rawBuffer }
        : await global.HelixStorage.getBookFile(book.id);
      if (!fileRec || !fileRec.buffer) return false;

      const pdfjs = await global.HelixImporter.ensurePdfJsLoaded();
      activePdfDoc = await pdfjs.getDocument({ data: fileRec.buffer.slice(0) }).promise;
      activePdfPage = Math.max(1, Math.min(activePdfDoc.numPages, activePdfPage || 1));
      await renderPdfView();
      return true;
    } catch (e) {
      getApp().showNotification(`PDF rendering fallback to text: ${e.message}`);
      return false;
    }
  }

  async function renderPdfView() {
    if (!activePdfDoc || !activeBook) return;
    const contentEl = document.getElementById('reader-content-text');
    const pdfStage = document.getElementById('reader-pdf-stage');
    const pdfCtrls = document.getElementById('reader-pdf-controls');
    const pagerEl = document.getElementById('reader-pager-bar');
    if (!pdfStage || !contentEl) return;

    contentEl.style.display = 'none';
    pdfStage.style.display = 'flex';
    if (pdfCtrls) pdfCtrls.style.display = 'flex';

    const total = activePdfDoc.numPages;
    activeChapterIdx = activePdfPage - 1;
    const prefs = getPrefs();

    const zoomLabel = document.getElementById('pdf-zoom-val');
    if (zoomLabel) zoomLabel.textContent = `${Math.round(activePdfScale * 100)}%`;

    document.getElementById('reader-display-title').textContent = `${activeBook.title}`;
    document.getElementById('reader-chapter-subtitle').innerHTML = `
      <span>${escapeHtml(activeBook.author)}</span>
      <span>PDF Page ${activePdfPage} of ${total}</span>
      <span>Personal PDF Studio</span>
    `;

    pdfStage.innerHTML = '';
    const pagesToRender = prefs.mode === 'scroll'
      ? Array.from({ length: Math.min(total, 6) }, (_, k) => Math.min(total, activePdfPage + k)).filter((v, i, a) => a.indexOf(v) === i)
      : [activePdfPage];

    const containerW = Math.min(880, Math.max(290, (window.innerWidth || 800) - 56));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    for (const pNum of pagesToRender) {
      const page = await activePdfDoc.getPage(pNum);
      const baseVp = page.getViewport({ scale: 1 });
      const fitScale = (containerW / baseVp.width) * activePdfScale;
      const vp = page.getViewport({ scale: fitScale });

      const wrap = document.createElement('div');
      wrap.className = 'pdf-page-wrap';
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${Math.floor(vp.width)}px`;
      canvas.style.height = `${Math.floor(vp.height)}px`;
      canvas.style.borderRadius = '8px';
      canvas.style.boxShadow = '0 4px 18px rgba(0,0,0,0.14)';
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      wrap.appendChild(canvas);
      pdfStage.appendChild(wrap);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    }

    if (pagerEl) {
      pagerEl.style.display = 'flex';
      pagerEl.innerHTML = `
        <button class="btn-secondary btn-sm" onclick="HelixReader.prevStep()" ${activePdfPage <= 1 ? 'disabled style="opacity:0.4"' : ''}>← Prev Page</button>
        <span style="font-size:0.82rem; font-weight:700; opacity:0.85;">PDF Page ${activePdfPage} of ${total}</span>
        <button class="btn-primary btn-sm" onclick="HelixReader.nextStep()" ${activePdfPage >= total ? 'disabled style="opacity:0.4"' : ''}>Next Page →</button>
      `;
    }

    const pct = Math.min(100, Math.max(1, Math.round((activePdfPage / total) * 100)));
    const bar = document.getElementById('reader-scroll-bar');
    const txt = document.getElementById('reader-progress-txt');
    const eta = document.getElementById('reader-eta-txt');
    if (bar) bar.style.width = `${pct}%`;
    if (txt) txt.textContent = `${pct}%`;
    if (eta) eta.textContent = `${total - activePdfPage} p. left`;
    persistReadingLocation(pct);
    updateBookmarkButton();
  }

  function zoomPdf(delta) {
    activePdfScale = Math.max(0.6, Math.min(2.2, Number((activePdfScale + delta).toFixed(2))));
    if (activePdfDoc) renderPdfView();
  }

  function resetPdfZoom() {
    activePdfScale = 1.0;
    if (activePdfDoc) renderPdfView();
  }

  // ── Render Reflowable Text / HTML / EPUB Chapter ──
  async function renderActiveChapter(preserveAnchor = false) {
    if (!activeBook || !activePayload) return;
    if (activePdfDoc) {
      await renderPdfView();
      return;
    }

    const ch = await global.HelixAPI.ensureChapterLoaded(activePayload.chapters[activeChapterIdx]);
    const st = getState();
    st.chapterIndex[activeBook.id] = activeChapterIdx;

    const totalChapters = activePayload.chapters.length;
    const paras = ch.paragraphs || [];
    const blocks = paras.map((p, idx) => ({ idx, text: p }));
    const wordCount = paras.join(' ').split(/\s+/).filter(Boolean).length;
    const chEstMin = Math.max(1, Math.round(wordCount / 220));

    const prefs = getPrefs();
    const contentEl = document.getElementById('reader-content-text');
    const pdfStage = document.getElementById('reader-pdf-stage');
    const pdfCtrls = document.getElementById('reader-pdf-controls');
    const pagerEl = document.getElementById('reader-pager-bar');
    const externalNoticeEl = document.getElementById('reader-external-notice');
    if (pdfStage) pdfStage.style.display = 'none';
    if (pdfCtrls) pdfCtrls.style.display = 'none';
    contentEl.style.display = 'block';

    const bookHighlights = (st.highlights || []).filter((h) => h.bookId === activeBook.id);

    // Check if sanitized rich HTML chapter has inline formatting/images without breaking bionic/search
    const hasRichHtml = Boolean(ch.html && !prefs.bionic && !prefs.easyMode && prefs.mode === 'scroll' && /<(figure|img|table|aside|blockquote|sup)/i.test(ch.html));

    if (prefs.easyMode) {
      if (preserveAnchor && activeAnchorBlockIdx < blocks.length) {
        easyActiveIdx = activeAnchorBlockIdx;
      }
      if (easyActiveIdx >= blocks.length) easyActiveIdx = 0;
      const single = blocks[easyActiveIdx] ? blocks[easyActiveIdx].text : '';
      contentEl.innerHTML = `<p id="r-para-0" data-block-idx="${easyActiveIdx}">${renderParagraphHtml(single, 0, bookHighlights)}</p>`;
      renderPagerControls(easyActiveIdx, Math.max(1, blocks.length), 'Segment');
    } else if (prefs.mode === 'paginated') {
      chapterPages = computeLayoutPages(blocks, prefs);
      if (preserveAnchor) {
        activePageIdx = findPageIndexForBlock(chapterPages, activeAnchorBlockIdx);
      }
      if (activePageIdx >= chapterPages.length) activePageIdx = Math.max(0, chapterPages.length - 1);
      const slice = chapterPages[activePageIdx] || [];
      contentEl.innerHTML = slice
        .map((b, localIdx) => `<p id="r-para-${localIdx}" data-block-idx="${b.idx}">${renderParagraphHtml(b.text, localIdx, bookHighlights)}</p>`)
        .join('');
      if (slice[0]) activeAnchorBlockIdx = slice[0].idx;
      renderPagerControls(activePageIdx, chapterPages.length, 'Display Page');
    } else if (hasRichHtml) {
      const sanitized = sanitizeBookHtml(ch.html, { allowBlobImages: true });
      contentEl.innerHTML = `<div class="reader-rich-html">${sanitized}</div>`;
      // Tag block elements cleanly for scroll anchor tracking
      contentEl.querySelectorAll('p, blockquote, h2, h3, figure, aside').forEach((el, idx) => {
        el.dataset.blockIdx = String(idx);
      });
      renderChapterOnlyPager(totalChapters);
    } else {
      chapterPages = [];
      contentEl.innerHTML = blocks
        .map((b) => `<p id="r-para-${b.idx}" data-block-idx="${b.idx}">${renderParagraphHtml(b.text, b.idx, bookHighlights)}</p>`)
        .join('');
      renderChapterOnlyPager(totalChapters);
      if (preserveAnchor && activeAnchorBlockIdx > 0) {
        const anchorEl = contentEl.querySelector(`[data-block-idx="${activeAnchorBlockIdx}"]`);
        if (anchorEl) setTimeout(() => anchorEl.scrollIntoView({ block: 'start' }), 40);
      }
    }

    const remStats = computeRemainingBookStats();
    const chProgressPct = prefs.mode === 'paginated' && chapterPages.length > 0
      ? Math.round(((activePageIdx + 1) / chapterPages.length) * 100)
      : (activeChapterIdx === totalChapters - 1 ? 100 : Math.min(100, Math.round(((activeAnchorBlockIdx + 1) / Math.max(1, blocks.length)) * 100)));

    document.getElementById('reader-display-title').textContent = ch.title || activeBook.title;
    document.getElementById('reader-chapter-subtitle').innerHTML = `
      <span>${escapeHtml(activeBook.author)}${activePayload.translator ? ` · trans. ${escapeHtml(activePayload.translator)}` : ''}</span>
      <span>Ch. ${activeChapterIdx + 1} of ${totalChapters} (${chProgressPct}%)</span>
      <span>~${chEstMin} min chapter · ${formatDurationLabel(remStats.estRemMin)}</span>
      <span>${escapeHtml(activePayload.sourceLabel)}</span>
    `;

    // Legal Licence & Source Attribution Banner
    if (externalNoticeEl) {
      const linksHtml = (activePayload.externalLinks || [])
        .map((l) => `<a class="btn-secondary btn-sm" href="${sanitizeUrl(l.url)}" target="_blank" rel="noopener noreferrer">↗ ${escapeHtml(l.label)}</a>`)
        .join('');
      if (!activePayload.isFullText) {
        externalNoticeEl.style.display = 'block';
        externalNoticeEl.innerHTML = `
          <div style="font-weight:700; margin-bottom:0.4rem;">📖 Preview &amp; Legal Access Options</div>
          <p style="font-size:0.84rem; opacity:0.85; margin-bottom:0.75rem;">
            ${escapeHtml(activePayload.licenceNotice || 'Full text is not directly embeddable due to copyright restrictions. Open this edition legally via partner libraries:')}
          </p>
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">${linksHtml}</div>
        `;
      } else {
        externalNoticeEl.style.display = 'block';
        externalNoticeEl.innerHTML = `
          <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.6rem; font-size:0.78rem;">
            <span style="opacity:0.85;">${escapeHtml(activePayload.licenceNotice || activePayload.sourceLabel)}</span>
            ${linksHtml ? `<div style="display:flex; flex-wrap:wrap; gap:0.45rem;">${linksHtml}</div>` : ''}
          </div>
        `;
      }
    }

    updateProgressPct(remStats);
    renderTocDrawer();
    updateBookmarkButton();
    if (pagerEl) pagerEl.style.display = 'flex';
  }

  function renderPagerControls(idx, total, label) {
    const pagerEl = document.getElementById('reader-pager-bar');
    if (!pagerEl) return;
    const hasPrev = idx > 0 || activeChapterIdx > 0;
    const hasNext = idx < total - 1 || activeChapterIdx < activePayload.chapters.length - 1;
    const suffix = label === 'Display Page' ? ' (Reflowable)' : '';
    pagerEl.innerHTML = `
      <button class="btn-secondary btn-sm" onclick="HelixReader.prevStep()" ${!hasPrev ? 'disabled style="opacity:0.4"' : ''}>← Previous</button>
      <span style="font-size:0.82rem; font-weight:700; opacity:0.85;">${label} ${idx + 1} of ${total}${suffix} · Ch. ${activeChapterIdx + 1}/${activePayload.chapters.length}</span>
      <button class="btn-primary btn-sm" onclick="HelixReader.nextStep()" ${!hasNext ? 'disabled style="opacity:0.4"' : ''}>Next →</button>
    `;
  }

  function renderChapterOnlyPager(totalChapters) {
    const pagerEl = document.getElementById('reader-pager-bar');
    if (!pagerEl) return;
    pagerEl.innerHTML = `
      <button class="btn-secondary btn-sm" onclick="HelixReader.goToChapter(${activeChapterIdx - 1})" ${activeChapterIdx <= 0 ? 'disabled style="opacity:0.4"' : ''}>← Prev Chapter</button>
      <span style="font-size:0.82rem; font-weight:700; opacity:0.85;">Chapter ${activeChapterIdx + 1} of ${totalChapters} (Continuous Scroll)</span>
      <button class="btn-primary btn-sm" onclick="HelixReader.goToChapter(${activeChapterIdx + 1})" ${activeChapterIdx >= totalChapters - 1 ? 'disabled style="opacity:0.4"' : ''}>Next Chapter →</button>
    `;
  }

  async function goToChapter(idx) {
    if (!activePayload) return;
    if (activePdfDoc) {
      const targetPage = Math.max(1, Math.min(activePdfDoc.numPages, idx + 1));
      activePdfPage = targetPage;
      await renderPdfView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (idx < 0 || idx >= activePayload.chapters.length) return;
    stopAudio();
    activeChapterIdx = idx;
    activePageIdx = 0;
    activeAnchorBlockIdx = 0;
    easyActiveIdx = 0;
    await renderActiveChapter(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function nextStep() {
    if (!activePayload) return;
    if (activePdfDoc) {
      if (activePdfPage < activePdfDoc.numPages) {
        activePdfPage++;
        await renderPdfView();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    const prefs = getPrefs();
    if (prefs.easyMode) {
      const paras = activePayload.chapters[activeChapterIdx].paragraphs || [];
      if (easyActiveIdx < paras.length - 1) {
        easyActiveIdx++;
        activeAnchorBlockIdx = easyActiveIdx;
        await renderActiveChapter(false);
      } else if (activeChapterIdx < activePayload.chapters.length - 1) {
        await goToChapter(activeChapterIdx + 1);
      }
      return;
    }
    if (prefs.mode === 'paginated') {
      if (activePageIdx < chapterPages.length - 1) {
        activePageIdx++;
        await renderActiveChapter(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (activeChapterIdx < activePayload.chapters.length - 1) {
        await goToChapter(activeChapterIdx + 1);
      }
    } else if (activeChapterIdx < activePayload.chapters.length - 1) {
      await goToChapter(activeChapterIdx + 1);
    }
  }

  async function prevStep() {
    if (!activePayload) return;
    if (activePdfDoc) {
      if (activePdfPage > 1) {
        activePdfPage--;
        await renderPdfView();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    const prefs = getPrefs();
    if (prefs.easyMode) {
      if (easyActiveIdx > 0) {
        easyActiveIdx--;
        activeAnchorBlockIdx = easyActiveIdx;
        await renderActiveChapter(false);
      } else if (activeChapterIdx > 0) {
        await goToChapter(activeChapterIdx - 1);
      }
      return;
    }
    if (prefs.mode === 'paginated') {
      if (activePageIdx > 0) {
        activePageIdx--;
        await renderActiveChapter(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (activeChapterIdx > 0) {
        await goToChapter(activeChapterIdx - 1);
      }
    } else if (activeChapterIdx > 0) {
      await goToChapter(activeChapterIdx - 1);
    }
  }

  function updateProgressPct(remStatsOverride) {
    if (!activeBook || !activePayload) return;
    const totalCh = Math.max(1, activePayload.chapters.length);
    const prefs = getPrefs();
    let subRatio = 0;
    if (prefs.mode === 'paginated' && chapterPages.length > 0) {
      subRatio = (activePageIdx + 1) / chapterPages.length;
    } else if (prefs.easyMode) {
      const len = (activePayload.chapters[activeChapterIdx].paragraphs || []).length || 1;
      subRatio = (easyActiveIdx + 1) / len;
    } else {
      const scrollTotal = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      subRatio = Math.min(1, Math.max(0, window.scrollY / scrollTotal));
    }
    const pct = Math.min(100, Math.max(1, Math.round(((activeChapterIdx + subRatio) / totalCh) * 100)));
    const bar = document.getElementById('reader-scroll-bar');
    const txt = document.getElementById('reader-progress-txt');
    const eta = document.getElementById('reader-eta-txt');
    if (bar) bar.style.width = `${pct}%`;
    if (txt) txt.textContent = `${pct}%`;

    const rem = remStatsOverride || computeRemainingBookStats();
    if (eta) eta.textContent = formatDurationLabel(rem.estRemMin);

    persistReadingLocation(pct);
  }

  function closeReader() {
    stopAudio();
    closeAllDrawers();
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    document.body.classList.remove('in-reader');
    const app = getApp();
    if (activeBook) {
      app.openBookDetails(activeBook.id);
    } else {
      app.navigate('home');
    }
  }

  function toggleFullscreen() {
    const shell = document.getElementById('reader-page') || document.documentElement;
    if (!document.fullscreenElement) {
      if (shell.requestFullscreen) shell.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  // ── Drawers: TOC, Annotations, In-Book Search ──
  function closeAllDrawers() {
    ['reader-toc-drawer', 'reader-notes-drawer', 'reader-search-drawer'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.remove('show');
    });
    const cfg = document.getElementById('font-config-panel');
    if (cfg) cfg.classList.remove('show');
    const pop = document.getElementById('reader-footnote-popover');
    if (pop) pop.style.display = 'none';
  }

  function toggleDrawer(drawerId) {
    const target = document.getElementById(drawerId);
    if (!target) return;
    const willShow = !target.classList.contains('show');
    closeAllDrawers();
    if (willShow) target.classList.add('show');
  }

  function renderTocDrawer() {
    const body = document.getElementById('reader-toc-list');
    if (!body || !activePayload || !activeBook) return;
    const bms = (getState().bookmarks && getState().bookmarks[activeBook.id]) || [];

    body.innerHTML = activePayload.chapters
      .map((ch, idx) => {
        const hasBm = bms.some((b) => b.chapterIdx === idx);
        const activeCls = (activePdfDoc ? idx === activePdfPage - 1 : idx === activeChapterIdx) ? 'active' : '';
        return `
          <button class="toc-item ${activeCls}" onclick="HelixReader.goToChapter(${idx}); HelixReader.closeAllDrawers();">
            <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${idx + 1}. ${escapeHtml(ch.title)}</span>
            ${hasBm ? '<span title="Bookmarked">🔖</span>' : ''}
          </button>
        `;
      })
      .join('');
  }

  function toggleBookmark() {
    if (!activeBook || !activePayload) return;
    const st = getState();
    if (!st.bookmarks) st.bookmarks = {};
    const list = st.bookmarks[activeBook.id] || [];
    const curIdx = activePdfDoc ? activePdfPage - 1 : activeChapterIdx;
    const blockIdx = captureVisibleBlockAnchor();
    const existingIdx = list.findIndex((b) => b.chapterIdx === curIdx && (b.pageIdx === activePageIdx || activePdfDoc));

    if (existingIdx > -1) {
      list.splice(existingIdx, 1);
      getApp().showNotification('Bookmark removed');
    } else {
      const ch = activePayload.chapters[curIdx];
      list.unshift({
        chapterIdx: curIdx,
        blockIdx,
        pageIdx: activePageIdx,
        chapterTitle: activePdfDoc
          ? `PDF Page ${activePdfPage}`
          : `${ch ? ch.title : `Chapter ${curIdx + 1}`}${chapterPages.length > 1 ? ` (Display Page ${activePageIdx + 1})` : ''}`,
        createdAt: new Date().toISOString()
      });
      getApp().addXP(10);
      getApp().showNotification('🔖 Location bookmarked (+10 XP)');
    }
    st.bookmarks[activeBook.id] = list;
    getApp().saveCurrentState();
    updateBookmarkButton();
    renderTocDrawer();
    renderAnnotationsDrawer();
  }

  function updateBookmarkButton() {
    const btn = document.getElementById('reader-bookmark-btn');
    if (!btn || !activeBook) return;
    const curIdx = activePdfDoc ? activePdfPage - 1 : activeChapterIdx;
    const list = (getState().bookmarks && getState().bookmarks[activeBook.id]) || [];
    const isBm = list.some((b) => b.chapterIdx === curIdx);
    btn.classList.toggle('active', isBm);
    btn.title = isBm ? 'Remove Bookmark' : 'Bookmark Current Position';
  }

  function renderAnnotationsDrawer() {
    const body = document.getElementById('reader-notes-list');
    if (!body || !activeBook) return;
    const st = getState();
    const bms = (st.bookmarks && st.bookmarks[activeBook.id]) || [];
    const hls = (st.highlights || []).filter((h) => h.bookId === activeBook.id);
    const notes = (st.notes || []).filter((n) => n.bookId === activeBook.id);

    let html = `<div style="font-size:0.75rem; font-weight:800; color:var(--text3); text-transform:uppercase; margin-bottom:0.5rem;">Bookmarks (${bms.length})</div>`;
    if (bms.length === 0) {
      html += `<p style="font-size:0.8rem; color:var(--text3); margin-bottom:1rem;">Tap 🔖 to bookmark your current page or chapter.</p>`;
    } else {
      html += bms
        .map(
          (b) => `
        <div class="record-card" style="padding:0.65rem 0.85rem; margin-bottom:0.5rem;">
          <button style="text-align:left; font-size:0.84rem; font-weight:700;" onclick="HelixReader.goToChapter(${b.chapterIdx}); HelixReader.closeAllDrawers();">🔖 ${escapeHtml(b.chapterTitle)}</button>
        </div>`
        )
        .join('');
    }

    html += `<div style="font-size:0.75rem; font-weight:800; color:var(--text3); text-transform:uppercase; margin:1rem 0 0.5rem;">Highlights (${hls.length})</div>`;
    html += hls.length === 0
      ? `<p style="font-size:0.8rem; color:var(--text3); margin-bottom:1rem;">Select any passage in the text to highlight.</p>`
      : hls
          .map(
            (h) => `
        <div class="record-card" style="padding:0.7rem 0.85rem; margin-bottom:0.5rem; flex-direction:column; align-items:flex-start;">
          <div style="font-size:0.72rem; color:var(--text3); font-weight:700;">Ch. ${(h.chapterIdx || 0) + 1} · ${escapeHtml(h.color)}</div>
          <p style="font-size:0.84rem; font-style:italic; margin-top:0.2rem; cursor:pointer;" onclick="HelixReader.goToChapter(${h.chapterIdx || 0}); HelixReader.closeAllDrawers();">"${escapeHtml(h.text)}"</p>
        </div>`
          )
          .join('');

    html += `<div style="font-size:0.75rem; font-weight:800; color:var(--text3); text-transform:uppercase; margin:1rem 0 0.5rem;">Margin Notes (${notes.length})</div>`;
    html += notes.length === 0
      ? `<p style="font-size:0.8rem; color:var(--text3);">Select text and choose Note to save study notes.</p>`
      : notes
          .map(
            (n) => `
        <div class="record-card" style="padding:0.7rem 0.85rem; margin-bottom:0.5rem; flex-direction:column; align-items:flex-start;">
          <div style="font-size:0.72rem; color:var(--accent); font-weight:700;">Ch. ${(n.chapterIdx || 0) + 1}</div>
          ${n.quote ? `<div style="font-size:0.78rem; color:var(--text3); font-style:italic; margin:0.2rem 0;">"${escapeHtml(n.quote)}"</div>` : ''}
          <p style="font-size:0.85rem;">${escapeHtml(n.note)}</p>
        </div>`
          )
          .join('');

    body.innerHTML = html;
  }

  function runInBookSearch() {
    const input = document.getElementById('reader-search-input');
    const resultsEl = document.getElementById('reader-search-results');
    if (!input || !resultsEl || !activePayload) return;
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) {
      resultsEl.innerHTML = '<p style="font-size:0.82rem; color:var(--text3);">Enter at least 2 characters to search within this book.</p>';
      return;
    }

    const hits = [];
    activePayload.chapters.forEach((ch, idx) => {
      if (!Array.isArray(ch.paragraphs)) return;
      for (let bIdx = 0; bIdx < ch.paragraphs.length; bIdx++) {
        const p = ch.paragraphs[bIdx];
        const pos = p.toLowerCase().indexOf(q);
        if (pos > -1) {
          const start = Math.max(0, pos - 45);
          const snippet = (start > 0 ? '...' : '') + p.slice(start, pos + q.length + 70) + '...';
          hits.push({ idx, bIdx, title: ch.title, snippet });
          if (hits.length >= 40) break;
        }
      }
    });

    resultsEl.innerHTML = hits.length
      ? hits
          .map(
            (h) => `
          <div class="record-card" style="padding:0.75rem; flex-direction:column; align-items:flex-start; cursor:pointer;" onclick="HelixReader.jumpToMatch(${h.idx}, ${h.bIdx}); HelixReader.closeAllDrawers();">
            <div style="font-size:0.78rem; font-weight:800; color:var(--accent);">${escapeHtml(h.title)}</div>
            <div style="font-size:0.82rem; color:var(--text2); margin-top:0.25rem;">${escapeHtml(h.snippet)}</div>
          </div>`
          )
          .join('')
      : '<p style="font-size:0.84rem; color:var(--text3);">No matches found in this book.</p>';
  }

  async function jumpToMatch(chapterIdx, blockIdx) {
    if (!activePayload) return;
    activeChapterIdx = chapterIdx;
    activeAnchorBlockIdx = blockIdx || 0;
    await renderActiveChapter(true);
  }

  // ── Footnote Click Handler ──
  function handleContentClick(ev) {
    const anchor = ev.target && ev.target.closest ? ev.target.closest('a[data-internal-anchor]') : null;
    if (!anchor) return;
    ev.preventDefault();
    const targetId = anchor.dataset.internalAnchor;
    if (!targetId) return;
    const noteEl = document.getElementById(targetId) || document.querySelector(`[id="${CSS.escape(targetId)}"]`);
    const pop = document.getElementById('reader-footnote-popover');
    if (pop && noteEl) {
      pop.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.3rem;">
          <strong style="font-size:0.76rem; color:var(--accent);">Footnote</strong>
          <button type="button" onclick="document.getElementById('reader-footnote-popover').style.display='none'" style="font-size:0.85rem;">✕</button>
        </div>
        <div style="font-size:0.84rem; line-height:1.5;">${escapeHtml(noteEl.textContent.trim())}</div>
      `;
      pop.style.display = 'block';
    }
  }

  // ── Selection, Highlights, Notes & Floating Dictionary ──
  function handleSelection() {
    const sel = window.getSelection();
    const text = sel ? sel.toString().trim() : '';
    const toolbar = document.getElementById('text-highlight-toolbar');
    if (!toolbar) return;

    if (text.length < 2) {
      toolbar.style.display = 'none';
      return;
    }
    lastSelectionText = text;
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    toolbar.style.display = 'flex';
    toolbar.style.left = `${Math.max(12, Math.min(window.innerWidth - 260, rect.left + rect.width / 2 - 110))}px`;
    toolbar.style.top = `${Math.max(66, rect.top - 48)}px`;
  }

  function applyHighlight(color) {
    if (!lastSelectionText || !activeBook) return;
    const st = getState();
    st.highlights.unshift({
      bookId: activeBook.id,
      book: activeBook.title,
      chapterIdx: activeChapterIdx,
      text: lastSelectionText,
      color
    });
    getApp().addXP(20);
    getApp().checkBadgesUnlock();
    getApp().saveCurrentState();

    document.getElementById('text-highlight-toolbar').style.display = 'none';
    window.getSelection().removeAllRanges();
    renderActiveChapter(true);
    renderAnnotationsDrawer();
    getApp().showNotification('🖊️ Highlight saved (+20 XP)');
  }

  function addMarginNote() {
    if (!activeBook) return;
    const quote = lastSelectionText;
    const noteText = window.prompt('Add a study note for this passage:');
    if (!noteText || !noteText.trim()) return;

    const st = getState();
    if (!st.notes) st.notes = [];
    st.notes.unshift({
      bookId: activeBook.id,
      book: activeBook.title,
      chapterIdx: activeChapterIdx,
      quote,
      note: noteText.trim(),
      createdAt: new Date().toISOString()
    });
    getApp().addXP(20);
    getApp().saveCurrentState();
    document.getElementById('text-highlight-toolbar').style.display = 'none';
    renderAnnotationsDrawer();
    getApp().showNotification('📝 Study note saved (+20 XP)');
  }

  async function defineSelection() {
    if (!lastSelectionText) return;
    const word = lastSelectionText.split(/\s+/)[0].replace(/[^a-zA-Z-]/g, '');
    if (!word) return;
    document.getElementById('text-highlight-toolbar').style.display = 'none';

    const panel = document.getElementById('dict-popup-panel');
    const wordEl = document.getElementById('dict-popup-word');
    const metaEl = document.getElementById('dict-popup-meta');
    const meanEl = document.getElementById('dict-popup-meaning');

    wordEl.textContent = word;
    metaEl.textContent = 'Looking up definition...';
    meanEl.textContent = '';
    panel.classList.add('show');

    const localGloss = activeBook && activeBook.dictionary && activeBook.dictionary[word.toLowerCase()];
    const apiRes = await global.HelixAPI.lookupDictionaryWord(word);

    if (apiRes) {
      metaEl.textContent = `${apiRes.meanings[0].pos} ${apiRes.phonetic || ''}`.trim();
      meanEl.textContent = apiRes.primaryDef;
    } else if (localGloss) {
      metaEl.textContent = 'contextual glossary';
      meanEl.textContent = localGloss;
    } else {
      metaEl.textContent = 'lexical lookup';
      meanEl.textContent = `No dictionary entry found for "${word}".`;
    }
  }

  function hideDictPopup() {
    const panel = document.getElementById('dict-popup-panel');
    if (panel) panel.classList.remove('show');
  }

  function savePopupVocab() {
    const word = document.getElementById('dict-popup-word').textContent.trim();
    const def = document.getElementById('dict-popup-meaning').textContent.trim();
    if (!word || !def) return;
    const st = getState();
    if (!st.vocab.some((v) => v.word.toLowerCase() === word.toLowerCase())) {
      st.vocab.unshift({ word, def, book: activeBook ? activeBook.title : 'Reader' });
      getApp().addXP(15);
      getApp().checkBadgesUnlock();
      getApp().saveCurrentState();
      getApp().showNotification(`🎒 Saved "${word}" to Vocabulary Sanctuary (+15 XP)`);
    } else {
      getApp().showNotification(`"${word}" is already in your Vocabulary Sanctuary.`);
    }
  }

  function speakPopupWord() {
    const word = document.getElementById('dict-popup-word').textContent.trim();
    if (word && ttsSynth) ttsSynth.speak(new SpeechSynthesisUtterance(word));
  }

  // ── Preference Mutators Preserving Exact Reading Location ──
  function updateLayoutPrefWithAnchor(mutator) {
    activeAnchorBlockIdx = captureVisibleBlockAnchor();
    mutator();
    getApp().saveCurrentState();
    applyReaderPreferences();
    if (activeBook && activePayload) renderActiveChapter(true);
  }

  function setSurface(surface) {
    getPrefs().surface = surface;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setFontFamily(fontFamily) {
    updateLayoutPrefWithAnchor(() => { getPrefs().fontFamily = fontFamily; });
  }

  function setFontSize(val) {
    updateLayoutPrefWithAnchor(() => { getPrefs().fontSize = Number(val); });
  }

  function setLineHeight(val) {
    updateLayoutPrefWithAnchor(() => { getPrefs().lineHeight = Number(val); });
  }

  function setMaxWidth(val) {
    updateLayoutPrefWithAnchor(() => { getPrefs().maxWidth = Number(val); });
  }

  function setTextAlign(align) {
    getPrefs().textAlign = align;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setMode(mode) {
    updateLayoutPrefWithAnchor(() => { getPrefs().mode = mode; });
  }

  function setDyslexic(enabled) {
    updateLayoutPrefWithAnchor(() => { getPrefs().dyslexic = Boolean(enabled); });
  }

  function toggleBionic() {
    updateLayoutPrefWithAnchor(() => { getPrefs().bionic = !getPrefs().bionic; });
  }

  function toggleRuler() {
    getPrefs().ruler = !getPrefs().ruler;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setRulerHeight(val) {
    getPrefs().rulerHeight = Number(val);
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function toggleEasyMode() {
    updateLayoutPrefWithAnchor(() => {
      const prefs = getPrefs();
      prefs.easyMode = !prefs.easyMode;
      easyActiveIdx = activeAnchorBlockIdx || 0;
    });
  }

  function toggleFontConfig() {
    const panel = document.getElementById('font-config-panel');
    if (!panel) return;
    const isShown = panel.classList.contains('show');
    closeAllDrawers();
    if (!isShown) panel.classList.add('show');
  }

  // ── TTS Narration Engine ──
  function toggleAudioBar() {
    const bar = document.getElementById('audio-controls-bar');
    if (bar) bar.classList.toggle('show');
  }

  function loadVoices() {
    if (ttsSynth) availableVoices = ttsSynth.getVoices() || [];
  }
  if (ttsSynth && typeof ttsSynth.onvoiceschanged !== 'undefined') {
    ttsSynth.onvoiceschanged = loadVoices;
  }

  function startAudio() {
    if (!ttsSynth) {
      getApp().showNotification('Speech synthesis is not supported in this browser.');
      return;
    }
    if (isAudioPaused) {
      ttsSynth.resume();
      isAudioPaused = false;
      isAudioPlaying = true;
      togglePlayPauseUI(true);
      return;
    }
    stopAudio();
    const paras = Array.from(document.querySelectorAll('#reader-content-text p')).map((p, idx) => ({
      idx,
      text: p.textContent.trim()
    })).filter((p) => p.text.length > 0);

    if (paras.length === 0) return;
    spokenParagraphs = paras;
    activeSpokenIndex = 0;
    isAudioPlaying = true;
    togglePlayPauseUI(true);
    speakNextParagraph();
  }

  function speakNextParagraph() {
    if (!isAudioPlaying || activeSpokenIndex >= spokenParagraphs.length) {
      stopAudio();
      return;
    }
    const item = spokenParagraphs[activeSpokenIndex];
    const utter = new SpeechSynthesisUtterance(item.text);
    utter.rate = audioSpeed;
    loadVoices();
    const engVoices = availableVoices.filter((v) => v.lang && v.lang.startsWith('en'));
    if (engVoices.length > 0) {
      const wantFemale = selectedVoiceGender === 'female';
      const picked = engVoices.find((v) =>
        wantFemale ? /samantha|isha|victoria|karen|female|zira/i.test(v.name) : /rishi|daniel|alex|david|male/i.test(v.name)
      );
      if (picked) utter.voice = picked;
    }

    utter.onboundary = (ev) => {
      if (ev.name !== 'word') return;
      document.querySelectorAll('.speaking-word').forEach((el) => el.classList.remove('speaking-word'));
      const pEl = document.getElementById(`r-para-${item.idx}`);
      if (!pEl) return;
      const spans = pEl.querySelectorAll('.reader-word');
      for (const sp of spans) {
        const c = parseInt(sp.dataset.char, 10);
        const l = parseInt(sp.dataset.len, 10);
        if (ev.charIndex >= c && ev.charIndex <= c + l) {
          sp.classList.add('speaking-word');
          break;
        }
      }
    };

    utter.onend = () => {
      if (isAudioPlaying && !isAudioPaused) {
        activeSpokenIndex++;
        speakNextParagraph();
      }
    };

    ttsSynth.speak(utter);
  }

  function pauseAudio() {
    if (ttsSynth && isAudioPlaying) {
      ttsSynth.pause();
      isAudioPaused = true;
      togglePlayPauseUI(false);
    }
  }

  function stopAudio() {
    if (ttsSynth) ttsSynth.cancel();
    isAudioPlaying = false;
    isAudioPaused = false;
    document.querySelectorAll('.speaking-word').forEach((el) => el.classList.remove('speaking-word'));
    togglePlayPauseUI(false);
  }

  function togglePlayPauseUI(playing) {
    const playBtn = document.getElementById('audio-play-btn');
    const pauseBtn = document.getElementById('audio-pause-btn');
    if (playBtn) playBtn.style.display = playing ? 'none' : 'inline-flex';
    if (pauseBtn) pauseBtn.style.display = playing ? 'inline-flex' : 'none';
  }

  function changeAudioSpeed(val) {
    audioSpeed = Number(val) || 1;
    if (isAudioPlaying) startAudio();
  }

  function changeAudioVoice(val) {
    selectedVoiceGender = val || 'female';
    if (isAudioPlaying) startAudio();
  }

  // ── Procedural Ambient Soundscapes ──
  function stopSoundscape() {
    soundNodes.forEach((n) => {
      try { n.stop && n.stop(); n.disconnect && n.disconnect(); } catch (_) {}
    });
    soundNodes = [];
  }

  function changeSoundscape(type) {
    stopSoundscape();
    if (!type || type === 'none') return;
    const Ctx = global.AudioContext || global.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    soundMasterGain = audioCtx.createGain();
    const volEl = document.getElementById('soundscape-volume');
    soundMasterGain.gain.value = volEl ? Number(volEl.value) * 0.35 : 0.12;
    soundMasterGain.connect(audioCtx.destination);

    const bufferSize = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = type === 'cosmic' ? white * 0.15 : (lastOut + 0.03 * white) / 1.03;
      lastOut = data[i];
    }

    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = audioCtx.createBiquadFilter();
    filter.type = type === 'rain' ? 'bandpass' : 'lowpass';
    filter.frequency.value = type === 'rain' ? 950 : type === 'fire' ? 320 : type === 'cafe' ? 600 : 220;

    noise.connect(filter);
    filter.connect(soundMasterGain);
    noise.start();
    soundNodes.push(noise, filter);
  }

  function setSoundscapeVolume(val) {
    if (soundMasterGain) soundMasterGain.gain.value = Number(val) * 0.35;
  }

  // ── Keyboard, Swipe, Resize, Fullscreen & Scroll Listeners ──
  window.addEventListener('keydown', (e) => {
    const readerPage = document.getElementById('reader-page');
    if (!readerPage || !readerPage.classList.contains('active')) return;
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

    const prefs = getPrefs();
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && (prefs.mode === 'paginated' || activePdfDoc))) {
      e.preventDefault();
      nextStep();
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      prevStep();
    } else if (e.key === 'Home') {
      goToChapter(0);
    } else if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen();
    } else if (e.key === 'Escape') {
      closeAllDrawers();
    }
  });

  window.addEventListener('DOMContentLoaded', () => {
    const contentEl = document.getElementById('reader-content-text');
    if (contentEl) contentEl.addEventListener('click', handleContentClick);

    const viewport = document.getElementById('reader-viewport');
    if (viewport) {
      viewport.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches[0]) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
      }, { passive: true });
      viewport.addEventListener('touchend', (e) => {
        if (!e.changedTouches || !e.changedTouches[0]) return;
        const prefs = getPrefs();
        if (prefs.mode !== 'paginated' && !prefs.easyMode && !activePdfDoc) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.35) {
          if (dx < 0) nextStep();
          else prevStep();
        }
      }, { passive: true });
    }
  });

  document.addEventListener('fullscreenchange', syncControlButtons);

  window.addEventListener('resize', () => {
    const readerPage = document.getElementById('reader-page');
    if (!readerPage || !readerPage.classList.contains('active') || !activePayload) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (getPrefs().mode === 'paginated' || activePdfDoc) {
        activeAnchorBlockIdx = captureVisibleBlockAnchor();
        renderActiveChapter(true);
      }
    }, 180);
  });

  window.addEventListener('scroll', () => {
    const readerPage = document.getElementById('reader-page');
    if (readerPage && readerPage.classList.contains('active')) {
      const prefs = getPrefs();
      if (prefs.mode === 'scroll' && !prefs.easyMode && !activePdfDoc) {
        updateProgressPct();
      }
    }
  });

  window.addEventListener('mousemove', (e) => {
    const ruler = document.getElementById('focus-ruler-overlay');
    if (ruler && ruler.style.display === 'block') {
      const h = parseInt(ruler.style.height || '48', 10);
      ruler.style.top = `${Math.max(58, e.clientY - h / 2)}px`;
    }
  });

  global.HelixReader = {
    openBook,
    closeReader,
    goToChapter,
    jumpToMatch,
    nextStep,
    prevStep,
    toggleDrawer,
    closeAllDrawers,
    toggleBookmark,
    runInBookSearch,
    handleSelection,
    applyHighlight,
    addMarginNote,
    defineSelection,
    hideDictPopup,
    savePopupVocab,
    speakPopupWord,
    toggleFontConfig,
    toggleFullscreen,
    zoomPdf,
    resetPdfZoom,
    setSurface,
    setFontFamily,
    setFontSize,
    setLineHeight,
    setMaxWidth,
    setTextAlign,
    setMode,
    setDyslexic,
    toggleBionic,
    toggleRuler,
    setRulerHeight,
    toggleEasyMode,
    toggleAudioBar,
    startAudio,
    pauseAudio,
    stopAudio,
    changeAudioSpeed,
    changeAudioVoice,
    changeSoundscape,
    setSoundscapeVolume,
    getActiveBook: () => activeBook,
    getReaderStateInfo: () => ({
      chapterIdx: activeChapterIdx,
      totalChapters: activePayload ? activePayload.chapters.length : 0,
      pageIdx: activePageIdx,
      totalDisplayPages: chapterPages.length,
      blockIdx: activeAnchorBlockIdx,
      pdfPage: activePdfPage,
      isFullText: Boolean(activePayload && activePayload.isFullText),
      chapterWords: (activePayload && activePayload.chapters[activeChapterIdx] && (activePayload.chapters[activeChapterIdx].paragraphs || []).join(' ').split(/\s+/).filter(Boolean).length) || 0
    })
  };
})(window);
