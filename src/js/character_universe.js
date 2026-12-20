/**
 * Helix Reader — Phase 4: Interactive Character Universe
 * Transforms accessed narrative text into a spoiler-free, interactive character
 * relationship network using grounded NLP extraction, honest alias resolution,
 * relationship evidence classification, procedural geometric portraits, and an
 * accessible HiDPI Canvas + keyboard List view.
 */
(function (global) {
  'use strict';

  const RELATIONSHIP_TYPES = {
    family: { label: 'Family', color: '#38bdf8', dashed: false },
    romance: { label: 'Romance', color: '#f472b6', dashed: false },
    friendship: { label: 'Friendship', color: '#34d399', dashed: false },
    rivalry: { label: 'Rivalry', color: '#f87171', dashed: false },
    alliance: { label: 'Alliance', color: '#f59e0b', dashed: false },
    uncertain: { label: 'Co-occurring (Uncertain)', color: '#94a3b8', dashed: true }
  };

  const REL_EVIDENCE_PATTERNS = [
    {
      type: 'family',
      re: /\b(mother|father|sister|brother|sisters|brothers|daughter|son|daughters|sons|cousin|wife|husband|aunt|uncle|nephew|niece|parent|parents|family|married|wedding|bride|groom|ancestor|heir|kin)\b/i
    },
    {
      type: 'romance',
      re: /\b(love|loved|loves|beloved|affection|marry|marriage|proposal|proposed|suitor|courtship|admire|admired|adoration|passion|fondness|engagement|betrothed|sweetheart|romance)\b/i
    },
    {
      type: 'rivalry',
      re: /\b(enemy|enemies|rival|rivals|hatred|hated|hate|despise|despised|disdain|disdained|quarrel|accused|revenge|avenge|oppose|opposed|threatened|betrayed|hostile|contempt|murdered|killed|clash|resentment)\b/i
    },
    {
      type: 'friendship',
      re: /\b(friend|friends|friendship|companion|companions|comrade|confidant|warmly|trust|trusted|devoted|faithful|kindly|dear friend|fellowship)\b/i
    },
    {
      type: 'alliance',
      re: /\b(ally|allies|partner|partners|colleague|client|assist|assisted|agreed|agreement|pact|mission|steward|servant|envoy|voyage|expedition|collaborate|counsel)\b/i
    }
  ];

  const EXTRA_STOP_NAMES = new Set([
    'chapter', 'book', 'letter', 'section', 'part', 'preface', 'introduction', 'epilogue',
    'illustration', 'volume', 'prologue', 'contents', 'scene', 'act', 'stanza', 'canto',
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
    'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
    'october', 'november', 'december', 'christmas', 'easter', 'michaelmas', 'summer', 'winter',
    'london', 'england', 'britain', 'british', 'english', 'scotland', 'ireland', 'france',
    'french', 'paris', 'italy', 'rome', 'venice', 'germany', 'europe', 'america', 'russia',
    'geneva', 'switzerland', 'arctic', 'archangel', 'petersburgh', 'ingolstadt', 'netherfield',
    'hertfordshire', 'meryton', 'longbourn', 'pemberley', 'derbyshire', 'brighton', 'bohemia',
    'oxford', 'cambridge', 'street', 'baker', 'abbey', 'hall', 'park', 'house', 'manor',
    'god', 'heaven', 'lord', 'providence', 'christian', 'nature', 'truth', 'reason',
    'philosophy', 'science', 'species', 'empire', 'republic', 'king', 'queen', 'prince',
    'alas', 'well', 'indeed', 'perhaps', 'however', 'meanwhile', 'suddenly', 'presently',
    'though', 'although', 'therefore', 'moreover', 'besides', 'nevertheless', 'another',
    'nothing', 'everything', 'someone', 'anyone', 'everyone', 'first', 'second', 'third',
    'gutenberg', 'ebook', 'project', 'edition', 'translator', 'copyright'
  ]);

  const SURNAME_TITLES = /^(?:Mr|Mrs|Miss|Ms|Dr|Sir|Lady|Lord|Captain|Capt|Professor|Prof|Inspector|Count|Countess|Baron|Duke|Father|Uncle|Aunt|Colonel|Major|General|St)\.?\s+/i;

  function H() {
    const comp = global.HelixReadingCompanion;
    if (comp && comp.helpers) return comp.helpers;
    throw new Error('HelixReadingCompanion must load before HelixCharacterUniverse.');
  }

  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function collectScopedEntries(ctx = {}) {
    if (global.HelixReadingRecap && typeof global.HelixReadingRecap.collectAccessedEntries === 'function') {
      return global.HelixReadingRecap.collectAccessedEntries(ctx);
    }
    const h = H();
    const rawChapters = Array.isArray(ctx.chapters) ? ctx.chapters : [];
    const safeIdx = Math.max(0, Math.min(Math.max(0, rawChapters.length - 1), Number(ctx.chapterIdx) || 0));
    const entries = [];
    for (let c = 0; c <= safeIdx; c++) {
      const ch = rawChapters[c];
      if (!ch) continue;
      const list = Array.isArray(ch.accessedItems)
        ? ch.accessedItems
        : (Array.isArray(ch.paragraphs) ? ch.paragraphs.map((text, paraIdx) => ({ paraIdx, text })) : []);
      for (const it of list) {
        const text = String(it.text || '').trim();
        if (!text) continue;
        entries.push({
          chapterIdx: c,
          chapterNumber: c + 1,
          chapterTitle: ch.title || `Chapter ${c + 1}`,
          paraIdx: it.paraIdx,
          paraNumber: it.paraIdx + 1,
          text,
          lower: text.toLowerCase(),
          sentences: h.splitSentences(text),
          tokens: h.tokenize(text)
        });
      }
    }
    return {
      entries,
      safeIdx,
      totalBookChapters: rawChapters.length || 1,
      visitedChapterNums: [],
      skippedChapterNums: Array.isArray(ctx.skippedChapters) ? ctx.skippedChapters : [],
      scopeSummary: `Ch. 1–${safeIdx + 1}`
    };
  }

  function isValidCandidateName(raw, bookMetaTokens) {
    const clean = String(raw || '').replace(/[’']s$/i, '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 3 || clean.length > 36) return false;
    const stripped = clean.replace(SURNAME_TITLES, '').trim();
    if (!stripped || stripped.length < 2) return false;
    const words = stripped.split(/\s+/);
    if (words.length > 3) return false;
    for (const w of words) {
      const low = w.toLowerCase().replace(/[^a-z'-]/g, '');
      if (!low || low.length < 2) return false;
      if (EXTRA_STOP_NAMES.has(low) || bookMetaTokens.has(low)) return false;
      if (H().STOPWORDS.has(low)) return false;
    }
    return true;
  }

  function canonicalKey(name) {
    return String(name || '').toLowerCase().replace(/[’']s$/i, '').replace(/\s+/g, ' ').trim();
  }

  function extractExplicitAliases(entries) {
    const aliasPairs = [];
    const aliasRe = /\b([A-Z][a-z'’-]{2,}(?:\s+[A-Z][a-z'’-]{2,})?)\s*,?\s*(?:also known as|known as|called|also named|true name was|nicknamed|alias)\s+([A-Z][a-z'’-]{2,}(?:\s+[A-Z][a-z'’-]{2,})?)/g;
    for (const e of entries) {
      for (const m of e.text.matchAll(aliasRe)) {
        aliasPairs.push({
          primary: m[1].trim(),
          alias: m[2].trim(),
          entry: e
        });
      }
    }
    return aliasPairs;
  }

  function extractCharacterNetwork(ctx = {}) {
    const h = H();
    const scope = collectScopedEntries(ctx);
    const entries = scope.entries || [];
    const book = ctx.book || {};

    if (!entries.length) {
      return {
        status: 'empty',
        reason: `No extractable text passages have been accessed yet for "${book.title || 'this book'}".`,
        scope,
        nodes: [],
        edges: [],
        chaptersTimeline: []
      };
    }

    const bookMeta = new Set([
      ...h.tokenize(book.title || ''),
      ...h.tokenize(book.author || '')
    ]);

    const rawCandidates = new Map();
    const addMention = (rawName, entry, sentence, weight = 1, isPersonContext = false) => {
      const clean = rawName.replace(/[’']s$/i, '').replace(/\s+/g, ' ').trim();
      if (!isValidCandidateName(clean, bookMeta)) return;
      const key = canonicalKey(clean);
      if (!rawCandidates.has(key)) {
        rawCandidates.set(key, {
          key,
          name: clean,
          mentions: 0,
          dialogueHits: 0,
          personCueHits: 0,
          chapterMap: new Map(),
          firstEntry: entry,
          samples: []
        });
      }
      const rec = rawCandidates.get(key);
      rec.mentions += weight;
      if (isPersonContext) rec.personCueHits += 1;
      if (/[“"][^”"]+[”"]/.test(sentence)) rec.dialogueHits += 1;

      const chKey = entry.chapterIdx;
      if (!rec.chapterMap.has(chKey)) {
        rec.chapterMap.set(chKey, {
          chapterIdx: entry.chapterIdx,
          chapterNumber: entry.chapterNumber,
          chapterTitle: entry.chapterTitle,
          count: 0,
          firstParaIdx: entry.paraIdx
        });
      }
      rec.chapterMap.get(chKey).count += 1;

      if (rec.samples.length < 4 && !rec.samples.some(s => s.paraIdx === entry.paraIdx && s.chapterIdx === entry.chapterIdx)) {
        rec.samples.push({
          chapterIdx: entry.chapterIdx,
          chapterNumber: entry.chapterNumber,
          paraIdx: entry.paraIdx,
          paraNumber: entry.paraNumber,
          quote: h.trimQuote(sentence, 195)
        });
      }
    };

    const titledRe = /\b((?:Mr|Mrs|Miss|Ms|Dr|Sir|Lady|Lord|Captain|Capt|Professor|Prof|Inspector|Count|Countess|Baron|Duke|Father|Uncle|Aunt|Colonel|Major|General|St)\.?\s+[A-Z][a-z'’-]{2,}(?:\s+[A-Z][a-z'’-]{2,})?)/g;
    const personVerbRe = /\b(said|replied|asked|answered|cried|whispered|wrote|told|thought|felt|walked|ran|entered|smiled|frowned|looked|loved|love|marry|marriage|feared|hated|despised|friend|sister|brother|father|mother|wife|husband|daughter|son|cousin|servant|companion)\b/i;

    for (const e of entries) {
      for (const sent of e.sentences) {
        const hasPersonVerb = personVerbRe.test(sent);
        const titledMatches = new Set();
        for (const tm of sent.matchAll(titledRe)) {
          const cleanT = tm[1].replace(/\s+/g, ' ').trim();
          titledMatches.add(cleanT);
          addMention(cleanT, e, sent, 1.5, true);
        }

        const capRe = /\b([A-Z][a-z'’-]{2,}(?:\s+[A-Z][a-z'’-]{2,})?)\b/g;
        for (const cm of sent.matchAll(capRe)) {
          const raw = cm[1].trim();
          const offset = cm.index || 0;
          if ([...titledMatches].some(t => t.includes(raw))) continue;
          // Ignore sentence-initial standalone words unless backed by explicit person cue
          if (offset <= 2 && !hasPersonVerb && !raw.includes(' ')) continue;
          addMention(raw, e, sent, 1, hasPersonVerb);
        }
      }
    }

    // Filter out weak non-character capitalized nouns (must appear >= 2 times, have a title, or be a multi-word person name in a character-action clause)
    const filtered = [...rawCandidates.values()].filter(c =>
      c.mentions >= 2 ||
      (c.personCueHits >= 1 && (SURNAME_TITLES.test(c.name) || /\s/.test(c.name)))
    );

    if (!filtered.length) {
      return {
        status: 'empty',
        reason: `No recurring named characters were verified in the accessed passages of "${book.title || 'this book'}" (common in non-narrative essays or opening title sections).`,
        scope,
        nodes: [],
        edges: [],
        chaptersTimeline: []
      };
    }

    // ── Conservative Evidence-Based Alias Resolution ──
    const mergedGroups = [];
    const consumedKeys = new Set();

    // Sort longest / multi-word names first so "Elizabeth Bennet" or "Victor Frankenstein" anchor cleanly
    const sorted = filtered.slice().sort((a, b) => {
      const aMulti = a.name.includes(' ') ? 1 : 0;
      const bMulti = b.name.includes(' ') ? 1 : 0;
      if (bMulti !== aMulti) return bMulti - aMulti;
      return b.mentions - a.mentions;
    });

    const explicitAliasLinks = extractExplicitAliases(entries);

    const mergeInto = (target, src, aliasLabel) => {
      target.mentions += src.mentions;
      target.dialogueHits += src.dialogueHits;
      target.personCueHits += src.personCueHits;
      if (aliasLabel && aliasLabel.toLowerCase() !== target.name.toLowerCase() && !target.aliases.includes(aliasLabel)) {
        target.aliases.push(aliasLabel);
      }
      for (const [k, v] of src.chapterMap.entries()) {
        if (!target.chapterMap.has(k)) target.chapterMap.set(k, { ...v });
        else {
          const cur = target.chapterMap.get(k);
          cur.count += v.count;
          cur.firstParaIdx = Math.min(cur.firstParaIdx, v.firstParaIdx);
        }
      }
      for (const smp of src.samples) {
        if (target.samples.length < 4 && !target.samples.some(s => s.chapterIdx === smp.chapterIdx && s.paraIdx === smp.paraIdx)) {
          target.samples.push(smp);
        }
      }
      consumedKeys.add(src.key);
    };

    for (const c of sorted) {
      if (consumedKeys.has(c.key)) continue;
      consumedKeys.add(c.key);
      const group = {
        ...c,
        id: `char-${mergedGroups.length + 1}`,
        aliases: [],
        variantKeys: new Set([c.key])
      };

      const baseWords = c.name.replace(SURNAME_TITLES, '').trim().split(/\s+/);
      const firstName = baseWords[0]?.toLowerCase() || '';
      const lastName = baseWords.length > 1 ? baseWords[baseWords.length - 1].toLowerCase() : '';

      for (const other of sorted) {
        if (consumedKeys.has(other.key)) continue;
        const otherStripped = other.name.replace(SURNAME_TITLES, '').trim();
        const otherLow = otherStripped.toLowerCase();

        // 1. Explicit text alias statement ("X, known as Y")
        const isExplicitAlias = explicitAliasLinks.some(al =>
          (canonicalKey(al.primary) === c.key && canonicalKey(al.alias) === other.key) ||
          (canonicalKey(al.alias) === c.key && canonicalKey(al.primary) === other.key)
        );
        if (isExplicitAlias) {
          group.variantKeys.add(other.key);
          mergeInto(group, other, other.name);
          continue;
        }

        // 2. First-name unambiguous collapse ONLY when no other group shares the same firstName
        if (!SURNAME_TITLES.test(c.name) && baseWords.length >= 2 && otherLow === firstName) {
          const competingFirst = sorted.some(x => x.key !== c.key && x.key !== other.key && x.name.includes(' ') && x.name.toLowerCase().startsWith(firstName + ' '));
          if (!competingFirst) {
            group.variantKeys.add(other.key);
            mergeInto(group, other, other.name);
            continue;
          }
        }

        // 3. Titled surname collapse ("Mr. Darcy" <-> "Darcy" ONLY if no competing gender/title conflicts like "Mrs. Bennet" vs "Mr. Bennet")
        if (SURNAME_TITLES.test(c.name) && baseWords.length >= 1 && !other.name.includes(' ') && otherLow === lastName) {
          const competingSameLast = sorted.some(x => x.key !== c.key && x.key !== other.key && x.name.toLowerCase().endsWith(' ' + lastName));
          if (!competingSameLast) {
            group.variantKeys.add(other.key);
            mergeInto(group, other, other.name);
          }
        }
      }

      mergedGroups.push(group);
    }

    // Also attach explicit aliases that hadn't hit threshold 2 on their own
    for (const al of explicitAliasLinks) {
      const target = mergedGroups.find(g => g.variantKeys.has(canonicalKey(al.primary)) || g.name.toLowerCase() === al.primary.toLowerCase());
      if (target && !target.aliases.includes(al.alias) && al.alias.toLowerCase() !== target.name.toLowerCase()) {
        target.aliases.push(al.alias);
      }
    }

    // Keep top 22 most verified characters so canvas stays readable
    mergedGroups.sort((a, b) => b.mentions - a.mentions);
    const activeNodesRaw = mergedGroups.slice(0, 22);
    const maxMentions = activeNodesRaw[0]?.mentions || 1;

    // ── Relationship Co-Occurrence & Classification ──
    const edgeMap = new Map();
    const matchNodeInSentence = (node, sentenceLower) => {
      const candidates = [node.name, ...node.aliases];
      return candidates.some(nm => {
        const clean = nm.toLowerCase().replace(/[^a-z0-9\s'’-]/g, '').trim();
        if (!clean || clean.length < 2) return false;
        const idx = sentenceLower.indexOf(clean);
        if (idx === -1) return false;
        const before = idx === 0 ? ' ' : sentenceLower[idx - 1];
        const after = sentenceLower[idx + clean.length] || ' ';
        return /[^a-z0-9]/i.test(before) && /[^a-z0-9]/i.test(after);
      });
    };

    const classifySentenceRelation = (sentence) => {
      for (const pat of REL_EVIDENCE_PATTERNS) {
        if (pat.re.test(sentence)) {
          return { type: pat.type, confident: true };
        }
      }
      return { type: 'uncertain', confident: false };
    };

    for (const e of entries) {
      for (let si = 0; si < e.sentences.length; si++) {
        const sent = e.sentences[si];
        const sLower = sent.toLowerCase();
        const present = activeNodesRaw.filter(n => matchNodeInSentence(n, sLower));

        // Check co-occurrence in same sentence (or immediate next sentence for adjacent dialogue)
        const nextSent = e.sentences[si + 1] || '';
        const pairWindow = `${sent} ${nextSent}`;
        const adjPresent = nextSent
          ? activeNodesRaw.filter(n => matchNodeInSentence(n, pairWindow.toLowerCase()))
          : present;

        const candidates = present.length >= 2 ? present : (adjPresent.length >= 2 ? adjPresent : []);
        if (candidates.length < 2) continue;

        const windowText = present.length >= 2 ? sent : pairWindow;
        const relClass = classifySentenceRelation(windowText);

        for (let i = 0; i < candidates.length; i++) {
          for (let j = i + 1; j < candidates.length; j++) {
            const a = candidates[i];
            const b = candidates[j];
            const pairKey = a.id < b.id ? `${a.id}::${b.id}` : `${b.id}::${a.id}`;
            if (!edgeMap.has(pairKey)) {
              edgeMap.set(pairKey, {
                id: pairKey,
                source: a.id < b.id ? a.id : b.id,
                target: a.id < b.id ? b.id : a.id,
                weight: 0,
                typeScores: { family: 0, romance: 0, friendship: 0, rivalry: 0, alliance: 0, uncertain: 0 },
                evidenceRefs: []
              });
            }
            const edge = edgeMap.get(pairKey);
            edge.weight += present.length >= 2 ? 1.5 : 0.8;
            edge.typeScores[relClass.type] += relClass.confident ? 2 : 0.5;
            if (edge.evidenceRefs.length < 4 && !edge.evidenceRefs.some(r => r.chapterIdx === e.chapterIdx && r.paraIdx === e.paraIdx)) {
              edge.evidenceRefs.push({
                chapterIdx: e.chapterIdx,
                chapterNumber: e.chapterNumber,
                paraIdx: e.paraIdx,
                paraNumber: e.paraNumber,
                quote: h.trimQuote(windowText, 195),
                detectedType: relClass.type
              });
            }
          }
        }
      }
    }

    const edges = [];
    for (const edge of edgeMap.values()) {
      const explicitTypes = ['family', 'romance', 'rivalry', 'friendship', 'alliance'];
      let bestExplicit = null;
      let bestScore = 0;
      for (const t of explicitTypes) {
        if (edge.typeScores[t] > bestScore) {
          bestScore = edge.typeScores[t];
          bestExplicit = t;
        }
      }
      const type = bestExplicit || 'uncertain';
      const confident = Boolean(bestExplicit);
      const meta = RELATIONSHIP_TYPES[type] || RELATIONSHIP_TYPES.uncertain;
      edges.push({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        type,
        label: meta.label,
        color: meta.color,
        dashed: meta.dashed,
        confident,
        weight: Math.round(edge.weight * 10) / 10,
        evidenceRefs: edge.evidenceRefs
      });
    }

    // Compute degree & Finalize Main vs Supporting roles
    const degreeMap = new Map();
    for (const ed of edges) {
      degreeMap.set(ed.source, (degreeMap.get(ed.source) || 0) + 1);
      degreeMap.set(ed.target, (degreeMap.get(ed.target) || 0) + 1);
    }

    const nodes = activeNodesRaw.map((n, idx) => {
      const degree = degreeMap.get(n.id) || 0;
      const chaptersList = [...n.chapterMap.values()].sort((a, b) => a.chapterIdx - b.chapterIdx);
      const isMain = (idx < 5 && (n.mentions >= maxMentions * 0.35 || degree >= 2)) || (n.mentions >= 6 && chaptersList.length >= 2);
      const roleTier = isMain ? 'main' : 'supporting';
      const sigilSeed = hashStr(n.name);
      return {
        id: n.id,
        name: n.name,
        aliases: n.aliases,
        mentions: Math.round(n.mentions),
        degree,
        roleTier,
        roleLabel: isMain ? 'Main Character' : 'Supporting Character',
        firstAppearance: {
          chapterIdx: n.firstEntry.chapterIdx,
          chapterNumber: n.firstEntry.chapterNumber,
          paraIdx: n.firstEntry.paraIdx,
          paraNumber: n.firstEntry.paraNumber
        },
        appearancesByChapter: chaptersList,
        samples: n.samples,
        description: n.samples[0]
          ? `Introduced in Ch. ${n.firstEntry.chapterNumber} · ¶${n.firstEntry.paraNumber} (${Math.round(n.mentions)} accessed mention${Math.round(n.mentions) === 1 ? '' : 's'} across ${chaptersList.length} chapter${chaptersList.length === 1 ? '' : 's'}). Grounded excerpt: "${n.samples[0].quote}"`
          : `Appears in Ch. ${n.firstEntry.chapterNumber} · ¶${n.firstEntry.paraNumber}.`,
        sigilSeed
      };
    });

    const chaptersTimeline = [...new Set(entries.map(e => e.chapterNumber))].sort((a, b) => a - b);

    return {
      status: 'ok',
      scope,
      nodes,
      edges,
      chaptersTimeline
    };
  }

  // ── Procedural Geometric Sigil Portrait Generator (100% Local Canvas) ──
  function drawCharacterSigil(ctx2d, x, y, r, node, selected, dimmed) {
    const seed = node.sigilSeed || 1;
    const hue = node.roleTier === 'main' ? 42 : (seed % 360);
    const baseFill = node.roleTier === 'main' ? '#123828' : '#0f241c';
    const strokeClr = selected ? '#fde68a' : (node.roleTier === 'main' ? '#d6b16a' : '#8ab89f');

    ctx2d.save();
    ctx2d.globalAlpha = dimmed ? 0.28 : 1;

    // Outer ambient glow for main characters or selected node
    if ((node.roleTier === 'main' || selected) && !dimmed) {
      const glow = ctx2d.createRadialGradient(x, y, r * 0.4, x, y, r * 1.85);
      glow.addColorStop(0, selected ? 'rgba(253, 230, 138, 0.36)' : 'rgba(214, 177, 106, 0.22)');
      glow.addColorStop(1, 'rgba(214, 177, 106, 0)');
      ctx2d.fillStyle = glow;
      ctx2d.beginPath();
      ctx2d.arc(x, y, r * 1.85, 0, Math.PI * 2);
      ctx2d.fill();
    }

    // Medallion base
    ctx2d.beginPath();
    ctx2d.arc(x, y, r, 0, Math.PI * 2);
    ctx2d.fillStyle = baseFill;
    ctx2d.fill();
    ctx2d.lineWidth = selected ? 2.8 : (node.roleTier === 'main' ? 2.1 : 1.3);
    ctx2d.strokeStyle = strokeClr;
    ctx2d.stroke();

    // Abstract geometric motif (unique deterministic petals/spokes from name hash)
    const sides = 5 + (seed % 4);
    const rot = ((seed >> 4) % 360) * (Math.PI / 180);
    ctx2d.save();
    ctx2d.translate(x, y);
    ctx2d.rotate(rot);
    ctx2d.strokeStyle = `hsla(${hue}, 55%, 72%, 0.26)`;
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    for (let i = 0; i < sides; i++) {
      const a1 = (i * Math.PI * 2) / sides;
      const a2 = ((i + 2) * Math.PI * 2) / sides;
      ctx2d.moveTo(Math.cos(a1) * r * 0.82, Math.sin(a1) * r * 0.82);
      ctx2d.lineTo(Math.cos(a2) * r * 0.82, Math.sin(a2) * r * 0.82);
    }
    ctx2d.stroke();
    ctx2d.restore();

    // Crisp serif monogram initial
    const stripped = node.name.replace(SURNAME_TITLES, '').trim() || node.name;
    const initial = (stripped.charAt(0) || '?').toUpperCase();
    ctx2d.fillStyle = selected ? '#ffffff' : (node.roleTier === 'main' ? '#f5e1b5' : '#dbeee3');
    ctx2d.font = `700 ${Math.round(r * 0.88)}px "Playfair Display", Georgia, serif`;
    ctx2d.textAlign = 'center';
    ctx2d.textBaseline = 'middle';
    ctx2d.fillText(initial, x, y + 1);

    // Readable nameplate pill below node
    ctx2d.font = `600 11.5px Inter, system-ui, sans-serif`;
    const shortName = node.name.length > 20 ? node.name.slice(0, 19) + '…' : node.name;
    const txtW = ctx2d.measureText(shortName).width;
    const pillW = txtW + 12;
    const pillX = x - pillW / 2;
    const pillY = y + r + 5;
    ctx2d.fillStyle = selected ? 'rgba(18, 56, 40, 0.96)' : 'rgba(6, 17, 12, 0.84)';
    ctx2d.beginPath();
    if (ctx2d.roundRect) ctx2d.roundRect(pillX, pillY, pillW, 17, 6);
    else ctx2d.rect(pillX, pillY, pillW, 17);
    ctx2d.fill();
    ctx2d.strokeStyle = selected ? 'rgba(253, 230, 138, 0.65)' : 'rgba(214, 177, 106, 0.25)';
    ctx2d.lineWidth = 0.8;
    ctx2d.stroke();
    ctx2d.fillStyle = selected ? '#fde68a' : '#f2ead6';
    ctx2d.fillText(shortName, x, pillY + 9);

    ctx2d.restore();
  }

  // ── UI Controller & Interactive Canvas State ──
  const uiState = {
    network: null,
    viewMode: 'graph', // 'graph' | 'list'
    selectedNodeId: null,
    selectedEdgeId: null,
    relFilter: 'all',
    roleFilter: 'all',
    searchQuery: '',
    fullscreen: false,
    reducedMotion: false,
    cam: { x: 0, y: 0, zoom: 1 },
    positions: new Map(), // id -> { x, y, vx, vy, r, pinned }
    dragNodeId: null,
    panning: false,
    lastPointer: { x: 0, y: 0 },
    movedDuringDrag: false,
    rafId: null,
    activeCtx: null
  };

  function checkReducedMotion() {
    try {
      return Boolean(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function layoutGraphPositions(network, width, height) {
    uiState.positions.clear();
    const nodes = network.nodes || [];
    const n = nodes.length;
    if (!n) return;
    const cx = width / 2;
    const cy = height / 2;
    const mainNodes = nodes.filter(x => x.roleTier === 'main');
    const supNodes = nodes.filter(x => x.roleTier !== 'main');

    mainNodes.forEach((node, i) => {
      const ang = (i / Math.max(1, mainNodes.length)) * Math.PI * 2 - Math.PI / 2;
      const rad = mainNodes.length <= 1 ? 0 : Math.min(width, height) * 0.2;
      uiState.positions.set(node.id, {
        x: cx + Math.cos(ang) * rad,
        y: cy + Math.sin(ang) * rad,
        vx: 0,
        vy: 0,
        r: 22,
        pinned: false
      });
    });

    supNodes.forEach((node, i) => {
      const ang = (i / Math.max(1, supNodes.length)) * Math.PI * 2 + 0.35;
      const rad = Math.min(width, height) * 0.37;
      uiState.positions.set(node.id, {
        x: cx + Math.cos(ang) * rad,
        y: cy + Math.sin(ang) * rad,
        vx: 0,
        vy: 0,
        r: 15.5,
        pinned: false
      });
    });

    // Run deterministic force relaxation passes cleanly even under reduced motion
    const edges = network.edges || [];
    for (let iter = 0; iter < 55; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        const a = uiState.positions.get(nodes[i].id);
        for (let j = i + 1; j < nodes.length; j++) {
          const b = uiState.positions.get(nodes[j].id);
          const dx = b.x - a.x || 0.5;
          const dy = b.y - a.y || 0.5;
          const dist = Math.hypot(dx, dy) || 1;
          const minSep = (a.r + b.r) * 2.45;
          if (dist < minSep) {
            const push = ((minSep - dist) / dist) * 0.28;
            a.x -= dx * push;
            a.y -= dy * push;
            b.x += dx * push;
            b.y += dy * push;
          }
        }
        // Gentle pull toward center
        a.x += (cx - a.x) * 0.015;
        a.y += (cy - a.y) * 0.015;
      }
      for (const ed of edges) {
        const a = uiState.positions.get(ed.source);
        const b = uiState.positions.get(ed.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const target = 115;
        const force = ((dist - target) / dist) * 0.05;
        a.x += dx * force;
        a.y += dy * force;
        b.x -= dx * force;
        b.y -= dy * force;
      }
    }
  }

  function getFilteredGraph(network) {
    if (!network || network.status !== 'ok') return { nodes: [], edges: [] };
    const q = uiState.searchQuery.trim().toLowerCase();
    const roleF = uiState.roleFilter;
    const relF = uiState.relFilter;

    let visibleNodes = network.nodes.filter(n => {
      if (roleF === 'main' && n.roleTier !== 'main') return false;
      if (q) {
        const hay = `${n.name} ${n.aliases.join(' ')} ${n.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const nodeSet = new Set(visibleNodes.map(n => n.id));
    let visibleEdges = network.edges.filter(ed => {
      if (!nodeSet.has(ed.source) || !nodeSet.has(ed.target)) return false;
      if (relF !== 'all' && ed.type !== relF) return false;
      return true;
    });

    if (relF !== 'all') {
      const connectedIds = new Set();
      visibleEdges.forEach(ed => { connectedIds.add(ed.source); connectedIds.add(ed.target); });
      visibleNodes = visibleNodes.filter(n => connectedIds.has(n.id) || n.id === uiState.selectedNodeId);
    }

    return { nodes: visibleNodes, edges: visibleEdges };
  }

  function renderCanvasFrame() {
    const canvas = document.getElementById('cu-graph-canvas');
    if (!canvas || !uiState.network || uiState.network.status !== 'ok' || uiState.viewMode !== 'graph') return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.round(rect.width || 680));
    const h = Math.max(260, Math.round(rect.height || 460));
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Rich literary forest-obsidian atmospheric backdrop
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#0f2c1f');
    bg.addColorStop(0.55, '#071711');
    bg.addColorStop(1, '#040b08');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 + uiState.cam.x, h / 2 + uiState.cam.y);
    ctx.scale(uiState.cam.zoom, uiState.cam.zoom);
    ctx.translate(-w / 2, -h / 2);

    // Subtle astrolabe concentric rings
    ctx.save();
    ctx.strokeStyle = 'rgba(214, 177, 106, 0.10)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    [95, 180, 270].forEach(rad => {
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, rad, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.restore();

    const { nodes, edges } = getFilteredGraph(uiState.network);
    const activeSel = uiState.selectedNodeId;
    const neighborIds = new Set();
    if (activeSel) {
      neighborIds.add(activeSel);
      edges.forEach(ed => {
        if (ed.source === activeSel) neighborIds.add(ed.target);
        if (ed.target === activeSel) neighborIds.add(ed.source);
      });
    }

    // Draw edges with curved bezier paths & relationship encoding
    for (const ed of edges) {
      const a = uiState.positions.get(ed.source);
      const b = uiState.positions.get(ed.target);
      if (!a || !b) continue;
      const isHighlighted = uiState.selectedEdgeId === ed.id || (activeSel && (ed.source === activeSel || ed.target === activeSel));
      const dimmed = Boolean(activeSel && !isHighlighted);

      ctx.save();
      ctx.globalAlpha = dimmed ? 0.12 : (isHighlighted ? 0.95 : 0.62);
      ctx.strokeStyle = ed.color;
      ctx.lineWidth = isHighlighted ? 2.8 : Math.min(2.4, 1.1 + ed.weight * 0.18);
      if (ed.dashed) ctx.setLineDash([5, 5]);

      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const curveOffset = 18;
      const len = Math.hypot(dx, dy) || 1;
      const cx = mx - (dy / len) * curveOffset;
      const cy = my + (dx / len) * curveOffset;

      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(cx, cy, b.x, b.y);
      ctx.stroke();

      if (isHighlighted) {
        const lx = 0.25 * a.x + 0.5 * cx + 0.25 * b.x;
        const ly = 0.25 * a.y + 0.5 * cy + 0.25 * b.y;
        ctx.setLineDash([]);
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        const tag = ed.label;
        const tw = ctx.measureText(tag).width + 10;
        ctx.fillStyle = 'rgba(4, 12, 8, 0.92)';
        ctx.fillRect(lx - tw / 2, ly - 8, tw, 16);
        ctx.strokeStyle = ed.color;
        ctx.lineWidth = 0.9;
        ctx.strokeRect(lx - tw / 2, ly - 8, tw, 16);
        ctx.fillStyle = ed.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, lx, ly + 0.5);
      }
      ctx.restore();
    }

    // Draw character nodes on top
    for (const node of nodes) {
      const pos = uiState.positions.get(node.id);
      if (!pos) continue;
      const selected = node.id === activeSel;
      const dimmed = Boolean(activeSel && !neighborIds.has(node.id));
      drawCharacterSigil(ctx, pos.x, pos.y, pos.r, node, selected, dimmed);
    }

    ctx.restore();
  }

  function stepAnimationLoop() {
    if (uiState.rafId) cancelAnimationFrame(uiState.rafId);
    renderCanvasFrame();
    if (uiState.reducedMotion || uiState.viewMode !== 'graph') return;
    // Gentle organic floating motion on unpinned nodes only when modal is open
    const tick = (t) => {
      const modal = document.getElementById('character-universe-modal');
      const drawer = document.getElementById('reader-assist-drawer');
      const isVisible = Boolean((modal && modal.classList.contains('show')) || (drawer && drawer.classList.contains('show')));
      if (!isVisible || uiState.viewMode !== 'graph') {
        uiState.rafId = null;
        return;
      }
      if (!uiState.dragNodeId && uiState.network && uiState.network.status === 'ok') {
        const s = t * 0.0012;
        uiState.network.nodes.forEach((n, idx) => {
          const p = uiState.positions.get(n.id);
          if (p && !p.pinned) {
            p.x += Math.sin(s + idx * 1.3) * 0.045;
            p.y += Math.cos(s * 0.9 + idx * 1.7) * 0.045;
          }
        });
      }
      renderCanvasFrame();
      uiState.rafId = requestAnimationFrame(tick);
    };
    uiState.rafId = requestAnimationFrame(tick);
  }

  function canvasToWorld(canvas, clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const w = rect.width || 680;
    const h = rect.height || 460;
    const wx = ((sx - w / 2 - uiState.cam.x) / uiState.cam.zoom) + w / 2;
    const wy = ((sy - h / 2 - uiState.cam.y) / uiState.cam.zoom) + h / 2;
    return { wx, wy, sx, sy };
  }

  function hitTestNode(wx, wy, nodes) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const p = uiState.positions.get(nodes[i].id);
      if (!p) continue;
      if (Math.hypot(wx - p.x, wy - p.y) <= p.r + 7) return nodes[i];
    }
    return null;
  }

  function hitTestEdge(wx, wy, edges) {
    for (const ed of edges) {
      const a = uiState.positions.get(ed.source);
      const b = uiState.positions.get(ed.target);
      if (!a || !b) continue;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (Math.hypot(wx - mx, wy - my) <= 22) return ed;
    }
    return null;
  }

  function buildInspectorHtml(network) {
    const h = H();
    if (!network || network.status !== 'ok') return '';
    if (uiState.selectedEdgeId) {
      const edge = network.edges.find(e => e.id === uiState.selectedEdgeId);
      if (edge) {
        const src = network.nodes.find(n => n.id === edge.source);
        const tgt = network.nodes.find(n => n.id === edge.target);
        return `
          <div class="cu-inspector-card" id="cu-inspector-panel">
            <div class="cu-inspector-head">
              <div>
                <span class="cu-rel-pill" style="background:${edge.color}22; color:${edge.color}; border-color:${edge.color}66;">${h.escapeHtml(edge.label)}</span>
                <h4 style="margin:0.35rem 0 0.1rem; font-size:0.95rem;">${h.escapeHtml(src?.name || '')} ↔ ${h.escapeHtml(tgt?.name || '')}</h4>
                <div style="font-size:0.74rem; opacity:0.76;">${edge.confident ? 'Explicit textual evidence found' : 'Uncertain — inferred solely from scene co-occurrence'} · Strength ${edge.weight}</div>
              </div>
              <button type="button" class="companion-link-btn" id="cu-clear-select-btn">Reset</button>
            </div>
            <div class="cu-evidence-list">
              ${edge.evidenceRefs.map(r => `
                <div class="cu-evidence-item">
                  <button type="button" class="companion-cite-btn cu-jump-cite" data-ch="${r.chapterIdx}" data-para="${r.paraIdx}">Ch. ${r.chapterNumber} · ¶${r.paraNumber}</button>
                  <p>"${h.escapeHtml(r.quote)}"</p>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      }
    }

    const node = network.nodes.find(n => n.id === uiState.selectedNodeId) || network.nodes[0];
    if (!node) return '';
    const connectedEdges = network.edges.filter(e => e.source === node.id || e.target === node.id);
    const maxChCount = Math.max(1, ...node.appearancesByChapter.map(a => a.count));

    return `
      <div class="cu-inspector-card" id="cu-inspector-panel">
        <div class="cu-inspector-head">
          <div>
            <span class="cu-role-pill ${node.roleTier === 'main' ? 'is-main' : ''}">${h.escapeHtml(node.roleLabel)}</span>
            <h4 style="margin:0.3rem 0 0.1rem; font-size:1rem;">${h.escapeHtml(node.name)}</h4>
            ${node.aliases.length ? `<div style="font-size:0.75rem; opacity:0.8;">Also referred to as: <strong>${h.escapeHtml(node.aliases.join(', '))}</strong></div>` : ''}
          </div>
          <div style="display:flex; gap:0.35rem; flex-wrap:wrap; justify-content:flex-end;">
            <button type="button" class="btn-secondary btn-sm cu-open-timeline-char" data-name="${h.escapeHtml(node.name)}" style="font-size:0.72rem; padding:0.25rem 0.55rem;">Timeline Events</button>
            <button type="button" class="btn-secondary btn-sm cu-ask-ai-char" data-name="${h.escapeHtml(node.name)}" style="font-size:0.72rem; padding:0.25rem 0.55rem;">Ask AI Companion</button>
          </div>
        </div>

        <p style="font-size:0.8rem; line-height:1.5; margin:0.45rem 0;">${h.escapeHtml(node.description)}</p>

        <div style="font-size:0.72rem; font-weight:700; opacity:0.78; margin-top:0.5rem;">APPEARANCE TIMELINE (ACCESSED CHAPTERS ONLY)</div>
        <div class="cu-timeline-bars">
          ${node.appearancesByChapter.slice(0, 12).map(ch => `
            <button type="button" class="cu-bar-chip cu-jump-cite" data-ch="${ch.chapterIdx}" data-para="${ch.firstParaIdx}" title="${h.escapeHtml(ch.chapterTitle)} (${ch.count}×)">
              <span>Ch.${ch.chapterNumber}</span>
              <span class="cu-bar-track"><span class="cu-bar-fill" style="width:${Math.round((ch.count / maxChCount) * 100)}%"></span></span>
              <span>${ch.count}</span>
            </button>
          `).join('')}
        </div>

        ${connectedEdges.length ? `
          <div style="font-size:0.72rem; font-weight:700; opacity:0.78; margin-top:0.55rem;">VERIFIED CONNECTIONS (${connectedEdges.length})</div>
          <div class="cu-rel-list">
            ${connectedEdges.slice(0, 8).map(ed => {
              const otherId = ed.source === node.id ? ed.target : ed.source;
              const other = network.nodes.find(x => x.id === otherId);
              return `
                <button type="button" class="cu-rel-item" data-edge-id="${ed.id}">
                  <span><strong>${h.escapeHtml(other?.name || '')}</strong></span>
                  <span class="cu-rel-pill" style="background:${ed.color}22; color:${ed.color}; border-color:${ed.color}55;">${h.escapeHtml(ed.label)}</span>
                </button>
              `;
            }).join('')}
          </div>
        ` : `<div style="font-size:0.76rem; opacity:0.7; margin-top:0.45rem;">No co-occurring relationships detected yet in your accessed passages.</div>`}

        <div class="cu-evidence-list" style="margin-top:0.55rem;">
          ${node.samples.slice(0, 2).map(s => `
            <div class="cu-evidence-item">
              <button type="button" class="companion-cite-btn cu-jump-cite" data-ch="${s.chapterIdx}" data-para="${s.paraIdx}">Ch. ${s.chapterNumber} · ¶${s.paraNumber}</button>
              <p>"${h.escapeHtml(s.quote)}"</p>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function buildAccessibleListHtml(network) {
    const h = H();
    const { nodes, edges } = getFilteredGraph(network);
    if (!nodes.length) {
      return `<div class="companion-empty-intro">No characters match your current filter. Clear search or relationship filters to view accessed characters.</div>`;
    }
    return `
      <div class="cu-accessible-list" id="cu-accessible-list" role="list">
        ${nodes.map(n => {
          const rels = edges.filter(e => e.source === n.id || e.target === n.id);
          return `
            <article class="cu-list-card ${uiState.selectedNodeId === n.id ? 'is-selected' : ''}" role="listitem" tabindex="0" data-node-id="${n.id}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                <div>
                  <span class="cu-role-pill ${n.roleTier === 'main' ? 'is-main' : ''}">${h.escapeHtml(n.roleLabel)}</span>
                  <strong style="margin-left:0.35rem;">${h.escapeHtml(n.name)}</strong>
                  ${n.aliases.length ? `<span style="font-size:0.74rem;opacity:0.75;"> (${h.escapeHtml(n.aliases.join(', '))})</span>` : ''}
                </div>
                <span style="font-size:0.75rem;opacity:0.78;">${n.mentions} mentions · ${n.appearancesByChapter.length} ch.</span>
              </div>
              <p style="margin:0.35rem 0;font-size:0.79rem;line-height:1.45;">${h.escapeHtml(n.description)}</p>
              ${rels.length ? `<div style="display:flex;flex-wrap:wrap;gap:0.3rem;margin-top:0.3rem;">${rels.slice(0, 5).map(ed => {
                const other = network.nodes.find(x => x.id === (ed.source === n.id ? ed.target : ed.source));
                return `<span class="cu-rel-pill" style="background:${ed.color}1e;color:${ed.color};border-color:${ed.color}55;">${h.escapeHtml(other?.name || '')}: ${h.escapeHtml(ed.label)}</span>`;
              }).join('')}</div>` : ''}
              <div style="display:flex;gap:0.35rem;flex-wrap:wrap;margin-top:0.4rem;">
                <button type="button" class="companion-cite-btn cu-jump-cite" data-ch="${n.firstAppearance.chapterIdx}" data-para="${n.firstAppearance.paraIdx}">First seen: Ch. ${n.firstAppearance.chapterNumber} · ¶${n.firstAppearance.paraNumber}</button>
                <button type="button" class="btn-secondary btn-sm cu-select-node-btn" data-node-id="${n.id}" style="font-size:0.71rem;padding:0.15rem 0.5rem;">Inspect</button>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderStage(container, ctx = {}, opts = {}) {
    if (!container) return;
    const h = H();
    uiState.activeCtx = ctx;
    uiState.reducedMotion = checkReducedMotion();
    const network = extractCharacterNetwork(ctx);
    uiState.network = network;
    if (!uiState.selectedNodeId && network.nodes.length) {
      uiState.selectedNodeId = network.nodes[0].id;
    } else if (uiState.selectedNodeId && !network.nodes.some(n => n.id === uiState.selectedNodeId)) {
      uiState.selectedNodeId = network.nodes[0]?.id || null;
    }

    const book = ctx.book || {};
    const scopeText = network.scope?.scopeSummary || 'Accessed chapters only';

    if (network.status !== 'ok') {
      container.innerHTML = `
        <div class="cu-empty-state" id="cu-empty-state">
          <div style="font-weight:700;font-size:0.95rem;margin-bottom:0.35rem;">Character Universe Unavailable for Current Scope</div>
          <p style="margin:0;font-size:0.82rem;line-height:1.5;opacity:0.84;">${h.escapeHtml(network.reason)}</p>
          <div style="margin-top:0.5rem;font-size:0.73rem;opacity:0.7;">${h.escapeHtml(scopeText)} · No characters or relationships fabricated.</div>
        </div>
      `;
      return;
    }

    const compact = Boolean(opts.compact);
    const canvasHeight = compact ? 310 : (uiState.fullscreen ? Math.max(420, window.innerHeight - 230) : 450);

    container.innerHTML = `
      <div class="cu-workspace ${compact ? 'is-compact' : ''} ${uiState.fullscreen ? 'is-fullscreen' : ''}" id="cu-workspace">
        <div class="cu-toolbar">
          <div class="cu-toolbar-top">
            <div>
              <strong style="font-size:0.95rem;">${h.escapeHtml(book.title || 'Character Universe')}</strong>
              <span class="companion-progress-pill" style="margin-left:0.4rem;">${network.nodes.length} characters · ${network.edges.length} links</span>
              <div style="font-size:0.73rem;opacity:0.76;margin-top:0.15rem;">${h.escapeHtml(scopeText)}</div>
            </div>
            <div style="display:flex;gap:0.35rem;flex-wrap:wrap;align-items:center;">
              <button type="button" class="btn-secondary btn-sm" id="cu-view-toggle-btn" aria-label="Switch between interactive graph and accessible character list">
                ${uiState.viewMode === 'graph' ? '☰ Accessible List' : '✦ Network Graph'}
              </button>
              ${compact ? `<button type="button" class="btn-primary btn-sm" id="cu-open-stage-btn">Open Full Interactive Stage</button>` : `<button type="button" class="btn-secondary btn-sm" id="cu-fullscreen-btn" aria-label="Toggle fullscreen character universe">${uiState.fullscreen ? 'Exit Fullscreen' : '⛶ Fullscreen'}</button>`}
            </div>
          </div>

          <div class="cu-filters-row">
            <input type="search" id="cu-search-input" value="${h.escapeHtml(uiState.searchQuery)}" placeholder="Search characters or aliases…" aria-label="Search characters in network" />
            <select id="cu-role-filter" aria-label="Filter character tier">
              <option value="all" ${uiState.roleFilter === 'all' ? 'selected' : ''}>All Characters</option>
              <option value="main" ${uiState.roleFilter === 'main' ? 'selected' : ''}>Main Only</option>
            </select>
            <div class="cu-rel-chips" role="group" aria-label="Relationship filter">
              <button type="button" class="companion-chip-btn ${uiState.relFilter === 'all' ? 'active' : ''}" data-rel="all">All</button>
              ${Object.entries(RELATIONSHIP_TYPES).map(([k, info]) => `
                <button type="button" class="companion-chip-btn ${uiState.relFilter === k ? 'active' : ''}" data-rel="${k}" style="--cu-dot:${info.color};">
                  <span class="cu-dot" style="background:${info.color};"></span>${info.label.split(' ')[0]}
                </button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="cu-stage-grid">
          <div class="cu-canvas-pane">
            ${uiState.viewMode === 'graph' ? `
              <canvas id="cu-graph-canvas" style="width:100%;height:${canvasHeight}px;" tabindex="0" aria-label="Interactive character relationship network graph. Use Accessible List button for keyboard list navigation."></canvas>
              <div class="cu-zoom-hud">
                <button type="button" id="cu-zoom-in-btn" title="Zoom In" aria-label="Zoom in graph">+</button>
                <button type="button" id="cu-zoom-out-btn" title="Zoom Out" aria-label="Zoom out graph">−</button>
                <button type="button" id="cu-zoom-reset-btn" title="Reset View" aria-label="Reset graph view">Reset</button>
              </div>
              <div class="cu-legend-bar">
                ${Object.entries(RELATIONSHIP_TYPES).map(([, info]) => `<span><i style="background:${info.color};"></i>${info.label}</span>`).join('')}
              </div>
            ` : buildAccessibleListHtml(network)}
          </div>

          <div class="cu-side-pane" id="cu-side-pane">
            ${buildInspectorHtml(network)}
          </div>
        </div>

        <div class="cu-honesty-note">
          Grounded strictly in your verified accessed passages · Uncertain co-occurrences are marked dashed · Relationships derived locally without fabricated plot details${uiState.reducedMotion ? ' · Reduced motion active' : ''}.
        </div>
      </div>
    `;

    const canvas = document.getElementById('cu-graph-canvas');
    if (canvas && uiState.viewMode === 'graph') {
      const rect = canvas.getBoundingClientRect();
      const cw = Math.max(300, Math.round(rect.width || 680));
      const ch = Math.max(260, Math.round(rect.height || canvasHeight));
      layoutGraphPositions(network, cw, ch);
      stepAnimationLoop();

      // Pointer drag, node selection, edge click, pan & wheel zoom
      canvas.addEventListener('pointerdown', (e) => {
        const { wx, wy, sx, sy } = canvasToWorld(canvas, e.clientX, e.clientY);
        const { nodes } = getFilteredGraph(uiState.network);
        const hit = hitTestNode(wx, wy, nodes);
        uiState.movedDuringDrag = false;
        uiState.lastPointer = { x: sx, y: sy };
        if (hit) {
          uiState.dragNodeId = hit.id;
          const p = uiState.positions.get(hit.id);
          if (p) p.pinned = true;
        } else {
          uiState.panning = true;
        }
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      });

      canvas.addEventListener('pointermove', (e) => {
        const { wx, wy, sx, sy } = canvasToWorld(canvas, e.clientX, e.clientY);
        const dx = sx - uiState.lastPointer.x;
        const dy = sy - uiState.lastPointer.y;
        if (Math.hypot(dx, dy) > 2.5) uiState.movedDuringDrag = true;
        uiState.lastPointer = { x: sx, y: sy };

        if (uiState.dragNodeId) {
          const p = uiState.positions.get(uiState.dragNodeId);
          if (p) {
            p.x = wx;
            p.y = wy;
            renderCanvasFrame();
          }
        } else if (uiState.panning) {
          uiState.cam.x += dx;
          uiState.cam.y += dy;
          renderCanvasFrame();
        }
      });

      canvas.addEventListener('pointerup', (e) => {
        if (!uiState.movedDuringDrag) {
          const { wx, wy } = canvasToWorld(canvas, e.clientX, e.clientY);
          const { nodes, edges } = getFilteredGraph(uiState.network);
          const hitNode = hitTestNode(wx, wy, nodes);
          if (hitNode) {
            uiState.selectedNodeId = hitNode.id;
            uiState.selectedEdgeId = null;
            refreshInspectorAndFrame();
          } else {
            const hitEdge = hitTestEdge(wx, wy, edges);
            if (hitEdge) {
              uiState.selectedEdgeId = hitEdge.id;
              refreshInspectorAndFrame();
            }
          }
        }
        uiState.dragNodeId = null;
        uiState.panning = false;
      });

      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        uiState.cam.zoom = Math.max(0.45, Math.min(2.6, uiState.cam.zoom * factor));
        renderCanvasFrame();
      }, { passive: false });
    }

    function refreshInspectorAndFrame() {
      const side = document.getElementById('cu-side-pane');
      if (side) {
        side.innerHTML = buildInspectorHtml(uiState.network);
        wireDynamicActions(side);
      }
      renderCanvasFrame();
    }

    function wireDynamicActions(scopeRoot) {
      scopeRoot.querySelectorAll('.cu-jump-cite').forEach(btn => {
        btn.addEventListener('click', () => {
          const ch = parseInt(btn.dataset.ch, 10);
          const para = parseInt(btn.dataset.para, 10);
          closeModal();
          if (global.HelixReader && typeof global.HelixReader.jumpToCitation === 'function') {
            global.HelixReader.jumpToCitation(ch, para);
          }
        });
      });
      scopeRoot.querySelectorAll('.cu-rel-item').forEach(btn => {
        btn.addEventListener('click', () => {
          uiState.selectedEdgeId = btn.dataset.edgeId;
          refreshInspectorAndFrame();
        });
      });
      const clearBtn = scopeRoot.querySelector('#cu-clear-select-btn');
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          uiState.selectedEdgeId = null;
          refreshInspectorAndFrame();
        });
      }
      scopeRoot.querySelectorAll('.cu-open-timeline-char').forEach(btn => {
        btn.addEventListener('click', () => {
          const name = btn.dataset.name;
          closeModal();
          if (global.HelixStoryTimeline && typeof global.HelixStoryTimeline.openModal === 'function') {
            global.HelixStoryTimeline.openModal(ctx, { charFilter: name, preserveFilters: true });
          }
        });
      });
      scopeRoot.querySelectorAll('.cu-ask-ai-char').forEach(btn => {
        btn.addEventListener('click', () => {
          const name = btn.dataset.name;
          closeModal();
          if (global.HelixReader && typeof global.HelixReader.openCompanion === 'function') {
            global.HelixReader.openCompanion(name);
          }
        });
      });
      scopeRoot.querySelectorAll('.cu-select-node-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          uiState.selectedNodeId = btn.dataset.nodeId;
          uiState.selectedEdgeId = null;
          refreshInspectorAndFrame();
        });
      });
      scopeRoot.querySelectorAll('.cu-list-card').forEach(card => {
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            uiState.selectedNodeId = card.dataset.nodeId;
            uiState.selectedEdgeId = null;
            refreshInspectorAndFrame();
          }
        });
      });
    }

    wireDynamicActions(container);

    // Filter & control bindings
    const viewBtn = document.getElementById('cu-view-toggle-btn');
    if (viewBtn) {
      viewBtn.addEventListener('click', () => {
        uiState.viewMode = uiState.viewMode === 'graph' ? 'list' : 'graph';
        renderStage(container, ctx, opts);
      });
    }

    const stageBtn = document.getElementById('cu-open-stage-btn');
    if (stageBtn) {
      stageBtn.addEventListener('click', () => openModal(ctx));
    }

    const fsBtn = document.getElementById('cu-fullscreen-btn');
    if (fsBtn) {
      fsBtn.addEventListener('click', () => {
        uiState.fullscreen = !uiState.fullscreen;
        const overlay = document.getElementById('character-universe-modal');
        if (overlay) overlay.classList.toggle('is-cu-fullscreen', uiState.fullscreen);
        renderStage(container, ctx, opts);
      });
    }

    const searchInput = document.getElementById('cu-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        uiState.searchQuery = searchInput.value;
        if (uiState.viewMode === 'graph') renderCanvasFrame();
        else {
          const pane = container.querySelector('.cu-canvas-pane');
          if (pane) {
            pane.innerHTML = buildAccessibleListHtml(uiState.network);
            wireDynamicActions(pane);
          }
        }
      });
    }

    const roleSel = document.getElementById('cu-role-filter');
    if (roleSel) {
      roleSel.addEventListener('change', () => {
        uiState.roleFilter = roleSel.value;
        renderStage(container, ctx, opts);
      });
    }

    container.querySelectorAll('[data-rel]').forEach(btn => {
      btn.addEventListener('click', () => {
        uiState.relFilter = btn.dataset.rel;
        renderStage(container, ctx, opts);
      });
    });

    const zin = document.getElementById('cu-zoom-in-btn');
    const zout = document.getElementById('cu-zoom-out-btn');
    const zres = document.getElementById('cu-zoom-reset-btn');
    if (zin) zin.addEventListener('click', () => { uiState.cam.zoom = Math.min(2.6, uiState.cam.zoom * 1.2); renderCanvasFrame(); });
    if (zout) zout.addEventListener('click', () => { uiState.cam.zoom = Math.max(0.45, uiState.cam.zoom * 0.82); renderCanvasFrame(); });
    if (zres) zres.addEventListener('click', () => {
      syncReducedMotionState();
      uiState.cam = { x: 0, y: 0, zoom: 1 };
      const c = document.getElementById('cu-graph-canvas');
      if (c) {
        const r = c.getBoundingClientRect();
        layoutGraphPositions(uiState.network, Math.max(300, r.width || 680), Math.max(260, r.height || canvasHeight));
      }
      renderCanvasFrame();
    });
  }

  function syncReducedMotionState() {
    uiState.reducedMotion = checkReducedMotion();
    if (uiState.reducedMotion && uiState.rafId) {
      cancelAnimationFrame(uiState.rafId);
      uiState.rafId = null;
    }
    const note = document.querySelector('#cu-workspace .cu-honesty-note');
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
    const modal = document.getElementById('character-universe-modal');
    const body = document.getElementById('character-universe-modal-body');
    if (!modal || !body) return;
    const drawerMount = document.getElementById('reader-char-universe-mount');
    if (drawerMount) drawerMount.innerHTML = '';
    const liveCtx = ctx || (global.HelixReader && typeof global.HelixReader.getRecapContext === 'function' ? global.HelixReader.getRecapContext() : {});
    modal.classList.add('show');
    renderStage(body, liveCtx, { compact: false });
    if (opts && opts.selectedName && uiState.network && Array.isArray(uiState.network.nodes)) {
      const targetLow = String(opts.selectedName).trim().toLowerCase();
      const found = uiState.network.nodes.find((n) =>
        String(n.name || '').toLowerCase() === targetLow ||
        (Array.isArray(n.aliases) && n.aliases.some((a) => String(a || '').toLowerCase() === targetLow))
      );
      if (found) {
        uiState.selectedNodeId = found.id;
        uiState.selectedEdgeId = null;
        renderStage(body, liveCtx, { compact: false });
      }
    }
  }

  function closeModal() {
    const modal = document.getElementById('character-universe-modal');
    const body = document.getElementById('character-universe-modal-body');
    if (modal) {
      modal.classList.remove('show', 'is-cu-fullscreen');
    }
    if (body) body.innerHTML = '';
    uiState.fullscreen = false;
    if (uiState.rafId) {
      cancelAnimationFrame(uiState.rafId);
      uiState.rafId = null;
    }
  }

  try {
    const rmQuery = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)');
    if (rmQuery && typeof rmQuery.addEventListener === 'function') {
      rmQuery.addEventListener('change', syncReducedMotionState);
    }
  } catch (_) {}

  global.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const m = document.getElementById('character-universe-modal');
      if (m && m.classList.contains('show')) closeModal();
    }
  });

  global.HelixCharacterUniverse = {
    RELATIONSHIP_TYPES,
    extractCharacterNetwork,
    renderStage,
    openModal,
    closeModal
  };
})(typeof window !== 'undefined' ? window : globalThis);
