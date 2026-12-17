/* ==========================================================================
   Helix Reader V3 — Feature 2: Private Personal Knowledge Vault
   Unifies Highlights, Notes, Bookmarks, Vocabulary, Reading Insights, #Tags,
   Manual Cross-Book Concept Connections, Visual Vault Graph & Licensed Export.
   Privacy: Stored locally; synced strictly under notesConsent === true to
   UID-owned Firestore annotations; NEVER emitted to developer telemetry.
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml } = global.HelixSecurity;

  const KIND_META = {
    book: { label: 'Book', color: '#163c30', border: '#c6a464', radius: 18, icon: 'B' },
    highlight: { label: 'Highlight', color: '#8f6b22', border: '#f4d57b', radius: 14, icon: 'H' },
    note: { label: 'Note', color: '#2b4a5e', border: '#9fd0ec', radius: 14, icon: 'N' },
    bookmark: { label: 'Bookmark', color: '#6b3f52', border: '#e8abc6', radius: 12, icon: 'M' },
    vocab: { label: 'Vocab', color: '#3b5748', border: '#a3d9b8', radius: 12, icon: 'V' },
    insight: { label: 'Insight', color: '#9c432d', border: '#f5b4a4', radius: 16, icon: 'I' },
    tag: { label: 'Concept Tag', color: '#2c6e63', border: '#a3d9cf', radius: 13, icon: '#' }
  };

  const UI = {
    viewMode: 'stream', // 'stream' | 'books' | 'graph'
    searchQuery: '',
    filterKind: 'All',
    filterBook: 'All',
    filterTag: 'All',
    selectedNodeId: '',
    zoom: 1,
    panX: 0,
    panY: 0
  };

  let vNodes = [];
  let vEdges = [];
  let vNodeMap = new Map();
  let vCanvasState = {
    draggingNode: null,
    panning: false,
    lastX: 0,
    lastY: 0,
    moved: 0,
    hoverId: null
  };

  function getApp() {
    return global.HelixApp;
  }

  function getState() {
    const app = getApp();
    if (!app) return {};
    if (!app.state) app.state = {};
    if (!Array.isArray(app.state.readingInsights)) app.state.readingInsights = [];
    if (!Array.isArray(app.state.vaultConnections)) app.state.vaultConnections = [];
    return app.state;
  }

  function parseTagList(raw) {
    return Array.from(
      new Set(
        String(raw || '')
          .split(/[\s,]+/)
          .map((t) => t.trim().replace(/^#/, '').toLowerCase())
          .filter(Boolean)
      )
    );
  }

  function collectAllArtifacts() {
    const app = getApp();
    const st = getState();
    const items = [];

    (st.highlights || []).forEach((h, idx) => {
      items.push({
        uid: `hl:${idx}`,
        kind: 'highlight',
        rawIndex: idx,
        title: (h.text || '').slice(0, 88) + ((h.text || '').length > 88 ? '…' : ''),
        body: h.text || '',
        bookId: h.bookId || '',
        bookTitle: h.book || (app && app.findBookById(h.bookId)?.title) || 'Untitled Book',
        chapterIdx: Number(h.chapterIdx || 0),
        color: h.color || 'yellow',
        tags: Array.isArray(h.tags) ? h.tags : [],
        createdAt: h.createdAt || ''
      });
    });

    (st.notes || []).forEach((n, idx) => {
      items.push({
        uid: `note:${idx}`,
        kind: 'note',
        rawIndex: idx,
        title: (n.note || '').slice(0, 88) + ((n.note || '').length > 88 ? '…' : ''),
        body: n.note || '',
        quote: n.quote || '',
        bookId: n.bookId || '',
        bookTitle: n.book || n.bookTitle || (app && app.findBookById(n.bookId)?.title) || 'Personal Note',
        chapterIdx: Number(n.chapterIdx || 0),
        tags: Array.isArray(n.tags) ? n.tags : [],
        createdAt: n.createdAt || ''
      });
    });

    Object.entries(st.bookmarks || {}).forEach(([bookId, list]) => {
      const bookObj = app ? app.findBookById(bookId) : null;
      (Array.isArray(list) ? list : []).forEach((bm, idx) => {
        items.push({
          uid: `bm:${bookId}:${idx}`,
          kind: 'bookmark',
          rawIndex: idx,
          bookId,
          bookTitle: (bookObj && bookObj.title) || 'Bookmarked Title',
          chapterIdx: Number(bm.chapterIdx || 0),
          title: bm.chapterTitle || `Bookmark (Ch. ${(bm.chapterIdx || 0) + 1})`,
          body: bm.quote || bm.chapterTitle || 'Saved chapter bookmark',
          tags: Array.isArray(bm.tags) ? bm.tags : [],
          createdAt: bm.createdAt || ''
        });
      });
    });

    (st.vocab || []).forEach((v, idx) => {
      items.push({
        uid: `voc:${idx}`,
        kind: 'vocab',
        rawIndex: idx,
        title: v.word || 'Term',
        body: v.def || '',
        bookId: v.bookId || '',
        bookTitle: v.book || 'Vocabulary Sanctuary',
        chapterIdx: 0,
        tags: Array.isArray(v.tags) ? v.tags : []
      });
    });

    (st.readingInsights || []).forEach((ins) => {
      const bObj = ins.bookId && app ? app.findBookById(ins.bookId) : null;
      items.push({
        uid: `ins:${ins.id}`,
        kind: 'insight',
        rawId: ins.id,
        title: ins.title || 'Reading Insight',
        body: ins.body || '',
        bookId: ins.bookId || '',
        bookTitle: (bObj && bObj.title) || ins.bookTitle || 'Cross-Book Synthesis',
        chapterIdx: 0,
        tags: Array.isArray(ins.tags) ? ins.tags : [],
        createdAt: ins.createdAt || ''
      });
    });

    return items;
  }

  function getFilteredArtifacts(allItems) {
    const q = UI.searchQuery.trim().toLowerCase();
    return allItems.filter((it) => {
      if (UI.filterKind !== 'All' && it.kind !== UI.filterKind) return false;
      if (UI.filterBook !== 'All' && it.bookTitle !== UI.filterBook) return false;
      if (UI.filterTag !== 'All' && !(it.tags || []).includes(UI.filterTag)) return false;
      if (q) {
        const hay = `${it.title} ${it.body} ${it.quote || ''} ${it.bookTitle} ${(it.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function buildVaultGraph(items) {
    const st = getState();
    const subset = items.slice(0, 48);
    const nMap = new Map();
    const edges = [];
    const seenEdge = new Set();

    const addNode = (id, props) => {
      if (!nMap.has(id)) {
        nMap.set(id, { id, ...props, x: 0, y: 0, vx: 0, vy: 0, degree: 0 });
      }
      return nMap.get(id);
    };
    const addEdge = (a, b, edgeProps) => {
      if (!a || !b || a === b) return;
      const key = a < b ? `${a}::${b}::${edgeProps.kind}` : `${b}::${a}::${edgeProps.kind}`;
      if (seenEdge.has(key)) return;
      seenEdge.add(key);
      edges.push({ id: edgeProps.id || key, source: a, target: b, ...edgeProps });
    };

    subset.forEach((it) => {
      addNode(it.uid, {
        kind: it.kind,
        label: it.title,
        subtitle: `${KIND_META[it.kind]?.label || it.kind} · ${it.bookTitle}`,
        artifact: it
      });

      if (it.bookTitle) {
        const bKey = `vbook:${it.bookTitle.toLowerCase()}`;
        addNode(bKey, {
          kind: 'book',
          label: it.bookTitle,
          subtitle: 'Book Hub',
          bookId: it.bookId
        });
        addEdge(it.uid, bKey, { kind: 'book', label: 'in book' });
      }

      (it.tags || []).slice(0, 5).forEach((tg) => {
        const tId = `vtag:${tg}`;
        addNode(tId, {
          kind: 'tag',
          label: `#${tg}`,
          subtitle: 'Personal Tag Concept'
        });
        addEdge(it.uid, tId, { kind: 'tag', label: `#${tg}` });
      });
    });

    const itemByUid = new Map(items.map((x) => [x.uid, x]));
    (st.vaultConnections || []).forEach((conn) => {
      if (!conn || !conn.sourceUid || !conn.targetUid) return;
      const sArt = itemByUid.get(conn.sourceUid);
      const tArt = itemByUid.get(conn.targetUid);
      if (sArt) addNode(sArt.uid, { kind: sArt.kind, label: sArt.title, subtitle: sArt.bookTitle, artifact: sArt });
      if (tArt) addNode(tArt.uid, { kind: tArt.kind, label: tArt.title, subtitle: tArt.bookTitle, artifact: tArt });
      if (nMap.has(conn.sourceUid) && nMap.has(conn.targetUid)) {
        addEdge(conn.sourceUid, conn.targetUid, {
          id: conn.id,
          kind: 'manual',
          label: conn.label || 'linked insight'
        });
      }
    });

    vNodes = Array.from(nMap.values());
    vEdges = edges.filter((e) => nMap.has(e.source) && nMap.has(e.target));
    vNodeMap = nMap;

    vNodes.forEach((n, idx) => {
      n.degree = vEdges.reduce((acc, e) => acc + (e.source === n.id || e.target === n.id ? 1 : 0), 0);
      const r = n.kind === 'book' || n.kind === 'tag' ? 115 : 210;
      const ang = (idx / Math.max(1, vNodes.length)) * Math.PI * 2;
      n.x = Math.cos(ang) * r;
      n.y = Math.sin(ang) * r;
    });

    if (!vNodeMap.has(UI.selectedNodeId)) {
      UI.selectedNodeId = vNodes[0]?.id || '';
    }

    // Settle layout cleanly without blocking
    for (let tick = 0; tick < 70; tick++) {
      for (let i = 0; i < vNodes.length; i++) {
        const a = vNodes[i];
        a.vx += -a.x * 0.01;
        a.vy += -a.y * 0.01;
        for (let j = i + 1; j < vNodes.length; j++) {
          const b = vNodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dSq = Math.max(180, dx * dx + dy * dy);
          const d = Math.sqrt(dSq);
          let f = 5200 / dSq;
          if (d < 52) f += (52 - d) * 0.4;
          const fx = (dx / d) * f;
          const fy = (dy / d) * f;
          a.vx += fx; a.vy += fy;
          b.vx -= fx; b.vy -= fy;
        }
      }
      for (const e of vEdges) {
        const s = vNodeMap.get(e.source);
        const t = vNodeMap.get(e.target);
        if (!s || !t) continue;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        const targetLen = e.kind === 'manual' ? 120 : 140;
        const pull = (d - targetLen) * 0.045;
        s.vx += (dx / d) * pull; s.vy += (dy / d) * pull;
        t.vx -= (dx / d) * pull; t.vy -= (dy / d) * pull;
      }
      for (const n of vNodes) {
        n.vx *= 0.72;
        n.vy *= 0.72;
        n.x = Math.max(-480, Math.min(480, n.x + n.vx));
        n.y = Math.max(-360, Math.min(360, n.y + n.vy));
      }
    }
  }

  function drawVaultCanvas() {
    const canvas = document.getElementById('vault-graph-canvas');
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

    const isDark = true;
    const textColor = '#f4eee1';

    ctx.save();
    ctx.scale(dpr, dpr);
    const vg = ctx.createRadialGradient(rect.width / 2, rect.height / 2, 30, rect.width / 2, rect.height / 2, Math.max(rect.width, rect.height) * 0.72);
    vg.addColorStop(0, '#112a20');
    vg.addColorStop(1, '#07140f');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, rect.width, rect.height);

    const cx = rect.width / 2 + UI.panX;
    const cy = rect.height / 2 + UI.panY;
    ctx.translate(cx, cy);
    ctx.scale(UI.zoom, UI.zoom);

    const activeId = vCanvasState.hoverId || UI.selectedNodeId;

    // Subtle polar guide rings for contemplative graph geometry
    ctx.save();
    ctx.strokeStyle = 'rgba(214, 177, 106, 0.08)';
    ctx.lineWidth = 1;
    [115, 220].forEach((radius) => {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.restore();

    for (const e of vEdges) {
      const s = vNodeMap.get(e.source);
      const t = vNodeMap.get(e.target);
      if (!s || !t) continue;
      const hi = activeId && (e.source === activeId || e.target === activeId);
      const mx0 = (s.x + t.x) / 2;
      const my0 = (s.y + t.y) / 2;
      const dx0 = t.x - s.x;
      const dy0 = t.y - s.y;
      const bend = e.kind === 'manual' ? 22 : 12;
      const cpx = mx0 - dy0 * 0.08 + (dx0 >= 0 ? bend * 0.3 : -bend * 0.3);
      const cpy = my0 + dx0 * 0.08;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.quadraticCurveTo(cpx, cpy, t.x, t.y);
      if (e.kind === 'manual') {
        ctx.strokeStyle = hi ? '#e9896a' : 'rgba(214, 134, 96, 0.78)';
        ctx.lineWidth = hi ? 2.8 : 2.0;
      } else if (e.kind === 'tag') {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = hi ? '#52c496' : 'rgba(82, 196, 150, 0.42)';
        ctx.lineWidth = hi ? 2 : 1.25;
      } else {
        ctx.strokeStyle = hi ? '#d6b16a' : 'rgba(214, 177, 106, 0.24)';
        ctx.lineWidth = hi ? 2 : 1.25;
      }
      ctx.stroke();

      if (hi && e.kind === 'manual') {
        const mx = (s.x + 2 * cpx + t.x) / 4;
        const my = (s.y + 2 * cpy + t.y) / 4;
        ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
        const w = ctx.measureText(e.label).width + 8;
        ctx.fillStyle = isDark ? 'rgba(18,21,18,0.92)' : 'rgba(255,252,245,0.92)';
        ctx.fillRect(mx - w / 2, my - 7, w, 14);
        ctx.fillStyle = '#f2a488';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(e.label, mx, my);
      }
      ctx.restore();
    }

    for (const n of vNodes) {
      const m = KIND_META[n.kind] || KIND_META.note;
      const isSel = n.id === UI.selectedNodeId;
      const r = m.radius + (isSel ? 3 : 0);
      ctx.save();
      if (isSel) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(198,164,100,0.28)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.lineWidth = isSel ? 2.8 : 1.5;
      ctx.strokeStyle = isSel ? '#e9cf96' : m.border;
      ctx.stroke();

      ctx.fillStyle = '#fcf8ef';
      ctx.font = `700 ${Math.max(9, Math.round(r * 0.72))}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.icon, n.x, n.y + 0.5);

      const lbl = n.label.length > 24 ? `${n.label.slice(0, 22)}…` : n.label;
      ctx.font = `${isSel ? '700' : '500'} 10.5px "Plus Jakarta Sans", sans-serif`;
      const tw = ctx.measureText(lbl).width + 10;
      ctx.fillStyle = isDark ? 'rgba(18,21,18,0.84)' : 'rgba(252,248,239,0.9)';
      ctx.fillRect(n.x - tw / 2, n.y + r + 4, tw, 15);
      ctx.fillStyle = textColor;
      ctx.textBaseline = 'top';
      ctx.fillText(lbl, n.x, n.y + r + 5.5);
      ctx.restore();
    }
    ctx.restore();
  }

  function bindVaultCanvasEvents() {
    const canvas = document.getElementById('vault-graph-canvas');
    if (!canvas || canvas.dataset.bound === '1') return;
    canvas.dataset.bound = '1';

    const hitAt = (cx, cy) => {
      const rect = canvas.getBoundingClientRect();
      const wx = (cx - rect.left - (rect.width / 2 + UI.panX)) / UI.zoom;
      const wy = (cy - rect.top - (rect.height / 2 + UI.panY)) / UI.zoom;
      for (let i = vNodes.length - 1; i >= 0; i--) {
        const n = vNodes[i];
        const r = (KIND_META[n.kind]?.radius || 14) + 10;
        if (Math.hypot(n.x - wx, n.y - wy) <= r) return n;
      }
      return null;
    };

    canvas.addEventListener('pointerdown', (e) => {
      const hit = hitAt(e.clientX, e.clientY);
      vCanvasState.lastX = e.clientX;
      vCanvasState.lastY = e.clientY;
      vCanvasState.moved = 0;
      if (hit) vCanvasState.draggingNode = hit;
      else vCanvasState.panning = true;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });

    canvas.addEventListener('pointermove', (e) => {
      const dx = e.clientX - vCanvasState.lastX;
      const dy = e.clientY - vCanvasState.lastY;
      vCanvasState.moved += Math.hypot(dx, dy);
      vCanvasState.lastX = e.clientX;
      vCanvasState.lastY = e.clientY;
      if (vCanvasState.draggingNode) {
        vCanvasState.draggingNode.x += dx / UI.zoom;
        vCanvasState.draggingNode.y += dy / UI.zoom;
        drawVaultCanvas();
        return;
      }
      if (vCanvasState.panning) {
        UI.panX += dx;
        UI.panY += dy;
        drawVaultCanvas();
      }
    });

    const endPtr = (e) => {
      const click = vCanvasState.moved < 6;
      const hit = vCanvasState.draggingNode || hitAt(e.clientX, e.clientY);
      vCanvasState.draggingNode = null;
      vCanvasState.panning = false;
      if (click && hit) {
        UI.selectedNodeId = hit.id;
        const insp = document.getElementById('vault-graph-inspector');
        if (insp) insp.innerHTML = renderGraphInspectorHtml();
        drawVaultCanvas();
      }
    };
    canvas.addEventListener('pointerup', endPtr);
    canvas.addEventListener('pointercancel', endPtr);
  }

  function renderGraphInspectorHtml() {
    const node = vNodeMap.get(UI.selectedNodeId) || vNodes[0];
    if (!node) return '<div class="editorial-card">Add highlights, notes, insights, or vocab to build your visual Vault graph.</div>';
    const meta = KIND_META[node.kind] || KIND_META.note;
    const links = vEdges.filter((e) => e.source === node.id || e.target === node.id);

    return `
      <div class="universe-inspector-card">
        <div>
          <span class="universe-node-pill" style="background:${meta.color};">${escapeHtml(meta.label)}</span>
          <h3 style="font-family:var(--heading-font); font-size:1.25rem; margin:0.4rem 0 0.25rem;">${escapeHtml(node.label)}</h3>
          <div style="font-size:0.78rem; color:var(--text3);">${escapeHtml(node.subtitle || '')}</div>
          ${node.artifact && node.artifact.body ? `<p style="font-size:0.84rem; line-height:1.55; margin-top:0.65rem; color:var(--text2);">${escapeHtml(node.artifact.body.slice(0, 260))}</p>` : ''}
        </div>
        ${node.artifact && node.artifact.bookId ? `
          <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
            <button type="button" class="btn-primary btn-sm" onclick="HelixVault.openInReader('${escapeHtml(node.artifact.bookId)}', ${Number(node.artifact.chapterIdx || 0)})">Open in Reader</button>
            <button type="button" class="btn-secondary btn-sm" onclick="HelixApp.openBookDetails('${escapeHtml(node.artifact.bookId)}')">Book Details</button>
          </div>
        ` : ''}
        <div class="universe-edge-group">
          <div class="universe-sub-label">Connected Vault Items (${links.length})</div>
          <div class="universe-edge-list">
            ${links.map((e) => {
              const oid = e.source === node.id ? e.target : e.source;
              const o = vNodeMap.get(oid);
              if (!o) return '';
              return `
                <div class="universe-edge-row">
                  <button type="button" class="universe-edge-target" data-vid="${escapeHtml(o.id)}" onclick="HelixVault.selectGraphNode(this.dataset.vid)">
                    <strong>${escapeHtml(o.label)}</strong>
                    <span>${escapeHtml(e.label)} · ${escapeHtml(KIND_META[o.kind]?.label || o.kind)}</span>
                  </button>
                </div>
              `;
            }).join('') || '<span style="font-size:0.78rem; color:var(--text3);">No links on this node yet.</span>'}
          </div>
        </div>
      </div>
    `;
  }

  function renderArtifactCard(it) {
    const meta = KIND_META[it.kind] || KIND_META.note;
    const st = getState();
    const manualCount = (st.vaultConnections || []).filter((c) => c.sourceUid === it.uid || c.targetUid === it.uid).length;
    const tagBtn = (it.kind === 'highlight' || it.kind === 'note' || it.kind === 'insight' || it.kind === 'vocab')
      ? `<button type="button" class="btn-secondary btn-sm" data-uid="${escapeHtml(it.uid)}" onclick="HelixVault.promptTagForItem(this.dataset.uid)">+ Tag</button>`
      : '';
    const openBtn = it.bookId
      ? `<button type="button" class="btn-secondary btn-sm" onclick="HelixVault.openInReader('${escapeHtml(it.bookId)}', ${Number(it.chapterIdx || 0)})">Read Ch. ${Number(it.chapterIdx || 0) + 1}</button>`
      : '';

    return `
      <article class="vault-item-card vault-paper-slip kind-${escapeHtml(it.kind)}" data-vault-uid="${escapeHtml(it.uid)}">
        <div class="vault-card-head">
          <span class="universe-node-pill" style="background:${meta.color};">${escapeHtml(meta.label)}</span>
          <span class="vault-card-book">${escapeHtml(it.bookTitle)}${manualCount ? ` · ${manualCount} linked` : ''}</span>
        </div>
        ${it.quote ? `<blockquote class="vault-quote">"${escapeHtml(it.quote)}"</blockquote>` : ''}
        ${it.kind === 'insight' ? `<strong class="vault-slip-title">${escapeHtml(it.title)}</strong>` : ''}
        <p class="vault-body">${escapeHtml(it.kind === 'vocab' ? `${it.title} — ${it.body}` : (it.body || it.title))}</p>
        <div class="filters-row" style="margin-top:0.5rem;">
          ${(it.tags || []).map((t) => `<span class="vault-tag-chip">#${escapeHtml(t)}</span>`).join('')}
        </div>
        <div class="vault-card-actions">
          ${tagBtn}
          <button type="button" class="btn-secondary btn-sm" data-uid="${escapeHtml(it.uid)}" onclick="HelixVault.prefillLinkSource(this.dataset.uid)">🔗 Link</button>
          ${openBtn}
          <button type="button" class="btn-secondary btn-sm vault-del-btn" data-uid="${escapeHtml(it.uid)}" onclick="HelixVault.deleteArtifact(this.dataset.uid)" aria-label="Delete vault entry">Remove</button>
        </div>
      </article>
    `;
  }

  function render(hostEl) {
    const host = hostEl || document.getElementById('vault-page-body');
    if (!host) return;
    const app = getApp();
    const st = getState();
    const allItems = collectAllArtifacts();
    const filtered = getFilteredArtifacts(allItems);

    const bookTitles = Array.from(new Set(allItems.map((i) => i.bookTitle).filter(Boolean))).sort();
    const allTags = Array.from(new Set(allItems.flatMap((i) => i.tags || []))).sort();
    const catalogBooks = [...((app && app.masterBooks) || []), ...((app && app.customBooks) || [])];
    const consented = Boolean(st.notesConsent);

    const byBookGroups = {};
    filtered.forEach((it) => {
      if (!byBookGroups[it.bookTitle]) byBookGroups[it.bookTitle] = [];
      byBookGroups[it.bookTitle].push(it);
    });

    if (UI.viewMode === 'graph') buildVaultGraph(filtered);

    const emptyVaultCardHtml = (msg) => `
      <div class="editorial-card empty-state-illustrated-card">
        <img src="src/assets/images/empty-vault-journal.jpg" alt="" class="empty-state-art" loading="lazy" />
        <div class="empty-state-copy">
          <div class="home-chapter-eyebrow">Empty Commonplace Folio</div>
          <h3 class="section-heading" style="margin-bottom:0.35rem;">A Quiet Desk Waiting for Marginalia</h3>
          <p style="font-size:0.88rem; color:var(--text2); max-width:500px; margin:0 auto;">${escapeHtml(msg)}</p>
        </div>
      </div>
    `;

    let mainBodyHtml = '';
    if (UI.viewMode === 'graph') {
      mainBodyHtml = `
        <div class="universe-studio-grid">
          <div class="universe-canvas-card">
            <div class="universe-canvas-wrap">
              <canvas id="vault-graph-canvas" role="img" aria-label="Visual Knowledge Vault Graph"></canvas>
              <div class="universe-canvas-controls">
                <button type="button" class="btn-secondary btn-sm" onclick="HelixVault.setZoom(1.2)" aria-label="Zoom in vault graph">+</button>
                <button type="button" class="btn-secondary btn-sm" onclick="HelixVault.setZoom(0.84)" aria-label="Zoom out vault graph">−</button>
                <button type="button" class="btn-secondary btn-sm" onclick="HelixVault.resetPanZoom()">Fit</button>
              </div>
              <div class="universe-legend">
                <span><i class="leg-solid"></i> Book Link</span>
                <span><i class="leg-dashed" style="border-top-color:#52c496;"></i> Shared #Tag</span>
                <span><i class="leg-user"></i> Manual Link</span>
              </div>
            </div>
          </div>
          <aside id="vault-graph-inspector" aria-label="Vault Graph Node Inspector">${renderGraphInspectorHtml()}</aside>
        </div>
      `;
    } else if (UI.viewMode === 'books') {
      const entries = Object.entries(byBookGroups);
      mainBodyHtml = entries.length
        ? entries.map(([title, list]) => `
            <div class="editorial-card vault-book-folio" style="margin-bottom:1.15rem;">
              <div class="section-header" style="margin-bottom:0.75rem;">
                <div>
                  <h3 class="section-heading">${escapeHtml(title)}</h3>
                  <span style="font-size:0.76rem; color:var(--text3);">${list.length} saved artifacts</span>
                </div>
              </div>
              <div class="vault-grid">${list.map(renderArtifactCard).join('')}</div>
            </div>
          `).join('')
        : emptyVaultCardHtml('No vault artifacts match this filter yet.');
    } else {
      mainBodyHtml = filtered.length
        ? `<div class="vault-grid">${filtered.map(renderArtifactCard).join('')}</div>`
        : emptyVaultCardHtml('Your Knowledge Vault is ready. Highlight passages, write notes, bookmark pages, save vocabulary, or add a Reading Insight above.');
    }

    const linkOptionsHtml = allItems.slice(0, 80).map((it) =>
      `<option value="${escapeHtml(it.uid)}">${escapeHtml(`[${KIND_META[it.kind]?.label || it.kind}] ${it.bookTitle}: ${it.title.slice(0, 42)}`)}</option>`
    ).join('');

    const connsHtml = (st.vaultConnections || []).length
      ? `<div class="vault-links-list" style="margin-top:0.75rem;">
          ${(st.vaultConnections || []).map((c) => {
            const sObj = allItems.find((x) => x.uid === c.sourceUid);
            const tObj = allItems.find((x) => x.uid === c.targetUid);
            return `
              <div class="universe-edge-row">
                <div style="font-size:0.8rem;">
                  <strong>${escapeHtml(sObj ? sObj.title : c.sourceLabel)}</strong>
                  <span class="universe-rel-badge user" style="margin:0 0.35rem;">${escapeHtml(c.label)}</span>
                  <strong>${escapeHtml(tObj ? tObj.title : c.targetLabel)}</strong>
                </div>
                <button type="button" class="btn-secondary btn-sm" style="color:var(--coral);" data-vlink-id="${escapeHtml(c.id)}" onclick="HelixVault.deleteManualConnection(this.dataset.vlinkId)" aria-label="Remove vault link">✕</button>
              </div>
            `;
          }).join('')}
        </div>`
      : '<p style="font-size:0.78rem; color:var(--text3); margin-top:0.5rem;">Link any two highlights, notes, bookmarks, vocabulary words, or insights across different books.</p>';

    host.innerHTML = `
      <div class="welcome-banner vault-journal-hero">
        <div class="vault-hero-art" aria-hidden="true"></div>
        <div style="position:relative; z-index:2;">
          <div class="welcome-eyebrow">Private Commonplace Journal · Zero Telemetry Leakage</div>
          <h1 class="section-heading-lg">Knowledge Vault</h1>
          <p class="welcome-sub">Collect marginalia, quotations (${(st.highlights || []).length}), reflections (${(st.notes || []).length}), syntheses (${(st.readingInsights || []).length}), bookmarks, and vocabulary (${(st.vocab || []).length}) in a private paper folio.</p>
        </div>
        <div style="position:relative; z-index:2; display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
          <button type="button" class="btn-secondary btn-sm" id="vault-export-md-btn" onclick="HelixVault.exportVault('md')">⬇ Export Markdown</button>
          <button type="button" class="btn-secondary btn-sm" id="vault-export-json-btn" onclick="HelixVault.exportVault('json')">⬇ Export JSON</button>
        </div>
      </div>

      <div class="vault-privacy-bar" role="status">
        <span><strong>Privacy Guard:</strong> ${consented
          ? 'Owner-only Firestore Cloud Sync active (notesConsent enabled). Private entries are never sent to developer telemetry.'
          : 'Strictly local browser storage (notesConsent off). Private notes stay off cloud databases and developer telemetry.'}</span>
        <button type="button" class="section-link" onclick="HelixApp.navigate('settings')">Privacy Settings →</button>
      </div>

      <div class="vault-top-panels">
        <div class="editorial-card vault-folio-composer">
          <div class="home-chapter-eyebrow" style="margin-bottom:0.2rem;">Journal Entry</div>
          <h2 class="section-heading" style="font-size:1.25rem; margin-bottom:0.65rem;">Add Private Reading Insight</h2>
          <div style="display:flex; flex-direction:column; gap:0.5rem;">
            <input type="text" id="vault-insight-title" class="header-search-input" style="border-radius:6px; padding-left:0.75rem;" placeholder="Insight headline (e.g., Duty vs. Ambition across Shelley & Aurelius)" maxlength="120" />
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.5rem;">
              <select id="vault-insight-book" class="editorial-select" aria-label="Associate insight with book">
                <option value="">General Cross-Book Insight</option>
                ${catalogBooks.slice(0, 60).map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.title)}</option>`).join('')}
              </select>
              <input type="text" id="vault-insight-tags" class="header-search-input" style="border-radius:6px; padding-left:0.75rem;" placeholder="Tags (e.g., ethics stoicism)" />
            </div>
            <textarea id="vault-insight-body" rows="2" placeholder="Write your private reflection or synthesis..." style="width:100%; padding:0.55rem 0.75rem; border-radius:6px; border:1px solid var(--border); background:var(--bg2); font-size:0.84rem;"></textarea>
            <button type="button" class="btn-primary btn-sm" id="vault-save-insight-btn" style="align-self:flex-start;" onclick="HelixVault.createInsight()">+ Save Private Insight</button>
          </div>
        </div>

        <div class="editorial-card">
          <h2 class="section-heading" style="font-size:1.15rem; margin-bottom:0.55rem;">Manual Cross-Book Concept Link</h2>
          <div style="display:flex; flex-direction:column; gap:0.5rem;">
            <select id="vault-link-source" class="editorial-select" aria-label="Source knowledge artifact">${linkOptionsHtml || '<option value="">Add at least 2 items to link</option>'}</select>
            <select id="vault-link-target" class="editorial-select" aria-label="Target knowledge artifact">${linkOptionsHtml || '<option value="">Add at least 2 items to link</option>'}</select>
            <div style="display:flex; gap:0.45rem;">
              <input type="text" id="vault-link-label" class="header-search-input" style="border-radius:6px; padding-left:0.75rem; flex:1;" placeholder="Relationship (e.g., Contrasts stoic detachment)" maxlength="90" />
              <button type="button" class="btn-primary btn-sm" id="vault-create-link-btn" onclick="HelixVault.createManualConnection()">Link</button>
            </div>
          </div>
          ${connsHtml}
        </div>
      </div>

      <div class="editorial-card" style="margin-bottom:1.15rem; padding:1rem 1.2rem;">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:0.75rem; margin-bottom:0.75rem;">
          <div style="display:flex; gap:0.4rem; flex-wrap:wrap;" role="tablist" aria-label="Knowledge Vault Views">
            <button type="button" class="filter-chip ${UI.viewMode === 'stream' ? 'active' : ''}" id="vault-view-stream-btn" onclick="HelixVault.setViewMode('stream')">📑 Unified Stream</button>
            <button type="button" class="filter-chip ${UI.viewMode === 'books' ? 'active' : ''}" id="vault-view-books-btn" onclick="HelixVault.setViewMode('books')">📚 By Book</button>
            <button type="button" class="filter-chip ${UI.viewMode === 'graph' ? 'active' : ''}" id="vault-view-graph-btn" onclick="HelixVault.setViewMode('graph')">🕸 Visual Vault Graph</button>
          </div>
          <span style="font-size:0.78rem; color:var(--text3);">${filtered.length} of ${allItems.length} private entries</span>
        </div>

        <div class="search-controls-bar" style="margin-top:0;">
          <input type="text" id="vault-search-input" class="header-search-input" style="border-radius:var(--radius-sm); padding-left:0.85rem;" placeholder="Search highlights, notes, insights, vocab, tags..." value="${escapeHtml(UI.searchQuery)}" oninput="HelixVault.setSearch(this.value)" />
          <select id="vault-kind-select" class="editorial-select" aria-label="Filter by artifact type" onchange="HelixVault.setFilter('filterKind', this.value)">
            <option value="All">All Types</option>
            <option value="highlight" ${UI.filterKind === 'highlight' ? 'selected' : ''}>Highlights</option>
            <option value="note" ${UI.filterKind === 'note' ? 'selected' : ''}>Notes</option>
            <option value="insight" ${UI.filterKind === 'insight' ? 'selected' : ''}>Reading Insights</option>
            <option value="bookmark" ${UI.filterKind === 'bookmark' ? 'selected' : ''}>Bookmarks</option>
            <option value="vocab" ${UI.filterKind === 'vocab' ? 'selected' : ''}>Vocabulary</option>
          </select>
          <select id="vault-book-select" class="editorial-select" aria-label="Filter by book" onchange="HelixVault.setFilter('filterBook', this.value)">
            <option value="All">All Books (${bookTitles.length})</option>
            ${bookTitles.map((bt) => `<option value="${escapeHtml(bt)}" ${UI.filterBook === bt ? 'selected' : ''}>${escapeHtml(bt)}</option>`).join('')}
          </select>
        </div>

        ${allTags.length ? `
          <div class="filters-row" style="margin-top:0.65rem;">
            <button type="button" class="filter-chip ${UI.filterTag === 'All' ? 'active' : ''}" onclick="HelixVault.setFilter('filterTag', 'All')">All Tags</button>
            ${allTags.map((tg) => `<button type="button" class="filter-chip ${UI.filterTag === tg ? 'active' : ''}" data-vtag="${escapeHtml(tg)}" onclick="HelixVault.setFilter('filterTag', this.dataset.vtag)">#${escapeHtml(tg)}</button>`).join('')}
          </div>
        ` : ''}
      </div>

      ${mainBodyHtml}
    `;

    if (UI.viewMode === 'graph') {
      bindVaultCanvasEvents();
      requestAnimationFrame(() => drawVaultCanvas());
    }
  }

  function createInsight() {
    const app = getApp();
    const st = getState();
    const titleEl = document.getElementById('vault-insight-title');
    const bodyEl = document.getElementById('vault-insight-body');
    const bookEl = document.getElementById('vault-insight-book');
    const tagsEl = document.getElementById('vault-insight-tags');

    const title = titleEl ? titleEl.value.trim() : '';
    const body = bodyEl ? bodyEl.value.trim() : '';
    const bookId = bookEl ? bookEl.value : '';
    const tags = parseTagList(tagsEl ? tagsEl.value : '');

    if (!title && !body) {
      if (app) app.showNotification('Write an insight title or reflection before saving.');
      return;
    }
    const bObj = bookId && app ? app.findBookById(bookId) : null;
    st.readingInsights.unshift({
      id: `vi-${Date.now()}`,
      title: title || body.slice(0, 60),
      body: body || title,
      bookId,
      bookTitle: (bObj && bObj.title) || 'Cross-Book Synthesis',
      tags,
      createdAt: new Date().toISOString()
    });
    if (app) {
      app.addXP(15);
      app.saveCurrentState();
      app.showNotification('Saved private insight to Knowledge Vault.');
    }
    render();
  }

  function createManualConnection() {
    const app = getApp();
    const st = getState();
    const sEl = document.getElementById('vault-link-source');
    const tEl = document.getElementById('vault-link-target');
    const lEl = document.getElementById('vault-link-label');
    const sourceUid = sEl ? sEl.value : '';
    const targetUid = tEl ? tEl.value : '';
    const label = lEl ? lEl.value.trim() : '';

    if (!sourceUid || !targetUid || sourceUid === targetUid) {
      if (app) app.showNotification('Select two distinct Vault items to connect.');
      return;
    }
    if (!label) {
      if (app) app.showNotification('Enter a connection description.');
      return;
    }
    const items = collectAllArtifacts();
    const sObj = items.find((x) => x.uid === sourceUid);
    const tObj = items.find((x) => x.uid === targetUid);

    st.vaultConnections.unshift({
      id: `vl-${Date.now()}`,
      sourceUid,
      sourceLabel: sObj ? sObj.title : sourceUid,
      targetUid,
      targetLabel: tObj ? tObj.title : targetUid,
      label,
      createdAt: new Date().toISOString()
    });
    if (app) {
      app.saveCurrentState();
      app.showNotification('Cross-book knowledge link created.');
    }
    render();
  }

  function deleteManualConnection(id) {
    const app = getApp();
    const st = getState();
    st.vaultConnections = (st.vaultConnections || []).filter((c) => c.id !== id);
    if (app) app.saveCurrentState();
    render();
  }

  function promptTagForItem(uid) {
    const app = getApp();
    const st = getState();
    const raw = window.prompt('Add tags separated by space or comma (e.g. ethics, liberty):');
    if (!raw) return;
    const tags = parseTagList(raw);
    if (!tags.length) return;

    const addTags = (obj) => {
      if (!obj) return;
      if (!Array.isArray(obj.tags)) obj.tags = [];
      tags.forEach((t) => { if (!obj.tags.includes(t)) obj.tags.push(t); });
    };

    if (uid.startsWith('hl:')) addTags((st.highlights || [])[Number(uid.slice(3))]);
    else if (uid.startsWith('note:')) addTags((st.notes || [])[Number(uid.slice(5))]);
    else if (uid.startsWith('voc:')) addTags((st.vocab || [])[Number(uid.slice(4))]);
    else if (uid.startsWith('ins:')) addTags((st.readingInsights || []).find((x) => `ins:${x.id}` === uid));

    if (app) app.saveCurrentState();
    render();
  }

  function deleteArtifact(uid) {
    const app = getApp();
    const st = getState();
    if (uid.startsWith('hl:')) st.highlights.splice(Number(uid.slice(3)), 1);
    else if (uid.startsWith('note:')) st.notes.splice(Number(uid.slice(5)), 1);
    else if (uid.startsWith('voc:')) st.vocab.splice(Number(uid.slice(4)), 1);
    else if (uid.startsWith('ins:')) st.readingInsights = st.readingInsights.filter((x) => `ins:${x.id}` !== uid);
    else if (uid.startsWith('bm:')) {
      const parts = uid.split(':');
      const idx = Number(parts.pop());
      const bid = parts.slice(1).join(':');
      if (st.bookmarks && Array.isArray(st.bookmarks[bid])) st.bookmarks[bid].splice(idx, 1);
    }
    st.vaultConnections = (st.vaultConnections || []).filter((c) => c.sourceUid !== uid && c.targetUid !== uid);
    if (app) app.saveCurrentState();
    render();
  }

  function prefillLinkSource(uid) {
    const sel = document.getElementById('vault-link-source');
    if (sel) {
      sel.value = uid;
      sel.focus();
      sel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function exportVault(format) {
    const app = getApp();
    const st = getState();
    const items = collectAllArtifacts();

    const sanitizeItem = (it) => {
      const b = app && it.bookId ? app.findBookById(it.bookId) : null;
      const canQuote = !b || b.public_domain || b.isCustom;
      return {
        uid: it.uid,
        kind: it.kind,
        bookTitle: it.bookTitle,
        bookId: it.bookId,
        chapter: it.chapterIdx + 1,
        tags: it.tags || [],
        title: (it.kind === 'highlight' && !canQuote) ? '[Excerpt redacted under publisher copyright]' : it.title,
        body: (it.kind === 'highlight' && !canQuote) ? '[Highlighted excerpt omitted under publisher copyright licence]' : it.body,
        quote: it.quote ? (canQuote ? it.quote : '[Passage quote omitted under publisher copyright licence]') : '',
        excerptPermitted: canQuote,
        createdAt: it.createdAt || ''
      };
    };

    const safeItems = items.map(sanitizeItem);
    const safeLabelByUid = new Map(safeItems.map((s) => [s.uid, s.title]));
    const links = (st.vaultConnections || []).map((c) => ({
      source: safeLabelByUid.get(c.sourceUid) || '[Linked entry]',
      relation: c.label,
      target: safeLabelByUid.get(c.targetUid) || '[Linked entry]',
      createdAt: c.createdAt
    }));

    let payload = '';
    let mime = 'application/json';
    let ext = 'json';

    if (format === 'md') {
      mime = 'text/markdown;charset=utf-8';
      ext = 'md';
      const lines = [
        '# Helix Reader — Private Knowledge Vault Export',
        `Exported: ${new Date().toISOString()}`,
        'Licence Notice: Protected excerpts are redacted for non-public-domain editions.',
        ''
      ];
      safeItems.forEach((it) => {
        const tagsStr = it.tags.length ? ` · #${it.tags.join(' #')}` : '';
        lines.push(`## [${it.kind.toUpperCase()}] ${it.bookTitle} (Ch. ${it.chapter})${tagsStr}`);
        if (it.quote) lines.push(`> ${it.quote}`);
        if (it.kind === 'insight' || it.kind === 'vocab') {
          lines.push(`**${it.title}**`);
        }
        lines.push(it.body || it.title, '');
      });
      if (links.length) {
        lines.push('## Cross-Book Knowledge Connections');
        links.forEach((l) => lines.push(`- **${l.source}** — *${l.relation}* → **${l.target}**`));
      }
      payload = lines.join('\n');
    } else {
      payload = JSON.stringify({ exportedAt: new Date().toISOString(), items: safeItems, links }, null, 2);
    }

    const blob = new Blob([payload], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `helix-knowledge-vault-${new Date().toISOString().slice(0, 10)}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    if (app) app.showNotification(`Exported Knowledge Vault (${ext.toUpperCase()}) respecting licences.`);
  }

  function openInReader(bookId, chIdx) {
    const app = getApp();
    if (!app || !bookId || !global.HelixReader) return;
    if (!app.state.chapterIndex) app.state.chapterIndex = {};
    app.state.chapterIndex[bookId] = Number(chIdx || 0);
    global.HelixReader.openBook(bookId);
  }

  function setViewMode(mode) {
    UI.viewMode = ['stream', 'books', 'graph'].includes(mode) ? mode : 'stream';
    render();
  }

  function setSearch(val) {
    UI.searchQuery = String(val || '');
    render();
  }

  function setFilter(key, val) {
    UI[key] = val || 'All';
    render();
  }

  function setZoom(mult) {
    UI.zoom = Math.max(0.45, Math.min(2.4, UI.zoom * (mult || 1)));
    drawVaultCanvas();
  }

  function resetPanZoom() {
    UI.zoom = 1;
    UI.panX = 0;
    UI.panY = 0;
    drawVaultCanvas();
  }

  function selectGraphNode(nodeId) {
    UI.selectedNodeId = nodeId;
    const insp = document.getElementById('vault-graph-inspector');
    if (insp) insp.innerHTML = renderGraphInspectorHtml();
    drawVaultCanvas();
  }

  global.addEventListener('resize', () => {
    const page = document.getElementById('vault-page');
    if (page && page.classList.contains('active') && UI.viewMode === 'graph') {
      drawVaultCanvas();
    }
  });

  global.HelixVault = {
    render,
    setViewMode,
    setSearch,
    setFilter,
    setZoom,
    resetPanZoom,
    selectGraphNode,
    createInsight,
    createManualConnection,
    deleteManualConnection,
    promptTagForItem,
    deleteArtifact,
    prefillLinkSource,
    exportVault,
    openInReader,
    getSnapshot: () => {
      const items = collectAllArtifacts();
      const filtered = getFilteredArtifacts(items);
      return {
        viewMode: UI.viewMode,
        totalItems: items.length,
        filteredItems: filtered.length,
        manualLinks: (getState().vaultConnections || []).length,
        insightsCount: (getState().readingInsights || []).length,
        graphNodes: vNodes.length,
        graphEdges: vEdges.length
      };
    }
  };
})(window);
