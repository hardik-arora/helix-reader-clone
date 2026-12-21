/* ==========================================================================
   Helix Reader V3 — Feature 5: Smart Bookshelf
   Visual bookshelves, drag-and-drop organization across Currently Reading,
   Completed, Want to Read, Favorites, Downloaded, Imported Books & Custom
   Collections, plus keyboard/touch-accessible Move controls & Firebase sync.
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml, sanitizeUrl } = global.HelixSecurity;

  const UI = {
    filterQuery: '',
    renamingColId: '',
    selectedWoodBookId: '',
    showWoodShelf: true,
    _woodHandle: null,
    lastPayload: null,
    offlineCache: null
  };

  function getApp() {
    return global.HelixApp;
  }

  function sanitizeDraggedPayload(raw) {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.bookId) return parsed;
    } catch (_) {
      // Plain string bookId (backward compatible with #collections-page)
    }
    return { bookId: String(raw), sourceShelf: '', sourceCol: '' };
  }

  function formatSyncBadge() {
    const fb = global.HelixFirebase;
    if (!fb || typeof fb.getStatus !== 'function') {
      return { text: 'Local Storage Active', cls: 'pill-muted', synced: false };
    }
    const st = fb.getStatus();
    const diag = typeof fb.getSyncDiagnostics === 'function' ? fb.getSyncDiagnostics() : {};
    if (!st.signedIn) {
      return { text: 'Local Mode · Sign in for Cloud Sync', cls: 'pill-muted', synced: false };
    }
    if (diag.state === 'syncing') {
      return { text: 'Syncing Shelves to Firestore…', cls: 'pill-warn', synced: false };
    }
    if (!navigator.onLine || diag.state === 'queued' || diag.state === 'offline') {
      return { text: 'Offline Queue · Syncs on Reconnect', cls: 'pill-warn', synced: false };
    }
    const ts = diag.lastSyncAt ? new Date(diag.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Ready';
    return { text: `Firestore Synced · ${ts}`, cls: 'pill-ok', synced: true };
  }

  function getFilteredBookIds(ids) {
    const app = getApp();
    if (!app) return [];
    const q = UI.filterQuery.trim().toLowerCase();
    return Array.from(new Set(ids || []))
      .map((id) => app.findBookById(id))
      .filter((b) => {
        if (!b) return false;
        if (!q) return true;
        return (`${b.title || ''} ${b.author || ''} ${b.genre || b.topic || ''}`).toLowerCase().includes(q);
      });
  }

  function renderVisualShelfBookTile(book, ctx = {}) {
    const app = getApp();
    const safeId = escapeHtml(book.id);
    const safeTitle = escapeHtml(book.title || 'Untitled');
    const safeAuthor = escapeHtml(book.author || 'Unknown Author');
    const coverSrc = global.HelixAPI ? global.HelixAPI.resolveCoverUrl(book, 'M') : '';
    const fallbackBg = global.HelixSecurity.getFallbackCoverSvg(book.title, book.author, book.genre || book.topic);
    const pct = (app.state.progress && Number(app.state.progress[book.id])) || 0;
    const collections = app.state.collections || [];
    const sourceShelf = ctx.shelf || '';
    const sourceCol = ctx.colId || '';
    const metaNote = ctx.extraMeta || (book.isCustom ? `Local Private · ${book.pages || 1}p` : `${pct}% read`);

    return `
      <article class="bs-book-tile" draggable="true"
        data-book-id="${safeId}"
        data-source-shelf="${escapeHtml(sourceShelf)}"
        data-source-col="${escapeHtml(sourceCol)}"
        ondragstart="HelixBookshelf.onBookDragStart(event, this)"
        ondragend="HelixBookshelf.onBookDragEnd()">
        <div class="bs-tile-cover" style="background-image:url('${fallbackBg}');"
          onclick="HelixApp.openBookDetails('${safeId}')"
          role="button" tabindex="0"
          aria-label="Open details for ${safeTitle}"
          onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault(); HelixApp.openBookDetails('${safeId}');}">
          ${coverSrc && !coverSrc.startsWith('data:image/svg')
            ? `<img src="${escapeHtml(coverSrc)}" alt="${safeTitle}" loading="lazy" decoding="async" onerror="this.style.display='none'" />`
            : ''}
          <span class="bs-drag-grip" title="Drag onto any shelf or collection">⋮⋮ Drag</span>
          ${pct > 0 ? `<span class="bs-progress-chip">${pct}%</span>` : ''}
        </div>
        <div class="bs-tile-body">
          <div class="bs-tile-title" title="${safeTitle}" onclick="HelixApp.openBookDetails('${safeId}')">${safeTitle}</div>
          <div class="bs-tile-author">${safeAuthor}</div>
          <div class="bs-tile-meta">${escapeHtml(metaNote)}</div>
          <div class="progress-track" style="height:4px; margin:0.3rem 0 0.45rem;">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
          <div class="bs-tile-actions">
            <button type="button" class="btn-primary btn-sm" style="flex:1; padding:0.28rem 0.5rem; font-size:0.74rem;"
              onclick="HelixReader.openBook('${safeId}')">Read</button>
            <select class="editorial-select bs-move-select"
              aria-label="Organize ${safeTitle} into shelf or collection"
              onchange="HelixBookshelf.handleMoveSelect('${safeId}', this.value, '${escapeHtml(sourceShelf)}', '${escapeHtml(sourceCol)}'); this.value='';">
              <option value="">Move ▾</option>
              <option value="shelf:reading">→ Currently Reading</option>
              <option value="shelf:want">→ Want to Read</option>
              <option value="shelf:completed">→ Completed (100%)</option>
              <option value="shelf:favorites">★ Add to Favorites</option>
              ${collections.length ? `<optgroup label="Custom Collections">${collections.map((c) => `<option value="col:${escapeHtml(c.id)}">+ ${escapeHtml(c.name)}</option>`).join('')}</optgroup>` : ''}
              ${sourceShelf && !['downloaded', 'custom'].includes(sourceShelf) ? `<option value="remove:shelf:${escapeHtml(sourceShelf)}">✕ Remove from shelf</option>` : ''}
              ${sourceCol ? `<option value="remove:col:${escapeHtml(sourceCol)}">✕ Remove from collection</option>` : ''}
            </select>
          </div>
        </div>
      </article>
    `;
  }

  function renderIllustratedEmptySvg() {
    return `
      <svg class="bs-empty-svg" viewBox="0 0 120 56" width="84" height="40" aria-hidden="true">
        <path d="M12 44 H108" stroke="rgba(214,177,106,0.45)" stroke-width="2" stroke-linecap="round"/>
        <rect x="26" y="14" width="10" height="28" rx="1.5" fill="rgba(61,155,114,0.22)" stroke="rgba(214,177,106,0.45)" stroke-width="1"/>
        <rect x="38" y="10" width="11" height="32" rx="1.5" fill="rgba(214,177,106,0.16)" stroke="rgba(214,177,106,0.55)" stroke-width="1"/>
        <path d="M58 40 C65 36 74 36 80 40 L80 22 C74 18 65 18 58 22 Z" fill="rgba(245,239,226,0.08)" stroke="rgba(214,177,106,0.5)" stroke-width="1.2"/>
        <path d="M80 40 C86 36 95 36 102 40 L102 22 C95 18 86 18 80 22 Z" fill="rgba(245,239,226,0.08)" stroke="rgba(214,177,106,0.5)" stroke-width="1.2"/>
      </svg>
    `;
  }

  function renderWoodSpotlightHtml(allUniqueBooks) {
    const app = getApp();
    if (!app) return '';
    const book = allUniqueBooks.find((b) => b.id === UI.selectedWoodBookId) || allUniqueBooks[0];
    if (!book) {
      return `
        <div class="bs-wood-empty-spotlight">
          <div class="home-chapter-eyebrow">Empty Reading Room</div>
          <h3 style="font-family:var(--heading-font); font-size:1.45rem; color:#f9f4e8;">Begin Your Walnut Shelf</h3>
          <p style="font-size:0.84rem; color:var(--text2); margin:0.35rem 0 0.85rem;">Add curated editions from Discover or place a volume from the quick catalog selector below to populate your interactive 3D bookshelf.</p>
          <button type="button" class="btn-primary btn-sm" onclick="HelixApp.navigate('discover')">Discover Literature →</button>
        </div>
      `;
    }
    const safeId = escapeHtml(book.id);
    const pct = (app.state.progress && Number(app.state.progress[book.id])) || 0;
    const cover = global.HelixAPI ? global.HelixAPI.resolveCoverUrl(book, 'M') : '';
    const fb = global.HelixSecurity.getFallbackCoverSvg(book.title, book.author, book.genre || book.topic);
    const cols = (app.state && app.state.collections) || [];
    return `
      <div class="bs-wood-spotlight-card" id="bs-wood-spotlight">
        <div class="bs-wood-spot-cover" style="background-image:url('${fb}'); background-size:cover; background-position:center;">
          ${cover && !String(cover).startsWith('data:image/svg')
            ? `<img src="${sanitizeUrl(cover)}" alt="Cover of ${escapeHtml(book.title)}" style="width:100%; height:100%; object-fit:cover; display:block; border-radius:7px;" onload="if(!this.naturalWidth || this.naturalWidth<=12) this.style.display='none'" onerror="this.style.display='none'" />`
            : ''}
        </div>
        <div style="flex:1; min-width:0;">
          <div class="home-chapter-eyebrow" style="margin-bottom:0.15rem;">Selected Shelf Edition · ${pct}% Read</div>
          <h3 style="font-family:var(--heading-font); font-size:1.38rem; line-height:1.15; color:#faf5ea;">${escapeHtml(book.title)}</h3>
          <div style="font-size:0.82rem; color:var(--text2); margin-top:0.15rem;">by ${escapeHtml(book.author)}</div>
          <div class="progress-track" style="height:4px; margin:0.55rem 0;"><div class="progress-fill" style="width:${pct}%"></div></div>
          <div style="display:flex; flex-wrap:wrap; gap:0.45rem; margin-top:0.55rem;">
            <button type="button" class="btn-primary btn-sm" onclick="HelixReader.openBook('${safeId}')">Read Now</button>
            <button type="button" class="btn-secondary btn-sm" onclick="HelixApp.openBookDetails('${safeId}')">Open Details</button>
            <button type="button" class="btn-secondary btn-sm" onclick="HelixApp.toggleCompleted('${safeId}'); HelixBookshelf.renderOverview();">Mark Done</button>
            <select class="editorial-select bs-move-select" aria-label="Organize selected 3D shelf book"
              onchange="HelixBookshelf.handleMoveSelect('${safeId}', this.value, '', ''); this.value='';">
              <option value="">Move to Shelf ▾</option>
              <option value="shelf:reading">→ Currently Reading</option>
              <option value="shelf:want">→ Want to Read</option>
              <option value="shelf:completed">→ Completed (100%)</option>
              <option value="shelf:favorites">★ Add to Favorites</option>
              ${cols.length ? cols.map((c) => `<option value="col:${escapeHtml(c.id)}">+ ${escapeHtml(c.name)}</option>`).join('') : ''}
            </select>
          </div>
        </div>
      </div>
    `;
  }

  function renderShelfTierHtml({ id, title, subtitle, books, shelfKey, emptyText, isLocalOnly = false }) {
    const droppable = !['downloaded', 'custom'].includes(shelfKey);
    const dropAttrs = droppable
      ? `data-drop-shelf="${escapeHtml(shelfKey)}" ondragenter="HelixBookshelf.onDragOver(event)" ondragover="HelixBookshelf.onDragOver(event)" ondragleave="HelixBookshelf.onDragLeave(event)" ondrop="HelixBookshelf.onDropOnShelf(event, '${escapeHtml(shelfKey)}')"`
      : '';

    return `
      <section class="bs-shelf-tier editorial-card" id="bs-tier-${escapeHtml(id)}" ${dropAttrs} aria-label="${escapeHtml(title)} visual bookshelf">
        <div class="bs-tier-head">
          <div>
            <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <h2 class="section-heading" style="font-size:1.2rem;">${escapeHtml(title)}</h2>
              <span class="filter-chip" style="padding:0.15rem 0.55rem; font-size:0.72rem; cursor:default;">${books.length}</span>
              ${isLocalOnly ? '<span class="filter-chip" style="padding:0.15rem 0.55rem; font-size:0.7rem; cursor:default;">Device Local</span>' : ''}
            </div>
            <p style="font-size:0.78rem; color:var(--text3); margin-top:0.15rem;">${escapeHtml(subtitle)}</p>
          </div>
          <button type="button" class="btn-secondary btn-sm" onclick="HelixApp.switchLibTab('${escapeHtml(shelfKey)}')">Open Tab →</button>
        </div>
        ${books.length
          ? `<div class="bs-books-rail">${books.map((b) => renderVisualShelfBookTile(b, { shelf: shelfKey })).join('')}</div>`
          : `<div class="bs-empty-shelf bs-empty-illustrated">${renderIllustratedEmptySvg()}<span>${escapeHtml(emptyText)}</span></div>`}
        <div class="bs-shelf-ledge" aria-hidden="true"></div>
      </section>
    `;
  }

  function renderOverview(hostEl, offlineStatsOpt) {
    const app = getApp();
    const host = hostEl || document.getElementById('lib-section-overview');
    if (!app || !host) return;

    const st = app.state || {};
    const readingBooks = getFilteredBookIds([...(st.reading || []), ...(st.libraryBooks || [])]);
    const wantBooks = getFilteredBookIds(st.wantToRead || []);
    const completedBooks = getFilteredBookIds(st.completed || []);
    const favBooks = getFilteredBookIds(st.favorites || []);
    const customBooks = (app.customBooks || []).filter((b) => {
      const q = UI.filterQuery.trim().toLowerCase();
      return !q || (`${b.title || ''} ${b.author || ''}`).toLowerCase().includes(q);
    });

    if (offlineStatsOpt) {
      UI.offlineCache = offlineStatsOpt;
    } else if (global.HelixStorage?.getOfflineStorageStats) {
      const prevSig = UI.offlineCache && Array.isArray(UI.offlineCache.ids) ? UI.offlineCache.ids.join(',') : '__init__';
      global.HelixStorage.getOfflineStorageStats().then((stats) => {
        const nextSig = Array.isArray(stats?.ids) ? stats.ids.join(',') : '';
        UI.offlineCache = stats;
        if (nextSig !== prevSig && AppVisibleOnOverview()) {
          renderOverview(host, stats);
        }
      }).catch(() => {});
    }

    const offlineRecs = (UI.offlineCache && Array.isArray(UI.offlineCache.records)) ? UI.offlineCache.records : [];
    const downloadedBooks = offlineRecs
      .map((r) => app.findBookById(r.id) || { id: r.id, title: r.title, author: r.sourceLabel || 'Offline Copy', topic: 'Offline' })
      .filter((b) => {
        const q = UI.filterQuery.trim().toLowerCase();
        return !q || (`${b.title || ''} ${b.author || ''}`).toLowerCase().includes(q);
      });

    const syncInfo = formatSyncBadge();
    const collections = st.collections || [];
    const quickPool = app.masterBooks.slice(0, 12);

    const uniqueWoodMap = new Map();
    [...readingBooks, ...wantBooks, ...completedBooks, ...favBooks, ...downloadedBooks, ...customBooks].forEach((b) => {
      if (b && b.id && !uniqueWoodMap.has(b.id)) uniqueWoodMap.set(b.id, b);
    });
    const allWoodBooks = Array.from(uniqueWoodMap.values());
    if (allWoodBooks.length && (!UI.selectedWoodBookId || !uniqueWoodMap.has(UI.selectedWoodBookId))) {
      UI.selectedWoodBookId = allWoodBooks[0].id;
    }

    const shelfMatrix = [
      { key: 'reading', label: 'Currently Reading', count: readingBooks.length, sub: 'Drop to start reading', droppable: true },
      { key: 'want', label: 'Want to Read', count: wantBooks.length, sub: 'Drop to queue next', droppable: true },
      { key: 'completed', label: 'Completed', count: completedBooks.length, sub: 'Drop to mark 100%', droppable: true },
      { key: 'favorites', label: 'Favorites', count: favBooks.length, sub: 'Drop to star title', droppable: true },
      { key: 'downloaded', label: 'Downloaded', count: downloadedBooks.length, sub: 'Offline device storage', droppable: false },
      { key: 'custom', label: 'Imported Books', count: customBooks.length, sub: 'Private local files', droppable: false }
    ];

    host.innerHTML = `
      <div class="universe-stage-banner bs-hero-banner bs-reading-room-banner" style="margin-bottom:1.15rem;">
        <div class="bs-salon-art" aria-hidden="true"></div>
        <div style="position:relative; z-index:2; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-end; gap:1rem;">
          <div>
            <div class="featured-eyebrow">Smart Bookshelf · 3D Reading Room &amp; Cloud Sync</div>
            <h2 class="section-heading-lg" style="color:var(--stage-text);">Curate Your Reading Room</h2>
            <p class="welcome-sub" style="margin-top:0.25rem;">
              Inspect your bound editions on a 3D walnut shelf, drag cards across reading tiers, or use Move menus on touch devices.
            </p>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:0.55rem; align-items:center;">
            <button type="button" class="btn-primary btn-sm" id="bs-enter-3d-library-btn" onclick="HelixBookshelf.open3DLibrary()">🏛️ Enter My 3D Library</button>
            <button type="button" class="filter-chip ${UI.showWoodShelf ? 'active' : ''}" id="bs-toggle-wood-btn" onclick="HelixBookshelf.toggleWoodShelf()">${UI.showWoodShelf ? '🪵 3D Walnut Shelf: On' : '🪵 Show 3D Walnut Shelf'}</button>
            <span class="bs-sync-pill ${syncInfo.cls}" id="bs-sync-status">${escapeHtml(syncInfo.text)}</span>
            ${global.HelixFirebase?.getStatus?.()?.signedIn
              ? `<button type="button" class="btn-secondary btn-sm" id="bs-sync-now-btn" onclick="HelixBookshelf.syncNow()">↻ Sync Shelves</button>`
              : `<button type="button" class="btn-secondary btn-sm" id="bs-signin-sync-btn" onclick="HelixApp.navigate('auth')">Sign In to Sync</button>`}
          </div>
        </div>
      </div>

      ${UI.showWoodShelf ? `
        <section class="bs-wooden-room-wrap editorial-card" id="bs-wooden-room-section" aria-label="Interactive 3D Walnut Reading Room Bookshelf">
          <div class="bs-wooden-room-grid">
            <div class="bs-wooden-canvas-col">
              ${allWoodBooks.length
                ? `<div id="bs-wooden-stage" class="bs-wooden-stage" title="Drag to pan · Click any book spine to pull volume forward"></div>
                   <div class="bs-wooden-caption">Click any book spine on the walnut bookcase to draw it forward · Real saved books only (${allWoodBooks.length} shelved)</div>`
                : `<div class="bs-wooden-empty-visual">
                     <img src="src/assets/images/library-cathedral.jpg" alt="" class="bs-wooden-empty-img" loading="lazy" />
                     <div class="bs-wooden-empty-scrim" aria-hidden="true"></div>
                     <div class="bs-wooden-empty-label">No volumes placed in your personal reading room yet.</div>
                   </div>`}
            </div>
            <div class="bs-wooden-inspector-col" id="bs-wood-spotlight-host">
              ${renderWoodSpotlightHtml(allWoodBooks)}
            </div>
          </div>
        </section>
      ` : ''}

      <div class="editorial-card" style="margin-bottom:1.15rem; padding:0.9rem 1.15rem;">
        <div class="bs-toolbar-row" style="display:flex; flex-wrap:wrap; gap:0.65rem; align-items:center; justify-content:space-between;">
          <div style="display:flex; flex-wrap:wrap; gap:0.55rem; align-items:center; flex:1 1 260px; min-width:0; max-width:100%;">
            <input type="text" id="bs-filter-input" class="header-search-input"
              style="border-radius:var(--radius-sm); padding-left:0.85rem; flex:1 1 180px; min-width:0; max-width:100%;"
              placeholder="Filter books across all shelves..."
              value="${escapeHtml(UI.filterQuery)}"
              oninput="HelixBookshelf.setFilter(this.value)" />
            <select id="bs-quick-add-select" class="editorial-select" style="flex:1 1 200px; min-width:0; max-width:100%;" aria-label="Quick add book to Currently Reading"
              onchange="if(this.value){ HelixBookshelf.moveBookToShelf(this.value, 'reading'); this.value=''; }">
              <option value="">+ Quick-place catalog book…</option>
              ${quickPool.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.title)} — ${escapeHtml(b.author)}</option>`).join('')}
            </select>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem; align-items:center; max-width:100%; min-width:0;">
            <input type="text" id="bs-new-col-name" class="header-search-input"
              style="border-radius:var(--radius-sm); padding-left:0.85rem; width:210px; min-width:0; max-width:100%;"
              placeholder="New collection name..."
              onkeydown="if(event.key==='Enter') HelixBookshelf.createCollectionFromInput()" />
            <button type="button" class="btn-primary btn-sm" id="bs-create-col-btn" onclick="HelixBookshelf.createCollectionFromInput()">+ Create Collection</button>
          </div>
        </div>
      </div>

      <div class="bs-dropzone-grid" role="region" aria-label="Shelf Drop Targets">
        ${shelfMatrix.map((s) => `
          <div class="bs-dropzone-tile ${s.droppable ? 'is-droppable' : ''}"
            data-drop-shelf="${escapeHtml(s.key)}"
            onclick="HelixApp.switchLibTab('${escapeHtml(s.key)}')"
            ${s.droppable
              ? `ondragenter="HelixBookshelf.onDragOver(event)" ondragover="HelixBookshelf.onDragOver(event)" ondragleave="HelixBookshelf.onDragLeave(event)" ondrop="HelixBookshelf.onDropOnShelf(event, '${escapeHtml(s.key)}')"`
              : ''}>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
              <strong style="font-size:0.88rem; color:var(--text);">${escapeHtml(s.label)}</strong>
              <span class="filter-chip" style="padding:0.1rem 0.5rem; font-size:0.72rem;">${s.count}</span>
            </div>
            <div style="font-size:0.74rem; color:var(--text3); margin-top:0.2rem;">${escapeHtml(s.sub)}</div>
          </div>
        `).join('')}
      </div>

      ${renderShelfTierHtml({
        id: 'reading',
        title: 'Currently Reading',
        subtitle: 'Active titles in progress · Drag books here to resume reading',
        books: readingBooks,
        shelfKey: 'reading',
        emptyText: 'No active books on this shelf yet. Drag any book here or use "+ Quick-place catalog book" above.'
      })}

      ${renderShelfTierHtml({
        id: 'want',
        title: 'Want to Read',
        subtitle: 'Personal reading queue · Drag onto Currently Reading when ready',
        books: wantBooks,
        shelfKey: 'want',
        emptyText: 'Your Want to Read shelf is empty.'
      })}

      ${renderShelfTierHtml({
        id: 'completed',
        title: 'Completed',
        subtitle: 'Finished editions synced to Reading Passport & Reading Wrapped',
        books: completedBooks,
        shelfKey: 'completed',
        emptyText: 'Drop any finished book onto Completed to stamp 100% progress.'
      })}

      ${renderShelfTierHtml({
        id: 'favorites',
        title: 'Favorites',
        subtitle: 'Your most cherished editions across all shelves',
        books: favBooks,
        shelfKey: 'favorites',
        emptyText: 'Star or drag your favorite books onto this shelf.'
      })}

      ${renderShelfTierHtml({
        id: 'downloaded',
        title: 'Downloaded (Offline Copies)',
        subtitle: 'Eligible full-text editions cached in browser IndexedDB for offline reading',
        books: downloadedBooks,
        shelfKey: 'downloaded',
        emptyText: 'No offline copies downloaded yet. Open any public-domain book and choose Save Offline.',
        isLocalOnly: true
      })}

      ${renderShelfTierHtml({
        id: 'custom',
        title: 'Imported Books (Local Private)',
        subtitle: 'Personal EPUB, PDF & TXT files stored strictly inside your browser IndexedDB',
        books: customBooks,
        shelfKey: 'custom',
        emptyText: 'No local files imported yet. Use "Import Book" above to read private EPUB/PDF/TXT files.',
        isLocalOnly: true
      })}

      <section class="bs-shelf-tier editorial-card" id="bs-tier-collections" aria-label="Custom Collections">
        <div class="bs-tier-head">
          <div>
            <div style="display:flex; align-items:center; gap:0.5rem;">
              <h2 class="section-heading" style="font-size:1.2rem;">Custom Collections</h2>
              <span class="filter-chip" style="padding:0.15rem 0.55rem; font-size:0.72rem;">${collections.length}</span>
            </div>
            <p style="font-size:0.78rem; color:var(--text3); margin-top:0.15rem;">
              Drag any book card onto a collection below to curate custom themed bookshelves. Syncs automatically when signed in.
            </p>
          </div>
          <button type="button" class="btn-secondary btn-sm" onclick="HelixApp.navigate('collections')">Full Collections View →</button>
        </div>

        <div class="bs-collections-grid">
          ${collections.length
            ? collections.map((col) => {
                const colBooks = getFilteredBookIds(col.bookIds || []);
                const isRenaming = UI.renamingColId === col.id;
                return `
                  <div class="bs-collection-card collection-dropzone"
                    data-drop-col="${escapeHtml(col.id)}"
                    ondragenter="HelixBookshelf.onDragOver(event)"
                    ondragover="HelixBookshelf.onDragOver(event)"
                    ondragleave="HelixBookshelf.onDragLeave(event)"
                    ondrop="HelixBookshelf.onDropOnCollection(event, '${escapeHtml(col.id)}')">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin-bottom:0.65rem; flex-wrap:wrap;">
                      ${isRenaming
                        ? `<div style="display:flex; gap:0.4rem; flex:1;">
                             <input type="text" id="bs-rename-input-${escapeHtml(col.id)}" class="header-search-input" style="border-radius:var(--radius-sm); padding-left:0.7rem;" value="${escapeHtml(col.name)}" />
                             <button type="button" class="btn-primary btn-sm" onclick="HelixBookshelf.saveRenameCollection('${escapeHtml(col.id)}')">Save</button>
                           </div>`
                        : `<div>
                             <strong style="font-size:0.98rem; color:var(--text);">${escapeHtml(col.name)}</strong>
                             <div style="font-size:0.75rem; color:var(--text3);">${(col.bookIds || []).length} book${(col.bookIds || []).length === 1 ? '' : 's'}</div>
                           </div>`}
                      <div style="display:flex; gap:0.35rem;">
                        ${!isRenaming ? `<button type="button" class="btn-secondary btn-sm" style="padding:0.2rem 0.5rem; font-size:0.72rem;" onclick="HelixBookshelf.startRenameCollection('${escapeHtml(col.id)}')">Rename</button>` : ''}
                        <button type="button" class="btn-secondary btn-sm" style="padding:0.2rem 0.5rem; font-size:0.72rem; color:var(--coral);" onclick="HelixBookshelf.deleteCollection('${escapeHtml(col.id)}')">Delete</button>
                      </div>
                    </div>
                    ${colBooks.length
                      ? `<div class="bs-col-mini-rail">${colBooks.map((b) => renderVisualShelfBookTile(b, { colId: col.id })).join('')}</div>`
                      : `<div class="bs-empty-shelf bs-empty-illustrated" style="padding:0.9rem;">${renderIllustratedEmptySvg()}<span>Drop any book card here to add to this collection.</span></div>`}
                  </div>
                `;
              }).join('')
            : `<div class="bs-empty-shelf bs-empty-illustrated">${renderIllustratedEmptySvg()}<span>No custom collections yet. Enter a name above to create your first bookshelf.</span></div>`}
        </div>
      </section>
    `;

    if (UI.showWoodShelf && allWoodBooks.length) {
      const mountWood = () => {
        const stageEl = document.getElementById('bs-wooden-stage');
        if (!stageEl || !global.Helix3D || typeof global.Helix3D.mountWoodenBookshelf !== 'function') return;
        const mapped = allWoodBooks.map((b) => ({
          id: b.id,
          title: b.title,
          author: b.author,
          coverUrl: global.HelixAPI ? global.HelixAPI.resolveCoverUrl(b, 'M') : ''
        }));
        global.Helix3D.mountWoodenBookshelf(stageEl, mapped, {
          selectedBookId: UI.selectedWoodBookId,
          onSelectBook: (pickedId) => {
            UI.selectedWoodBookId = pickedId || (allWoodBooks[0] && allWoodBooks[0].id) || '';
            const spotHost = document.getElementById('bs-wood-spotlight-host');
            if (spotHost) spotHost.innerHTML = renderWoodSpotlightHtml(allWoodBooks);
          }
        }).then((h) => {
          UI._woodHandle = h;
        });
      };
      if (global.Helix3D) mountWood();
      else window.addEventListener('helix-3d-ready', mountWood, { once: true });
    }
  }

  function toggleWoodShelf() {
    UI.showWoodShelf = !UI.showWoodShelf;
    renderOverview();
  }

  function AppVisibleOnOverview() {
    const app = getApp();
    return Boolean(app && app.currentPage === 'library' && (app.activeLibTab === 'overview' || !app.activeLibTab));
  }

  function refreshLibraryViews() {
    const app = getApp();
    if (!app) return;
    app.updateSidebarCounts();
    if (app.currentPage === 'library') app.renderLibraryPage();
    if (app.currentPage === 'collections') app.renderCollectionsPage();
    if (app.currentPage === 'wrapped' && global.HelixWrapped) global.HelixWrapped.render();
    if (app.currentPage === 'passport' && global.HelixPassport) global.HelixPassport.render();
  }

  function moveBookToShelf(bookId, targetShelf, sourceShelf) {
    const app = getApp();
    if (!app || !bookId || !targetShelf) return;
    const book = app.findBookById(bookId);
    if (!book) return;
    const st = app.state;
    if (!Array.isArray(st.reading)) st.reading = [];
    if (!Array.isArray(st.wantToRead)) st.wantToRead = [];
    if (!Array.isArray(st.completed)) st.completed = [];
    if (!Array.isArray(st.favorites)) st.favorites = [];
    if (!Array.isArray(st.libraryBooks)) st.libraryBooks = [];

    if (targetShelf === 'reading') {
      if (!st.reading.includes(bookId)) st.reading.unshift(bookId);
      if (!st.libraryBooks.includes(bookId)) st.libraryBooks.unshift(bookId);
      st.wantToRead = st.wantToRead.filter((id) => id !== bookId);
      app.showNotification(`Moved "${book.title}" to Currently Reading.`);
    } else if (targetShelf === 'want') {
      if (!st.wantToRead.includes(bookId)) st.wantToRead.unshift(bookId);
      if (sourceShelf === 'reading') {
        st.reading = st.reading.filter((id) => id !== bookId);
        st.libraryBooks = st.libraryBooks.filter((id) => id !== bookId);
      }
      app.showNotification(`Moved "${book.title}" to Want to Read.`);
    } else if (targetShelf === 'completed') {
      if (!st.completed.includes(bookId)) {
        app.toggleCompleted(bookId);
      }
      st.wantToRead = st.wantToRead.filter((id) => id !== bookId);
      if (sourceShelf === 'reading') {
        st.reading = st.reading.filter((id) => id !== bookId);
      }
    } else if (targetShelf === 'favorites') {
      if (!st.favorites.includes(bookId)) {
        st.favorites.unshift(bookId);
        app.showNotification(`Starred "${book.title}" in Favorites.`);
      } else {
        app.showNotification(`"${book.title}" is already in Favorites.`);
      }
    }

    app.saveCurrentState();
    refreshLibraryViews();
  }

  function removeBookFromShelf(bookId, shelfKey) {
    const app = getApp();
    if (!app || !bookId) return;
    const st = app.state;
    if (shelfKey === 'reading') {
      st.reading = (st.reading || []).filter((id) => id !== bookId);
      st.libraryBooks = (st.libraryBooks || []).filter((id) => id !== bookId);
    } else if (shelfKey === 'want') {
      st.wantToRead = (st.wantToRead || []).filter((id) => id !== bookId);
    } else if (shelfKey === 'completed') {
      if ((st.completed || []).includes(bookId)) app.toggleCompleted(bookId);
    } else if (shelfKey === 'favorites') {
      st.favorites = (st.favorites || []).filter((id) => id !== bookId);
    }
    app.saveCurrentState();
    refreshLibraryViews();
    app.showNotification('Removed from shelf.');
  }

  function handleMoveSelect(bookId, actionVal, sourceShelf, sourceCol) {
    if (!actionVal) return;
    const app = getApp();
    if (!app) return;

    if (actionVal.startsWith('shelf:')) {
      moveBookToShelf(bookId, actionVal.slice(6), sourceShelf);
    } else if (actionVal.startsWith('col:')) {
      const colId = actionVal.slice(4);
      app.addBookToCollection(colId, bookId);
      refreshLibraryViews();
    } else if (actionVal.startsWith('remove:shelf:')) {
      removeBookFromShelf(bookId, actionVal.slice(13));
    } else if (actionVal.startsWith('remove:col:')) {
      app.removeBookFromCollection(actionVal.slice(11), bookId);
      refreshLibraryViews();
    } else if (sourceCol && actionVal === 'remove') {
      app.removeBookFromCollection(sourceCol, bookId);
      refreshLibraryViews();
    }
  }

  function onBookDragStart(ev, el) {
    const payload = el && el.dataset
      ? { bookId: el.dataset.bookId || '', sourceShelf: el.dataset.sourceShelf || '', sourceCol: el.dataset.sourceCol || '' }
      : sanitizeDraggedPayload(el);
    UI.lastPayload = payload;
    const jsonStr = JSON.stringify(payload || {});
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', jsonStr);
    }
    if (ev.currentTarget) ev.currentTarget.classList.add('is-dragging');
  }

  function onBookDragEnd() {
    document.querySelectorAll('.is-dragging').forEach((el) => el.classList.remove('is-dragging'));
    document.querySelectorAll('.dragover').forEach((el) => el.classList.remove('dragover'));
  }

  function onDragOver(ev) {
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    if (ev.currentTarget) ev.currentTarget.classList.add('dragover');
  }

  function onDragLeave(ev) {
    if (ev.currentTarget) ev.currentTarget.classList.remove('dragover');
  }

  function onDropOnShelf(ev, targetShelf) {
    ev.preventDefault();
    if (ev.currentTarget) ev.currentTarget.classList.remove('dragover');
    const raw = ev.dataTransfer ? ev.dataTransfer.getData('text/plain') : '';
    const payload = sanitizeDraggedPayload(raw) || UI.lastPayload;
    if (payload && payload.bookId) {
      moveBookToShelf(payload.bookId, targetShelf, payload.sourceShelf || '');
    }
    UI.lastPayload = null;
  }

  function onDropOnCollection(ev, colId) {
    ev.preventDefault();
    if (ev.currentTarget) ev.currentTarget.classList.remove('dragover');
    const app = getApp();
    const raw = ev.dataTransfer ? ev.dataTransfer.getData('text/plain') : '';
    const payload = sanitizeDraggedPayload(raw) || UI.lastPayload;
    if (app && payload && payload.bookId) {
      app.addBookToCollection(colId, payload.bookId);
      refreshLibraryViews();
    }
    UI.lastPayload = null;
  }

  function createCollectionFromInput() {
    const app = getApp();
    const inp = document.getElementById('bs-new-col-name');
    if (!app || !inp) return;
    const name = inp.value.trim();
    if (!name) return;
    if (!Array.isArray(app.state.collections)) app.state.collections = [];
    app.state.collections.unshift({ id: `col-${Date.now()}`, name, bookIds: [] });
    inp.value = '';
    app.saveCurrentState();
    refreshLibraryViews();
    app.showNotification(`Created collection "${name}".`);
  }

  function startRenameCollection(colId) {
    UI.renamingColId = colId;
    renderOverview();
  }

  function saveRenameCollection(colId) {
    const app = getApp();
    const inp = document.getElementById(`bs-rename-input-${colId}`);
    if (!app || !inp) return;
    const next = inp.value.trim();
    const col = (app.state.collections || []).find((c) => c.id === colId);
    if (col && next) {
      col.name = next;
      app.saveCurrentState();
      app.showNotification(`Renamed collection to "${next}".`);
    }
    UI.renamingColId = '';
    refreshLibraryViews();
  }

  function deleteCollection(colId) {
    const app = getApp();
    if (!app) return;
    app.deleteCollection(colId);
    refreshLibraryViews();
  }

  async function syncNow() {
    const app = getApp();
    if (!global.HelixFirebase || !global.HelixFirebase.getStatus().signedIn) {
      if (app) app.showNotification('Sign in with Firebase to synchronize shelves across devices.');
      return { ok: false };
    }
    const res = await global.HelixFirebase.syncUserStateToCloud(app.state);
    renderOverview();
    if (app) {
      app.showNotification(res && res.ok ? 'Smart Bookshelf synced to Cloud Firestore.' : 'Queued offline sync.');
    }
    return res;
  }

  function setFilter(q) {
    UI.filterQuery = String(q || '');
    renderOverview();
    const inp = document.getElementById('bs-filter-input');
    if (inp) {
      inp.focus();
      const len = inp.value.length;
      inp.setSelectionRange(len, len);
    }
  }

  async function open3DLibrary() {
    try {
      const mod = await import('./library_3d.js');
      await mod.open();
    } catch (err) {
      const app = getApp();
      if (app) app.showNotification(`Unable to open 3D Library: ${err?.message || 'Error'}`);
    }
  }

  global.HelixBookshelf = {
    renderOverview,
    open3DLibrary,
    moveBookToShelf,
    removeBookFromShelf,
    handleMoveSelect,
    onBookDragStart,
    onBookDragEnd,
    onDragOver,
    onDragLeave,
    onDropOnShelf,
    onDropOnCollection,
    createCollectionFromInput,
    startRenameCollection,
    saveRenameCollection,
    deleteCollection,
    syncNow,
    setFilter,
    toggleWoodShelf,
    getSnapshot: () => {
      const app = getApp();
      const st = (app && app.state) || {};
      return {
        reading: [...(st.reading || [])],
        wantToRead: [...(st.wantToRead || [])],
        completed: [...(st.completed || [])],
        favorites: [...(st.favorites || [])],
        customCount: app ? app.customBooks.length : 0,
        collections: (st.collections || []).map((c) => ({ id: c.id, name: c.name, count: (c.bookIds || []).length }))
      };
    }
  };
})(window);
