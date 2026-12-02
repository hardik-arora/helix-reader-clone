/* ==========================================================================
   Helix Reader v2 — Kindle / Apple Books / Kobo Studio Reading Engine
   Supports Paginated & Scroll modes, TOC, Bookmarks, Persistent Inline
   Highlights, Margin Notes, In-Book Search, Typography Studio, Focus Tools,
   TTS Word Highlighting, and Ambient Soundscapes.
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml, sanitizeUrl } = global.HelixSecurity;

  let activeBook = null;
  let activePayload = null; // { isFullText, sourceLabel, sourceUrl, chapters, externalLinks }
  let activeChapterIdx = 0;
  let activePageIdx = 0;
  let chapterPages = []; // array of paragraph-arrays when in paginated mode
  let easyActiveIdx = 0;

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

  // Selection State
  let lastSelectionText = '';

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
  }

  function paginateParagraphs(paragraphs, targetChars = 1900) {
    const pages = [];
    let current = [];
    let count = 0;
    for (const p of paragraphs) {
      if (current.length > 0 && count + p.length > targetChars) {
        pages.push(current);
        current = [p];
        count = p.length;
      } else {
        current.push(p);
        count += p.length;
      }
    }
    if (current.length > 0) pages.push(current);
    return pages.length > 0 ? pages : [['']];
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
    const prefs = getPrefs();
    if (prefs.bionic) {
      return formatBionicText(text);
    }

    // Wrap words for TTS highlighting while preserving persistent inline highlights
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

  async function openBook(bookId) {
    const app = getApp();
    const book = app.findBookById(bookId);
    if (!book) return;

    activeBook = book;
    const st = getState();
    if (!st.reading.includes(bookId)) {
      st.reading.unshift(bookId);
    }
    if (!st.libraryBooks) st.libraryBooks = [];
    if (!st.libraryBooks.includes(bookId)) st.libraryBooks.unshift(bookId);
    if (!st.recentBooks) st.recentBooks = [];
    st.recentBooks = [bookId, ...st.recentBooks.filter((id) => id !== bookId)].slice(0, 12);

    activeChapterIdx = st.chapterIndex[bookId] || 0;
    activePageIdx = 0;
    easyActiveIdx = 0;
    app.saveCurrentState();

    // Navigate directly to reader page
    document.body.classList.add('in-reader');
    app.showReaderView();
    applyReaderPreferences();

    document.getElementById('reader-book-title').textContent = book.title;
    document.getElementById('reader-display-title').textContent = book.title;
    document.getElementById('reader-chapter-subtitle').textContent = `${book.author} · Loading text...`;
    document.getElementById('reader-content-text').innerHTML = `
      <div style="text-align:center; padding: 3.5rem 1rem;">
        <div class="spinner"></div>
        <p style="opacity:0.75; font-size:0.9rem;">Retrieving legal digital edition & preparing chapters...</p>
      </div>
    `;

    activePayload = await global.HelixAPI.fetchLegalFullText(book);
    if (!activeBook || activeBook.id !== book.id) return;

    if (activeChapterIdx >= activePayload.chapters.length) {
      activeChapterIdx = 0;
    }
    await renderActiveChapter();
    renderTocDrawer();
    renderAnnotationsDrawer();
    updateBookmarkButton();
  }

  async function renderActiveChapter() {
    if (!activeBook || !activePayload) return;
    const ch = await global.HelixAPI.ensureChapterLoaded(activePayload.chapters[activeChapterIdx]);
    const st = getState();
    st.chapterIndex[activeBook.id] = activeChapterIdx;

    const totalChapters = activePayload.chapters.length;
    const paras = ch.paragraphs || [];
    const wordCount = paras.join(' ').split(/\s+/).filter(Boolean).length;
    const estMinutes = Math.max(1, Math.round(wordCount / 220));

    document.getElementById('reader-display-title').textContent = ch.title || activeBook.title;
    document.getElementById('reader-chapter-subtitle').innerHTML = `
      <span>${escapeHtml(activeBook.author)}</span>
      <span>Chapter ${activeChapterIdx + 1} of ${totalChapters}</span>
      <span>~${estMinutes} min read (${wordCount.toLocaleString()} words)</span>
      <span>${escapeHtml(activePayload.sourceLabel)}</span>
    `;

    const prefs = getPrefs();
    const contentEl = document.getElementById('reader-content-text');
    const pagerEl = document.getElementById('reader-pager-bar');
    const externalNoticeEl = document.getElementById('reader-external-notice');

    const bookHighlights = (st.highlights || []).filter((h) => h.bookId === activeBook.id);

    if (prefs.easyMode) {
      if (easyActiveIdx >= paras.length) easyActiveIdx = 0;
      const single = paras[easyActiveIdx] || '';
      contentEl.innerHTML = `<p id="r-para-0">${renderParagraphHtml(single, 0, bookHighlights)}</p>`;
      renderPagerControls(easyActiveIdx, paras.length, 'Segment');
    } else if (prefs.mode === 'paginated') {
      chapterPages = paginateParagraphs(paras, 1850);
      if (activePageIdx >= chapterPages.length) activePageIdx = 0;
      const slice = chapterPages[activePageIdx];
      contentEl.innerHTML = slice
        .map((p, idx) => `<p id="r-para-${idx}">${renderParagraphHtml(p, idx, bookHighlights)}</p>`)
        .join('');
      renderPagerControls(activePageIdx, chapterPages.length, 'Page');
    } else {
      contentEl.innerHTML = paras
        .map((p, idx) => `<p id="r-para-${idx}">${renderParagraphHtml(p, idx, bookHighlights)}</p>`)
        .join('');
      renderChapterOnlyPager(totalChapters);
    }

    // Legal External Links Banner (shown when preview-only or at bottom of chapter)
    if (externalNoticeEl) {
      const linksHtml = (activePayload.externalLinks || [])
        .map((l) => `<a class="btn-secondary btn-sm" href="${sanitizeUrl(l.url)}" target="_blank" rel="noopener noreferrer">↗ ${escapeHtml(l.label)}</a>`)
        .join('');
      if (!activePayload.isFullText) {
        externalNoticeEl.style.display = 'block';
        externalNoticeEl.innerHTML = `
          <div style="font-weight:700; margin-bottom:0.4rem;">📖 Preview & Legal Access Options</div>
          <p style="font-size:0.84rem; opacity:0.85; margin-bottom:0.75rem;">
            Full text is not directly embeddable for this edition due to copyright or source restrictions. Open the complete edition legally via an external partner library:
          </p>
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">${linksHtml}</div>
        `;
      } else if (linksHtml) {
        externalNoticeEl.style.display = 'block';
        externalNoticeEl.innerHTML = `
          <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.6rem; font-size:0.8rem;">
            <span style="opacity:0.8;">Source: ${escapeHtml(activePayload.sourceLabel)}</span>
            <div style="display:flex; flex-wrap:wrap; gap:0.45rem;">${linksHtml}</div>
          </div>
        `;
      } else {
        externalNoticeEl.style.display = 'none';
      }
    }

    updateProgressPct();
    renderTocDrawer();
    updateBookmarkButton();
    if (pagerEl) pagerEl.style.display = 'flex';
  }

  function renderPagerControls(idx, total, label) {
    const pagerEl = document.getElementById('reader-pager-bar');
    if (!pagerEl) return;
    const hasPrev = idx > 0 || activeChapterIdx > 0;
    const hasNext = idx < total - 1 || activeChapterIdx < activePayload.chapters.length - 1;
    pagerEl.innerHTML = `
      <button class="btn-secondary btn-sm" onclick="HelixReader.prevStep()" ${!hasPrev ? 'disabled style="opacity:0.4"' : ''}>← Previous</button>
      <span style="font-size:0.82rem; font-weight:700; opacity:0.8;">${label} ${idx + 1} / ${total} · Ch. ${activeChapterIdx + 1}/${activePayload.chapters.length}</span>
      <button class="btn-primary btn-sm" onclick="HelixReader.nextStep()" ${!hasNext ? 'disabled style="opacity:0.4"' : ''}>Next →</button>
    `;
  }

  function renderChapterOnlyPager(totalChapters) {
    const pagerEl = document.getElementById('reader-pager-bar');
    if (!pagerEl) return;
    pagerEl.innerHTML = `
      <button class="btn-secondary btn-sm" onclick="HelixReader.goToChapter(${activeChapterIdx - 1})" ${activeChapterIdx <= 0 ? 'disabled style="opacity:0.4"' : ''}>← Prev Chapter</button>
      <span style="font-size:0.82rem; font-weight:700; opacity:0.8;">Chapter ${activeChapterIdx + 1} of ${totalChapters}</span>
      <button class="btn-primary btn-sm" onclick="HelixReader.goToChapter(${activeChapterIdx + 1})" ${activeChapterIdx >= totalChapters - 1 ? 'disabled style="opacity:0.4"' : ''}>Next Chapter →</button>
    `;
  }

  async function goToChapter(idx) {
    if (!activePayload || idx < 0 || idx >= activePayload.chapters.length) return;
    stopAudio();
    activeChapterIdx = idx;
    activePageIdx = 0;
    easyActiveIdx = 0;
    await renderActiveChapter();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function nextStep() {
    const prefs = getPrefs();
    if (prefs.easyMode) {
      const paras = activePayload.chapters[activeChapterIdx].paragraphs || [];
      if (easyActiveIdx < paras.length - 1) {
        easyActiveIdx++;
        await renderActiveChapter();
      } else if (activeChapterIdx < activePayload.chapters.length - 1) {
        await goToChapter(activeChapterIdx + 1);
      }
      return;
    }
    if (prefs.mode === 'paginated') {
      if (activePageIdx < chapterPages.length - 1) {
        activePageIdx++;
        await renderActiveChapter();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (activeChapterIdx < activePayload.chapters.length - 1) {
        await goToChapter(activeChapterIdx + 1);
      }
    } else if (activeChapterIdx < activePayload.chapters.length - 1) {
      await goToChapter(activeChapterIdx + 1);
    }
  }

  async function prevStep() {
    const prefs = getPrefs();
    if (prefs.easyMode) {
      if (easyActiveIdx > 0) {
        easyActiveIdx--;
        await renderActiveChapter();
      } else if (activeChapterIdx > 0) {
        await goToChapter(activeChapterIdx - 1);
      }
      return;
    }
    if (prefs.mode === 'paginated') {
      if (activePageIdx > 0) {
        activePageIdx--;
        await renderActiveChapter();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (activeChapterIdx > 0) {
        await goToChapter(activeChapterIdx - 1);
      }
    } else if (activeChapterIdx > 0) {
      await goToChapter(activeChapterIdx - 1);
    }
  }

  function updateProgressPct() {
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
    if (bar) bar.style.width = `${pct}%`;
    if (txt) txt.textContent = `${pct}%`;

    const st = getState();
    st.progress[activeBook.id] = pct;
    getApp().saveCurrentState();
  }

  function closeReader() {
    stopAudio();
    closeAllDrawers();
    document.body.classList.remove('in-reader');
    const app = getApp();
    if (activeBook) {
      app.openBookDetails(activeBook.id);
    } else {
      app.navigate('home');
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
        return `
          <button class="toc-item ${idx === activeChapterIdx ? 'active' : ''}" onclick="HelixReader.goToChapter(${idx}); HelixReader.closeAllDrawers();">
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
    const existingIdx = list.findIndex((b) => b.chapterIdx === activeChapterIdx);

    if (existingIdx > -1) {
      list.splice(existingIdx, 1);
      getApp().showNotification('Bookmark removed');
    } else {
      const ch = activePayload.chapters[activeChapterIdx];
      list.unshift({
        chapterIdx: activeChapterIdx,
        chapterTitle: ch ? ch.title : `Chapter ${activeChapterIdx + 1}`,
        createdAt: new Date().toISOString()
      });
      getApp().addXP(10);
      getApp().showNotification('🔖 Chapter bookmarked (+10 XP)');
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
    const list = (getState().bookmarks && getState().bookmarks[activeBook.id]) || [];
    const isBm = list.some((b) => b.chapterIdx === activeChapterIdx);
    btn.classList.toggle('active', isBm);
    btn.title = isBm ? 'Remove Bookmark' : 'Bookmark Current Chapter';
  }

  function renderAnnotationsDrawer() {
    const body = document.getElementById('reader-notes-list');
    if (!body || !activeBook) return;
    const st = getState();
    const bms = (st.bookmarks && st.bookmarks[activeBook.id]) || [];
    const hls = (st.highlights || []).filter((h) => h.bookId === activeBook.id);
    const notes = (st.notes || []).filter((n) => n.bookId === activeBook.id);

    let html = '';
    html += `<div style="font-size:0.75rem; font-weight:800; color:var(--text3); text-transform:uppercase; margin-bottom:0.5rem;">Bookmarks (${bms.length})</div>`;
    if (bms.length === 0) {
      html += `<p style="font-size:0.8rem; color:var(--text3); margin-bottom:1rem;">Tap the 🔖 button to bookmark a chapter.</p>`;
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
    if (hls.length === 0) {
      html += `<p style="font-size:0.8rem; color:var(--text3); margin-bottom:1rem;">Select any passage in the text to highlight.</p>`;
    } else {
      html += hls
        .map(
          (h, i) => `
        <div class="record-card" style="padding:0.7rem 0.85rem; margin-bottom:0.5rem; flex-direction:column; align-items:flex-start;">
          <div style="font-size:0.72rem; color:var(--text3); font-weight:700;">Ch. ${(h.chapterIdx || 0) + 1} · ${escapeHtml(h.color)}</div>
          <p style="font-size:0.84rem; font-style:italic; margin-top:0.2rem; cursor:pointer;" onclick="HelixReader.goToChapter(${h.chapterIdx || 0}); HelixReader.closeAllDrawers();">"${escapeHtml(h.text)}"</p>
        </div>`
        )
        .join('');
    }

    html += `<div style="font-size:0.75rem; font-weight:800; color:var(--text3); text-transform:uppercase; margin:1rem 0 0.5rem;">Margin Notes (${notes.length})</div>`;
    if (notes.length === 0) {
      html += `<p style="font-size:0.8rem; color:var(--text3);">Select text and choose Note to save study notes.</p>`;
    } else {
      html += notes
        .map(
          (n) => `
        <div class="record-card" style="padding:0.7rem 0.85rem; margin-bottom:0.5rem; flex-direction:column; align-items:flex-start;">
          <div style="font-size:0.72rem; color:var(--accent); font-weight:700;">Ch. ${(n.chapterIdx || 0) + 1}</div>
          ${n.quote ? `<div style="font-size:0.78rem; color:var(--text3); font-style:italic; margin:0.2rem 0;">"${escapeHtml(n.quote)}"</div>` : ''}
          <p style="font-size:0.85rem;">${escapeHtml(n.note)}</p>
        </div>`
        )
        .join('');
    }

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
      for (const p of ch.paragraphs) {
        const pos = p.toLowerCase().indexOf(q);
        if (pos > -1) {
          const start = Math.max(0, pos - 45);
          const snippet = (start > 0 ? '...' : '') + p.slice(start, pos + q.length + 70) + '...';
          hits.push({ idx, title: ch.title, snippet });
          break;
        }
      }
    });

    resultsEl.innerHTML = hits.length
      ? hits
          .slice(0, 30)
          .map(
            (h) => `
          <div class="record-card" style="padding:0.75rem; flex-direction:column; align-items:flex-start; cursor:pointer;" onclick="HelixReader.goToChapter(${h.idx}); HelixReader.closeAllDrawers();">
            <div style="font-size:0.78rem; font-weight:800; color:var(--accent);">${escapeHtml(h.title)}</div>
            <div style="font-size:0.82rem; color:var(--text2); margin-top:0.25rem;">${escapeHtml(h.snippet)}</div>
          </div>`
          )
          .join('')
      : '<p style="font-size:0.84rem; color:var(--text3);">No matches found in loaded chapters.</p>';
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
    renderActiveChapter();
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
    if (word && ttsSynth) {
      ttsSynth.speak(new SpeechSynthesisUtterance(word));
    }
  }

  // ── Preference Mutators ──
  function setSurface(surface) {
    getPrefs().surface = surface;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setFontFamily(fontFamily) {
    getPrefs().fontFamily = fontFamily;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setFontSize(val) {
    getPrefs().fontSize = Number(val);
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setLineHeight(val) {
    getPrefs().lineHeight = Number(val);
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setMaxWidth(val) {
    getPrefs().maxWidth = Number(val);
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setTextAlign(align) {
    getPrefs().textAlign = align;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setMode(mode) {
    getPrefs().mode = mode;
    activePageIdx = 0;
    getApp().saveCurrentState();
    applyReaderPreferences();
    renderActiveChapter();
  }

  function setDyslexic(enabled) {
    getPrefs().dyslexic = Boolean(enabled);
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function toggleBionic() {
    const prefs = getPrefs();
    prefs.bionic = !prefs.bionic;
    getApp().saveCurrentState();
    applyReaderPreferences();
    renderActiveChapter();
  }

  function toggleRuler() {
    const prefs = getPrefs();
    prefs.ruler = !prefs.ruler;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setRulerHeight(val) {
    getPrefs().rulerHeight = Number(val);
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function toggleEasyMode() {
    const prefs = getPrefs();
    prefs.easyMode = !prefs.easyMode;
    easyActiveIdx = 0;
    getApp().saveCurrentState();
    applyReaderPreferences();
    renderActiveChapter();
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

  // ── Procedural Ambient Soundscapes (Web Audio API) ──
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

    // Filtered noise generator for Rain / Cafe / Fire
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
    if (soundMasterGain) {
      soundMasterGain.gain.value = Number(val) * 0.35;
    }
  }

  // Global keyboard & scroll bindings for Reader
  window.addEventListener('keydown', (e) => {
    const readerPage = document.getElementById('reader-page');
    if (!readerPage || !readerPage.classList.contains('active')) return;
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

    if (e.key === 'ArrowRight') nextStep();
    else if (e.key === 'ArrowLeft') prevStep();
    else if (e.key === 'Escape') closeAllDrawers();
  });

  window.addEventListener('scroll', () => {
    const readerPage = document.getElementById('reader-page');
    if (readerPage && readerPage.classList.contains('active')) {
      const prefs = getPrefs();
      if (prefs.mode === 'scroll' && !prefs.easyMode) {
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
    getActiveBook: () => activeBook
  };
})(window);
