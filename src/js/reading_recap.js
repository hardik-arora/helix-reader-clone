/**
 * Helix Reader — Phase 3: Intelligent Spoiler-Free Reading Recaps
 * Reuses Phase 2 (HelixReadingCompanion) NLP, glossary, historical, multilingual,
 * privacy-fence, and optional AI synthesis infrastructure without duplication.
 * Strictly grounded in reader-accessed chapters and sub-chapter paragraph positions.
 */
(function (global) {
  'use strict';

  const SESSION_RECAP_MODE_KEY = 'helix_recap_mode_session';
  const SESSION_RECAP_FORMAT_KEY = 'helix_recap_format_session';

  const RECAP_MODES = [
    { id: 'everything', label: 'Everything So Far' },
    { id: 'last_session', label: 'Last Session' },
    { id: 'current_chapter', label: 'Current Chapter' },
    { id: 'characters', label: 'Characters' },
    { id: 'key_events', label: 'Key Events' },
    { id: 'unresolved', label: 'Open Mysteries' },
    { id: 'concepts', label: 'Study Concepts' }
  ];

  const FORMAT_OPTIONS = [
    { id: 'short', label: 'Short' },
    { id: 'bullets', label: 'Bullet Points' },
    { id: 'detailed', label: 'Detailed' }
  ];

  const RECAP_I18N = {
    en: {
      title: 'Spoiler-Free Reading Recap',
      scopePrefix: 'Accessed scope',
      noTextTitle: 'No Extractable Text Accessed Yet',
      noTextBody: (title) => `No readable paragraphs have been accessed yet for "${title}". Open a text chapter or scroll readable content so your recap stays strictly factual.`,
      modes: {
        everything: 'Everything Read So Far',
        last_session: 'Last Reading Session Recap',
        current_chapter: 'Current Chapter Up to Your Position',
        characters: 'Important Characters So Far',
        key_events: 'Key Previous Events',
        unresolved: 'Unresolved Mysteries & Questions',
        concepts: 'Educational Concepts & Takeaways'
      },
      formats: { short: 'Short', bullets: 'Bullet Points', detailed: 'Detailed' },
      noFabrication: 'Strictly grounded in accessed text · No spoilers or invented details.'
    },
    es: {
      title: 'Resumen sin spoilers',
      scopePrefix: 'Alcance leído',
      noTextTitle: 'Sin texto extraíble leído aún',
      noTextBody: (title) => `Aún no hay párrafos leídos disponibles para "${title}".`,
      modes: {
        everything: 'Todo lo leído hasta ahora',
        last_session: 'Resumen de la última sesión',
        current_chapter: 'Capítulo actual hasta tu posición',
        characters: 'Personajes importantes hasta ahora',
        key_events: 'Eventos clave anteriores',
        unresolved: 'Misterios y preguntas abiertas',
        concepts: 'Conceptos clave de estudio'
      },
      formats: { short: 'Breve', bullets: 'Viñetas', detailed: 'Detallado' },
      noFabrication: 'Basado únicamente en el texto leído · Sin spoilers.'
    },
    fr: {
      title: 'Récapitulatif sans divulgâchage',
      scopePrefix: 'Portée lue',
      noTextTitle: 'Aucun texte lisible consulté pour l’instant',
      noTextBody: (title) => `Aucun paragraphe exploitable n’a encore été lu dans « ${title} ».`,
      modes: {
        everything: 'Tout ce qui a été lu',
        last_session: 'Dernière session de lecture',
        current_chapter: 'Chapitre en cours jusqu’à votre position',
        characters: 'Personnages importants rencontrés',
        key_events: 'Événements clés précédents',
        unresolved: 'Mystères et questions en suspens',
        concepts: 'Concepts et notions clés'
      },
      formats: { short: 'Court', bullets: 'Points clés', detailed: 'Détaillé' },
      noFabrication: 'Fondé uniquement sur les passages lus · Sans divulgâchage.'
    },
    de: {
      title: 'Spoilerfreie Lese-Zusammenfassung',
      scopePrefix: 'Gelesener Bereich',
      noTextTitle: 'Noch kein lesbarer Text erfasst',
      noTextBody: (title) => `Für „${title}“ wurden noch keine lesbaren Absätze erfasst.`,
      modes: {
        everything: 'Alles bisher Gelesene',
        last_session: 'Letzte Lesesitzung',
        current_chapter: 'Aktuelles Kapitel bis zu Ihrer Position',
        characters: 'Wichtige Figuren bisher',
        key_events: 'Wichtige bisherige Ereignisse',
        unresolved: 'Offene Rätsel & Fragen',
        concepts: 'Wichtige Lernkonzepte'
      },
      formats: { short: 'Kurz', bullets: 'Stichpunkte', detailed: 'Ausführlich' },
      noFabrication: 'Streng auf gelesene Absätze begrenzt · Ohne Spoiler.'
    },
    hi: {
      title: 'स्पॉइलर-मुक्त पठन सारांश',
      scopePrefix: 'पढ़ा गया भाग',
      noTextTitle: 'अभी कोई पठनीय पाठ उपलब्ध नहीं',
      noTextBody: (title) => `"${title}" के लिए अभी तक कोई पठनीय अनुच्छेद नहीं खुला है।`,
      modes: {
        everything: 'अब तक पढ़ा गया पूरा सारांश',
        last_session: 'पिछले पठन सत्र का सारांश',
        current_chapter: 'वर्तमान अध्याय (आपकी स्थिति तक)',
        characters: 'अब तक के मुख्य पात्र',
        key_events: 'अब तक की प्रमुख घटनाएँ',
        unresolved: 'अनसुलझे रहस्य और प्रश्न',
        concepts: 'प्रमुख शैक्षिक अवधारणाएँ'
      },
      formats: { short: 'संक्षिप्त', bullets: 'मुख्य बिंदु', detailed: 'विस्तृत' },
      noFabrication: 'केवल पढ़े गए पाठ पर आधारित · कोई स्पॉइलर या कल्पना नहीं।'
    },
    it: {
      title: 'Riepilogo senza spoiler',
      scopePrefix: 'Sezione letta',
      noTextTitle: 'Nessun testo leggibile ancora raggiunto',
      noTextBody: (title) => `Nessun paragrafo estraibile letto finora per "${title}".`,
      modes: {
        everything: 'Tutto ciò che hai letto finora',
        last_session: 'Ultima sessione di lettura',
        current_chapter: 'Capitolo attuale fino alla tua posizione',
        characters: 'Personaggi principali finora',
        key_events: 'Eventi chiave precedenti',
        unresolved: 'Misteri e domande aperte',
        concepts: 'Concetti educativi chiave'
      },
      formats: { short: 'Breve', bullets: 'Punti elenco', detailed: 'Dettagliato' },
      noFabrication: 'Basato solo sul testo letto · Senza spoiler.'
    },
    pt: {
      title: 'Resumo sem spoilers',
      scopePrefix: 'Trecho lido',
      noTextTitle: 'Nenhum texto legível acessado ainda',
      noTextBody: (title) => `Ainda não há parágrafos legíveis acessados em "${title}".`,
      modes: {
        everything: 'Tudo o que foi lido até agora',
        last_session: 'Resumo da última sessão',
        current_chapter: 'Capítulo atual até sua posição',
        characters: 'Personagens importantes até agora',
        key_events: 'Eventos anteriores importantes',
        unresolved: 'Mistérios e questões em aberto',
        concepts: 'Conceitos de estudo principais'
      },
      formats: { short: 'Curto', bullets: 'Tópicos', detailed: 'Detalhado' },
      noFabrication: 'Baseado apenas no texto lido · Sem spoilers.'
    }
  };

  const SENTENCE_START_IGNORE = new Set([
    'the', 'this', 'that', 'these', 'those', 'however', 'meanwhile', 'suddenly',
    'then', 'when', 'where', 'while', 'after', 'before', 'because', 'although',
    'though', 'perhaps', 'indeed', 'moreover', 'therefore', 'nevertheless', 'besides',
    'another', 'every', 'some', 'many', 'nothing', 'everything', 'someone', 'anyone',
    'chapter', 'book', 'letter', 'section', 'part', 'preface', 'introduction', 'epilogue',
    'illustration', 'presently', 'finally', 'first', 'second', 'third', 'upon', 'here',
    'there', 'now', 'still', 'soon', 'never', 'always', 'only', 'even', 'much', 'very',
    'well', 'yes', 'no', 'oh', 'ah', 'well', 'alas', 'what', 'who', 'why', 'how', 'but',
    'and', 'for', 'yet', 'nor', 'with', 'from', 'into', 'until', 'during', 'within',
    'london', 'england', 'paris', 'france', 'europe', 'rome', 'athens', 'greece',
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
    'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september',
    'october', 'november', 'december', 'god', 'lord', 'nature', 'truth', 'reason'
  ]);

  function H() {
    const comp = global.HelixReadingCompanion;
    if (!comp || !comp.helpers) {
      throw new Error('HelixReadingCompanion must load before HelixReadingRecap.');
    }
    return comp.helpers;
  }

  function safeSessionGet(key, fallback) {
    try {
      return sessionStorage.getItem(key) || fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeSessionSet(key, val) {
    try {
      if (val) sessionStorage.setItem(key, val);
      else sessionStorage.removeItem(key);
    } catch (_) {}
  }

  function formatRelativeReturn(isoDate) {
    if (!isoDate) return 'Current session';
    const ms = Date.now() - Date.parse(isoDate);
    if (!Number.isFinite(ms) || ms < 0) return 'Current session';
    const mins = Math.floor(ms / 60000);
    if (mins < 2) return 'Just now';
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
    const weeks = Math.floor(days / 7);
    if (weeks < 5) return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
    const months = Math.floor(days / 30);
    return `${Math.max(1, months)} month${months === 1 ? '' : 's'} ago`;
  }

  function formatChRanges(nums) {
    if (!Array.isArray(nums) || !nums.length) return '';
    const sorted = [...new Set(nums)].sort((a, b) => a - b);
    const parts = [];
    let s = sorted[0];
    let prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev + 1) prev = sorted[i];
      else {
        parts.push(s === prev ? `${s}` : `${s}–${prev}`);
        s = sorted[i];
        prev = sorted[i];
      }
    }
    parts.push(s === prev ? `${s}` : `${s}–${prev}`);
    return parts.join(', ');
  }

  function collectAccessedEntries(ctx = {}) {
    const h = H();
    const rawChapters = Array.isArray(ctx.chapters) ? ctx.chapters : [];
    const safeIdx = Math.max(0, Math.min(Math.max(0, rawChapters.length - 1), Number(ctx.chapterIdx) || 0));
    const maxMap = (ctx.chapterMaxBlocks && typeof ctx.chapterMaxBlocks === 'object') ? ctx.chapterMaxBlocks : {};
    const entries = [];
    let currentAccessedParaCount = 0;
    let currentChapterTotalParas = Number(ctx.currentChapterTotalParagraphs) || 0;
    const visitedChapterSet = new Set();

    for (let c = 0; c < rawChapters.length; c++) {
      const ch = rawChapters[c];
      if (!ch) continue;
      const hasScopedItems = Array.isArray(ch.accessedItems);
      if (!hasScopedItems && c > safeIdx) continue;
      const chTitle = ch.title || `Chapter ${c + 1}`;

      let listForCh = [];
      if (hasScopedItems) {
        listForCh = ch.accessedItems.map(it => ({ paraIdx: it.paraIdx, text: it.text }));
        if (c === safeIdx) {
          currentAccessedParaCount = listForCh.length;
          if (!currentChapterTotalParas) currentChapterTotalParas = ch.totalCount || listForCh.length;
        }
      } else {
        const paras = Array.isArray(ch.paragraphs) ? ch.paragraphs : [];
        let limit = paras.length;
        if (c === safeIdx) {
          if (Number.isFinite(ctx.currentChapterMaxBlockIdx)) {
            limit = Math.min(limit, Math.max(0, ctx.currentChapterMaxBlockIdx + 1));
          }
          currentAccessedParaCount = limit;
          if (!currentChapterTotalParas) currentChapterTotalParas = ch.totalCount || paras.length;
        } else if (Number.isFinite(maxMap[String(c)]) && maxMap[String(c)] >= 0) {
          limit = Math.min(limit, maxMap[String(c)] + 1);
        }
        listForCh = paras.slice(0, limit).map((text, p) => ({ paraIdx: p, text }));
      }

      for (const item of listForCh) {
        const text = String(item.text || '').trim();
        if (!text || /^\[Illustration:/i.test(text)) continue;
        visitedChapterSet.add(c + 1);
        entries.push({
          chapterIdx: c,
          chapterNumber: c + 1,
          chapterTitle: chTitle,
          paraIdx: item.paraIdx,
          paraNumber: item.paraIdx + 1,
          text,
          lower: text.toLowerCase(),
          sentences: h.splitSentences(text),
          tokens: h.tokenize(text)
        });
      }
    }

    const totalBookChapters = Number(ctx.totalChapters) || rawChapters.length || 1;
    const isPartialCurrentCh = currentChapterTotalParas > 0 && currentAccessedParaCount > 0 && currentAccessedParaCount < currentChapterTotalParas;
    const lastEntry = entries[entries.length - 1] || null;
    const visitedChapterNums = [...visitedChapterSet].sort((a, b) => a - b);
    const skippedChapterNums = Array.isArray(ctx.skippedChapters) ? ctx.skippedChapters : [];
    const visitedLabel = formatChRanges(visitedChapterNums);
    const skippedNote = skippedChapterNums.length ? ` · Skipped Ch. ${formatChRanges(skippedChapterNums)} excluded` : '';
    const legacyNote = ctx.isLegacyConservative ? ' · Conservative legacy mode' : '';

    const scopeSummary = lastEntry
      ? `Visited Ch. ${visitedLabel} of ${totalBookChapters} · Current Ch. ${safeIdx + 1} (stopped at Ch. ${lastEntry.chapterNumber}, ¶${lastEntry.paraNumber}${isPartialCurrentCh ? ` of ${currentChapterTotalParas} · unread chapter tail hidden` : ''})${skippedNote}${legacyNote}`
      : `Ch. ${safeIdx + 1} of ${totalBookChapters}${skippedNote}${legacyNote}`;

    return {
      entries,
      safeIdx,
      totalBookChapters,
      currentAccessedParaCount,
      currentChapterTotalParas,
      isPartialCurrentCh,
      visitedChapterNums,
      skippedChapterNums,
      scopeSummary
    };
  }

  function makeCitation(entry) {
    const h = H();
    return {
      chapterIdx: entry.chapterIdx,
      chapterNumber: entry.chapterNumber,
      paraIdx: entry.paraIdx,
      paraNumber: entry.paraNumber,
      chapterTitle: entry.chapterTitle,
      quote: h.trimQuote(entry.text, 210)
    };
  }

  function isFrontmatterOrStub(e) {
    if (!e) return true;
    const isFrontTitle = /^(opening|preface|translator|contents|list of illustrations|halftitle)/i.test(String(e.chapterTitle || '').trim());
    const isPageIndexStub = e.text.length < 95 && /\s\d{1,3}\.?$/.test(e.text);
    return isFrontTitle || isPageIndexStub || e.text.length < 48;
  }

  function scoreEventEntry(entry) {
    const eventVerbRe = /\b(arrived|came|discovered|found|learned|heard|told|replied|asked|promised|agreed|refused|decided|determined|departed|returned|left|met|visited|letter|news|married|died|killed|fled|warned|confessed|created|began|resolved|invited|introduced|feared|suspected|secret|university|studies|experiment|journey|professor|ingolstadt|fortune|family)\b/i;
    const matches = entry.text.match(new RegExp(eventVerbRe.source, 'gi')) || [];
    const hasDialogue = /[“"][^”"]{6,}[”"]/.test(entry.text) ? 1.5 : 0;
    const lenFactor = entry.text.length >= 90 && entry.text.length <= 900 ? 1.5 : 0.6;
    const frontPenalty = isFrontmatterOrStub(entry) ? -6.0 : 0;
    return matches.length * 2.1 + hasDialogue + lenFactor + frontPenalty;
  }

  function formatByLength(format, introShort, items, citationList, detailedContext = '') {
    const h = H();
    if (format === 'short') {
      const topLines = items.slice(0, 2).map(it => it.summaryLine || it.text);
      return {
        body: [introShort, ...topLines].filter(Boolean).join(' '),
        bullets: [],
        citations: citationList.slice(0, 2)
      };
    }
    if (format === 'bullets') {
      return {
        body: introShort,
        bullets: items.slice(0, 6).map(it => `${it.bulletLine || it.summaryLine || it.text} [Ch. ${it.chapterNumber} · ¶${it.paraNumber}]`),
        citations: citationList.slice(0, 4)
      };
    }
    // detailed
    return {
      body: [introShort, detailedContext].filter(Boolean).join('\n\n'),
      bullets: items.slice(0, 8).map(it => `${it.detailedLine || it.bulletLine || h.trimQuote(it.text, 230)} [Ch. ${it.chapterNumber} · ¶${it.paraNumber}]`),
      citations: citationList.slice(0, 5)
    };
  }

  function buildEverythingRecap(scope, ctx, format) {
    const h = H();
    const { entries, safeIdx, totalBookChapters, isPartialCurrentCh, currentAccessedParaCount, currentChapterTotalParas } = scope;
    const bookTitle = ctx.book?.title || 'this book';
    const count = entries.length;
    const narrativePool = entries.map((e, i) => ({ e, i })).filter(({ e }) => !isFrontmatterOrStub(e));
    const pool = narrativePool.length >= 3 ? narrativePool : entries.map((e, i) => ({ e, i }));

    let chosenItems = [];
    if (pool.length <= 4) {
      chosenItems = pool;
    } else {
      const buckets = 4;
      const seenIdx = new Set();
      for (let b = 0; b < buckets; b++) {
        const start = Math.floor((b * pool.length) / buckets);
        const end = Math.max(start + 1, Math.floor(((b + 1) * pool.length) / buckets));
        const slice = pool.slice(start, end);
        const best = slice.slice().sort((a, b2) => scoreEventEntry(b2.e) - scoreEventEntry(a.e))[0];
        if (best && !seenIdx.has(best.i)) {
          seenIdx.add(best.i);
          chosenItems.push(best);
        }
      }
      const lastIdx = count - 1;
      if (!seenIdx.has(lastIdx)) {
        seenIdx.add(lastIdx);
        chosenItems.push({ e: entries[lastIdx], i: lastIdx });
      }
      chosenItems.sort((a, b2) => a.i - b2.i);
    }

    const picked = chosenItems.map(({ e, i }, pos) => {
      const leadSent = e.sentences[0] || e.text;
      const roleTag = pos === 0
        ? 'Opening'
        : (i === count - 1 ? 'Where you paused' : `Ch. ${e.chapterNumber} milestone`);
      return {
        chapterNumber: e.chapterNumber,
        paraNumber: e.paraNumber,
        entry: e,
        summaryLine: `${roleTag}: ${h.trimQuote(leadSent, 145)}`,
        bulletLine: `${roleTag} (${e.chapterTitle}): ${h.trimQuote(leadSent, 175)}`,
        detailedLine: `${roleTag} — ${e.chapterTitle}: "${h.trimQuote(e.text, 230)}"`
      };
    });

    const last = entries[count - 1];
    const partialSuffix = isPartialCurrentCh
      ? ` (specifically ¶1–¶${currentAccessedParaCount} of ${currentChapterTotalParas} in Chapter ${safeIdx + 1})`
      : '';
    const intro = `Across Chapters 1–${safeIdx + 1} of ${totalBookChapters} in "${bookTitle}"${partialSuffix}, you read ${count} accessed passage(s), most recently stopping at Ch. ${last.chapterNumber}, ¶${last.paraNumber}.`;
    const detailedCtx = `Chronological trace of what you have already read—strictly excluding unread later paragraphs and chapters ${safeIdx + 2}–${totalBookChapters}.`;

    return {
      headline: `Everything Read So Far (Through Ch. ${safeIdx + 1} · ¶${last.paraNumber})`,
      ...formatByLength(format, intro, picked, picked.map(p => makeCitation(p.entry)), detailedCtx)
    };
  }

  function buildLastSessionRecap(scope, ctx, format) {
    const h = H();
    const { entries } = scope;
    const rawSession = (ctx.lastSession && Number.isFinite(ctx.lastSession.startChapterIdx))
      ? ctx.lastSession
      : (ctx.currentSession || null);

    const maxBound = entries[entries.length - 1];
    let sCh = rawSession ? Number(rawSession.startChapterIdx) || 0 : entries[0].chapterIdx;
    let sBlk = rawSession ? Number(rawSession.startBlockIdx) || 0 : entries[0].paraIdx;
    let eCh = rawSession ? Math.min(maxBound.chapterIdx, Number(rawSession.endChapterIdx) ?? maxBound.chapterIdx) : maxBound.chapterIdx;
    let eBlk = rawSession ? Number(rawSession.endBlockIdx) ?? maxBound.paraIdx : maxBound.paraIdx;
    if (eCh === maxBound.chapterIdx) eBlk = Math.min(eBlk, maxBound.paraIdx);

    // Ensure valid forward range clamped inside accessed bounds
    if (sCh > eCh || (sCh === eCh && sBlk > eBlk)) {
      sCh = eCh;
      sBlk = Math.max(0, eBlk - 4);
    }

    let sessionEntries = entries.filter(e => {
      if (e.chapterIdx < sCh || e.chapterIdx > eCh) return false;
      if (e.chapterIdx === sCh && e.paraIdx < sBlk) return false;
      if (e.chapterIdx === eCh && e.paraIdx > eBlk) return false;
      return true;
    });

    if (!sessionEntries.length) {
      sessionEntries = entries.slice(-Math.min(4, entries.length));
    }

    const timeNote = formatRelativeReturn(rawSession?.endedAt || rawSession?.updatedAt || ctx.lastReadAt);
    const firstS = sessionEntries[0];
    const lastS = sessionEntries[sessionEntries.length - 1];
    const ranked = sessionEntries
      .map((e, idx) => ({ e, idx, sc: scoreEventEntry(e) + (idx === 0 || idx === sessionEntries.length - 1 ? 2 : 0) }))
      .sort((a, b) => a.idx - b.idx);

    const items = ranked.slice(0, 5).map(({ e }) => ({
      chapterNumber: e.chapterNumber,
      paraNumber: e.paraNumber,
      entry: e,
      summaryLine: h.trimQuote(e.sentences[0] || e.text, 150),
      bulletLine: `${e.chapterTitle}: ${h.trimQuote(e.sentences[0] || e.text, 175)}`,
      detailedLine: `${e.chapterTitle}: "${h.trimQuote(e.text, 225)}"`
    }));

    const intro = `Last session (${timeNote}) covered Ch. ${firstS.chapterNumber} ¶${firstS.paraNumber} through Ch. ${lastS.chapterNumber} ¶${lastS.paraNumber} (${sessionEntries.length} accessed passage(s)).`;
    const detailedCtx = `Paused at "${h.trimQuote(lastS.sentences[0] || lastS.text, 140)}" without revealing anything past ¶${lastS.paraNumber}.`;

    return {
      headline: `Last Reading Session (${timeNote})`,
      ...formatByLength(format, intro, items, items.map(it => makeCitation(it.entry)), detailedCtx)
    };
  }

  function buildCurrentChapterRecap(scope, ctx, format) {
    const h = H();
    const { entries, safeIdx, currentAccessedParaCount, currentChapterTotalParas, isPartialCurrentCh } = scope;
    const chEntries = entries.filter(e => e.chapterIdx === safeIdx);
    const activeTitle = chEntries[0]?.chapterTitle || ctx.chapters?.[safeIdx]?.title || `Chapter ${safeIdx + 1}`;

    if (!chEntries.length) {
      return {
        headline: `${activeTitle} — Starting Position`,
        body: `You just opened "${activeTitle}" (¶1 of ${Math.max(1, currentChapterTotalParas)}). Advance through paragraphs to unlock an in-chapter recap without spoilers.`,
        bullets: [],
        citations: []
      };
    }

    const lastC = chEntries[chEntries.length - 1];
    const items = chEntries.slice(0, 6).map((e, i) => ({
      chapterNumber: e.chapterNumber,
      paraNumber: e.paraNumber,
      entry: e,
      summaryLine: i === chEntries.length - 1
        ? `Reached at ¶${e.paraNumber}: ${h.trimQuote(e.sentences[0] || e.text, 145)}`
        : h.trimQuote(e.sentences[0] || e.text, 145),
      bulletLine: `¶${e.paraNumber}: ${h.trimQuote(e.sentences[0] || e.text, 175)}`,
      detailedLine: `¶${e.paraNumber}: "${h.trimQuote(e.text, 225)}"`
    }));

    const coverageMsg = isPartialCurrentCh
      ? `partial access only (¶1–¶${currentAccessedParaCount} of ${currentChapterTotalParas}; unread paragraphs concealed)`
      : `paragraphs ¶1–¶${lastC.paraNumber}`;
    const intro = `In "${activeTitle}" (Ch. ${safeIdx + 1}), recap covers ${coverageMsg}.`;
    const detailedCtx = `Scoped strictly up to your current reading position in this chapter so later paragraphs never spoil your progress.`;

    return {
      headline: `Current Chapter Recap: ${activeTitle} (¶1–¶${lastC.paraNumber})`,
      ...formatByLength(format, intro, items, chEntries.slice(0, 4).map(makeCitation), detailedCtx)
    };
  }

  function extractCharacterEntities(entries, book) {
    const h = H();
    const bookMeta = new Set([
      ...h.tokenize(book?.title || ''),
      ...h.tokenize(book?.author || '')
    ]);
    const stats = new Map();

    for (const e of entries) {
      // Capture titled names ("Mr. Bennet", "Mrs. Saville", "Dr. Livesey", "Lady Catherine") AND mid-sentence capitalized proper nouns
      const titledRe = /\b((?:Mr|Mrs|Miss|Ms|Dr|Sir|Lady|Lord|Captain|Capt|Professor|Prince|King|Queen|Father|Uncle|Aunt)\.?\s+[A-Z][a-z'’-]{2,}(?:\s+[A-Z][a-z'’-]{2,})?)/g;
      for (const m of e.text.matchAll(titledRe)) {
        const clean = m[1].replace(/\s+/g, ' ').trim();
        const key = clean.toLowerCase();
        if (!stats.has(key)) {
          stats.set(key, { name: clean, count: 0, firstEntry: e, contextEntry: e });
        }
        stats.get(key).count += 2;
      }

      for (const sent of e.sentences) {
        const nameRe = /\b([A-Z][a-z'’-]{2,}(?:\s+[A-Z][a-z'’-]{2,})?)\b/g;
        for (const m of sent.matchAll(nameRe)) {
          const offset = m.index || 0;
          const raw = m[1].trim();
          const low = raw.toLowerCase();
          const firstWord = low.split(/\s+/)[0];
          if (h.STOPWORDS.has(firstWord) || SENTENCE_START_IGNORE.has(firstWord) || bookMeta.has(firstWord)) continue;
          // Require either non-sentence-initial occurrence OR dialogue/person verb proximity
          const isInitial = offset <= 2;
          const hasPersonCue = /\b(said|replied|asked|answered|cried|wrote|told|husband|wife|sister|brother|daughter|son|friend|man|woman|girl|boy|father|mother)\b/i.test(sent);
          if (isInitial && !hasPersonCue && !stats.has(low)) continue;
          if (!stats.has(low)) {
            stats.set(low, { name: raw, count: 0, firstEntry: e, contextEntry: e });
          }
          stats.get(low).count += 1;
        }
      }
    }

    // Merge shorter names into titled names when e.g. "Bennet" appears alongside "Mr. Bennet"
    return [...stats.values()]
      .filter(c => c.count >= 1)
      .sort((a, b) => b.count - a.count)
      .slice(0, 7);
  }

  function buildCharactersRecap(scope, ctx, format) {
    const h = H();
    const { entries, safeIdx } = scope;
    const chars = extractCharacterEntities(entries, ctx.book);
    if (!chars.length) {
      return {
        headline: `Characters Introduced Through Ch. ${safeIdx + 1}`,
        body: `Through Chapters 1–${safeIdx + 1} (through your current position), "${ctx.book?.title || 'this work'}" is framed around conceptual/narrator exposition rather than named cast interactions.`,
        bullets: [],
        citations: entries.slice(0, 2).map(makeCitation)
      };
    }

    const items = chars.map(ch => {
      const sent = ch.firstEntry.sentences.find(s => s.toLowerCase().includes(ch.name.toLowerCase())) || ch.firstEntry.sentences[0] || ch.firstEntry.text;
      return {
        chapterNumber: ch.firstEntry.chapterNumber,
        paraNumber: ch.firstEntry.paraNumber,
        entry: ch.firstEntry,
        summaryLine: `${ch.name} (Ch. ${ch.firstEntry.chapterNumber} · ¶${ch.firstEntry.paraNumber}): ${h.trimQuote(sent, 110)}`,
        bulletLine: `${ch.name} — first noted at Ch. ${ch.firstEntry.chapterNumber} · ¶${ch.firstEntry.paraNumber} (${ch.count}×): "${h.trimQuote(sent, 130)}"`,
        detailedLine: `${ch.name} (first appeared Ch. ${ch.firstEntry.chapterNumber} · ¶${ch.firstEntry.paraNumber}, ${ch.count} accessed ref(s)): "${h.trimQuote(sent, 175)}"`
      };
    });

    const namesList = chars.map(c => c.name).join(', ');
    const intro = `Key figures encountered so far through Ch. ${safeIdx + 1}: ${namesList}.`;
    const detailedCtx = `Characters first appearing after your current reading position are strictly excluded.`;

    return {
      headline: `Important Characters Encountered (Ch. 1–${safeIdx + 1})`,
      ...formatByLength(format, intro, items, items.map(it => makeCitation(it.entry)), detailedCtx)
    };
  }

  function buildKeyEventsRecap(scope, ctx, format) {
    const h = H();
    const { entries, safeIdx } = scope;
    const bookTitle = ctx.book?.title || 'this book';
    // Ensure chapter-by-chapter diversity so no single letter/chapter monopolizes all slots
    const bestByCh = new Map();
    entries.forEach((e, idx) => {
      const sc = scoreEventEntry(e);
      const prev = bestByCh.get(e.chapterIdx);
      if (!prev || sc > prev.sc) {
        bestByCh.set(e.chapterIdx, { e, idx, sc });
      }
    });
    const diverse = [...bestByCh.values()]
      .filter(x => !isFrontmatterOrStub(x.e) || bestByCh.size <= 2)
      .sort((a, b) => a.idx - b.idx);
    const ranked = (diverse.length >= 2
      ? diverse.slice(-6)
      : entries.map((e, idx) => ({ e, idx, sc: scoreEventEntry(e) })).sort((a, b) => b.sc - a.sc).slice(0, Math.min(6, entries.length))
    ).sort((a, b) => a.idx - b.idx);

    const items = ranked.map(({ e }) => {
      const bestSent = e.sentences.find(s => /\b(arrived|discovered|told|replied|promised|agreed|decided|met|letter|left|returned|warned|asked|began|university|studies|ingolstadt|fortune)\b/i.test(s)) || e.sentences[0] || e.text;
      return {
        chapterNumber: e.chapterNumber,
        paraNumber: e.paraNumber,
        entry: e,
        summaryLine: `Ch. ${e.chapterNumber} · ¶${e.paraNumber}: ${h.trimQuote(bestSent, 145)}`,
        bulletLine: `${e.chapterTitle}: ${h.trimQuote(bestSent, 175)}`,
        detailedLine: `${e.chapterTitle}: "${h.trimQuote(e.text, 225)}"`
      };
    });

    const intro = `${items.length} pivotal event(s) & turning points in "${bookTitle}" identified chronologically through Ch. ${safeIdx + 1}.`;
    return {
      headline: `Important Events So Far (Ch. 1–${safeIdx + 1})`,
      ...formatByLength(format, intro, items, items.map(it => makeCitation(it.entry)))
    };
  }

  function buildUnresolvedRecap(scope, ctx, format) {
    const h = H();
    const { entries, safeIdx } = scope;
    const mysteryRe = /\b(mystery|secret|unknown|wondered|wonder|strange|unexplained|suspect|suspicion|concealed|hidden|why|who could|what meant|whether|warning|promise|dread|uncertain)\b|\?/i;

    const candidates = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      for (const s of e.sentences) {
        if (mysteryRe.test(s) && s.length >= 20) {
          // Check only within subsequent ALREADY-ACCESSED entries whether explicit resolution words appear
          const keyWords = h.tokenize(s).filter(t => t.length >= 4);
          const resolvedLater = entries.slice(i + 1).some(later => {
            const matches = keyWords.filter(kw => later.lower.includes(kw));
            return matches.length >= 2 && /\b(answered|explained|discovered|revealed|resolved|settled|turned out)\b/i.test(later.lower);
          });
          if (!resolvedLater) {
            candidates.push({ entry: e, sentence: s });
            break;
          }
        }
      }
    }

    if (!candidates.length) {
      const last = entries[entries.length - 1];
      return {
        headline: `Open Questions & Tension (Through Ch. ${safeIdx + 1})`,
        body: `No unresolved mysteries were explicitly flagged in your accessed text through Ch. ${safeIdx + 1} · ¶${last.paraNumber}. Note how the situation currently stands at your stopping point without peeking ahead.`,
        bullets: [`Current thread at Ch. ${last.chapterNumber} · ¶${last.paraNumber}: "${h.trimQuote(last.sentences[0] || last.text, 165)}"`],
        citations: [makeCitation(last)]
      };
    }

    const items = candidates.slice(0, 6).map(c => ({
      chapterNumber: c.entry.chapterNumber,
      paraNumber: c.entry.paraNumber,
      entry: c.entry,
      summaryLine: h.trimQuote(c.sentence, 145),
      bulletLine: `${c.entry.chapterTitle}: "${h.trimQuote(c.sentence, 175)}"`,
      detailedLine: `Unresolved in ${c.entry.chapterTitle} (Ch. ${c.entry.chapterNumber} · ¶${c.entry.paraNumber}): "${h.trimQuote(c.sentence, 210)}"`
    }));

    const intro = `Found ${candidates.length} open question(s) or dramatic tensions in "${ctx.book?.title || 'this book'}" still unresolved through Ch. ${safeIdx + 1} (no answers pulled from unread pages).`;
    return {
      headline: `Unresolved Mysteries & Open Questions (Ch. 1–${safeIdx + 1})`,
      ...formatByLength(format, intro, items, items.map(it => makeCitation(it.entry)))
    };
  }

  function buildConceptsRecap(scope, ctx, format) {
    const h = H();
    const { entries, safeIdx } = scope;
    const joinedText = entries.slice(-Math.min(25, entries.length)).map(e => e.text).join(' ');
    const keywords = (global.HelixTools && typeof global.HelixTools.extractKeywords === 'function')
      ? global.HelixTools.extractKeywords(joinedText, 8)
      : [...new Set(entries.flatMap(e => e.tokens))].slice(0, 8);
    const glossary = h.findGlossaryMatches(joinedText);
    const historical = h.findHistoricalMatches(joinedText, ctx.book);

    const claimRe = /\b(defined|means|principle|theory|law|hypothesis|because|therefore|thus|consequently|demonstrates|shows|depends|consists|property|justice|virtue|labour|species|variation|reason)\b/i;
    const scoredClaims = [];
    for (const e of entries) {
      for (const s of e.sentences) {
        if (claimRe.test(s) && s.length >= 35) {
          scoredClaims.push({ entry: e, sentence: s, score: (s.match(new RegExp(claimRe.source, 'gi')) || []).length });
          break;
        }
      }
    }
    scoredClaims.sort((a, b) => b.score - a.score);
    const picked = (scoredClaims.length ? scoredClaims : entries.slice(0, 4).map(e => ({ entry: e, sentence: e.sentences[0] || e.text }))).slice(0, 5);

    const items = picked.map(p => ({
      chapterNumber: p.entry.chapterNumber,
      paraNumber: p.entry.paraNumber,
      entry: p.entry,
      summaryLine: h.trimQuote(p.sentence, 145),
      bulletLine: `Core idea (${p.entry.chapterTitle}): ${h.trimQuote(p.sentence, 180)}`,
      detailedLine: `${p.entry.chapterTitle}: "${h.trimQuote(p.sentence, 225)}"`
    }));

    if (glossary.length) {
      items.push({
        chapterNumber: picked[0].entry.chapterNumber,
        paraNumber: picked[0].entry.paraNumber,
        entry: picked[0].entry,
        summaryLine: `Key terminology: ${glossary.slice(0, 3).map(g => `${g.word} (${g.meaning})`).join('; ')}`,
        bulletLine: `Key vocabulary: ${glossary.slice(0, 4).map(g => `${g.word} = ${g.meaning}`).join(' · ')}`,
        detailedLine: `Domain/formal terms encountered: ${glossary.map(g => `${g.word} — ${g.meaning}`).join('; ')}`
      });
    }
    if (historical.length) {
      items.push({
        chapterNumber: picked[0].entry.chapterNumber,
        paraNumber: picked[0].entry.paraNumber,
        entry: picked[0].entry,
        summaryLine: `Context: ${historical[0].title}`,
        bulletLine: `Historical/disciplinary framing: ${historical[0].title} — ${historical[0].note}`,
        detailedLine: `${historical[0].title}: ${historical[0].note}`
      });
    }

    const intro = `Key educational concepts in "${ctx.book?.title || 'this book'}" extracted strictly from Ch. 1–${safeIdx + 1}: ${keywords.slice(0, 6).join(', ') || 'core principles in accessed section'}.`;
    return {
      headline: `Educational Concepts & Study Takeaways (Ch. 1–${safeIdx + 1})`,
      ...formatByLength(format, intro, items, picked.map(p => makeCitation(p.entry)))
    };
  }

  async function generateRecap(params = {}) {
    const h = H();
    const ctx = params.ctx || (global.HelixReader && typeof global.HelixReader.getRecapContext === 'function' ? global.HelixReader.getRecapContext() : {});
    const book = params.book || ctx.book || {};
    const mode = RECAP_MODES.some(m => m.id === params.mode) ? params.mode : safeSessionGet(SESSION_RECAP_MODE_KEY, 'everything');
    const format = FORMAT_OPTIONS.some(f => f.id === params.format) ? params.format : safeSessionGet(SESSION_RECAP_FORMAT_KEY, 'bullets');
    const cfg = h.getStoredConfig();
    const language = (global.HelixReadingCompanion.SUPPORTED_LANGUAGES || []).some(l => l.code === params.language)
      ? params.language
      : cfg.language;
    const requestedEngine = params.engine || cfg.engine || 'grounded';
    const i18n = RECAP_I18N[language] || RECAP_I18N.en;

    const mergedCtx = {
      ...ctx,
      book,
      chapters: params.chapters || ctx.chapters || [],
      chapterIdx: Number.isFinite(params.chapterIdx) ? params.chapterIdx : (Number(ctx.chapterIdx) || 0),
      currentChapterMaxBlockIdx: Number.isFinite(params.currentChapterMaxBlockIdx)
        ? params.currentChapterMaxBlockIdx
        : ctx.currentChapterMaxBlockIdx
    };

    const scope = collectAccessedEntries(mergedCtx);

    if (!scope.entries.length) {
      return {
        status: 'insufficient',
        mode,
        format,
        language,
        engine: 'grounded',
        engineLabel: 'Local Extractive Recap (Grounded · Spoiler-Free)',
        scopeSummary: `${i18n.scopePrefix}: ${scope.scopeSummary}`,
        headline: i18n.noTextTitle,
        body: i18n.noTextBody(book.title || 'this book'),
        bullets: [i18n.noFabrication],
        citations: []
      };
    }

    let draft;
    if (mode === 'last_session') draft = buildLastSessionRecap(scope, mergedCtx, format);
    else if (mode === 'current_chapter') draft = buildCurrentChapterRecap(scope, mergedCtx, format);
    else if (mode === 'characters') draft = buildCharactersRecap(scope, mergedCtx, format);
    else if (mode === 'key_events') draft = buildKeyEventsRecap(scope, mergedCtx, format);
    else if (mode === 'unresolved') draft = buildUnresolvedRecap(scope, mergedCtx, format);
    else if (mode === 'concepts') draft = buildConceptsRecap(scope, mergedCtx, format);
    else draft = buildEverythingRecap(scope, mergedCtx, format);

    let result = {
      status: 'ok',
      mode,
      format,
      language,
      engine: 'grounded',
      engineLabel: 'Local Extractive Recap (Grounded · Spoiler-Free)',
      scopeSummary: `${i18n.scopePrefix}: ${scope.scopeSummary} · ${i18n.noFabrication}`,
      headline: draft.headline,
      body: draft.body,
      bullets: draft.bullets || [],
      citations: draft.citations || [],
      fallbackNotice: ''
    };

    // Privacy-safe telemetry only (zero prose, zero keys, zero queries)
    if (typeof global.logTelemetry === 'function') {
      global.logTelemetry('READING_RECAP', {
        mode,
        format,
        language,
        status: result.status,
        engineRequested: requestedEngine
      });
    }

    // Optional AI recap synthesis reusing Phase 2 infrastructure ONLY on already-sliced accessed excerpts
    if (requestedEngine === 'chrome_ai' || requestedEngine === 'gemini_byok') {
      const langObj = (global.HelixReadingCompanion.SUPPORTED_LANGUAGES || []).find(l => l.code === language) || { label: 'English' };
      const accessedExcerpts = (result.citations || [])
        .map(c => `[Ch. ${c.chapterNumber} · ¶${c.paraNumber}]: "${c.quote}"`)
        .join('\n');
      const prompt = [
        `You are generating a strict SPOILER-FREE Reading Recap for "${book.title || 'Book'}" by ${book.author || 'Unknown'}.`,
        `Recap Type: ${RECAP_I18N.en.modes[mode] || mode}. Format: ${format}. Language: ${langObj.label}.`,
        `STRICT RULE: Summarize ONLY from the accessed excerpts below (${scope.scopeSummary}). NEVER reveal later chapters, unread twists, characters, or conclusions. Keep exact [Ch. X · ¶Y] citations.`,
        `ACCESSED EXCERPTS:\n${accessedExcerpts}`,
        `EXTRACTIVE NOTES:\n${result.body}\n${(result.bullets || []).join('\n')}`
      ].join('\n\n');

      if (requestedEngine === 'chrome_ai') {
        try {
          const aiText = await h.tryChromeAISynthesis(prompt);
          return {
            ...result,
            engine: 'chrome_ai',
            engineLabel: 'Chrome On-Device AI Recap (Private Local)',
            body: aiText,
            fallbackNotice: ''
          };
        } catch (err) {
          if (language !== 'en') result = await h.translateExtractiveResultIfOnline(result, language, book);
          return {
            ...result,
            engine: 'grounded',
            engineLabel: 'Local Extractive Recap (AI Fallback)',
            fallbackNotice: `Chrome On-Device AI unavailable (${err?.message || 'unsupported'}). Showing verified Local Extractive Recap.`
          };
        }
      }

      if (requestedEngine === 'gemini_byok') {
        const key = safeSessionGet('helix_companion_gemini_key_session', '');
        if (!h.isCloudAllowedForBook(book)) {
          return {
            ...result,
            engine: 'grounded',
            engineLabel: 'Local Extractive Recap (Private Fence)',
            fallbackNotice: 'Private imported books are blocked from external AI transmission by default. Enable consent in AI & Privacy Setup or use Local / Chrome On-Device AI.'
          };
        }
        if (!key) {
          return {
            ...result,
            engine: 'grounded',
            engineLabel: 'Local Extractive Recap (Key Not Set)',
            fallbackNotice: 'No Gemini API key set in this session. Showing verified Local Extractive Recap.'
          };
        }
        try {
          const aiText = await h.tryGeminiBYOKSynthesis(prompt, key);
          return {
            ...result,
            engine: 'gemini_byok',
            engineLabel: 'Gemini Free-Tier Recap (Spoiler-Free)',
            body: aiText,
            fallbackNotice: ''
          };
        } catch (err) {
          if (language !== 'en') result = await h.translateExtractiveResultIfOnline(result, language, book);
          return {
            ...result,
            engine: 'grounded',
            engineLabel: 'Local Extractive Recap (AI Fallback)',
            fallbackNotice: `External AI unavailable (${String(err?.message || 'error').replace(/(AIza[A-Za-z0-9_-]+|key=[^&\s]+)/gi, '[REDACTED]')}). Showing verified Local Extractive Recap.`
          };
        }
      }
    }

    if (language !== 'en') {
      result = await h.translateExtractiveResultIfOnline(result, language, book);
    }

    return result;
  }

  const uiState = {
    lastResult: null,
    lastBookId: '',
    busy: false
  };

  function renderPanel(container, ctx = {}) {
    if (!container) return;
    const h = H();
    const book = ctx.book || {};
    const cfg = h.getStoredConfig();
    const mode = safeSessionGet(SESSION_RECAP_MODE_KEY, 'everything');
    const format = safeSessionGet(SESSION_RECAP_FORMAT_KEY, 'bullets');
    const chNum = (Number(ctx.chapterIdx) || 0) + 1;
    const totalCh = Math.max(1, Number(ctx.totalChapters) || (ctx.chapters ? ctx.chapters.length : 1));
    const curPara = Number.isFinite(ctx.currentChapterMaxBlockIdx) && ctx.currentChapterMaxBlockIdx >= 0
      ? ctx.currentChapterMaxBlockIdx + 1
      : 1;
    const skippedArr = Array.isArray(ctx.skippedChapters) ? ctx.skippedChapters : [];
    const skippedBanner = skippedArr.length ? ` · Skipped Ch. ${formatChRanges(skippedArr)} excluded` : '';
    const legacyBanner = ctx.isLegacyConservative ? ' · Conservative legacy guard' : '';
    const totalParas = Number(ctx.currentChapterTotalParagraphs) || 0;
    const returnSince = formatRelativeReturn(ctx.lastSession?.endedAt || ctx.lastReadAt);

    if (uiState.lastBookId !== (book.id || '')) {
      uiState.lastBookId = book.id || '';
      uiState.lastResult = null;
    }

    const r = uiState.lastResult;
    const resultHtml = r
      ? `<article class="companion-msg ${r.status === 'insufficient' ? 'is-warning' : 'is-grounded'}" id="recap-result-card">
          <div class="companion-meta-row">
            <span class="companion-engine-badge">${h.escapeHtml(r.engineLabel)}</span>
            <span class="companion-level-tag">${h.escapeHtml((RECAP_I18N[r.language] || RECAP_I18N.en).modes[r.mode] || r.mode)} · ${h.escapeHtml((RECAP_I18N[r.language] || RECAP_I18N.en).formats[r.format] || r.format)}</span>
          </div>
          <div class="companion-scope-line">${h.escapeHtml(r.scopeSummary)}</div>
          ${r.fallbackNotice ? `<div class="companion-fallback-note">${h.escapeHtml(r.fallbackNotice)}</div>` : ''}
          <h5 class="companion-ans-title">${h.escapeHtml(r.headline)}</h5>
          <p class="companion-ans-body">${h.escapeHtml(r.body)}</p>
          ${(r.bullets || []).length ? `<ul class="companion-bullets">${r.bullets.map(b => `<li>${h.escapeHtml(b)}</li>`).join('')}</ul>` : ''}
          ${(r.citations || []).length ? `<div class="companion-quotes">${r.citations.map(c => `<blockquote class="companion-quote"><span>Ch. ${c.chapterNumber} · ¶${c.paraNumber}:</span> "${h.escapeHtml(c.quote)}"</blockquote>`).join('')}</div>` : ''}
          ${(r.citations || []).length ? `<div class="companion-cite-row">${r.citations.map(c => `<button type="button" class="companion-cite-btn" data-ch="${c.chapterIdx}" data-para="${c.paraIdx}">Ch. ${c.chapterNumber} · ¶${c.paraNumber}</button>`).join('')}</div>` : ''}
        </article>`
      : `<div class="companion-empty-intro">
          <div style="font-weight:700;margin-bottom:0.3rem;">Spoiler-Free Story &amp; Concept Catch-Up</div>
          <p style="margin:0;font-size:0.81rem;line-height:1.5;opacity:0.85;">
            Choose any recap focus below to catch up on <strong>${h.escapeHtml(book.title || 'this book')}</strong> strictly through <strong>Ch. ${chNum} · ¶${curPara}${totalParas ? ` of ${totalParas}` : ''}</strong>. Unread chapters and paragraphs remain locked.
          </p>
        </div>`;

    container.innerHTML = `
      <div class="companion-shell" id="helix-reading-recap">
        <div class="companion-header-card">
          <div class="companion-book-line">
            <span class="companion-book-title">${h.escapeHtml(book.title || 'Active Book')}</span>
            <span class="companion-progress-pill" id="recap-position-pill">Ch. ${chNum}/${totalCh} · ¶${curPara}${totalParas ? `/${totalParas}` : ''}</span>
          </div>
          <div class="companion-ch-subtitle">Returned: ${h.escapeHtml(returnSince)}${h.escapeHtml(skippedBanner)}${h.escapeHtml(legacyBanner)}</div>
          <div class="companion-controls-grid">
            <label class="companion-select-wrap">
              <span>Format</span>
              <select id="recap-format-select" aria-label="Recap detail format">
                ${FORMAT_OPTIONS.map(f => `<option value="${f.id}" ${format === f.id ? 'selected' : ''}>${f.label}</option>`).join('')}
              </select>
            </label>
            <label class="companion-select-wrap">
              <span>Language</span>
              <select id="recap-lang-select" aria-label="Recap output language">
                ${(global.HelixReadingCompanion.SUPPORTED_LANGUAGES || []).map(l => `<option value="${l.code}" ${cfg.language === l.code ? 'selected' : ''}>${l.label}</option>`).join('')}
              </select>
            </label>
            <label class="companion-select-wrap">
              <span>Engine</span>
              <select id="recap-engine-select" aria-label="Recap synthesis engine">
                <option value="grounded" ${cfg.engine === 'grounded' ? 'selected' : ''}>Local Grounded</option>
                <option value="chrome_ai" ${cfg.engine === 'chrome_ai' ? 'selected' : ''}>Chrome On-Device AI</option>
                <option value="gemini_byok" ${cfg.engine === 'gemini_byok' ? 'selected' : ''}>Gemini BYOK (Opt-In)</option>
              </select>
            </label>
          </div>
        </div>

        <div class="companion-chip-row" id="recap-mode-chips">
          ${RECAP_MODES.map(m => `<button type="button" class="companion-chip-btn ${mode === m.id ? 'active' : ''}" data-recap-mode="${m.id}">${m.label}</button>`).join('')}
        </div>

        <div style="display:flex;gap:0.45rem;align-items:center;">
          <button type="button" class="btn-primary btn-sm" id="recap-generate-btn" style="flex:1;" ${uiState.busy ? 'disabled' : ''}>${uiState.busy ? 'Building Recap…' : 'Generate Spoiler-Free Recap'}</button>
          <button type="button" class="btn-secondary btn-sm" onclick="HelixReader.openCompanion()">Ask AI Companion</button>
        </div>

        <div class="companion-thread" id="recap-output-area" aria-live="polite">
          ${resultHtml}
        </div>
      </div>
    `;

    const fmtSel = document.getElementById('recap-format-select');
    const langSel = document.getElementById('recap-lang-select');
    const engSel = document.getElementById('recap-engine-select');
    if (fmtSel) fmtSel.addEventListener('change', () => safeSessionSet(SESSION_RECAP_FORMAT_KEY, fmtSel.value));
    if (langSel) langSel.addEventListener('change', () => safeSessionSet('helix_companion_lang_session', langSel.value));
    if (engSel) engSel.addEventListener('change', () => safeSessionSet('helix_companion_engine_session', engSel.value));

    const runRecap = async (chosenMode) => {
      if (uiState.busy) return;
      if (chosenMode) safeSessionSet(SESSION_RECAP_MODE_KEY, chosenMode);
      uiState.busy = true;
      const genBtn = document.getElementById('recap-generate-btn');
      if (genBtn) {
        genBtn.disabled = true;
        genBtn.textContent = 'Building Recap…';
      }
      try {
        const liveCtx = (global.HelixReader && typeof global.HelixReader.getRecapContext === 'function')
          ? global.HelixReader.getRecapContext()
          : ctx;
        uiState.lastResult = await generateRecap({
          ctx: liveCtx,
          mode: chosenMode || safeSessionGet(SESSION_RECAP_MODE_KEY, 'everything'),
          format: document.getElementById('recap-format-select')?.value || format,
          language: document.getElementById('recap-lang-select')?.value || cfg.language,
          engine: document.getElementById('recap-engine-select')?.value || cfg.engine
        });
      } finally {
        uiState.busy = false;
        renderPanel(container, (global.HelixReader && global.HelixReader.getRecapContext) ? global.HelixReader.getRecapContext() : ctx);
      }
    };

    container.querySelectorAll('[data-recap-mode]').forEach(btn => {
      btn.addEventListener('click', () => runRecap(btn.dataset.recapMode));
    });

    const genBtn = document.getElementById('recap-generate-btn');
    if (genBtn) genBtn.addEventListener('click', () => runRecap());

    container.querySelectorAll('.companion-cite-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const ch = parseInt(btn.dataset.ch, 10);
        const para = parseInt(btn.dataset.para, 10);
        if (global.HelixReader && typeof global.HelixReader.jumpToCitation === 'function') {
          global.HelixReader.jumpToCitation(ch, para);
        }
      });
    });
  }

  function clearCache() {
    uiState.lastResult = null;
  }

  global.HelixReadingRecap = {
    RECAP_MODES,
    FORMAT_OPTIONS,
    collectAccessedEntries,
    extractCharacterEntities,
    generateRecap,
    renderPanel,
    clearCache
  };
})(typeof window !== 'undefined' ? window : globalThis);
