/* ==========================================================================
   Helix Reader v2 — Full-Featured Reflowable & Fixed-Layout Reading Engine
   Supports EPUB (CFI/CSS/Images), PDF (PDF.js Canvas), Sanitized HTML, and
   Plain Text; Layout-Aware Paginated & Continuous Scroll modes; Reading
   Location Anchors; Touch Swipe; Keyboard Nav; Time Remaining; Footnotes;
   Bookmarks; Highlights; Margin Notes; Fullscreen; TTS & Soundscapes.
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml, escapeJsAttr, sanitizeUrl, sanitizeBookHtml } = global.HelixSecurity;

  let activeBook = null;
  let activePayload = null;
  let activeChapterIdx = 0;
  let activePageIdx = 0;
  let activeAnchorBlockIdx = 0;
  let chapterPages = []; // Array of arrays of { idx, text, html? }
  let easyActiveIdx = 0;
  let currentSessionState = null;

  // PDF State
  let activePdfDoc = null;
  let activePdfPage = 1;
  let activePdfScale = 1.0;
  let activePdfRenderTasks = [];

  // Worker State for non-blocking full-book search
  let searchWorker = null;
  let searchReqSeq = 0;

  // TTS & Audio State
  const ttsSynth = global.speechSynthesis || null;
  let isAudioPlaying = false;
  let isAudioPaused = false;
  let spokenParagraphs = [];
  let activeSpokenIndex = 0;
  let audioSpeed = 1.0;
  let selectedAudioLang = 'en';
  let selectedVoiceUri = 'auto';
  let availableVoices = [];
  let sleepTimerHandle = null;
  let sleepAtChapterEnd = false;

  // Companion & Auto-Hide State
  let assistActiveTab = 'summary';
  let chapterQuizState = {}; // key: `${bookId}:${chapterIdx}` -> { answers: {}, score: 0 }

  // Extended Diagnostics State (sanitized, zero personal content)
  let lastRenderDurationMs = 0;
  let lastCacheStatus = 'Idle';
  let lastRenderError = 'None';
  let renderErrorCount = 0;
  let autoHideTimer = null;
  let lastTurnDirection = 'next';
  let openingCurtainTimer = null;

  function showOpeningCurtain(book) {
    const curtain = document.getElementById('reader-opening-curtain');
    if (!curtain || !book) return;
    const reduced = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      curtain.classList.remove('is-visible');
      return;
    }
    clearTimeout(openingCurtainTimer);
    const titleEl = document.getElementById('reader-curtain-title');
    const authorEl = document.getElementById('reader-curtain-author');
    const coverEl = document.getElementById('reader-curtain-cover');
    if (titleEl) titleEl.textContent = book.title || 'Loading edition...';
    if (authorEl) authorEl.textContent = book.author || '';
    if (coverEl) {
      const safeCover = sanitizeUrl(book.cover || '');
      coverEl.src = safeCover || '';
      coverEl.style.display = safeCover ? 'block' : 'none';
    }
    curtain.classList.add('is-visible');
    openingCurtainTimer = setTimeout(hideOpeningCurtain, 900);
  }

  function hideOpeningCurtain() {
    clearTimeout(openingCurtainTimer);
    const curtain = document.getElementById('reader-opening-curtain');
    if (curtain) curtain.classList.remove('is-visible');
  }

  function resetReaderPrefs() {
    const st = getState();
    const defaults = (global.HelixStorage && global.HelixStorage.defaultReaderPrefs) || {};
    st.readerPrefs = { ...defaults };
    applyReaderPreferences();
    if (activePayload) renderActiveChapter(true);
    getApp().saveCurrentState();
    getApp().showNotification('Studio typography reset to editorial defaults.');
  }

  // Web Audio Soundscape State
  let audioCtx = null;
  let soundNodes = [];
  let soundMasterGain = null;

  // Selection & Touch State
  let lastSelectionText = '';
  let touchStartX = 0;
  let touchStartY = 0;
  let resizeTimer = null;

  // Active Reading Telemetry (Idle-filtered)
  let lastInteractionMs = Date.now();
  let telemetryIntervalId = null;

  function markReaderActivity() {
    lastInteractionMs = Date.now();
  }

  function recordActiveReadingSeconds(deltaSec) {
    const st = getState();
    if (!st.readingStats) {
      st.readingStats = {
        totalActiveSeconds: 0,
        dailySeconds: {},
        dailyMinutesGoal: 20,
        monthlyBooksGoal: 2,
        completedDates: {},
        chaptersCompleted: [],
        remindersEnabled: false,
        reminderHour: 20
      };
    }
    const today = new Date().toISOString().slice(0, 10);
    st.readingStats.totalActiveSeconds = (st.readingStats.totalActiveSeconds || 0) + deltaSec;
    st.readingStats.dailySeconds[today] = (st.readingStats.dailySeconds[today] || 0) + deltaSec;
    getApp().saveCurrentState();
  }

  function markChapterCompleted(bookId, chapterIdx) {
    if (!bookId) return;
    const st = getState();
    if (!st.readingStats) st.readingStats = { totalActiveSeconds: 0, dailySeconds: {}, chaptersCompleted: [] };
    if (!Array.isArray(st.readingStats.chaptersCompleted)) st.readingStats.chaptersCompleted = [];
    const chKey = `${bookId}::${chapterIdx}`;
    if (!st.readingStats.chaptersCompleted.includes(chKey)) {
      st.readingStats.chaptersCompleted.push(chKey);
      getApp().saveCurrentState();
    }
  }

  function startReadingTelemetry() {
    if (telemetryIntervalId) return;
    telemetryIntervalId = setInterval(() => {
      const readerPage = document.getElementById('reader-page');
      if (!readerPage || !readerPage.classList.contains('active') || document.hidden || !activeBook) return;
      const idleMs = Date.now() - lastInteractionMs;
      // Only accrue active reading time when user interacted within the last 60s OR TTS is actively narrating
      if (idleMs <= 60000 || (isAudioPlaying && !isAudioPaused)) {
        recordActiveReadingSeconds(15);
      }
    }, 15000);
  }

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

  function computeContrastText(hexColor) {
    const clean = String(hexColor || '').replace('#', '');
    if (clean.length !== 6) return '#1e1b18';
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.54 ? '#1e1b18' : '#efeae0';
  }

  function resolveDirection() {
    const prefs = getPrefs();
    if (prefs.direction === 'rtl' || prefs.direction === 'ltr') return prefs.direction;
    if (activeBook && /arabic|hebrew|persian|urdu|ar|he|fa|ur/i.test(activeBook.language || '')) return 'rtl';
    return 'ltr';
  }

  function applyReaderPreferences() {
    const prefs = getPrefs();
    const shell = document.getElementById('reader-shell');
    const viewport = document.getElementById('reader-viewport');
    const contentEl = document.getElementById('reader-content-text');
    if (!shell || !contentEl) return;

    if (!document.getElementById('helix-reader-fonts-link')) {
      const link = document.createElement('link');
      link.id = 'helix-reader-fonts-link';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=EB+Garamond:ital,wght@0,400..700;1,400..700&family=Inter:wght@400;500;600;700&family=Lora:ital,wght@0,400;0,600;0,700;1,400&display=swap';
      document.head.appendChild(link);
    }

    shell.classList.remove(
      'reader-surface-paper',
      'reader-surface-ivory',
      'reader-surface-sepia',
      'reader-surface-parchment',
      'reader-surface-forest',
      'reader-surface-sage',
      'reader-surface-grey',
      'reader-surface-highcontrast',
      'reader-surface-midnight',
      'reader-surface-charcoal',
      'reader-surface-slate',
      'reader-surface-oled',
      'reader-env-none',
      'reader-env-rainy-window',
      'reader-env-fireplace-study',
      'reader-env-moonlit-room',
      'reader-env-distraction-free'
    );
    if (prefs.surface && prefs.surface !== 'match') {
      shell.classList.add(`reader-surface-${prefs.surface}`);
    }
    const envName = prefs.environment || 'none';
    shell.classList.add(`reader-env-${envName}`);

    if (prefs.customBgColor && /^#[0-9a-f]{6}$/i.test(prefs.customBgColor)) {
      shell.style.setProperty('--r-bg', prefs.customBgColor);
      shell.style.setProperty('--r-page', prefs.customBgColor);
      shell.style.setProperty('--r-text', computeContrastText(prefs.customBgColor));
    } else {
      shell.style.removeProperty('--r-bg');
      shell.style.removeProperty('--r-page');
      shell.style.removeProperty('--r-text');
    }

    const fontMap = {
      lora: "'Lora', Georgia, serif",
      garamond: "'EB Garamond', Georgia, serif",
      atkinson: "'Atkinson Hyperlegible', 'Inter', sans-serif",
      inter: "'Inter', sans-serif",
      mono: "'JetBrains Mono', monospace"
    };
    const marginMap = {
      tight: 'clamp(0.75rem, 2vw, 1.4rem)',
      balanced: 'clamp(1.25rem, 4vw, 3.25rem)',
      generous: 'clamp(1.85rem, 6.5vw, 5rem)'
    };

    shell.style.setProperty('--reader-active-font', fontMap[prefs.fontFamily] || fontMap.lora);
    shell.style.setProperty('--reader-max-width', `${prefs.maxWidth || 720}px`);
    shell.style.setProperty('--reader-font-weight', String(prefs.fontWeight || 400));
    shell.style.setProperty('--reader-para-gap', `${prefs.paraSpacing || 1.25}em`);
    shell.style.setProperty('--reader-page-pad', marginMap[prefs.pageMargin] || marginMap.balanced);

    contentEl.style.fontSize = `${prefs.fontSize || 19}px`;
    contentEl.style.lineHeight = String(prefs.lineHeight || 1.85);
    contentEl.style.textAlign = prefs.textAlign || 'left';
    contentEl.classList.toggle('dyslexic-font', Boolean(prefs.dyslexic));
    contentEl.classList.toggle('reader-drop-caps', Boolean(prefs.dropCaps) && !prefs.bionic && !prefs.easyMode);
    const expTypo = Boolean(global.HelixTelemetry && global.HelixTelemetry.isFlag('experimentalReaderTypography'));
    shell.classList.toggle('reader-exp-typography', expTypo);

    const dir = resolveDirection();
    contentEl.setAttribute('dir', dir);
    if (viewport) {
      viewport.setAttribute('dir', dir);
      viewport.classList.toggle('is-double-spread', prefs.mode === 'double' && !prefs.easyMode && (window.innerWidth || 0) >= 980);
    }

    if (!prefs.autoHideNav) {
      shell.classList.remove('nav-autohidden');
    } else {
      scheduleAutoHideNav();
    }

    const fsLabel = document.getElementById('font-size-val');
    if (fsLabel) fsLabel.textContent = `${prefs.fontSize || 19}px`;
    const fsSlider = document.getElementById('reader-fontsize-slider');
    if (fsSlider) fsSlider.value = String(prefs.fontSize || 19);
    const bgInput = document.getElementById('reader-custom-bg-input');
    if (bgInput && prefs.customBgColor) bgInput.value = prefs.customBgColor;

    const rulerHeightLbl = document.getElementById('ruler-height-val-panel');
    if (rulerHeightLbl) rulerHeightLbl.textContent = `${prefs.rulerHeight || 48}px`;

    const ruler = document.getElementById('focus-ruler-overlay');
    if (ruler) {
      ruler.style.height = `${prefs.rulerHeight || 48}px`;
      ruler.style.display = prefs.ruler ? 'block' : 'none';
    }

    syncControlButtons();
    renderDiagHud();
  }

  function renderDiagHud() {
    const hud = document.getElementById('reader-diag-overlay');
    if (!hud) return;
    const enabled = Boolean(global.HelixTelemetry && global.HelixTelemetry.isFlag('readerDiagnosticsOverlay'));
    if (!enabled) {
      hud.style.display = 'none';
      return;
    }
    const prefs = getPrefs();
    const diag = (global.HelixTelemetry && global.HelixTelemetry.getMetrics().lastReaderDiag) || {};
    const totalCh = (activePayload && activePayload.chapters && activePayload.chapters.length) || 0;
    const engineLabel = activePdfDoc ? 'PDF.js Canvas' : (activeBook && activeBook.importFormat === 'epub' ? 'EPUB Reflow' : 'Helix Reflow');
    const bionicLabel = prefs.bionic ? `ON (${Math.round((Number(prefs.bionicIntensity) || 0.45) * 100)}%)` : 'OFF';
    const pagStatus = diag.paginationStatus || `${prefs.mode || 'scroll'} (${activePageIdx + 1}/${Math.max(1, chapterPages.length)})`;
    hud.style.display = 'block';
    hud.innerHTML = `
      <div style="font-weight:700; margin-bottom:0.2rem; color:var(--accent);">Reader Diagnostics HUD</div>
      <div>Engine: <strong>${escapeHtml(engineLabel)}</strong> · Format: ${escapeHtml((activeBook && activeBook.importFormat) || 'html')}</div>
      <div>Chapter: ${activeChapterIdx + 1}/${totalCh} · ${escapeHtml(pagStatus)}</div>
      <div>Surface: ${escapeHtml(prefs.surface || 'match')} · Font: ${escapeHtml(prefs.fontFamily || 'lora')} ${prefs.fontSize || 19}px · Bionic: ${escapeHtml(bionicLabel)}</div>
      <div>Load/Render: ${diag.loadDurationMs || 0}ms / ${lastRenderDurationMs}ms · Cache: ${escapeHtml(lastCacheStatus)}</div>
      <div>Errors: ${renderErrorCount} (${escapeHtml(lastRenderError)})</div>
    `;
  }

  function syncControlButtons() {
    const prefs = getPrefs();
    document.querySelectorAll('[data-reader-surface]').forEach((el) => {
      el.classList.toggle('active', el.dataset.readerSurface === prefs.surface && !prefs.customBgColor);
    });
    document.querySelectorAll('[data-reader-env]').forEach((el) => {
      el.classList.toggle('active', el.dataset.readerEnv === (prefs.environment || 'none'));
    });
    const envSel = document.getElementById('reader-env-quick-select');
    if (envSel) envSel.value = prefs.environment || 'none';
    document.querySelectorAll('[data-reader-font]').forEach((el) => {
      el.classList.toggle('active', el.dataset.readerFont === prefs.fontFamily);
    });
    document.querySelectorAll('[data-reader-weight]').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.readerWeight) === Number(prefs.fontWeight || 400));
    });
    document.querySelectorAll('[data-reader-spacing]').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.readerSpacing) === Number(prefs.lineHeight));
    });
    document.querySelectorAll('[data-reader-paraspacing]').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.readerParaspacing) === Number(prefs.paraSpacing || 1.25));
    });
    document.querySelectorAll('[data-reader-margin]').forEach((el) => {
      el.classList.toggle('active', el.dataset.readerMargin === (prefs.pageMargin || 'balanced'));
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
    document.querySelectorAll('[data-reader-dir]').forEach((el) => {
      el.classList.toggle('active', el.dataset.readerDir === (prefs.direction || 'auto'));
    });
    document.querySelectorAll('[data-bionic-intensity]').forEach((el) => {
      el.classList.toggle('active', Math.abs(Number(el.dataset.bionicIntensity) - (Number(prefs.bionicIntensity) || 0.45)) < 0.02);
    });

    const toggleMap = {
      'profile-dys': Boolean(prefs.dyslexic),
      'profile-std': !prefs.dyslexic,
      'btn-bionic-mode': Boolean(prefs.bionic),
      'btn-focus-ruler': Boolean(prefs.ruler),
      'btn-drop-caps': Boolean(prefs.dropCaps),
      'btn-page-anim': prefs.pageTurnAnim !== false,
      'btn-autohide-nav': Boolean(prefs.autoHideNav),
      'reader-easy-mode-btn': Boolean(prefs.easyMode),
      'reader-fullscreen-btn': Boolean(document.fullscreenElement)
    };
    for (const [id, active] of Object.entries(toggleMap)) {
      const btn = document.getElementById(id);
      if (btn) btn.classList.toggle('active', active);
    }
  }

  // ── Layout-Aware Reflowable Pagination ──
  function computeViewportBudgetHeight() {
    return Math.max(360, Math.min(920, (window.innerHeight || 800) - 245));
  }

  function isDoubleSpreadActive(prefs) {
    return Boolean(prefs && prefs.mode === 'double' && !prefs.easyMode && (window.innerWidth || 0) >= 980);
  }

  function computeLayoutPages(blocks, prefs) {
    if (!blocks || blocks.length === 0) return [[]];
    const doubleSpread = isDoubleSpreadActive(prefs);
    const padAllowance = prefs.pageMargin === 'generous' ? 140 : (prefs.pageMargin === 'tight' ? 32 : 76);
    const rawWidth = doubleSpread
      ? Math.floor((Math.min(1140, (window.innerWidth || 1200) - 96) - 56) / 2)
      : Math.min((prefs.maxWidth || 720), Math.max(270, (window.innerWidth || 800) - padAllowance));
    const widthPx = Math.max(250, rawWidth);
    const fontSize = prefs.fontSize || 19;
    const lineHeight = prefs.lineHeight || 1.85;
    const linePx = fontSize * lineHeight;
    const avgCharWidth = fontSize * (prefs.dyslexic ? 0.57 : 0.49);
    const charsPerLine = Math.max(20, Math.floor(widthPx / avgCharWidth));
    const budgetPx = computeViewportBudgetHeight();
    const paraGapPx = Math.round(fontSize * (prefs.paraSpacing || 1.25));

    const pages = [];
    let current = [];
    let usedPx = 0;

    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const len = (b.text || '').length;
      const estLines = Math.max(1, Math.ceil(len / charsPerLine));
      const blockPx = estLines * linePx + paraGapPx;

      const isTinyHeaderOnly = current.length === 1 && (current[0].text || '').length < 95;
      if (current.length > 0 && usedPx + blockPx > budgetPx && !isTinyHeaderOnly) {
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
    if ((prefs.mode === 'paginated' || prefs.mode === 'double') && chapterPages[activePageIdx] && chapterPages[activePageIdx][0]) {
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

  function parseRangesStr(str, maxValidIdx) {
    return String(str || '')
      .split(',')
      .map(seg => seg.split('-').map(n => parseInt(n, 10)))
      .filter(p => p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1]) && p[1] >= 0 && p[1] >= p[0])
      .map(p => [
        Math.max(0, p[0]),
        Number.isFinite(maxValidIdx) && maxValidIdx >= 0 ? Math.min(maxValidIdx, p[1]) : p[1]
      ])
      .filter(p => p[1] >= p[0]);
  }

  function mergeRangeList(existingStr, newRange, maxValidIdx) {
    const pairs = parseRangesStr(existingStr, maxValidIdx);
    if (Array.isArray(newRange) && newRange.length === 2) {
      const s = Math.max(0, Number(newRange[0]) || 0);
      const eRaw = Number(newRange[1]) || 0;
      const e = Number.isFinite(maxValidIdx) && maxValidIdx >= 0 ? Math.min(maxValidIdx, eRaw) : eRaw;
      if (e >= s) pairs.push([s, e]);
    }
    if (!pairs.length) return '';
    pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [pairs[0].slice()];
    for (let i = 1; i < pairs.length; i++) {
      const last = merged[merged.length - 1];
      if (pairs[i][0] <= last[1] + 1) {
        last[1] = Math.max(last[1], pairs[i][1]);
      } else {
        merged.push(pairs[i].slice());
      }
    }
    return merged.slice(-20).map(p => `${p[0]}-${p[1]}`).join(',');
  }

  function isIdxInRanges(idx, pairs) {
    for (let i = 0; i < pairs.length; i++) {
      if (idx >= pairs[i][0] && idx <= pairs[i][1]) return true;
    }
    return false;
  }

  function captureVisibleBlockRange() {
    if (activeBook && activeBook.importFormat === 'pdf') return [activePdfPage, activePdfPage];
    const ch = activePayload && activePayload.chapters && activePayload.chapters[activeChapterIdx];
    const maxParaIdx = ch && Array.isArray(ch.paragraphs) ? Math.max(0, ch.paragraphs.length - 1) : 0;
    const prefs = getPrefs();
    if ((prefs.mode === 'paginated' || prefs.mode === 'double') && chapterPages.length > 0) {
      const startSlice = chapterPages[activePageIdx] || [];
      const endPageIdx = isDoubleSpreadActive(prefs)
        ? Math.min(chapterPages.length - 1, activePageIdx + 1)
        : Math.min(chapterPages.length - 1, activePageIdx);
      const endSlice = chapterPages[endPageIdx] || startSlice || [];
      if (endSlice.length && startSlice.length) {
        const s = Math.min(maxParaIdx, Math.max(0, startSlice[0].idx || 0));
        const e = Math.min(maxParaIdx, Math.max(s, endSlice[endSlice.length - 1].idx || s));
        return [s, e];
      }
    }
    if (prefs.easyMode) {
      const e = Math.min(maxParaIdx, Math.max(0, easyActiveIdx || 0));
      return [e, e];
    }

    const nodes = document.querySelectorAll('#reader-content-text [data-block-idx]');
    let minVisible = Infinity;
    let maxVisible = -1;
    let hasLayout = false;
    const viewLimit = Math.max(220, (window.innerHeight || 900) - 12);
    for (const n of nodes) {
      const rect = n.getBoundingClientRect();
      if (rect.height > 0) {
        hasLayout = true;
        if (rect.bottom >= 60 && rect.top <= viewLimit) {
          const val = parseInt(n.dataset.blockIdx, 10);
          if (!isNaN(val)) {
            if (val < minVisible) minVisible = val;
            if (val > maxVisible) maxVisible = val;
          }
        }
      }
    }
    if (hasLayout && maxVisible >= 0 && minVisible <= maxVisible) {
      return [Math.max(0, minVisible), Math.min(maxParaIdx, maxVisible)];
    }
    const anchor = Math.min(maxParaIdx, Math.max(0, activeAnchorBlockIdx || 0));
    return [anchor, anchor];
  }

  function captureFurthestVisibleBlockIdx() {
    return captureVisibleBlockRange()[1];
  }

  function persistReadingLocation(pct) {
    if (!activeBook || !activePayload) return;
    const st = getState();
    if (!st.readingLocations) st.readingLocations = {};
    if (!st.chapterIndex) st.chapterIndex = {};
    st.chapterIndex[activeBook.id] = activeChapterIdx;

    const prevLoc = st.readingLocations[activeBook.id] || {};
    const prevMap = (prevLoc.chapterMaxBlocks && typeof prevLoc.chapterMaxBlocks === 'object')
      ? { ...prevLoc.chapterMaxBlocks }
      : {};
    const prevRanges = (prevLoc.accessedRanges && typeof prevLoc.accessedRanges === 'object')
      ? { ...prevLoc.accessedRanges }
      : {};

    const ch = activePayload.chapters[activeChapterIdx] || {};
    const maxParaIdx = Array.isArray(ch.paragraphs) && ch.paragraphs.length ? ch.paragraphs.length - 1 : 0;
    const blockIdx = captureVisibleBlockAnchor();
    const visibleRange = captureVisibleBlockRange();
    const furthestVisible = visibleRange[1];
    activeAnchorBlockIdx = blockIdx;

    const chKey = String(activeChapterIdx);
    prevRanges[chKey] = mergeRangeList(prevRanges[chKey], visibleRange, maxParaIdx);
    const parsedForCh = parseRangesStr(prevRanges[chKey], maxParaIdx);
    const highestInCh = parsedForCh.length ? parsedForCh[parsedForCh.length - 1][1] : furthestVisible;
    prevMap[chKey] = Math.max(Number.isFinite(prevMap[chKey]) ? prevMap[chKey] : -1, highestInCh);

    // Keep maps bounded safely (<= 400 entries)
    for (const mapObj of [prevMap, prevRanges]) {
      const mapKeys = Object.keys(mapObj);
      if (mapKeys.length > 400) {
        for (const k of mapKeys.slice(0, mapKeys.length - 400)) delete mapObj[k];
      }
    }

    const nowIso = new Date().toISOString();
    if (!currentSessionState || currentSessionState.bookId !== activeBook.id) {
      currentSessionState = {
        bookId: activeBook.id,
        startedAt: nowIso,
        startChapterIdx: activeChapterIdx,
        startBlockIdx: visibleRange[0],
        startPageIdx: activePageIdx,
        endChapterIdx: activeChapterIdx,
        endBlockIdx: furthestVisible,
        endPageIdx: activePageIdx,
        updatedAt: nowIso
      };
    } else {
      currentSessionState.endChapterIdx = activeChapterIdx;
      currentSessionState.endBlockIdx = furthestVisible;
      currentSessionState.endPageIdx = activePageIdx;
      currentSessionState.updatedAt = nowIso;
    }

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
      chapterMaxBlocks: prevMap,
      accessedRanges: prevRanges,
      legacyMigratedFromUncertainHistory: Boolean(prevLoc.legacyMigratedFromUncertainHistory),
      currentSession: { ...currentSessionState },
      lastSession: prevLoc.lastSession || null,
      updatedAt: nowIso
    };
    st.progress[activeBook.id] = pct;
    getApp().saveCurrentState();
  }

  function formatBionicText(plainText) {
    const ratio = Math.min(0.7, Math.max(0.2, Number(getPrefs().bionicIntensity) || 0.45));
    return plainText
      .split(/(\s+)/)
      .map((tok) => {
        if (/^\s+$/.test(tok) || tok.length <= 1) return escapeHtml(tok);
        const splitIdx = Math.max(1, Math.min(tok.length - 1, Math.ceil(tok.length * ratio)));
        return `<strong>${escapeHtml(tok.slice(0, splitIdx))}</strong>${escapeHtml(tok.slice(splitIdx))}`;
      })
      .join('');
  }

  function parseInlineEmphasisSegments(rawText) {
    const str = String(rawText || '');
    const segments = [];
    const empRe = /(^|[^a-zA-Z0-9])_([^_\n]{1,140}?)_(?=$|[^a-zA-Z0-9])/g;
    let last = 0;
    let m;
    while ((m = empRe.exec(str)) !== null) {
      const prefix = m[1] || '';
      const start = m.index + prefix.length;
      if (start > last) {
        segments.push({ text: str.slice(last, start), em: false });
      }
      segments.push({ text: m[2], em: true });
      last = empRe.lastIndex;
    }
    if (last < str.length) {
      segments.push({ text: str.slice(last), em: false });
    }
    return segments.length ? segments : [{ text: str, em: false }];
  }

  function renderParagraphHtml(text, paraIdx, bookHighlights) {
    const cleanDisplayText = parseInlineEmphasisSegments(text).map((s) => s.text).join('');
    const prefs = getPrefs();
    if (prefs.bionic) {
      return formatBionicText(cleanDisplayText);
    }

    const matches = bookHighlights.filter((h) => h.text && (text.includes(h.text) || cleanDisplayText.includes(h.text)));
    if (matches.length > 0) {
      let safe = escapeHtml(cleanDisplayText);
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

    const segments = parseInlineEmphasisSegments(text);
    let charPos = 0;
    return segments
      .map((seg) => {
        const inner = seg.text
          .split(/(\s+)/)
          .map((tok) => {
            if (!tok) return '';
            if (/^\s+$/.test(tok)) {
              charPos += tok.length;
              return tok;
            }
            const len = tok.length;
            const html = `<span class="reader-word" id="rw-${paraIdx}-${charPos}" data-char="${charPos}" data-len="${len}">${escapeHtml(tok)}</span>`;
            charPos += len;
            return html;
          })
          .join('');
        return seg.em ? `<em>${inner}</em>` : inner;
      })
      .join('');
  }

  function renderBlockHtml(b, localIdx, bookHighlights) {
    const illMatch = String(b.text || '').match(/^\[Illustration(?::\s*(.+?))?\]$/i);
    if (illMatch) {
      const cap = (illMatch[1] || 'Editorial Illustration Plate').trim();
      return `<figure class="reader-illustration" id="r-para-${localIdx}" data-block-idx="${b.idx}"><div class="ill-badge">🖼 Illustration</div><figcaption>${escapeHtml(cap)}</figcaption></figure>`;
    }
    const ut = global.HelixTranslator;
    const utState = ut && typeof ut.getUiState === 'function' ? ut.getUiState() : { mode: 'original', targetLang: 'es' };
    if (ut && utState.mode !== 'original' && activeBook) {
      const tr = ut.getTranslationForParagraphSync(activeBook.id, activeChapterIdx, b.idx, utState.targetLang);
      if (tr && tr.translatedText) {
        const dirAttr = tr.rtl ? 'dir="rtl"' : 'dir="ltr"';
        const langAttr = `lang="${escapeHtml(tr.targetLang)}"`;
        if (utState.mode === 'side-by-side') {
          return `<div class="reader-side-by-side" id="r-para-${localIdx}" data-block-idx="${b.idx}">
            <p class="reader-orig-para">${renderParagraphHtml(b.text, localIdx, bookHighlights)}</p>
            <p class="reader-trans-block ${tr.rtl ? 'is-rtl' : ''}" ${dirAttr} ${langAttr}>${escapeHtml(tr.translatedText)}</p>
          </div>`;
        }
        if (utState.mode === 'translated') {
          return `<p id="r-para-${localIdx}" data-block-idx="${b.idx}" class="reader-trans-only ${tr.rtl ? 'is-rtl' : ''}" ${dirAttr} ${langAttr}>${escapeHtml(tr.translatedText)}</p>`;
        }
      }
    }
    const prefs = getPrefs();
    if (b.html && !prefs.bionic && /<(img|figure|sup|table|aside)|data-internal-anchor/i.test(b.html)) {
      const cleanHtml = sanitizeBookHtml(b.html, { allowBlobImages: true }).replace(
        /\[Footnote\s+(\d+|[a-z]):\s*([^\]]+)\]/gi,
        (_, num, txt) => `<button type="button" class="fn-inline-btn" data-fn-num="${escapeHtml(num)}" data-fn-text="${escapeHtml(txt.replace(/\s+/g, ' ').trim())}" title="View footnote ${escapeHtml(num)}">[${escapeHtml(num)}]</button>`
      );
      return `<div class="reader-rich-block" id="r-para-${localIdx}" data-block-idx="${b.idx}">${cleanHtml}</div>`;
    }
    const fnMatch = String(b.text || '').match(/\[Footnote\s+(\d+|[a-z]):\s*([\s\S]+?)\]/i);
    if (fnMatch) {
      const idx = fnMatch.index;
      const before = b.text.slice(0, idx);
      const after = b.text.slice(idx + fnMatch[0].length);
      const fnNote = fnMatch[2].replace(/\s+/g, ' ').trim();
      const fnTag = `<button type="button" class="fn-inline-btn" data-fn-num="${escapeHtml(fnMatch[1])}" data-fn-text="${escapeHtml(fnNote)}" title="View footnote ${escapeHtml(fnMatch[1])}">[${escapeHtml(fnMatch[1])}]</button>`;
      return `<p id="r-para-${localIdx}" data-block-idx="${b.idx}">${renderParagraphHtml(before, localIdx, bookHighlights)}${fnTag}${after ? renderParagraphHtml(after, localIdx + 10000, bookHighlights) : ''}</p>`;
    }
    return `<p id="r-para-${localIdx}" data-block-idx="${b.idx}">${renderParagraphHtml(b.text, localIdx, bookHighlights)}</p>`;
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
        if ((prefs.mode === 'paginated' || prefs.mode === 'double') && chapterPages.length > 0) {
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

    // Archive prior session if book is being reopened after closing or an idle gap
    const nowIso = new Date().toISOString();
    if (savedLoc) {
      if (!st.readingLocations) st.readingLocations = {};
      if (!savedLoc.accessedRanges && ((savedLoc.chapterIdx || 0) > 0 || (savedLoc.pct || 0) > 0)) {
        savedLoc.legacyMigratedFromUncertainHistory = true;
      }
      const prevCurr = savedLoc.currentSession;
      if (prevCurr && (prevCurr.endedAt || (Date.now() - Date.parse(prevCurr.updatedAt || savedLoc.updatedAt || 0) > 15000))) {
        savedLoc.lastSession = {
          ...prevCurr,
          endedAt: prevCurr.endedAt || prevCurr.updatedAt || savedLoc.updatedAt || nowIso
        };
      }
      currentSessionState = {
        bookId,
        startedAt: nowIso,
        startChapterIdx: activeChapterIdx,
        startBlockIdx: activeAnchorBlockIdx,
        startPageIdx: activePageIdx,
        endChapterIdx: activeChapterIdx,
        endBlockIdx: activeAnchorBlockIdx,
        endPageIdx: activePageIdx,
        updatedAt: nowIso
      };
      savedLoc.currentSession = { ...currentSessionState };
      st.readingLocations[bookId] = savedLoc;
    } else {
      currentSessionState = {
        bookId,
        startedAt: nowIso,
        startChapterIdx: activeChapterIdx,
        startBlockIdx: activeAnchorBlockIdx,
        startPageIdx: activePageIdx,
        endChapterIdx: activeChapterIdx,
        endBlockIdx: activeAnchorBlockIdx,
        endPageIdx: activePageIdx,
        updatedAt: nowIso
      };
    }
    app.saveCurrentState();

    document.body.classList.add('in-reader');
    app.showReaderView(bookId);
    applyReaderPreferences();
    showOpeningCurtain(book);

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

    const loadStart = performance.now();
    lastRenderError = 'None';
    activePayload = await global.HelixAPI.fetchLegalFullText(book);
    if (!activeBook || activeBook.id !== book.id) return;
    const loadDurationMs = Math.round(performance.now() - loadStart);
    lastCacheStatus = activePayload && activePayload.isOfflineSaved
      ? 'IndexedDB Offline Cache'
      : (book.isUserImport || book.importFormat ? 'IndexedDB Personal Import' : ((activePayload && activePayload.sourceLabel && activePayload.sourceLabel.includes('Bundled')) || book.public_domain ? 'Verified Static Bundle' : 'Live Provider Cache'));
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'Books', 'CONTENT_LOAD', `Loaded book content via ${activePayload?.sourceLabel || 'Catalog'} (${loadDurationMs} ms)`, {
        durationMs: loadDurationMs,
        meta: { isFullText: Boolean(activePayload?.isFullText), chapters: (activePayload?.chapters && activePayload.chapters.length) || 0 }
      });
      if (book.importFormat === 'epub') {
        global.HelixTelemetry.emit('SUCCESS', 'Reader', 'EPUB_RENDER', `Rendered EPUB package (${activePayload?.chapters?.length || 0} spine sections)`, { durationMs: loadDurationMs });
      }
    }

    // PDF Binary Handling via PDF.js
    if (book.importFormat === 'pdf') {
      const openedPdf = await tryOpenPdfBinary(book);
      if (openedPdf) {
        renderTocDrawer();
        renderAnnotationsDrawer();
        updateBookmarkButton();
        if (global.HelixTelemetry) {
          global.HelixTelemetry.recordReaderInit({
            engine: 'PDF.js Canvas',
            format: 'pdf',
            chapterCount: activePdfDoc ? activePdfDoc.numPages : 0,
            totalPages: activePdfDoc ? activePdfDoc.numPages : 1,
            loadDurationMs,
            renderDurationMs: lastRenderDurationMs,
            cacheStatus: lastCacheStatus,
            paginationStatus: `PDF Page ${activePdfPage}/${activePdfDoc ? activePdfDoc.numPages : 1}`,
            renderErrors: renderErrorCount,
            lastRenderError,
            formatNote: 'PDF.js Sandbox Worker Ready'
          });
        }
        renderDiagHud();
        return;
      }
    }

    if (activeChapterIdx >= activePayload.chapters.length) {
      activeChapterIdx = 0;
      activeAnchorBlockIdx = 0;
      activePageIdx = 0;
    }

    await renderActiveChapter(Boolean(savedLoc && (savedLoc.blockIdx > 0 || savedLoc.scrollY > 40 || savedLoc.pageIdx > 0)));
    renderTocDrawer();
    renderAnnotationsDrawer();
    updateBookmarkButton();
    markReaderActivity();
    startReadingTelemetry();
    if (global.HelixTelemetry) {
      const engineName = book.importFormat === 'epub' ? 'EPUB Reflow' : 'Helix Reflow';
      const prefsNow = getPrefs();
      const pagText = prefsNow.mode === 'double'
        ? `Double Spread (${activePageIdx + 1}/${Math.max(1, chapterPages.length)})`
        : (prefsNow.mode === 'paginated' ? `Single Page (${activePageIdx + 1}/${Math.max(1, chapterPages.length)})` : 'Continuous Scroll');
      global.HelixTelemetry.recordReaderInit({
        engine: engineName,
        format: book.importFormat || (book.contentSource || 'JSON').toLowerCase(),
        chapterCount: (activePayload.chapters && activePayload.chapters.length) || 0,
        totalPages: chapterPages.length || 1,
        loadDurationMs,
        renderDurationMs: lastRenderDurationMs,
        cacheStatus: lastCacheStatus,
        paginationStatus: pagText,
        renderErrors: renderErrorCount,
        lastRenderError,
        formatNote: activePayload.isFullText ? 'Full Text Verified' : 'Preview / External Borrow'
      });
    }
  }

  // ── PDF.js Canvas Renderer (Local IndexedDB OR Verified CORS Public-Domain PDFs) ──
  async function tryOpenPdfBinary(book) {
    try {
      let bufferData = null;
      if (book._rawBuffer) {
        bufferData = book._rawBuffer;
      } else if (book._remotePdfUrl || book.remotePdfUrl) {
        const pdfUrl = book._remotePdfUrl || book.remotePdfUrl;
        const pdfRes = await fetch(pdfUrl);
        if (!pdfRes.ok) throw new Error(`HTTP ${pdfRes.status}`);
        bufferData = await pdfRes.arrayBuffer();
      } else {
        const fileRec = await global.HelixStorage.getBookFile(book.id);
        bufferData = fileRec && fileRec.buffer ? fileRec.buffer : null;
      }
      if (!bufferData) {
        lastRenderError = 'PDF binary not found in store or remote source';
        renderErrorCount++;
        return false;
      }

      const pdfjs = await global.HelixImporter.ensurePdfJsLoaded();
      activePdfDoc = await pdfjs.getDocument({
        data: bufferData.slice(0),
        isEvalSupported: false,
        disableAutoFetch: true,
        disableStream: true
      }).promise;
      activePdfPage = Math.max(1, Math.min(activePdfDoc.numPages, activePdfPage || 1));
      await renderPdfView();
      if (global.HelixTelemetry) {
        global.HelixTelemetry.emit('SUCCESS', 'Reader', 'PDF_RENDER', `Rendered PDF document (${activePdfDoc.numPages} pages) via PDF.js`);
      }
      return true;
    } catch (e) {
      renderErrorCount++;
      lastRenderError = `PDF: ${(e && e.message) ? String(e.message).slice(0, 60) : 'Render fallback'}`;
      getApp().showNotification(`PDF rendering fallback to text: ${e.message}`);
      return false;
    }
  }

  async function renderPdfView() {
    if (!activePdfDoc || !activeBook) return;
    const renderStart = performance.now();
    const contentEl = document.getElementById('reader-content-text');
    const pdfStage = document.getElementById('reader-pdf-stage');
    const pdfCtrls = document.getElementById('reader-pdf-controls');
    const pagerEl = document.getElementById('reader-pager-bar');
    if (!pdfStage || !contentEl) return;

    while (activePdfRenderTasks.length) {
      const t = activePdfRenderTasks.pop();
      try { if (t && typeof t.cancel === 'function') t.cancel(); } catch (_) {}
    }

    contentEl.style.display = 'none';
    pdfStage.style.display = 'flex';
    if (pdfCtrls) pdfCtrls.style.display = 'flex';

    const total = activePdfDoc.numPages;
    activeChapterIdx = activePdfPage - 1;
    const prefs = getPrefs();
    const renderSnapBookId = activeBook.id;
    const renderSnapPage = activePdfPage;

    const zoomLabel = document.getElementById('pdf-zoom-val');
    if (zoomLabel) zoomLabel.textContent = `${Math.round(activePdfScale * 100)}%`;

    document.getElementById('reader-display-title').textContent = `${activeBook.title}`;
    const folioLeftPdf = document.getElementById('reader-folio-left');
    const folioRightPdf = document.getElementById('reader-folio-right');
    if (folioLeftPdf) folioLeftPdf.textContent = `PERSONAL PDF STUDIO · ${(activeBook.title || '').toUpperCase().slice(0, 38)}`;
    if (folioRightPdf) folioRightPdf.textContent = `PAGE ${activePdfPage} OF ${total}`;
    hideOpeningCurtain();
    document.getElementById('reader-chapter-subtitle').innerHTML = `
      <span>${escapeHtml(activeBook.author)}</span>
      <span>PDF Page ${activePdfPage} of ${total}</span>
      <span>Personal PDF Studio</span>
    `;

    pdfStage.innerHTML = '';
    const pagesToRender = prefs.mode === 'scroll'
      ? Array.from({ length: Math.min(total, 3) }, (_, k) => Math.min(total, activePdfPage + k)).filter((v, i, a) => a.indexOf(v) === i)
      : [activePdfPage];

    const containerW = Math.min(880, Math.max(290, (window.innerWidth || 800) - 56));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    for (const pNum of pagesToRender) {
      if (!activeBook || activeBook.id !== renderSnapBookId || activePdfPage !== renderSnapPage) return;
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
      const renderTask = page.render({ canvasContext: ctx, viewport: vp });
      activePdfRenderTasks.push(renderTask);
      try {
        await renderTask.promise;
      } catch (err) {
        if (err && err.name === 'RenderingCancelledException') return;
        throw err;
      }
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
    lastRenderDurationMs = Math.max(1, Math.round(performance.now() - renderStart));
    if (global.HelixTelemetry) {
      global.HelixTelemetry.updateReaderDiag({
        currentChapter: activePdfPage,
        chapterCount: total,
        totalPages: total,
        renderDurationMs: lastRenderDurationMs,
        cacheStatus: lastCacheStatus,
        paginationStatus: `PDF Page ${activePdfPage}/${total}`,
        renderErrors: renderErrorCount,
        lastRenderError
      });
    }
    renderDiagHud();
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
    const renderStart = performance.now();

    const ch = await global.HelixAPI.ensureChapterLoaded(activePayload.chapters[activeChapterIdx]);
    if (global.HelixTranslator && activeBook && global.HelixTranslator.getUiState().mode !== 'original') {
      await global.HelixTranslator.hydrateChapterTranslations(activeBook.id, activeChapterIdx, global.HelixTranslator.getPreferredTargetLang());
    }
    const st = getState();
    st.chapterIndex[activeBook.id] = activeChapterIdx;

    const totalChapters = activePayload.chapters.length;
    const paras = ch.paragraphs || [];
    const rich = Array.isArray(ch.richBlocks) ? ch.richBlocks : [];
    const blocks = paras.map((p, idx) => ({ idx, text: p, html: (rich[idx] && rich[idx].html) || '' }));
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
      if (externalNoticeEl) externalNoticeEl.style.display = 'none';
      if (preserveAnchor && activeAnchorBlockIdx < blocks.length) {
        easyActiveIdx = activeAnchorBlockIdx;
      }
      if (easyActiveIdx >= blocks.length) easyActiveIdx = 0;
      if (!isFocusReadableBlock(blocks[easyActiveIdx]?.text)) {
        easyActiveIdx = findNextReadableBlockIdx(paras, easyActiveIdx, 1);
      }
      const singleBlock = blocks[easyActiveIdx] || { idx: easyActiveIdx, text: '' };
      contentEl.innerHTML = renderBlockHtml(singleBlock, 0, bookHighlights);
      renderPagerControls(easyActiveIdx, Math.max(1, blocks.length), 'Segment');
    } else if (prefs.mode === 'paginated' || prefs.mode === 'double') {
      chapterPages = computeLayoutPages(blocks, prefs);
      if (preserveAnchor) {
        activePageIdx = findPageIndexForBlock(chapterPages, activeAnchorBlockIdx);
      }
      const doubleActive = isDoubleSpreadActive(prefs);
      if (doubleActive && activePageIdx % 2 === 1) activePageIdx = Math.max(0, activePageIdx - 1);
      if (activePageIdx >= chapterPages.length) activePageIdx = Math.max(0, chapterPages.length - 1);

      if (doubleActive) {
        const leftSlice = chapterPages[activePageIdx] || [];
        const rightSlice = chapterPages[activePageIdx + 1] || [];
        const renderSlice = (arr, offset) => arr.map((b, k) => renderBlockHtml(b, offset + k, bookHighlights)).join('');
        contentEl.innerHTML = `<div class="reader-double-columns"><div class="double-col-left">${renderSlice(leftSlice, 0)}</div><div class="double-col-right">${rightSlice.length ? renderSlice(rightSlice, leftSlice.length) : '<p style="opacity:0.4; font-style:italic;">End of chapter spread.</p>'}</div></div>`;
        if (leftSlice[0]) activeAnchorBlockIdx = leftSlice[0].idx;
        const spreadEnd = Math.min(chapterPages.length, activePageIdx + 2);
        renderPagerControls(activePageIdx, chapterPages.length, `Spread ${activePageIdx + 1}–${spreadEnd}`);
      } else {
        const slice = chapterPages[activePageIdx] || [];
        contentEl.innerHTML = slice
          .map((b, localIdx) => renderBlockHtml(b, localIdx, bookHighlights))
          .join('');
        if (slice[0]) activeAnchorBlockIdx = slice[0].idx;
        renderPagerControls(activePageIdx, chapterPages.length, 'Display Page');
      }

      if (prefs.pageTurnAnim !== false && prefs.environment !== 'distraction-free') {
        const dirCls = lastTurnDirection === 'prev' ? 'page-turn-prev' : 'page-turn-next';
        contentEl.classList.remove('page-turn-anim', 'page-turn-next', 'page-turn-prev');
        void contentEl.offsetWidth;
        contentEl.classList.add('page-turn-anim', dirCls);
      }
    } else if (hasRichHtml) {
      chapterPages = [];
      const sanitized = sanitizeBookHtml(ch.html, { allowBlobImages: true });
      contentEl.innerHTML = `<div class="reader-rich-html">${sanitized}</div>`;
      // Tag block elements cleanly for scroll anchor tracking
      contentEl.querySelectorAll('p, blockquote, h2, h3, figure, aside').forEach((el, idx) => {
        el.dataset.blockIdx = String(idx);
      });
      renderChapterOnlyPager(totalChapters);
      if (preserveAnchor && activeAnchorBlockIdx > 0) {
        const anchorEl = contentEl.querySelector(`[data-block-idx="${activeAnchorBlockIdx}"]`);
        if (anchorEl) setTimeout(() => anchorEl.scrollIntoView({ block: 'start' }), 40);
      }
    } else {
      chapterPages = [];
      contentEl.innerHTML = blocks
        .map((b) => renderBlockHtml(b, b.idx, bookHighlights))
        .join('');
      renderChapterOnlyPager(totalChapters);
      if (preserveAnchor) {
        const savedLoc = activeBook && st.readingLocations && st.readingLocations[activeBook.id];
        if (activeAnchorBlockIdx > 0) {
          const anchorEl = contentEl.querySelector(`[data-block-idx="${activeAnchorBlockIdx}"]`);
          if (anchorEl) setTimeout(() => anchorEl.scrollIntoView({ block: 'start' }), 40);
        } else if (savedLoc && savedLoc.scrollY > 40) {
          setTimeout(() => window.scrollTo({ top: savedLoc.scrollY, behavior: 'auto' }), 40);
        }
      }
    }

    const remStats = computeRemainingBookStats();
    const chProgressPct = (prefs.mode === 'paginated' || prefs.mode === 'double') && chapterPages.length > 0
      ? Math.min(100, Math.round(((activePageIdx + (isDoubleSpreadActive(prefs) ? 2 : 1)) / chapterPages.length) * 100))
      : (activeChapterIdx === totalChapters - 1 ? 100 : Math.min(100, Math.round(((activeAnchorBlockIdx + 1) / Math.max(1, blocks.length)) * 100)));

    const printPagesMeta = activeBook && activeBook.pages && !activeBook.isCustom ? ` · ${activeBook.pages} print pp.` : '';
    document.getElementById('reader-display-title').textContent = ch.title || activeBook.title;
    document.getElementById('reader-chapter-subtitle').innerHTML = `
      <span>${escapeHtml(activeBook.author)}${activePayload.translator ? ` · trans. ${escapeHtml(activePayload.translator)}` : ''}</span>
      <span>Ch. ${activeChapterIdx + 1} of ${totalChapters} (${chProgressPct}%)${escapeHtml(printPagesMeta)}</span>
      <span>~${chEstMin} min chapter · ${formatDurationLabel(remStats.estRemMin)}</span>
      <span>${escapeHtml(activePayload.sourceLabel)}</span>
    `;

    // Legal Licence & Source Attribution Banner (hidden during Paragraph Focus Mode on full-text books)
    if (externalNoticeEl && !(prefs.easyMode && activePayload.isFullText)) {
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

    const folioLeft = document.getElementById('reader-folio-left');
    const folioRight = document.getElementById('reader-folio-right');
    if (folioLeft) {
      const shortBook = (activeBook.title || 'Folio').slice(0, 36).toUpperCase();
      folioLeft.textContent = `CH. ${activeChapterIdx + 1}/${totalChapters} · ${shortBook}`;
    }
    if (folioRight) {
      if (prefs.easyMode) {
        folioRight.textContent = `FOCUS SEGMENT ${easyActiveIdx + 1}/${Math.max(1, blocks.length)}`;
      } else if (isDoubleSpreadActive(prefs) && chapterPages.length > 0) {
        const end = Math.min(chapterPages.length, activePageIdx + 2);
        folioRight.textContent = `SPREAD ${activePageIdx + 1}–${end} OF ${chapterPages.length} (REFLOWABLE)`;
      } else if (prefs.mode === 'paginated' && chapterPages.length > 0) {
        folioRight.textContent = `DISPLAY PAGE ${activePageIdx + 1} OF ${chapterPages.length} (REFLOWABLE)`;
      } else {
        folioRight.textContent = `CONTINUOUS FLOW · ${blocks.length} PASSAGES`;
      }
    }
    hideOpeningCurtain();

    updateProgressPct(remStats);
    renderTocDrawer();
    updateBookmarkButton();
    if (document.getElementById('reader-assist-drawer')?.classList.contains('show')) {
      renderAssistDrawer();
    }
    lastRenderDurationMs = Math.max(1, Math.round(performance.now() - renderStart));
    const pagStatus = prefs.mode === 'double'
      ? `Double Spread (${activePageIdx + 1}/${Math.max(1, chapterPages.length)})`
      : (prefs.mode === 'paginated' ? `Single Page (${activePageIdx + 1}/${Math.max(1, chapterPages.length)})` : `Continuous Scroll (${blocks.length} blocks)`);
    if (global.HelixTelemetry) {
      global.HelixTelemetry.updateReaderDiag({
        currentChapter: activeChapterIdx + 1,
        chapterCount: totalChapters,
        totalPages: Math.max(1, chapterPages.length),
        renderDurationMs: lastRenderDurationMs,
        cacheStatus: lastCacheStatus,
        paginationStatus: pagStatus,
        renderErrors: renderErrorCount,
        lastRenderError
      });
    }
    renderDiagHud();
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
    if (activeBook && idx > activeChapterIdx) {
      // Only mark the chapter being left completed if the reader actually reached its closing paragraph
      const st = getState();
      const prevChObj = activePayload.chapters[activeChapterIdx];
      const prevLen = (prevChObj && Array.isArray(prevChObj.paragraphs)) ? prevChObj.paragraphs.length : 0;
      const locPrev = (st.readingLocations && st.readingLocations[activeBook.id]) || {};
      const prevPairs = parseRangesStr(locPrev.accessedRanges && locPrev.accessedRanges[String(activeChapterIdx)], Math.max(0, prevLen - 1));
      const reachedEnd = prevLen <= 1 || prevPairs.some((p) => p[1] >= prevLen - 1);
      if (reachedEnd) {
        markChapterCompleted(activeBook.id, activeChapterIdx);
      }
    }
    stopAudio();
    lastTurnDirection = idx < activeChapterIdx ? 'prev' : 'next';
    activeChapterIdx = idx;
    activePageIdx = 0;
    activeAnchorBlockIdx = 0;
    easyActiveIdx = 0;
    await renderActiveChapter(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function nextStep() {
    if (!activePayload) return;
    lastTurnDirection = 'next';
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
      let nextIdx = -1;
      for (let i = easyActiveIdx + 1; i < paras.length; i++) {
        if (isFocusReadableBlock(paras[i])) { nextIdx = i; break; }
      }
      if (nextIdx >= 0) {
        easyActiveIdx = nextIdx;
        activeAnchorBlockIdx = easyActiveIdx;
        await renderActiveChapter(false);
      } else if (activeChapterIdx < activePayload.chapters.length - 1) {
        await goToChapter(activeChapterIdx + 1);
      }
      return;
    }
    if (prefs.mode === 'paginated' || prefs.mode === 'double') {
      const step = isDoubleSpreadActive(prefs) ? 2 : 1;
      if (activePageIdx + step < chapterPages.length) {
        activePageIdx += step;
        await renderActiveChapter(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (activeChapterIdx < activePayload.chapters.length - 1) {
        // Reaching the end of the current chapter marks its paragraphs fully accessed
        const st = getState();
        const chObj = activePayload.chapters[activeChapterIdx];
        if (activeBook && st.readingLocations?.[activeBook.id] && chObj && Array.isArray(chObj.paragraphs)) {
          if (!st.readingLocations[activeBook.id].chapterMaxBlocks) st.readingLocations[activeBook.id].chapterMaxBlocks = {};
          st.readingLocations[activeBook.id].chapterMaxBlocks[String(activeChapterIdx)] = Math.max(0, chObj.paragraphs.length - 1);
        }
        await goToChapter(activeChapterIdx + 1);
      }
    } else if (activeChapterIdx < activePayload.chapters.length - 1) {
      await goToChapter(activeChapterIdx + 1);
    }
  }

  async function prevStep() {
    if (!activePayload) return;
    lastTurnDirection = 'prev';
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
      const paras = activePayload.chapters[activeChapterIdx].paragraphs || [];
      let prevIdx = -1;
      for (let i = easyActiveIdx - 1; i >= 0; i--) {
        if (isFocusReadableBlock(paras[i])) { prevIdx = i; break; }
      }
      if (prevIdx >= 0) {
        easyActiveIdx = prevIdx;
        activeAnchorBlockIdx = easyActiveIdx;
        await renderActiveChapter(false);
      } else if (activeChapterIdx > 0) {
        await goToChapter(activeChapterIdx - 1);
        const prevParas = activePayload.chapters[activeChapterIdx]?.paragraphs || [];
        easyActiveIdx = findNextReadableBlockIdx(prevParas, prevParas.length - 1, -1);
        activeAnchorBlockIdx = easyActiveIdx;
        await renderActiveChapter(false);
      }
      return;
    }
    if (prefs.mode === 'paginated' || prefs.mode === 'double') {
      const step = isDoubleSpreadActive(prefs) ? 2 : 1;
      if (activePageIdx > 0) {
        activePageIdx = Math.max(0, activePageIdx - step);
        await renderActiveChapter(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (activeChapterIdx > 0) {
        await goToChapter(activeChapterIdx - 1);
      }
    } else if (activeChapterIdx > 0) {
      await goToChapter(activeChapterIdx - 1);
    }
  }

  let scrollPersistTimer = null;

  function updateProgressPct(remStatsOverride, debounced = false) {
    if (!activeBook || !activePayload) return;
    const totalCh = Math.max(1, activePayload.chapters.length);
    const prefs = getPrefs();
    let subRatio = 0;
    if ((prefs.mode === 'paginated' || prefs.mode === 'double') && chapterPages.length > 0) {
      const step = isDoubleSpreadActive(prefs) ? 2 : 1;
      subRatio = Math.min(1, (activePageIdx + step) / chapterPages.length);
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

    if (debounced) {
      clearTimeout(scrollPersistTimer);
      scrollPersistTimer = setTimeout(() => persistReadingLocation(pct), 240);
    } else {
      clearTimeout(scrollPersistTimer);
      persistReadingLocation(pct);
    }
  }

  function closeReader() {
    hideOpeningCurtain();
    clearTimeout(scrollPersistTimer);
    updateProgressPct(null, false);
    if (activeBook && getState().readingLocations?.[activeBook.id]) {
      const loc = getState().readingLocations[activeBook.id];
      const endIso = new Date().toISOString();
      if (currentSessionState && currentSessionState.bookId === activeBook.id) {
        currentSessionState.endedAt = endIso;
        loc.lastSession = { ...currentSessionState };
        loc.currentSession = { ...currentSessionState };
        getApp().saveCurrentState();
      }
    }
    stopAudio();
    if (global.HelixImmersive && typeof global.HelixImmersive.cleanupOnReaderClose === 'function') {
      global.HelixImmersive.cleanupOnReaderClose();
    }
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
    // Use documentElement so all reader modals, drawers, and toasts remain inside the native fullscreen Top Layer
    const shell = document.documentElement;
    if (!document.fullscreenElement) {
      if (shell.requestFullscreen) shell.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  // ── Drawers: TOC, Annotations, Study Companion, In-Book Search ──
  function closeAllDrawers() {
    ['reader-toc-drawer', 'reader-notes-drawer', 'reader-assist-drawer', 'reader-search-drawer'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.remove('show');
    });
    const cfg = document.getElementById('font-config-panel');
    if (cfg) cfg.classList.remove('show');
    const pop = document.getElementById('reader-footnote-popover');
    if (pop) pop.style.display = 'none';
    const tr = document.getElementById('translate-popup-panel');
    if (tr) tr.classList.remove('show');
  }

  function toggleDrawer(drawerId) {
    const target = document.getElementById(drawerId);
    if (!target) return;
    const willShow = !target.classList.contains('show');
    closeAllDrawers();
    if (willShow) {
      target.classList.add('show');
      if (drawerId === 'reader-assist-drawer') renderAssistDrawer();
    }
  }

  function buildExtractiveChapterSummary(paragraphs) {
    const joined = (paragraphs || []).slice(0, 35).join(' ');
    const sentences = joined.match(/[^.!?]+[.!?]+/g) || [];
    if (sentences.length === 0) return 'Open a text chapter to view an extractive chapter overview.';
    const picked = sentences.slice(0, 3).map((s) => s.trim()).join(' ');
    return picked;
  }

  function switchAssistTab(tabName) {
    assistActiveTab = tabName;
    renderAssistDrawer();
  }

  function addCharacterNote() {
    if (!activeBook) return;
    const nameEl = document.getElementById('char-note-name');
    const descEl = document.getElementById('char-note-desc');
    const name = nameEl ? nameEl.value.trim() : '';
    const desc = descEl ? descEl.value.trim() : '';
    if (!name || !desc) {
      getApp().showNotification('Enter both a character/concept name and note.');
      return;
    }
    const st = getState();
    if (!st.characterNotes) st.characterNotes = {};
    if (!st.characterNotes[activeBook.id]) st.characterNotes[activeBook.id] = [];
    st.characterNotes[activeBook.id].unshift({
      name,
      desc,
      chapterIdx: activeChapterIdx,
      createdAt: new Date().toISOString()
    });
    getApp().saveCurrentState();
    renderAssistDrawer();
    getApp().showNotification(`Saved note for "${name}"`);
  }

  function deleteCharacterNote(idx) {
    if (!activeBook) return;
    const st = getState();
    const list = (st.characterNotes && st.characterNotes[activeBook.id]) || [];
    list.splice(idx, 1);
    getApp().saveCurrentState();
    renderAssistDrawer();
  }

  function quickFillCharacter(name) {
    const el = document.getElementById('char-note-name');
    if (el) {
      el.value = name || '';
      const desc = document.getElementById('char-note-desc');
      if (desc) desc.focus();
    }
  }

  function extractChapterEntities(paragraphs) {
    const sample = (paragraphs || []).slice(0, 20).join(' ');
    const matches = sample.match(/\b[A-Z][a-z]{2,}\b/g) || [];
    const stop = new Set(['The', 'And', 'But', 'For', 'Nor', 'Yet', 'Chapter', 'This', 'That', 'There', 'When', 'Where', 'What', 'With', 'From', 'They', 'Their', 'Then', 'Here', 'She', 'His', 'Her', 'You', 'Your', 'How', 'Why', 'Who']);
    const counts = {};
    for (const w of matches) {
      if (stop.has(w)) continue;
      counts[w] = (counts[w] || 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map((e) => e[0]);
  }

  function buildChapterQuizQuestions(ch, book) {
    const paras = ch.paragraphs || [];
    const chWords = paras.slice(0, 25).join(' ');
    const keywords = (global.HelixTools && global.HelixTools.extractKeywords(chWords, 5)) || [];
    const primaryKw = keywords[0] || (book && book.topic) || 'narrative focus';
    const wordTotal = paras.join(' ').split(/\s+/).filter(Boolean).length;
    const q1 = {
      prompt: `Which recurring concept or motif stands out in "${ch.title || 'this chapter'}"?`,
      opts: [
        `Themes centered around "${primaryKw}" and the unfolding narrative`,
        'Automated 21st-century semiconductor lithography',
        'Deep-sea hydrothermal pipeline maintenance'
      ],
      ans: 0
    };
    const q2 = {
      prompt: `Roughly how substantial is this chapter section for pacing your reading session?`,
      opts: [
        wordTotal < 400 ? 'A brief vignette (~under 400 words)' : (wordTotal <= 2500 ? `A standard chapter (~${wordTotal} words)` : `An extended chapter (~${wordTotal} words)`),
        'A 50-million-word multi-volume encyclopedia',
        'A blank title plate containing zero prose'
      ],
      ans: 0
    };
    return [q1, q2];
  }

  function answerChapterQuiz(qIdx, optIdx, correctIdx) {
    if (!activeBook) return;
    const key = `${activeBook.id}:${activeChapterIdx}`;
    if (!chapterQuizState[key]) chapterQuizState[key] = { answers: {}, awarded: false };
    chapterQuizState[key].answers[qIdx] = { picked: optIdx, correct: optIdx === correctIdx };
    const answers = Object.values(chapterQuizState[key].answers);
    if (answers.length >= 2 && answers.every((a) => a.correct) && !chapterQuizState[key].awarded) {
      chapterQuizState[key].awarded = true;
      getApp().addXP(25);
      getApp().checkBadgesUnlock();
      getApp().showNotification('🎯 Chapter comprehension mastered! +25 XP');
    }
    renderAssistDrawer();
  }

  function quickSaveVocab(word) {
    if (!word) return;
    const st = getState();
    if (st.vocab.some((v) => v.word.toLowerCase() === word.toLowerCase())) {
      getApp().showNotification(`"${word}" is already in your Vocabulary Collection.`);
      return;
    }
    const ch = (activePayload && activePayload.chapters[activeChapterIdx]) || { title: 'Chapter' };
    const ctxDef = `Collected from "${activeBook ? activeBook.title : 'Reader'}" (${ch.title || 'Ch. ' + (activeChapterIdx + 1)})`;
    st.vocab.unshift({ word, def: ctxDef, book: activeBook ? activeBook.title : 'Reader' });
    getApp().addXP(15);
    getApp().checkBadgesUnlock();
    getApp().saveCurrentState();
    getApp().showNotification(`🎒 Added "${word}" to Vocabulary Collection (+15 XP)`);
    renderAssistDrawer();
  }

  function saveStudyNoteFromDrawer() {
    if (!activeBook) return;
    const input = document.getElementById('study-personal-note-input');
    const text = input ? input.value.trim() : '';
    if (!text) {
      getApp().showNotification('Write a short study reflection or note before saving.');
      return;
    }
    const st = getState();
    if (!st.notes) st.notes = [];
    st.notes.unshift({
      id: `note-${Date.now()}`,
      bookId: activeBook.id,
      bookTitle: activeBook.title,
      chapterIdx: activeChapterIdx,
      quote: '',
      note: text,
      tags: ['study'],
      createdAt: new Date().toISOString()
    });
    getApp().addXP(10);
    getApp().saveCurrentState();
    if (input) input.value = '';
    renderAnnotationsDrawer();
    renderAssistDrawer();
    getApp().showNotification('📝 Personal study note saved (+10 XP)');
  }

  function renderAssistDrawer() {
    const body = document.getElementById('reader-assist-body');
    const drawerEl = document.getElementById('reader-assist-drawer');
    if (!body || !activeBook || !activePayload) return;
    if (drawerEl) drawerEl.classList.toggle('companion-wide', assistActiveTab === 'companion' || assistActiveTab === 'recap' || assistActiveTab === 'universe' || assistActiveTab === 'timeline' || assistActiveTab === 'translate');
    const ch = activePayload.chapters[activeChapterIdx] || { title: activeBook.title, paragraphs: [] };
    const paras = ch.paragraphs || [];
    const st = getState();
    const tabs = [
      { id: 'summary', label: 'Summary' },
      { id: 'vocab', label: 'Vocab' },
      { id: 'characters', label: 'Characters' },
      { id: 'questions', label: 'Quiz & Study' },
      { id: 'companion', label: 'AI Companion' },
      { id: 'recap', label: 'Recap' },
      { id: 'universe', label: 'Char. Map' },
      { id: 'timeline', label: 'Timeline' },
      { id: 'translate', label: 'Translate' }
    ];

    const navHtml = `
      <div class="btn-group" style="margin-bottom:0.85rem; flex-wrap:wrap;">
        ${tabs.map((t) => `<button class="btn-group-btn ${assistActiveTab === t.id ? 'active' : ''}" onclick="HelixReader.switchAssistTab('${t.id}')">${t.label}</button>`).join('')}
      </div>
    `;

    let panelHtml = '';
    if (assistActiveTab === 'summary') {
      const keywords = (global.HelixTools && global.HelixTools.extractKeywords(paras.slice(0, 25).join(' '), 6)) || [];
      const summary = buildExtractiveChapterSummary(paras);
      const bookStudyNotes = (st.notes || []).filter((n) => n.bookId === activeBook.id && n.chapterIdx === activeChapterIdx).slice(0, 3);
      panelHtml = `
        <span class="study-gen-badge">Generated Overview Aid · Does Not Replace Original Text</span>
        <button type="button" class="btn-secondary btn-sm" style="width:100%; margin:0.45rem 0 0.7rem;" onclick="HelixReader.openCompanion()">Open Book-Aware AI Reading Companion →</button>
        <h4 style="font-family:var(--heading-font); font-size:1.15rem; margin-bottom:0.4rem;">${escapeHtml(ch.title)}</h4>
        <p style="font-size:0.86rem; line-height:1.65; color:var(--text2); background:var(--bg2); padding:0.85rem; border-radius:8px; margin-bottom:0.85rem;">${escapeHtml(summary)}</p>
        ${keywords.length ? `<div style="font-size:0.75rem; font-weight:700; color:var(--text3); margin-bottom:0.35rem;">KEY CHAPTER TERMS (DEFINE)</div><div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-bottom:0.95rem;">${keywords.map((k) => `<button class="filter-chip" style="font-size:0.76rem; padding:0.2rem 0.55rem;" data-word="${escapeHtml(k)}" onclick="HelixReader.quickDefineWord(this.dataset.word)">${escapeHtml(k)}</button>`).join('')}</div>` : ''}
        <div style="font-size:0.75rem; font-weight:700; color:var(--text3); margin-bottom:0.4rem;">PERSONAL STUDY NOTES (CH. ${activeChapterIdx + 1})</div>
        <div style="display:flex; flex-direction:column; gap:0.4rem; margin-bottom:0.65rem;">
          <textarea id="study-personal-note-input" rows="2" placeholder="Record your interpretation, thesis, or study reminder..." style="padding:0.48rem 0.65rem; border-radius:6px; border:1px solid var(--border); background:var(--bg2); font-size:0.82rem;"></textarea>
          <button class="btn-primary btn-sm" onclick="HelixReader.saveStudyNoteFromDrawer()">Save Study Note</button>
        </div>
        ${bookStudyNotes.map((n) => `<div class="record-card" style="padding:0.55rem 0.75rem; margin-bottom:0.4rem; font-size:0.8rem;">${escapeHtml(n.note)}</div>`).join('')}
      `;
    } else if (assistActiveTab === 'vocab') {
      const bookVocab = (st.vocab || []).slice(0, 12);
      const rareWords = Array.from(new Set((paras.slice(0, 12).join(' ').match(/\b[a-zA-Z]{8,}\b/g) || []).map((w) => w.toLowerCase()))).slice(0, 8);
      panelHtml = `
        <div style="font-size:0.75rem; font-weight:700; color:var(--text3); margin-bottom:0.4rem;">NOTABLE WORDS IN CHAPTER (CLICK TO DEFINE OR SAVE)</div>
        <div style="display:flex; flex-direction:column; gap:0.35rem; margin-bottom:1rem;">
          ${rareWords.length ? rareWords.map((w) => `<div style="display:flex; align-items:center; justify-content:space-between; gap:0.4rem; padding:0.35rem 0.55rem; background:var(--bg2); border-radius:6px;"><button style="font-size:0.82rem; font-weight:700; text-align:left;" data-word="${escapeHtml(w)}" onclick="HelixReader.quickDefineWord(this.dataset.word)">${escapeHtml(w)}</button><button class="btn-secondary btn-sm" style="padding:0.18rem 0.5rem; font-size:0.72rem;" data-word="${escapeHtml(w)}" onclick="HelixReader.quickSaveVocab(this.dataset.word)">+ Vocab</button></div>`).join('') : '<span style="font-size:0.8rem; color:var(--text3);">No terms extracted.</span>'}
        </div>
        <div style="font-size:0.75rem; font-weight:700; color:var(--text3); margin-bottom:0.4rem;">VOCABULARY COLLECTION (${(st.vocab || []).length})</div>
        ${bookVocab.length ? bookVocab.map((v) => `<div class="record-card" style="padding:0.6rem 0.8rem; margin-bottom:0.45rem; flex-direction:column; align-items:flex-start;"><strong>${escapeHtml(v.word)}</strong><span style="font-size:0.78rem; color:var(--text2);">${escapeHtml(v.def)}</span></div>`).join('') : '<p style="font-size:0.8rem; color:var(--text3);">Select any word in the book and click Define → Save Vocab.</p>'}
      `;
    } else if (assistActiveTab === 'characters') {
      const charList = (st.characterNotes && st.characterNotes[activeBook.id]) || [];
      const detectedEntities = extractChapterEntities(paras);
      panelHtml = `
        ${detectedEntities.length ? `<div style="font-size:0.74rem; font-weight:700; color:var(--text3); margin-bottom:0.35rem;">SUGGESTED NAMES / PLACES IN CHAPTER</div><div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-bottom:0.75rem;">${detectedEntities.map((e) => `<button class="filter-chip" style="font-size:0.74rem; padding:0.18rem 0.5rem;" data-entity="${escapeHtml(e)}" onclick="HelixReader.quickFillCharacter(this.dataset.entity)">+ ${escapeHtml(e)}</button>`).join('')}</div>` : ''}
        <div style="font-size:0.75rem; font-weight:700; color:var(--text3); margin-bottom:0.45rem;">CHARACTER &amp; THEME NOTES</div>
        <div style="display:flex; flex-direction:column; gap:0.4rem; margin-bottom:1rem;">
          <input type="text" id="char-note-name" placeholder="Character or theme name..." style="padding:0.48rem 0.65rem; border-radius:6px; border:1px solid var(--border); background:var(--bg2);" />
          <textarea id="char-note-desc" rows="2" placeholder="Role, relationships, or notes..." style="padding:0.48rem 0.65rem; border-radius:6px; border:1px solid var(--border); background:var(--bg2);"></textarea>
          <button class="btn-primary btn-sm" onclick="HelixReader.addCharacterNote()">Save Character Note</button>
        </div>
        ${charList.length ? charList.map((c, idx) => `<div class="record-card" style="padding:0.65rem 0.8rem; margin-bottom:0.45rem; flex-direction:column; align-items:flex-start;"><div style="width:100%; display:flex; justify-content:space-between;"><strong>${escapeHtml(c.name)}</strong><button style="font-size:0.74rem; color:var(--coral);" onclick="HelixReader.deleteCharacterNote(${idx})">Remove</button></div><div style="font-size:0.72rem; color:var(--text3);">Noted in Ch. ${(c.chapterIdx || 0) + 1}</div><p style="font-size:0.82rem; margin-top:0.2rem;">${escapeHtml(c.desc)}</p></div>`).join('') : '<p style="font-size:0.8rem; color:var(--text3);">Track characters, relationships, and motifs as you read.</p>'}
      `;
    } else if (assistActiveTab === 'questions') {
      const questions = buildChapterQuizQuestions(ch, activeBook);
      const qKey = `${activeBook.id}:${activeChapterIdx}`;
      const qState = chapterQuizState[qKey] || { answers: {} };
      panelHtml = `
        <span class="study-gen-badge">Offline Study Companion Aid · Original Text Unchanged</span>
        <div style="font-size:0.75rem; font-weight:700; color:var(--text3); margin-bottom:0.5rem;">CHAPTER COMPREHENSION QUIZ (CH. ${activeChapterIdx + 1})</div>
        <div style="display:flex; flex-direction:column; gap:0.75rem; margin-bottom:1rem;">
          ${questions.map((q, qIdx) => {
            const ansRec = qState.answers[qIdx];
            return `
              <div class="quiz-box" style="padding:0.75rem;">
                <div style="font-size:0.82rem; font-weight:700; margin-bottom:0.45rem;">${qIdx + 1}. ${escapeHtml(q.prompt)}</div>
                <div style="display:flex; flex-direction:column; gap:0.35rem;">
                  ${q.opts.map((opt, optIdx) => {
                    const cls = ansRec ? (optIdx === q.ans ? 'correct' : (ansRec.picked === optIdx ? 'wrong' : '')) : '';
                    return `<button class="quiz-option ${cls}" style="font-size:0.78rem; padding:0.45rem 0.6rem; text-align:left;" onclick="HelixReader.answerChapterQuiz(${qIdx}, ${optIdx}, ${q.ans})">${escapeHtml(opt)}</button>`;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
        <div style="font-size:0.75rem; font-weight:700; color:var(--text3); margin-bottom:0.4rem;">COMPREHENSION EXERCISE</div>
        <div class="record-card" style="padding:0.75rem; flex-direction:column; align-items:flex-start; margin-bottom:0.75rem;">
          <strong style="font-size:0.8rem;">Close Reading Exercise — "${escapeHtml(ch.title)}"</strong>
          <p style="font-size:0.8rem; color:var(--text2); margin:0.25rem 0 0.5rem;">Summarize the pivotal turning point or rhetorical claim in one sentence:</p>
          <textarea id="study-personal-note-input" rows="2" placeholder="Write your exercise response..." style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border:1px solid var(--border); background:var(--bg2); font-size:0.8rem;"></textarea>
          <button class="btn-primary btn-sm" style="margin-top:0.4rem;" onclick="HelixReader.saveStudyNoteFromDrawer()">Save Exercise to Study Notes</button>
        </div>
        <button class="btn-primary btn-sm" style="width:100%; margin-bottom:0.45rem;" onclick="HelixStudyStudio.openModal('quiz')">🎓 Open AI Study Studio (Flashcards, Exams &amp; Maps)</button>
        <button class="btn-secondary btn-sm" style="width:100%;" onclick="HelixReader.closeReader()">View Book Challenge Quiz on Details Page</button>
      `;
    } else if (assistActiveTab === 'companion') {
      body.innerHTML = navHtml + '<div id="reader-companion-mount"></div>';
      const mount = document.getElementById('reader-companion-mount');
      if (mount && global.HelixReadingCompanion && typeof global.HelixReadingCompanion.renderPanel === 'function') {
        global.HelixReadingCompanion.renderPanel(mount, getCompanionContext());
      }
      return;
    } else if (assistActiveTab === 'recap') {
      body.innerHTML = navHtml + '<div id="reader-recap-mount"></div>';
      const mount = document.getElementById('reader-recap-mount');
      if (mount && global.HelixReadingRecap && typeof global.HelixReadingRecap.renderPanel === 'function') {
        global.HelixReadingRecap.renderPanel(mount, getRecapContext());
      }
      return;
    } else if (assistActiveTab === 'universe') {
      body.innerHTML = navHtml + '<div id="reader-char-universe-mount"></div>';
      const mount = document.getElementById('reader-char-universe-mount');
      if (mount && global.HelixCharacterUniverse && typeof global.HelixCharacterUniverse.renderStage === 'function') {
        global.HelixCharacterUniverse.renderStage(mount, getRecapContext(), { compact: true });
      }
      return;
    } else if (assistActiveTab === 'timeline') {
      body.innerHTML = navHtml + '<div id="reader-timeline-mount"></div>';
      const mount = document.getElementById('reader-timeline-mount');
      if (mount && global.HelixStoryTimeline && typeof global.HelixStoryTimeline.renderTimeline === 'function') {
        global.HelixStoryTimeline.renderTimeline(mount, getRecapContext(), { compact: true });
      }
      return;
    } else if (assistActiveTab === 'translate') {
      body.innerHTML = navHtml + '<div id="reader-translate-mount"></div>';
      const mount = document.getElementById('reader-translate-mount');
      if (mount && global.HelixTranslator && typeof global.HelixTranslator.renderDrawerPanel === 'function') {
        global.HelixTranslator.renderDrawerPanel(mount, {
          book: activeBook,
          chapterIdx: activeChapterIdx,
          rawChapters: activePayload ? activePayload.chapters : []
        });
      }
      return;
    }

    body.innerHTML = navHtml + panelHtml;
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
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'Reader', 'BOOKMARK_TOGGLE', existingIdx > -1 ? 'Removed bookmark' : 'Added bookmark');
    }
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
          <button style="text-align:left; font-size:0.84rem; font-weight:700;" onclick="HelixReader.jumpToMatch(${Number(b.chapterIdx) || 0}, ${Number(b.blockIdx) || 0}, ${Number(b.pageIdx) || 0}); HelixReader.closeAllDrawers();">🔖 ${escapeHtml(b.chapterTitle)}</button>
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
          <p style="font-size:0.84rem; font-style:italic; margin-top:0.2rem; cursor:pointer;" onclick="HelixReader.jumpToMatch(${Number(h.chapterIdx) || 0}, ${Number(h.blockIdx) || 0}); HelixReader.closeAllDrawers();">"${escapeHtml(h.text)}"</p>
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

  function renderInBookSearchHits(resultsEl, hits) {
    if (!resultsEl) return;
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

  function runInBookSearchSync(q) {
    const hits = [];
    for (let idx = 0; idx < activePayload.chapters.length; idx++) {
      const ch = activePayload.chapters[idx];
      if (!Array.isArray(ch.paragraphs)) continue;
      for (let bIdx = 0; bIdx < ch.paragraphs.length; bIdx++) {
        const p = ch.paragraphs[bIdx];
        const pos = p.toLowerCase().indexOf(q);
        if (pos > -1) {
          const start = Math.max(0, pos - 45);
          const snippet = (start > 0 ? '...' : '') + p.slice(start, pos + q.length + 70) + '...';
          hits.push({ idx, bIdx, title: ch.title, snippet });
          if (hits.length >= 40) return hits;
        }
      }
    }
    return hits;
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

    const reqId = ++searchReqSeq;
    if (typeof Worker !== 'undefined') {
      try {
        if (!searchWorker) searchWorker = new Worker('src/js/search_worker.js');
        searchWorker.onmessage = (ev) => {
          if (!ev.data || ev.data.reqId !== searchReqSeq) return;
          renderInBookSearchHits(document.getElementById('reader-search-results'), ev.data.hits || []);
        };
        searchWorker.onerror = () => {
          if (reqId === searchReqSeq) {
            renderInBookSearchHits(document.getElementById('reader-search-results'), runInBookSearchSync(q));
          }
        };
        resultsEl.innerHTML = '<p style="font-size:0.82rem; color:var(--text3);">Searching chapters...</p>';
        const lightChapters = activePayload.chapters.map((c) => ({
          title: c.title,
          paragraphs: Array.isArray(c.paragraphs) ? c.paragraphs : []
        }));
        searchWorker.postMessage({ reqId, query: q, chapters: lightChapters, maxHits: 40 });
        return;
      } catch (_) {}
    }

    renderInBookSearchHits(resultsEl, runInBookSearchSync(q));
  }

  async function jumpToMatch(chapterIdx, blockIdx, pageIdxOpt) {
    if (!activePayload) return;
    if (activePdfDoc) {
      await renderPdfPage(Math.max(1, (Number(chapterIdx) || 0) + 1));
      return;
    }
    const targetChapter = Math.max(0, Math.min((activePayload.chapters?.length || 1) - 1, Number(chapterIdx) || 0));
    const targetBlock = Math.max(0, Number(blockIdx) || 0);
    activeChapterIdx = targetChapter;
    activeAnchorBlockIdx = targetBlock;
    const prefs = getPrefs();
    if (targetBlock === 0 && Number.isFinite(pageIdxOpt) && pageIdxOpt > 0 && (prefs.mode === 'paginated' || prefs.mode === 'double')) {
      activePageIdx = Math.max(0, Number(pageIdxOpt));
      await renderActiveChapter(false);
    } else {
      await renderActiveChapter(true);
    }
  }

  function findFootnoteTextInChapters(targetId) {
    if (!targetId || !activePayload || !Array.isArray(activePayload.chapters)) return '';
    const parser = new DOMParser();
    for (const ch of activePayload.chapters) {
      const sources = [];
      if (ch.html) sources.push(ch.html);
      if (Array.isArray(ch.richBlocks)) {
        ch.richBlocks.forEach((rb) => {
          if (rb && rb.html) sources.push(rb.html);
        });
      }
      for (const htmlStr of sources) {
        const doc = parser.parseFromString(htmlStr, 'text/html');
        const el = doc.getElementById(targetId) || doc.querySelector(`[id="${CSS.escape(targetId)}"]`);
        if (el && el.textContent && el.textContent.trim()) {
          return el.textContent.trim();
        }
      }
    }
    return '';
  }

  function showFootnotePopover(text, label = 'Footnote') {
    const pop = document.getElementById('reader-footnote-popover');
    if (!pop || !text) return;
    pop.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.3rem;">
        <strong style="font-size:0.76rem; color:var(--accent);">${escapeHtml(label)}</strong>
        <button type="button" onclick="document.getElementById('reader-footnote-popover').style.display='none'" style="font-size:0.85rem;">✕</button>
      </div>
      <div style="font-size:0.84rem; line-height:1.5;">${escapeHtml(text)}</div>
    `;
    pop.style.display = 'block';
  }

  // ── Footnote Click Handler ──
  function handleContentClick(ev) {
    const inlineBtn = ev.target && ev.target.closest ? ev.target.closest('.fn-inline-btn[data-fn-text]') : null;
    if (inlineBtn) {
      ev.preventDefault();
      ev.stopPropagation();
      showFootnotePopover(inlineBtn.dataset.fnText || '', `Footnote ${inlineBtn.dataset.fnNum || ''}`.trim());
      return;
    }
    const anchor = ev.target && ev.target.closest ? ev.target.closest('a[data-internal-anchor]') : null;
    if (!anchor) return;
    ev.preventDefault();
    const targetId = anchor.dataset.internalAnchor;
    if (!targetId) return;
    const noteEl = document.getElementById(targetId) || document.querySelector(`[id="${CSS.escape(targetId)}"]`);
    const noteText = (noteEl && noteEl.textContent && noteEl.textContent.trim()) || findFootnoteTextInChapters(targetId);
    if (noteText) {
      showFootnotePopover(noteText, 'Footnote');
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
    const tbW = Math.min(window.innerWidth - 24, toolbar.offsetWidth || 310);
    const leftPos = Math.max(12, Math.min(window.innerWidth - tbW - 12, rect.left + rect.width / 2 - tbW / 2));
    const placeBelow = rect.top < 118;
    const topPos = placeBelow
      ? Math.min(window.innerHeight - 62, rect.bottom + 10)
      : Math.max(66, rect.top - 52);
    toolbar.style.left = `${leftPos}px`;
    toolbar.style.top = `${topPos}px`;
  }

  function applyHighlight(color) {
    if (!lastSelectionText || !activeBook) return;
    const st = getState();
    const blockIdx = captureVisibleBlockAnchor();
    st.highlights.unshift({
      bookId: activeBook.id,
      book: activeBook.title,
      chapterIdx: activeChapterIdx,
      blockIdx,
      text: lastSelectionText,
      color,
      createdAt: new Date().toISOString()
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

  function bookmarkSelection() {
    if (!lastSelectionText || !activeBook) return;
    const st = getState();
    if (!st.bookmarks) st.bookmarks = {};
    const list = st.bookmarks[activeBook.id] || [];
    const blockIdx = captureVisibleBlockAnchor();
    const snippet = lastSelectionText.slice(0, 72) + (lastSelectionText.length > 72 ? '...' : '');
    list.unshift({
      chapterIdx: activeChapterIdx,
      blockIdx,
      pageIdx: activePageIdx,
      quote: lastSelectionText,
      chapterTitle: `Ch. ${activeChapterIdx + 1}: "${snippet}"`,
      createdAt: new Date().toISOString()
    });
    st.bookmarks[activeBook.id] = list;
    getApp().addXP(10);
    getApp().saveCurrentState();
    document.getElementById('text-highlight-toolbar').style.display = 'none';
    updateBookmarkButton();
    renderTocDrawer();
    renderAnnotationsDrawer();
    getApp().showNotification('🔖 Passage bookmarked (+10 XP)');
  }

  function copySelection() {
    if (!lastSelectionText || !activeBook) return;
    if (!activeBook.public_domain && !activeBook.isCustom) {
      getApp().showNotification('Copying full passages is disabled for copyrighted preview editions.');
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lastSelectionText).then(() => {
        getApp().showNotification('📋 Selected passage copied to clipboard.');
      }).catch(() => {
        getApp().showNotification('Clipboard permission declined.');
      });
    }
    document.getElementById('text-highlight-toolbar').style.display = 'none';
  }

  function searchSelection() {
    if (!lastSelectionText) return;
    const q = lastSelectionText.slice(0, 60);
    document.getElementById('text-highlight-toolbar').style.display = 'none';
    toggleDrawer('reader-search-drawer');
    const inp = document.getElementById('reader-search-input');
    if (inp) {
      inp.value = q;
      runInBookSearch();
    }
  }

  async function translateSelection() {
    if (!lastSelectionText) return;
    document.getElementById('text-highlight-toolbar').style.display = 'none';
    const panel = document.getElementById('translate-popup-panel');
    const resEl = document.getElementById('translate-popup-result');
    const langEl = document.getElementById('translate-target-lang');
    if (!panel || !resEl) return;

    const ut = global.HelixTranslator;
    if (ut && langEl && langEl.options.length < ut.SUPPORTED_LANGUAGES.length) {
      const saved = ut.getPreferredTargetLang();
      langEl.innerHTML = ut.SUPPORTED_LANGUAGES
        .map((l) => `<option value="${l.code}" ${saved === l.code ? 'selected' : ''}>${escapeHtml(l.name)} (${escapeHtml(l.nativeName)})</option>`)
        .join('');
    }
    const targetLang = (langEl && langEl.value) || (ut ? ut.getPreferredTargetLang() : 'es');
    if (ut) ut.setPreferredTargetLang(targetLang);

    panel.classList.add('show');
    resEl.dir = 'ltr';
    resEl.textContent = 'Translating passage...';

    if (ut) {
      const res = await ut.translateText(lastSelectionText.slice(0, 1200), {
        targetLang,
        hintLanguage: activeBook ? activeBook.language : '',
        isPrivateBook: Boolean(activeBook && (activeBook.isUserImport || activeBook.isCustom))
      });
      if (res.ok) {
        resEl.dir = res.rtl ? 'rtl' : 'ltr';
        resEl.lang = res.targetLang;
        resEl.textContent = res.translatedText;
      } else {
        resEl.dir = 'ltr';
        resEl.textContent = res.message || 'Translation unavailable.';
      }
      return;
    }
    resEl.textContent = 'Translation module unavailable.';
  }

  async function quickDefineWord(word) {
    lastSelectionText = word;
    await defineSelection();
  }

  function buildAccessedScopeContext() {
    const rawChapters = (activePayload && Array.isArray(activePayload.chapters)) ? activePayload.chapters : [];
    const safeIdx = Math.max(0, Math.min(Math.max(0, rawChapters.length - 1), activeChapterIdx));
    const st = getState();
    const loc = (activeBook && st.readingLocations && st.readingLocations[activeBook.id]) || {};
    const rangesMap = (loc.accessedRanges && typeof loc.accessedRanges === 'object') ? loc.accessedRanges : null;
    const hasTrackedRanges = Boolean(rangesMap && Object.keys(rangesMap).length > 0);
    const maxBlocksMap = (loc.chapterMaxBlocks && typeof loc.chapterMaxBlocks === 'object') ? loc.chapterMaxBlocks : {};
    const completedList = (st.readingStats && Array.isArray(st.readingStats.chaptersCompleted)) ? st.readingStats.chaptersCompleted : [];
    const isLegacyConservative = (!hasTrackedRanges && safeIdx > 0) || Boolean(loc.legacyMigratedFromUncertainHistory);

    const currentParas = (rawChapters[safeIdx] && Array.isArray(rawChapters[safeIdx].paragraphs)) ? rawChapters[safeIdx].paragraphs : [];
    const liveVisRange = captureVisibleBlockRange();
    const unaccessedTerms = new Set();
    const visitedChapters = [];
    const skippedChapters = [];

    const scopedChapters = rawChapters.map((ch, idx) => {
      const title = ch?.title || `Chapter ${idx + 1}`;
      const paras = Array.isArray(ch?.paragraphs) ? ch.paragraphs : [];
      const maxParaIdx = Math.max(0, paras.length - 1);
      let pairs = [];

      if (hasTrackedRanges) {
        const chStr = rangesMap[String(idx)] || '';
        pairs = parseRangesStr(chStr, maxParaIdx);
        if (idx === safeIdx && paras.length > 0) {
          const merged = mergeRangeList(chStr, liveVisRange, maxParaIdx);
          pairs = parseRangesStr(merged, maxParaIdx);
        }
      } else {
        // Conservative legacy fallback for older saves without accessedRanges:
        // Do NOT assume skipped unverified chapters before activeChapterIdx were read unless explicitly recorded
        const isCompleted = activeBook && completedList.includes(`${activeBook.id}::${idx}`);
        const legacyMax = maxBlocksMap[String(idx)];
        if (idx === safeIdx && paras.length > 0) {
          const anchorLo = (loc.blockIdx > 0 && idx === (loc.chapterIdx || 0)) ? Math.min(loc.blockIdx, liveVisRange[0]) : liveVisRange[0];
          pairs = [[Math.max(0, anchorLo), Math.min(maxParaIdx, Math.max(liveVisRange[1], loc.blockIdx || 0))]];
        } else if (isCompleted && paras.length > 0) {
          pairs = [[0, maxParaIdx]];
        } else if (Number.isFinite(legacyMax) && legacyMax >= 0 && paras.length > 0) {
          pairs = [[0, Math.min(maxParaIdx, legacyMax)]];
        }
      }

      const accessedItems = [];
      for (let p = 0; p < paras.length; p++) {
        if (isIdxInRanges(p, pairs)) {
          accessedItems.push({ paraIdx: p, text: paras[p] });
        } else {
          // Boolean existence token index ONLY — no unread text snippets ever leave reader.js
          const rawWords = String(paras[p] || '').match(/[\p{L}\p{N}’'-]+/gu) || [];
          for (const rw of rawWords) {
            const clean = rw.toLowerCase().replace(/^[^a-z0-9\u0900-\u097f]+|[^a-z0-9\u0900-\u097f]+$/gi, '');
            if (clean.length >= 2) unaccessedTerms.add(clean);
          }
        }
      }

      const isVisited = accessedItems.length > 0;
      const isPartial = isVisited && accessedItems.length < paras.length;
      const isSkipped = !isVisited && idx < safeIdx;

      if (isVisited) visitedChapters.push(idx + 1);
      else if (isSkipped) skippedChapters.push(idx + 1);

      return {
        title,
        paragraphs: accessedItems.map((it) => it.text),
        accessedItems,
        accessedCount: accessedItems.length,
        totalCount: paras.length,
        isVisited,
        isPartial,
        isSkipped
      };
    });

    const curScoped = scopedChapters[safeIdx] || { accessedItems: [], accessedCount: 0, totalCount: currentParas.length };
    const curLastPara = curScoped.accessedItems.length
      ? curScoped.accessedItems[curScoped.accessedItems.length - 1].paraIdx
      : -1;

    return {
      book: activeBook,
      chapters: scopedChapters,
      chapterIdx: safeIdx,
      totalChapters: rawChapters.length,
      currentChapterMaxBlockIdx: curLastPara,
      currentChapterTotalParagraphs: currentParas.length,
      visitedChapters,
      skippedChapters,
      isLegacyConservative,
      unaccessedTerms,
      accessedRanges: rangesMap || {},
      chapterMaxBlocks: { ...maxBlocksMap, [String(safeIdx)]: curLastPara },
      activePageIdx,
      totalDisplayPages: chapterPages.length,
      pdfPage: activePdfPage,
      isPdf: Boolean(activePdfDoc),
      pct: loc.pct || (activeBook && st.progress && st.progress[activeBook.id]) || 0,
      lastSession: loc.lastSession || null,
      currentSession: currentSessionState || loc.currentSession || null,
      lastReadAt: loc.updatedAt || null
    };
  }

  function getCompanionContext() {
    const scope = buildAccessedScopeContext();
    return {
      ...scope,
      selectionText: lastSelectionText || ''
    };
  }

  function openCompanion(initialSelection) {
    if (!activeBook || !activePayload) return;
    if (typeof initialSelection === 'string' && initialSelection.trim() && global.HelixReadingCompanion) {
      global.HelixReadingCompanion.setSelectionText(initialSelection.trim());
    }
    assistActiveTab = 'companion';
    const target = document.getElementById('reader-assist-drawer');
    if (target) {
      closeAllDrawers();
      target.classList.add('show');
    }
    renderAssistDrawer();
  }

  function getRecapContext() {
    return buildAccessedScopeContext();
  }

  function openRecap() {
    if (!activeBook || !activePayload) return;
    assistActiveTab = 'recap';
    const target = document.getElementById('reader-assist-drawer');
    if (target) {
      closeAllDrawers();
      target.classList.add('show');
    }
    renderAssistDrawer();
  }

  function openCharacterUniverse() {
    if (!activeBook || !activePayload || !global.HelixCharacterUniverse) return;
    global.HelixCharacterUniverse.openModal(getRecapContext());
  }

  function openStoryTimeline() {
    if (!activeBook || !activePayload || !global.HelixStoryTimeline) return;
    global.HelixStoryTimeline.openModal(getRecapContext());
  }

  function openTranslator() {
    if (!activeBook || !activePayload) return;
    assistActiveTab = 'translate';
    const target = document.getElementById('reader-assist-drawer');
    if (target) {
      closeAllDrawers();
      target.classList.add('show');
    }
    renderAssistDrawer();
  }

  async function refreshTranslationView() {
    if (!activeBook || !activePayload) return;
    await renderActiveChapter(true);
  }

  function openImmersiveEnvironments() {
    if (!activeBook || !activePayload || !global.HelixImmersive) return;
    global.HelixImmersive.openModal(getRecapContext());
  }

  function explainSelection() {
    const sel = String(lastSelectionText || (global.getSelection ? global.getSelection().toString() : '') || '').trim();
    const toolbar = document.getElementById('text-highlight-toolbar');
    if (toolbar) toolbar.style.display = 'none';
    openCompanion(sel);
  }

  async function jumpToCitation(chIdx, paraIdx) {
    if (!activePayload || chIdx < 0 || chIdx >= activePayload.chapters.length) return;
    const scope = buildAccessedScopeContext();
    const targetCh = scope.chapters[chIdx];
    const isTargetAccessed = Boolean(targetCh && targetCh.accessedItems.some((it) => it.paraIdx === paraIdx));
    if (!isTargetAccessed) return;
    if (chIdx !== activeChapterIdx) {
      await goToChapter(chIdx);
    }
    if (Array.isArray(chapterPages) && chapterPages.length > 0 && Number.isFinite(paraIdx)) {
      const targetPg = chapterPages.findIndex((pg) => Array.isArray(pg) && pg.some((b) => b.idx === paraIdx));
      if (targetPg >= 0 && targetPg !== activePageIdx) {
        activePageIdx = isDoubleSpreadActive(getPrefs()) ? (targetPg - (targetPg % 2)) : targetPg;
        await renderActiveChapter(false);
      }
    }
    const contentEl = document.getElementById('reader-content-text');
    if (!contentEl) return;
    const blockEl = contentEl.querySelector(`[data-block-idx="${paraIdx}"]`);
    if (blockEl) {
      blockEl.classList.remove('companion-cited-para');
      void blockEl.offsetWidth;
      blockEl.classList.add('companion-cited-para');
      blockEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => blockEl.classList.remove('companion-cited-para'), 2800);
    }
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
      renderAssistDrawer();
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
    if (activeBook && activePayload) return renderActiveChapter(true);
    return Promise.resolve();
  }

  function setSurface(surface) {
    getPrefs().customBgColor = '';
    getPrefs().surface = surface;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setEnvironment(envName) {
    getPrefs().environment = envName || 'none';
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setCustomBgColor(hexColor) {
    getPrefs().customBgColor = hexColor || '';
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setFontFamily(fontFamily) {
    return updateLayoutPrefWithAnchor(() => { getPrefs().fontFamily = fontFamily; });
  }

  function setFontWeight(weight) {
    return updateLayoutPrefWithAnchor(() => { getPrefs().fontWeight = Number(weight) || 400; });
  }

  function setFontSize(val) {
    const clamped = Math.max(14, Math.min(30, Number(val) || 19));
    return updateLayoutPrefWithAnchor(() => { getPrefs().fontSize = clamped; });
  }

  function setLineHeight(val) {
    return updateLayoutPrefWithAnchor(() => { getPrefs().lineHeight = Number(val); });
  }

  function setParaSpacing(val) {
    return updateLayoutPrefWithAnchor(() => { getPrefs().paraSpacing = Number(val) || 1.25; });
  }

  function setPageMargin(marginName) {
    return updateLayoutPrefWithAnchor(() => { getPrefs().pageMargin = marginName || 'balanced'; });
  }

  function setMaxWidth(val) {
    return updateLayoutPrefWithAnchor(() => { getPrefs().maxWidth = Number(val); });
  }

  function setTextAlign(align) {
    getPrefs().textAlign = align;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setMode(mode) {
    return updateLayoutPrefWithAnchor(() => { getPrefs().mode = mode; });
  }

  function setDirection(dir) {
    getPrefs().direction = dir || 'auto';
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function toggleDropCaps() {
    getPrefs().dropCaps = !getPrefs().dropCaps;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function togglePageTurnAnim() {
    getPrefs().pageTurnAnim = getPrefs().pageTurnAnim === false;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function scheduleAutoHideNav() {
    clearTimeout(autoHideTimer);
    const shell = document.getElementById('reader-shell');
    if (!shell) return;
    shell.classList.remove('nav-autohidden');
    if (!getPrefs().autoHideNav) return;
    const anyOpen = document.querySelector('#reader-page .reader-drawer.show, #font-config-panel.show');
    if (anyOpen) return;
    autoHideTimer = setTimeout(() => {
      if (getPrefs().autoHideNav) shell.classList.add('nav-autohidden');
    }, 3200);
  }

  function toggleAutoHideNav() {
    getPrefs().autoHideNav = !getPrefs().autoHideNav;
    getApp().saveCurrentState();
    applyReaderPreferences();
  }

  function setDyslexic(enabled) {
    return updateLayoutPrefWithAnchor(() => { getPrefs().dyslexic = Boolean(enabled); });
  }

  function toggleBionic() {
    return updateLayoutPrefWithAnchor(() => { getPrefs().bionic = !getPrefs().bionic; });
  }

  function setBionicIntensity(val) {
    const ratio = Math.min(0.7, Math.max(0.2, Number(val) || 0.45));
    return updateLayoutPrefWithAnchor(() => {
      getPrefs().bionic = true;
      getPrefs().bionicIntensity = ratio;
    });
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

  function isFocusReadableBlock(text) {
    const t = String(text || '').trim();
    if (!t) return false;
    if (/^\[?\s*illustration\b/i.test(t) || /^🖼/i.test(t)) return false;
    if (/^\[?\s*(public domain|project gutenberg|transcriber'?s note|produced by|source edition)\b/i.test(t)) return false;
    return true;
  }

  function findNextReadableBlockIdx(paras, startIdx, dir = 1) {
    const arr = Array.isArray(paras) ? paras : [];
    if (!arr.length) return 0;
    const clamped = Math.max(0, Math.min(arr.length - 1, Number(startIdx) || 0));
    for (let i = clamped; i >= 0 && i < arr.length; i += dir) {
      if (isFocusReadableBlock(arr[i])) return i;
    }
    // If none in preferred direction, scan from opposite direction
    for (let i = clamped; i >= 0 && i < arr.length; i -= dir) {
      if (isFocusReadableBlock(arr[i])) return i;
    }
    return clamped;
  }

  function toggleEasyMode() {
    let enabled = false;
    updateLayoutPrefWithAnchor(() => {
      const prefs = getPrefs();
      prefs.easyMode = !prefs.easyMode;
      enabled = prefs.easyMode;
      const paras = activePayload?.chapters?.[activeChapterIdx]?.paragraphs || [];
      easyActiveIdx = enabled
        ? findNextReadableBlockIdx(paras, activeAnchorBlockIdx || 0, 1)
        : (activeAnchorBlockIdx || 0);
      if (enabled) activeAnchorBlockIdx = easyActiveIdx;
    });
    const app = getApp();
    if (app && typeof app.showNotification === 'function') {
      app.showNotification(
        enabled ? 'Paragraph Focus Mode enabled (visual single-passage view)' : 'Full Page Reading view restored',
        'info'
      );
    }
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
    if (bar) {
      bar.classList.toggle('show');
      if (bar.classList.contains('show')) loadVoices();
    }
  }

  function refreshVoiceSelects() {
    const langSel = document.getElementById('audio-lang-select');
    const voiceSel = document.getElementById('audio-voice-select');
    if (!langSel || !voiceSel) return;

    const langs = Array.from(new Set(availableVoices.map((v) => (v.lang || '').split('-')[0].toLowerCase()).filter(Boolean))).sort();
    if (langs.length > 0) {
      if (!langs.includes(selectedAudioLang)) selectedAudioLang = langs.includes('en') ? 'en' : langs[0];
      langSel.innerHTML = langs
        .map((l) => `<option value="${escapeHtml(l)}" ${l === selectedAudioLang ? 'selected' : ''}>Lang: ${escapeHtml(l.toUpperCase())}</option>`)
        .join('');
    }

    const matchingVoices = availableVoices.filter((v) => (v.lang || '').toLowerCase().startsWith(selectedAudioLang));
    const opts = ['<option value="auto">Auto Voice (Device Default)</option>'];
    for (const v of matchingVoices.slice(0, 24)) {
      const tag = v.localService ? 'Local' : 'Online (Internet)';
      const selAttr = v.voiceURI === selectedVoiceUri ? 'selected' : '';
      opts.push(`<option value="${escapeHtml(v.voiceURI)}" ${selAttr}>${escapeHtml(v.name)} · ${tag}</option>`);
    }
    voiceSel.innerHTML = opts.join('');
  }

  function loadVoices() {
    if (ttsSynth) {
      availableVoices = ttsSynth.getVoices() || [];
      refreshVoiceSelects();
    }
  }
  if (ttsSynth && typeof ttsSynth.onvoiceschanged !== 'undefined') {
    ttsSynth.onvoiceschanged = loadVoices;
  }

  function collectSpokenParagraphs() {
    return Array.from(document.querySelectorAll('#reader-content-text p')).map((p, idx) => ({
      idx,
      el: p,
      text: p.textContent.trim()
    })).filter((p) => p.text.length > 0);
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
    const paras = collectSpokenParagraphs();
    if (paras.length === 0) return;
    spokenParagraphs = paras;
    activeSpokenIndex = Math.min(activeSpokenIndex, paras.length - 1);
    isAudioPlaying = true;
    togglePlayPauseUI(true);
    speakNextParagraph();
  }

  function prevAudioParagraph() {
    if (spokenParagraphs.length === 0) spokenParagraphs = collectSpokenParagraphs();
    if (spokenParagraphs.length === 0) return;
    activeSpokenIndex = Math.max(0, activeSpokenIndex - 1);
    if (ttsSynth) ttsSynth.cancel();
    isAudioPlaying = true;
    isAudioPaused = false;
    togglePlayPauseUI(true);
    speakNextParagraph();
  }

  function nextAudioParagraph() {
    if (spokenParagraphs.length === 0) spokenParagraphs = collectSpokenParagraphs();
    if (spokenParagraphs.length === 0) return;
    activeSpokenIndex = Math.min(spokenParagraphs.length - 1, activeSpokenIndex + 1);
    if (ttsSynth) ttsSynth.cancel();
    isAudioPlaying = true;
    isAudioPaused = false;
    togglePlayPauseUI(true);
    speakNextParagraph();
  }

  function speakNextParagraph() {
    document.querySelectorAll('.speaking-para').forEach((el) => el.classList.remove('speaking-para'));
    document.querySelectorAll('.speaking-word').forEach((el) => el.classList.remove('speaking-word'));

    if (!isAudioPlaying || activeSpokenIndex >= spokenParagraphs.length) {
      const shouldStopAtChapter = sleepAtChapterEnd;
      const autoAdvance = global.HelixAudiobook ? global.HelixAudiobook.getState().autoAdvanceChapter : false;
      const reachedEnd = isAudioPlaying && activeSpokenIndex >= spokenParagraphs.length;
      stopAudio();
      if (reachedEnd && !shouldStopAtChapter && autoAdvance && activePayload && activeChapterIdx < activePayload.chapters.length - 1) {
        goToChapter(activeChapterIdx + 1).then(() => {
          if (activeBook) startAudio();
        });
      }
      return;
    }

    const item = spokenParagraphs[activeSpokenIndex];
    if (item.el) {
      item.el.classList.add('speaking-para');
      item.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const bIdx = parseInt(item.el.dataset.blockIdx || '0', 10);
      if (!isNaN(bIdx)) {
        activeAnchorBlockIdx = bIdx;
        updateProgressPct();
      }
      if (activeBook && global.HelixAudiobook) {
        global.HelixAudiobook.saveListeningPosition(activeBook.id, {
          sourceMode: 'synthetic',
          chapterIdx: activeChapterIdx,
          paraIdx: item.idx,
          speed: audioSpeed,
          lang: selectedAudioLang,
          voiceUri: selectedVoiceUri
        });
        global.HelixAudiobook.updateMiniPlayerUI();
      }
    }

    const utter = new SpeechSynthesisUtterance(item.text);
    utter.rate = audioSpeed;
    utter.volume = global.HelixAudiobook ? global.HelixAudiobook.getState().volume : 1;
    utter.lang = selectedAudioLang;
    loadVoices();
    if (selectedVoiceUri && selectedVoiceUri !== 'auto') {
      const picked = availableVoices.find((v) => v.voiceURI === selectedVoiceUri);
      if (picked) {
        utter.voice = picked;
        utter.lang = picked.lang;
      }
    }

    utter.onboundary = (ev) => {
      if (ev.name !== 'word') return;
      document.querySelectorAll('.speaking-word').forEach((el) => el.classList.remove('speaking-word'));
      const pEl = item.el || document.getElementById(`r-para-${item.idx}`);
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
      if (global.HelixAudiobook) {
        global.HelixAudiobook.applyAmbientDucking(false);
        global.HelixAudiobook.updateMiniPlayerUI();
      }
    }
  }

  function stopAudio() {
    if (ttsSynth) ttsSynth.cancel();
    isAudioPlaying = false;
    isAudioPaused = false;
    activeSpokenIndex = 0;
    document.querySelectorAll('.speaking-para').forEach((el) => el.classList.remove('speaking-para'));
    document.querySelectorAll('.speaking-word').forEach((el) => el.classList.remove('speaking-word'));
    togglePlayPauseUI(false);
    if (global.HelixAudiobook) {
      global.HelixAudiobook.applyAmbientDucking(false);
      global.HelixAudiobook.updateMiniPlayerUI();
    }
  }

  function skipSyntheticSeconds(deltaSec) {
    if (spokenParagraphs.length === 0) spokenParagraphs = collectSpokenParagraphs();
    if (!spokenParagraphs.length) return;
    const targetWords = Math.round(Math.abs(deltaSec) * 2.6 * (audioSpeed || 1));
    let acc = 0;
    let idx = activeSpokenIndex;
    const step = deltaSec >= 0 ? 1 : -1;
    while (idx + step >= 0 && idx + step < spokenParagraphs.length && acc < targetWords) {
      idx += step;
      acc += (spokenParagraphs[idx].text || '').split(/\s+/).length;
    }
    if (idx === activeSpokenIndex && idx + step >= 0 && idx + step < spokenParagraphs.length) {
      idx += step;
    }
    activeSpokenIndex = Math.max(0, Math.min(spokenParagraphs.length - 1, idx));
    if (isAudioPlaying && ttsSynth) {
      ttsSynth.cancel();
      speakNextParagraph();
    }
  }

  function listenFromParagraph(paraIdx) {
    spokenParagraphs = collectSpokenParagraphs();
    if (!spokenParagraphs.length) return;
    const found = spokenParagraphs.findIndex((p) => {
      const b = parseInt(p.el?.dataset?.blockIdx || String(p.idx), 10);
      return b === paraIdx || p.idx === paraIdx;
    });
    activeSpokenIndex = found >= 0 ? found : 0;
    isAudioPaused = false;
    if (ttsSynth) ttsSynth.cancel();
    isAudioPlaying = true;
    togglePlayPauseUI(true);
    speakNextParagraph();
  }

  function getAudiobookState() {
    return {
      book: activeBook,
      isFullText: Boolean(activePayload && activePayload.isFullText),
      chapterIdx: activeChapterIdx,
      totalChapters: (activePayload && activePayload.chapters && activePayload.chapters.length) || 0,
      chapterTitle: (activePayload && activePayload.chapters && activePayload.chapters[activeChapterIdx] && activePayload.chapters[activeChapterIdx].title) || '',
      chapters: (activePayload && activePayload.chapters) || [],
      isAudioPlaying,
      isAudioPaused,
      activeSpokenIndex,
      totalSpokenParagraphs: spokenParagraphs.length,
      audioSpeed,
      selectedAudioLang,
      selectedVoiceUri
    };
  }

  function togglePlayPauseUI(playing) {
    const playBtn = document.getElementById('audio-play-btn');
    const pauseBtn = document.getElementById('audio-pause-btn');
    if (playBtn) playBtn.style.display = playing ? 'none' : 'inline-flex';
    if (pauseBtn) pauseBtn.style.display = playing ? 'inline-flex' : 'none';
  }

  function changeAudioSpeed(val) {
    audioSpeed = Number(val) || 1;
    if (isAudioPlaying) {
      if (ttsSynth) ttsSynth.cancel();
      speakNextParagraph();
    }
  }

  function changeAudioLanguage(langCode) {
    selectedAudioLang = (langCode || 'en').toLowerCase();
    selectedVoiceUri = 'auto';
    refreshVoiceSelects();
    if (isAudioPlaying) {
      if (ttsSynth) ttsSynth.cancel();
      speakNextParagraph();
    }
  }

  function changeAudioVoice(uri) {
    selectedVoiceUri = uri || 'auto';
    const picked = availableVoices.find((v) => v.voiceURI === selectedVoiceUri);
    if (picked && !picked.localService) {
      getApp().showNotification(`Selected "${picked.name}" (Online voice — requires internet connection).`);
    }
    if (isAudioPlaying) {
      if (ttsSynth) ttsSynth.cancel();
      speakNextParagraph();
    }
  }

  function setSleepTimer(val) {
    clearTimeout(sleepTimerHandle);
    sleepTimerHandle = null;
    sleepAtChapterEnd = false;
    if (!val || val === '0') {
      getApp().showNotification('Sleep timer turned off.');
      return;
    }
    if (val === 'chapter') {
      sleepAtChapterEnd = true;
      getApp().showNotification('Audio will stop at the end of this chapter.');
      return;
    }
    const mins = parseInt(val, 10);
    if (!isNaN(mins) && mins > 0) {
      sleepTimerHandle = setTimeout(() => {
        stopAudio();
        stopSoundscape();
        getApp().showNotification('Sleep timer ended playback.');
      }, mins * 60 * 1000);
      getApp().showNotification(`Sleep timer set for ${mins} minutes.`);
    }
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
    markReaderActivity();
    if (e.target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable)) return;

    const prefs = getPrefs();
    const isPaged = prefs.mode === 'paginated' || prefs.mode === 'double';
    const isRtl = resolveDirection() === 'rtl';
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && (isPaged || activePdfDoc))) {
      e.preventDefault();
      if (isRtl && e.key === 'ArrowRight') prevStep();
      else nextStep();
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      if (isRtl && e.key === 'ArrowLeft') nextStep();
      else prevStep();
    } else if (e.key === 'Home') {
      goToChapter(0);
    } else if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen();
    } else if ((e.key === 'b' || e.key === 'B') && !e.metaKey && !e.ctrlKey) {
      toggleBionic();
    } else if ((e.key === 't' || e.key === 'T') && !e.metaKey && !e.ctrlKey) {
      toggleDrawer('reader-toc-drawer');
    } else if ((e.key === 'm' || e.key === 'M') && !e.metaKey && !e.ctrlKey) {
      toggleBookmark();
    } else if (e.key === '[' || e.key === ']') {
      const curSize = Number(prefs.fontSize) || 19;
      setFontSize(Math.max(14, Math.min(30, curSize + (e.key === '[' ? -1 : 1))));
    } else if (e.key === 'Escape') {
      closeAllDrawers();
    }
    scheduleAutoHideNav();
  });

  let touchSelTimer = null;

  window.addEventListener('DOMContentLoaded', () => {
    const contentEl = document.getElementById('reader-content-text');
    if (contentEl) contentEl.addEventListener('click', handleContentClick);

    document.addEventListener('selectionchange', () => {
      const readerPage = document.getElementById('reader-page');
      if (!readerPage || !readerPage.classList.contains('active')) return;
      clearTimeout(touchSelTimer);
      touchSelTimer = setTimeout(() => {
        const sel = window.getSelection();
        if (sel && sel.toString().trim().length >= 2) {
          handleSelection();
        }
      }, 180);
    });

    const viewport = document.getElementById('reader-viewport');
    if (viewport) {
      viewport.addEventListener('click', (e) => {
        if (getPrefs().autoHideNav && !e.target.closest('a, button')) {
          scheduleAutoHideNav();
        }
      });
      viewport.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches[0]) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
        scheduleAutoHideNav();
      }, { passive: true });
      viewport.addEventListener('touchend', (e) => {
        if (!e.changedTouches || !e.changedTouches[0]) return;
        const activeSel = window.getSelection() ? window.getSelection().toString().trim() : '';
        if (activeSel.length > 0) return;
        const prefs = getPrefs();
        if (prefs.mode !== 'paginated' && prefs.mode !== 'double' && !prefs.easyMode && !activePdfDoc) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.35) {
          const isRtl = resolveDirection() === 'rtl';
          if (dx < 0) { if (isRtl) prevStep(); else nextStep(); }
          else { if (isRtl) nextStep(); else prevStep(); }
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
      const m = getPrefs().mode;
      if (m === 'paginated' || m === 'double' || activePdfDoc) {
        activeAnchorBlockIdx = captureVisibleBlockAnchor();
        applyReaderPreferences();
        renderActiveChapter(true);
      }
    }, 180);
  });

  window.addEventListener('scroll', () => {
    const readerPage = document.getElementById('reader-page');
    if (readerPage && readerPage.classList.contains('active')) {
      markReaderActivity();
      const prefs = getPrefs();
      if (prefs.mode === 'scroll' && !prefs.easyMode && !activePdfDoc) {
        updateProgressPct(null, true);
      }
    }
  });

  window.addEventListener('pagehide', () => {
    const readerPage = document.getElementById('reader-page');
    if (readerPage && readerPage.classList.contains('active') && activeBook) {
      updateProgressPct(null, false);
    }
  });

  window.addEventListener('mousemove', (e) => {
    const ruler = document.getElementById('focus-ruler-overlay');
    if (ruler && ruler.style.display === 'block') {
      const h = parseInt(ruler.style.height || '48', 10);
      ruler.style.top = `${Math.max(58, e.clientY - h / 2)}px`;
    }
    if (e.clientY < 80 && getPrefs().autoHideNav) {
      scheduleAutoHideNav();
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
    switchAssistTab,
    addCharacterNote,
    deleteCharacterNote,
    quickDefineWord,
    toggleBookmark,
    runInBookSearch,
    handleSelection,
    applyHighlight,
    bookmarkSelection,
    copySelection,
    searchSelection,
    translateSelection,
    addMarginNote,
    defineSelection,
    explainSelection,
    openCompanion,
    openRecap,
    openCharacterUniverse,
    openStoryTimeline,
    openTranslator,
    refreshTranslationView,
    openImmersiveEnvironments,
    jumpToCitation,
    getCompanionContext,
    getRecapContext,
    hideDictPopup,
    savePopupVocab,
    speakPopupWord,
    toggleFontConfig,
    resetReaderPrefs,
    toggleFullscreen,
    zoomPdf,
    resetPdfZoom,
    setSurface,
    setEnvironment,
    setCustomBgColor,
    setFontFamily,
    setFontWeight,
    setFontSize,
    setLineHeight,
    setParaSpacing,
    setPageMargin,
    setMaxWidth,
    setTextAlign,
    setMode,
    setDirection,
    toggleDropCaps,
    togglePageTurnAnim,
    toggleAutoHideNav,
    setDyslexic,
    toggleBionic,
    setBionicIntensity,
    quickSaveVocab,
    answerChapterQuiz,
    saveStudyNoteFromDrawer,
    quickFillCharacter,
    toggleRuler,
    setRulerHeight,
    toggleEasyMode,
    toggleAudioBar,
    startAudio,
    pauseAudio,
    stopAudio,
    skipSyntheticSeconds,
    listenFromParagraph,
    getAudiobookState,
    prevAudioParagraph,
    nextAudioParagraph,
    changeAudioSpeed,
    changeAudioLanguage,
    changeAudioVoice,
    setSleepTimer,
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
      direction: resolveDirection(),
      prefs: { ...getPrefs() },
      chapterWords: (activePayload && activePayload.chapters[activeChapterIdx] && (activePayload.chapters[activeChapterIdx].paragraphs || []).join(' ').split(/\s+/).filter(Boolean).length) || 0,
      lastRenderDurationMs,
      lastCacheStatus,
      lastRenderError,
      renderErrorCount
    })
  };
})(window);
