/* ==========================================================================
   Helix Reader V3 — Helix Universe (Interactive Literary Knowledge Graph)
   Connects Books, Authors, Genres, Subjects, Historical Periods, Contextual
   Traditions & Private User Knowledge Connections with strict separation of
   Verified Factual metadata vs Inferred Thematic Similarities.
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml, sanitizeUrl } = global.HelixSecurity;

  const NODE_STYLES = {
    book: { label: 'Book', color: '#163c30', border: '#c6a464', radius: 19, icon: 'B' },
    author: { label: 'Author', color: '#2b3d54', border: '#9fb6cf', radius: 16, icon: 'A' },
    genre: { label: 'Genre', color: '#9c7532', border: '#e9cf96', radius: 15, icon: 'G' },
    subject: { label: 'Subject', color: '#2c6e63', border: '#a3d9cf', radius: 11, icon: 'S' },
    period: { label: 'Historical Period', color: '#5f4938', border: '#d9bfa9', radius: 14, icon: 'P' },
    tradition: { label: 'Tradition (Inferred)', color: '#524468', border: '#c4b5df', radius: 14, icon: 'T' }
  };

  const PERIOD_DEFS = [
    { id: 'period:ancient', label: 'Classical Antiquity (<500)', test: (y) => y < 500 },
    { id: 'period:early', label: 'Medieval & Early Print (500–1699)', test: (y) => y >= 500 && y < 1700 },
    { id: 'period:enlightenment', label: 'Enlightenment & Romantic (1700–1837)', test: (y) => y >= 1700 && y <= 1837 },
    { id: 'period:victorian', label: 'Victorian & Late 19th C. (1838–1900)', test: (y) => y >= 1838 && y <= 1900 },
    { id: 'period:modern', label: 'Modern & Contemporary (1901+)', test: (y) => y >= 1901 }
  ];

  const UI = {
    focalId: 'book:RES-FIC-0021',
    selectedNodeId: 'book:RES-FIC-0021',
    expansionDepth: 1,
    viewMode: 'canvas', // 'canvas' | 'list'
    canvasDimension: '3d', // '3d' | '2d'
    inspectorOpen: true,
    searchQuery: '',
    edgeFilters: { factual: true, inferred: true, user: true },
    nodeFilters: { book: true, author: true, genre: true, subject: true, period: true, tradition: true },
    zoom: 1,
    panX: 0,
    panY: 0,
    remoteBooks: [],
    isFetchingLive: false,
    connectDraftSourceId: '',
    renderCount: 0,
    lastLayoutMs: 0,
    _galaxyHandle: null
  };

  let graphNodes = [];
  let graphEdges = [];
  let nodeById = new Map();
  let animRafId = null;
  let canvasState = {
    draggingNode: null,
    panning: false,
    lastPtrX: 0,
    lastPtrY: 0,
    movedDist: 0,
    hoveredNodeId: null
  };

  function getApp() {
    return global.HelixApp;
  }

  function getCatalogPool() {
    const app = getApp();
    if (!app) return [];
    const seen = new Set();
    const out = [];
    for (const b of [...(app.masterBooks || []), ...(app.customBooks || []), ...UI.remoteBooks]) {
      if (!b || !b.id || seen.has(b.id)) continue;
      seen.add(b.id);
      out.push(b);
    }
    return out;
  }

  function getHistoricalPeriod(yearVal) {
    const y = Number(yearVal || 1900);
    return PERIOD_DEFS.find((p) => p.test(y)) || PERIOD_DEFS[PERIOD_DEFS.length - 1];
  }

  function getContextualTraditions(book) {
    const y = Number(book.year || 1900);
    const kw = (book.keywords || []).map((k) => String(k).toLowerCase()).join(' ');
    const g = String(book.genre || book.topic || '').toLowerCase();
    const hay = `${kw} ${g}`;
    const list = [];

    if (y >= 1780 && y <= 1850 && /gothic|romantic|regency|frankenstein|shelley|austen|manners|horror|dracula/.test(hay)) {
      list.push({
        id: 'tradition:romantic-gothic',
        label: 'Romantic & Gothic Print Milieu',
        reason: 'Inferred era + genre grouping (c. 1780–1850)',
        isInferred: true
      });
    }
    if (y < 500 && /philosophy|stoicism|ethics|justice|republic|meditations/.test(hay)) {
      list.push({
        id: 'tradition:classical-philosophy',
        label: 'Classical Ethical & Civic Texts',
        reason: 'Inferred chronological-subject grouping (<500 CE)',
        isInferred: true
      });
    }
    if (y >= 1848 && y <= 1914 && /mystery|detective|victorian|realism|russia|psychological|crime|dostoevsky|adventure/.test(hay)) {
      list.push({
        id: 'tradition:19c-realism',
        label: 'Victorian & Realist Narrative Archive',
        reason: 'Inferred 19th-century realist & genre grouping',
        isInferred: true
      });
    }
    if (/science|technology|evolution|physics|astronomy|relativity|mathematics/.test(hay)) {
      list.push({
        id: 'tradition:scientific-inquiry',
        label: 'Foundational Scientific Discourse',
        reason: 'Inferred STEM & natural philosophy subject grouping',
        isInferred: true
      });
    }
    return list;
  }

  function getUserConnections() {
    const app = getApp();
    return (app && app.state && Array.isArray(app.state.universeConnections)) ? app.state.universeConnections : [];
  }

  function buildKnowledgeSubgraph() {
    const t0 = performance.now();
    const pool = getCatalogPool();
    const focalBookId = UI.focalId.startsWith('book:') ? UI.focalId.slice(5) : '';
    const focusBook = pool.find((b) => b.id === focalBookId) || pool[0] || null;
    if (!focusBook) {
      graphNodes = [];
      graphEdges = [];
      nodeById = new Map();
      return;
    }

    const maxBooks = UI.expansionDepth >= 2 ? 24 : 11;
    const scoredBooks = pool.map((b) => {
      if (b.id === focusBook.id) return { book: b, score: 1000, sharedSubjects: [] };
      const fKw = new Set((focusBook.keywords || []).map((k) => String(k).toLowerCase()));
      const bKw = (b.keywords || []).map((k) => String(k).toLowerCase());
      const sharedSubjects = bKw.filter((k) => fKw.has(k));
      let s = sharedSubjects.length * 14;
      if (b.author === focusBook.author) s += 32;
      if ((b.genre || b.topic) === (focusBook.genre || focusBook.topic)) s += 16;
      if (getHistoricalPeriod(b.year).id === getHistoricalPeriod(focusBook.year).id) s += 8;
      if (b._expandedLive) s += 45;
      return { book: b, score: s, sharedSubjects };
    });
    scoredBooks.sort((a, b) => b.score - a.score);

    const chosenBooks = scoredBooks.slice(0, maxBooks).map((x) => x.book);
    // Guarantee books referenced by user connections are present in node map
    const userLinks = getUserConnections();
    const bookById = new Map(pool.map((b) => [b.id, b]));
    userLinks.forEach((conn) => {
      [conn.sourceId, conn.targetId].forEach((nid) => {
        if (String(nid).startsWith('book:')) {
          const b = bookById.get(nid.slice(5));
          if (b && !chosenBooks.some((cb) => cb.id === b.id)) chosenBooks.push(b);
        }
      });
    });

    const nMap = new Map();
    const eList = [];
    const eSeen = new Set();

    const ensureNode = (id, props) => {
      if (!nMap.has(id)) {
        nMap.set(id, {
          id,
          type: props.type || 'subject',
          label: props.label || id,
          subtitle: props.subtitle || '',
          book: props.book || null,
          isInferredNode: Boolean(props.isInferredNode),
          degree: 0,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0
        });
      }
      return nMap.get(id);
    };

    const addEdge = (source, target, props) => {
      if (!source || !target || source === target) return;
      const ordered = source < target ? `${source}::${target}::${props.relationKey}` : `${target}::${source}::${props.relationKey}`;
      if (eSeen.has(ordered)) return;
      eSeen.add(ordered);
      eList.push({
        id: props.id || ordered,
        source,
        target,
        relationClass: props.relationClass || 'factual', // 'factual' | 'inferred' | 'user'
        relationKey: props.relationKey,
        label: props.label,
        evidence: props.evidence || ''
      });
    };

    const subjectFreq = new Map();
    chosenBooks.forEach((b) => {
      (b.keywords || []).slice(0, 4).forEach((kw) => {
        const clean = String(kw || '').trim().toLowerCase();
        if (clean) subjectFreq.set(clean, (subjectFreq.get(clean) || 0) + 1);
      });
    });

    chosenBooks.forEach((b) => {
      const bNodeId = `book:${b.id}`;
      ensureNode(bNodeId, {
        type: 'book',
        label: b.title,
        subtitle: `${b.author} · ${b.year || 'Edition'} · ${b.genre || b.topic}`,
        book: b
      });

      // 1. Verified Author
      if (b.author && b.author !== 'Unknown Author') {
        const aId = `author:${b.author.toLowerCase()}`;
        ensureNode(aId, { type: 'author', label: b.author, subtitle: 'Verified Author' });
        addEdge(bNodeId, aId, {
          relationClass: 'factual',
          relationKey: 'authored_by',
          label: 'authored by',
          evidence: `Verified bibliographic authorship (${b.contentSource || 'Catalog'})`
        });
      }

      // 2. Verified Genre
      const gName = b.genre || b.topic;
      if (gName) {
        const gId = `genre:${gName.toLowerCase()}`;
        ensureNode(gId, { type: 'genre', label: gName, subtitle: 'Literary Genre' });
        addEdge(bNodeId, gId, {
          relationClass: 'factual',
          relationKey: 'classified_in',
          label: 'classified under',
          evidence: 'Verified catalog subject genre'
        });
      }

      // 3. Verified Subjects (include all focus keywords + cross-book subjects or primary 2)
      const kws = (b.keywords || []).slice(0, b.id === focusBook.id ? 4 : 3);
      kws.forEach((kw) => {
        const clean = String(kw || '').trim().toLowerCase();
        if (!clean) return;
        if (b.id !== focusBook.id && UI.expansionDepth === 1 && (subjectFreq.get(clean) || 0) < 2) return;
        const sId = `subject:${clean}`;
        ensureNode(sId, { type: 'subject', label: clean, subtitle: 'Verified Subject Tag' });
        addEdge(bNodeId, sId, {
          relationClass: 'factual',
          relationKey: 'tagged_subject',
          label: 'subject metadata',
          evidence: `Verified index keyword "${clean}"`
        });
      });

      // 4. Verified Historical Period from Publication Year
      const period = getHistoricalPeriod(b.year);
      ensureNode(period.id, { type: 'period', label: period.label, subtitle: 'Historical Period' });
      addEdge(bNodeId, period.id, {
        relationClass: 'factual',
        relationKey: 'published_period',
        label: `published (${b.year || 'era'})`,
        evidence: `Verified publication era metadata (${b.year || 'Unknown year'})`
      });

      // 5. Contextual Tradition Grouping (strictly Inferred, never claiming personal influence)
      const traditions = getContextualTraditions(b);
      traditions.forEach((tr) => {
        ensureNode(tr.id, { type: 'tradition', label: tr.label, subtitle: tr.reason, isInferredNode: true });
        addEdge(bNodeId, tr.id, {
          relationClass: 'inferred',
          relationKey: 'contextual_tradition',
          label: 'inferred print tradition',
          evidence: `${tr.reason} — grouping inferred from era & subject metadata, not a claim of direct author influence.`
        });
      });
    });

    // 6. Book-to-Book connections: shared Author (Factual) vs shared Subjects/Genre+Era (Inferred)
    for (let i = 0; i < chosenBooks.length; i++) {
      for (let j = i + 1; j < chosenBooks.length; j++) {
        const a = chosenBooks[i];
        const b = chosenBooks[j];
        if (a.author && b.author && a.author === b.author && a.author !== 'Unknown Author') {
          addEdge(`book:${a.id}`, `book:${b.id}`, {
            relationClass: 'factual',
            relationKey: 'same_author',
            label: `same author (${a.author})`,
            evidence: `Verified shared creator metadata: ${a.author}`
          });
          continue;
        }
        const aKw = new Set((a.keywords || []).map((k) => String(k).toLowerCase()));
        const shared = (b.keywords || []).map((k) => String(k).toLowerCase()).filter((k) => aKw.has(k));
        const sameGenre = (a.genre || a.topic) === (b.genre || b.topic);
        const sameEra = getHistoricalPeriod(a.year).id === getHistoricalPeriod(b.year).id;

        if (shared.length >= 2 || (shared.length >= 1 && sameGenre) || (sameGenre && sameEra && (a.id === focusBook.id || b.id === focusBook.id))) {
          const reasonParts = [];
          if (shared.length) reasonParts.push(`shared subjects (${shared.slice(0, 3).join(', ')})`);
          if (sameGenre) reasonParts.push(`genre (${a.genre || a.topic})`);
          if (sameEra) reasonParts.push('same historical period');
          addEdge(`book:${a.id}`, `book:${b.id}`, {
            relationClass: 'inferred',
            relationKey: 'thematic_overlap',
            label: 'inferred thematic link',
            evidence: `Inferred overlap via ${reasonParts.join(' + ')} — NOT a historical claim of author influence.`
          });
        }
      }
    }

    // 7. User-Created Knowledge Connections (Private local + Firebase annotations sync)
    userLinks.forEach((conn) => {
      if (!conn || !conn.sourceId || !conn.targetId) return;
      ensureNode(conn.sourceId, { type: nodeTypeFromId(conn.sourceId), label: conn.sourceLabel || conn.sourceId, subtitle: 'User Linked Node' });
      ensureNode(conn.targetId, { type: nodeTypeFromId(conn.targetId), label: conn.targetLabel || conn.targetId, subtitle: 'User Linked Node' });
      addEdge(conn.sourceId, conn.targetId, {
        id: conn.id,
        relationClass: 'user',
        relationKey: `user_${conn.id}`,
        label: conn.relationLabel || 'personal insight link',
        evidence: `Personal note created ${conn.createdAt ? new Date(conn.createdAt).toLocaleDateString() : 'by you'}`
      });
    });

    // Apply Search Query Filter highlights / active Node & Edge filters
    const filteredEdges = eList.filter((e) => UI.edgeFilters[e.relationClass]);
    const rawNodes = Array.from(nMap.values()).filter((n) => UI.nodeFilters[n.type]);
    const validIds = new Set(rawNodes.map((n) => n.id));
    graphEdges = filteredEdges.filter((e) => validIds.has(e.source) && validIds.has(e.target));

    rawNodes.forEach((n) => {
      n.degree = graphEdges.reduce((c, e) => c + (e.source === n.id || e.target === n.id ? 1 : 0), 0);
    });

    // Position nodes radially around focalId for rapid deterministic convergence
    const cx = 0;
    const cy = 0;
    const oldPos = new Map(graphNodes.map((old) => [old.id, { x: old.x, y: old.y }]));
    rawNodes.forEach((n, idx) => {
      if (oldPos.has(n.id)) {
        n.x = oldPos.get(n.id).x;
        n.y = oldPos.get(n.id).y;
      } else if (n.id === UI.focalId || n.id === UI.selectedNodeId) {
        n.x = cx;
        n.y = cy;
      } else {
        const ring = n.type === 'book' ? 175 : (n.type === 'author' || n.type === 'genre' ? 120 : 230);
        const angle = (idx / Math.max(1, rawNodes.length)) * Math.PI * 2;
        n.x = cx + Math.cos(angle) * ring + ((idx % 5) - 2) * 14;
        n.y = cy + Math.sin(angle) * ring + ((idx % 3) - 1) * 14;
      }
    });

    graphNodes = rawNodes;
    nodeById = new Map(graphNodes.map((n) => [n.id, n]));
    if (!nodeById.has(UI.selectedNodeId)) {
      UI.selectedNodeId = nodeById.has(UI.focalId) ? UI.focalId : (graphNodes[0]?.id || '');
    }

    runForceTicks(85);
    UI.lastLayoutMs = Math.max(1, Math.round(performance.now() - t0));
    UI.renderCount++;
  }

  function nodeTypeFromId(id) {
    const prefix = String(id || '').split(':')[0];
    return NODE_STYLES[prefix] ? prefix : 'subject';
  }

  function runForceTicks(iterations = 85) {
    if (graphNodes.length === 0) return;
    const repulse = 6400;
    const centerPull = 0.008;
    const damping = 0.74;
    const minNodeSep = 54;

    for (let step = 0; step < iterations; step++) {
      for (let i = 0; i < graphNodes.length; i++) {
        const n1 = graphNodes[i];
        n1.vx += (0 - n1.x) * centerPull;
        n1.vy += (0 - n1.y) * centerPull;
        for (let j = i + 1; j < graphNodes.length; j++) {
          const n2 = graphNodes[j];
          const dx = n1.x - n2.x;
          const dy = n1.y - n2.y;
          const distSq = Math.max(160, dx * dx + dy * dy);
          const dist = Math.sqrt(distSq);
          let force = repulse / distSq;
          if (dist < minNodeSep) force += (minNodeSep - dist) * 0.42;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          n1.vx += fx;
          n1.vy += fy;
          n2.vx -= fx;
          n2.vy -= fy;
        }
      }

      for (const edge of graphEdges) {
        const s = nodeById.get(edge.source);
        const t = nodeById.get(edge.target);
        if (!s || !t) continue;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const targetLen = edge.relationClass === 'user' ? 128 : (edge.relationClass === 'inferred' ? 190 : 146);
        const pull = (dist - targetLen) * 0.04;
        const px = (dx / dist) * pull;
        const py = (dy / dist) * pull;
        s.vx += px;
        s.vy += py;
        t.vx -= px;
        t.vy -= py;
      }

      for (const n of graphNodes) {
        if (canvasState.draggingNode && canvasState.draggingNode.id === n.id) continue;
        if (n.id === UI.focalId) {
          n.vx *= 0.12;
          n.vy *= 0.12;
        } else {
          n.vx *= damping;
          n.vy *= damping;
        }
        n.x = Math.max(-560, Math.min(560, n.x + n.vx));
        n.y = Math.max(-440, Math.min(440, n.y + n.vy));
      }
    }
  }

  function screenToWorld(canvas, clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cx = rect.width / 2 + UI.panX;
    const cy = rect.height / 2 + UI.panY;
    return {
      wx: (sx - cx) / UI.zoom,
      wy: (sy - cy) / UI.zoom
    };
  }

  function findNodeAtWorld(wx, wy, hitPad = 10) {
    for (let i = graphNodes.length - 1; i >= 0; i--) {
      const n = graphNodes[i];
      const baseR = (NODE_STYLES[n.type]?.radius || 14) + (n.id === UI.selectedNodeId ? 4 : 0);
      if (Math.hypot(n.x - wx, n.y - wy) <= baseR + hitPad) return n;
    }
    return null;
  }

  function drawCanvas() {
    const canvas = document.getElementById('universe-graph-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
    }

    const styles = getComputedStyle(document.documentElement);
    const isDark = true;
    const textColor = styles.getPropertyValue('--text').trim() || '#f4eee1';
    const qLower = UI.searchQuery.trim().toLowerCase();

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);

    // Subtle radial coordinate grid over celestial 3D nebula
    ctx.strokeStyle = 'rgba(214, 177, 106, 0.14)';
    ctx.lineWidth = 1;
    const cx = rect.width / 2 + UI.panX;
    const cy = rect.height / 2 + UI.panY;
    [130, 260, 390].forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r * UI.zoom, 0, Math.PI * 2);
      ctx.stroke();
    });

    ctx.translate(cx, cy);
    ctx.scale(UI.zoom, UI.zoom);

    const activeId = canvasState.hoveredNodeId || UI.selectedNodeId;
    const connectedIds = new Set();
    if (activeId) {
      connectedIds.add(activeId);
      graphEdges.forEach((e) => {
        if (e.source === activeId) connectedIds.add(e.target);
        if (e.target === activeId) connectedIds.add(e.source);
      });
    }

    // Draw Edges cleanly grouped by factual vs inferred vs user
    for (const e of graphEdges) {
      const s = nodeById.get(e.source);
      const t = nodeById.get(e.target);
      if (!s || !t) continue;
      const isActiveEdge = activeId && (e.source === activeId || e.target === activeId);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(t.x, t.y);

      if (e.relationClass === 'user') {
        ctx.strokeStyle = isActiveEdge ? '#d9534f' : 'rgba(185, 78, 55, 0.72)';
        ctx.lineWidth = isActiveEdge ? 2.8 : 2.1;
      } else if (e.relationClass === 'inferred') {
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = isActiveEdge ? '#c6a464' : (isDark ? 'rgba(198,164,100,0.34)' : 'rgba(162,125,66,0.42)');
        ctx.lineWidth = isActiveEdge ? 2.1 : 1.25;
      } else {
        ctx.strokeStyle = isActiveEdge ? (isDark ? '#70c4a3' : '#163c30') : (isDark ? 'rgba(255,255,255,0.16)' : 'rgba(22,60,48,0.22)');
        ctx.lineWidth = isActiveEdge ? 2.1 : 1.25;
      }
      if (activeId && !isActiveEdge) ctx.globalAlpha = 0.25;
      ctx.stroke();

      if (isActiveEdge && (e.relationClass === 'user' || UI.zoom >= 1.1)) {
        const mx = (s.x + t.x) / 2;
        const my = (s.y + t.y) / 2;
        ctx.fillStyle = isDark ? 'rgba(18,21,18,0.88)' : 'rgba(255,252,245,0.9)';
        ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
        const tw = ctx.measureText(e.label).width + 8;
        ctx.fillRect(mx - tw / 2, my - 7, tw, 13);
        ctx.fillStyle = e.relationClass === 'user' ? '#d9534f' : (e.relationClass === 'inferred' ? '#a27d42' : textColor);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(e.label, mx, my);
      }
      ctx.restore();
    }

    // Draw Nodes
    for (const n of graphNodes) {
      const style = NODE_STYLES[n.type] || NODE_STYLES.subject;
      const isSelected = n.id === UI.selectedNodeId;
      const isFocal = n.id === UI.focalId;
      const isMatch = qLower && (`${n.label} ${n.subtitle}`.toLowerCase().includes(qLower));
      const dimmed = activeId && !connectedIds.has(n.id) && !isMatch;
      const r = style.radius + (isSelected ? 4 : (isFocal ? 2 : 0));

      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.28;

      if (isSelected || isMatch) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 6, 0, Math.PI * 2);
        ctx.fillStyle = isMatch ? 'rgba(229, 179, 87, 0.32)' : 'rgba(198, 164, 100, 0.28)';
        ctx.fill();
      }

      ctx.beginPath();
      if (n.type === 'genre') {
        ctx.moveTo(n.x, n.y - r);
        ctx.lineTo(n.x + r, n.y);
        ctx.lineTo(n.x, n.y + r);
        ctx.lineTo(n.x - r, n.y);
        ctx.closePath();
      } else if (n.type === 'period') {
        ctx.rect(n.x - r * 0.85, n.y - r * 0.85, r * 1.7, r * 1.7);
      } else {
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      }

      ctx.fillStyle = style.color;
      ctx.fill();
      if (n.isInferredNode) ctx.setLineDash([3, 3]);
      ctx.lineWidth = isSelected ? 3 : 1.6;
      ctx.strokeStyle = isSelected ? '#e9cf96' : style.border;
      ctx.stroke();
      ctx.setLineDash([]);

      // Node short monogram/icon
      ctx.fillStyle = '#fcf8ef';
      ctx.font = `700 ${Math.max(9, Math.round(r * 0.68))}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(style.icon, n.x, n.y + 0.5);

      // Node Label below node (skip deep clutter when zoomed far out unless book/selected/matched)
      if (UI.zoom >= 0.72 || n.type === 'book' || isSelected || isMatch || connectedIds.has(n.id)) {
        const shortLabel = n.label.length > 26 ? `${n.label.slice(0, 24)}…` : n.label;
        ctx.font = `${isSelected || n.type === 'book' ? '700' : '500'} 10.5px "Plus Jakarta Sans", sans-serif`;
        const w = ctx.measureText(shortLabel).width + 10;
        ctx.fillStyle = isDark ? 'rgba(18, 21, 18, 0.82)' : 'rgba(252, 248, 239, 0.88)';
        ctx.fillRect(n.x - w / 2, n.y + r + 4, w, 15);
        ctx.fillStyle = textColor;
        ctx.textBaseline = 'top';
        ctx.fillText(shortLabel, n.x, n.y + r + 5.5);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  function bindCanvasEvents() {
    const canvas = document.getElementById('universe-graph-canvas');
    if (!canvas || canvas.dataset.bound === '1') return;
    canvas.dataset.bound = '1';

    canvas.addEventListener('pointerdown', (e) => {
      const { wx, wy } = screenToWorld(canvas, e.clientX, e.clientY);
      const hitPad = e.pointerType === 'touch' ? 16 : 8;
      const hit = findNodeAtWorld(wx, wy, hitPad);
      canvasState.lastPtrX = e.clientX;
      canvasState.lastPtrY = e.clientY;
      canvasState.movedDist = 0;
      if (hit) {
        canvasState.draggingNode = hit;
      } else {
        canvasState.panning = true;
      }
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });

    canvas.addEventListener('pointermove', (e) => {
      const dx = e.clientX - canvasState.lastPtrX;
      const dy = e.clientY - canvasState.lastPtrY;
      canvasState.movedDist += Math.hypot(dx, dy);
      canvasState.lastPtrX = e.clientX;
      canvasState.lastPtrY = e.clientY;

      if (canvasState.draggingNode) {
        canvasState.draggingNode.x += dx / UI.zoom;
        canvasState.draggingNode.y += dy / UI.zoom;
        drawCanvas();
        return;
      }
      if (canvasState.panning) {
        UI.panX += dx;
        UI.panY += dy;
        drawCanvas();
        return;
      }

      const { wx, wy } = screenToWorld(canvas, e.clientX, e.clientY);
      const hover = findNodeAtWorld(wx, wy, 8);
      const nextId = hover ? hover.id : null;
      if (nextId !== canvasState.hoveredNodeId) {
        canvasState.hoveredNodeId = nextId;
        canvas.style.cursor = hover ? 'pointer' : 'grab';
        drawCanvas();
      }
    });

    const endPtr = (e) => {
      const wasClick = canvasState.movedDist < 6;
      const hit = canvasState.draggingNode;
      canvasState.draggingNode = null;
      canvasState.panning = false;
      if (wasClick) {
        if (hit) {
          selectNode(hit.id);
        } else {
          const { wx, wy } = screenToWorld(canvas, e.clientX, e.clientY);
          const pick = findNodeAtWorld(wx, wy, 14);
          if (pick) selectNode(pick.id);
        }
      }
    };
    canvas.addEventListener('pointerup', endPtr);
    canvas.addEventListener('pointercancel', endPtr);

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.9;
      setZoom(UI.zoom * factor);
    }, { passive: false });
  }

  function renderInspectorHtml() {
    const node = nodeById.get(UI.selectedNodeId) || graphNodes[0];
    if (!node) {
      return '<div class="editorial-card">Select a book or adjust graph filters to inspect relationships.</div>';
    }
    const app = getApp();
    const pool = getCatalogPool();
    const st = (app && app.state) || {};
    const nodeStyle = NODE_STYLES[node.type] || NODE_STYLES.subject;
    const incident = graphEdges.filter((e) => e.source === node.id || e.target === node.id);

    const factualEdges = incident.filter((e) => e.relationClass === 'factual');
    const inferredEdges = incident.filter((e) => e.relationClass === 'inferred');
    const userEdges = incident.filter((e) => e.relationClass === 'user');

    let coverHtml = '';
    let bookActionsHtml = '';
    if (node.type === 'book' && node.book) {
      const b = node.book;
      const saved = Array.isArray(st.wantToRead) && st.wantToRead.includes(b.id);
      const covDesc = (global.HelixCoverResolver && global.HelixCoverResolver.getImmediateCoverDescriptor(b, 'M')) || { url: '' };
      const fallbackSvg = global.HelixSecurity.getFallbackCoverSvg(b.title, b.author, b.genre || b.topic);
      coverHtml = `
        <div class="universe-insp-hero">
          <div class="universe-insp-cover" style="background-image:url('${fallbackSvg}');">
            <img src="${sanitizeUrl(covDesc.url) || fallbackSvg}" alt="Cover of ${escapeHtml(b.title)}" onerror="this.src='${fallbackSvg}'" />
          </div>
          <div style="min-width:0; flex:1;">
            <span class="universe-node-pill" style="background:${nodeStyle.color};">${escapeHtml(nodeStyle.label)}</span>
            <h3 style="font-family:var(--heading-font); font-size:1.25rem; line-height:1.2; margin:0.35rem 0 0.25rem;">${escapeHtml(b.title)}</h3>
            <div style="font-size:0.8rem; color:var(--text2);">${escapeHtml(b.author)} · ${escapeHtml(String(b.year || 'Edition'))}</div>
            <div style="font-size:0.75rem; color:var(--text3); margin-top:0.2rem;">${escapeHtml(b.availabilityLabel || b.contentSource || '')}</div>
          </div>
        </div>
        <p style="font-size:0.82rem; color:var(--text2); line-height:1.55; margin-top:0.75rem;">${escapeHtml((b.summary || b.description || '').slice(0, 220))}</p>
      `;
      bookActionsHtml = `
        <div class="universe-insp-actions">
          <button type="button" class="btn-primary btn-sm" data-book-id="${escapeHtml(b.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">Open Details</button>
          <button type="button" class="btn-secondary btn-sm" id="universe-save-book-btn" data-book-id="${escapeHtml(b.id)}" onclick="HelixUniverse.toggleSaveBook(this.dataset.bookId)">${saved ? '✓ Saved' : '+ Save to Library'}</button>
          <button type="button" class="btn-secondary btn-sm" data-node-id="${escapeHtml(node.id)}" onclick="HelixUniverse.focusNode(this.dataset.nodeId)">Focus Hub</button>
        </div>
      `;
    } else {
      const relatedBooks = pool.filter((b) => {
        if (node.type === 'author') return b.author && b.author.toLowerCase() === node.label.toLowerCase();
        if (node.type === 'genre') return (b.genre || b.topic || '').toLowerCase() === node.label.toLowerCase();
        if (node.type === 'subject') return (b.keywords || []).some((k) => String(k).toLowerCase() === node.label.toLowerCase());
        if (node.type === 'period') return getHistoricalPeriod(b.year).id === node.id;
        return getContextualTraditions(b).some((t) => t.id === node.id);
      }).slice(0, 6);

      coverHtml = `
        <div>
          <span class="universe-node-pill" style="background:${nodeStyle.color};">${escapeHtml(nodeStyle.label)}</span>
          <h3 style="font-family:var(--heading-font); font-size:1.3rem; margin:0.4rem 0 0.2rem;">${escapeHtml(node.label)}</h3>
          <div style="font-size:0.8rem; color:var(--text3);">${escapeHtml(node.subtitle)} · ${incident.length} active graph edges</div>
        </div>
        ${relatedBooks.length ? `
          <div style="margin-top:0.8rem;">
            <div class="universe-sub-label">Connected Books (${relatedBooks.length})</div>
            <div class="universe-mini-books">
              ${relatedBooks.map((rb) => {
                const isSaved = Array.isArray(st.wantToRead) && st.wantToRead.includes(rb.id);
                return `
                  <div class="universe-edge-row">
                    <button type="button" class="universe-edge-target" data-node-id="book:${escapeHtml(rb.id)}" onclick="HelixUniverse.focusNode(this.dataset.nodeId)">
                      <strong>${escapeHtml(rb.title)}</strong>
                      <span>${escapeHtml(rb.author)}</span>
                    </button>
                    <div style="display:flex; gap:0.3rem; flex-shrink:0;">
                      <button type="button" class="btn-secondary btn-sm" data-book-id="${escapeHtml(rb.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">Details</button>
                      <button type="button" class="btn-secondary btn-sm" data-book-id="${escapeHtml(rb.id)}" onclick="HelixUniverse.toggleSaveBook(this.dataset.bookId)">${isSaved ? '✓' : '+ Save'}</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      `;
    }

    const renderEdgeSection = (title, badgeCls, badgeText, list, allowDelete = false) => {
      if (!list.length) return '';
      return `
        <div class="universe-edge-group">
          <div class="universe-edge-group-head">
            <span class="universe-sub-label">${escapeHtml(title)} (${list.length})</span>
            <span class="universe-rel-badge ${badgeCls}">${escapeHtml(badgeText)}</span>
          </div>
          <div class="universe-edge-list">
            ${list.map((e) => {
              const otherId = e.source === node.id ? e.target : e.source;
              const other = nodeById.get(otherId);
              if (!other) return '';
              const os = NODE_STYLES[other.type] || NODE_STYLES.subject;
              return `
                <div class="universe-edge-row">
                  <button type="button" class="universe-edge-target" data-node-id="${escapeHtml(other.id)}" onclick="HelixUniverse.selectNode(this.dataset.nodeId)">
                    <span class="universe-dot" style="background:${os.color};"></span>
                    <div>
                      <strong>${escapeHtml(other.label)}</strong>
                      <span>${escapeHtml(e.label)} · ${escapeHtml(e.evidence)}</span>
                    </div>
                  </button>
                  ${allowDelete
                    ? `<button type="button" class="btn-secondary btn-sm" style="color:var(--coral);" data-conn-id="${escapeHtml(e.id)}" onclick="HelixUniverse.deleteUserConnection(this.dataset.connId)" aria-label="Remove user connection">✕</button>`
                    : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    };

    const connectTargets = graphNodes.filter((n) => n.id !== node.id).slice(0, 60);

    return `
      <div class="universe-inspector-card" id="universe-inspector-card">
        ${coverHtml}
        ${bookActionsHtml}

        <div class="universe-connect-box">
          <div class="universe-sub-label">Add Personal Knowledge Connection</div>
          <div class="universe-connect-form">
            <select id="universe-connect-target" class="editorial-select" aria-label="Target node to connect">
              ${connectTargets.map((n) => `<option value="${escapeHtml(n.id)}">${escapeHtml((NODE_STYLES[n.type]?.label || n.type) + ': ' + n.label)}</option>`).join('')}
            </select>
            <input type="text" id="universe-connect-label" class="header-search-input" style="border-radius:6px; padding:0.42rem 0.65rem;" placeholder="How do these connect in your reading?" maxlength="90" />
            <button type="button" class="btn-primary btn-sm" onclick="HelixUniverse.createUserConnection()">+ Create Personal Link</button>
          </div>
        </div>

        ${renderEdgeSection('Verified Factual Metadata', 'factual', 'Verified Metadata', factualEdges)}
        ${renderEdgeSection('Inferred Thematic & Grouping Links', 'inferred', 'Inferred · Not Historical Influence', inferredEdges)}
        ${renderEdgeSection('Your Knowledge Connections', 'user', 'User Connection', userEdges, true)}
      </div>
    `;
  }

  function renderStructuredListHtml() {
    const qLower = UI.searchQuery.trim().toLowerCase();
    const visible = graphNodes.filter((n) => !qLower || `${n.label} ${n.subtitle}`.toLowerCase().includes(qLower));
    return `
      <div class="universe-list-table" id="universe-structured-list" role="region" aria-label="Accessible Knowledge Graph Node List">
        ${visible.map((n) => {
          const st = NODE_STYLES[n.type] || NODE_STYLES.subject;
          const isSel = n.id === UI.selectedNodeId;
          return `
            <div class="universe-list-item ${isSel ? 'active' : ''}">
              <button type="button" class="universe-list-main" data-node-id="${escapeHtml(n.id)}" onclick="HelixUniverse.selectNode(this.dataset.nodeId)">
                <span class="universe-node-pill" style="background:${st.color};">${escapeHtml(st.label)}</span>
                <div>
                  <strong>${escapeHtml(n.label)}</strong>
                  <div style="font-size:0.75rem; color:var(--text3);">${escapeHtml(n.subtitle)} · ${n.degree} links</div>
                </div>
              </button>
              ${n.type === 'book' && n.book
                ? `<button type="button" class="btn-secondary btn-sm" data-book-id="${escapeHtml(n.book.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">Details</button>`
                : `<button type="button" class="btn-secondary btn-sm" data-node-id="${escapeHtml(n.id)}" onclick="HelixUniverse.focusNode(this.dataset.nodeId)">Focus</button>`}
            </div>
          `;
        }).join('') || '<p style="padding:1rem; color:var(--text3);">No graph nodes match the active filter or query.</p>'}
      </div>
    `;
  }

  function renderRegionAtlasSection(hostContinent, hostEra) {
    const app = getApp();
    if (!app) return '';
    const allBooks = [...(app.masterBooks || []), ...(app.customBooks || [])];
    const continents = ['All', 'Africa', 'Asia', 'Europe', 'North America', 'South America', 'Global'];
    const eras = [
      { id: 'All', label: 'All Eras' },
      { id: 'ancient', label: 'Ancient & Early (<1800)', fn: (y) => y < 1800 },
      { id: '19c', label: '19th Century (1800–1899)', fn: (y) => y >= 1800 && y <= 1899 },
      { id: 'modern', label: '20th Century+ (1900+)', fn: (y) => y >= 1900 }
    ];
    const activeCont = hostContinent ?? app.activeUniverseContinent ?? 'All';
    const activeEra = hostEra ?? app.activeUniverseEra ?? 'All';
    const eraDef = eras.find((e) => e.id === activeEra) || eras[0];

    const matching = allBooks.filter((b) => {
      if (activeCont !== 'All' && (b.continent || 'Global') !== activeCont) return false;
      if (eraDef.fn && !eraDef.fn(Number(b.year || 1900))) return false;
      return true;
    });

    return `
      <section class="shelf-section" style="margin-top:2rem;">
        <div class="section-header">
          <div>
            <div class="welcome-eyebrow">World Literature Atlas · Regional &amp; Historical Matrix</div>
            <h2 class="section-heading">${escapeHtml(activeCont === 'All' ? 'All World Regions' : activeCont)} · ${escapeHtml(eraDef.label)} (${matching.length})</h2>
          </div>
          <button type="button" class="section-link" onclick="HelixApp.openGlobalSearch()">Search Worldwide Libraries →</button>
        </div>
        <div class="filters-row" style="margin-bottom:0.65rem;">
          ${continents.map((c) => `<button type="button" class="filter-chip ${activeCont === c ? 'active' : ''}" data-cont="${escapeHtml(c)}" onclick="HelixApp.renderUniversePage(this.dataset.cont, undefined)">${escapeHtml(c === 'All' ? 'All Regions' : c)}</button>`).join('')}
        </div>
        <div class="filters-row" style="margin-bottom:1.15rem;">
          ${eras.map((e) => `<button type="button" class="filter-chip ${activeEra === e.id ? 'active' : ''}" data-era="${escapeHtml(e.id)}" onclick="HelixApp.renderUniversePage(undefined, this.dataset.era)">${escapeHtml(e.label)}</button>`).join('')}
        </div>
        <div class="books-grid">
          ${matching.slice(0, 12).map((b) => app.renderBookCard(b, { showSave: true })).join('') || '<div class="editorial-card">No titles match this region and era filter.</div>'}
        </div>
      </section>
    `;
  }

  function render(hostEl, options = {}) {
    const host = hostEl || document.getElementById('universe-page-body');
    if (!host) return;
    if (options.focusBookId) {
      UI.focalId = `book:${options.focusBookId}`;
      UI.selectedNodeId = UI.focalId;
    }

    buildKnowledgeSubgraph();
    const factualCount = graphEdges.filter((e) => e.relationClass === 'factual').length;
    const inferredCount = graphEdges.filter((e) => e.relationClass === 'inferred').length;
    const userCount = graphEdges.filter((e) => e.relationClass === 'user').length;
    const focalNode = nodeById.get(UI.focalId);

    host.innerHTML = `
      <div class="universe-stage-banner universe-galaxy-banner">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-end; gap:1rem;">
          <div>
            <div class="featured-eyebrow">Helix Universe · 3D Spatial Knowledge Galaxy</div>
            <h1 class="section-heading-lg" style="color:var(--stage-text);">Literary Constellations &amp; Verified Relationships</h1>
            <p class="welcome-sub" style="margin-top:0.35rem;">
              Focused on <strong>${escapeHtml(focalNode ? focalNode.label : 'Classic Catalog')}</strong> ·
              ${graphNodes.length} nodes · ${factualCount} verified factual · ${inferredCount} inferred similarity · ${userCount} personal links
            </p>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:0.45rem;">
            ${UI.viewMode === 'canvas' ? `
              <button type="button" class="filter-chip ${UI.canvasDimension === '3d' ? 'active' : ''}" id="universe-dim-3d-btn" onclick="HelixUniverse.setCanvasDimension('3d')">🌌 3D Galaxy</button>
              <button type="button" class="filter-chip ${UI.canvasDimension === '2d' ? 'active' : ''}" id="universe-dim-2d-btn" onclick="HelixUniverse.setCanvasDimension('2d')">📐 2D Accessible Map</button>
            ` : ''}
            <button type="button" class="filter-chip ${UI.viewMode === 'canvas' ? 'active' : ''}" id="universe-view-canvas-btn" onclick="HelixUniverse.setViewMode('canvas')">🕸 Graph Canvas</button>
            <button type="button" class="filter-chip ${UI.viewMode === 'list' ? 'active' : ''}" id="universe-view-list-btn" onclick="HelixUniverse.setViewMode('list')">☷ Structured List</button>
          </div>
        </div>

        <div class="universe-toolbar-row">
          <input type="text" id="universe-search-input" class="universe-search-input" value="${escapeHtml(UI.searchQuery)}" placeholder="Search graph books, authors, subjects..." aria-label="Search knowledge graph" oninput="HelixUniverse.setSearchQuery(this.value)" />
          <button type="button" class="filter-chip" id="universe-expand-btn" onclick="HelixUniverse.expandSubgraph()">+ Expand Network (${UI.expansionDepth >= 2 ? 'Expanded' : '+1 Hop'})</button>
          <button type="button" class="filter-chip" id="universe-live-expand-btn" onclick="HelixUniverse.expandFromLiveProviders()" ${UI.isFetchingLive ? 'disabled' : ''}>${UI.isFetchingLive ? 'Discovering Live...' : '🌐 Discover Live Neighbors'}</button>
          <button type="button" class="filter-chip" onclick="HelixUniverse.resetGraphView()">Reset View</button>
          <button type="button" class="filter-chip ${UI.inspectorOpen ? 'active' : ''}" id="universe-toggle-inspector-btn" onclick="HelixUniverse.toggleInspector()">${UI.inspectorOpen ? 'Hide Inspector ▸' : '◂ Open Inspector'}</button>
        </div>

        <div class="filters-row" style="margin-top:0.75rem;">
          <span style="font-size:0.72rem; opacity:0.8; align-self:center; margin-right:0.25rem;">RELATIONSHIPS:</span>
          <button type="button" class="filter-chip ${UI.edgeFilters.factual ? 'active' : ''}" data-edge-filter="factual" onclick="HelixUniverse.toggleEdgeFilter('factual')">Verified Factual</button>
          <button type="button" class="filter-chip ${UI.edgeFilters.inferred ? 'active' : ''}" data-edge-filter="inferred" onclick="HelixUniverse.toggleEdgeFilter('inferred')">Inferred Similarity</button>
          <button type="button" class="filter-chip ${UI.edgeFilters.user ? 'active' : ''}" data-edge-filter="user" onclick="HelixUniverse.toggleEdgeFilter('user')">Personal Links (${userCount})</button>
        </div>

        <div class="filters-row" style="margin-top:0.45rem;">
          <span style="font-size:0.72rem; opacity:0.8; align-self:center; margin-right:0.25rem;">NODES:</span>
          ${Object.entries(NODE_STYLES).map(([type, st]) => `
            <button type="button" class="filter-chip ${UI.nodeFilters[type] ? 'active' : ''}" data-node-filter="${type}" onclick="HelixUniverse.toggleNodeFilter('${type}')">${escapeHtml(st.label)}</button>
          `).join('')}
        </div>
      </div>

      <div class="universe-studio-grid universe-studio-spatial ${UI.inspectorOpen ? 'inspector-open' : 'inspector-collapsed'}">
        <div class="universe-canvas-card universe-full-galaxy-card">
          ${UI.viewMode === 'canvas' ? `
            <div class="universe-canvas-wrap universe-canvas-wrap-3d">
              <div class="universe-nebula-bg" aria-hidden="true"></div>
              <div id="universe-3d-backdrop" class="universe-3d-backdrop universe-3d-galaxy-stage" ${UI.canvasDimension === '2d' ? 'style="display:none;"' : ''}></div>
              <canvas id="universe-graph-canvas" class="${UI.canvasDimension === '3d' ? 'is-2d-backing' : ''}" role="img" aria-label="Interactive Literary Knowledge Graph visualization"></canvas>
              <div class="universe-canvas-controls">
                <button type="button" class="btn-secondary btn-sm" onclick="HelixUniverse.setZoom(null, 1.2)" aria-label="Zoom in graph">+</button>
                <button type="button" class="btn-secondary btn-sm" onclick="HelixUniverse.setZoom(null, 0.82)" aria-label="Zoom out graph">−</button>
                <button type="button" class="btn-secondary btn-sm" onclick="HelixUniverse.resetPanZoom()">Fit</button>
              </div>
              <div class="universe-legend">
                <span><i class="leg-solid"></i> Verified Factual</span>
                <span><i class="leg-dashed"></i> Inferred Similarity</span>
                <span><i class="leg-user"></i> User Connection</span>
              </div>
            </div>
          ` : renderStructuredListHtml()}
        </div>

        <aside class="universe-inspector-col ${UI.inspectorOpen ? 'is-open' : 'is-collapsed'}" id="universe-inspector" aria-label="Selected Graph Node Inspector">
          ${renderInspectorHtml()}
        </aside>
      </div>

      ${renderRegionAtlasSection(options.continent, options.era)}
    `;

    if (UI.viewMode === 'canvas') {
      bindCanvasEvents();
      requestAnimationFrame(() => drawCanvas());
      const mountGalaxyOrNebula = () => {
        const bgEl = document.getElementById('universe-3d-backdrop');
        if (!bgEl || !global.Helix3D) return;
        if (UI.canvasDimension === '3d' && typeof global.Helix3D.mountUniverseGalaxy === 'function') {
          global.Helix3D.mountUniverseGalaxy(bgEl, graphNodes, graphEdges, {
            focalId: UI.focalId,
            selectedNodeId: UI.selectedNodeId,
            onSelectNode: (nid) => selectNode(nid)
          }).then((h) => {
            UI._galaxyHandle = h;
          });
        } else {
          global.Helix3D.mountUniverseBackdrop(bgEl);
        }
      };
      if (global.Helix3D) mountGalaxyOrNebula();
      else window.addEventListener('helix-3d-ready', mountGalaxyOrNebula, { once: true });
    }
    const app = getApp();
    if (app && typeof app.observeLazyCardCovers === 'function') app.observeLazyCardCovers();
  }

  function selectNode(nodeId) {
    if (!nodeId || !nodeById.has(nodeId)) return;
    UI.selectedNodeId = nodeId;
    const insp = document.getElementById('universe-inspector');
    if (insp) insp.innerHTML = renderInspectorHtml();
    if (UI.viewMode === 'list') {
      document.querySelectorAll('#universe-structured-list .universe-list-item').forEach((row) => {
        row.classList.toggle('active', row.querySelector(`[data-node-id="${CSS.escape(nodeId)}"]`) !== null);
      });
    } else {
      drawCanvas();
    }
  }

  function focusNode(nodeId) {
    if (!nodeId) return;
    const pool = getCatalogPool();
    if (nodeId.startsWith('book:')) {
      UI.focalId = nodeId;
      UI.selectedNodeId = nodeId;
    } else {
      const node = nodeById.get(nodeId);
      const labelLower = (node && node.label || '').toLowerCase();
      const firstBook = pool.find((b) =>
        (b.author || '').toLowerCase() === labelLower ||
        (b.genre || b.topic || '').toLowerCase() === labelLower ||
        (b.keywords || []).some((k) => String(k).toLowerCase() === labelLower)
      );
      if (firstBook) UI.focalId = `book:${firstBook.id}`;
      UI.selectedNodeId = nodeId;
    }
    UI.panX = 0;
    UI.panY = 0;
    render();
  }

  function setViewMode(mode) {
    UI.viewMode = mode === 'list' ? 'list' : 'canvas';
    render();
  }

  function setCanvasDimension(dim) {
    UI.canvasDimension = dim === '2d' ? '2d' : '3d';
    UI.viewMode = 'canvas';
    render();
  }

  function toggleInspector() {
    UI.inspectorOpen = !UI.inspectorOpen;
    const grid = document.querySelector('.universe-studio-spatial');
    const insp = document.getElementById('universe-inspector');
    const btn = document.getElementById('universe-toggle-inspector-btn');
    if (grid) {
      grid.classList.toggle('inspector-open', UI.inspectorOpen);
      grid.classList.toggle('inspector-collapsed', !UI.inspectorOpen);
    }
    if (insp) {
      insp.classList.toggle('is-open', UI.inspectorOpen);
      insp.classList.toggle('is-collapsed', !UI.inspectorOpen);
    }
    if (btn) {
      btn.classList.toggle('active', UI.inspectorOpen);
      btn.textContent = UI.inspectorOpen ? 'Hide Inspector ▸' : '◂ Open Inspector';
    }
  }

  function setSearchQuery(q) {
    UI.searchQuery = String(q || '');
    const qLower = UI.searchQuery.trim().toLowerCase();
    if (qLower.length >= 2) {
      const match = graphNodes.find((n) => n.label.toLowerCase().includes(qLower));
      if (match) UI.selectedNodeId = match.id;
    }
    if (UI.viewMode === 'list') {
      const card = document.querySelector('.universe-canvas-card');
      if (card) card.innerHTML = renderStructuredListHtml();
    } else {
      drawCanvas();
    }
    const insp = document.getElementById('universe-inspector');
    if (insp) insp.innerHTML = renderInspectorHtml();
  }

  function toggleEdgeFilter(key) {
    if (!Object.prototype.hasOwnProperty.call(UI.edgeFilters, key)) return;
    UI.edgeFilters[key] = !UI.edgeFilters[key];
    render();
  }

  function toggleNodeFilter(key) {
    if (!Object.prototype.hasOwnProperty.call(UI.nodeFilters, key)) return;
    UI.nodeFilters[key] = !UI.nodeFilters[key];
    render();
  }

  function expandSubgraph() {
    UI.expansionDepth = UI.expansionDepth >= 2 ? 1 : 2;
    render();
  }

  async function expandFromLiveProviders() {
    const app = getApp();
    if (!global.HelixAPI || typeof global.HelixAPI.searchGlobalCatalog !== 'function') return;
    const node = nodeById.get(UI.selectedNodeId) || nodeById.get(UI.focalId);
    const term = node && node.book
      ? (node.book.author && node.book.author !== 'Unknown Author' ? node.book.author : node.book.title)
      : (node ? node.label : 'Philosophy');

    UI.isFetchingLive = true;
    const btn = document.getElementById('universe-live-expand-btn');
    if (btn) btn.textContent = 'Discovering Live...';

    try {
      const hits = await global.HelixAPI.searchGlobalCatalog(term, null, null, { page: 1, provider: 'open library' });
      let added = 0;
      for (const h of hits.slice(0, 6)) {
        if (!getCatalogPool().some((b) => b.id === h.id)) {
          h._expandedLive = true;
          UI.remoteBooks.push(h);
          if (app && Array.isArray(app.dynamicSearchCache) && !app.dynamicSearchCache.some((x) => x.id === h.id)) {
            app.dynamicSearchCache.push(h);
          }
          added++;
        }
      }
      UI.expansionDepth = 2;
      if (app && typeof app.showNotification === 'function') {
        app.showNotification(added > 0
          ? `Added ${added} live federated records related to "${term}"`
          : `No additional external records needed for "${term}".`);
      }
    } catch (_) {
      if (app && typeof app.showNotification === 'function') {
        app.showNotification('Live network unavailable; showing verified local graph.');
      }
    } finally {
      UI.isFetchingLive = false;
      render();
    }
  }

  function setZoom(absVal, mult) {
    if (UI.canvasDimension === '3d' && UI._galaxyHandle && typeof UI._galaxyHandle.zoom === 'function') {
      UI._galaxyHandle.zoom(mult || 1);
      return;
    }
    const next = absVal != null ? Number(absVal) : UI.zoom * (mult || 1);
    UI.zoom = Math.max(0.45, Math.min(2.6, next));
    drawCanvas();
  }

  function resetPanZoom() {
    if (UI.canvasDimension === '3d' && UI._galaxyHandle && typeof UI._galaxyHandle.resetView === 'function') {
      UI._galaxyHandle.resetView();
      return;
    }
    UI.zoom = 1;
    UI.panX = 0;
    UI.panY = 0;
    drawCanvas();
  }

  function resetGraphView() {
    UI.expansionDepth = 1;
    UI.searchQuery = '';
    UI.zoom = 1;
    UI.panX = 0;
    UI.panY = 0;
    UI.edgeFilters = { factual: true, inferred: true, user: true };
    UI.nodeFilters = { book: true, author: true, genre: true, subject: true, period: true, tradition: true };
    render();
  }

  function toggleSaveBook(bookId) {
    const app = getApp();
    if (!app || !bookId) return;
    app.toggleWantToRead(bookId);
    const insp = document.getElementById('universe-inspector');
    if (insp) insp.innerHTML = renderInspectorHtml();
  }

  function createUserConnection() {
    const app = getApp();
    if (!app || !app.state) return;
    const srcNode = nodeById.get(UI.selectedNodeId);
    const tgtSelect = document.getElementById('universe-connect-target');
    const lblInp = document.getElementById('universe-connect-label');
    const targetId = tgtSelect ? tgtSelect.value : '';
    const relLabel = lblInp ? lblInp.value.trim() : '';

    if (!srcNode || !targetId || targetId === srcNode.id) {
      app.showNotification('Choose two different nodes to connect.');
      return;
    }
    if (!relLabel) {
      app.showNotification('Describe your personal connection label.');
      return;
    }
    const tgtNode = nodeById.get(targetId);
    if (!Array.isArray(app.state.universeConnections)) app.state.universeConnections = [];
    const duplicate = app.state.universeConnections.some((c) =>
      ((c.sourceId === srcNode.id && c.targetId === targetId) || (c.sourceId === targetId && c.targetId === srcNode.id)) &&
      c.relationLabel.toLowerCase() === relLabel.toLowerCase()
    );
    if (duplicate) {
      app.showNotification('That knowledge connection already exists.');
      return;
    }

    app.state.universeConnections.unshift({
      id: `uc-${Date.now()}`,
      sourceId: srcNode.id,
      sourceLabel: srcNode.label,
      targetId,
      targetLabel: tgtNode ? tgtNode.label : targetId,
      relationLabel: relLabel,
      createdAt: new Date().toISOString()
    });
    app.saveCurrentState();
    app.showNotification('Personal knowledge connection saved.');
    render();
  }

  function deleteUserConnection(connId) {
    const app = getApp();
    if (!app || !app.state || !Array.isArray(app.state.universeConnections)) return;
    app.state.universeConnections = app.state.universeConnections.filter((c) => c.id !== connId);
    app.saveCurrentState();
    app.showNotification('Removed personal knowledge connection.');
    render();
  }

  global.addEventListener('resize', () => {
    const page = document.getElementById('universe-page');
    if (page && page.classList.contains('active') && UI.viewMode === 'canvas') {
      drawCanvas();
    }
  });

  global.HelixUniverse = {
    render,
    selectNode,
    focusNode,
    setViewMode,
    setCanvasDimension,
    toggleInspector,
    setSearchQuery,
    toggleEdgeFilter,
    toggleNodeFilter,
    expandSubgraph,
    expandFromLiveProviders,
    setZoom,
    resetPanZoom,
    resetGraphView,
    toggleSaveBook,
    createUserConnection,
    deleteUserConnection,
    getSnapshot: () => ({
      focalId: UI.focalId,
      selectedNodeId: UI.selectedNodeId,
      viewMode: UI.viewMode,
      expansionDepth: UI.expansionDepth,
      nodeCount: graphNodes.length,
      edgeCount: graphEdges.length,
      factualEdges: graphEdges.filter((e) => e.relationClass === 'factual').length,
      inferredEdges: graphEdges.filter((e) => e.relationClass === 'inferred').length,
      userEdges: graphEdges.filter((e) => e.relationClass === 'user').length,
      lastLayoutMs: UI.lastLayoutMs
    })
  };
})(window);
