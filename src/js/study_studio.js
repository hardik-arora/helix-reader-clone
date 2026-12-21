/**
 * Helix Reader — Phase 10: Helix AI Study Studio
 * Intelligent Flashcards (SM-2 Spaced Repetition), Adaptive Quiz & Mock Exams,
 * Interactive Knowledge Maps, Smart Study Notes & Learning Analytics.
 * Reuses Phase 2 (HelixReadingCompanion.helpers), Phase 3 (accessedItems spoiler lock),
 * and Phase 6 (HelixTranslator) without duplicating AI or telemetry pipelines.
 */
(function (global) {
  'use strict';

  const STORE_PREFIX = 'helix_v3_study_studio_v1';

  function getStoreKey() {
    const fbUid = global.HelixFirebase && typeof global.HelixFirebase.getStatus === 'function'
      ? global.HelixFirebase.getStatus().uid
      : '';
    const appUser = global.HelixApp && global.HelixApp.currentUser;
    const rawId = fbUid || appUser?.uid || appUser?.id || appUser?.email || 'guest';
    const safeId = String(rawId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'guest';
    return `${STORE_PREFIX}_${safeId}`;
  }

  const uiState = {
    open: false,
    activeTab: 'flashcards', // 'flashcards' | 'quiz' | 'map' | 'notes' | 'analytics'
    engineMode: 'local', // 'local' | 'chrome_ai' | 'gemini_byok'
    targetLang: 'en',
    // Flashcard session state
    fcDeckId: 'all',
    fcIndex: 0,
    fcFlipped: false,
    fcShuffled: false,
    fcDueOnly: false,
    fcEditingId: null,
    // Quiz state
    quizActive: null, // { questions, answers, submitted, timed, secondsLeft, timerHandle, difficulty, types }
    quizConfig: {
      count: 5,
      difficulty: 'adaptive', // 'adaptive' | 'easy' | 'medium' | 'hard'
      type: 'mixed', // 'mixed' | 'mcq' | 'tf' | 'cloze' | 'short' | 'conceptual' | 'comprehension' | 'numerical'
      chapterScope: 'accessed', // 'accessed' | 'current'
      timed: false
    },
    // Knowledge map state
    mapSelectedNodeId: null,
    mapExpandedIds: {},
    mapZoom: 1,
    // Notes state
    noteCategory: 'summary', // 'summary' | 'revision' | 'definition' | 'formula' | 'concept' | 'personal'
    lastNotice: ''
  };

  function H() {
    if (global.HelixReadingCompanion && global.HelixReadingCompanion.helpers) {
      return global.HelixReadingCompanion.helpers;
    }
    return {
      escapeHtml: (s) => String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])),
      splitSentences: (t) => String(t || '').split(/(?<=[.!?])\s+/).filter(Boolean),
      hasConsentForExternal: () => true,
      sanitizeKeyLeak: (s) => String(s || '')
    };
  }

  function loadStore() {
    const empty = {
      flashcards: {}, // bookId -> []
      decks: {}, // bookId -> [{ id, name }]
      notes: {}, // bookId -> []
      stats: {
        dailyGoal: 15,
        todayDate: new Date().toISOString().slice(0, 10),
        todayCount: 0,
        streakDays: 0,
        lastStudyDate: '',
        totalAnswered: 0,
        totalCorrect: 0,
        topicMastery: {}, // key -> { label, correct, total, bookId, chIdx }
        incorrectPool: [], // [{ id, bookId, chIdx, paraIdx, prompt, options, answer, explanation, type }]
        sessions: [] // [{ ts, bookId, mode, score, total, durationSec }]
      }
    };
    try {
      const raw = global.HelixStorage?.safeStore?.getItem(getStoreKey());
      if (!raw) return empty;
      const parsed = JSON.parse(raw);
      return {
        flashcards: parsed.flashcards || {},
        decks: parsed.decks || {},
        notes: parsed.notes || {},
        stats: { ...empty.stats, ...(parsed.stats || {}) }
      };
    } catch (_) {
      return empty;
    }
  }

  function saveStore(data) {
    try {
      global.HelixStorage?.safeStore?.setItem(getStoreKey(), JSON.stringify(data));
    } catch (_) {}
  }

  function recordStudyActivity(data, correctDelta, totalDelta) {
    const today = new Date().toISOString().slice(0, 10);
    const st = data.stats;
    if (st.todayDate !== today) {
      st.todayDate = today;
      st.todayCount = 0;
    }
    st.todayCount += totalDelta;
    st.totalAnswered += totalDelta;
    st.totalCorrect += correctDelta;

    if (st.lastStudyDate !== today) {
      if (st.lastStudyDate) {
        const prev = Date.parse(st.lastStudyDate);
        const cur = Date.parse(today);
        const diffDays = Math.round((cur - prev) / 86400000);
        st.streakDays = diffDays === 1 ? (st.streakDays || 0) + 1 : 1;
      } else {
        st.streakDays = 1;
      }
      st.lastStudyDate = today;
    }
  }

  function getStudyContext() {
    if (!global.HelixReader || typeof global.HelixReader.getRecapContext !== 'function') {
      return null;
    }
    return global.HelixReader.getRecapContext();
  }

  function getChapterIdx(ctx) {
    if (typeof ctx?.currentChapterIdx === 'number') return ctx.currentChapterIdx;
    if (typeof ctx?.activeChapterIdx === 'number') return ctx.activeChapterIdx;
    if (global.HelixReader && typeof global.HelixReader.getAudiobookState === 'function') {
      const ab = global.HelixReader.getAudiobookState();
      if (typeof ab?.chapterIdx === 'number') return ab.chapterIdx;
    }
    return 0;
  }

  function isContextFullText(ctx) {
    if (!ctx || !ctx.book) return false;
    if (typeof ctx.isFullText === 'boolean') return ctx.isFullText;
    if (global.HelixReader && typeof global.HelixReader.getAudiobookState === 'function') {
      const ab = global.HelixReader.getAudiobookState();
      if (ab && typeof ab.isFullText === 'boolean') return ab.isFullText;
    }
    return Array.isArray(ctx.accessedItems) && ctx.accessedItems.length > 0;
  }

  function getAccessedPassages(ctx, scope = 'accessed') {
    if (!isContextFullText(ctx)) return [];
    let items = [];
    if (Array.isArray(ctx.accessedItems)) {
      items = ctx.accessedItems;
    } else if (Array.isArray(ctx.chapters)) {
      ctx.chapters.forEach((ch, idx) => {
        const chIdx = typeof ch.chapterIdx === 'number' ? ch.chapterIdx : idx;
        const chItems = Array.isArray(ch.accessedItems) ? ch.accessedItems : [];
        chItems.forEach((it) => {
          items.push({
            chIdx,
            chTitle: ch.title || `Chapter ${chIdx + 1}`,
            paraIdx: it.paraIdx || 0,
            text: it.text || ''
          });
        });
      });
    }
    if (scope === 'current') {
      const curCh = getChapterIdx(ctx);
      return items.filter((it) => it.chIdx === curCh);
    }
    return items;
  }

  // ── SM-2 Spaced Repetition ──
  function applySm2Review(card, quality) {
    // quality: 1 (Again), 2 (Hard), 3 (Good), 4 (Easy)
    const q = Math.max(1, Math.min(4, Number(quality) || 3));
    let ef = typeof card.easeFactor === 'number' ? card.easeFactor : 2.5;
    let reps = typeof card.repetitions === 'number' ? card.repetitions : 0;
    let interval = typeof card.intervalDays === 'number' ? card.intervalDays : 0;

    if (q < 2) {
      reps = 0;
      interval = 0;
    } else if (q === 2) {
      reps = Math.max(1, reps);
      interval = Math.max(1, Math.round(interval * 1.2) || 1);
    } else {
      reps += 1;
      if (reps === 1) interval = 1;
      else if (reps === 2) interval = 3;
      else interval = Math.round(interval * ef);
      if (q === 4) interval = Math.round(interval * 1.3);
    }

    const mappedQ = q === 1 ? 1 : q === 2 ? 3 : q === 3 ? 4 : 5;
    ef = Math.max(1.3, Number((ef + (0.1 - (5 - mappedQ) * (0.08 + (5 - mappedQ) * 0.02))).toFixed(2)));
    const nextReviewAt = Date.now() + interval * 86400000;

    return {
      ...card,
      easeFactor: ef,
      repetitions: reps,
      intervalDays: interval,
      lastQuality: q,
      nextReviewAt,
      reviewCount: (card.reviewCount || 0) + 1
    };
  }

  // ── Grounded Flashcard Generation ──
  function extractGroundedFlashcards(ctx, opts = {}) {
    const passages = getAccessedPassages(ctx, opts.scope || 'accessed');
    if (!passages.length) {
      return { ok: false, reason: 'insufficient_accessed_content', cards: [] };
    }
    const h = H();
    const cards = [];
    const seenFront = new Set();
    const bookId = ctx.book.id;

    for (const p of passages) {
      const sents = h.splitSentences(p.text || '');
      for (const s of sents) {
        if (s.length < 35 || s.length > 260) continue;
        const chLabel = `Ch. ${p.chIdx + 1} · ¶${p.paraIdx + 1}`;

        // 1. Formula detection (genuine equations / symbolic relations)
        const formulaMatch = s.match(/([A-Za-z][A-Za-z0-9_\s]{0,16}\s*=\s*[^.,;]{2,40})/);
        if (formulaMatch && cards.length < 24) {
          const front = `Formula in ${chLabel}: What relationship is expressed for ${formulaMatch[1].split('=')[0].trim()}?`;
          if (!seenFront.has(front)) {
            seenFront.add(front);
            cards.push({
              id: `fc-${bookId}-${p.chIdx}-${p.paraIdx}-${cards.length}`,
              bookId,
              type: 'formula',
              deckId: opts.deckId || 'default',
              front,
              back: formulaMatch[1].trim(),
              context: s,
              sourceRef: { chIdx: p.chIdx, paraIdx: p.paraIdx, label: chLabel },
              engine: 'rule-based',
              easeFactor: 2.5,
              repetitions: 0,
              intervalDays: 0,
              nextReviewAt: 0
            });
          }
        }

        // 2. Definition / Concept detection
        const defMatch = s.match(/^([A-Z][a-zA-Z\s-]{2,28})\s+(?:is|are|means|refers to|denotes|represents)\s+([^.!?]{15,160})/);
        if (defMatch && cards.length < 24) {
          const term = defMatch[1].trim();
          const front = `Define "${term}" based on ${chLabel}`;
          if (!seenFront.has(front)) {
            seenFront.add(front);
            cards.push({
              id: `fc-${bookId}-${p.chIdx}-${p.paraIdx}-${cards.length}`,
              bookId,
              type: 'definition',
              deckId: opts.deckId || 'default',
              front,
              back: `${term} — ${defMatch[2].trim()}.`,
              context: s,
              sourceRef: { chIdx: p.chIdx, paraIdx: p.paraIdx, label: chLabel },
              engine: 'rule-based',
              easeFactor: 2.5,
              repetitions: 0,
              intervalDays: 0,
              nextReviewAt: 0
            });
          }
        }

        // 3. Vocabulary / Cloze (fill-in-the-blank) from key terms
        const longWords = (s.match(/\b[A-Za-z]{7,16}\b/g) || []).filter((w) => !/^(however|because|through|between|without|against|another)$/i.test(w));
        if (longWords.length && cards.length < 24) {
          const target = longWords[0];
          const cloze = s.replace(new RegExp(`\\b${target}\\b`), '_____');
          const front = `Fill in the blank (${chLabel}): "${cloze}"`;
          if (!seenFront.has(front) && cloze !== s) {
            seenFront.add(front);
            cards.push({
              id: `fc-${bookId}-${p.chIdx}-${p.paraIdx}-${cards.length}`,
              bookId,
              type: cards.length % 3 === 0 ? 'vocabulary' : (cards.length % 3 === 1 ? 'cloze' : 'concept'),
              deckId: opts.deckId || 'default',
              front,
              back: target,
              context: s,
              sourceRef: { chIdx: p.chIdx, paraIdx: p.paraIdx, label: chLabel },
              engine: 'rule-based',
              easeFactor: 2.5,
              repetitions: 0,
              intervalDays: 0,
              nextReviewAt: 0
            });
          }
        }

        // 4. Q&A card from substantive passage
        if (cards.length < 24 && cards.length % 4 === 3) {
          const front = `Key idea in ${chLabel} (${p.chTitle || `Chapter ${p.chIdx + 1}`}): What does this passage establish?`;
          if (!seenFront.has(front)) {
            seenFront.add(front);
            cards.push({
              id: `fc-${bookId}-${p.chIdx}-${p.paraIdx}-${cards.length}`,
              bookId,
              type: 'qa',
              deckId: opts.deckId || 'default',
              front,
              back: s,
              context: s,
              sourceRef: { chIdx: p.chIdx, paraIdx: p.paraIdx, label: chLabel },
              engine: 'rule-based',
              easeFactor: 2.5,
              repetitions: 0,
              intervalDays: 0,
              nextReviewAt: 0
            });
          }
        }
      }
      if (cards.length >= 24) break;
    }

    if (!cards.length) {
      return { ok: false, reason: 'no_extractable_flashcards', cards: [] };
    }
    return { ok: true, cards };
  }

  // ── Adaptive Difficulty & Quiz Generation ──
  function recommendDifficulty(stats, bookId) {
    if (!stats || !stats.totalAnswered) return 'medium';
    const bookKeys = Object.values(stats.topicMastery || {}).filter((t) => t.bookId === bookId);
    const total = bookKeys.reduce((a, b) => a + (b.total || 0), 0) || stats.totalAnswered;
    const correct = bookKeys.reduce((a, b) => a + (b.correct || 0), 0) || stats.totalCorrect;
    const acc = total > 0 ? correct / total : 0.6;
    if (acc >= 0.8) return 'hard';
    if (acc < 0.5) return 'easy';
    return 'medium';
  }

  function generateGroundedQuiz(ctx, cfg = {}) {
    const passages = getAccessedPassages(ctx, cfg.chapterScope || 'accessed');
    if (!passages.length) {
      return { ok: false, reason: 'insufficient_accessed_content', questions: [] };
    }
    const h = H();
    const store = loadStore();
    const resolvedDiff = cfg.difficulty === 'adaptive' ? recommendDifficulty(store.stats, ctx.book.id) : (cfg.difficulty || 'medium');
    const desiredCount = Math.max(1, Math.min(15, Number(cfg.count) || 5));
    const reqType = cfg.type || 'mixed';

    const poolWords = new Set();
    const candidates = [];

    for (const p of passages) {
      const sents = h.splitSentences(p.text || '');
      for (const s of sents) {
        if (s.length < 40 || s.length > 260) continue;
        const words = (s.match(/\b[A-Za-z]{6,15}\b/g) || []).filter((w) => !/^(however|because|through|between|without|against|another|though)$/i.test(w));
        words.forEach((w) => poolWords.add(w));
        candidates.push({ s, p, words });
      }
    }

    if (!candidates.length) {
      return { ok: false, reason: 'insufficient_sentences', questions: [] };
    }

    const allDistractors = Array.from(poolWords);
    const questions = [];

    const makeDistractors = (answer, count = 3) => {
      const out = [];
      for (const w of allDistractors) {
        if (w.toLowerCase() !== answer.toLowerCase() && !out.includes(w)) {
          out.push(w);
          if (out.length >= count) break;
        }
      }
      const fallbacks = ['Context', 'Structure', 'Observation', 'Principle', 'Evidence'];
      for (const f of fallbacks) {
        if (out.length >= count) break;
        if (f.toLowerCase() !== answer.toLowerCase() && !out.includes(f)) out.push(f);
      }
      return out;
    };

    const typeCycle = reqType === 'mixed'
      ? ['mcq', 'tf', 'cloze', 'comprehension', 'conceptual', 'short', 'numerical']
      : [reqType];

    for (let i = 0; i < candidates.length && questions.length < desiredCount; i++) {
      const { s, p, words } = candidates[i];
      const qType = typeCycle[questions.length % typeCycle.length];
      const chLabel = `Ch. ${p.chIdx + 1} · ¶${p.paraIdx + 1}`;
      const numMatch = s.match(/\b(\d{1,4}(?:\.\d+)?)\b/);

      if (qType === 'numerical') {
        if (!numMatch) {
          if (reqType === 'numerical') continue;
        } else {
          const ans = numMatch[1];
          const masked = s.replace(ans, '____');
          const nVal = Number(ans);
          const opts = [ans, String(nVal + 2), String(Math.max(0, nVal - 1)), String(nVal + 5)].sort();
          questions.push({
            id: `q-${questions.length}`,
            type: 'numerical',
            difficulty: resolvedDiff,
            prompt: `Numerical check (${chLabel}): Which value completes the passage? "${masked}"`,
            options: opts,
            answer: ans,
            explanation: `Directly stated in ${chLabel}: "${s}"`,
            sourceRef: { chIdx: p.chIdx, paraIdx: p.paraIdx, label: chLabel },
            engine: 'rule-based'
          });
          continue;
        }
      }

      if (qType === 'tf') {
        const isTrue = questions.length % 2 === 0 || allDistractors.length < 2;
        let statement = s;
        if (!isTrue && words.length) {
          const alt = makeDistractors(words[0], 1)[0];
          statement = s.replace(new RegExp(`\\b${words[0]}\\b`), alt);
        }
        questions.push({
          id: `q-${questions.length}`,
          type: 'tf',
          difficulty: resolvedDiff,
          prompt: `True or False (${chLabel}): "${statement}"`,
          options: ['True', 'False'],
          answer: isTrue ? 'True' : 'False',
          explanation: isTrue
            ? `Confirmed verbatim in ${chLabel}.`
            : `Altered term from the source passage in ${chLabel}: "${s}"`,
          sourceRef: { chIdx: p.chIdx, paraIdx: p.paraIdx, label: chLabel },
          engine: 'rule-based'
        });
        continue;
      }

      if ((qType === 'cloze' || qType === 'short') && words.length) {
        const target = words[resolvedDiff === 'hard' && words.length > 1 ? 1 : 0];
        const masked = s.replace(new RegExp(`\\b${target}\\b`), '_____');
        if (masked !== s) {
          questions.push({
            id: `q-${questions.length}`,
            type: qType,
            difficulty: resolvedDiff,
            prompt: qType === 'cloze'
              ? `Fill in the blank (${chLabel}): "${masked}"`
              : `Short answer (${chLabel}): Which exact term completes "${masked}"?`,
            options: null,
            answer: target,
            explanation: `Source passage (${chLabel}): "${s}"`,
            sourceRef: { chIdx: p.chIdx, paraIdx: p.paraIdx, label: chLabel },
            engine: 'rule-based'
          });
          continue;
        }
      }

      if (words.length) {
        const target = words[0];
        const masked = s.replace(new RegExp(`\\b${target}\\b`), '_____');
        const opts = [target, ...makeDistractors(target, 3)].sort();
        const label = qType === 'conceptual'
          ? 'Conceptual check'
          : qType === 'comprehension'
            ? 'Reading comprehension'
            : 'Multiple choice';
        questions.push({
          id: `q-${questions.length}`,
          type: qType === 'conceptual' || qType === 'comprehension' ? qType : 'mcq',
          difficulty: resolvedDiff,
          prompt: `${label} (${chLabel}): Complete the passage accurately — "${masked}"`,
          options: opts,
          answer: target,
          explanation: `Grounded in ${chLabel}: "${s}"`,
          sourceRef: { chIdx: p.chIdx, paraIdx: p.paraIdx, label: chLabel },
          engine: 'rule-based'
        });
      }
    }

    if (!questions.length) {
      return { ok: false, reason: 'no_reliable_questions_for_type', questions: [] };
    }

    return { ok: true, difficulty: resolvedDiff, questions };
  }

  // ── Grounded Knowledge Map Extraction ──
  function extractKnowledgeMap(ctx) {
    const passages = getAccessedPassages(ctx, 'accessed');
    if (!passages.length) {
      return { ok: false, reason: 'insufficient_accessed_content', nodes: [], edges: [] };
    }
    const h = H();
    const termMap = new Map();
    const edges = [];
    const seenEdges = new Set();

    for (const p of passages) {
      const sents = h.splitSentences(p.text || '');
      for (const s of sents) {
        const terms = Array.from(new Set((s.match(/\b[A-Z][a-z]{3,16}\b|\b[a-z]{7,16}\b/g) || [])
          .map((w) => w.trim())
          .filter((w) => !/^(Chapter|However|Because|Through|Between|Without|Against|Another)$/i.test(w))
        )).slice(0, 6);

        for (const t of terms) {
          const key = t.toLowerCase();
          if (!termMap.has(key)) {
            termMap.set(key, {
              id: `km-${key}`,
              label: t,
              chIdx: p.chIdx,
              paraIdx: p.paraIdx,
              mentions: 0,
              snippets: []
            });
          }
          const node = termMap.get(key);
          node.mentions += 1;
          if (node.snippets.length < 2) {
            node.snippets.push({ chIdx: p.chIdx, paraIdx: p.paraIdx, text: s.slice(0, 140) });
          }
        }

        if (terms.length >= 2) {
          const a = `km-${terms[0].toLowerCase()}`;
          const b = `km-${terms[1].toLowerCase()}`;
          const ek = a < b ? `${a}|${b}` : `${b}|${a}`;
          if (a !== b && !seenEdges.has(ek) && edges.length < 24) {
            seenEdges.add(ek);
            const explicitCue = /\b(is|means|causes|leads to|equals|depends on|requires)\b/i.test(s);
            edges.push({
              from: a,
              to: b,
              confirmed: explicitCue,
              label: explicitCue ? 'Explicitly Linked' : 'Co-occurring (Uncertain)',
              chIdx: p.chIdx,
              paraIdx: p.paraIdx
            });
          }
        }
      }
    }

    const nodes = Array.from(termMap.values())
      .sort((a, b) => b.mentions - a.mentions)
      .slice(0, 16);
    const keepIds = new Set(nodes.map((n) => n.id));
    const filteredEdges = edges.filter((e) => keepIds.has(e.from) && keepIds.has(e.to));

    if (nodes.length < 2) {
      return { ok: false, reason: 'insufficient_concepts', nodes: [], edges: [] };
    }
    return { ok: true, nodes, edges: filteredEdges };
  }

  // ── Smart Study Notes & Copyright-Safe Export ──
  function exportStudyMaterials(bookId, format = 'markdown') {
    const store = loadStore();
    const app = global.HelixApp;
    const book = app ? app.findBookById(bookId) : null;
    const cards = store.flashcards[bookId] || [];
    const notes = store.notes[bookId] || [];
    const highlights = (app && app.state && app.state.highlights && app.state.highlights[bookId]) || [];

    const payload = {
      exportedAt: new Date().toISOString(),
      note: 'User-created study notes, flashcards & highlight snippets only (does not reproduce complete book).',
      bookTitle: book ? book.title : bookId,
      author: book ? book.author : '',
      notes,
      flashcards: cards.map((c) => ({ type: c.type, front: c.front, back: c.back, sourceRef: c.sourceRef })),
      highlights: highlights.slice(0, 50).map((hl) => ({ chapterIdx: hl.chapterIdx, text: String(hl.text || '').slice(0, 220), note: hl.note || '' }))
    };

    if (format === 'json') {
      return JSON.stringify(payload, null, 2);
    }

    const lines = [
      `# Study Notes — ${payload.bookTitle}`,
      payload.author ? `*${payload.author}*` : '',
      '',
      '## Personal & Chapter Study Notes',
      ...(notes.length ? notes.map((n) => `- **[${n.category.toUpperCase()}]** (${n.sourceRef?.label || 'General'}): ${n.text}`) : ['- None yet']),
      '',
      '## Flashcards',
      ...(cards.length ? cards.map((c, i) => `${i + 1}. **Q:** ${c.front}  \n   **A:** ${c.back} *(${c.sourceRef?.label || 'Custom'})*`) : ['- None yet']),
      '',
      '## Highlight Revision Snippets',
      ...(payload.highlights.length ? payload.highlights.map((hl) => `- Ch. ${(hl.chapterIdx || 0) + 1}: "${hl.text}"`) : ['- None yet'])
    ];
    return lines.join('\n');
  }

  // ── Optional Generative AI Enhancement (Reusing Phase 2 Infrastructure) ──
  async function generateStudyNoteWithAI(ctx) {
    const h = H();
    const passages = getAccessedPassages(ctx, 'current');
    if (!passages.length) {
      return { ok: false, engine: 'none', text: 'No accessed passages in the current chapter.' };
    }
    const sample = passages.slice(0, 5).map((p) => `[Ch.${p.chIdx + 1} ¶${p.paraIdx + 1}] ${p.text}`).join('\n');

    if (uiState.engineMode === 'local') {
      const sents = h.splitSentences(passages.map((p) => p.text).join(' '));
      return {
        ok: true,
        engine: 'rule-based',
        text: sents.slice(0, 3).join(' ')
      };
    }

    if (ctx.book.isCustom && typeof h.hasConsentForExternal === 'function' && !h.hasConsentForExternal(ctx.book.id)) {
      return {
        ok: false,
        engine: 'consent-blocked',
        text: 'External AI transmission blocked for private imported book without explicit consent.'
      };
    }

    const prompt = `Summarize ONLY the following already-read passages into 3 concise study bullet points with [Ch.X ¶Y] citations. Do not invent facts.\n\n${sample.slice(0, 3500)}`;
    try {
      if (uiState.engineMode === 'chrome_ai' && typeof h.callChromeAI === 'function') {
        const res = await h.callChromeAI(prompt);
        if (res && res.ok) return { ok: true, engine: 'chrome_ai', text: res.text };
      }
      if (uiState.engineMode === 'gemini_byok' && typeof h.callGeminiBYOK === 'function') {
        const res = await h.callGeminiBYOK(prompt);
        if (res && res.ok) return { ok: true, engine: 'gemini_byok', text: res.text };
      }
    } catch (_) {}

    // Honest fallback to rule-based extraction
    const sents = h.splitSentences(passages.map((p) => p.text).join(' '));
    return {
      ok: true,
      engine: 'rule-based-fallback',
      text: sents.slice(0, 3).join(' ')
    };
  }

  // ── UI Rendering ──
  function ensureModalShell() {
    let modal = document.getElementById('study-studio-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'study-studio-modal';
    modal.className = 'modal-overlay';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Helix AI Study Studio');
    modal.onclick = () => closeModal();
    modal.innerHTML = `
      <div class="modal-card ss-modal-card" onclick="event.stopPropagation()">
        <div class="ss-header">
          <div>
            <div class="welcome-eyebrow">HELIX AI STUDY STUDIO</div>
            <h3 class="section-heading" id="ss-book-title" style="margin:0;">Study Studio</h3>
          </div>
          <div style="display:flex; gap:0.45rem; align-items:center; flex-wrap:wrap;">
            <select id="ss-engine-sel" class="ss-select" aria-label="Study AI Engine">
              <option value="local">Local Rule-Based (Offline)</option>
              <option value="chrome_ai">Chrome On-Device AI</option>
              <option value="gemini_byok">Gemini BYOK (Session)</option>
            </select>
            <select id="ss-lang-sel" class="ss-select" aria-label="Study Language">
              <option value="en">EN</option>
              <option value="es">ES</option>
              <option value="fr">FR</option>
              <option value="de">DE</option>
              <option value="hi">HI</option>
              <option value="it">IT</option>
              <option value="pt">PT</option>
            </select>
            <button type="button" class="btn-secondary btn-sm" id="ss-close-btn" aria-label="Close Study Studio">✕</button>
          </div>
        </div>
        <nav class="ss-tabs" role="tablist" aria-label="Study Studio Sections">
          <button type="button" class="ss-tab-btn" data-ss-tab="flashcards">🗂️ Flashcards</button>
          <button type="button" class="ss-tab-btn" data-ss-tab="quiz">📝 Quiz &amp; Exam</button>
          <button type="button" class="ss-tab-btn" data-ss-tab="map">🕸️ Knowledge Map</button>
          <button type="button" class="ss-tab-btn" data-ss-tab="notes">📒 Study Notes</button>
          <button type="button" class="ss-tab-btn" data-ss-tab="analytics">📈 Analytics</button>
        </nav>
        <div id="study-studio-body" class="ss-body"></div>
      </div>
    `;
    document.body.appendChild(modal);

    document.getElementById('ss-close-btn')?.addEventListener('click', closeModal);
    document.getElementById('ss-engine-sel')?.addEventListener('change', (e) => {
      uiState.engineMode = e.target.value;
      renderBody();
    });
    document.getElementById('ss-lang-sel')?.addEventListener('change', (e) => {
      uiState.targetLang = e.target.value;
      renderBody();
    });
    modal.querySelectorAll('[data-ss-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.activeTab = btn.dataset.ssTab;
        renderBody();
      });
    });

    return modal;
  }

  function renderBody() {
    const modal = ensureModalShell();
    const body = document.getElementById('study-studio-body');
    const titleEl = document.getElementById('ss-book-title');
    if (!body || !modal.classList.contains('show')) return;

    modal.querySelectorAll('[data-ss-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.ssTab === uiState.activeTab);
    });

    const ctx = getStudyContext();
    const h = H();
    if (!isContextFullText(ctx)) {
      if (titleEl) titleEl.textContent = ctx?.book?.title || 'Study Studio';
      body.innerHTML = `
        <div class="ss-unavailable" id="ss-unavailable-box">
          <h4>Study Studio Unavailable</h4>
          <p>Open a full-text edition inside Studio Reader to generate grounded flashcards, quizzes, knowledge maps, and study notes.</p>
        </div>
      `;
      return;
    }

    if (titleEl) titleEl.textContent = `${ctx.book.title} · Ch. ${getChapterIdx(ctx) + 1}`;
    const store = loadStore();
    const bookId = ctx.book.id;

    if (uiState.activeTab === 'flashcards') {
      renderFlashcardsTab(body, ctx, store, bookId, h);
    } else if (uiState.activeTab === 'quiz') {
      renderQuizTab(body, ctx, store, bookId, h);
    } else if (uiState.activeTab === 'map') {
      renderMapTab(body, ctx, h);
    } else if (uiState.activeTab === 'notes') {
      renderNotesTab(body, ctx, store, bookId, h);
    } else {
      renderAnalyticsTab(body, ctx, store, bookId, h);
    }
  }

  function renderFlashcardsTab(body, ctx, store, bookId, h) {
    let cards = store.flashcards[bookId] || [];
    const decks = store.decks[bookId] || [{ id: 'default', name: 'General Deck' }];
    if (uiState.fcDeckId !== 'all') {
      cards = cards.filter((c) => (c.deckId || 'default') === uiState.fcDeckId);
    }
    if (uiState.fcDueOnly) {
      cards = cards.filter((c) => !c.nextReviewAt || c.nextReviewAt <= Date.now());
    }
    if (uiState.fcIndex >= cards.length) uiState.fcIndex = 0;
    const activeCard = cards[uiState.fcIndex] || null;
    const editingCard = uiState.fcEditingId ? (store.flashcards[bookId] || []).find((c) => c.id === uiState.fcEditingId) : null;

    body.innerHTML = `
      <div class="ss-toolbar">
        <button type="button" class="btn-primary btn-sm" id="ss-fc-gen-btn">✨ Generate Grounded Flashcards</button>
        <button type="button" class="btn-secondary btn-sm" id="ss-fc-shuffle-btn">🔀 Shuffle</button>
        <label class="ss-inline-chk"><input type="checkbox" id="ss-fc-due-chk" ${uiState.fcDueOnly ? 'checked' : ''} /> Due for Review Only</label>
        <select id="ss-fc-deck-sel" class="ss-select">
          <option value="all">All Decks (${(store.flashcards[bookId] || []).length})</option>
          ${decks.map((d) => `<option value="${h.escapeHtml(d.id)}" ${uiState.fcDeckId === d.id ? 'selected' : ''}>${h.escapeHtml(d.name)}</option>`).join('')}
        </select>
        <button type="button" class="btn-secondary btn-sm" id="ss-fc-new-deck-btn">+ Deck</button>
      </div>

      ${uiState.lastNotice ? `<div class="ss-notice">${h.escapeHtml(uiState.lastNotice)}</div>` : ''}

      ${activeCard ? `
        <div class="ss-fc-stage">
          <div class="ss-fc-card ${uiState.fcFlipped ? 'is-flipped' : ''}" id="ss-fc-card" tabindex="0" role="button" aria-label="Flip flashcard">
            <div class="ss-fc-badge">${h.escapeHtml(activeCard.type.toUpperCase())} · ${h.escapeHtml(activeCard.sourceRef?.label || 'Custom')} · ${h.escapeHtml(activeCard.engine || 'manual')}</div>
            <div class="ss-fc-text" id="ss-fc-face-text">${h.escapeHtml(uiState.fcFlipped ? activeCard.back : activeCard.front)}</div>
            <div class="ss-fc-hint">${uiState.fcFlipped ? 'Answer / Back (click card to flip)' : 'Prompt / Front (click card to reveal answer)'}</div>
          </div>
          <div class="ss-fc-actions">
            <button type="button" class="btn-secondary btn-sm" id="ss-fc-prev-btn">← Prev</button>
            <button type="button" class="btn-secondary btn-sm" id="ss-fc-flip-btn">↻ Flip</button>
            <button type="button" class="btn-secondary btn-sm" id="ss-fc-next-btn">Next → (${uiState.fcIndex + 1}/${cards.length})</button>
            ${activeCard.sourceRef ? `<button type="button" class="btn-secondary btn-sm" id="ss-fc-cite-btn">📍 Source (${h.escapeHtml(activeCard.sourceRef.label)})</button>` : ''}
            <button type="button" class="btn-secondary btn-sm" id="ss-fc-edit-btn">✏️ Edit</button>
            ${uiState.targetLang !== 'en' ? `<button type="button" class="btn-secondary btn-sm" id="ss-fc-trans-btn">🌐 Translate Card (${h.escapeHtml(uiState.targetLang.toUpperCase())})</button>` : ''}
          </div>
          <div class="ss-sm2-row">
            <span>Spaced Repetition Confidence:</span>
            <button type="button" class="btn-secondary btn-sm" data-sm2="1">Again</button>
            <button type="button" class="btn-secondary btn-sm" data-sm2="2">Hard</button>
            <button type="button" class="btn-primary btn-sm" data-sm2="3">Good</button>
            <button type="button" class="btn-secondary btn-sm" data-sm2="4">Easy</button>
          </div>
        </div>
      ` : `
        <div class="ss-empty-box">No flashcards in this view yet. Click <strong>Generate Grounded Flashcards</strong> or create one manually below.</div>
      `}

      <form id="ss-fc-form" class="ss-manual-form">
        <div style="font-size:0.75rem; font-weight:700; opacity:0.8;">${editingCard ? 'EDIT FLASHCARD' : 'CREATE MANUAL FLASHCARD'}</div>
        <div class="ss-form-row">
          <select id="ss-fc-type-inp" class="ss-select">
            <option value="qa" ${editingCard?.type === 'qa' ? 'selected' : ''}>Q&amp;A</option>
            <option value="definition" ${editingCard?.type === 'definition' ? 'selected' : ''}>Definition</option>
            <option value="formula" ${editingCard?.type === 'formula' ? 'selected' : ''}>Formula</option>
            <option value="vocabulary" ${editingCard?.type === 'vocabulary' ? 'selected' : ''}>Vocabulary</option>
            <option value="concept" ${editingCard?.type === 'concept' ? 'selected' : ''}>Concept</option>
            <option value="cloze" ${editingCard?.type === 'cloze' ? 'selected' : ''}>Fill-in-the-Blank</option>
          </select>
          <input type="text" id="ss-fc-front-inp" class="ss-input" placeholder="Front prompt..." value="${h.escapeHtml(editingCard?.front || '')}" required />
          <input type="text" id="ss-fc-back-inp" class="ss-input" placeholder="Back answer..." value="${h.escapeHtml(editingCard?.back || '')}" required />
          <button type="submit" class="btn-primary btn-sm">${editingCard ? 'Update' : 'Add Card'}</button>
        </div>
      </form>
    `;

    document.getElementById('ss-fc-gen-btn')?.addEventListener('click', () => {
      const res = extractGroundedFlashcards(ctx, { deckId: uiState.fcDeckId === 'all' ? 'default' : uiState.fcDeckId });
      if (!res.ok) {
        uiState.lastNotice = 'Not enough accessed source material in this chapter to extract flashcards.';
      } else {
        const s = loadStore();
        const existing = s.flashcards[bookId] || [];
        const existingFronts = new Set(existing.map((c) => c.front));
        const added = res.cards.filter((c) => !existingFronts.has(c.front));
        s.flashcards[bookId] = [...added, ...existing];
        saveStore(s);
        uiState.fcIndex = 0;
        uiState.fcFlipped = false;
        uiState.lastNotice = `Generated ${added.length} grounded flashcard(s) from accessed chapters (spoiler-safe).`;
      }
      renderBody();
    });

    document.getElementById('ss-fc-shuffle-btn')?.addEventListener('click', () => {
      const s = loadStore();
      const arr = [...(s.flashcards[bookId] || [])];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      s.flashcards[bookId] = arr;
      saveStore(s);
      uiState.fcIndex = 0;
      uiState.fcFlipped = false;
      renderBody();
    });

    document.getElementById('ss-fc-due-chk')?.addEventListener('change', (e) => {
      uiState.fcDueOnly = e.target.checked;
      uiState.fcIndex = 0;
      renderBody();
    });

    document.getElementById('ss-fc-deck-sel')?.addEventListener('change', (e) => {
      uiState.fcDeckId = e.target.value;
      uiState.fcIndex = 0;
      renderBody();
    });

    document.getElementById('ss-fc-new-deck-btn')?.addEventListener('click', () => {
      const s = loadStore();
      if (!s.decks[bookId]) s.decks[bookId] = [{ id: 'default', name: 'General Deck' }];
      const num = s.decks[bookId].length + 1;
      const id = `deck-${Date.now()}`;
      s.decks[bookId].push({ id, name: `Study Deck ${num}` });
      saveStore(s);
      uiState.fcDeckId = id;
      renderBody();
    });

    const flipFn = () => { uiState.fcFlipped = !uiState.fcFlipped; renderBody(); };
    document.getElementById('ss-fc-card')?.addEventListener('click', flipFn);
    document.getElementById('ss-fc-flip-btn')?.addEventListener('click', flipFn);
    document.getElementById('ss-fc-prev-btn')?.addEventListener('click', () => {
      uiState.fcIndex = (uiState.fcIndex - 1 + cards.length) % cards.length;
      uiState.fcFlipped = false;
      renderBody();
    });
    document.getElementById('ss-fc-next-btn')?.addEventListener('click', () => {
      uiState.fcIndex = (uiState.fcIndex + 1) % cards.length;
      uiState.fcFlipped = false;
      renderBody();
    });
    document.getElementById('ss-fc-cite-btn')?.addEventListener('click', () => {
      if (activeCard?.sourceRef && global.HelixReader) {
        closeModal();
        global.HelixReader.jumpToCitation(activeCard.sourceRef.chIdx, activeCard.sourceRef.paraIdx);
      }
    });
    document.getElementById('ss-fc-edit-btn')?.addEventListener('click', () => {
      if (activeCard) {
        uiState.fcEditingId = activeCard.id;
        renderBody();
      }
    });
    document.getElementById('ss-fc-trans-btn')?.addEventListener('click', async () => {
      if (!activeCard || !global.HelixTranslator) return;
      const faceEl = document.getElementById('ss-fc-face-text');
      const src = uiState.fcFlipped ? activeCard.back : activeCard.front;
      const res = await global.HelixTranslator.translateText(src, uiState.targetLang, { bookId });
      if (faceEl && res && res.text) faceEl.textContent = res.text;
    });

    body.querySelectorAll('[data-sm2]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!activeCard) return;
        const q = Number(btn.dataset.sm2);
        const s = loadStore();
        s.flashcards[bookId] = (s.flashcards[bookId] || []).map((c) => (c.id === activeCard.id ? applySm2Review(c, q) : c));
        recordStudyActivity(s, q >= 3 ? 1 : 0, 1);
        saveStore(s);
        uiState.fcFlipped = false;
        uiState.fcIndex = cards.length > 1 ? (uiState.fcIndex + 1) % cards.length : 0;
        uiState.lastNotice = `Saved spaced-repetition review (next interval: ${applySm2Review(activeCard, q).intervalDays}d).`;
        renderBody();
      });
    });

    document.getElementById('ss-fc-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const front = document.getElementById('ss-fc-front-inp')?.value.trim();
      const back = document.getElementById('ss-fc-back-inp')?.value.trim();
      const type = document.getElementById('ss-fc-type-inp')?.value || 'qa';
      if (!front || !back) return;
      const s = loadStore();
      if (!s.flashcards[bookId]) s.flashcards[bookId] = [];
      if (uiState.fcEditingId) {
        s.flashcards[bookId] = s.flashcards[bookId].map((c) => (c.id === uiState.fcEditingId ? { ...c, type, front, back } : c));
        uiState.fcEditingId = null;
      } else {
        s.flashcards[bookId].unshift({
          id: `fc-manual-${Date.now()}`,
          bookId,
          type,
          deckId: uiState.fcDeckId === 'all' ? 'default' : uiState.fcDeckId,
          front,
          back,
          sourceRef: { chIdx: getChapterIdx(ctx), paraIdx: 0, label: `Ch. ${getChapterIdx(ctx) + 1}` },
          engine: 'manual',
          easeFactor: 2.5,
          repetitions: 0,
          intervalDays: 0,
          nextReviewAt: 0
        });
        uiState.fcIndex = 0;
      }
      saveStore(s);
      renderBody();
    });
  }

  function renderQuizTab(body, ctx, store, bookId, h) {
    const qz = uiState.quizActive;
    const cfg = uiState.quizConfig;

    body.innerHTML = `
      <div class="ss-toolbar">
        <label>Questions
          <select id="ss-q-count" class="ss-select">
            ${[3, 5, 8, 12, 15].map((n) => `<option value="${n}" ${cfg.count === n ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
        </label>
        <label>Difficulty
          <select id="ss-q-diff" class="ss-select">
            <option value="adaptive" ${cfg.difficulty === 'adaptive' ? 'selected' : ''}>Adaptive (${recommendDifficulty(store.stats, bookId)})</option>
            <option value="easy" ${cfg.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
            <option value="medium" ${cfg.difficulty === 'medium' ? 'selected' : ''}>Medium</option>
            <option value="hard" ${cfg.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
          </select>
        </label>
        <label>Type
          <select id="ss-q-type" class="ss-select">
            <option value="mixed" ${cfg.type === 'mixed' ? 'selected' : ''}>Mixed Exam</option>
            <option value="mcq" ${cfg.type === 'mcq' ? 'selected' : ''}>Multiple Choice</option>
            <option value="tf" ${cfg.type === 'tf' ? 'selected' : ''}>True / False</option>
            <option value="cloze" ${cfg.type === 'cloze' ? 'selected' : ''}>Fill-in-the-Blank</option>
            <option value="short" ${cfg.type === 'short' ? 'selected' : ''}>Short Answer</option>
            <option value="conceptual" ${cfg.type === 'conceptual' ? 'selected' : ''}>Conceptual</option>
            <option value="comprehension" ${cfg.type === 'comprehension' ? 'selected' : ''}>Comprehension</option>
            <option value="numerical" ${cfg.type === 'numerical' ? 'selected' : ''}>Numerical</option>
          </select>
        </label>
        <label>Scope
          <select id="ss-q-scope" class="ss-select">
            <option value="accessed" ${cfg.chapterScope === 'accessed' ? 'selected' : ''}>All Accessed Chapters</option>
            <option value="current" ${cfg.chapterScope === 'current' ? 'selected' : ''}>Current Chapter Only</option>
          </select>
        </label>
        <label class="ss-inline-chk"><input type="checkbox" id="ss-q-timed" ${cfg.timed ? 'checked' : ''} /> Timed Exam</label>
        <button type="button" class="btn-primary btn-sm" id="ss-q-start-btn">Start Quiz / Exam</button>
        ${(store.stats.incorrectPool || []).some((x) => x.bookId === bookId)
          ? `<button type="button" class="btn-secondary btn-sm" id="ss-q-retry-missed-btn">Retry Missed (${store.stats.incorrectPool.filter((x) => x.bookId === bookId).length})</button>`
          : ''}
      </div>

      ${uiState.lastNotice ? `<div class="ss-notice">${h.escapeHtml(uiState.lastNotice)}</div>` : ''}

      ${qz ? `
        <div class="ss-quiz-wrap">
          <div class="ss-quiz-meta">
            <span>Difficulty: <strong>${h.escapeHtml(qz.difficulty)}</strong> · ${qz.questions.length} question(s)</span>
            ${qz.timed ? `<span id="ss-q-timer">Time Left: ${Math.floor(qz.secondsLeft / 60)}:${String(qz.secondsLeft % 60).padStart(2, '0')}</span>` : '<span>Untimed Mode</span>'}
          </div>
          ${qz.questions.map((q, idx) => {
            const userAns = qz.answers[q.id] || '';
            const isCorrect = qz.submitted && userAns.trim().toLowerCase() === String(q.answer).trim().toLowerCase();
            return `
              <div class="ss-q-card ${qz.submitted ? (isCorrect ? 'is-correct' : 'is-wrong') : ''}">
                <div class="ss-q-head"><strong>Q${idx + 1}.</strong> [${h.escapeHtml(q.type.toUpperCase())}] ${h.escapeHtml(q.prompt)}</div>
                ${Array.isArray(q.options)
                  ? `<div class="ss-q-opts">
                      ${q.options.map((opt) => `
                        <label class="ss-q-opt">
                          <input type="radio" name="ss-q-${h.escapeHtml(q.id)}" value="${h.escapeHtml(opt)}" ${userAns === opt ? 'checked' : ''} ${qz.submitted ? 'disabled' : ''} data-qid="${h.escapeHtml(q.id)}" />
                          <span>${h.escapeHtml(opt)}</span>
                        </label>
                      `).join('')}
                    </div>`
                  : `<input type="text" class="ss-input" data-qid-text="${h.escapeHtml(q.id)}" value="${h.escapeHtml(userAns)}" ${qz.submitted ? 'disabled' : ''} placeholder="Type your answer..." />`}
                ${qz.submitted ? `
                  <div class="ss-q-feedback">
                    <strong>${isCorrect ? '✓ Correct' : `✕ Answer: ${h.escapeHtml(q.answer)}`}</strong> — ${h.escapeHtml(q.explanation)}
                    ${q.sourceRef ? `<button type="button" class="ss-cite-link" data-cite-ch="${q.sourceRef.chIdx}" data-cite-p="${q.sourceRef.paraIdx}">[${h.escapeHtml(q.sourceRef.label)}]</button>` : ''}
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
          ${!qz.submitted
            ? `<button type="button" class="btn-primary" id="ss-q-submit-btn">Submit &amp; Grade</button>`
            : `<div class="ss-quiz-score" id="ss-q-score">Score: ${qz.score} / ${qz.questions.length} (${Math.round((qz.score / Math.max(1, qz.questions.length)) * 100)}%)</div>`}
        </div>
      ` : '<div class="ss-empty-box">Configure your chapter test or mock examination above and click <strong>Start Quiz / Exam</strong>.</div>'}
    `;

    document.getElementById('ss-q-count')?.addEventListener('change', (e) => { cfg.count = Number(e.target.value) || 5; });
    document.getElementById('ss-q-diff')?.addEventListener('change', (e) => { cfg.difficulty = e.target.value; });
    document.getElementById('ss-q-type')?.addEventListener('change', (e) => { cfg.type = e.target.value; });
    document.getElementById('ss-q-scope')?.addEventListener('change', (e) => { cfg.chapterScope = e.target.value; });
    document.getElementById('ss-q-timed')?.addEventListener('change', (e) => { cfg.timed = e.target.checked; });

    document.getElementById('ss-q-start-btn')?.addEventListener('click', () => {
      if (uiState.quizActive?.timerHandle) clearInterval(uiState.quizActive.timerHandle);
      const res = generateGroundedQuiz(ctx, cfg);
      if (!res.ok) {
        uiState.lastNotice = `Unable to build quiz (${res.reason}). Ensure accessed passages contain sufficient text for the selected type.`;
        uiState.quizActive = null;
      } else {
        uiState.lastNotice = '';
        uiState.quizActive = {
          questions: res.questions,
          difficulty: res.difficulty,
          answers: {},
          submitted: false,
          score: 0,
          timed: cfg.timed,
          secondsLeft: res.questions.length * 45,
          timerHandle: null
        };
        if (cfg.timed) {
          uiState.quizActive.timerHandle = setInterval(() => {
            if (!uiState.quizActive || uiState.quizActive.submitted) return;
            uiState.quizActive.secondsLeft = Math.max(0, uiState.quizActive.secondsLeft - 1);
            const tEl = document.getElementById('ss-q-timer');
            if (tEl) tEl.textContent = `Time Left: ${Math.floor(uiState.quizActive.secondsLeft / 60)}:${String(uiState.quizActive.secondsLeft % 60).padStart(2, '0')}`;
            if (uiState.quizActive.secondsLeft === 0) gradeActiveQuiz(ctx);
          }, 1000);
        }
      }
      renderBody();
    });

    document.getElementById('ss-q-retry-missed-btn')?.addEventListener('click', () => {
      const missed = (loadStore().stats.incorrectPool || []).filter((x) => x.bookId === bookId);
      if (!missed.length) return;
      uiState.quizActive = {
        questions: missed.slice(0, 10),
        difficulty: 'adaptive',
        answers: {},
        submitted: false,
        score: 0,
        timed: false,
        secondsLeft: 0,
        timerHandle: null
      };
      renderBody();
    });

    body.querySelectorAll('[data-qid]').forEach((inp) => {
      inp.addEventListener('change', () => {
        if (uiState.quizActive) uiState.quizActive.answers[inp.dataset.qid] = inp.value;
      });
    });
    body.querySelectorAll('[data-qid-text]').forEach((inp) => {
      inp.addEventListener('input', () => {
        if (uiState.quizActive) uiState.quizActive.answers[inp.dataset.qidText] = inp.value;
      });
    });
    document.getElementById('ss-q-submit-btn')?.addEventListener('click', () => gradeActiveQuiz(ctx));
    body.querySelectorAll('.ss-cite-link').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (global.HelixReader) {
          closeModal();
          global.HelixReader.jumpToCitation(Number(btn.dataset.citeCh), Number(btn.dataset.citeP));
        }
      });
    });
  }

  function gradeActiveQuiz(ctx) {
    const qz = uiState.quizActive;
    if (!qz || qz.submitted) return;
    if (qz.timerHandle) {
      clearInterval(qz.timerHandle);
      qz.timerHandle = null;
    }
    let score = 0;
    const s = loadStore();
    const bookId = ctx.book.id;
    const missedIds = new Set((s.stats.incorrectPool || []).map((x) => x.prompt));

    for (const q of qz.questions) {
      const ans = String(qz.answers[q.id] || '').trim().toLowerCase();
      const expected = String(q.answer || '').trim().toLowerCase();
      const ok = ans === expected;
      if (ok) {
        score += 1;
        s.stats.incorrectPool = (s.stats.incorrectPool || []).filter((x) => x.prompt !== q.prompt);
      } else if (!missedIds.has(q.prompt)) {
        missedIds.add(q.prompt);
        s.stats.incorrectPool.unshift({ ...q, bookId });
      }
      const curChIdx = getChapterIdx(ctx);
      const chKey = `${bookId}:ch:${q.sourceRef ? q.sourceRef.chIdx : curChIdx}`;
      if (!s.stats.topicMastery[chKey]) {
        s.stats.topicMastery[chKey] = {
          label: `Ch. ${(q.sourceRef ? q.sourceRef.chIdx : curChIdx) + 1}`,
          bookId,
          chIdx: q.sourceRef ? q.sourceRef.chIdx : curChIdx,
          correct: 0,
          total: 0
        };
      }
      s.stats.topicMastery[chKey].total += 1;
      if (ok) s.stats.topicMastery[chKey].correct += 1;
    }

    s.stats.incorrectPool = (s.stats.incorrectPool || []).slice(0, 40);
    recordStudyActivity(s, score, qz.questions.length);
    s.stats.sessions.unshift({
      ts: Date.now(),
      bookId,
      mode: qz.timed ? 'timed-exam' : 'quiz',
      score,
      total: qz.questions.length
    });
    s.stats.sessions = s.stats.sessions.slice(0, 50);
    saveStore(s);

    qz.submitted = true;
    qz.score = score;
    renderBody();
  }

  function renderMapTab(body, ctx, h) {
    const mapRes = extractKnowledgeMap(ctx);
    if (!mapRes.ok) {
      body.innerHTML = `<div class="ss-empty-box">Not enough accessed concepts to build a knowledge map yet. Read more passages first.</div>`;
      return;
    }
    const { nodes, edges } = mapRes;
    const w = 680;
    const hPx = 320;
    const cx = w / 2;
    const cy = hPx / 2;

    const coords = {};
    nodes.forEach((n, idx) => {
      const ang = (idx / nodes.length) * Math.PI * 2;
      const rad = idx === 0 ? 0 : (idx % 2 === 0 ? 115 : 75);
      coords[n.id] = {
        x: Math.round(cx + Math.cos(ang) * rad),
        y: Math.round(cy + Math.sin(ang) * rad)
      };
    });

    const selected = nodes.find((n) => n.id === uiState.mapSelectedNodeId) || nodes[0];

    body.innerHTML = `
      <div class="ss-map-layout">
        <div class="ss-map-svg-wrap">
          <svg viewBox="0 0 ${w} ${hPx}" class="ss-map-svg" role="img" aria-label="Interactive Knowledge Concept Map">
            ${edges.map((e) => {
              const a = coords[e.from];
              const b = coords[e.to];
              if (!a || !b) return '';
              return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${e.confirmed ? '#d6b16a' : 'rgba(214,177,106,0.38)'}" stroke-width="${e.confirmed ? 2.2 : 1.4}" stroke-dasharray="${e.confirmed ? '' : '4 3'}" />`;
            }).join('')}
            ${nodes.map((n) => {
              const pt = coords[n.id];
              const isSel = selected && selected.id === n.id;
              return `
                <g class="ss-map-node" data-km-id="${h.escapeHtml(n.id)}" style="cursor:pointer;">
                  <circle cx="${pt.x}" cy="${pt.y}" r="${isSel ? 22 : 16}" fill="${isSel ? '#2d7a59' : '#133728'}" stroke="#d6b16a" stroke-width="${isSel ? 2.5 : 1.3}" />
                  <text x="${pt.x}" y="${pt.y + 30}" text-anchor="middle" fill="#f3ecde" font-size="11">${h.escapeHtml(n.label.slice(0, 14))}</text>
                </g>
              `;
            }).join('')}
          </svg>
        </div>
        <div class="ss-map-side">
          <div style="font-size:0.72rem; font-weight:700; opacity:0.75; margin-bottom:0.35rem;">CONCEPT INSPECTOR (${nodes.length} NODES · ${edges.length} LINKS)</div>
          ${selected ? `
            <div class="ss-map-card">
              <h4>${h.escapeHtml(selected.label)}</h4>
              <div style="font-size:0.76rem; opacity:0.8; margin-bottom:0.45rem;">Mentions in accessed text: ${selected.mentions}</div>
              ${selected.snippets.map((sn) => `
                <div class="ss-map-snip">
                  <p>${h.escapeHtml(sn.text)}…</p>
                  <button type="button" class="ss-cite-link" data-cite-ch="${sn.chIdx}" data-cite-p="${sn.paraIdx}">Jump to Ch. ${sn.chIdx + 1} · ¶${sn.paraIdx + 1}</button>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>
      </div>
    `;

    body.querySelectorAll('[data-km-id]').forEach((g) => {
      g.addEventListener('click', () => {
        uiState.mapSelectedNodeId = g.dataset.kmId;
        renderBody();
      });
    });
    body.querySelectorAll('.ss-cite-link').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (global.HelixReader) {
          closeModal();
          global.HelixReader.jumpToCitation(Number(btn.dataset.citeCh), Number(btn.dataset.citeP));
        }
      });
    });
  }

  function renderNotesTab(body, ctx, store, bookId, h) {
    const notes = store.notes[bookId] || [];
    const highlights = (global.HelixApp?.state?.highlights?.[bookId]) || [];

    body.innerHTML = `
      <div class="ss-toolbar">
        <button type="button" class="btn-primary btn-sm" id="ss-note-ai-btn">✨ Draft Chapter Summary</button>
        <button type="button" class="btn-secondary btn-sm" id="ss-note-hl-btn">🖍️ Import Highlights (${highlights.length})</button>
        <button type="button" class="btn-secondary btn-sm" id="ss-note-exp-md">⬇ Export Markdown</button>
        <button type="button" class="btn-secondary btn-sm" id="ss-note-exp-json">⬇ Export JSON</button>
      </div>
      <form id="ss-note-form" class="ss-manual-form">
        <div class="ss-form-row">
          <select id="ss-note-cat" class="ss-select">
            <option value="summary">Chapter Summary</option>
            <option value="revision">Revision Note</option>
            <option value="definition">Definition</option>
            <option value="formula">Formula</option>
            <option value="concept">Concept Explanation</option>
            <option value="personal">Personal Study Note</option>
          </select>
          <input type="text" id="ss-note-text" class="ss-input" placeholder="Write a study note, formula, or definition..." required />
          <button type="submit" class="btn-primary btn-sm">Save Note</button>
        </div>
      </form>
      <div id="ss-export-preview" style="display:none; margin:0.6rem 0;"></div>
      <div class="ss-notes-list">
        ${notes.length ? notes.map((n) => `
          <div class="ss-note-item">
            <div class="ss-note-head">
              <span>${h.escapeHtml(n.category.toUpperCase())} · ${h.escapeHtml(n.sourceRef?.label || 'General')} · ${h.escapeHtml(n.engine || 'manual')}</span>
              <button type="button" class="btn-secondary btn-sm" data-del-note="${h.escapeHtml(n.id)}">✕</button>
            </div>
            <p>${h.escapeHtml(n.text)}</p>
          </div>
        `).join('') : '<div class="ss-empty-box">No study notes saved for this edition yet.</div>'}
      </div>
    `;

    document.getElementById('ss-note-ai-btn')?.addEventListener('click', async () => {
      const res = await generateStudyNoteWithAI(ctx);
      if (res && res.text) {
        const s = loadStore();
        if (!s.notes[bookId]) s.notes[bookId] = [];
        s.notes[bookId].unshift({
          id: `sn-${Date.now()}`,
          category: 'summary',
          text: res.text,
          engine: res.engine,
          sourceRef: { chIdx: getChapterIdx(ctx), paraIdx: 0, label: `Ch. ${getChapterIdx(ctx) + 1}` },
          createdAt: Date.now()
        });
        saveStore(s);
        renderBody();
      }
    });

    document.getElementById('ss-note-hl-btn')?.addEventListener('click', () => {
      if (!highlights.length) return;
      const s = loadStore();
      if (!s.notes[bookId]) s.notes[bookId] = [];
      for (const hl of highlights.slice(0, 10)) {
        s.notes[bookId].unshift({
          id: `sn-hl-${Date.now()}-${Math.random()}`,
          category: 'revision',
          text: `"${String(hl.text || '').slice(0, 200)}"${hl.note ? ` — ${hl.note}` : ''}`,
          engine: 'highlight',
          sourceRef: { chIdx: hl.chapterIdx || 0, paraIdx: 0, label: `Ch. ${(hl.chapterIdx || 0) + 1}` },
          createdAt: Date.now()
        });
      }
      saveStore(s);
      renderBody();
    });

    const showExport = (fmt) => {
      const box = document.getElementById('ss-export-preview');
      if (!box) return;
      const content = exportStudyMaterials(bookId, fmt);
      box.style.display = 'block';
      box.innerHTML = `<pre class="ss-export-pre">${h.escapeHtml(content)}</pre>`;
    };
    document.getElementById('ss-note-exp-md')?.addEventListener('click', () => showExport('markdown'));
    document.getElementById('ss-note-exp-json')?.addEventListener('click', () => showExport('json'));

    document.getElementById('ss-note-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const cat = document.getElementById('ss-note-cat')?.value || 'personal';
      const txt = document.getElementById('ss-note-text')?.value.trim();
      if (!txt) return;
      const s = loadStore();
      if (!s.notes[bookId]) s.notes[bookId] = [];
      s.notes[bookId].unshift({
        id: `sn-${Date.now()}`,
        category: cat,
        text: txt,
        engine: 'manual',
        sourceRef: { chIdx: getChapterIdx(ctx), paraIdx: 0, label: `Ch. ${getChapterIdx(ctx) + 1}` },
        createdAt: Date.now()
      });
      saveStore(s);
      renderBody();
    });

    body.querySelectorAll('[data-del-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = loadStore();
        s.notes[bookId] = (s.notes[bookId] || []).filter((n) => n.id !== btn.dataset.delNote);
        saveStore(s);
        renderBody();
      });
    });
  }

  function renderAnalyticsTab(body, ctx, store, bookId, h) {
    const st = store.stats;
    const acc = st.totalAnswered > 0 ? Math.round((st.totalCorrect / st.totalAnswered) * 100) : 0;
    const cards = store.flashcards[bookId] || [];
    const dueCount = cards.filter((c) => !c.nextReviewAt || c.nextReviewAt <= Date.now()).length;
    const masteryList = Object.values(st.topicMastery || {}).filter((t) => t.bookId === bookId);
    const weakTopics = masteryList.filter((t) => t.total > 0 && (t.correct / t.total) < 0.7);

    body.innerHTML = `
      <div class="ss-stats-grid">
        <div class="ss-stat-card"><span>Daily Goal</span><strong>${st.todayCount} / ${st.dailyGoal}</strong></div>
        <div class="ss-stat-card"><span>Study Streak</span><strong>${st.streakDays} day${st.streakDays === 1 ? '' : 's'}</strong></div>
        <div class="ss-stat-card"><span>Quiz Accuracy</span><strong>${acc}% (${st.totalCorrect}/${st.totalAnswered})</strong></div>
        <div class="ss-stat-card"><span>Cards Due Now</span><strong>${dueCount} / ${cards.length}</strong></div>
      </div>

      <div class="ss-toolbar" style="margin-top:0.75rem;">
        <label>Daily Goal
          <input type="number" id="ss-goal-inp" class="ss-input" style="width:80px;" min="1" max="200" value="${st.dailyGoal}" />
        </label>
        <button type="button" class="btn-secondary btn-sm" id="ss-goal-save-btn">Update Goal</button>
      </div>

      <div class="ss-analytics-cols">
        <div>
          <h4>Topic Mastery (${masteryList.length})</h4>
          ${masteryList.length ? masteryList.map((m) => {
            const pct = m.total > 0 ? Math.round((m.correct / m.total) * 100) : 0;
            return `<div class="ss-mastery-row"><span>${h.escapeHtml(m.label)}</span><div class="ss-bar"><span style="width:${pct}%"></span></div><strong>${pct}%</strong></div>`;
          }).join('') : '<p style="font-size:0.8rem; opacity:0.75;">Complete a quiz to track genuine topic mastery.</p>'}
        </div>
        <div>
          <h4>Revision Recommendations</h4>
          ${weakTopics.length
            ? weakTopics.map((w) => `<div class="ss-rec-item">Review <strong>${h.escapeHtml(w.label)}</strong> (accuracy ${Math.round((w.correct / w.total) * 100)}%).</div>`).join('')
            : `<div class="ss-rec-item">${dueCount > 0 ? `${dueCount} flashcard(s) due for spaced-repetition review.` : 'All caught up! Try an adaptive difficulty quiz.'}</div>`}
        </div>
      </div>
    `;

    document.getElementById('ss-goal-save-btn')?.addEventListener('click', () => {
      const val = Math.max(1, Math.min(200, Number(document.getElementById('ss-goal-inp')?.value) || 15));
      const s = loadStore();
      s.stats.dailyGoal = val;
      saveStore(s);
      renderBody();
    });
  }

  function openModal(tab) {
    if (tab) uiState.activeTab = tab;
    const modal = ensureModalShell();
    modal.classList.add('show');
    renderBody();
  }

  function closeModal() {
    if (uiState.quizActive?.timerHandle) {
      clearInterval(uiState.quizActive.timerHandle);
      uiState.quizActive.timerHandle = null;
    }
    const modal = document.getElementById('study-studio-modal');
    if (modal) modal.classList.remove('show');
  }

  global.addEventListener('keydown', (e) => {
    const modal = document.getElementById('study-studio-modal');
    if (e.key === 'Escape' && modal && modal.classList.contains('show')) {
      closeModal();
    }
  });

  global.HelixStudyStudio = {
    openModal,
    closeModal,
    extractGroundedFlashcards,
    generateGroundedQuiz,
    extractKnowledgeMap,
    applySm2Review,
    recommendDifficulty,
    exportStudyMaterials,
    getStore: loadStore,
    getUiState: () => ({ ...uiState })
  };
})(window);
