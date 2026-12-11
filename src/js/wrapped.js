/* ==========================================================================
   Helix Reader V3 — Feature 4: Reading Wrapped (Monthly & Annual Summaries)
   Strict factual computation from actual reading activity (completed books,
   active reading seconds, streaks, vocab count, languages/regions, goals).
   Privacy Default: NEVER includes personal notes, highlights, bookmarks, or
   account identifiers. Requires explicit user click to download or share.
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml } = global.HelixSecurity;

  const CARD_THEMES = {
    forest: {
      id: 'forest',
      label: 'Forest Obsidian',
      bg: '#13211b',
      cardBox: '#1a2d25',
      border: '#c6a464',
      text: '#f5efe2',
      muted: '#b5b0a4',
      accent: '#e4c98f'
    },
    ivory: {
      id: 'ivory',
      label: 'Atelier Ivory',
      bg: '#faf6ee',
      cardBox: '#f2eadb',
      border: '#a27d42',
      text: '#1e1b18',
      muted: '#5e564c',
      accent: '#163c30'
    },
    midnight: {
      id: 'midnight',
      label: 'Midnight Ink',
      bg: '#12151c',
      cardBox: '#1b202b',
      border: '#d4ae6a',
      text: '#f2f0eb',
      muted: '#9ea5b3',
      accent: '#d4ae6a'
    }
  };

  const UI = {
    periodMode: 'annual', // 'annual' | 'monthly'
    selectedYear: new Date().toISOString().slice(0, 4),
    selectedMonth: new Date().toISOString().slice(0, 7),
    cardTheme: 'forest'
  };

  function getApp() {
    return global.HelixApp;
  }

  function computeLongestStreak(dayKeys) {
    const sorted = Array.from(new Set(dayKeys)).sort();
    if (!sorted.length) return 0;
    let best = 1;
    let run = 1;
    for (let i = 1; i < sorted.length; i++) {
      const prev = new Date(`${sorted[i - 1]}T00:00:00Z`);
      const cur = new Date(`${sorted[i]}T00:00:00Z`);
      const diffDays = Math.round((cur - prev) / 86400000);
      if (diffDays === 1) {
        run++;
        if (run > best) best = run;
      } else if (diffDays > 1) {
        run = 1;
      }
    }
    return best;
  }

  function computeMetrics() {
    const app = getApp();
    const st = (app && app.state) || {};
    const stats = st.readingStats || {};
    const dailySeconds = stats.dailySeconds || {};
    const completedDates = stats.completedDates || {};
    const allCompleted = Array.isArray(st.completed) ? st.completed : [];
    const curYear = new Date().toISOString().slice(0, 4);
    const prefix = UI.periodMode === 'monthly' ? UI.selectedMonth : `${UI.selectedYear}-`;

    // Available selector options strictly from real recorded activity + current date
    const yearsSet = new Set([curYear]);
    const monthsSet = new Set([new Date().toISOString().slice(0, 7)]);
    Object.keys(dailySeconds).forEach((d) => {
      if (/^\d{4}-\d{2}/.test(d)) {
        yearsSet.add(d.slice(0, 4));
        monthsSet.add(d.slice(0, 7));
      }
    });
    Object.values(completedDates).forEach((d) => {
      const s = String(d || '');
      if (/^\d{4}-\d{2}/.test(s)) {
        yearsSet.add(s.slice(0, 4));
        monthsSet.add(s.slice(0, 7));
      }
    });

    // Reading Seconds & Goal-Hit Days in selected period
    let periodSeconds = 0;
    const activeDayKeys = [];
    const dailyMinGoal = Number(stats.dailyMinutesGoal || 20);
    let goalHitDays = 0;

    Object.entries(dailySeconds).forEach(([dayIso, sec]) => {
      const n = Number(sec || 0);
      if (n <= 0) return;
      if (dayIso.startsWith(prefix)) {
        periodSeconds += n;
        activeDayKeys.push(dayIso);
        if (n >= dailyMinGoal * 60) goalHitDays++;
      }
    });

    const readingMinutes = Math.round(periodSeconds / 60);
    const currentStreak = app && typeof app.computeReadingStreak === 'function'
      ? app.computeReadingStreak(dailySeconds)
      : 0;
    const longestStreak = computeLongestStreak(activeDayKeys);

    // Completed Books in period
    const completedIdsInPeriod = allCompleted.filter((bid) => {
      const dt = String(completedDates[bid] || '');
      if (dt) return dt.startsWith(prefix);
      return UI.periodMode === 'annual' && UI.selectedYear === curYear;
    });

    // Active library scope for genres/authors/languages/regions (prefer completed; supplement with reading/favorites)
    const activityIds = Array.from(new Set([
      ...completedIdsInPeriod,
      ...(UI.selectedYear === curYear ? (st.reading || []) : []),
      ...(UI.selectedYear === curYear ? (st.favorites || []) : [])
    ]));

    const genreCounts = new Map();
    const authorCounts = new Map();
    const langSet = new Set();
    const regionSet = new Set();

    activityIds.forEach((bid) => {
      const b = app && app.findBookById(bid);
      if (!b) return;
      const g = b.genre || b.topic;
      if (g) genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
      if (b.author && b.author !== 'Unknown Author') {
        authorCounts.set(b.author, (authorCounts.get(b.author) || 0) + 1);
      }
      const geo = global.HelixPassport && typeof global.HelixPassport.getBookGeo === 'function'
        ? global.HelixPassport.getBookGeo(b)
        : null;
      if (geo && geo.origLang && geo.origLang !== 'Unspecified') langSet.add(geo.origLang);
      else if (b.language) langSet.add(b.language);
      if (geo && geo.continent && !['Unspecified', 'Global'].includes(geo.continent)) {
        regionSet.add(geo.continent);
      } else if (b.continent && b.continent !== 'Global') {
        regionSet.add(b.continent);
      }
    });

    const topGenres = Array.from(genreCounts.entries()).sort((a, b) => b[1] - a[1]);
    const topAuthors = Array.from(authorCounts.entries()).sort((a, b) => b[1] - a[1]);
    const vocabCount = Array.isArray(st.vocab) ? st.vocab.length : 0;

    const goalTarget = UI.periodMode === 'monthly'
      ? Number(stats.monthlyBooksGoal || 2)
      : Number(st.readingGoal || 12);
    const goalPct = Math.min(100, Math.round((completedIdsInPeriod.length / Math.max(1, goalTarget)) * 100));

    return {
      periodLabel: UI.periodMode === 'monthly' ? UI.selectedMonth : `${UI.selectedYear} Annual`,
      availableYears: Array.from(yearsSet).sort().reverse(),
      availableMonths: Array.from(monthsSet).sort().reverse(),
      booksCompleted: completedIdsInPeriod.length,
      readingMinutes,
      activeDays: activeDayKeys.length,
      goalHitDays,
      currentStreak,
      longestStreak,
      topGenres,
      topAuthors,
      vocabCount,
      languagesExplored: Array.from(langSet),
      regionsExplored: Array.from(regionSet),
      goalTarget,
      goalPct
    };
  }

  function drawShareCardCanvas(m) {
    const canvas = document.getElementById('wrapped-card-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 760;
    const H = 980;
    canvas.width = W;
    canvas.height = H;
    const th = CARD_THEMES[UI.cardTheme] || CARD_THEMES.forest;

    // Poster Background & Editorial Double Border
    ctx.fillStyle = th.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = th.border;
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, W - 48, H - 48);
    ctx.lineWidth = 1;
    ctx.strokeRect(34, 34, W - 68, H - 68);

    // Header Masthead
    ctx.fillStyle = th.accent;
    ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`HELIX READER · ${m.periodLabel.toUpperCase()} WRAPPED`, 60, 88);

    ctx.fillStyle = th.text;
    ctx.font = '700 54px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(UI.periodMode === 'monthly' ? 'Monthly Folio' : 'A Year in', 60, 154);
    ctx.fillText(UI.periodMode === 'monthly' ? 'Summary' : 'Literature', 60, 212);

    // Subtle divider
    ctx.strokeStyle = th.border;
    ctx.beginPath();
    ctx.moveTo(60, 242);
    ctx.lineTo(W - 60, 242);
    ctx.stroke();

    // Helper stat tile renderer
    const drawStatBox = (x, y, bw, bh, lbl, val) => {
      ctx.fillStyle = th.cardBox;
      ctx.fillRect(x, y, bw, bh);
      ctx.strokeStyle = th.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, bw, bh);
      ctx.fillStyle = th.muted;
      ctx.font = '700 14px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(lbl.toUpperCase(), x + 22, y + 36);
      ctx.fillStyle = th.text;
      ctx.font = '700 36px "Cormorant Garamond", Georgia, serif';
      const safeVal = String(val).length > 18 ? `${String(val).slice(0, 16)}…` : String(val);
      ctx.fillText(safeVal, x + 22, y + 86);
    };

    const bw = 308;
    const bh = 114;
    drawStatBox(60, 274, bw, bh, 'Books Completed', m.booksCompleted);
    drawStatBox(392, 274, bw, bh, 'Reading Minutes', `${m.readingMinutes}m`);
    drawStatBox(60, 408, bw, bh, 'Reading Streak', `${Math.max(m.currentStreak, m.longestStreak)}d`);
    drawStatBox(392, 408, bw, bh, 'Vocabulary Saved', m.vocabCount);

    // Highlight Rows (Genre, Author, World Scope, Goal)
    const rows = [
      ['Favorite Genre', m.topGenres[0] ? `${m.topGenres[0][0]} (${m.topGenres[0][1]})` : 'No genre recorded yet'],
      ['Most-Read Author', m.topAuthors[0] ? `${m.topAuthors[0][0]} (${m.topAuthors[0][1]})` : 'No author recorded yet'],
      ['World Geography', m.regionsExplored.length ? m.regionsExplored.join(', ') : 'Awaiting completed reads'],
      ['Languages Explored', m.languagesExplored.length ? m.languagesExplored.join(', ') : 'None recorded yet'],
      ['Goal Attainment', `${m.booksCompleted} / ${m.goalTarget} books (${m.goalPct}%)`]
    ];

    let ry = 568;
    rows.forEach(([k, v]) => {
      ctx.fillStyle = th.accent;
      ctx.font = '700 14px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(k.toUpperCase(), 60, ry);
      ctx.fillStyle = th.text;
      ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
      const clipped = String(v).length > 44 ? `${String(v).slice(0, 42)}…` : String(v);
      ctx.fillText(clipped, 60, ry + 30);
      ry += 66;
    });

    // Privacy footer note on poster
    ctx.fillStyle = th.muted;
    ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Verified activity summary · Excludes private notes & account details', 60, H - 56);
  }

  function buildSanitizedShareSummary(m) {
    return [
      `Helix Reader — ${m.periodLabel} Reading Wrapped`,
      `• Books Completed: ${m.booksCompleted} / ${m.goalTarget} (${m.goalPct}%)`,
      `• Active Reading Time: ${m.readingMinutes} minutes (${m.activeDays} active days)`,
      `• Reading Streak: ${Math.max(m.currentStreak, m.longestStreak)} days`,
      `• Favorite Genre: ${m.topGenres[0] ? m.topGenres[0][0] : 'None recorded yet'}`,
      `• Most-Read Author: ${m.topAuthors[0] ? m.topAuthors[0][0] : 'None recorded yet'}`,
      `• Vocabulary Collected: ${m.vocabCount} terms`,
      `• Languages & Regions: ${(m.languagesExplored.join(', ') || 'None')} / ${(m.regionsExplored.join(', ') || 'None')}`
    ].join('\n');
  }

  function render(hostEl) {
    const host = hostEl || document.getElementById('wrapped-page-body');
    if (!host) return;
    const m = computeMetrics();

    host.innerHTML = `
      <div class="universe-stage-banner">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-end; gap:1rem;">
          <div>
            <div class="featured-eyebrow">Reading Wrapped · Measured Activity Only</div>
            <h1 class="section-heading-lg" style="color:var(--stage-text);">Your ${escapeHtml(m.periodLabel)} Wrapped</h1>
            <p class="welcome-sub" style="margin-top:0.35rem;">
              Derived strictly from actual reading minutes, completed editions, and collected vocabulary — never fabricates stats or exposes private notes.
            </p>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem; align-items:center;">
            <button type="button" class="filter-chip ${UI.periodMode === 'monthly' ? 'active' : ''}" id="wrapped-mode-monthly" onclick="HelixWrapped.setPeriodMode('monthly')">Monthly</button>
            <button type="button" class="filter-chip ${UI.periodMode === 'annual' ? 'active' : ''}" id="wrapped-mode-annual" onclick="HelixWrapped.setPeriodMode('annual')">Annual</button>
            ${UI.periodMode === 'monthly'
              ? `<select id="wrapped-month-select" class="editorial-select" aria-label="Select month for Reading Wrapped" onchange="HelixWrapped.setPeriodValue(this.value)">${m.availableMonths.map((mo) => `<option value="${escapeHtml(mo)}" ${UI.selectedMonth === mo ? 'selected' : ''}>${escapeHtml(mo)}</option>`).join('')}</select>`
              : `<select id="wrapped-year-select" class="editorial-select" aria-label="Select year for Reading Wrapped" onchange="HelixWrapped.setPeriodValue(this.value)">${m.availableYears.map((yr) => `<option value="${escapeHtml(yr)}" ${UI.selectedYear === yr ? 'selected' : ''}>${escapeHtml(yr)}</option>`).join('')}</select>`}
          </div>
        </div>
      </div>

      <div class="vault-privacy-bar" role="status">
        <span><strong>Share Card Privacy Default:</strong> Private notes, highlights, bookmarks, email, and user identity are stripped from shareable posters. Export happens only on your click.</span>
      </div>

      <div class="wrapped-studio-grid">
        <div class="wrapped-poster-col editorial-card">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.85rem;">
            <span class="universe-sub-label">Shareable Editorial Poster</span>
            <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
              ${Object.values(CARD_THEMES).map((th) => `
                <button type="button" class="filter-chip ${UI.cardTheme === th.id ? 'active' : ''}" data-wtheme="${escapeHtml(th.id)}" onclick="HelixWrapped.setCardTheme('${escapeHtml(th.id)}')">${escapeHtml(th.label)}</button>
              `).join('')}
            </div>
          </div>

          <div class="wrapped-canvas-frame">
            <canvas id="wrapped-card-canvas" role="img" aria-label="Shareable Reading Wrapped Poster Card"></canvas>
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:0.55rem; margin-top:1rem;">
            <button type="button" class="btn-primary btn-sm" id="wrapped-download-btn" onclick="HelixWrapped.downloadShareCard()">⬇ Download Share Card (.png)</button>
            <button type="button" class="btn-secondary btn-sm" id="wrapped-copy-btn" onclick="HelixWrapped.copySanitizedSummary()">📋 Copy Summary</button>
            <button type="button" class="btn-secondary btn-sm" id="wrapped-share-btn" onclick="HelixWrapped.triggerExplicitShare()">↗ Share Now</button>
          </div>
        </div>

        <div class="wrapped-metrics-col">
          <div class="wrapped-kpi-grid">
            <div class="editorial-card">
              <div class="universe-sub-label">Books Completed</div>
              <div class="wrapped-kpi-num">${m.booksCompleted}</div>
              <div style="font-size:0.78rem; color:var(--text3);">Target: ${m.goalTarget} (${m.goalPct}%)</div>
            </div>
            <div class="editorial-card">
              <div class="universe-sub-label">Reading Minutes</div>
              <div class="wrapped-kpi-num">${m.readingMinutes}m</div>
              <div style="font-size:0.78rem; color:var(--text3);">Across ${m.activeDays} active day${m.activeDays === 1 ? '' : 's'}</div>
            </div>
            <div class="editorial-card">
              <div class="universe-sub-label">Reading Streaks</div>
              <div class="wrapped-kpi-num">${m.currentStreak}d</div>
              <div style="font-size:0.78rem; color:var(--text3);">Longest in period: ${m.longestStreak}d</div>
            </div>
            <div class="editorial-card">
              <div class="universe-sub-label">Vocabulary Saved</div>
              <div class="wrapped-kpi-num">${m.vocabCount}</div>
              <div style="font-size:0.78rem; color:var(--text3);">${m.goalHitDays} daily goal day${m.goalHitDays === 1 ? '' : 's'} hit</div>
            </div>
          </div>

          <div class="editorial-card" style="margin-top:1rem;">
            <h2 class="section-heading" style="font-size:1.2rem; margin-bottom:0.65rem;">Favorite Genres &amp; Most-Read Authors</h2>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:1rem;">
              <div>
                <div class="universe-sub-label" style="margin-bottom:0.4rem;">Top Genres</div>
                ${m.topGenres.length
                  ? m.topGenres.slice(0, 5).map(([g, cnt]) => `<div class="wrapped-list-row"><span>${escapeHtml(g)}</span><strong>${cnt}</strong></div>`).join('')
                  : '<p style="font-size:0.82rem; color:var(--text3);">Open or complete books to track favorite genres.</p>'}
              </div>
              <div>
                <div class="universe-sub-label" style="margin-bottom:0.4rem;">Most-Read Authors</div>
                ${m.topAuthors.length
                  ? m.topAuthors.slice(0, 5).map(([a, cnt]) => `<div class="wrapped-list-row"><span>${escapeHtml(a)}</span><strong>${cnt}</strong></div>`).join('')
                  : '<p style="font-size:0.82rem; color:var(--text3);">Open or complete books to track most-read authors.</p>'}
              </div>
            </div>
          </div>

          <div class="editorial-card" style="margin-top:1rem;">
            <h2 class="section-heading" style="font-size:1.2rem; margin-bottom:0.65rem;">Literature by Language &amp; Region</h2>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:1rem;">
              <div>
                <div class="universe-sub-label" style="margin-bottom:0.4rem;">Languages Explored (${m.languagesExplored.length})</div>
                <div class="filters-row" style="margin-top:0;">
                  ${m.languagesExplored.length
                    ? m.languagesExplored.map((l) => `<span class="filter-chip">${escapeHtml(l)}</span>`).join('')
                    : '<span style="font-size:0.82rem; color:var(--text3);">None recorded yet</span>'}
                </div>
              </div>
              <div>
                <div class="universe-sub-label" style="margin-bottom:0.4rem;">Regions Explored (${m.regionsExplored.length})</div>
                <div class="filters-row" style="margin-top:0;">
                  ${m.regionsExplored.length
                    ? m.regionsExplored.map((r) => `<span class="filter-chip">${escapeHtml(r)}</span>`).join('')
                    : '<span style="font-size:0.82rem; color:var(--text3);">None recorded yet</span>'}
                </div>
              </div>
            </div>
          </div>

          <div class="editorial-card" style="margin-top:1rem;">
            <div style="display:flex; justify-content:space-between; font-size:0.84rem; font-weight:700;">
              <span>${UI.periodMode === 'monthly' ? 'Monthly Goal Attainment' : 'Annual Reading Goal Attainment'}</span>
              <span>${m.booksCompleted} / ${m.goalTarget} books (${m.goalPct}%)</span>
            </div>
            <div class="bar-bg" style="margin-top:0.5rem; height:8px;"><div class="bar-fill" style="width:${m.goalPct}%;"></div></div>
          </div>
        </div>
      </div>
    `;

    requestAnimationFrame(() => drawShareCardCanvas(m));
  }

  function setPeriodMode(mode) {
    UI.periodMode = mode === 'monthly' ? 'monthly' : 'annual';
    render();
  }

  function setPeriodValue(val) {
    if (UI.periodMode === 'monthly') UI.selectedMonth = val;
    else UI.selectedYear = val;
    render();
  }

  function setCardTheme(themeId) {
    UI.cardTheme = CARD_THEMES[themeId] ? themeId : 'forest';
    render();
  }

  function downloadShareCard() {
    const app = getApp();
    const canvas = document.getElementById('wrapped-card-canvas');
    if (!canvas) return;
    const m = computeMetrics();
    drawShareCardCanvas(m);
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `helix-reading-wrapped-${m.periodLabel.toLowerCase().replace(/\s+/g, '-')}.png`;
    a.click();
    if (app) app.showNotification('Downloaded shareable Reading Wrapped PNG poster.');
  }

  function copySanitizedSummary() {
    const app = getApp();
    const text = buildSanitizedShareSummary(computeMetrics());
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        if (app) app.showNotification('Copied sanitized Reading Wrapped summary (private notes excluded).');
      }).catch(() => {
        if (app) app.showNotification('Clipboard permission declined.');
      });
    }
    return text;
  }

  async function triggerExplicitShare() {
    const app = getApp();
    const m = computeMetrics();
    const text = buildSanitizedShareSummary(m);
    if (navigator.share) {
      try {
        await navigator.share({ title: `Helix Reader — ${m.periodLabel} Wrapped`, text });
        if (app) app.showNotification('Shared Reading Wrapped summary.');
        return;
      } catch (_) {}
    }
    copySanitizedSummary();
  }

  global.HelixWrapped = {
    render,
    setPeriodMode,
    setPeriodValue,
    setCardTheme,
    downloadShareCard,
    copySanitizedSummary,
    triggerExplicitShare,
    getSanitizedSummary: () => buildSanitizedShareSummary(computeMetrics()),
    getMetrics: computeMetrics
  };
})(window);
