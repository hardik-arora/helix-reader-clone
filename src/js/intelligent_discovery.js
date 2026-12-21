/**
 * Helix Reader — Phase 12: Helix Intelligent Discovery
 * Hybrid personalized recommendations, 12 mood categories, 11 structured learning
 * pathways (Beginner -> Intermediate -> Advanced), explainable reasons, per-user
 * privacy controls, and zero fabricated metrics.
 * Reuses HelixSemanticSearch, HelixApp.masterBooks/dynamicSearchCache, and Phase 10 Study Studio.
 */
(function (global) {
  'use strict';

  const PREFS_PREFIX = 'helix_v3_discovery_prefs_';

  const MOODS = [
    { id: 'relaxation', label: 'Relaxation', genres: ['Fiction', 'Poetry', 'Nature'], keywords: ['calm', 'pastoral', 'walden', 'country', 'garden', 'peace'] },
    { id: 'motivation', label: 'Motivation', genres: ['Self-Help', 'Philosophy', 'Biography'], keywords: ['discipline', 'stoic', 'meditations', 'courage', 'habit', 'success'] },
    { id: 'mystery', label: 'Mystery', genres: ['Mystery', 'Thriller', 'Crime'], keywords: ['detective', 'sherlock', 'murder', 'clue', 'secret', 'investigation'] },
    { id: 'adventure', label: 'Adventure', genres: ['Adventure', 'Fiction'], keywords: ['voyage', 'island', 'treasure', 'odyssey', 'sea', 'expedition'] },
    { id: 'romance', label: 'Romance', genres: ['Romance', 'Fiction'], keywords: ['love', 'marriage', 'austen', 'pride', 'jane eyre', 'passion'] },
    { id: 'emotional', label: 'Emotional Stories', genres: ['Fiction', 'Drama', 'Classic'], keywords: ['family', 'heart', 'sorrow', 'friendship', 'human', 'loss'] },
    { id: 'curiosity', label: 'Intellectual Curiosity', genres: ['Science', 'Philosophy', 'History'], keywords: ['origin', 'cosmos', 'theory', 'inquiry', 'reason', 'discovery'] },
    { id: 'personal-dev', label: 'Personal Development', genres: ['Self-Help', 'Psychology', 'Philosophy'], keywords: ['mind', 'habits', 'wisdom', 'focus', 'virtue', 'character'] },
    { id: 'academic', label: 'Academic Learning', genres: ['Science', 'Technology', 'Economics', 'Mathematics'], keywords: ['principles', 'analysis', 'physics', 'economics', 'treatise', 'logic'] },
    { id: 'short-reads', label: 'Short & Enjoyable', genres: ['Short Stories', 'Fiction', 'Philosophy'], keywords: ['short', 'essays', 'stories', 'fables', 'tale'], maxPages: 220 },
    { id: 'philosophy', label: 'Philosophical Exploration', genres: ['Philosophy'], keywords: ['ethics', 'republic', 'plato', 'kant', 'nietzsche', 'seneca', 'tao'] },
    { id: 'fantasy', label: 'Fantasy & Escapism', genres: ['Fantasy', 'Sci-Fi'], keywords: ['wonderland', 'magic', 'alice', 'dream', 'world', 'time machine'] }
  ];

  const PATHWAYS = [
    { id: 'computer-science', label: 'Computer Science', query: 'computing algorithm logic babbage turing computer science' },
    { id: 'ai', label: 'Artificial Intelligence', query: 'artificial intelligence machine mind logic automata' },
    { id: 'programming', label: 'Programming', query: 'programming software code algorithms computation' },
    { id: 'mathematics', label: 'Mathematics', query: 'mathematics geometry algebra logic flatland euclid' },
    { id: 'psychology', label: 'Psychology', query: 'psychology mind dreams unconscious behavior freud james' },
    { id: 'economics', label: 'Economics', query: 'economics wealth nations capital trade market smith' },
    { id: 'philosophy', label: 'Philosophy', query: 'philosophy ethics stoicism republic meditations plato' },
    { id: 'business', label: 'Business & Entrepreneurship', query: 'business strategy leadership entrepreneurship management wealth' },
    { id: 'history', label: 'History', query: 'history civilization empire revolution war biography' },
    { id: 'literature', label: 'Literature', query: 'classic literature novel prose shakespeare austen' },
    { id: 'communication', label: 'Communication Skills', query: 'rhetoric persuasion speaking writing communication' }
  ];

  const uiState = {
    activeTab: 'for-you', // 'for-you' | 'moods' | 'pathways' | 'explore' | 'privacy'
    selectedMood: 'curiosity',
    selectedPathway: 'philosophy',
    availFilter: 'all', // 'all' | 'full_text'
    langFilter: 'all',
    genreFilter: 'all',
    diffFilter: 'all', // 'all' | 'accessible' | 'moderate' | 'challenging'
    randomPickId: null,
    cacheKey: '',
    cachedRecs: null
  };

  function esc(s) {
    return global.HelixSecurity ? global.HelixSecurity.escapeHtml(s) : String(s || '');
  }

  function getPrefsKey() {
    const uid = global.HelixFirebase?.getStatus?.()?.uid || global.HelixApp?.currentUser?.uid || global.HelixApp?.currentUser?.id || global.HelixApp?.currentUser?.email || 'guest';
    return PREFS_PREFIX + String(uid).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  }

  function loadPrefs() {
    const def = {
      personalizationEnabled: true,
      learningGoals: [],
      preferredGenres: [],
      preferredLanguages: [],
      difficultyPref: 'all',
      explicitRatings: {}, // bookId -> 1..5
      hiddenBookIds: [],
      removedSignalIds: []
    };
    try {
      const raw = global.HelixStorage?.safeStore?.getItem(getPrefsKey());
      if (!raw) return def;
      return { ...def, ...JSON.parse(raw) };
    } catch (_) {
      return def;
    }
  }

  function savePrefs(p) {
    uiState.cachedRecs = null;
    try {
      global.HelixStorage?.safeStore?.setItem(getPrefsKey(), JSON.stringify(p));
    } catch (_) {}
  }

  function getPool() {
    const app = global.HelixApp;
    if (!app) return [];
    const master = Array.isArray(app.masterBooks) ? app.masterBooks : [];
    const dyn = Array.isArray(app.dynamicSearchCache) ? app.dynamicSearchCache : [];
    const seen = new Set();
    const out = [];
    for (const b of [...master, ...dyn]) {
      if (!b || !b.id || b.isCustom || seen.has(b.id)) continue;
      seen.add(b.id);
      out.push(b);
    }
    return out;
  }

  function classifyDifficulty(book) {
    const lvl = String(book.reading_level || '').toLowerCase();
    const pages = Number(book.pages) || 260;
    if (lvl.includes('elementary') || lvl.includes('middle') || pages < 180) return 'accessible';
    if (lvl.includes('academic') || lvl.includes('college') || pages > 450) return 'challenging';
    return 'moderate';
  }

  function buildUserSignals(prefs) {
    const app = global.HelixApp;
    const st = (app && app.state) || {};
    const removed = new Set(prefs.removedSignalIds || []);

    const seedIds = Array.from(new Set([
      ...(st.favorites || []),
      ...(st.completed || []),
      ...(st.reading || []),
      ...(st.wantToRead || []),
      ...(st.recentBooks || []),
      ...Object.entries(prefs.explicitRatings || {}).filter(([, r]) => r >= 4).map(([id]) => id)
    ])).filter((id) => !removed.has(id));

    const seedBooks = seedIds.map((id) => app?.findBookById?.(id)).filter(Boolean);
    const genreFreq = {};
    const authorSet = new Set();
    for (const b of seedBooks) {
      const g = b.genre || b.topic;
      if (g) genreFreq[g] = (genreFreq[g] || 0) + 1;
      if (b.author) authorSet.add(b.author.toLowerCase());
    }
    for (const g of (prefs.preferredGenres || [])) {
      genreFreq[g] = (genreFreq[g] || 0) + 2;
    }

    return {
      seedIds,
      seedBooks,
      genreFreq,
      authorSet,
      completedSet: new Set(st.completed || []),
      readingSet: new Set(st.reading || []),
      hiddenSet: new Set(prefs.hiddenBookIds || [])
    };
  }

  function applyDiscoveryFilters(list) {
    return list.filter((entry) => {
      const b = entry.book || entry;
      if (uiState.availFilter === 'full_text' && !b.fullTextAvailable) return false;
      if (uiState.langFilter !== 'all' && String(b.language || 'English').toLowerCase() !== uiState.langFilter.toLowerCase()) return false;
      if (uiState.genreFilter !== 'all' && String(b.genre || b.topic || '').toLowerCase() !== uiState.genreFilter.toLowerCase()) return false;
      if (uiState.diffFilter !== 'all' && classifyDifficulty(b) !== uiState.diffFilter) return false;
      return true;
    });
  }

  function getPersonalizedRecommendations(limit = 12) {
    const prefs = loadPrefs();
    const pool = getPool();
    const signals = buildUserSignals(prefs);
    const sigKey = `${getPrefsKey()}|${signals.seedIds.join(',')}|${prefs.personalizationEnabled}|${prefs.learningGoals.join(',')}|${prefs.hiddenBookIds.join(',')}`;

    if (uiState.cachedRecs && uiState.cacheKey === sigKey) {
      return applyDiscoveryFilters(uiState.cachedRecs).slice(0, limit);
    }

    const scored = [];
    const authorCap = {};

    for (const b of pool) {
      if (signals.hiddenSet.has(b.id)) continue;
      if (signals.completedSet.has(b.id)) continue;

      let score = 0;
      const reasons = [];

      if (b.fullTextAvailable) {
        score += 3.0;
      }

      if (prefs.personalizationEnabled && signals.seedBooks.length > 0) {
        const g = b.genre || b.topic;
        if (g && signals.genreFreq[g]) {
          score += 4.5 * Math.min(3, signals.genreFreq[g]);
          reasons.push(`Matches your interest in ${g}`);
        }
        if (b.author && signals.authorSet.has(b.author.toLowerCase())) {
          score += 3.5;
          reasons.push(`By ${b.author}, an author in your library`);
        }
        if (global.HelixSemanticSearch && signals.seedBooks[0]) {
          const anchor = signals.seedBooks[0];
          if (b.id !== anchor.id && (b.genre === anchor.genre || (b.keywords || []).some((k) => (anchor.keywords || []).includes(k)))) {
            score += 2.8;
            reasons.push(`Similar to "${anchor.title}"`);
          }
        }
      }

      // Learning goals
      const hay = `${b.title || ''} ${b.genre || ''} ${b.topic || ''} ${(b.keywords || []).join(' ')} ${b.description || ''}`.toLowerCase();
      for (const goal of (prefs.learningGoals || [])) {
        if (hay.includes(goal.toLowerCase())) {
          score += 5.0;
          reasons.push(`Matches your learning goal: ${goal}`);
          break;
        }
      }

      // Language preference
      if ((prefs.preferredLanguages || []).some((l) => String(b.language || 'English').toLowerCase() === l.toLowerCase())) {
        score += 2.2;
        reasons.push(`In your preferred language (${b.language || 'English'})`);
      }

      // Difficulty preference
      if (prefs.difficultyPref !== 'all' && classifyDifficulty(b) === prefs.difficultyPref) {
        score += 1.5;
      }

      // Cold-start / fallback reason
      if (!reasons.length) {
        if (b.fullTextAvailable) {
          reasons.push('Available for complete in-app & offline reading');
        } else {
          reasons.push(`Curated ${b.genre || b.topic || 'Catalogue'} edition`);
        }
      }

      // Diversity: cap >2 books by same author in top list
      const aKey = String(b.author || 'unknown').toLowerCase();
      authorCap[aKey] = (authorCap[aKey] || 0) + 1;
      if (authorCap[aKey] > 2) score -= 2.5;

      scored.push({
        book: b,
        score,
        reason: reasons[0]
      });
    }

    scored.sort((a, b) => b.score - a.score);
    uiState.cacheKey = sigKey;
    uiState.cachedRecs = scored;
    return applyDiscoveryFilters(scored).slice(0, limit);
  }

  function getMoodRecommendations(moodId, limit = 10) {
    const mood = MOODS.find((m) => m.id === moodId) || MOODS[0];
    const prefs = loadPrefs();
    const hidden = new Set(prefs.hiddenBookIds || []);
    const pool = getPool();

    const matched = [];
    for (const b of pool) {
      if (hidden.has(b.id)) continue;
      if (mood.maxPages && Number(b.pages) > mood.maxPages) continue;
      const g = String(b.genre || b.topic || '').toLowerCase();
      const hay = `${b.title || ''} ${b.description || ''} ${(b.keywords || []).join(' ')}`.toLowerCase();
      let pts = 0;
      if (mood.genres.some((mg) => g.includes(mg.toLowerCase()))) pts += 4;
      for (const kw of mood.keywords) {
        if (hay.includes(kw)) pts += 2;
      }
      if (pts > 0) {
        if (b.fullTextAvailable) pts += 1.5;
        matched.push({
          book: b,
          score: pts,
          reason: `Curated for "${mood.label}" (${b.genre || b.topic || 'Literature'})`
        });
      }
    }
    matched.sort((a, b) => b.score - a.score);
    return applyDiscoveryFilters(matched).slice(0, limit);
  }

  function getReadingPathway(pathwayId) {
    const pw = PATHWAYS.find((p) => p.id === pathwayId) || PATHWAYS[0];
    const pool = getPool();
    let ranked = [];
    if (global.HelixSemanticSearch && typeof global.HelixSemanticSearch.rankPool === 'function') {
      const res = global.HelixSemanticSearch.rankPool(pw.query, pool, { limit: 18, minScore: 6 });
      const items = Array.isArray(res) ? res : (Array.isArray(res?.items) ? res.items : []);
      ranked = items.map((r) => r.book || r);
    }
    if (!ranked.length) {
      const terms = pw.query.split(/\s+/);
      ranked = pool.filter((b) => terms.some((t) => (`${b.title} ${b.genre || ''} ${b.topic || ''} ${b.description || ''}`).toLowerCase().includes(t))).slice(0, 12);
    }

    const levels = { accessible: [], moderate: [], challenging: [] };
    for (const b of ranked) {
      const diff = classifyDifficulty(b);
      if (levels[diff].length < 3) {
        levels[diff].push({
          book: b,
          level: diff === 'accessible' ? 'Beginner' : (diff === 'moderate' ? 'Intermediate' : 'Advanced'),
          reason: `${pw.label} · ${diff === 'accessible' ? 'Accessible introduction' : (diff === 'moderate' ? 'Core concepts & synthesis' : 'Deep scholarly study')}`
        });
      }
    }
    return {
      pathway: pw,
      steps: [...levels.accessible, ...levels.moderate, ...levels.challenging]
    };
  }

  function getExploreBuckets() {
    const prefs = loadPrefs();
    const signals = buildUserSignals(prefs);
    const pool = getPool().filter((b) => !signals.hiddenSet.has(b.id));

    const anchor = signals.seedBooks[0] || null;
    const becauseRead = anchor && global.HelixSemanticSearch
      ? global.HelixSemanticSearch.getContextualRecommendations(`${anchor.title} ${anchor.genre || anchor.topic || ''} ${anchor.author || ''}`, pool, [anchor], 6).map((b) => ({ book: b, reason: `Because you read "${anchor.title}"` }))
      : [];

    const newAuthors = pool
      .filter((b) => b.author && !signals.authorSet.has(b.author.toLowerCase()))
      .slice(0, 6)
      .map((b) => ({ book: b, reason: `Discover new author: ${b.author}` }));

    const quickReads = pool
      .filter((b) => Number(b.pages) > 0 && Number(b.pages) <= 200)
      .slice(0, 6)
      .map((b) => ({ book: b, reason: `Quick read (${b.pages} pages)` }));

    const hiddenGems = pool
      .filter((b) => !signals.readingSet.has(b.id) && !signals.completedSet.has(b.id))
      .slice(12, 18)
      .map((b) => ({ book: b, reason: `Hidden gem · ${b.genre || b.topic || 'Archive'}` }));

    return {
      becauseRead: applyDiscoveryFilters(becauseRead),
      newAuthors: applyDiscoveryFilters(newAuthors),
      quickReads: applyDiscoveryFilters(quickReads),
      hiddenGems: applyDiscoveryFilters(hiddenGems)
    };
  }

  function pickRandomDiscovery() {
    const pool = applyDiscoveryFilters(getPool().map((b) => ({ book: b })));
    if (!pool.length) return null;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    uiState.randomPickId = pick.book.id;
    return pick.book;
  }

  function hideRecommendation(bookId) {
    const p = loadPrefs();
    if (!p.hiddenBookIds.includes(bookId)) p.hiddenBookIds.push(bookId);
    savePrefs(p);
    render();
  }

  function removeSignal(bookId) {
    const p = loadPrefs();
    if (!p.removedSignalIds.includes(bookId)) p.removedSignalIds.push(bookId);
    savePrefs(p);
    render();
  }

  function rateBook(bookId, stars) {
    const p = loadPrefs();
    p.explicitRatings[bookId] = Math.max(1, Math.min(5, Number(stars) || 5));
    savePrefs(p);
    render();
  }

  function resetPersonalization() {
    savePrefs({
      personalizationEnabled: true,
      learningGoals: [],
      preferredGenres: [],
      preferredLanguages: [],
      difficultyPref: 'all',
      explicitRatings: {},
      hiddenBookIds: [],
      removedSignalIds: []
    });
    render();
  }

  // ── UI Rendering ──
  function renderCard(entry) {
    const b = entry.book || entry;
    const safeId = esc(b.id);
    const cover = global.HelixAPI ? global.HelixAPI.resolveCoverUrl(b, 'M') : '';
    const fallbackBg = global.HelixSecurity && global.HelixSecurity.getFallbackCoverSvg
      ? global.HelixSecurity.getFallbackCoverSvg(b.title, b.author, b.genre || b.topic)
      : './src/assets/images/empty-library-alcove.jpg';
    const imgSrc = cover && !cover.startsWith('data:image/svg') ? cover : fallbackBg;
    const isReadable = Boolean(b.fullTextAvailable);
    const prefs = loadPrefs();
    const curRating = prefs.explicitRatings?.[b.id] || 0;

    return `
      <article class="editorial-card id-rec-card" data-id-book="${safeId}">
        <div class="id-card-cover-wrap" style="background-image:url('${fallbackBg}');background-size:cover;background-position:center;" onclick="HelixApp.openBookDetails('${safeId}')">
          <img src="${imgSrc}" alt="${esc(b.title)}" onerror="this.style.display='none';" />
          <span class="id-avail-pill ${isReadable ? 'ok' : 'meta'}">${isReadable ? 'Full Text' : esc(b.availabilityLabel || 'Preview')}</span>
        </div>
        <div class="id-card-body">
          <h4>${esc(b.title)}</h4>
          <div class="id-card-author">${esc(b.author || 'Unknown')}</div>
          <div class="id-card-reason" title="${esc(entry.reason || '')}">${esc(entry.reason || '')}</div>
          <div class="id-card-actions">
            ${isReadable
              ? `<button type="button" class="btn-primary btn-sm" onclick="HelixReader.openBook('${safeId}')">Read</button>`
              : `<button type="button" class="btn-secondary btn-sm" onclick="HelixApp.openBookDetails('${safeId}')">Details</button>`}
            <button type="button" class="btn-secondary btn-sm" data-id-rate="${safeId}" title="Like / Boost similar">★${curRating ? ` ${curRating}` : ''}</button>
            <button type="button" class="btn-secondary btn-sm" data-id-hide="${safeId}" title="Hide this recommendation">✕</button>
          </div>
        </div>
      </article>
    `;
  }

  function render() {
    const mount = document.getElementById('intelligent-discovery-mount');
    if (!mount) return;
    const prefs = loadPrefs();
    const pool = getPool();
    const langs = Array.from(new Set(pool.map((b) => b.language || 'English'))).sort();
    const genres = Array.from(new Set(pool.map((b) => b.genre || b.topic).filter(Boolean))).sort();

    let bodyHtml = '';
    if (uiState.activeTab === 'for-you') {
      const recs = getPersonalizedRecommendations(12);
      bodyHtml = `
        <div class="id-section-note">${prefs.personalizationEnabled
          ? 'Explainable hybrid recommendations grounded in your reading history, interests, ratings, and learning goals.'
          : 'Personalization is disabled — showing unpersonalized full-text editorial picks.'}</div>
        <div class="id-cards-grid">${recs.length ? recs.map(renderCard).join('') : '<p class="id-empty">No matching recommendations under current filters.</p>'}</div>
      `;
    } else if (uiState.activeTab === 'moods') {
      const moodRecs = getMoodRecommendations(uiState.selectedMood, 10);
      bodyHtml = `
        <div class="id-mood-chips">
          ${MOODS.map((m) => `<button type="button" class="filter-chip ${uiState.selectedMood === m.id ? 'active' : ''}" data-id-mood="${m.id}">${esc(m.label)}</button>`).join('')}
        </div>
        <div class="id-section-note">Mood categories are editorial reading recommendations, not psychological assessments.</div>
        <div class="id-cards-grid">${moodRecs.length ? moodRecs.map(renderCard).join('') : '<p class="id-empty">No books matched this mood and filter combination.</p>'}</div>
      `;
    } else if (uiState.activeTab === 'pathways') {
      const pwRes = getReadingPathway(uiState.selectedPathway);
      bodyHtml = `
        <div class="id-mood-chips">
          ${PATHWAYS.map((p) => `<button type="button" class="filter-chip ${uiState.selectedPathway === p.id ? 'active' : ''}" data-id-pathway="${p.id}">${esc(p.label)}</button>`).join('')}
        </div>
        <div class="id-pathway-list">
          ${pwRes.steps.length ? pwRes.steps.map((st, idx) => `
            <div class="editorial-card id-pathway-step">
              <div class="id-step-badge">Step ${idx + 1} · ${esc(st.level)}</div>
              <div style="flex:1; min-width:0;">
                <strong>${esc(st.book.title)}</strong> <span style="opacity:0.75;">by ${esc(st.book.author || '')}</span>
                <div style="font-size:0.76rem; opacity:0.8;">${esc(st.reason)}</div>
              </div>
              <div style="display:flex; gap:0.4rem;">
                ${st.book.fullTextAvailable
                  ? `<button type="button" class="btn-primary btn-sm" onclick="HelixReader.openBook('${esc(st.book.id)}')">Read</button>
                     <button type="button" class="btn-secondary btn-sm" data-id-study="${esc(st.book.id)}">🎓 Study Studio</button>`
                  : `<button type="button" class="btn-secondary btn-sm" onclick="HelixApp.openBookDetails('${esc(st.book.id)}')">Details</button>`}
              </div>
            </div>
          `).join('') : '<p class="id-empty">No pathway books matched yet.</p>'}
        </div>
      `;
    } else if (uiState.activeTab === 'explore') {
      const buckets = getExploreBuckets();
      const randBook = uiState.randomPickId ? global.HelixApp?.findBookById?.(uiState.randomPickId) : null;
      bodyHtml = `
        <div style="display:flex; gap:0.6rem; align-items:center; flex-wrap:wrap; margin-bottom:0.85rem;">
          <button type="button" class="btn-primary btn-sm" id="id-random-btn">🎲 Surprise Me (Random Discovery)</button>
          ${randBook ? `<span class="id-rand-pill">Picked: <strong>${esc(randBook.title)}</strong> <button type="button" class="btn-secondary btn-sm" onclick="HelixApp.openBookDetails('${esc(randBook.id)}')">Open</button></span>` : ''}
        </div>
        ${buckets.becauseRead.length ? `<h4 class="id-subhead">Because You Read This</h4><div class="id-cards-grid">${buckets.becauseRead.map(renderCard).join('')}</div>` : ''}
        <h4 class="id-subhead">Discover New Authors</h4>
        <div class="id-cards-grid">${buckets.newAuthors.map(renderCard).join('')}</div>
        <h4 class="id-subhead">Quick Reads (&lt;= 200 pages)</h4>
        <div class="id-cards-grid">${buckets.quickReads.map(renderCard).join('')}</div>
        <h4 class="id-subhead">Hidden Gems</h4>
        <div class="id-cards-grid">${buckets.hiddenGems.map(renderCard).join('')}</div>
      `;
    } else {
      const signals = buildUserSignals(prefs);
      bodyHtml = `
        <div class="id-privacy-grid">
          <div class="editorial-card" style="padding:1rem;">
            <h4>Personalization &amp; Privacy Controls</h4>
            <label class="id-chk"><input type="checkbox" id="id-pers-chk" ${prefs.personalizationEnabled ? 'checked' : ''} /> Enable local personalized recommendations</label>
            <label style="display:block; margin-top:0.65rem; font-size:0.8rem;">Learning Goals (comma-separated)
              <input type="text" id="id-goals-inp" class="editorial-select" style="width:100%; margin-top:0.25rem;" value="${esc((prefs.learningGoals || []).join(', '))}" placeholder="e.g. Philosophy, Computer Science, Economics" />
            </label>
            <label style="display:block; margin-top:0.65rem; font-size:0.8rem;">Preferred Reading Difficulty
              <select id="id-diff-pref" class="editorial-select" style="width:100%; margin-top:0.25rem;">
                <option value="all" ${prefs.difficultyPref === 'all' ? 'selected' : ''}>Any Difficulty</option>
                <option value="accessible" ${prefs.difficultyPref === 'accessible' ? 'selected' : ''}>Accessible</option>
                <option value="moderate" ${prefs.difficultyPref === 'moderate' ? 'selected' : ''}>Moderate</option>
                <option value="challenging" ${prefs.difficultyPref === 'challenging' ? 'selected' : ''}>Challenging</option>
              </select>
            </label>
            <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.85rem;">
              <button type="button" class="btn-primary btn-sm" id="id-save-prefs-btn">Save Preferences</button>
              <button type="button" class="btn-secondary btn-sm" id="id-reset-prefs-btn">Reset Recommendation History</button>
            </div>
          </div>
          <div class="editorial-card" style="padding:1rem;">
            <h4>Active History Signals (${signals.seedBooks.length})</h4>
            <p style="font-size:0.76rem; opacity:0.78;">Remove any book from influencing future recommendations without deleting it from your library.</p>
            <div class="id-signal-list">
              ${signals.seedBooks.slice(0, 10).map((b) => `
                <div class="id-signal-row">
                  <span>${esc(b.title)}</span>
                  <button type="button" class="btn-secondary btn-sm" data-id-rm-sig="${esc(b.id)}">Remove Signal</button>
                </div>
              `).join('') || '<span style="font-size:0.78rem; opacity:0.75;">No reading signals recorded yet.</span>'}
            </div>
          </div>
        </div>
      `;
    }

    mount.innerHTML = `
      <div class="editorial-card id-studio-wrap" id="intelligent-discovery-section">
        <div class="id-header">
          <div>
            <div class="home-chapter-eyebrow">PHASE 12 · EXPLAINABLE DISCOVERY ENGINE</div>
            <h2 class="section-heading" style="margin:0;">Helix Intelligent Discovery</h2>
          </div>
          <div class="id-filters">
            <select id="id-avail-sel" class="editorial-select" aria-label="Availability filter">
              <option value="all" ${uiState.availFilter === 'all' ? 'selected' : ''}>All Availability</option>
              <option value="full_text" ${uiState.availFilter === 'full_text' ? 'selected' : ''}>Fully Readable Only</option>
            </select>
            <select id="id-lang-sel" class="editorial-select" aria-label="Recommendation language filter">
              <option value="all">All Languages</option>
              ${langs.map((l) => `<option value="${esc(l)}" ${uiState.langFilter === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            </select>
            <select id="id-genre-sel" class="editorial-select" aria-label="Recommendation genre filter">
              <option value="all">All Genres</option>
              ${genres.map((g) => `<option value="${esc(g)}" ${uiState.genreFilter === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
            </select>
            <select id="id-diff-sel" class="editorial-select" aria-label="Difficulty filter">
              <option value="all" ${uiState.diffFilter === 'all' ? 'selected' : ''}>All Levels</option>
              <option value="accessible" ${uiState.diffFilter === 'accessible' ? 'selected' : ''}>Accessible</option>
              <option value="moderate" ${uiState.diffFilter === 'moderate' ? 'selected' : ''}>Moderate</option>
              <option value="challenging" ${uiState.diffFilter === 'challenging' ? 'selected' : ''}>Challenging</option>
            </select>
          </div>
        </div>

        <nav class="id-tabs" role="tablist" aria-label="Intelligent Discovery Modes">
          <button type="button" class="id-tab-btn ${uiState.activeTab === 'for-you' ? 'active' : ''}" data-id-tab="for-you">✨ For You</button>
          <button type="button" class="id-tab-btn ${uiState.activeTab === 'moods' ? 'active' : ''}" data-id-tab="moods">🎭 Mood Discovery</button>
          <button type="button" class="id-tab-btn ${uiState.activeTab === 'pathways' ? 'active' : ''}" data-id-tab="pathways">🧭 Reading Pathways</button>
          <button type="button" class="id-tab-btn ${uiState.activeTab === 'explore' ? 'active' : ''}" data-id-tab="explore">💎 Explore &amp; Gems</button>
          <button type="button" class="id-tab-btn ${uiState.activeTab === 'privacy' ? 'active' : ''}" data-id-tab="privacy">🛡️ Preferences &amp; Privacy</button>
        </nav>

        <div class="id-body">${bodyHtml}</div>
      </div>
    `;

    wireEvents(mount);
  }

  function wireEvents(mount) {
    mount.querySelectorAll('[data-id-tab]').forEach((b) => {
      b.addEventListener('click', () => { uiState.activeTab = b.dataset.idTab; render(); });
    });
    mount.querySelectorAll('[data-id-mood]').forEach((b) => {
      b.addEventListener('click', () => { uiState.selectedMood = b.dataset.idMood; render(); });
    });
    mount.querySelectorAll('[data-id-pathway]').forEach((b) => {
      b.addEventListener('click', () => { uiState.selectedPathway = b.dataset.idPathway; render(); });
    });
    mount.querySelectorAll('[data-id-hide]').forEach((b) => {
      b.addEventListener('click', () => hideRecommendation(b.dataset.idHide));
    });
    mount.querySelectorAll('[data-id-rate]').forEach((b) => {
      b.addEventListener('click', () => rateBook(b.dataset.idRate, 5));
    });
    mount.querySelectorAll('[data-id-rm-sig]').forEach((b) => {
      b.addEventListener('click', () => removeSignal(b.dataset.idRmSig));
    });
    mount.querySelectorAll('[data-id-study]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (global.HelixReader) await global.HelixReader.openBook(b.dataset.idStudy);
        if (global.HelixStudyStudio) global.HelixStudyStudio.openModal('flashcards');
      });
    });

    document.getElementById('id-avail-sel')?.addEventListener('change', (e) => { uiState.availFilter = e.target.value; render(); });
    document.getElementById('id-lang-sel')?.addEventListener('change', (e) => { uiState.langFilter = e.target.value; render(); });
    document.getElementById('id-genre-sel')?.addEventListener('change', (e) => { uiState.genreFilter = e.target.value; render(); });
    document.getElementById('id-diff-sel')?.addEventListener('change', (e) => { uiState.diffFilter = e.target.value; render(); });
    document.getElementById('id-random-btn')?.addEventListener('click', () => { pickRandomDiscovery(); render(); });

    document.getElementById('id-save-prefs-btn')?.addEventListener('click', () => {
      const p = loadPrefs();
      p.personalizationEnabled = Boolean(document.getElementById('id-pers-chk')?.checked);
      p.learningGoals = String(document.getElementById('id-goals-inp')?.value || '').split(',').map((s) => s.trim()).filter(Boolean);
      p.difficultyPref = document.getElementById('id-diff-pref')?.value || 'all';
      savePrefs(p);
      render();
    });
    document.getElementById('id-reset-prefs-btn')?.addEventListener('click', resetPersonalization);
  }

  global.HelixIntelligentDiscovery = {
    MOODS,
    PATHWAYS,
    render,
    getPersonalizedRecommendations,
    getMoodRecommendations,
    getReadingPathway,
    getExploreBuckets,
    pickRandomDiscovery,
    hideRecommendation,
    removeSignal,
    rateBook,
    resetPersonalization,
    loadPrefs,
    savePrefs,
    getUiState: () => ({ ...uiState })
  };
})(window);
