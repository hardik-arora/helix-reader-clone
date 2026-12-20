/**
 * Helix Reader — Phase 5: Interactive Story Timelines
 * Extracts grounded, spoiler-free timelines from verified accessed passages,
 * supporting narrative and grounded chronological ordering, flashback/nonlinear
 * detection, explicit location & character tagging, bidirectional Character Universe
 * handoff, desktop horizontal / mobile vertical layouts, zoom, fullscreen, and
 * accessible text-list navigation.
 */
(function (global) {
  'use strict';

  const EVENT_CATEGORIES = {
    plot: { label: 'Plot & Action', color: '#34d399' },
    turning_point: { label: 'Turning Point', color: '#f59e0b' },
    decision: { label: 'Decision & Dialogue', color: '#38bdf8' },
    flashback: { label: 'Flashback / Memory', color: '#a78bfa' },
    historical: { label: 'Historical / Biographical', color: '#f472b6' },
    concept: { label: 'Concept & Discovery', color: '#2dd4bf' }
  };

  const CATEGORY_PATTERNS = [
    {
      key: 'flashback',
      re: /\b(years earlier|years ago|months earlier|long ago|long before|as a child|in (?:his|her|my|their) youth|had once|had previously|remembered when|recalled how|looking back|back in \d{3,4}|earlier that|before (?:he|she|they|i) arrived)\b/i
    },
    {
      key: 'historical',
      re: /\b(century|treaty|war|revolution|empire|king|queen|emperor|parliament|constitution|born in|died in|founded|crowned|elected|expedition|voyage|battle|declaration|independence|reign|coronation|philosopher|ancient)\b/i
    },
    {
      key: 'turning_point',
      re: /\b(suddenly|discovered|revealed|confessed|betrayed|escaped|collapsed|died|killed|murdered|awakened|transformed|vanished|arrested|rescued|arrived at|broke out|realized|secret)\b/i
    },
    {
      key: 'decision',
      re: /\b(decided|agreed|refused|promised|swore|proposed|declared|ordered|vowed|resolved|warned|demanded|accepted|rejected|forbade)\b/i
    },
    {
      key: 'concept',
      re: /\b(theory|experiment|evidence|observation|principle|hypothesis|species|law of|demonstrated|concluded|theorem|formula|method|analysis|evolution|gravity|system)\b/i
    }
  ];

  const ACTION_VERBS_RE = /\b(arrived|departed|left|entered|returned|met|visited|wrote|sent|received|found|discovered|revealed|confessed|escaped|fought|killed|died|born|married|decided|agreed|refused|promised|declared|built|created|traveled|sailed|marched|fell|rose|opened|closed|began|ended|took|gave|told|asked|warned|saved|lost|won|heard|saw|remembered|recalled)\b/i;

  const LOCATION_STOP = new Set([
    'chapter', 'book', 'part', 'section', 'letter', 'act', 'scene', 'god', 'lord', 'heaven',
    'providence', 'nature', 'truth', 'reason', 'sunday', 'monday', 'tuesday', 'wednesday',
    'thursday', 'friday', 'saturday', 'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december', 'mr', 'mrs', 'ms', 'dr',
    'miss', 'sir', 'lady', 'captain', 'professor', 'king', 'queen', 'prince', 'princess',
    'english', 'french', 'german', 'spanish', 'italian', 'russian', 'british', 'american',
    'the', 'this', 'that', 'these', 'those', 'his', 'her', 'their', 'our', 'your', 'my'
  ]);

  const MONTH_MAP = {
    january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
    july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
    jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
  };

  const uiState = {
    sortMode: 'narrative', // 'narrative' | 'chronological'
    viewMode: 'timeline', // 'timeline' | 'list'
    fullscreen: false,
    zoom: 1,
    charFilter: 'ALL',
    chapterFilter: 'ALL',
    locFilter: 'ALL',
    catFilter: 'ALL',
    searchQuery: '',
    expandedIds: new Set(),
    reducedMotion: false,
    timeline: null,
    lastCtx: null
  };

  function H() {
    if (global.HelixReadingCompanion && global.HelixReadingCompanion.helpers) {
      return global.HelixReadingCompanion.helpers;
    }
    return {
      escapeHtml: (s) => String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])),
      splitSentences: (t) => String(t || '').split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean)
    };
  }

  function checkReducedMotion() {
    try {
      if (document.documentElement.classList.contains('reduced-motion')) return true;
      return Boolean(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function extractTimeAnchors(text) {
    const str = String(text || '');
    // Explicit BC / BCE / AD / CE
    const bcMatch = str.match(/\b(\d{1,4})\s*(BC|BCE)\b/i);
    if (bcMatch) {
      const yr = -Math.abs(parseInt(bcMatch[1], 10));
      return { year: yr, month: 0, day: 0, dateLabel: `${bcMatch[1]} ${bcMatch[2].toUpperCase()}`, explicit: true };
    }
    // Month Day, Year or Month Year
    const monthYearRe = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(?:(\d{1,2}),?\s+)?(\d{4})\b/i;
    const my = str.match(monthYearRe);
    if (my) {
      const yr = parseInt(my[3], 10);
      const mo = MONTH_MAP[my[1].toLowerCase()] || 0;
      const dy = my[2] ? parseInt(my[2], 10) : 0;
      if (yr >= 500 && yr <= 2035) {
        return {
          year: yr,
          month: mo,
          day: dy,
          dateLabel: dy ? `${my[1]} ${dy}, ${yr}` : `${my[1]} ${yr}`,
          explicit: true
        };
      }
    }
    // Standalone plausible historical/narrative year
    const yearMatch = str.match(/\b(?:in|on|by|since|until|from|during|before|after|year)\s+(1[0-9]{3}|20[0-2][0-9])\b/i)
      || str.match(/\b(1[4-9][0-9]{2}|20[0-2][0-9])\b/);
    if (yearMatch) {
      const yr = parseInt(yearMatch[1], 10);
      if (yr >= 1000 && yr <= 2030) {
        return { year: yr, month: 0, day: 0, dateLabel: String(yr), explicit: true };
      }
    }
    // Relative flashback / age markers
    const ageMatch = str.match(/\b(?:at the age of|aged)\s+(\d{1,3})\b/i);
    if (ageMatch) {
      return { year: null, month: 0, day: 0, dateLabel: `Age ${ageMatch[1]}`, explicit: false, age: parseInt(ageMatch[1], 10) };
    }
    const relBack = str.match(/\b(\d+|two|three|four|five|six|seven|eight|nine|ten|twenty|many|several)\s+(years?|months?|weeks?|days?)\s+(?:earlier|ago|before|previously)\b/i);
    if (relBack) {
      return { year: null, month: 0, day: 0, dateLabel: `${relBack[1]} ${relBack[2]} earlier`, explicit: false, relativeOffset: -1 };
    }
    return { year: null, month: 0, day: 0, dateLabel: '', explicit: false };
  }

  function extractExplicitLocations(text, characterNamesSet) {
    const found = [];
    const seen = new Set();
    const re = /\b(?:in|at|to|from|near|across|through|into|toward|towards|outside|inside)\s+(?:the\s+)?([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)\b/g;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
      const loc = m[1].trim();
      const low = loc.toLowerCase();
      if (LOCATION_STOP.has(low)) continue;
      if (loc.split(/\s+/).some((tok) => LOCATION_STOP.has(tok.toLowerCase()))) continue;
      if (characterNamesSet && characterNamesSet.has(low)) continue;
      if (!seen.has(low)) {
        seen.add(low);
        found.push(loc);
      }
      if (found.length >= 3) break;
    }
    return found;
  }

  function matchCharactersInText(text, charNodes) {
    if (!Array.isArray(charNodes) || !charNodes.length) return [];
    const matched = [];
    const seen = new Set();
    const lowText = String(text || '').toLowerCase();
    for (const node of charNodes) {
      const names = [node.name, ...(Array.isArray(node.aliases) ? node.aliases : [])].filter(Boolean);
      let hit = false;
      for (const nm of names) {
        if (nm.length < 3) continue;
        const idx = lowText.indexOf(nm.toLowerCase());
        if (idx !== -1) {
          hit = true;
          break;
        }
      }
      if (hit && !seen.has(node.id)) {
        seen.add(node.id);
        matched.push(node.name);
      }
    }
    return matched.slice(0, 5);
  }

  function classifyEventCategory(text, timeAnchor, hasChars, bookGenre) {
    for (const pat of CATEGORY_PATTERNS) {
      if (pat.re.test(text)) return pat.key;
    }
    if (timeAnchor && timeAnchor.explicit && /history|biography|memoir|philosophy|science/i.test(String(bookGenre || ''))) {
      return 'historical';
    }
    if (/science|philosophy|economics|psychology|math|computer/i.test(String(bookGenre || ''))) {
      return 'concept';
    }
    return hasChars ? 'plot' : 'concept';
  }

  function shortenEventTitle(sentence) {
    const clean = String(sentence || '').replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').replace(/\s+/g, ' ').trim();
    if (clean.length <= 76) return clean;
    const cut = clean.slice(0, 74);
    const lastSpace = cut.lastIndexOf(' ');
    return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut) + '…';
  }

  function extractStoryTimeline(ctx) {
    const h = H();
    const book = (ctx && ctx.book) || { title: 'Current Book', genre: '' };
    const chapters = Array.isArray(ctx && ctx.chapters) ? ctx.chapters : [];

    // Collect only verified accessed paragraphs
    let totalAccessedParas = 0;
    chapters.forEach((c) => {
      totalAccessedParas += Array.isArray(c.accessedItems) ? c.accessedItems.length : 0;
    });

    if (!chapters.length || totalAccessedParas === 0) {
      return {
        status: 'unavailable',
        reason: 'No accessed passages are available yet. Read at least one passage to build your spoiler-free timeline.',
        bookTitle: book.title,
        events: [],
        chaptersCount: 0,
        visitedChaptersCount: 0,
        characters: [],
        locations: [],
        hasGroundedChronology: false,
        flashbackCount: 0
      };
    }

    // Reuse Phase 4 Character Universe character extraction if available
    let charNetwork = null;
    if (global.HelixCharacterUniverse && typeof global.HelixCharacterUniverse.extractCharacterNetwork === 'function') {
      try {
        charNetwork = global.HelixCharacterUniverse.extractCharacterNetwork(ctx);
      } catch (_) {}
    }
    const charNodes = (charNetwork && charNetwork.status === 'ok' && Array.isArray(charNetwork.nodes)) ? charNetwork.nodes : [];
    const charNamesSet = new Set();
    charNodes.forEach((n) => {
      charNamesSet.add(String(n.name || '').toLowerCase());
      (n.aliases || []).forEach((a) => charNamesSet.add(String(a || '').toLowerCase()));
    });

    const rawCandidates = [];
    const visitedChNumbers = new Set();

    for (const ch of chapters) {
      const items = Array.isArray(ch.accessedItems) ? ch.accessedItems : [];
      if (!items.length) continue;
      const chNum = Number(ch.chapterNumber || (Number(ch.chapterIdx || 0) + 1));
      visitedChNumbers.add(chNum);

      const chCandidates = [];
      for (const item of items) {
        const sentences = h.splitSentences(item.text || '');
        for (const sent of sentences) {
          const s = String(sent || '').trim();
          if (s.length < 30 || s.length > 1200) continue;
          const timeAnchor = extractTimeAnchors(s);
          const chars = matchCharactersInText(s, charNodes);
          const locs = extractExplicitLocations(s, charNamesSet);
          const cat = classifyEventCategory(s, timeAnchor, chars.length > 0, book.genre);

          let score = 0;
          if (ACTION_VERBS_RE.test(s)) score += 3;
          if (chars.length > 0) score += 2 + Math.min(2, chars.length);
          if (timeAnchor.explicit) score += 3.5;
          if (timeAnchor.relativeOffset || cat === 'flashback') score += 2.5;
          if (locs.length > 0) score += 1.5;
          if (cat === 'turning_point' || cat === 'decision' || cat === 'historical') score += 2;
          if (s.length >= 55 && s.length <= 360) score += 1;
          // Penalize pure conversational filler without plot cues
          if (/^["“]/.test(s) && !ACTION_VERBS_RE.test(s) && !timeAnchor.explicit && chars.length === 0) score -= 2;

          if (score >= 2.5) {
            chCandidates.push({
              score,
              sentence: s,
              paraIdx: item.paraIdx,
              paraNumber: item.paraNumber || (Number(item.paraIdx || 0) + 1),
              chapterIdx: ch.chapterIdx,
              chapterNumber: chNum,
              chapterTitle: ch.title || `Chapter ${chNum}`,
              timeAnchor,
              chars,
              locs,
              cat
            });
          }
        }
      }

      // Pick top distinct events per chapter while preserving narrative order
      chCandidates.sort((a, b) => b.score - a.score);
      const picked = [];
      const usedPara = new Set();
      const maxPerChapter = items.length > 18 ? 4 : 3;
      for (const cand of chCandidates) {
        if (picked.length >= maxPerChapter) break;
        if (usedPara.has(cand.paraIdx) && chCandidates.length > maxPerChapter) continue;
        usedPara.add(cand.paraIdx);
        picked.push(cand);
      }
      picked.sort((a, b) => a.paraIdx - b.paraIdx);
      rawCandidates.push(...picked);
    }

    // Fallback: if accessed text had philosophical/scientific/short sentences, extract grounded contextual milestones
    if (rawCandidates.length < 2) {
      const seenKeys = new Set(rawCandidates.map((r) => `${r.chapterIdx}:${r.paraIdx}`));
      for (const ch of chapters) {
        const items = Array.isArray(ch.accessedItems) ? ch.accessedItems : [];
        const chNum = Number(ch.chapterNumber || (Number(ch.chapterIdx || 0) + 1));
        let addedForCh = 0;
        for (const item of items) {
          if (addedForCh >= 2) break;
          if (seenKeys.has(`${ch.chapterIdx}:${item.paraIdx}`)) continue;
          const sentences = h.splitSentences(item.text || '');
          const first = sentences.find((s) => s.length >= 22 && s.length <= 1200);
          if (first) {
            const timeAnchor = extractTimeAnchors(first);
            const chars = matchCharactersInText(first, charNodes);
            const locs = extractExplicitLocations(first, charNamesSet);
            rawCandidates.push({
              score: 2,
              sentence: first,
              paraIdx: item.paraIdx,
              paraNumber: item.paraNumber || (Number(item.paraIdx || 0) + 1),
              chapterIdx: ch.chapterIdx,
              chapterNumber: chNum,
              chapterTitle: ch.title || `Chapter ${chNum}`,
              timeAnchor,
              chars,
              locs,
              cat: classifyEventCategory(first, timeAnchor, chars.length > 0, book.genre)
            });
            seenKeys.add(`${ch.chapterIdx}:${item.paraIdx}`);
            addedForCh += 1;
          }
        }
      }
    }

    if (rawCandidates.length < 2) {
      return {
        status: 'unavailable',
        reason: 'Insufficient event-bearing prose in your accessed passages to construct a meaningful timeline.',
        bookTitle: book.title,
        events: [],
        chaptersCount: chapters.length,
        visitedChaptersCount: visitedChNumbers.size,
        characters: [],
        locations: [],
        hasGroundedChronology: false,
        flashbackCount: 0
      };
    }

    // Cap total events for readability while keeping coverage across chapters
    const capped = rawCandidates.slice(0, 56);

    // Establish baseline explicit year per narrative window to flag nonlinear/flashback jumps
    const explicitYears = capped.map((e) => e.timeAnchor.year).filter((y) => y !== null);
    let maxSeenYear = null;
    let flashbackCount = 0;

    const events = capped.map((ev, idx) => {
      let isFlashback = ev.cat === 'flashback' || Boolean(ev.timeAnchor.relativeOffset);
      if (ev.timeAnchor.year !== null) {
        if (maxSeenYear !== null && ev.timeAnchor.year < maxSeenYear - 1) {
          isFlashback = true;
        }
        if (maxSeenYear === null || ev.timeAnchor.year > maxSeenYear) {
          maxSeenYear = ev.timeAnchor.year;
        }
      }
      if (isFlashback) flashbackCount += 1;

      const confirmed = ev.score >= 4.5 || ev.timeAnchor.explicit || (ev.chars.length > 0 && ACTION_VERBS_RE.test(ev.sentence));
      const catInfo = EVENT_CATEGORIES[ev.cat] || EVENT_CATEGORIES.plot;

      return {
        id: `ev-${ev.chapterIdx}-${ev.paraIdx}-${idx}`,
        narrativeOrder: idx + 1,
        title: shortenEventTitle(ev.sentence),
        description: ev.sentence,
        chapterIdx: ev.chapterIdx,
        chapterNumber: ev.chapterNumber,
        chapterTitle: ev.chapterTitle,
        paraIdx: ev.paraIdx,
        paraNumber: ev.paraNumber,
        category: ev.cat,
        categoryLabel: catInfo.label,
        categoryColor: catInfo.color,
        characters: ev.chars,
        locations: ev.locs,
        dateLabel: ev.timeAnchor.dateLabel || '',
        year: ev.timeAnchor.year,
        month: ev.timeAnchor.month || 0,
        day: ev.timeAnchor.day || 0,
        hasExplicitDate: Boolean(ev.timeAnchor.explicit),
        isFlashback,
        temporalBadge: isFlashback
          ? (ev.timeAnchor.dateLabel ? `Flashback (${ev.timeAnchor.dateLabel})` : 'Flashback / Nonlinear')
          : (ev.timeAnchor.dateLabel || `Ch. ${ev.chapterNumber} · ¶${ev.paraNumber}`),
        confidence: confirmed ? 'confirmed' : 'uncertain',
        confidenceLabel: confirmed ? 'Confirmed (Text-Grounded)' : 'Inferred / Contextual'
      };
    });

    const allChars = Array.from(new Set(events.flatMap((e) => e.characters))).sort();
    const allLocs = Array.from(new Set(events.flatMap((e) => e.locations))).sort();
    const hasGroundedChronology = explicitYears.length >= 2 || flashbackCount > 0;

    return {
      status: 'ok',
      bookTitle: book.title,
      genre: book.genre || '',
      events,
      chaptersCount: chapters.length,
      visitedChaptersCount: visitedChNumbers.size,
      characters: allChars,
      locations: allLocs,
      hasGroundedChronology,
      explicitDatedCount: explicitYears.length,
      flashbackCount,
      skippedCount: Array.isArray(ctx && ctx.skippedChapters) ? ctx.skippedChapters.length : 0
    };
  }

  function getOrderedAndFilteredEvents(timeline) {
    if (!timeline || timeline.status !== 'ok') return [];
    let list = timeline.events.slice();

    if (uiState.charFilter !== 'ALL') {
      list = list.filter((e) => e.characters.includes(uiState.charFilter));
    }
    if (uiState.chapterFilter !== 'ALL') {
      const chNum = Number(uiState.chapterFilter);
      list = list.filter((e) => e.chapterNumber === chNum);
    }
    if (uiState.locFilter !== 'ALL') {
      list = list.filter((e) => e.locations.includes(uiState.locFilter));
    }
    if (uiState.catFilter !== 'ALL') {
      list = list.filter((e) => e.category === uiState.catFilter);
    }
    if (uiState.searchQuery.trim()) {
      const q = uiState.searchQuery.trim().toLowerCase();
      list = list.filter((e) =>
        e.title.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.characters.some((c) => c.toLowerCase().includes(q)) ||
        e.locations.some((l) => l.toLowerCase().includes(q)) ||
        e.dateLabel.toLowerCase().includes(q)
      );
    }

    if (uiState.sortMode === 'chronological') {
      const dated = list.filter((e) => e.year !== null);
      const undatedFlashbacks = list.filter((e) => e.year === null && e.isFlashback);
      const undatedRegular = list.filter((e) => e.year === null && !e.isFlashback);

      if (dated.length >= 2) {
        dated.sort((a, b) => (a.year - b.year) || (a.month - b.month) || (a.day - b.day) || (a.narrativeOrder - b.narrativeOrder));
        // Place undated flashbacks ahead of undated regular events when chronology is requested
        return [...dated, ...undatedFlashbacks, ...undatedRegular];
      }
      if (undatedFlashbacks.length > 0) {
        return [...undatedFlashbacks, ...undatedRegular];
      }
    }

    return list.sort((a, b) => a.narrativeOrder - b.narrativeOrder);
  }

  function buildEventCardHtml(ev, idx, isCompact) {
    const h = H();
    const expanded = uiState.expandedIds.has(ev.id);
    const cardScaleStyle = (!isCompact && uiState.viewMode === 'timeline')
      ? `style="--st-cat-color:${ev.categoryColor};"`
      : `style="--st-cat-color:${ev.categoryColor};"`;

    return `
      <article class="st-event-card ${expanded ? 'is-expanded' : ''} ${ev.isFlashback ? 'is-flashback' : ''}" data-ev-id="${h.escapeHtml(ev.id)}" ${cardScaleStyle}>
        <div class="st-card-node-dot" aria-hidden="true"><span>${idx + 1}</span></div>
        <div class="st-card-top">
          <div class="st-card-badges">
            <span class="st-cat-pill" style="color:${ev.categoryColor}; border-color:${ev.categoryColor}66; background:${ev.categoryColor}18;">${h.escapeHtml(ev.categoryLabel)}</span>
            <span class="st-time-pill ${ev.isFlashback ? 'is-flashback' : ''}">${h.escapeHtml(ev.temporalBadge)}</span>
          </div>
          <span class="st-conf-pill ${ev.confidence === 'confirmed' ? 'is-confirmed' : 'is-uncertain'}" title="${h.escapeHtml(ev.confidenceLabel)}">
            ${ev.confidence === 'confirmed' ? 'Confirmed' : 'Inferred'}
          </span>
        </div>

        <h4 class="st-card-title">${h.escapeHtml(ev.title)}</h4>
        <div class="st-card-meta-line">
          <span>Ch. ${ev.chapterNumber} · ${h.escapeHtml(ev.chapterTitle)}</span>
          <span>Order #${ev.narrativeOrder}</span>
        </div>

        ${ev.characters.length ? `
          <div class="st-chip-row">
            ${ev.characters.map((c) => `
              <button type="button" class="st-char-chip" data-char-open="${h.escapeHtml(c)}" title="Inspect ${h.escapeHtml(c)} in Character Universe">
                👤 ${h.escapeHtml(c)}
              </button>
            `).join('')}
          </div>
        ` : ''}

        ${ev.locations.length ? `
          <div class="st-chip-row">
            ${ev.locations.map((loc) => `<span class="st-loc-chip">📍 ${h.escapeHtml(loc)}</span>`).join('')}
          </div>
        ` : ''}

        ${expanded ? `
          <div class="st-card-detail">
            <p class="st-card-quote">"${h.escapeHtml(ev.description)}"</p>
            <div class="st-detail-actions">
              <button type="button" class="companion-cite-btn st-jump-cite" data-ch="${ev.chapterIdx}" data-para="${ev.paraIdx}">
                Jump to Ch. ${ev.chapterNumber} · ¶${ev.paraNumber} →
              </button>
              <span class="st-conf-note">${h.escapeHtml(ev.confidenceLabel)}</span>
            </div>
          </div>
        ` : ''}

        <div class="st-card-footer">
          <button type="button" class="st-expand-btn" data-toggle-ev="${h.escapeHtml(ev.id)}" aria-expanded="${expanded ? 'true' : 'false'}">
            ${expanded ? 'Hide Passage ▲' : 'Details & Passage ▼'}
          </button>
          <button type="button" class="companion-cite-btn st-jump-cite" data-ch="${ev.chapterIdx}" data-para="${ev.paraIdx}">
            Ch. ${ev.chapterNumber} · ¶${ev.paraNumber}
          </button>
        </div>
      </article>
    `;
  }

  function renderTimeline(container, ctx, opts = {}) {
    if (!container) return;
    const h = H();
    uiState.reducedMotion = checkReducedMotion();
    uiState.lastCtx = ctx;
    const isCompact = Boolean(opts.compact);

    const timeline = extractStoryTimeline(ctx);
    uiState.timeline = timeline;

    if (timeline.status !== 'ok') {
      container.innerHTML = `
        <div class="st-unavailable-card" id="st-workspace">
          <div class="st-unavailable-icon">🕰️</div>
          <h4>Story Timeline Unavailable</h4>
          <p>${h.escapeHtml(timeline.reason)}</p>
          <div class="st-honesty-note">Spoiler protection active: only verified accessed passages are processed.</div>
        </div>
      `;
      return;
    }

    const filteredEvents = getOrderedAndFilteredEvents(timeline);
    const chapterNums = Array.from(new Set(timeline.events.map((e) => e.chapterNumber))).sort((a, b) => a - b);
    const scopeText = timeline.skippedCount > 0
      ? `Accessed Ch. ${chapterNums.join(', ')} · ${timeline.skippedCount} skipped chapter(s) excluded`
      : `Grounded in ${timeline.visitedChaptersCount} visited chapter(s)`;

    const chronoNote = uiState.sortMode === 'chronological'
      ? (timeline.hasGroundedChronology
        ? `Chronological order active (${timeline.explicitDatedCount} dated, ${timeline.flashbackCount} flashback/nonlinear cues; undated events follow narrative order without fabricated dates).`
        : 'No explicit dates or flashbacks found in accessed passages — displaying verified narrative order without fabricating dates.')
      : 'Narrative reading order active (chapter & paragraph sequence).';

    const zoomStyle = (!isCompact && uiState.viewMode === 'timeline')
      ? `style="--st-card-width:${Math.round(300 * uiState.zoom)}px;"`
      : '';

    container.innerHTML = `
      <div class="st-workspace ${isCompact ? 'is-compact' : ''} ${uiState.reducedMotion ? 'is-reduced-motion' : ''}" id="st-workspace">
        <div class="st-header-bar">
          <div>
            <div class="st-title-row">
              <h3>${h.escapeHtml(timeline.bookTitle)}</h3>
              <span class="st-badge-pill">${timeline.events.length} events · ${timeline.flashbackCount} flashbacks</span>
            </div>
            <div class="st-scope-sub">${h.escapeHtml(scopeText)} · ${h.escapeHtml(chronoNote)}</div>
          </div>
          <div class="st-head-actions">
            <button type="button" class="btn-secondary btn-sm" id="st-view-toggle-btn" aria-pressed="${uiState.viewMode === 'list' ? 'true' : 'false'}">
              ${uiState.viewMode === 'timeline' ? '☰ Accessible List' : '🕰️ Visual Timeline'}
            </button>
            ${!isCompact ? `
              <button type="button" class="btn-secondary btn-sm" id="st-fullscreen-btn" aria-pressed="${uiState.fullscreen ? 'true' : 'false'}">
                ${uiState.fullscreen ? 'Exit Fullscreen' : '⛶ Fullscreen'}
              </button>
            ` : ''}
          </div>
        </div>

        <div class="st-toolbar">
          <div class="st-sort-group" role="group" aria-label="Timeline ordering">
            <button type="button" id="st-sort-narrative" class="st-pill-btn ${uiState.sortMode === 'narrative' ? 'active' : ''}">Reading Order</button>
            <button type="button" id="st-sort-chrono" class="st-pill-btn ${uiState.sortMode === 'chronological' ? 'active' : ''}">Chronological</button>
          </div>

          <input type="search" id="st-search-input" class="st-search-input" value="${h.escapeHtml(uiState.searchQuery)}" placeholder="Search events, characters, places, years..." aria-label="Filter timeline events" />

          <select id="st-char-filter" class="st-select" aria-label="Filter by character">
            <option value="ALL">All Characters (${timeline.characters.length})</option>
            ${timeline.characters.map((c) => `<option value="${h.escapeHtml(c)}" ${uiState.charFilter === c ? 'selected' : ''}>${h.escapeHtml(c)}</option>`).join('')}
          </select>

          <select id="st-chapter-filter" class="st-select" aria-label="Filter by chapter">
            <option value="ALL">All Chapters</option>
            ${chapterNums.map((n) => `<option value="${n}" ${String(uiState.chapterFilter) === String(n) ? 'selected' : ''}>Chapter ${n}</option>`).join('')}
          </select>

          <select id="st-loc-filter" class="st-select" aria-label="Filter by location">
            <option value="ALL">All Locations (${timeline.locations.length})</option>
            ${timeline.locations.map((l) => `<option value="${h.escapeHtml(l)}" ${uiState.locFilter === l ? 'selected' : ''}>${h.escapeHtml(l)}</option>`).join('')}
          </select>
        </div>

        <div class="st-cat-bar">
          <button type="button" class="st-cat-filter ${uiState.catFilter === 'ALL' ? 'active' : ''}" data-st-cat="ALL">All Categories</button>
          ${Object.entries(EVENT_CATEGORIES).map(([k, info]) => `
            <button type="button" class="st-cat-filter ${uiState.catFilter === k ? 'active' : ''}" data-st-cat="${k}">
              <i style="background:${info.color};"></i>${h.escapeHtml(info.label)}
            </button>
          `).join('')}
        </div>

        ${uiState.viewMode === 'timeline' ? `
          <div class="st-track-shell">
            <div class="st-track-controls">
              <div class="st-scroll-arrows">
                <button type="button" id="st-scroll-prev-btn" aria-label="Scroll timeline left">← Prev</button>
                <button type="button" id="st-scroll-next-btn" aria-label="Scroll timeline right">Next →</button>
              </div>
              <div class="st-zoom-hud">
                <button type="button" id="st-zoom-out-btn" aria-label="Zoom out timeline">−</button>
                <span>${Math.round(uiState.zoom * 100)}%</span>
                <button type="button" id="st-zoom-in-btn" aria-label="Zoom in timeline">+</button>
                <button type="button" id="st-zoom-reset-btn" aria-label="Reset timeline zoom">Reset</button>
              </div>
            </div>
            <div class="st-track ${isCompact ? 'st-track-vertical' : 'st-track-horizontal'}" id="st-timeline-track" ${zoomStyle}>
              ${filteredEvents.length
                ? filteredEvents.map((ev, i) => buildEventCardHtml(ev, i, isCompact)).join('')
                : '<div class="st-empty-filter">No timeline events match your active filters.</div>'}
            </div>
          </div>
        ` : `
          <div class="st-accessible-list" id="st-accessible-list" role="list" aria-label="Accessible Story Timeline Events">
            ${filteredEvents.length
              ? filteredEvents.map((ev, i) => `
                <div class="st-list-row" role="listitem" tabindex="0" data-ev-row="${h.escapeHtml(ev.id)}">
                  <div class="st-list-row-head">
                    <span class="st-list-idx">#${i + 1}</span>
                    <strong>${h.escapeHtml(ev.title)}</strong>
                    <span class="st-time-pill ${ev.isFlashback ? 'is-flashback' : ''}">${h.escapeHtml(ev.temporalBadge)}</span>
                    <button type="button" class="companion-cite-btn st-jump-cite" data-ch="${ev.chapterIdx}" data-para="${ev.paraIdx}">Ch. ${ev.chapterNumber} · ¶${ev.paraNumber}</button>
                  </div>
                  <p class="st-list-desc">${h.escapeHtml(ev.description)}</p>
                  <div class="st-list-meta">
                    <span>${h.escapeHtml(ev.categoryLabel)}</span>
                    <span>${h.escapeHtml(ev.confidenceLabel)}</span>
                    ${ev.characters.length ? `<span>Characters: ${ev.characters.map((c) => `<button type="button" class="st-char-chip" data-char-open="${h.escapeHtml(c)}">${h.escapeHtml(c)}</button>`).join(' ')}</span>` : ''}
                    ${ev.locations.length ? `<span>Locations: ${h.escapeHtml(ev.locations.join(', '))}</span>` : ''}
                  </div>
                </div>
              `).join('')
              : '<div class="st-empty-filter">No timeline events match your active filters.</div>'}
          </div>
        `}

        <div class="st-honesty-note">
          Grounded strictly in verified accessed passages · Dates shown only when explicitly stated in text · Spoiler protection active${uiState.reducedMotion ? ' · Reduced motion active' : ''}.
        </div>
      </div>
    `;

    wireTimelineInteractions(container, ctx, opts);
  }

  function wireTimelineInteractions(container, ctx, opts) {
    const viewBtn = document.getElementById('st-view-toggle-btn');
    if (viewBtn) {
      viewBtn.addEventListener('click', () => {
        uiState.viewMode = uiState.viewMode === 'timeline' ? 'list' : 'timeline';
        renderTimeline(container, ctx, opts);
      });
    }

    const fsBtn = document.getElementById('st-fullscreen-btn');
    if (fsBtn) {
      fsBtn.addEventListener('click', () => {
        uiState.fullscreen = !uiState.fullscreen;
        const modal = document.getElementById('story-timeline-modal');
        if (modal) modal.classList.toggle('is-st-fullscreen', uiState.fullscreen);
        renderTimeline(container, ctx, opts);
      });
    }

    const sortNarr = document.getElementById('st-sort-narrative');
    const sortChrono = document.getElementById('st-sort-chrono');
    if (sortNarr) {
      sortNarr.addEventListener('click', () => {
        uiState.sortMode = 'narrative';
        renderTimeline(container, ctx, opts);
      });
    }
    if (sortChrono) {
      sortChrono.addEventListener('click', () => {
        uiState.sortMode = 'chronological';
        renderTimeline(container, ctx, opts);
      });
    }

    const searchInp = document.getElementById('st-search-input');
    if (searchInp) {
      searchInp.addEventListener('input', () => {
        uiState.searchQuery = searchInp.value;
        const pos = searchInp.selectionStart || searchInp.value.length;
        renderTimeline(container, ctx, opts);
        const nextInp = document.getElementById('st-search-input');
        if (nextInp) {
          nextInp.focus();
          try { nextInp.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    const charSel = document.getElementById('st-char-filter');
    if (charSel) {
      charSel.addEventListener('change', () => {
        uiState.charFilter = charSel.value;
        renderTimeline(container, ctx, opts);
      });
    }

    const chSel = document.getElementById('st-chapter-filter');
    if (chSel) {
      chSel.addEventListener('change', () => {
        uiState.chapterFilter = chSel.value;
        renderTimeline(container, ctx, opts);
      });
    }

    const locSel = document.getElementById('st-loc-filter');
    if (locSel) {
      locSel.addEventListener('change', () => {
        uiState.locFilter = locSel.value;
        renderTimeline(container, ctx, opts);
      });
    }

    container.querySelectorAll('[data-st-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.catFilter = btn.dataset.stCat || 'ALL';
        renderTimeline(container, ctx, opts);
      });
    });

    container.querySelectorAll('[data-toggle-ev]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.toggleEv;
        if (uiState.expandedIds.has(id)) uiState.expandedIds.delete(id);
        else uiState.expandedIds.add(id);
        renderTimeline(container, ctx, opts);
      });
    });

    container.querySelectorAll('.st-jump-cite').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chIdx = Number(btn.dataset.ch);
        const paraIdx = Number(btn.dataset.para);
        closeModal();
        if (global.HelixReader && typeof global.HelixReader.jumpToCitation === 'function') {
          global.HelixReader.jumpToCitation(chIdx, paraIdx);
        }
      });
    });

    container.querySelectorAll('[data-char-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const charName = btn.dataset.charOpen;
        closeModal();
        if (global.HelixCharacterUniverse && typeof global.HelixCharacterUniverse.openModal === 'function') {
          global.HelixCharacterUniverse.openModal(ctx, { selectedName: charName });
        }
      });
    });

    const track = document.getElementById('st-timeline-track');
    const prevBtn = document.getElementById('st-scroll-prev-btn');
    const nextBtn = document.getElementById('st-scroll-next-btn');
    if (track && prevBtn) {
      prevBtn.addEventListener('click', () => {
        track.scrollBy({ left: -340, behavior: uiState.reducedMotion ? 'auto' : 'smooth' });
      });
    }
    if (track && nextBtn) {
      nextBtn.addEventListener('click', () => {
        track.scrollBy({ left: 340, behavior: uiState.reducedMotion ? 'auto' : 'smooth' });
      });
    }

    const zIn = document.getElementById('st-zoom-in-btn');
    const zOut = document.getElementById('st-zoom-out-btn');
    const zReset = document.getElementById('st-zoom-reset-btn');
    if (zIn) zIn.addEventListener('click', () => { uiState.zoom = Math.min(1.4, Number((uiState.zoom + 0.15).toFixed(2))); renderTimeline(container, ctx, opts); });
    if (zOut) zOut.addEventListener('click', () => { uiState.zoom = Math.max(0.75, Number((uiState.zoom - 0.15).toFixed(2))); renderTimeline(container, ctx, opts); });
    if (zReset) zReset.addEventListener('click', () => {
      syncReducedMotionState();
      uiState.zoom = 1;
      renderTimeline(container, ctx, opts);
    });
  }

  function syncReducedMotionState() {
    uiState.reducedMotion = checkReducedMotion();
    const note = document.querySelector('#st-workspace .st-honesty-note');
    if (note) {
      const trimmed = note.textContent.trim();
      if (uiState.reducedMotion && !trimmed.includes('Reduced motion active')) {
        note.textContent = trimmed.replace(/\.$/, '') + ' · Reduced motion active.';
      } else if (!uiState.reducedMotion && trimmed.includes(' · Reduced motion active.')) {
        note.textContent = trimmed.replace(' · Reduced motion active.', '.');
      }
    }
  }

  function openModal(ctx, opts = {}) {
    const modal = document.getElementById('story-timeline-modal');
    const body = document.getElementById('story-timeline-modal-body');
    if (!modal || !body) return;
    const drawerMount = document.getElementById('reader-timeline-mount');
    if (drawerMount) drawerMount.innerHTML = '';
    if (opts && opts.charFilter) uiState.charFilter = opts.charFilter;
    else if (!opts.preserveFilters) uiState.charFilter = 'ALL';
    const liveCtx = ctx || (global.HelixReader && typeof global.HelixReader.getRecapContext === 'function' ? global.HelixReader.getRecapContext() : {});
    modal.classList.add('show');
    renderTimeline(body, liveCtx, { compact: false });
  }

  function closeModal() {
    const modal = document.getElementById('story-timeline-modal');
    const body = document.getElementById('story-timeline-modal-body');
    if (modal) modal.classList.remove('show', 'is-st-fullscreen');
    if (body) body.innerHTML = '';
    uiState.fullscreen = false;
  }

  try {
    const rmQuery = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)');
    if (rmQuery && typeof rmQuery.addEventListener === 'function') {
      rmQuery.addEventListener('change', syncReducedMotionState);
    }
  } catch (_) {}

  global.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const m = document.getElementById('story-timeline-modal');
      if (m && m.classList.contains('show')) closeModal();
    }
  });

  global.HelixStoryTimeline = {
    EVENT_CATEGORIES,
    extractStoryTimeline,
    renderTimeline,
    openModal,
    closeModal,
    resetFilters: () => {
      uiState.sortMode = 'narrative';
      uiState.viewMode = 'timeline';
      uiState.zoom = 1;
      uiState.charFilter = 'ALL';
      uiState.chapterFilter = 'ALL';
      uiState.locFilter = 'ALL';
      uiState.catFilter = 'ALL';
      uiState.searchQuery = '';
      uiState.expandedIds.clear();
    }
  };
})(window);
