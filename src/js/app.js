/* ==========================================================================
   Helix Reader — Editorial Digital Library Controller & Views
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml, escapeJsAttr, sanitizeUrl } = global.HelixSecurity;

  const THEME_CLASSES = ['ivory', 'charcoal', 'sepia', 'old-money', 'light', 'dark'];

  const ALL_BADGES = [
    { id: 'b1', icon: '🎖️', title: 'First Step', desc: 'Complete your first comprehension quiz.' },
    { id: 'b2', icon: '🎓', title: 'Scholar', desc: 'Earn 300 XP knowledge points.' },
    { id: 'b3', icon: '📚', title: 'Bookworm', desc: 'Mark at least one book as completed.' },
    { id: 'b4', icon: '🎒', title: 'Lexicographer', desc: 'Save 5 vocabulary words to your sanctuary.' },
    { id: 'b5', icon: '🖊️', title: 'Highlighter', desc: 'Highlight 3 passages while reading.' },
    { id: 'b6', icon: '👑', title: 'Legend', desc: 'Reach 1,000 XP knowledge points.' }
  ];

  const AUTH_QUOTES = [
    { text: '"A room without books is like a body without a soul."', author: '— Marcus Tullius Cicero' },
    { text: '"Reading is to the mind what exercise is to the body."', author: '— Joseph Addison' },
    { text: '"There is no friend as loyal as a book."', author: '— Ernest Hemingway' },
    { text: '"A book must be the axe for the frozen sea within us."', author: '— Franz Kafka' }
  ];

  const AVAILABLE_INTERESTS = global.HelixCatalog.SUPPORTED_GENRES;

  const App = {
    masterBooks: [],
    dynamicSearchCache: [],
    customBooks: [],
    currentUser: 'Guest Reader',
    state: global.HelixStorage.createEmptyUserState(),
    currentPage: 'home',

    // Search & Filter state
    activeSearchQuery: '',
    activeSearchField: 'all',
    activeSearchGenre: 'All',
    activeSearchLanguage: 'All',
    activeSearchAvailability: 'All',
    activeSearchProvider: 'All',
    activeSearchYearRange: 'All',
    activeSearchCountry: 'All',
    activeSearchSort: 'relevance',
    browsePageNum: 1,
    browsePageSize: 24,
    browseRenderLimit: 36,
    browseChunkSize: 24,
    globalSearchPage: 1,
    hasMoreGlobalPages: true,
    activeLibTab: 'overview',
    _bootPreloadStarted: false,
    _prefetchInFlight: false,
    _prefetchTimer: null,
    _renderedBrowseViewSig: '',
    _browseChunkHtml: new Map(),
    _browseChunkObserver: null,
    _browseScrollBound: false,
    _browseScrollTimer: null,

    // Carousel & timers
    slideIdx: 0,
    slideTimer: null,
    featuredBooks: [],
    activeMood: 'reflective',
    editorialSelectionIdx: new Date().getDate() % 3,
    quoteIdx: 0,
    searchTimer: null,
    searchAbort: null,
    lastGlobalQuery: '',
    isGlobalSearching: false
  };

  App.getAllBooks = function () {
    return [...App.masterBooks, ...App.customBooks, ...App.dynamicSearchCache];
  };

  App.findBookById = function (bookId) {
    return App.getAllBooks().find((b) => b.id === bookId) || null;
  };

  App.saveCurrentState = function (skipCloudSync = false) {
    global.HelixStorage.saveLocalState(App.currentUser, App.state);
    App.updateSidebarCounts();
    clearTimeout(App._cloudSyncTimer);
    if (skipCloudSync) return;
    App._cloudSyncTimer = setTimeout(() => {
      if (global.HelixFirebase && global.HelixFirebase.getStatus().signedIn) {
        global.HelixFirebase.syncUserStateToCloud(App.state);
      }
    }, 1800);
  };

  App.loadUserSession = function (username) {
    clearTimeout(App._cloudSyncTimer);
    App.currentUser = username || 'Guest Reader';
    App.state = global.HelixStorage.loadLocalState(App.currentUser);
    App.applyTheme(App.state.theme || 'ivory', false);
    App.updateNavProfile();
    if (global.HelixDevTools && typeof global.HelixDevTools.syncDevNavVisibility === 'function') {
      global.HelixDevTools.syncDevNavVisibility();
    }
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'System', 'SESSION_SWITCH', 'Reader profile workspace synced');
    }
    App.updateSidebarCounts();
  };

  App.showNotification = function (msg) {
    const toast = document.getElementById('toast-notify');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(App._toastTimer);
    App._toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
  };

  App.addXP = function (amount) {
    App.state.xp = (App.state.xp || 0) + amount;
    App.saveCurrentState();
    App.updateNavProfile();
  };

  App.checkBadgesUnlock = function () {
    const unlocks = [];
    const hasQuiz = Object.keys(localStorage).some(
      (k) => k.startsWith('helix_v2_quiz_') && localStorage.getItem(k) === 'true'
    );
    if (hasQuiz) unlocks.push('b1');
    if (App.state.xp >= 300) unlocks.push('b2');
    if (App.state.completed.length >= 1) unlocks.push('b3');
    if (App.state.vocab.length >= 5) unlocks.push('b4');
    if (App.state.highlights.length >= 3) unlocks.push('b5');
    if (App.state.xp >= 1000) unlocks.push('b6');

    unlocks.forEach((id) => {
      if (!App.state.badges.includes(id)) {
        App.state.badges.push(id);
        const badge = ALL_BADGES.find((b) => b.id === id);
        if (badge) App.showNotification(`Achievement Unlocked: ${badge.title}`);
      }
    });
    App.saveCurrentState();
  };

  // ── Theme Management (Warm Ivory Light / Deep Charcoal Dark / Sepia) ──
  App.applyTheme = function (themeName, persist = true) {
    THEME_CLASSES.forEach((t) => document.body.classList.remove(`${t}-theme`));
    const normalized = themeName === 'dark' ? 'charcoal' : (themeName === 'light' || themeName === 'old-money' ? 'ivory' : themeName);
    const chosen = ['ivory', 'charcoal', 'sepia'].includes(normalized) ? normalized : 'ivory';
    App.state.theme = chosen;
    document.body.classList.add(`${chosen}-theme`);
    if (persist) App.saveCurrentState();

    const modeBtn = document.getElementById('quick-theme-btn');
    if (modeBtn) {
      modeBtn.textContent = chosen === 'charcoal' ? '☀️' : '🌙';
      modeBtn.title = chosen === 'charcoal' ? 'Switch to Warm Ivory (Light)' : 'Switch to Deep Charcoal (Dark)';
    }
    if (App.currentPage === 'settings') App.renderSettingsPage();
  };

  App.toggleLightDark = function () {
    App.applyTheme(App.state.theme === 'charcoal' ? 'ivory' : 'charcoal');
  };

  App.updateNavProfile = function () {
    const user = App.currentUser || 'Guest Reader';
    const av = document.getElementById('header-avatar');
    const name = document.getElementById('header-username');
    const dropName = document.getElementById('profile-name');
    const dropXp = document.getElementById('profile-xp');
    const dropProvider = document.getElementById('profile-provider');
    const fbStatus = global.HelixFirebase && typeof global.HelixFirebase.getStatus === 'function'
      ? global.HelixFirebase.getStatus()
      : null;
    const isSignedIn = Boolean(fbStatus && fbStatus.signedIn && !fbStatus.isAnonymous) || (user && user !== 'Guest Reader');
    const safePhoto = fbStatus && fbStatus.signedIn && fbStatus.photoURL
      ? sanitizeUrl(fbStatus.photoURL)
      : '';
    if (av) {
      const initial = user.charAt(0).toUpperCase();
      if (safePhoto) {
        av.innerHTML = `<img src="${escapeHtml(safePhoto)}" alt="${escapeHtml(user)} avatar" onerror="this.parentElement.textContent=this.dataset.initial" data-initial="${escapeHtml(initial)}" />`;
      } else {
        av.textContent = initial;
      }
    }
    if (name) name.textContent = user;
    if (dropName) dropName.textContent = user;
    if (dropXp) dropXp.textContent = `${App.state.xp || 0} XP`;
    if (dropProvider && global.HelixAuth && typeof global.HelixAuth.getActiveProviderLabel === 'function') {
      dropProvider.textContent = global.HelixAuth.getActiveProviderLabel();
    }

    const actionsEl = document.getElementById('profile-dropdown-actions');
    if (actionsEl) {
      if (isSignedIn) {
        actionsEl.innerHTML = `
          <button class="dropdown-action-btn" onclick="HelixApp.openMyProfile()">My Profile</button>
          <button class="dropdown-action-btn" onclick="HelixApp.navigate('library'); HelixApp.closeProfileDropdown();">My Library</button>
          <button class="dropdown-action-btn" onclick="HelixApp.navigate('activity'); HelixApp.closeProfileDropdown();">Reading Activity</button>
          <button class="dropdown-action-btn" onclick="HelixApp.navigate('settings'); HelixApp.closeProfileDropdown();">Settings</button>
          <button class="dropdown-action-btn danger" onclick="HelixAuth.logoutUser(); HelixApp.closeProfileDropdown();">Sign Out</button>
        `;
      } else {
        actionsEl.innerHTML = `
          <button class="dropdown-action-btn" id="dropdown-auth-btn" onclick="HelixApp.navigate('auth'); HelixAuth.switchAuthTab('login'); HelixApp.closeProfileDropdown();">Sign In</button>
          <button class="dropdown-action-btn" onclick="HelixApp.navigate('auth'); HelixAuth.switchAuthTab('register'); HelixApp.closeProfileDropdown();">Create Account</button>
          <button class="dropdown-action-btn" onclick="HelixApp.navigate('library'); HelixApp.closeProfileDropdown();">My Library</button>
          <button class="dropdown-action-btn" onclick="HelixApp.navigate('activity'); HelixApp.closeProfileDropdown();">Reading Activity</button>
          <button class="dropdown-action-btn" onclick="HelixApp.navigate('settings'); HelixApp.closeProfileDropdown();">Settings</button>
        `;
      }
    }
  };

  App.updateSidebarCounts = function () {
    const set = (id, count) => {
      const el = document.getElementById(id);
      if (el) el.textContent = count;
    };
    const libIds = new Set([...(App.state.libraryBooks || []), ...(App.state.reading || []), ...App.customBooks.map((b) => b.id)]);
    set('sb-count-library', libIds.size);
    set('sb-count-continue', (App.state.reading || []).length);
    set('sb-count-favorites', (App.state.favorites || []).length);
    set('sb-count-collections', (App.state.collections || []).length);
  };

  App.toggleProfileDropdown = function (e) {
    if (e) e.stopPropagation();
    const dd = document.getElementById('profile-dropdown');
    if (dd) dd.classList.toggle('show');
  };

  App.closeProfileDropdown = function () {
    const dd = document.getElementById('profile-dropdown');
    if (dd) dd.classList.remove('show');
  };

  App.openMyProfile = function () {
    App.closeProfileDropdown();
    App.navigate('settings');
    setTimeout(() => {
      const card = document.getElementById('settings-account-card');
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.style.borderColor = 'var(--accent2)';
        setTimeout(() => { card.style.borderColor = ''; }, 1600);
      }
    }, 90);
  };

  const HASH_ROUTES = new Set([
    'home', 'discover', 'universe', 'browse', 'library', 'continue',
    'favorites', 'collections', 'activity', 'wrapped', 'passport', 'importer', 'vault', 'rooms', 'tools', 'settings', 'developer', 'auth'
  ]);

  // ── Navigation Router ──
  App.navigate = function (pageId, skipHashUpdate = false) {
    if (pageId !== 'browse') clearTimeout(App.searchTimer);
    App.currentPage = pageId;
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'Navigation', 'PAGE_NAV', `Navigated to ${pageId}`);
    }
    if (!skipHashUpdate && HASH_ROUTES.has(pageId)) {
      const targetHash = `#${pageId}`;
      if (window.location.hash !== targetHash && window.history && window.history.replaceState) {
        try { window.history.replaceState(null, '', targetHash); } catch (_) {}
      }
    }
    const isFullScreen = pageId === 'auth' || pageId === 'reader';
    const sidebar = document.getElementById('app-sidebar');
    const header = document.getElementById('top-header');
    if (sidebar) sidebar.style.display = isFullScreen ? 'none' : '';
    if (header) header.style.display = isFullScreen ? 'none' : '';
    document.body.classList.toggle('in-reader', pageId === 'reader');

    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    document.querySelectorAll('.sidebar-item, .mobile-nav-item').forEach((el) => el.classList.remove('active'));

    const target = document.getElementById(`${pageId}-page`);
    if (target) target.classList.add('active');

    const sbItem = document.getElementById(`sb-${pageId}`);
    if (sbItem) sbItem.classList.add('active');
    const mbItem = document.getElementById(`mb-${pageId}`);
    if (mbItem) mbItem.classList.add('active');

    App.closeMobileMoreSheet();

    if (pageId === 'home') App.renderHomePage();
    if (pageId === 'discover') App.renderDiscoverPage();
    if (pageId === 'universe') App.renderUniversePage();
    if (pageId === 'browse') App.renderBrowsePage();
    if (pageId === 'library') App.renderLibraryPage();
    if (pageId === 'continue') App.renderContinuePage();
    if (pageId === 'favorites') App.renderFavoritesPage();
    if (pageId === 'collections') App.renderCollectionsPage();
    if (pageId === 'activity') App.renderActivityPage();
    if (pageId === 'wrapped' && global.HelixWrapped) global.HelixWrapped.render();
    if (pageId === 'passport' && global.HelixPassport) global.HelixPassport.render();
    if (pageId === 'vault' && global.HelixVault) global.HelixVault.render();
    if (pageId === 'rooms' && global.HelixReadingRooms) global.HelixReadingRooms.openPage();
    if (pageId === 'settings') App.renderSettingsPage();
    if (pageId === 'auth' && global.HelixAuth && typeof global.HelixAuth.renderAuthConnectivityStatus === 'function') {
      global.HelixAuth.renderAuthConnectivityStatus();
    }
    if (pageId === 'developer' && global.HelixDevTools) global.HelixDevTools.renderDeveloperPage();

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  App.showReaderView = function (bookId) {
    App.navigate('reader', true);
    if (bookId && window.history && window.history.replaceState) {
      try { window.history.replaceState(null, '', `#read/${encodeURIComponent(bookId)}`); } catch (_) {}
    }
  };

  App.openMobileMoreSheet = function () {
    const m = document.getElementById('mobile-more-modal');
    if (m) m.classList.add('show');
  };

  App.closeMobileMoreSheet = function () {
    const m = document.getElementById('mobile-more-modal');
    if (m) m.classList.remove('show');
  };

  App.renderEmptyStateCard = function (eyebrow, title, message, imgSrc, actionHtml = '') {
    return `
      <div class="editorial-card empty-state-illustrated-card" style="grid-column:1/-1;">
        <img src="${sanitizeUrl(imgSrc) || 'src/assets/images/empty-library-alcove.jpg'}" alt="" class="empty-state-art" loading="lazy" />
        <div class="empty-state-copy">
          <div class="home-chapter-eyebrow">${escapeHtml(eyebrow)}</div>
          <h3 class="section-heading" style="margin-bottom:0.35rem;">${escapeHtml(title)}</h3>
          <p style="font-size:0.86rem; color:var(--text2); max-width:500px; margin:0 auto;">${escapeHtml(message)}</p>
          ${actionHtml ? `<div style="margin-top:0.85rem;">${actionHtml}</div>` : ''}
        </div>
      </div>
    `;
  };

  // ── Reusable Book Card ──
  App.renderBookCard = function (book, opts = {}) {
    const coverSrc = global.HelixAPI.resolveCoverUrl(book, 'M');
    const needsCoverUpgrade = coverSrc.startsWith('data:image/svg') && !book.isCustom;
    const fallbackBg = global.HelixSecurity.getFallbackCoverSvg(book.title, book.author, book.genre || book.topic);
    const safeId = escapeHtml(book.id);
    const safeTitle = escapeHtml(book.title);
    const safeAuthor = escapeHtml(book.author);
    const safeGenre = escapeHtml(book.genre || book.topic || 'General');
    const safeIsbn = escapeHtml(book.isbn || '');
    const isFav = (App.state.favorites || []).includes(book.id);
    const isSaved = (App.state.wantToRead || []).includes(book.id) || (App.state.libraryBooks || []).includes(book.id);
    const pct = (App.state.progress && App.state.progress[book.id]) || 0;
    const edCount = Array.isArray(book.editions) && book.editions.length > 1 ? book.editions.length : 0;

    const availLabel = global.HelixCatalog.getAvailabilityLabel
      ? global.HelixCatalog.getAvailabilityLabel(book)
      : 'Preview Available';
    const isFullBadge = book.isCustom || book.availabilityStatus === 'full_text' || book.availabilityStatus === 'open_access' || book.fullTextAvailable;
    const statusLabel = availLabel;
    const statusCls = isFullBadge ? 'status-tag' : 'status-tag preview';

    return `
      <article class="book-card" role="button" tabindex="0" aria-label="${safeTitle} by ${safeAuthor}" data-book-id="${safeId}"
        onclick="HelixApp.openBookDetails(this.dataset.bookId)"
        onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault(); HelixApp.openBookDetails(this.dataset.bookId);}">
        <div class="book-cover-box" style="background-image:url('${fallbackBg}'); background-size:cover; background-position:center;">
          <button type="button" class="book-fav-btn ${isFav ? 'is-fav' : ''}" data-book-id="${safeId}"
            aria-label="${isFav ? 'Remove from Favorites' : 'Add to Favorites'}"
            onclick="event.stopPropagation(); HelixApp.toggleFavorite(this.dataset.bookId, true)">
            ${isFav ? '♥' : '♡'}
          </button>
          <button type="button" class="book-quick-btn" data-book-id="${safeId}"
            aria-label="Quick preview ${safeTitle}"
            onclick="event.stopPropagation(); HelixApp.openQuickPreview(this.dataset.bookId);">
            Quick Preview
          </button>
          <img
            src="${coverSrc}"
            alt="Cover of ${safeTitle}"
            width="180"
            height="270"
            loading="lazy"
            decoding="async"
            class="book-cover-img"
            data-book-id="${safeId}"
            data-isbn="${safeIsbn}"
            data-title="${safeTitle}"
            data-author="${safeAuthor}"
            data-topic="${safeGenre}"
            data-pd="${book.public_domain ? 'true' : 'false'}"
            data-size="M"
            data-needs-cover="${needsCoverUpgrade ? 'true' : 'false'}"
            onload="HelixAPI.onCoverLoad(this)"
            onerror="HelixAPI.onCoverError(this)"
          />
        </div>
        <div class="book-card-body">
          <div class="book-card-title" title="${safeTitle}">${safeTitle}</div>
          <div class="book-card-author" title="${safeAuthor}">${safeAuthor}</div>
          ${pct > 0 ? `<div class="progress-row"><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div><span class="progress-pct-lbl">${pct}%</span></div>` : ''}
          <div class="book-card-footer">
            <span class="${statusCls}">${escapeHtml(statusLabel)}</span>
            <span class="genre-tag">${edCount ? `${edCount} ed.` : safeGenre}</span>
          </div>
          ${opts.showSave ? `<div style="margin-top:0.45rem; display:flex; align-items:center; justify-content:space-between; gap:0.35rem;">
            <button type="button" class="card-save-mini ${isSaved ? 'is-saved' : ''}" data-book-id="${safeId}" onclick="event.stopPropagation(); HelixApp.toggleBrowseSave(this.dataset.bookId);">${isSaved ? '✓ Saved' : '+ Save'}</button>
            <span style="font-size:0.7rem; color:var(--text3); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${safeGenre}</span>
          </div>` : ''}
          ${book._recReason ? `<div class="reason-pill" title="${escapeHtml(book._recReason)}">${escapeHtml(book._recReason)}</div>` : ''}
        </div>
      </article>
    `;
  };

  App.renderBookListRow = function (book) {
    const coverSrc = global.HelixAPI.resolveCoverUrl(book, 'M');
    const needsCoverUpgrade = coverSrc.startsWith('data:image/svg') && !book.isCustom;
    const fallbackBg = global.HelixSecurity.getFallbackCoverSvg(book.title, book.author, book.genre || book.topic);
    const safeId = escapeHtml(book.id);
    const safeTitle = escapeHtml(book.title);
    const safeAuthor = escapeHtml(book.author);
    const safeGenre = escapeHtml(book.genre || book.topic || 'General');
    const isSaved = (App.state.wantToRead || []).includes(book.id) || (App.state.libraryBooks || []).includes(book.id);
    const availLabel = global.HelixCatalog.getAvailabilityLabel ? global.HelixCatalog.getAvailabilityLabel(book) : 'Preview Available';
    const isFull = Boolean(book.isCustom || book.availabilityStatus === 'full_text' || book.fullTextAvailable || (book.public_domain && (book.verifiedComplete || book.bundledChapters || book.gutenberg_id || book.wikisource_title || book.archive_id)));
    const yearStr = book.year ? (book.year < 0 ? `${Math.abs(book.year)} BC` : String(book.year)) : '';
    const eds = Array.isArray(book.editions) && book.editions.length > 1 ? book.editions : [];

    return `
      <article class="book-list-row" data-book-id="${safeId}">
        <div class="book-list-cover" style="background-image:url('${fallbackBg}');" onclick="HelixApp.openBookDetails('${escapeJsAttr(book.id)}')">
          <img src="${coverSrc}" alt="Cover of ${safeTitle}" width="86" height="129" loading="lazy" decoding="async" class="book-cover-img"
            data-book-id="${safeId}" data-isbn="${escapeHtml(book.isbn || '')}" data-title="${safeTitle}" data-author="${safeAuthor}"
            data-topic="${safeGenre}" data-pd="${book.public_domain ? 'true' : 'false'}" data-size="M" data-needs-cover="${needsCoverUpgrade ? 'true' : 'false'}"
            onload="HelixAPI.onCoverLoad(this)" onerror="HelixAPI.onCoverError(this)" />
        </div>
        <div class="book-list-meta">
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.45rem; margin-bottom:0.25rem;">
            <span class="status-tag ${isFull || availLabel === 'Open Access' ? '' : 'preview'}">${escapeHtml(availLabel)}</span>
            <span class="genre-tag">${safeGenre}${yearStr ? ' · ' + escapeHtml(yearStr) : ''}</span>
            <span class="genre-tag">${escapeHtml(book.contentSource || book.source || 'Catalog')}</span>
            ${eds.length > 1 ? `<span class="genre-tag" style="color:var(--accent2);">${eds.length} clustered editions</span>` : ''}
          </div>
          <h3 class="book-list-title" onclick="HelixApp.openBookDetails('${escapeJsAttr(book.id)}')">${safeTitle}</h3>
          <div class="book-list-sub">
            by <button type="button" style="font-weight:700; color:var(--accent); text-decoration:underline;" data-author="${safeAuthor}" onclick="HelixApp.openAuthorProfile(this.dataset.author)">${safeAuthor}</button>
            ${book.publisher ? ' · ' + escapeHtml(book.publisher) : ''}${book.isbn ? ' · ISBN ' + escapeHtml(book.isbn) : ''}${book.language ? ' · ' + escapeHtml(book.language) : ''}
          </div>
          <p class="book-list-desc">${escapeHtml(book.summary || book.description || 'Verified catalog edition ready for inspection.')}</p>
          <div class="book-list-actions">
            ${isFull
              ? `<button type="button" class="btn-primary btn-sm" data-book-id="${safeId}" onclick="HelixReader.openBook(this.dataset.bookId)">Read Now</button>`
              : `<button type="button" class="btn-primary btn-sm" data-book-id="${safeId}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">Open Edition</button>`}
            <button type="button" class="btn-secondary btn-sm" data-book-id="${safeId}" onclick="HelixApp.toggleBrowseSave(this.dataset.bookId)">${isSaved ? '✓ Saved Book' : '+ Save to Library'}</button>
            <button type="button" class="btn-secondary btn-sm" data-book-id="${safeId}" onclick="HelixApp.openQuickPreview(this.dataset.bookId)">Quick Preview</button>
            ${eds.length > 1 ? `
              <select class="edition-inline-select" aria-label="Select edition for ${safeTitle}" data-book-id="${safeId}" onchange="HelixApp.switchSearchEdition(this.dataset.bookId, Number(this.value))">
                ${eds.map((ed, i) => `<option value="${i}">${escapeHtml(ed.contentSource || 'Edition')} · ${escapeHtml(String(ed.year || ''))} ${ed.isbn ? '(ISBN ' + escapeHtml(ed.isbn) + ')' : ''}</option>`).join('')}
              </select>` : ''}
          </div>
        </div>
      </article>
    `;
  };

  App.browseViewMode = 'grid';

  App.setBrowseView = function (mode) {
    App.browseViewMode = mode === 'list' ? 'list' : 'grid';
    const gBtn = document.getElementById('browse-view-grid-btn');
    const lBtn = document.getElementById('browse-view-list-btn');
    if (gBtn) {
      gBtn.classList.toggle('active', App.browseViewMode === 'grid');
      gBtn.setAttribute('aria-pressed', App.browseViewMode === 'grid' ? 'true' : 'false');
    }
    if (lBtn) {
      lBtn.classList.toggle('active', App.browseViewMode === 'list');
      lBtn.setAttribute('aria-pressed', App.browseViewMode === 'list' ? 'true' : 'false');
    }
    App.renderBrowsePage();
  };

  App.toggleBrowseSave = function (bookId) {
    App.toggleWantToRead(bookId);
    if (App.currentPage === 'browse') App.renderBrowsePage();
  };

  App.switchSearchEdition = function (bookId, idx) {
    const book = App.findBookById(bookId);
    if (!book || !Array.isArray(book.editions) || !book.editions[idx]) return;
    const ed = book.editions[idx];
    if (ed.id && App.findBookById(ed.id) && ed.id !== book.id) {
      App.openBookDetails(ed.id);
      return;
    }
    book.editionId = ed.editionId || book.editionId;
    book.isbn = ed.isbn || book.isbn;
    book.publisher = ed.publisher || book.publisher;
    book.year = ed.year || book.year;
    book.language = ed.language || book.language;
    book.contentSource = ed.contentSource || book.contentSource;
    book.availabilityStatus = ed.availabilityStatus || book.availabilityStatus;
    if (ed.coverUrl) book.coverUrl = ed.coverUrl;
    App.showNotification(`Switched edition to ${ed.contentSource || 'selected edition'}.`);
    App.openBookDetails(book.id);
  };

  App.observeLazyCardCovers = function () {
    if (!global.HelixCoverResolver || typeof IntersectionObserver === 'undefined') return;
    const targets = document.querySelectorAll('img.book-cover-img[data-needs-cover="true"]');
    if (!targets.length) return;
    if (!App._cardCoverObserver) {
      App._cardCoverObserver = new IntersectionObserver((entries, obs) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const img = entry.target;
          obs.unobserve(img);
          if (img.dataset.needsCover !== 'true') return;
          img.dataset.needsCover = 'resolving';
          const bookStub = App.findBookById(img.dataset.bookId) || {
            id: img.dataset.bookId,
            isbn: img.dataset.isbn || '',
            title: img.dataset.title || '',
            author: img.dataset.author || '',
            genre: img.dataset.topic || 'General',
            public_domain: img.dataset.pd === 'true'
          };
          global.HelixCoverResolver.resolveBookCoverAsync(bookStub, img.dataset.size || 'M').then((desc) => {
            if (desc && desc.url && !desc.url.startsWith('data:image/svg')) {
              img.src = desc.url;
              img.classList.add('loaded');
            }
          }).catch(() => {});
        });
      }, { rootMargin: '180px' });
    }
    targets.forEach((img) => App._cardCoverObserver.observe(img));
  };

  App.renderSkeletonGrid = function (count = 8) {
    return Array.from({ length: count })
      .map(
        () => `
      <div class="skeleton-card" aria-hidden="true">
        <div class="skeleton-cover"></div>
        <div class="skeleton-line" style="width:78%;"></div>
        <div class="skeleton-line" style="width:52%;"></div>
      </div>`
      )
      .join('');
  };

  App.scrollShelf = function (shelfId, dir) {
    const el = document.getElementById(shelfId);
    if (el) el.scrollBy({ left: dir * 560, behavior: 'smooth' });
  };

  // ── Helper: Real Explainable Recommendations (Interests, Genres, Authors, Languages, Local History) ──
  App.getRecommendedBooks = function () {
    const all = [...App.masterBooks, ...App.customBooks];
    const readOrFavIds = new Set([...(App.state.reading || []), ...(App.state.favorites || []), ...(App.state.completed || [])]);
    const interestSet = new Set(App.state.interests || []);
    const historyGenreSource = new Map();
    const historyAuthors = new Set();
    const langCounts = {};

    for (const id of readOrFavIds) {
      const b = App.findBookById(id);
      if (b && b.topic && !historyGenreSource.has(b.topic)) {
        historyGenreSource.set(b.topic, b.title);
      }
      if (b && b.author) historyAuthors.add(b.author.toLowerCase());
      if (b && b.language) {
        const lang = String(b.language).toLowerCase();
        langCounts[lang] = (langCounts[lang] || 0) + 1;
      }
    }
    const topLanguages = new Set(Object.entries(langCounts).sort((a, b) => b[1] - a[1]).slice(0, 2).map((e) => e[0]));

    const candidates = all.filter((b) => !readOrFavIds.has(b.id));
    const scored = candidates.map((b) => {
      let score = 0;
      const reasons = [];
      if (historyAuthors.has((b.author || '').toLowerCase())) {
        score += 4;
        reasons.push(`More by ${b.author}`);
      }
      if (historyGenreSource.has(b.topic)) {
        score += 3;
        reasons.push(`Because you read ${historyGenreSource.get(b.topic).slice(0, 22)}`);
      }
      if (interestSet.has(b.topic)) {
        score += 2;
        if (!reasons.length) reasons.push(`Matches ${b.topic} interest`);
      }
      const bLang = String(b.language || '').toLowerCase();
      if (bLang && topLanguages.has(bLang)) {
        score += 1;
        if (!reasons.length) reasons.push(`Matches preferred language (${b.language})`);
      }
      if (b.public_domain) {
        score += 1;
        if (!reasons.length) reasons.push('Public-domain full text');
      }
      return { book: { ...b, _recReason: reasons[0] || 'Curated catalog highlight' }, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 12).map((s) => s.book);
  };

  App.toggleInterest = function (topic) {
    if (!App.state.interests) App.state.interests = [];
    const idx = App.state.interests.indexOf(topic);
    if (idx > -1) App.state.interests.splice(idx, 1);
    else App.state.interests.push(topic);
    App.saveCurrentState();
    App.renderHomePage();
  };

  App.updateReadingGoal = function (delta) {
    const cur = App.state.readingGoal || 12;
    App.state.readingGoal = Math.max(1, Math.min(200, cur + delta));
    App.saveCurrentState();
    if (App.currentPage === 'home') App.renderHomePage();
    if (App.currentPage === 'activity') App.renderActivityPage();
  };

  App.openGlobalSearch = function () {
    App.navigate('browse');
    setTimeout(() => {
      const inp = document.getElementById('browse-search-input');
      if (inp) inp.focus();
    }, 60);
  };

  // ── HOME PAGE (All Editorial Sections + Global Search Launch) ──
  const DAILY_INSPIRATIONS = [
    { quote: 'One must still have chaos in oneself to be able to give birth to a dancing star.', author: 'Friedrich Nietzsche', source: 'Thus Spoke Zarathustra' },
    { quote: 'I am not afraid of storms, for I am learning how to sail my ship.', author: 'Louisa May Alcott', source: 'Little Women' },
    { quote: 'I cannot live without books.', author: 'Thomas Jefferson', source: 'Letter to John Adams, 1815' },
    { quote: 'Waste no more time arguing about what a good man should be. Be one.', author: 'Marcus Aurelius', source: 'Meditations' },
    { quote: 'Beware; for I am fearless, and therefore powerful.', author: 'Mary Shelley', source: 'Frankenstein' },
    { quote: 'I declare after all there is no enjoyment like reading!', author: 'Jane Austen', source: 'Pride and Prejudice' }
  ];

  const HOME_MOOD_DEFS = [
    { id: 'reflective', label: 'Philosophical & Reflective', desc: 'Quiet meditations on ethics, solitude, and clarity', genres: ['Philosophy', 'Biography', 'Education'] },
    { id: 'gothic', label: 'Gothic & Atmospheric', desc: 'Candlelit mystery, psychological tension, and suspense', genres: ['Horror', 'Mystery'] },
    { id: 'voyage', label: 'Voyages & Epic Worlds', desc: 'High seas, classical odysseys, and frontier expeditions', genres: ['Adventure', 'World Literature', 'History'] },
    { id: 'romance', label: 'Wit & Romance', desc: 'Timeless social observation, irony, and human devotion', genres: ['Fiction', 'Romance', "Children's Literature"] },
    { id: 'scientific', label: 'Scientific Wonder', desc: 'Foundational discoveries across astronomy, biology, and physics', genres: ['Science', 'Technology', 'Economics'] },
    { id: 'poetic', label: 'Poetic & Dramatic', desc: 'Verse, stage drama, and luminous lyric prose', genres: ['Poetry', 'Psychology'] }
  ];

  const EDITORIAL_FOLIOS = [
    {
      tag: 'Curated Folio I',
      title: 'The Quiet Architecture of Stoic & Inner Life',
      note: ' Timeless pocket volumes on self-command, natural solitude, and civic thought — each complete and ready for studio reading.',
      matcher: (b) => ['Philosophy', 'Psychology', 'Education'].includes(b.genre || b.topic),
      browseGenre: 'Philosophy'
    },
    {
      tag: 'Curated Folio II',
      title: 'World Literature Across Continents & Centuries',
      note: 'Verified public-domain translations spanning East Asia, Continental Europe, and the Americas — preserved with translator credits.',
      matcher: (b) => b.topic === 'World Literature' || (b.continent && b.continent !== 'Europe' && b.continent !== 'North America') || ['Poetry', 'Drama'].includes(b.genre || b.topic),
      browseGenre: 'World Literature'
    },
    {
      tag: 'Curated Folio III',
      title: 'The Nineteenth-Century Literary Cabinet',
      note: 'Gothic masterworks, industrial-era social portraits, and founding adventures from the golden age of print.',
      matcher: (b) => b.year >= 1800 && b.year <= 1899 && b.public_domain,
      browseGenre: 'Fiction'
    }
  ];

  App.setHomeMood = function (moodId) {
    App.activeMood = moodId || 'reflective';
    const shelf = document.getElementById('home-mood-shelf');
    const descEl = document.getElementById('home-mood-desc');
    document.querySelectorAll('.home-mood-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mood === App.activeMood);
    });
    const moodDef = HOME_MOOD_DEFS.find((m) => m.id === App.activeMood) || HOME_MOOD_DEFS[0];
    if (descEl) descEl.textContent = moodDef.desc;
    if (shelf) {
      const allBooks = [...App.masterBooks, ...App.customBooks];
      const matches = allBooks.filter((b) => moodDef.genres.includes(b.genre || b.topic)).slice(0, 10);
      shelf.innerHTML = matches.map(App.renderBookCard).join('');
      App.observeLazyCardCovers();
    }
  };

  App.cycleEditorialSelection = function (dir = 1) {
    App.editorialSelectionIdx = ((App.editorialSelectionIdx + dir) % EDITORIAL_FOLIOS.length + EDITORIAL_FOLIOS.length) % EDITORIAL_FOLIOS.length;
    const host = document.getElementById('home-rotating-folio');
    if (!host) return;
    const allBooks = [...App.masterBooks, ...App.customBooks];
    const folio = EDITORIAL_FOLIOS[App.editorialSelectionIdx];
    const picks = allBooks.filter(folio.matcher).slice(0, 6);
    host.innerHTML = `
      <div>
        <div class="welcome-eyebrow">${escapeHtml(folio.tag)} · Curated Reading Collection</div>
        <h3 class="section-heading" style="margin-top:0.2rem;">${escapeHtml(folio.title)}</h3>
        <p style="font-size:0.86rem; color:var(--text2); line-height:1.65; margin:0.65rem 0 1.15rem;">${escapeHtml(folio.note)}</p>
        <div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center;">
          <button class="btn-primary btn-sm" onclick="HelixApp.browseByGenre('${escapeHtml(folio.browseGenre)}')">Explore Collection →</button>
          <button class="btn-secondary btn-sm" onclick="HelixApp.saveEditorialCollection(${App.editorialSelectionIdx})">+ Save Collection</button>
          <button class="shelf-nav-btn" aria-label="Previous editorial selection" onclick="HelixApp.cycleEditorialSelection(-1)">‹</button>
          <button class="shelf-nav-btn" aria-label="Next editorial selection" onclick="HelixApp.cycleEditorialSelection(1)">›</button>
        </div>
      </div>
      <div class="shelf-row" style="margin:0;">${picks.map(App.renderBookCard).join('')}</div>
    `;
    App.observeLazyCardCovers();
  };

  App.saveEditorialCollection = function (folioIdx) {
    const folio = EDITORIAL_FOLIOS[folioIdx] || EDITORIAL_FOLIOS[0];
    if (!folio) return;
    const allBooks = [...App.masterBooks, ...App.customBooks];
    const ids = allBooks.filter(folio.matcher).slice(0, 6).map((b) => b.id);
    if (!App.state.collections) App.state.collections = [];
    let target = App.state.collections.find((c) => c.name === folio.title);
    if (!target) {
      target = { id: 'col_' + Date.now(), name: folio.title, books: ids };
      App.state.collections.unshift(target);
      App.showNotification(`Saved collection "${folio.title}" to My Collections.`);
    } else {
      target.books = Array.from(new Set([...(target.books || []), ...ids]));
      App.showNotification(`Updated collection "${folio.title}".`);
    }
    App.saveCurrentState();
    App.updateSidebarCounts();
  };

  App.openQuickPreview = async function (bookId) {
    const modal = document.getElementById('quick-preview-modal');
    const body = document.getElementById('quick-preview-body');
    const book = App.findBookById(bookId);
    if (!modal || !body || !book) return;

    const cover = global.HelixAPI.resolveCoverUrl(book, 'L');
    const fallbackBg = global.HelixSecurity.getFallbackCoverSvg(book.title, book.author, book.genre || book.topic);
    const avail = global.HelixCatalog.getAvailabilityLabel ? global.HelixCatalog.getAvailabilityLabel(book) : 'Preview Available';
    const isFull = Boolean(book.isCustom || book.availabilityStatus === 'full_text' || (book.public_domain && (book.verifiedComplete || book.bundledChapters || book.gutenberg_id || book.wikisource_title || book.archive_id)));

    body.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
        <span class="welcome-eyebrow" style="margin:0;">Quick Edition Preview</span>
        <button type="button" onclick="HelixApp.closeQuickPreview()" aria-label="Close quick preview">✕</button>
      </div>
      <div class="quick-preview-grid">
        <div class="quick-preview-cover" style="background-image:url('${fallbackBg}'); background-size:cover; background-position:center; overflow:hidden;">
          <img src="${cover}" alt="${escapeHtml(book.title)}" style="width:100%; height:100%; object-fit:cover; display:block;" onload="this.style.opacity=1" onerror="HelixAPI.onCoverError(this)" data-book-id="${escapeHtml(book.id)}" data-title="${escapeHtml(book.title)}" data-author="${escapeHtml(book.author)}" data-topic="${escapeHtml(book.topic)}" data-size="L" />
        </div>
        <div style="min-width:0; text-align:left;">
          <span class="status-tag ${isFull ? '' : 'preview'}" style="margin-bottom:0.45rem; display:inline-block;">${escapeHtml(avail)} · ${escapeHtml(book.genre || book.topic)}</span>
          <h3 id="qp-modal-title" style="font-family:var(--heading-font); font-size:1.65rem; font-weight:700; line-height:1.15;">${escapeHtml(book.title)}</h3>
          <div style="font-size:0.86rem; color:var(--text2); margin-top:0.2rem;">by ${escapeHtml(book.author)}${book.year ? ' · ' + (book.year < 0 ? Math.abs(book.year) + ' BC' : book.year) : ''}${book.language ? ' · ' + escapeHtml(book.language) : ''}</div>
          <p style="font-size:0.84rem; color:var(--text2); margin-top:0.65rem; line-height:1.6;">${escapeHtml(book.summary || book.description || '')}</p>
          <div class="quick-preview-excerpt" id="qp-excerpt-box">Loading verified opening passage...</div>
          <div style="display:flex; gap:0.6rem; flex-wrap:wrap; margin-top:1rem;">
            ${isFull
              ? `<button class="btn-primary btn-sm" onclick="HelixApp.closeQuickPreview(); HelixReader.openBook('${escapeJsAttr(book.id)}');">Read Full Book</button>`
              : `<button class="btn-primary btn-sm" onclick="HelixApp.closeQuickPreview(); HelixReader.openBook('${escapeJsAttr(book.id)}');">Open Overview</button>`}
            <button class="btn-secondary btn-sm" onclick="HelixApp.closeQuickPreview(); HelixApp.openBookDetails('${escapeJsAttr(book.id)}');">Full Edition Details</button>
          </div>
        </div>
      </div>
    `;
    modal.classList.add('show');

    const exBox = document.getElementById('qp-excerpt-box');
    try {
      const payload = await global.HelixAPI.fetchLegalFullText(book);
      if (!exBox) return;
      if (payload && Array.isArray(payload.chapters) && payload.chapters.length > 0) {
        const idx = payload.chapters.findIndex((c) =>
          !/^(front|opening|preface|contents|title|dedication|illustration)/i.test((c.title || '').trim())
        );
        const targetIdx = idx >= 0 ? idx : 0;
        const ch = await global.HelixAPI.ensureChapterLoaded(payload.chapters[targetIdx]);
        const paras = (ch && Array.isArray(ch.paragraphs) ? ch.paragraphs : [])
          .filter((p) => p && !p.startsWith('[Illustration') && !/chiswick|charing cross|george allen|preface by/i.test(p) && p.length > 45)
          .slice(0, 2);
        if (paras.length > 0) {
          exBox.innerHTML = `<div style="font-size:0.7rem; font-weight:700; text-transform:uppercase; letter-spacing:0.7px; color:var(--accent2); margin-bottom:0.35rem;">${escapeHtml(ch.title || 'Chapter I')}</div>` +
            paras.map((p) => `<p style="margin-bottom:0.55rem;">${escapeHtml(p.replace(/_/g, '').slice(0, 420))}${p.length > 420 ? '…' : ''}</p>`).join('');
          return;
        }
      }
      exBox.textContent = book.excerpt || book.summary || 'Open Edition Details to inspect formats and partner reading options.';
    } catch (_) {
      if (exBox) exBox.textContent = book.excerpt || book.summary || 'Preview unavailable offline.';
    }
  };

  App.closeQuickPreview = function () {
    const modal = document.getElementById('quick-preview-modal');
    if (modal) modal.classList.remove('show');
  };

  App.handleHomeSearchSubmit = function (event) {
    if (event) event.preventDefault();
    const inp = document.getElementById('home-global-search-input');
    const scopeEl = document.getElementById('home-search-scope');
    const feedback = document.getElementById('home-search-feedback');
    const q = (inp?.value || '').trim();
    App.activeSearchField = scopeEl?.value || 'all';
    if (!q) {
      if (feedback) {
        feedback.textContent = 'Enter a title, author, genre, or ISBN — or open Global Search.';
        feedback.style.color = 'var(--accent2)';
      }
      if (inp) inp.focus();
      return;
    }
    if (feedback) {
      feedback.textContent = 'Querying Open Library, Gutendex, Google Books, Wikisource, and local editions...';
      feedback.style.color = 'var(--accent)';
    }
    App.searchQuery(q);
  };

  App.renderHomePage = function () {
    const allBooks = [...App.masterBooks, ...App.customBooks];
    const user = App.currentUser || 'Guest Reader';
    const completedCount = (App.state.completed || []).length;
    const goal = App.state.readingGoal || 12;
    const goalPct = Math.min(100, Math.round((completedCount / goal) * 100));
    const dayInsp = DAILY_INSPIRATIONS[new Date().getDate() % DAILY_INSPIRATIONS.length];
    const recentSearches = (App.state.recentSearches || []).slice(0, 3);

    const hasActiveRead = Boolean((App.state.reading || [])[0] && App.findBookById(App.state.reading[0]));

    // 1. V3 Cinematic Observatory Welcome + Immediate Global Search + Continue/Explore Actions
    const welcomeEl = document.getElementById('home-welcome-target');
    if (welcomeEl) {
      welcomeEl.innerHTML = `
        <div>
          <div class="welcome-eyebrow">Helix Reader · A thousand worlds await · ${escapeHtml(user)}</div>
          <h1 class="v3-hero-headline">Every book is <em>another life.</em></h1>
          <p class="welcome-sub">Curated unabridged volumes, live global open-access registries, personal EPUB &amp; PDF books, and an ivory sanctuary built for deep reading.</p>
          <div class="hero-primary-cta-row">
            <button type="button" class="btn-primary" id="hero-continue-btn" onclick="HelixApp.continueStoryQuick()">${hasActiveRead ? 'Continue Reading' : 'Start Reading Now'}</button>
            <button type="button" class="btn-secondary" id="hero-explore-library-btn" onclick="HelixApp.navigate('discover')">Explore Library</button>
          </div>
        </div>

        <div class="v3-search-deck" role="search" aria-label="Homepage Global Book Search">
          <form class="v3-search-bar-row" onsubmit="HelixApp.handleHomeSearchSubmit(event)">
            <select id="home-search-scope" class="v3-search-scope" aria-label="Homepage search scope">
              <option value="all">All Fields</option>
              <option value="title">Title</option>
              <option value="author">Author</option>
              <option value="isbn">ISBN</option>
              <option value="subject">Subject</option>
            </select>
            <input type="text" id="home-global-search-input" class="welcome-search-input" placeholder="Search title, author, genre, or ISBN..." autocomplete="off"
              oninput="HelixApp.renderSearchSuggestions(this.value, 'home-hero-suggestions')"
              onfocus="HelixApp.renderSearchSuggestions(this.value, 'home-hero-suggestions')" />
            <button type="submit" class="btn-primary btn-sm" style="height:40px; padding:0 1.05rem;">Search</button>
            <div class="search-suggestions-box" id="home-hero-suggestions"></div>
          </form>

          <div class="v3-search-subchips">
            <button type="button" class="filter-chip" onclick="HelixApp.openCommandPalette()">⌘K Quick Palette</button>
            <button type="button" class="filter-chip" onclick="HelixApp.activeSearchAvailability='full_text'; HelixApp.navigate('browse');">Full-Text Classics</button>
            <button type="button" class="filter-chip" onclick="HelixApp.navigate('importer')">Import EPUB / PDF</button>
            ${recentSearches.map((rq) => `<button type="button" class="filter-chip" data-query="${escapeHtml(rq)}" onclick="HelixApp.searchQuery(this.dataset.query)" title="Recent search">↺ ${escapeHtml(rq)}</button>`).join('')}
          </div>
          <div id="home-search-feedback" class="v3-search-feedback" aria-live="polite"></div>
        </div>

        <aside class="v3-epigraph" aria-label="Daily Reading Inspiration">
          <blockquote>“${escapeHtml(dayInsp.quote)}”</blockquote>
          <cite>${escapeHtml(dayInsp.author)} · ${escapeHtml(dayInsp.source)}</cite>
        </aside>
      `;
    }

    // 2. Interactive 3D Floating Hardcover Centerpiece + Collector Plaque
    const featuredPriority = ['RES-FIC-0020', 'RES-HOR-0043', 'RES-PHI-0013', 'RES-ADV-0046', 'RES-PHI-0012', 'RES-MYS-0041'];
    const featured = featuredPriority.map((id) => App.findBookById(id)).filter(Boolean);
    const fallbackFeatured = allBooks.filter((b) => b.public_domain).slice(0, 6);
    App.initFeaturedSlider(featured.length >= 4 ? featured : fallbackFeatured);

    // 3. SECTION 2: CONTINUE YOUR STORY (Compact Horizontal Editorial Desk Strip)
    const topGridEl = document.getElementById('home-top-grid');
    if (topGridEl) {
      const activeId = (App.state.reading && App.state.reading[0]) || null;
      const activeBook = activeId ? App.findBookById(activeId) : null;
      const spotlightFallback = App.findBookById('RES-PHI-0013') || App.findBookById('RES-FIC-0020') || allBooks[0];
      const shownBook = activeBook || spotlightFallback;
      const shownCover = shownBook ? global.HelixAPI.resolveCoverUrl(shownBook, 'M') : '';
      const shownPct = activeBook ? (App.state.progress[activeBook.id] || 0) : 0;
      const shownCh = activeBook ? ((App.state.chapterIndex && App.state.chapterIndex[activeBook.id]) || 0) + 1 : 1;

      const continueHtml = shownBook
        ? `
          <div class="editorial-card continue-story-strip">
            <img src="${shownCover}" alt="${escapeHtml(shownBook.title)}" class="continue-strip-cover" onerror="this.style.visibility='hidden'" />
            <div class="continue-strip-body">
              <div class="welcome-eyebrow" style="margin-bottom:0.2rem;">${activeBook ? 'In Progress · Resume Session' : 'Ready to Begin'}</div>
              <h3 class="continue-strip-title">${escapeHtml(shownBook.title)}</h3>
              <div class="continue-strip-meta">by ${escapeHtml(shownBook.author)} · ${activeBook ? `Chapter ${shownCh} · ${shownPct}% read` : `${shownBook.bundledChapters || 'Complete'} chapters`}</div>
              <div class="progress-track" style="margin:0.55rem 0 0.7rem;"><div class="progress-fill" style="width:${activeBook ? shownPct : 12}%"></div></div>
              <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                <button class="btn-primary btn-sm" onclick="HelixReader.openBook('${escapeJsAttr(shownBook.id)}')">${activeBook ? 'Resume Reading' : 'Open Studio Reader'}</button>
                <button class="btn-secondary btn-sm" onclick="HelixApp.openBookDetails('${escapeJsAttr(shownBook.id)}')">Inspect Volume</button>
              </div>
            </div>
          </div>`
        : '';

      const challengeHtml = `
        <div class="editorial-card challenge-chronicle-strip">
          <div class="challenge-chronicle-top">
            <div>
              <div class="welcome-eyebrow" style="margin:0;">Reading Challenge</div>
              <h3 class="challenge-chronicle-count">${completedCount} <span class="challenge-goal-den">of ${goal} volumes</span></h3>
            </div>
            <div style="display:flex; gap:0.3rem; align-items:center;">
              <button class="shelf-nav-btn" aria-label="Decrease goal" onclick="HelixApp.updateReadingGoal(-1)">−</button>
              <button class="shelf-nav-btn" aria-label="Increase goal" onclick="HelixApp.updateReadingGoal(1)">+</button>
            </div>
          </div>
          <div class="progress-track" style="margin:0.65rem 0 0.5rem;"><div class="progress-fill" style="width:${goalPct}%"></div></div>
          <div class="challenge-chronicle-foot">
            <span>${goalPct}% of annual target</span>
            <span>${(App.state.highlights || []).length} highlights · ${(App.state.vocab || []).length} vocab</span>
          </div>
        </div>`;

      topGridEl.innerHTML = continueHtml + challengeHtml;
    }

    // 4. Explore by Mood + Curated Reading Collections (Rotating Folio)
    const moodHost = document.getElementById('home-editorial-mood-target');
    if (moodHost) {
      moodHost.innerHTML = `
        <section class="shelf-section">
          <div class="section-header" style="flex-wrap:wrap;">
            <div>
              <h2 class="section-heading">Explore by Mood</h2>
              <p id="home-mood-desc" class="v3-section-sub">${escapeHtml((HOME_MOOD_DEFS.find((m) => m.id === App.activeMood) || HOME_MOOD_DEFS[0]).desc)}</p>
            </div>
            <div class="filters-row" style="margin-top:0;">
              ${HOME_MOOD_DEFS.map((m) => `<button class="filter-chip home-mood-chip ${App.activeMood === m.id ? 'active' : ''}" data-mood="${escapeHtml(m.id)}" onclick="HelixApp.setHomeMood(this.dataset.mood)">${escapeHtml(m.label)}</button>`).join('')}
            </div>
          </div>
          <div class="shelf-row" id="home-mood-shelf"></div>
        </section>

        <section class="shelf-section">
          <div class="editorial-folio-grid" id="home-rotating-folio"></div>
        </section>
      `;
      App.setHomeMood(App.activeMood);
      App.cycleEditorialSelection(0);
    }

    // 5. Timeless Masterpieces (Helix Collection Perspective Gallery — visually diverse illustrated works first)
    const classicsEl = document.getElementById('home-shelf-classics');
    if (classicsEl) {
      const showcaseOrder = ['RES-FIC-0020', 'RES-MYS-0041', 'RES-ADV-0046', 'RES-HOR-0043', 'RES-PHI-0013', 'RES-CHI-0048', 'RES-ROM-0044', 'RES-PHI-0012'];
      const orderRank = (id) => {
        const idx = showcaseOrder.indexOf(id);
        return idx === -1 ? 999 : idx;
      };
      const classics = allBooks
        .filter((b) => b.public_domain)
        .sort((a, b) => (orderRank(a.id) - orderRank(b.id)) || ((b.verifiedComplete ? 1 : 0) - (a.verifiedComplete ? 1 : 0)) || ((b.bundledChapters || 0) - (a.bundledChapters || 0)));
      classicsEl.innerHTML = classics.slice(0, 12).map(App.renderBookCard).join('');
    }

    // 6. World Literature & Curated Showcases (#home-showcase-shelves preserves >= 3 .shelf-section)
    const shelvesEl = document.getElementById('home-showcase-shelves');
    if (shelvesEl) {
      const shelfDefs = [
        {
          id: 'world',
          title: 'World Literature',
          genreFilter: 'World Literature',
          matcher: (b) => b.topic === 'World Literature' || (b.continent && b.continent !== 'North America')
        },
        {
          id: 'philosophy',
          title: 'Great Minds & Philosophy',
          genreFilter: 'Philosophy',
          matcher: (b) => ['Philosophy', 'History', 'Biography', 'Politics'].includes(b.genre || b.topic)
        },
        {
          id: 'science',
          title: 'Science & Discovery',
          genreFilter: 'Science',
          matcher: (b) => ['Science', 'Technology', 'Mathematics', 'Physics', 'Astronomy', 'Natural History'].includes(b.genre || b.topic)
        }
      ];
      shelvesEl.innerHTML = shelfDefs.map((shelf) => {
        const books = allBooks.filter(shelf.matcher).slice(0, 10);
        if (!books.length) return '';
        return `
          <section class="shelf-section">
            <div class="section-header">
              <h2 class="section-heading">${escapeHtml(shelf.title)}</h2>
              <button class="section-link" onclick="HelixApp.browseByGenre('${escapeHtml(shelf.genreFilter)}')">See all →</button>
            </div>
            <div class="showcase-row">${books.map(App.renderBookCard).join('')}</div>
          </section>
        `;
      }).join('');
    }

    // 7. Discover Something New (Custom imports first, then latest catalog additions)
    const recentAddedEl = document.getElementById('home-shelf-recent-added');
    if (recentAddedEl) {
      const recentAdded = [...App.customBooks, ...[...App.masterBooks].sort((a, b) => (b.addedOrder || 0) - (a.addedOrder || 0))];
      recentAddedEl.innerHTML = recentAdded.slice(0, 12).map(App.renderBookCard).join('');
    }

    // 8. Hidden Gems (verified complete/lesser-sung catalog treasures beyond main hero spotlight)
    const hiddenGemsEl = document.getElementById('home-shelf-hidden-gems');
    if (hiddenGemsEl) {
      const featuredSet = new Set(featuredPriority);
      const hiddenGems = allBooks.filter((b) =>
        !featuredSet.has(b.id) &&
        (b.continent === 'Asia' || b.continent === 'Africa' || ['Poetry', 'Psychology', 'Education', 'World Literature', 'Economics'].includes(b.genre || b.topic) || b.year < 1850)
      );
      hiddenGemsEl.innerHTML = (hiddenGems.length ? hiddenGems : allBooks.filter((b) => !featuredSet.has(b.id))).slice(0, 10).map(App.renderBookCard).join('');
    }

    // 9. Short Reads (< 220 pages)
    const shortReadsEl = document.getElementById('home-shelf-short-reads');
    if (shortReadsEl) {
      const shortList = allBooks
        .filter((b) => Number(b.pages || 240) < 220)
        .sort((a, b) => ((b.verifiedComplete ? 1 : 0) - (a.verifiedComplete ? 1 : 0)) || ((a.pages || 200) - (b.pages || 200)));
      shortReadsEl.innerHTML = (shortList.length ? shortList : allBooks.slice(-10)).slice(0, 10).map(App.renderBookCard).join('');
    }

    // 10. Academic & Educational Books
    const academicEl = document.getElementById('home-shelf-academic');
    if (academicEl) {
      const academicList = allBooks.filter((b) => ['Science', 'Philosophy', 'History', 'Economics', 'Psychology', 'Education', 'Technology'].includes(b.genre || b.topic));
      academicEl.innerHTML = academicList.slice(0, 12).map(App.renderBookCard).join('');
    }

    // 11. Recommended Based on Interests & Local History
    const recEl = document.getElementById('home-shelf-recommended');
    const recInterestsEl = document.getElementById('home-interests-pills');
    if (recInterestsEl) {
      recInterestsEl.innerHTML = AVAILABLE_INTERESTS.slice(0, 7)
        .map((t) => {
          const active = (App.state.interests || []).includes(t);
          return `<button class="filter-chip ${active ? 'active' : ''}" onclick="HelixApp.toggleInterest('${t}')">${t}</button>`;
        })
        .join('');
    }
    if (recEl) {
      recEl.innerHTML = App.getRecommendedBooks().map(App.renderBookCard).join('');
    }

    // 12. SECTION 3: ENTER ANOTHER WORLD (8 Picture-Based Literary Genre Portals)
    const genreCounts = {};
    global.HelixCatalog.SUPPORTED_GENRES.forEach((g) => (genreCounts[g] = 0));
    allBooks.forEach((b) => {
      const g = b.genre || b.topic || 'Fiction';
      genreCounts[g] = (genreCounts[g] || 0) + 1;
    });
    const portalDefs = [
      { id: 'Fantasy', image: 'src/assets/images/genre-fantasy.jpg', sub: 'Mythic kingdoms, dreamscapes & folklore', countFn: () => allBooks.filter((b) => ['Fantasy', "Children's Literature"].includes(b.genre || b.topic) || /alice|wonderland|odyssey|myth|fantasy|wizard/i.test(`${b.title} ${b.summary}`)).length },
      { id: 'Mystery', image: 'src/assets/images/genre-mystery.jpg', sub: 'Gaslight alleys, cipher trails & Victorian detectives', countFn: () => genreCounts['Mystery'] || 0 },
      { id: 'Romance', image: 'src/assets/images/genre-romance.jpg', sub: 'Classic courtship, wit & impassioned letters', countFn: () => genreCounts['Romance'] || 0 },
      { id: 'Science Fiction', image: 'src/assets/images/genre-scifi.jpg', sub: 'Speculative futures, time voyages & cosmic wonder', countFn: () => allBooks.filter((b) => /time machine|war of the worlds|frankenstein|flatland|science fiction/i.test(`${b.title} ${b.summary}`)).length },
      { id: 'History', image: 'src/assets/images/genre-history.jpg', sub: 'Empires, revolutions & enduring chronicles', countFn: () => genreCounts['History'] || 0 },
      { id: 'Horror', image: 'src/assets/images/genre-horror.jpg', sub: 'Gothic castles, spectral ruins & uncanny dread', countFn: () => genreCounts['Horror'] || 0 },
      { id: 'Philosophy', image: 'src/assets/images/genre-philosophy.jpg', sub: 'Stoic clarity, ethics & first principles', countFn: () => genreCounts['Philosophy'] || 0 },
      { id: 'Adventure', image: 'src/assets/images/genre-adventure.jpg', sub: 'Uncharted peaks, high seas & perilous quests', countFn: () => genreCounts['Adventure'] || 0 }
    ];
    const genreEl = document.getElementById('home-genre-grid');
    if (genreEl) {
      genreEl.innerHTML = portalDefs
        .map((p) => {
          const cnt = Math.max(1, p.countFn());
          return `
          <button type="button" class="genre-card genre-portal-card" data-genre="${escapeHtml(p.id)}" onclick="HelixApp.openGenrePortal(this.dataset.genre)">
            <img src="${p.image}" alt="" class="genre-portal-img" loading="lazy" decoding="async" />
            <div class="genre-portal-scrim" aria-hidden="true"></div>
            <div class="genre-portal-content">
              <div class="genre-portal-eyebrow">${cnt} curated work${cnt === 1 ? '' : 's'} · Open Discovery</div>
              <div class="genre-card-name">${escapeHtml(p.id)}</div>
              <div class="genre-portal-sub">${escapeHtml(p.sub)}</div>
              <span class="genre-portal-enter">Enter Realm →</span>
            </div>
          </button>`;
        })
        .join('');
    }

    // SECTION 5: THE UNIVERSE OF KNOWLEDGE (Atmospheric Celestial Introduction)
    const universeSpot = document.getElementById('home-universe-spotlight');
    if (universeSpot) {
      universeSpot.innerHTML = `
        <img src="src/assets/images/universe-celestial.jpg" alt="" class="home-showcase-bg-img" loading="lazy" decoding="async" />
        <div class="home-showcase-scrim" aria-hidden="true"></div>
        <div class="home-showcase-inner">
          <div class="home-showcase-copy">
            <div class="home-chapter-eyebrow">Chapter IV · Connected Scholarship</div>
            <h2 class="home-chapter-heading">The Universe of Knowledge</h2>
            <p class="home-showcase-lead">Navigate centuries of literature as a celestial constellation. Trace verified authorship links, shared subjects, historical movements, and personal reading connections across interactive 3D starlight.</p>
            <div class="home-universe-nodes" aria-hidden="true">
              <span class="universe-pill-tag"><strong>Mary Shelley</strong> ↔ Frankenstein · 1818 Geneva</span>
              <span class="universe-pill-tag"><strong>Charles Darwin</strong> ↔ Origin of Species</span>
              <span class="universe-pill-tag"><strong>22 Regions</strong> · World Literary Atlas</span>
            </div>
            <div class="home-showcase-actions">
              <button type="button" class="btn-primary" onclick="HelixApp.navigate('universe')">Enter Helix Universe →</button>
              <button type="button" class="btn-secondary" onclick="HelixApp.navigate('passport')">Explore Reading Passport</button>
            </div>
          </div>
          <div class="home-universe-orrery" aria-hidden="true">
            <div class="orrery-ring orrery-ring-outer"></div>
            <div class="orrery-ring orrery-ring-inner"></div>
            <div class="orrery-core"><span>67</span><small>Linked Editions</small></div>
          </div>
        </div>
      `;
    }

    // SECTION 6: YOUR PERSONAL LIBRARY (Literary Reading Room Introduction)
    const librarySanct = document.getElementById('home-library-sanctuary');
    if (librarySanct) {
      const libCount = (App.state.reading || []).length + (App.state.wantToRead || []).length + (App.state.completed || []).length;
      const customCount = (App.customBooks || []).length;
      const hiCount = (App.state.highlights || []).length;
      librarySanct.innerHTML = `
        <img src="src/assets/images/library-cathedral.jpg" alt="" class="home-showcase-bg-img" loading="lazy" decoding="async" />
        <div class="home-showcase-scrim" aria-hidden="true"></div>
        <div class="home-showcase-inner">
          <div class="home-showcase-copy">
            <div class="home-chapter-eyebrow">Chapter V · Private Salon</div>
            <h2 class="home-chapter-heading">Your Personal Library</h2>
            <p class="home-showcase-lead">Arrange your volumes across wooden reading-room tiers, craft bespoke collections, store offline full-text copies in browser storage, or import private EPUB and PDF editions with complete local privacy.</p>
            <div class="home-library-stats-line">
              <span><strong>${libCount}</strong> Shelved Volumes</span>
              <span><strong>${(App.state.collections || []).length}</strong> Custom Collections</span>
              <span><strong>${hiCount}</strong> Annotations</span>
              <span><strong>${customCount}</strong> Imported Works</span>
            </div>
            <div class="home-showcase-actions">
              <button type="button" class="btn-primary" onclick="HelixApp.navigate('library')">Open My Reading Room →</button>
              <button type="button" class="btn-secondary" onclick="HelixApp.navigate('importer')">Import EPUB / PDF</button>
              <button type="button" class="btn-secondary" onclick="HelixApp.navigate('vault')">Knowledge Vault</button>
            </div>
          </div>
        </div>
      `;
    }

    // 13. Explore Authors
    const authorEl = document.getElementById('home-author-shelf');
    if (authorEl) {
      authorEl.innerHTML = global.HelixCatalog.FAMOUS_AUTHORS.map(
        (aut) => `
        <article class="author-card" role="button" tabindex="0" data-author="${escapeHtml(aut.name)}" onclick="HelixApp.openAuthorProfile(this.dataset.author)"
          onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault(); HelixApp.openAuthorProfile(this.dataset.author);}">
          <div class="author-avatar" style="background:${aut.color};">
            ${aut.image ? `<img src="${sanitizeUrl(aut.image)}" alt="${escapeHtml(aut.name)}" width="64" height="64" loading="lazy" decoding="async" onerror="this.remove()" />` : ''}
            <span class="author-initials">${escapeHtml(aut.initials)}</span>
          </div>
          <div style="font-weight:700; font-size:0.88rem;">${escapeHtml(aut.name)}</div>
          <div style="font-size:0.74rem; color:var(--text3); margin-top:0.18rem;">${escapeHtml(aut.era)}</div>
        </article>`
      ).join('');
    }

    // 14. Recently Opened Books
    const recentOpenedSection = document.getElementById('home-recent-opened-section');
    const recentOpenedRow = document.getElementById('home-shelf-recent-opened');
    if (recentOpenedSection && recentOpenedRow) {
      const openedBooks = (App.state.recentBooks || []).map((id) => App.findBookById(id)).filter(Boolean);
      if (openedBooks.length > 0) {
        recentOpenedSection.style.display = 'block';
        recentOpenedRow.innerHTML = openedBooks.map(App.renderBookCard).join('');
      } else {
        recentOpenedSection.style.display = 'none';
      }
    }
    App.initHeroParallax();
    App.observeLazyCardCovers();
  };

  App.toggleHeroSave = function (bookId) {
    App.toggleWantToRead(bookId);
    const saved = (App.state.wantToRead || []).includes(bookId);
    document.querySelectorAll(`.btn-hero-save-toggle[data-book-id="${CSS.escape(bookId)}"]`).forEach((btn) => {
      btn.classList.toggle('btn-hero-saved', saved);
      btn.textContent = saved ? '✓ Saved Book' : '+ Save Book';
    });
  };

  App.initHeroParallax = function () {
    const stage = document.getElementById('home-hero-stage');
    if (!stage || stage.dataset.parallaxBound === 'true') return;
    stage.dataset.parallaxBound = 'true';
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;
    stage.addEventListener('mousemove', (e) => {
      const rect = stage.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 10;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 8;
      stage.style.setProperty('--hero-px', `${nx.toFixed(1)}px`);
      stage.style.setProperty('--hero-py', `${ny.toFixed(1)}px`);
    });
    stage.addEventListener('mouseleave', () => {
      stage.style.setProperty('--hero-px', '0px');
      stage.style.setProperty('--hero-py', '0px');
    });
    stage.addEventListener('mouseenter', () => clearInterval(App.slideTimer));
    stage.addEventListener('mouseleave', () => {
      clearInterval(App.slideTimer);
      App.slideTimer = setInterval(() => App.navigateSlide(1), 7000);
    });
  };

  App.initFeaturedSlider = function (books) {
    clearInterval(App.slideTimer);
    App.featuredBooks = books;
    App.slideIdx = 0;

    const slidesEl = document.getElementById('featured-slides-target');
    const dotsEl = document.getElementById('slider-dots-target');
    if (!slidesEl || !dotsEl || books.length === 0) return;

    slidesEl.innerHTML = `
      <div class="hero-3d-showcase-wrap">
        <div id="home-hero-3d-tome" class="hero-3d-tome" title="Interactive 3D hardcover — drag or hover to inspect binding, leather grain, and paper edges"></div>
        <span class="hero-3d-caption">Interactive 3D Collector Edition · Drag or Hover to Inspect</span>
      </div>
      <div class="hero-plaque-stack">
        ${books
          .map((book, idx) => {
            const yearStr = book.year < 0 ? `${Math.abs(book.year)} BC` : book.year;
            const chCount = book.bundledChapters ? ` · ${book.bundledChapters} Chapters` : '';
            const isFull = Boolean(book.isCustom || book.availabilityStatus === 'full_text' || book.fullTextAvailable || (book.public_domain && (book.verifiedComplete || book.bundledChapters || book.gutenberg_id || book.wikisource_title || book.archive_id)));
            const isSaved = (App.state.wantToRead || []).includes(book.id);
            return `
            <div class="featured-slide ${idx === 0 ? 'active' : ''}">
              <div class="featured-slide-info">
                <span class="featured-eyebrow">${isFull ? 'Verified Complete Edition' : 'Preview Edition'} · ${escapeHtml(book.topic)}${escapeHtml(chCount)}</span>
                <h2 class="featured-title">${escapeHtml(book.title)}</h2>
                <div class="featured-author">by ${escapeHtml(book.author)} · ${escapeHtml(yearStr)}${book.language ? ' · ' + escapeHtml(book.language) : ''}</div>
                <p class="featured-desc">${escapeHtml(book.summary)}</p>
                <div style="display:flex; gap:0.55rem; flex-wrap:wrap; margin-top:0.2rem;">
                  ${isFull
                    ? `<button class="btn-primary btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixReader.openBook(this.dataset.bookId)">Read Now</button>`
                    : `<button class="btn-primary btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">Open Edition</button>`}
                  <button class="btn-secondary btn-sm btn-hero-save-toggle ${isSaved ? 'btn-hero-saved' : ''}" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.toggleHeroSave(this.dataset.bookId)">${isSaved ? '✓ Saved Book' : '+ Save Book'}</button>
                  <button class="btn-secondary btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.openQuickPreview(this.dataset.bookId)">Quick Preview</button>
                  <button class="btn-secondary btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">Edition Plate</button>
                </div>
              </div>
            </div>`;
          })
          .join('')}
      </div>`;

    dotsEl.innerHTML = books
      .map((_, idx) => `<button type="button" class="slider-dot ${idx === 0 ? 'active' : ''}" aria-label="Featured book ${idx + 1}" onclick="HelixApp.goToSlide(${idx})"></button>`)
      .join('');

    const mountHero3D = () => {
      const box = document.getElementById('home-hero-3d-tome');
      const b0 = App.featuredBooks && App.featuredBooks[App.slideIdx || 0];
      if (!box || !b0 || !global.Helix3D) return;
      const cUrl = global.HelixAPI.resolveCoverUrl(b0, 'L');
      global.Helix3D.mountBookShowcase(box, { key: 'hero-tome', hero: true, coverUrl: cUrl, title: b0.title, author: b0.author }).then((h) => {
        App._hero3dHandle = h;
        const curr = App.featuredBooks && App.featuredBooks[App.slideIdx || 0];
        if (h && curr && curr.id !== b0.id && typeof h.updateBook === 'function') {
          h.updateBook(global.HelixAPI.resolveCoverUrl(curr, 'L'), curr.title, curr.author);
        }
      });
    };
    if (global.Helix3D) mountHero3D();
    else window.addEventListener('helix-3d-ready', mountHero3D, { once: true });

    App.slideTimer = setInterval(() => App.navigateSlide(1), 7000);
  };

  App.goToSlide = function (idx) {
    const slides = document.querySelectorAll('.featured-slide');
    const dots = document.querySelectorAll('.slider-dot');
    if (!slides.length) return;
    App.slideIdx = ((idx % slides.length) + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle('active', i === App.slideIdx));
    dots.forEach((d, i) => d.classList.toggle('active', i === App.slideIdx));
    const b = App.featuredBooks && App.featuredBooks[App.slideIdx];
    if (b && App._hero3dHandle && typeof App._hero3dHandle.updateBook === 'function') {
      App._hero3dHandle.updateBook(global.HelixAPI.resolveCoverUrl(b, 'L'), b.title, b.author);
    }
  };

  App.navigateSlide = function (dir) {
    App.goToSlide(App.slideIdx + dir);
  };

  // ── DISCOVER PAGE (Multi-Faceted & Explainable Discovery) ──
  App.renderDiscoverPage = function () {
    const allBooks = [...App.masterBooks, ...App.customBooks];
    const langSel = document.getElementById('disc-lang-select');
    if (langSel && langSel.options.length <= 1) {
      const langs = Array.from(new Set(allBooks.map((b) => b.language).filter(Boolean))).sort();
      langSel.innerHTML = `<option value="All">Language: All</option>` + langs.map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join('');
    }

    const theme = document.getElementById('disc-theme-select')?.value || 'All';
    const lang = langSel?.value || 'All';
    const len = document.getElementById('disc-length-select')?.value || 'All';
    const pdOnly = Boolean(document.getElementById('disc-pd-only')?.checked);

    const themeMap = {
      stoicism: ['Philosophy', 'Education'],
      gothic: ['Horror', 'Mystery'],
      science: ['Science', 'Technology', 'Adventure'],
      classic_fiction: ['Fiction', 'Romance', 'Poetry', 'Children\'s Literature', 'World Literature'],
      society: ['History', 'Biography', 'Economics', 'Psychology']
    };

    const filtered = allBooks.filter((b) => {
      if (theme !== 'All' && !(themeMap[theme] || []).includes(b.topic)) return false;
      if (lang !== 'All' && (b.language || '').toLowerCase() !== lang.toLowerCase()) return false;
      if (len === 'short' && (b.pages || 240) >= 220) return false;
      if (len === 'medium' && ((b.pages || 240) < 220 || (b.pages || 240) > 450)) return false;
      if (len === 'long' && (b.pages || 240) <= 450) return false;
      if (pdOnly && !b.public_domain) return false;
      return true;
    }).slice(0, 12).map((b) => ({
      ...b,
      _recReason: `${b.topic} · ~${b.pages || 240}p${b.public_domain ? ' · Free Full Text' : ''}`
    }));

    const filtEl = document.getElementById('disc-filtered-results');
    if (filtEl) {
      filtEl.innerHTML = filtered.length
        ? filtered.map(App.renderBookCard).join('')
        : '<p style="color:var(--text3); padding:1rem 0;">No titles match the active discovery combination.</p>';
    }

    const set = (id, list) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = list.slice(0, 12).map(App.renderBookCard).join('');
    };
    set('disc-shelf-fiction', allBooks.filter((b) => ['Fiction', 'Romance', 'Mystery', 'Adventure', 'Poetry', 'Drama'].includes(b.topic)));
    set('disc-shelf-philosophy', allBooks.filter((b) => b.topic === 'Philosophy'));
    set('disc-shelf-science', allBooks.filter((b) => b.topic === 'Science' || b.topic === 'Technology'));
    set('disc-shelf-history', allBooks.filter((b) => b.topic === 'History' || b.topic === 'Biography'));
    if (global.HelixIntelligentDiscovery) global.HelixIntelligentDiscovery.render();

    const discAuthors = document.getElementById('disc-authors-spotlight');
    if (discAuthors && global.HelixCatalog?.FAMOUS_AUTHORS) {
      discAuthors.innerHTML = global.HelixCatalog.FAMOUS_AUTHORS.slice(0, 6).map((aut) => {
        const works = allBooks.filter((b) => (b.author || '').toLowerCase().includes(aut.name.split(' ').pop().toLowerCase())).slice(0, 2);
        return `
          <button type="button" class="disc-author-spotlight-card" data-author="${escapeHtml(aut.name)}" onclick="HelixApp.openAuthorProfile(this.dataset.author)">
            <div class="author-avatar" style="background:${aut.color}; margin:0;">
              ${aut.image ? `<img src="${sanitizeUrl(aut.image)}" alt="" width="54" height="54" loading="lazy" onerror="this.remove()" />` : ''}
              <span class="author-initials">${escapeHtml(aut.initials)}</span>
            </div>
            <div style="text-align:left; min-width:0; flex:1;">
              <div style="font-family:var(--heading-font); font-size:1.15rem; font-weight:700; color:#faf4e6;">${escapeHtml(aut.name)}</div>
              <div style="font-size:0.74rem; color:#e0bd74;">${escapeHtml(aut.era || '')}</div>
              <div style="font-size:0.76rem; color:rgba(242,234,214,0.74); margin-top:0.2rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                ${works.map((w) => escapeHtml(w.title)).join(' · ') || 'Explore verified catalog works →'}
              </div>
            </div>
          </button>
        `;
      }).join('');
    }

    const discCols = document.getElementById('disc-visual-collections');
    if (discCols) {
      const exhibits = [
        {
          eyebrow: 'Exhibition I · Imagination',
          title: 'Myth, Fantasy & Marvels',
          desc: 'Speculative fables, enchanted voyages, and enduring folklore.',
          art: 'src/assets/images/genre-fantasy.jpg',
          genre: 'Fantasy'
        },
        {
          eyebrow: 'Exhibition II · Nocturne',
          title: 'Mystery & Gothic Shadow',
          desc: 'Locked-room deductions, spectral suspense, and Victorian intrigue.',
          art: 'src/assets/images/genre-mystery.jpg',
          genre: 'Mystery'
        },
        {
          eyebrow: 'Exhibition III · Horizon',
          title: 'Great Expeditions',
          desc: 'Maritime odysseys, philosophical quests, and uncharted coasts.',
          art: 'src/assets/images/genre-adventure.jpg',
          genre: 'Adventure'
        }
      ];
      discCols.innerHTML = exhibits.map((ex) => `
        <button type="button" class="disc-collection-poster" onclick="HelixApp.browseByGenre('${escapeHtml(ex.genre)}')">
          <img src="${ex.art}" alt="" class="disc-collection-art" loading="lazy" />
          <div class="disc-collection-scrim" aria-hidden="true"></div>
          <div class="disc-collection-copy">
            <span class="home-chapter-eyebrow">${escapeHtml(ex.eyebrow)}</span>
            <strong>${escapeHtml(ex.title)}</strong>
            <span>${escapeHtml(ex.desc)}</span>
          </div>
        </button>
      `).join('');
    }
    App.observeLazyCardCovers();
  };

  // ── BROWSE & INSTANT SEARCH EXPERIENCE ──
  App.handleHeaderSearch = function (val) {
    App.renderSearchSuggestions(val);
    const browseInp = document.getElementById('browse-search-input');
    if (browseInp && browseInp.value !== val) browseInp.value = val;

    clearTimeout(App.searchTimer);
    App.searchTimer = setTimeout(() => {
      const trimmed = val.trim();
      if (!trimmed && App.currentPage !== 'browse') return;
      App.activeSearchQuery = trimmed;
      if (trimmed) App.recordRecentSearch(trimmed);
      if (App.currentPage !== 'browse') App.navigate('browse');
      else App.renderBrowsePage();
    }, 300);
  };

  App.handleBrowseSearch = function (val) {
    const headerInp = document.getElementById('header-search-input');
    if (headerInp && headerInp.value !== val) headerInp.value = val;
    const headerBox = document.getElementById('header-suggestions');
    if (headerBox) headerBox.classList.remove('show');

    clearTimeout(App.searchTimer);
    App.searchTimer = setTimeout(() => {
      const trimmed = String(val || '').trim();
      App.activeSearchQuery = trimmed;
      App.browsePageNum = 1;
      if (trimmed) App.recordRecentSearch(trimmed);
      if (App.currentPage !== 'browse') App.navigate('browse');
      else App.renderBrowsePage();
    }, 280);
  };

  App._suggestTimer = null;
  App._suggestAbort = null;

  App.renderSearchSuggestions = function (val, boxId = 'header-suggestions') {
    const box = document.getElementById(boxId);
    if (!box) return;
    const rawTrim = String(val || '').trim();
    const q = rawTrim.toLowerCase();
    if (q.length < 2) {
      box.classList.remove('show');
      return;
    }

    const buildSuggestionsHtml = (extraRemote = []) => {
      const pool = [...App.masterBooks, ...App.customBooks, ...App.dynamicSearchCache, ...extraRemote];
      const seen = new Set();
      let matches = [];
      let semanticAnalysis = null;
      if (global.HelixSemanticSearch && typeof global.HelixSemanticSearch.rankPool === 'function') {
        const ranked = global.HelixSemanticSearch.rankPool(rawTrim, pool, { minScore: 14, limit: 6 });
        semanticAnalysis = ranked.analyzed;
        matches = ranked.items.map((item) => {
          item.book._semanticReasons = item.reasons;
          return item.book;
        });
      } else {
        for (const b of pool) {
          if (seen.has(b.id)) continue;
          const hit =
            b.title.toLowerCase().includes(q) ||
            b.author.toLowerCase().includes(q) ||
            (b.publisher && b.publisher.toLowerCase().includes(q)) ||
            (b.isbn && b.isbn.toLowerCase().includes(q)) ||
            (b.topic && b.topic.toLowerCase().includes(q)) ||
            (b.keywords && b.keywords.some((k) => k.toLowerCase().includes(q)));
          if (hit) {
            seen.add(b.id);
            matches.push(b);
            if (matches.length >= 6) break;
          }
        }
        if (matches.length === 0 && global.HelixAPI && typeof global.HelixAPI.computeFuzzyScore === 'function') {
          matches = pool
            .map((b) => ({ b, s: global.HelixAPI.computeFuzzyScore(b, q) }))
            .filter((x) => x.s >= 18)
            .sort((a, b) => b.s - a.s)
            .slice(0, 5)
            .map((x) => x.b);
        }
      }

      const spellFix = (matches.length <= 2 && global.HelixAPI && typeof global.HelixAPI.suggestSpellCorrection === 'function')
        ? global.HelixAPI.suggestSpellCorrection(rawTrim, pool)
        : '';
      const didYouMeanHtml = spellFix
        ? `<button class="suggestion-row" data-query="${escapeHtml(spellFix)}" onclick="HelixApp.searchQuery(this.dataset.query)" style="background:var(--bg2);"><span>Did you mean: <strong>${escapeHtml(spellFix)}</strong>?</span><span>✨</span></button>`
        : '';
      const conceptHintHtml = (!spellFix && semanticAnalysis && semanticAnalysis.isNaturalLanguage && semanticAnalysis.matchedConcepts && semanticAnalysis.matchedConcepts[0])
        ? `<div style="padding:0.45rem 0.75rem; font-size:0.73rem; color:var(--accent2); background:var(--bg2); border-bottom:1px solid var(--border); font-weight:600;">Smart Match · ${escapeHtml(semanticAnalysis.matchedConcepts[0].label)}</div>`
        : '';

      if (matches.length === 0) {
        return didYouMeanHtml + conceptHintHtml + `<button class="suggestion-row" data-query="${escapeHtml(rawTrim)}" onclick="HelixApp.searchQuery(this.dataset.query)"><span>Search global libraries for "<strong>${escapeHtml(rawTrim)}</strong>"</span><span>→</span></button>`;
      }
      return (
        didYouMeanHtml +
        conceptHintHtml +
        matches
          .map((b) => {
            const lbl = global.HelixCatalog.getAvailabilityLabel ? global.HelixCatalog.getAvailabilityLabel(b) : (b.public_domain ? 'Public Domain' : 'Preview Available');
            const isFull = b.isCustom || b.availabilityStatus === 'full_text' || b.availabilityStatus === 'open_access';
            const reasonTag = Array.isArray(b._semanticReasons) && b._semanticReasons[0] ? ` · ${b._semanticReasons[0]}` : '';
            return `
          <button class="suggestion-row" data-book-id="${escapeHtml(b.id)}" onclick="this.closest('.search-suggestions-box').classList.remove('show'); HelixApp.openBookDetails(this.dataset.bookId);">
            <div>
              <strong>${escapeHtml(b.title)}</strong>
              <div style="font-size:0.75rem; color:var(--text3);">${escapeHtml(b.author)} · ${escapeHtml(b.topic)}${escapeHtml(reasonTag)}${b.isbn ? ' · ISBN ' + escapeHtml(b.isbn) : ''}</div>
            </div>
            <span class="status-tag ${isFull ? '' : 'preview'}">${escapeHtml(lbl)}</span>
          </button>`;
          })
          .join('') +
        `<button class="suggestion-row" data-query="${escapeHtml(rawTrim)}" onclick="HelixApp.searchQuery(this.dataset.query)" style="border-top:1px solid var(--border); background:var(--bg2);"><span>Search worldwide registries for "<strong>${escapeHtml(rawTrim)}</strong>"</span><span>🌐 →</span></button>`
      );
    };

    box.innerHTML = buildSuggestionsHtml([]);
    box.classList.add('show');

    // Lightweight remote typeahead enrichment when local hits are sparse
    clearTimeout(App._suggestTimer);
    if (global.HelixAPI && typeof global.HelixAPI.fetchSearchSuggestions === 'function' && rawTrim.length >= 3) {
      App._suggestTimer = setTimeout(async () => {
        const activeInput = boxId === 'home-hero-suggestions'
          ? document.getElementById('home-global-search-input')
          : document.getElementById('header-search-input');
        const curVal = (activeInput?.value || '').trim();
        if (curVal.toLowerCase() !== q) return;
        if (App._suggestAbort) App._suggestAbort.abort();
        App._suggestAbort = new AbortController();
        const remoteHits = await global.HelixAPI.fetchSearchSuggestions(rawTrim, App._suggestAbort.signal);
        if (remoteHits.length > 0 && box.classList.contains('show')) {
          const existingIds = new Set(App.dynamicSearchCache.map((x) => x.id));
          App.dynamicSearchCache = [...App.dynamicSearchCache, ...remoteHits.filter((x) => !existingIds.has(x.id))];
          box.innerHTML = buildSuggestionsHtml(remoteHits);
        }
      }, 240);
    }
  };

  App.recordRecentSearch = function (q) {
    if (!q) return;
    if (!App.state.recentSearches) App.state.recentSearches = [];
    App.state.recentSearches = [q, ...App.state.recentSearches.filter((s) => s.toLowerCase() !== q.toLowerCase())].slice(0, 8);
    App.saveCurrentState();
  };

  App.clearRecentSearches = function () {
    App.state.recentSearches = [];
    App.saveCurrentState();
    App.renderBrowsePage();
  };

  App.searchQuery = function (q) {
    clearTimeout(App.searchTimer);
    App.activeSearchQuery = q;
    App.activeSearchGenre = 'All';
    App.activeSearchLanguage = 'All';
    App.activeSearchAvailability = 'All';
    App.activeSearchCountry = 'All';
    App.browsePageNum = 1;
    App.browsePageSize = 24;
    App.browseRenderLimit = 36;
    App.hasMoreGlobalPages = true;
    App.lastGlobalQuery = '';
    const hInp = document.getElementById('header-search-input');
    const bInp = document.getElementById('browse-search-input');
    if (hInp) hInp.value = q;
    if (bInp) bInp.value = q;
    const box = document.getElementById('header-suggestions');
    if (box) box.classList.remove('show');
    if (q) App.recordRecentSearch(q);
    App.navigate('browse');
  };

  App.continueStoryQuick = function () {
    const activeId = (App.state.reading && App.state.reading[0]) || 'RES-FIC-0020';
    if (global.HelixReader && typeof global.HelixReader.openBook === 'function') {
      global.HelixReader.openBook(activeId);
    } else {
      App.openBookDetails(activeId);
    }
  };

  App.openGenrePortal = function (genreName) {
    const g = String(genreName || 'Fiction').trim();
    App.browseByGenre(g);
  };

  App.setCollectionWing = function (wingId) {
    const root = document.getElementById('home-collection-wings');
    if (!root) return;
    root.querySelectorAll('.home-wing-tab').forEach((btn) => {
      const on = btn.dataset.wing === wingId;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    root.querySelectorAll('.home-wing-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.wingPanel === wingId);
    });
    App.observeLazyCardCovers();
  };

  App.browseByGenre = function (genre) {
    clearTimeout(App.searchTimer);
    App.activeSearchGenre = genre;
    App.activeSearchQuery = '';
    const hInp = document.getElementById('header-search-input');
    const bInp = document.getElementById('browse-search-input');
    if (hInp) hInp.value = '';
    if (bInp) bInp.value = '';
    if (genre === 'All') {
      App.activeSearchLanguage = 'All';
      App.activeSearchAvailability = 'All';
      App.activeSearchProvider = 'All';
      App.activeSearchYearRange = 'All';
      App.activeSearchCountry = 'All';
    }
    App.browsePageNum = 1;
    App.browsePageSize = 24;
    App.browseRenderLimit = 36;
    App.lastGlobalQuery = '';
    App.hasMoreGlobalPages = true;
    App.navigate('browse');
  };

  App.DEFAULT_BROWSE_SIG = '::all::All::All::All::All::All::All';

  App.mergeDynamicBooks = function (booksList) {
    if (!Array.isArray(booksList) || booksList.length === 0) return 0;
    const existingIds = new Set((App.dynamicSearchCache || []).map((x) => x.id));
    const existingTextKeys = new Set((App.dynamicSearchCache || []).map((x) => `${String(x.title || '').toLowerCase().trim()}::${String(x.author || '').toLowerCase().trim()}`));
    const additions = [];
    for (const item of booksList) {
      if (!item || !item.id || existingIds.has(item.id)) continue;
      const tk = `${String(item.title || '').toLowerCase().trim()}::${String(item.author || '').toLowerCase().trim()}`;
      if (existingTextKeys.has(tk)) continue;
      existingIds.add(item.id);
      existingTextKeys.add(tk);
      additions.push(item);
    }
    if (!additions.length) return 0;
    let merged = [...(App.dynamicSearchCache || []), ...additions];
    if (merged.length > 1800) {
      merged = [...merged.slice(0, 480), ...merged.slice(merged.length - 1320)];
    }
    App.dynamicSearchCache = merged;
    return additions.length;
  };

  App.hydrateCatalogueFromStorage = async function () {
    if (!global.HelixStorage || typeof global.HelixStorage.getCachedBrowseSnapshot !== 'function') {
      return { loaded: 0, maxPage: 0, hasStale: true };
    }
    try {
      const snap = await global.HelixStorage.getCachedBrowseSnapshot();
      if (snap && Array.isArray(snap.books) && snap.books.length > 0) {
        const added = App.mergeDynamicBooks(snap.books);
        if (!App.activeSearchQuery && App.activeSearchGenre === 'All' && App.activeSearchProvider === 'All' && App.activeSearchCountry === 'All' && App.activeSearchAvailability === 'All' && App.activeSearchLanguage === 'All' && App.activeSearchYearRange === 'All') {
          App.lastGlobalQuery = App.DEFAULT_BROWSE_SIG;
          App.globalSearchPage = Math.max(1, snap.maxPage || 1);
          App.hasMoreGlobalPages = Boolean(snap.hasMore !== false);
          if (global.HelixAPI && typeof global.HelixAPI.preloadBookCovers === 'function') {
            global.HelixAPI.preloadBookCovers(snap.books.slice(0, 18), 16);
          }
          if (App.currentPage === 'browse') App.renderBrowsePage();
        }
        return { loaded: added || snap.books.length, maxPage: snap.maxPage || 1, hasStale: Boolean(snap.hasStale) };
      }
    } catch (_) {}
    return { loaded: 0, maxPage: 0, hasStale: true };
  };

  App.startAutomaticCataloguePreload = function (initialSnap) {
    if (App._bootPreloadStarted || !global.HelixAPI || typeof global.HelixAPI.prefetchCatalogPage !== 'function') return;
    App._bootPreloadStarted = true;
    const isDefaultBrowse = () =>
      !App.activeSearchQuery &&
      (App.activeSearchField || 'all') === 'all' &&
      (App.activeSearchGenre || 'All') === 'All' &&
      (App.activeSearchProvider || 'All') === 'All' &&
      (App.activeSearchLanguage || 'All') === 'All' &&
      (App.activeSearchYearRange || 'All') === 'All' &&
      (App.activeSearchCountry || 'All') === 'All' &&
      (App.activeSearchAvailability || 'All') === 'All';

    const runPipeline = async () => {
      if (!isDefaultBrowse()) return;
      const snap = initialSnap || { loaded: (App.dynamicSearchCache || []).length, maxPage: App.globalSearchPage || 0, hasStale: true };
      const targetStartPage = snap.loaded === 0 || snap.hasStale ? 1 : Math.min(3, (snap.maxPage || 1) + 1);
      for (let p = targetStartPage; p <= 3; p++) {
        if (!isDefaultBrowse()) return;
        if (App.isGlobalSearching && App.currentPage === 'browse' && p === 1) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        const results = await global.HelixAPI.prefetchCatalogPage('', {
          browseMode: true,
          page: p,
          field: 'all',
          provider: 'all',
          language: 'All',
          yearRange: 'All',
          genre: 'All',
          country: 'All',
          availability: 'All',
          forceRefresh: p === 1 && snap.hasStale && snap.loaded > 0,
          onPartial: (partial) => {
            if (!isDefaultBrowse()) return;
            const added = App.mergeDynamicBooks(partial);
            if (added > 0) {
              App.lastGlobalQuery = App.DEFAULT_BROWSE_SIG;
              App.globalSearchPage = Math.max(App.globalSearchPage || 1, p);
              App.hasMoreGlobalPages = true;
              if (App.currentPage === 'browse') App.renderBrowsePage();
            }
          }
        });
        if (!isDefaultBrowse()) return;
        if (Array.isArray(results) && results.length > 0) {
          App.mergeDynamicBooks(results);
          App.lastGlobalQuery = App.DEFAULT_BROWSE_SIG;
          App.globalSearchPage = Math.max(App.globalSearchPage || 1, p);
          App.hasMoreGlobalPages = global.HelixAPI.getLastSearchHasMore ? global.HelixAPI.getLastSearchHasMore() : true;
          if (App.currentPage === 'browse') App.renderBrowsePage();
        }
        await new Promise((r) => setTimeout(r, 320));
      }
    };

    const scheduleIdle = global.requestIdleCallback
      ? (cb) => setTimeout(() => global.requestIdleCallback(cb, { timeout: 1400 }), 450)
      : (cb) => setTimeout(cb, 550);
    scheduleIdle(() => { runPipeline().catch(() => {}); });
  };

  App.renderBrowsePage = function () {
    const allLocal = [...App.masterBooks, ...App.customBooks];
    const allVisiblePool = [...allLocal, ...(App.dynamicSearchCache || [])];
    const extraPortalGenres = (App.activeSearchGenre === 'Fantasy' || App.activeSearchGenre === 'Science Fiction') ? [App.activeSearchGenre] : [];
    const genres = ['All', ...global.HelixCatalog.SUPPORTED_GENRES, ...extraPortalGenres];
    const normLang = (l) => (global.HelixCatalog.normalizeLanguageCode ? global.HelixCatalog.normalizeLanguageCode(l) : String(l || 'English'));
    const baseRemoteLangs = ['English', 'French', 'German', 'Spanish', 'Italian', 'Portuguese', 'Russian', 'Japanese', 'Hindi', 'Latin', 'Greek', 'Chinese', 'Arabic'];
    const languages = ['All', ...Array.from(new Set([...baseRemoteLangs, ...allVisiblePool.map((b) => normLang(b.language)).filter(Boolean)])).sort()];

    const genreRow = document.getElementById('browse-genre-chips');
    if (genreRow) {
      genreRow.innerHTML = genres
        .map((g) => `<button class="filter-chip ${App.activeSearchGenre === g ? 'active' : ''}" data-genre="${escapeHtml(g)}" onclick="HelixApp.activeSearchGenre=this.dataset.genre; HelixApp.browsePageNum=1; HelixApp.lastGlobalQuery=''; HelixApp.renderBrowsePage();">${escapeHtml(g)}</button>`)
        .join('');
    }

    const langSelect = document.getElementById('browse-lang-select');
    if (langSelect) {
      langSelect.innerHTML = languages
        .map((l) => `<option value="${escapeHtml(l)}" ${App.activeSearchLanguage === l ? 'selected' : ''}>Language: ${escapeHtml(l)}</option>`)
        .join('');
    }

    const fieldSelect = document.getElementById('browse-search-field');
    if (fieldSelect) fieldSelect.value = App.activeSearchField || 'all';
    const providerSelect = document.getElementById('browse-provider-select');
    if (providerSelect) providerSelect.value = App.activeSearchProvider || 'All';
    const yearSelect = document.getElementById('browse-year-select');
    if (yearSelect) yearSelect.value = App.activeSearchYearRange || 'All';
    const countrySelect = document.getElementById('browse-country-select');
    if (countrySelect) countrySelect.value = App.activeSearchCountry || 'All';
    const availSelect = document.getElementById('browse-avail-select');
    if (availSelect) availSelect.value = App.activeSearchAvailability || 'All';

    const recentEl = document.getElementById('browse-recent-searches');
    if (recentEl) {
      const recents = App.state.recentSearches || [];
      recentEl.innerHTML = recents.length
        ? `<span style="font-size:0.75rem; color:var(--text3); align-self:center;">Recent:</span>` +
          recents.map((r) => `<button class="filter-chip" data-query="${escapeHtml(r)}" onclick="HelixApp.searchQuery(this.dataset.query)">${escapeHtml(r)}</button>`).join('') +
          `<button style="font-size:0.74rem; color:var(--text3); margin-left:0.4rem;" onclick="HelixApp.clearRecentSearches()">Clear</button>`
        : '';
    }

    let pool = [...allLocal];
    if (App.dynamicSearchCache.length > 0) {
      const localKeys = new Set(pool.map((lb) => `${lb.title.toLowerCase().trim()}::${lb.author.toLowerCase().trim()}`));
      const extra = App.dynamicSearchCache.filter((gb) => {
        const key = `${gb.title.toLowerCase().trim()}::${gb.author.toLowerCase().trim()}`;
        return !localKeys.has(key);
      });
      pool = [...pool, ...extra];
    }

    const matchesCountry = (b) => {
      const c = App.activeSearchCountry || 'All';
      if (c === 'All') return true;
      if (b.originCountry && b.originCountry === c) return true;
      if (global.HelixCatalog && typeof global.HelixCatalog.inferOriginCountry === 'function') {
        const inferred = global.HelixCatalog.inferOriginCountry(b);
        if (inferred) return inferred === c;
      }
      // Remote provider records returned specifically for an active country query without conflicting origin
      return Boolean(!b.originCountry && /^(ol-|ia-|pg-|ws-)/.test(String(b.id || '')));
    };

    const matchesYearRange = (y) => {
      const yr = Number(y);
      if (App.activeSearchYearRange === 'All' || isNaN(yr)) return true;
      if (App.activeSearchYearRange === 'classic') return yr < 1800;
      if (App.activeSearchYearRange === '19c') return yr >= 1800 && yr <= 1899;
      if (App.activeSearchYearRange === 'early20') return yr >= 1900 && yr <= 1949;
      if (App.activeSearchYearRange === 'mid20') return yr >= 1950 && yr <= 1999;
      if (App.activeSearchYearRange === 'modern') return yr >= 2000;
      return true;
    };

    const matchesProvider = (b) => {
      const p = App.activeSearchProvider || 'All';
      if (p === 'All') return true;
      if (p === 'Local') return !String(b.id || '').match(/^(ol-|ia-|pg-|gb-|ab-|ws-|wc-|oa-|os-|otl-|eric-|cr-|se-|doab-)/);
      const src = `${b.contentSource || ''} ${b.source || ''}`.toLowerCase();
      return src.includes(p.toLowerCase());
    };

    const matchesAvailability = (b) => {
      const a = App.activeSearchAvailability || 'All';
      if (a === 'All') return true;
      if (a === 'full_text') return Boolean(b.fullTextAvailable || b.availabilityStatus === 'full_text' || b.isCustom);
      if (a === 'public_domain') return Boolean(b.public_domain);
      if (a === 'open_access') return b.availabilityStatus === 'open_access';
      if (a === 'externally_borrowable') return b.availabilityStatus === 'externally_borrowable';
      if (a === 'purchase_available') return b.availabilityStatus === 'purchase_available' || Boolean(b.purchaseUrl);
      if (a === 'preview_only') return b.availabilityStatus === 'preview_only';
      if (a === 'unavailable') return b.availabilityStatus === 'unavailable';
      if (a === 'imported') return Boolean(b.isCustom);
      return true;
    };

    const parsedQuery = global.HelixAPI && typeof global.HelixAPI.parseSearchQuery === 'function'
      ? global.HelixAPI.parseSearchQuery(App.activeSearchQuery, App.activeSearchField || 'all')
      : { cleanTerm: App.activeSearchQuery, field: App.activeSearchField || 'all' };
    const semanticQuery = (parsedQuery.cleanTerm && global.HelixSemanticSearch && typeof global.HelixSemanticSearch.analyzeQuery === 'function')
      ? global.HelixSemanticSearch.analyzeQuery(App.activeSearchQuery, App.activeSearchField || 'all', pool)
      : null;
    if (semanticQuery) global.HelixSemanticSearch.ensureIndex(pool);

    const scoreCache = new Map();
    const getSemanticBookScore = (book) => {
      if (!book || !parsedQuery.cleanTerm) return 0;
      if (scoreCache.has(book.id)) return scoreCache.get(book.id);
      const val = semanticQuery
        ? global.HelixSemanticSearch.scoreBook(book, semanticQuery, pool).score
        : (global.HelixAPI && global.HelixAPI.computeFuzzyScore ? global.HelixAPI.computeFuzzyScore(book, parsedQuery.cleanTerm) : 0);
      scoreCache.set(book.id, val);
      return val;
    };

    let filtered = pool.filter((b) => {
      if (App.activeSearchGenre === 'Fantasy') {
        const hay = `${b.title || ''} ${b.summary || ''} ${(b.subjects || []).join(' ')}`;
        if (!['Fantasy', "Children's Literature"].includes(b.genre || b.topic) && !/alice|wonderland|wizard|magic|myth|odyssey|fantasy|arabian|king arthur/i.test(hay)) return false;
      } else if (App.activeSearchGenre === 'Science Fiction') {
        const hay = `${b.title || ''} ${b.summary || ''} ${(b.subjects || []).join(' ')}`;
        if ((b.genre || b.topic) !== 'Science Fiction' && !/time machine|war of the worlds|frankenstein|flatland|twenty thousand|journey to the center|science fiction|sci-fi/i.test(hay)) return false;
      } else if (App.activeSearchGenre !== 'All' && (b.genre || b.topic) !== App.activeSearchGenre) {
        const kws = Array.isArray(b.keywords) ? b.keywords.map((k) => String(k).toLowerCase()) : [];
        if (!kws.includes(App.activeSearchGenre.toLowerCase())) return false;
      }
      if (App.activeSearchLanguage !== 'All' && normLang(b.language).toLowerCase() !== normLang(App.activeSearchLanguage).toLowerCase()) return false;
      if (!matchesCountry(b)) return false;
      if (!matchesAvailability(b)) return false;
      if (!matchesProvider(b)) return false;
      if (!matchesYearRange(b.year)) return false;

      if (parsedQuery.cleanTerm) {
        const terms = parsedQuery.cleanTerm.toLowerCase().split(/\s+/).filter(Boolean);
        const targetFieldText = (t) => {
          if (parsedQuery.field === 'title') return b.title.toLowerCase().includes(t);
          if (parsedQuery.field === 'author') return b.author.toLowerCase().includes(t);
          if (parsedQuery.field === 'isbn') return Boolean(b.isbn && b.isbn.toLowerCase().replace(/[-\s]/g, '').includes(t.replace(/[-\s]/g, '')));
          if (parsedQuery.field === 'publisher') return (b.publisher || '').toLowerCase().includes(t);
          if (parsedQuery.field === 'subject') return (b.genre || b.topic || '').toLowerCase().includes(t) || (b.keywords || []).some((k) => k.toLowerCase().includes(t));
          return (
            b.title.toLowerCase().includes(t) ||
            b.author.toLowerCase().includes(t) ||
            (b.publisher || '').toLowerCase().includes(t) ||
            (b.genre || b.topic || '').toLowerCase().includes(t) ||
            (b.isbn && b.isbn.toLowerCase().includes(t)) ||
            (b.summary || b.description || '').toLowerCase().includes(t) ||
            (b.excerpt || '').toLowerCase().includes(t) ||
            (b.keywords || []).some((k) => k.toLowerCase().includes(t))
          );
        };
        if (terms.every(targetFieldText)) return true;
        const hybridScore = getSemanticBookScore(b);
        return hybridScore >= (parsedQuery.field === 'all' ? 14 : 20);
      }
      return true;
    });

    if (App.activeSearchSort === 'title') filtered.sort((a, b) => a.title.localeCompare(b.title));
    else if (App.activeSearchSort === 'author') filtered.sort((a, b) => a.author.localeCompare(b.author));
    else if (App.activeSearchSort === 'oldest') filtered.sort((a, b) => (a.year || 1900) - (b.year || 1900));
    else if (App.activeSearchSort === 'newest') filtered.sort((a, b) => (b.year || 0) - (a.year || 0));
    else if (parsedQuery.cleanTerm) {
      filtered.sort((a, b) => getSemanticBookScore(b) - getSemanticBookScore(a));
    }

    const activeQuerySig = `${App.activeSearchQuery || ''}::${App.activeSearchField || 'all'}::${App.activeSearchGenre || 'All'}::${App.activeSearchProvider || 'All'}::${App.activeSearchLanguage || 'All'}::${App.activeSearchYearRange || 'All'}::${App.activeSearchCountry || 'All'}::${App.activeSearchAvailability || 'All'}`;
    const filterViewSig = `${activeQuerySig}::sort=${App.activeSearchSort || 'relevance'}::view=${App.browseViewMode || 'grid'}`;
    if (filterViewSig !== App._renderedBrowseViewSig) {
      App.browseRenderLimit = 36;
      if (App._browseChunkHtml) App._browseChunkHtml.clear();
    }

    const totalLoaded = filtered.length;
    App._lastFilteredCount = totalLoaded;
    const renderLimit = Math.max(24, App.browseRenderLimit || 36);
    const visibleSlice = filtered.slice(0, renderLimit);
    const hasBufferedMore = totalLoaded > visibleSlice.length;

    const localIdSet = new Set(allLocal.map((b) => b.id));
    const loadedGlobalWorks = filtered.filter((b) => !localIdSet.has(b.id)).length;
    const providerStatsNow = (global.HelixAPI && typeof global.HelixAPI.getLastProviderStats === 'function')
      ? global.HelixAPI.getLastProviderStats()
      : {};
    const indexedProviderEntries = Object.entries(providerStatsNow).filter(([, s]) => s && s.ok && s.totalFound > 0);
    const largestSingleProvider = indexedProviderEntries.reduce((max, [, s]) => Math.max(max, Number(s.totalFound || 0)), 0);

    const heading = document.getElementById('browse-heading');
    if (heading) {
      if (App.activeSearchQuery) {
        heading.textContent = `Search results for "${App.activeSearchQuery}" (${filtered.length} loaded)`;
      } else if (App.activeSearchGenre !== 'All') {
        heading.textContent = `Browse ${App.activeSearchGenre} (${filtered.length} works loaded · Global & Curated)`;
      } else if (App.activeSearchCountry && App.activeSearchCountry !== 'All') {
        heading.textContent = `Literary Origin: ${App.activeSearchCountry} (${filtered.length} works loaded)`;
      } else {
        heading.textContent = loadedGlobalWorks > 0
          ? `Global Catalog & Curated Collection (${filtered.length} works loaded)`
          : `Curated Offline & Federated Catalog (${App.masterBooks.length} local · loading catalog...)`;
      }
    }

    // Honest Catalogue Coverage & Distinction Strip (never fabricates 158M full texts)
    const covEl = document.getElementById('browse-coverage-strip');
    if (covEl) {
      const clusteredEditions = filtered.reduce((acc, b) => acc + (Array.isArray(b.editions) && b.editions.length ? b.editions.length : 1), 0);
      const readableCount = filtered.filter((b) => b.fullTextAvailable || b.availabilityStatus === 'full_text' || b.isCustom).length;
      const oaCount = filtered.filter((b) => b.availabilityStatus === 'open_access').length;
      const verifiedBundledOrRemote = filtered.filter((b) => b.verifiedComplete || b.bundledChapters || b.verifiedRemoteContent || b.isCustom).length;
      const topProviderNote = largestSingleProvider > 0
        ? `Provider matching index (largest active registry): ~${largestSingleProvider.toLocaleString()} records (not deduplicated across registries) · Auto-loaded batch ${App.globalSearchPage || 1}`
        : `Local archive: ${App.masterBooks.length} curated (${App.masterBooks.filter((b) => b.verifiedComplete || b.bundledChapters).length} complete bundled) + ${App.customBooks.length} imported`;
      covEl.innerHTML = `
        <span><strong>Honest Coverage:</strong> ${App.masterBooks.length} Local Curated · ${App.customBooks.length} Imported · ${loadedGlobalWorks} Loaded Global · ${filtered.length} Unique Works (${clusteredEditions} Editions) · ${readableCount} Public Domain/In-App Eligible (${verifiedBundledOrRemote} Verified Full Text) · ${oaCount} Open Access</span>
        <span>${topProviderNote}</span>
      `;
    }

    // Author Discovery Companion Strip for matching queries or active results
    const authComp = document.getElementById('browse-author-companion');
    if (authComp) {
      const topAuthors = Array.from(new Set(visibleSlice.slice(0, 24).map((b) => b.author).filter((a) => a && a !== 'Unknown Author'))).slice(0, 5);
      if (topAuthors.length > 0 && (App.activeSearchQuery || App.activeSearchGenre !== 'All')) {
        authComp.style.display = 'flex';
        authComp.innerHTML = `<span style="font-weight:700; color:var(--accent2);">Matching Authors:</span>` +
          topAuthors.map((aut) => `<button type="button" class="filter-chip" data-author="${escapeHtml(aut)}" onclick="HelixApp.openAuthorProfile(this.dataset.author)">${escapeHtml(aut)}</button>`).join('');
      } else {
        authComp.style.display = 'none';
      }
    }

    const grid = document.getElementById('browse-results-grid');
    if (grid) {
      const isList = App.browseViewMode === 'list';
      const chunkClass = isList ? 'books-list-view' : 'books-grid';
      if (App.isGlobalSearching && filtered.length === 0) {
        grid.className = chunkClass;
        grid.innerHTML = App.renderSkeletonGrid(8);
        App._renderedBrowseViewSig = '';
      } else if (visibleSlice.length > 0) {
        const chunkSize = App.browseChunkSize || 24;
        const chunks = [];
        for (let i = 0; i < visibleSlice.length; i += chunkSize) {
          chunks.push(visibleSlice.slice(i, i + chunkSize));
        }
        const renderChunkInner = (items) =>
          isList
            ? items.map(App.renderBookListRow).join('')
            : items.map((b) => App.renderBookCard(b, { showSave: true })).join('');

        const canAppendIncremental = filterViewSig === App._renderedBrowseViewSig && grid.classList.contains('browse-stream-root');
        if (!canAppendIncremental) {
          grid.className = isList ? 'browse-stream-root books-list-view' : 'browse-stream-root';
          App._browseChunkHtml.clear();
          grid.innerHTML = chunks
            .map((items, cIdx) => {
              const inner = renderChunkInner(items);
              App._browseChunkHtml.set(cIdx, inner);
              return `<div class="browse-virtual-chunk ${chunkClass}" data-chunk-idx="${cIdx}" data-chunk-len="${items.length}">${inner}</div>`;
            })
            .join('');
          App._renderedBrowseViewSig = filterViewSig;
        } else {
          chunks.forEach((items, cIdx) => {
            const inner = renderChunkInner(items);
            const prevInner = App._browseChunkHtml.get(cIdx);
            const existingChunk = grid.querySelector(`.browse-virtual-chunk[data-chunk-idx="${cIdx}"]`);
            if (!existingChunk) {
              App._browseChunkHtml.set(cIdx, inner);
              grid.insertAdjacentHTML(
                'beforeend',
                `<div class="browse-virtual-chunk ${chunkClass}" data-chunk-idx="${cIdx}" data-chunk-len="${items.length}">${inner}</div>`
              );
            } else if (prevInner !== inner || Number(existingChunk.dataset.chunkLen || 0) !== items.length) {
              App._browseChunkHtml.set(cIdx, inner);
              existingChunk.dataset.chunkLen = String(items.length);
              if (existingChunk.dataset.virtualized !== '1') {
                existingChunk.innerHTML = inner;
              }
            }
          });
        }
        App.observeLazyCardCovers();
        App.observeBrowseChunks();
        // Preload upcoming off-screen & buffered covers smoothly in background
        if (global.HelixAPI && typeof global.HelixAPI.preloadBookCovers === 'function') {
          const upcoming = filtered.slice(Math.max(0, visibleSlice.length - 12), visibleSlice.length + 24);
          setTimeout(() => global.HelixAPI.preloadBookCovers(upcoming, 16), 90);
        }
      } else {
        grid.className = chunkClass;
        App._renderedBrowseViewSig = '';
        const spellHint = (parsedQuery.cleanTerm && global.HelixAPI && typeof global.HelixAPI.suggestSpellCorrection === 'function')
          ? global.HelixAPI.suggestSpellCorrection(parsedQuery.cleanTerm, allVisiblePool)
          : '';
        const suggestionAction = spellHint
          ? `<div style="margin-top:0.75rem;"><button class="btn-secondary btn-sm" data-query="${escapeHtml(spellHint)}" onclick="HelixApp.searchQuery(this.dataset.query)">Did you mean "${escapeHtml(spellHint)}"?</button></div>`
          : '';
        grid.innerHTML = App.renderEmptyStateCard(
          'Catalog Compass · No Matches Found',
          'No Matching Editions Found',
          'Try another title, author, genre, or ISBN across our curated and federated registries.',
          'src/assets/images/empty-search-compass.svg',
          `${suggestionAction}<div style="margin-top:0.75rem;"><button type="button" class="btn-secondary btn-sm" onclick="HelixApp.browseByGenre('All')">Reset All Filters</button></div>`
        );
      }
    }

    // Related Genres & Contextual Semantic Recommendations Bar below results
    const relEl = document.getElementById('browse-related-strip');
    if (relEl && filtered.length > 0) {
      const topGenres = Array.from(new Set(visibleSlice.slice(0, 24).map((b) => b.genre || b.topic).filter(Boolean))).slice(0, 4);
      const contextualRecs = (semanticQuery && global.HelixSemanticSearch && typeof global.HelixSemanticSearch.getContextualRecommendations === 'function')
        ? global.HelixSemanticSearch.getContextualRecommendations(semanticQuery, pool, filtered, 3)
        : [];
      const recChipsHtml = contextualRecs.length > 0
        ? `<span style="font-weight:700; color:var(--gold); margin-left:0.5rem;">Related Reads:</span>` +
          contextualRecs.map((rb) => `<button type="button" class="filter-chip" data-book-id="${escapeHtml(rb.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">${escapeHtml(rb.title)}</button>`).join('')
        : '';
      if (topGenres.length > 0 || recChipsHtml) {
        relEl.style.display = 'flex';
        relEl.innerHTML = `<span style="font-weight:700; color:var(--accent2);">Related Subjects:</span>` +
          topGenres.map((g) => `<button type="button" class="filter-chip" data-genre="${escapeHtml(g)}" onclick="HelixApp.browseByGenre(this.dataset.genre)">${escapeHtml(g)} →</button>`).join('') +
          recChipsHtml +
          `<button type="button" class="filter-chip" onclick="HelixApp.navigate('universe')">Explore World Literature Atlas</button>`;
      } else {
        relEl.style.display = 'none';
      }
    } else if (relEl) {
      relEl.style.display = 'none';
    }

    const pagerEl = document.getElementById('browse-pagination-bar');
    if (pagerEl) {
      const remoteEnabled = (App.activeSearchProvider || 'All') !== 'Local' && (App.activeSearchAvailability || 'All') !== 'imported';
      if (App.isGlobalSearching || App._prefetchInFlight) {
        pagerEl.innerHTML = `<span class="browse-auto-status" style="display:inline-flex; align-items:center; gap:0.55rem; font-size:0.82rem; color:var(--text2);"><span class="loading-spinner-ring" aria-hidden="true"></span><span>Fetching more editions automatically...</span></span>`;
      } else if (hasBufferedMore || (remoteEnabled && App.hasMoreGlobalPages)) {
        pagerEl.innerHTML = `<span class="browse-auto-status" style="font-size:0.8rem; color:var(--text3);">Scroll to explore · next catalog batches prefetched automatically (${visibleSlice.length} of ${filtered.length} loaded shown)</span>`;
      } else if (remoteEnabled && filtered.length > 0) {
        pagerEl.innerHTML = `<span class="browse-auto-status" style="font-size:0.78rem; color:var(--text3);">All ${filtered.length} available matching editions loaded across active open registries</span>`;
      } else {
        pagerEl.innerHTML = '';
      }
    }

    if (activeQuerySig !== App.lastGlobalQuery) {
      App.globalSearchPage = 1;
      App.hasMoreGlobalPages = true;
      App.runLiveGlobalSearch(App.activeSearchQuery || '', 1, false, activeQuerySig);
    }
    App.initBrowseInfiniteScroll();
    App.scheduleBrowsePrefetchAhead();
  };

  App.observeBrowseChunks = function () {
    const grid = document.getElementById('browse-results-grid');
    if (!grid || typeof IntersectionObserver === 'undefined') return;
    const chunks = Array.from(grid.querySelectorAll('.browse-virtual-chunk'));
    if (chunks.length <= 4) return;
    if (!App._browseChunkObserver) {
      App._browseChunkObserver = new IntersectionObserver((entries) => {
        const allChunks = grid.querySelectorAll('.browse-virtual-chunk');
        if (allChunks.length <= 4) return;
        entries.forEach((entry) => {
          const el = entry.target;
          const idx = Number(el.dataset.chunkIdx);
          if (entry.isIntersecting) {
            if (el.dataset.virtualized === '1') {
              const saved = App._browseChunkHtml.get(idx);
              if (saved) el.innerHTML = saved;
              delete el.dataset.virtualized;
              el.style.minHeight = '';
              App.observeLazyCardCovers();
            }
          } else if (el.dataset.virtualized !== '1' && idx < allChunks.length - 2) {
            const h = el.offsetHeight;
            if (h > 120) {
              el.style.minHeight = `${h}px`;
              el.dataset.virtualized = '1';
              el.innerHTML = '';
            }
          }
        });
      }, { rootMargin: '1600px 0px' });
    }
    chunks.forEach((ch) => App._browseChunkObserver.observe(ch));
  };

  App.scheduleBrowsePrefetchAhead = function () {
    if (App.currentPage !== 'browse' || App.isGlobalSearching || !App.hasMoreGlobalPages) return;
    if ((App.activeSearchProvider || 'All') === 'Local' || (App.activeSearchAvailability || 'All') === 'imported') return;
    if (!global.HelixAPI || typeof global.HelixAPI.prefetchCatalogPage !== 'function') return;
    clearTimeout(App._prefetchTimer);
    App._prefetchTimer = setTimeout(async () => {
      if (App.currentPage !== 'browse' || App.isGlobalSearching || App._prefetchInFlight || !App.hasMoreGlobalPages) return;
      const nextPage = (App.globalSearchPage || 1) + 1;
      App._prefetchInFlight = true;
      const sigBefore = App.lastGlobalQuery;
      try {
        const prefetched = await global.HelixAPI.prefetchCatalogPage(App.activeSearchQuery || '', {
          browseMode: !App.activeSearchQuery,
          page: nextPage,
          field: App.activeSearchField || 'all',
          provider: App.activeSearchProvider || 'all',
          language: App.activeSearchLanguage || 'All',
          yearRange: App.activeSearchYearRange || 'All',
          genre: App.activeSearchGenre || 'All',
          country: App.activeSearchCountry || 'All',
          availability: App.activeSearchAvailability || 'All'
        });
        if (sigBefore === App.lastGlobalQuery && Array.isArray(prefetched) && prefetched.length > 0) {
          App.mergeDynamicBooks(prefetched);
          App.globalSearchPage = Math.max(App.globalSearchPage || 1, nextPage);
          App.hasMoreGlobalPages = global.HelixAPI.getLastSearchHasMore ? global.HelixAPI.getLastSearchHasMore() : prefetched.length > 0;
          if (App.currentPage === 'browse') App.renderBrowsePage();
        }
      } catch (_) {
      } finally {
        App._prefetchInFlight = false;
      }
    }, 380);
  };

  App.advanceBrowseStream = function () {
    if (App.currentPage !== 'browse') return;
    const filteredTotal = Number(App._lastFilteredCount || 0);
    if (App.browseRenderLimit < filteredTotal) {
      App.browseRenderLimit += App.browseChunkSize || 24;
      App.renderBrowsePage();
    }
    const remoteEnabled = (App.activeSearchProvider || 'All') !== 'Local' && (App.activeSearchAvailability || 'All') !== 'imported';
    const bufferedRemaining = Math.max(0, filteredTotal - (App.browseRenderLimit || 36));
    if (remoteEnabled && App.hasMoreGlobalPages && !App.isGlobalSearching && bufferedRemaining < 36) {
      App.loadMoreGlobalResults();
    }
  };

  App.initBrowseInfiniteScroll = function () {
    const sentinel = document.getElementById('browse-infinite-sentinel');
    if (sentinel && typeof IntersectionObserver !== 'undefined' && !App._browseInfiniteObserver) {
      App._browseInfiniteObserver = new IntersectionObserver((entries) => {
        const ent = entries[0];
        if (!ent || !ent.isIntersecting) return;
        if (App.currentPage !== 'browse') return;
        App.advanceBrowseStream();
      }, { rootMargin: '900px 0px' });
      App._browseInfiniteObserver.observe(sentinel);
    }
    if (!App._browseScrollBound) {
      App._browseScrollBound = true;
      window.addEventListener('scroll', () => {
        if (App.currentPage !== 'browse') return;
        clearTimeout(App._browseScrollTimer);
        App._browseScrollTimer = setTimeout(() => {
          if (App.currentPage !== 'browse') return;
          const docH = document.documentElement.scrollHeight || 0;
          if (window.scrollY + window.innerHeight >= docH - 950) {
            App.advanceBrowseStream();
          }
        }, 120);
      }, { passive: true });
    }
  };

  App.loadMoreGlobalResults = async function () {
    if (App.isGlobalSearching) return;
    if ((App.activeSearchProvider || 'All') === 'Local' || (App.activeSearchAvailability || 'All') === 'imported') return;
    if (!App.hasMoreGlobalPages) return;
    App.globalSearchPage = (App.globalSearchPage || 1) + 1;
    App.browsePageSize = Math.min(240, Math.max(App.browsePageSize, App.globalSearchPage * 24));
    App.browseRenderLimit = Math.max(App.browseRenderLimit || 36, App.globalSearchPage * 24);
    await App.runLiveGlobalSearch(App.activeSearchQuery || '', App.globalSearchPage, true);
  };

  App.runLiveGlobalSearch = async function (query, page = 1, append = false, querySig = '') {
    const activeSig = querySig || `${query || ''}::${App.activeSearchField || 'all'}::${App.activeSearchGenre || 'All'}::${App.activeSearchProvider || 'All'}::${App.activeSearchLanguage || 'All'}::${App.activeSearchYearRange || 'All'}::${App.activeSearchCountry || 'All'}::${App.activeSearchAvailability || 'All'}`;
    App.lastGlobalQuery = activeSig;
    if ((App.activeSearchProvider || 'All') === 'Local' || (App.activeSearchAvailability || 'All') === 'imported') {
      App.isGlobalSearching = false;
      App.hasMoreGlobalPages = false;
      return;
    }
    App.isGlobalSearching = true;
    const ind = document.getElementById('browse-global-status');
    if (ind) {
      ind.style.display = 'block';
      ind.textContent = query
        ? `Querying federated registries (Open Library, Project Gutenberg, Internet Archive, Wikisource, OpenAlex, Crossref, Apple & Google Books)...`
        : `Exploring global open registries (Open Library, Project Gutenberg, Internet Archive, Wikisource, Wikimedia Commons, Standard Ebooks, OpenAlex, Crossref, OpenStax, Open Textbook Library, ERIC, Apple Books)...`;
    }
    if (App.searchAbort) App.searchAbort.abort();
    App.searchAbort = new AbortController();
    const beforeRunIds = append ? new Set((App.dynamicSearchCache || []).map((x) => x.id)) : new Set();

    try {
      const results = await global.HelixAPI.searchGlobalCatalog(
        query || '',
        App.searchAbort.signal,
        (partial) => {
          if (activeSig !== App.lastGlobalQuery) return;
          if (append) {
            const added = App.mergeDynamicBooks(partial);
            if (added > 0) App.renderBrowsePage();
          } else {
            App.dynamicSearchCache = [];
            App.mergeDynamicBooks(partial);
            App.renderBrowsePage();
          }
        },
        {
          browseMode: !query,
          page,
          field: App.activeSearchField || 'all',
          provider: App.activeSearchProvider || 'all',
          language: App.activeSearchLanguage || 'All',
          yearRange: App.activeSearchYearRange || 'All',
          genre: App.activeSearchGenre || 'All',
          country: App.activeSearchCountry || 'All',
          availability: App.activeSearchAvailability || 'All'
        }
      );
      if (activeSig !== App.lastGlobalQuery) return;
      const providersHaveMore = global.HelixAPI && typeof global.HelixAPI.getLastSearchHasMore === 'function'
        ? global.HelixAPI.getLastSearchHasMore()
        : false;
      if (append) {
        App.mergeDynamicBooks(results);
        const netAdded = results.filter((x) => !beforeRunIds.has(x.id)).length;
        App.hasMoreGlobalPages = netAdded > 0 || providersHaveMore;
      } else {
        App.dynamicSearchCache = [];
        App.mergeDynamicBooks(results);
        App.hasMoreGlobalPages = results.length > 0 && (providersHaveMore || results.length >= 8);
        if (activeSig === App.DEFAULT_BROWSE_SIG) {
          App.hydrateCatalogueFromStorage().catch(() => {});
        }
      }
      App.isGlobalSearching = false;
      if (ind) {
        const stats = global.HelixAPI.getLastProviderStats ? global.HelixAPI.getLastProviderStats() : {};
        const okSummaries = Object.entries(stats)
          .filter(([, s]) => s && s.ok && s.totalFound > 0)
          .map(([p, s]) => `${p}: ${Number(s.totalFound).toLocaleString()} indexed`);
        const degraded = Object.entries(stats)
          .filter(([, s]) => s && !s.ok && s.error)
          .map(([p, s]) => `${p} (${s.error})`);
        if (okSummaries.length > 0 || degraded.length > 0) {
          ind.style.display = 'block';
          ind.textContent = `${okSummaries.length ? 'Live external index counts · ' + okSummaries.join(' · ') : 'Federated search completed'}${degraded.length ? ' | Unavailable/limited: ' + degraded.join(', ') : ''}`;
        } else {
          ind.style.display = 'none';
        }
      }
      App.renderBrowsePage();
    } catch (_) {
      App.isGlobalSearching = false;
      if (ind) ind.style.display = 'none';
    }
  };

  // ── BOOK DETAILS PAGE ──
  App.openBookDetails = async function (bookId) {
    const book = App.findBookById(bookId);
    if (!book) return;

    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'Books', 'BOOK_DETAILS_OPEN', `Opened book details (${book.id})`, {
        meta: { id: book.id, source: book.contentSource || book.source || 'Catalog' }
      });
    }

    // Record in Recently Opened
    if (!App.state.recentBooks) App.state.recentBooks = [];
    App.state.recentBooks = [bookId, ...App.state.recentBooks.filter((id) => id !== bookId)].slice(0, 12);
    App.saveCurrentState();

    const target = document.getElementById('book-detail-target');
    if (!target) return;

    const cover = global.HelixAPI.resolveCoverUrl(book, 'L');
    const fallbackBg = global.HelixSecurity.getFallbackCoverSvg(book.title, book.author, book.topic);
    const inLibrary = (App.state.libraryBooks || []).includes(bookId) || (App.state.reading || []).includes(bookId) || Boolean(book.isCustom);
    const inWant = (App.state.wantToRead || []).includes(bookId);
    const isFav = (App.state.favorites || []).includes(bookId);
    const isDone = (App.state.completed || []).includes(bookId);

    const yearStr = book.year < 0 ? `${Math.abs(book.year)} BC` : (book.year || 'Unknown');
    const pubInfo = `${yearStr}${book.source ? ' · ' + book.source : ''}${book.isbn ? ' · ISBN ' + book.isbn : ''}`;

    // Check if full text is cached/available to show actual vs estimated duration
    let durationText = `Estimated ~${Math.max(0.5, Math.round(((book.pages || 240) / 45) * 10) / 10)} hrs (from ${book.pages || 240} pages)`;
    if (book.chapters && book.chapters.length > 0) {
      const wc = book.chapters.reduce((a, c) => a + (c.paragraphs || []).join(' ').split(/\s+/).filter(Boolean).length, 0);
      durationText = `Actual ~${Math.max(1, Math.round(wc / 220))} min (${wc.toLocaleString()} words)`;
    } else {
      const cached = await global.HelixStorage.getBookText(book.id);
      if (cached && cached.chapters) {
        const wc = cached.chapters.reduce((a, c) => a + (c.paragraphs || []).join(' ').split(/\s+/).filter(Boolean).length, 0);
        if (wc > 50) durationText = `Actual ~${Math.max(1, Math.round(wc / 220))} min (${wc.toLocaleString()} words cached)`;
      }
    }

    const formats = (book.availableFormats && book.availableFormats.length) ? book.availableFormats.join(', ') : 'In-App Reader';
    const copyrightInfo = book.licenceInfo || (book.isCustom
      ? 'Personal Imported Document'
      : (book.public_domain ? `${book.copyrightScope || 'Public Domain'}` : 'Copyrighted Edition (Preview / Library Borrow)'));
    const contentSource = book.contentSource || book.source || 'Catalog Metadata';
    const translatorLine = book.translator ? ` · trans. ${book.translator}` : '';
    const coverDesc = global.HelixCoverResolver
      ? global.HelixCoverResolver.getImmediateCoverDescriptor(book, 'L')
      : { url: cover, source: book.coverSource || 'Open Library', attribution: book.coverAttribution || '' };

    const availText = global.HelixCatalog.getAvailabilityLabel
      ? global.HelixCatalog.getAvailabilityLabel(book)
      : 'Preview Available';

    const allBooks = [...App.masterBooks, ...App.customBooks];
    const normTa = `${book.title.toLowerCase().replace(/[^a-z0-9]+/g, '')}::${book.author.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
    const siblingEditions = [...allBooks, ...(App.dynamicSearchCache || [])]
      .filter((b) => `${b.title.toLowerCase().replace(/[^a-z0-9]+/g, '')}::${b.author.toLowerCase().replace(/[^a-z0-9]+/g, '')}` === normTa)
      .map((b) => ({
        id: b.id,
        editionId: b.editionId || b.olid || b.id,
        isbn: b.isbn || '',
        olid: b.olid || '',
        gutenbergId: b.gutenbergId || b.gutenberg_id || null,
        wikisourceTitle: b.wikisourceTitle || b.wikisource_title || '',
        archiveId: b.archiveId || b.archive_id || '',
        publisher: b.publisher || b.contentSource || b.source || '',
        year: b.publicationYear || b.year || '',
        language: b.language || 'English',
        contentSource: b.contentSource || b.source || 'Catalog',
        availabilityStatus: b.availabilityStatus,
        availabilityLabel: global.HelixCatalog.getAvailabilityLabel ? global.HelixCatalog.getAvailabilityLabel(b) : availText,
        coverUrl: b.coverUrl || '',
        googleInfoUrl: b.googleInfoUrl || '',
        purchaseUrl: b.purchaseUrl || '',
        priceLabel: b.priceLabel || '',
        openAccessUrl: b.openAccessUrl || '',
        doiUrl: b.doiUrl || '',
        ol_work_url: b.ol_work_url || ''
      }));
    const rawEditions = Array.isArray(book.editions) && book.editions.length > 0 ? [...book.editions, ...siblingEditions] : siblingEditions;
    const editionsList = [];
    const seenEdKeys = new Set();
    for (const ed of rawEditions) {
      const k = `${ed.editionId || ed.id}::${ed.isbn || ''}::${ed.contentSource || ''}`;
      if (!seenEdKeys.has(k)) {
        seenEdKeys.add(k);
        editionsList.push(ed);
      }
    }
    book._resolvedEditions = editionsList;
    const activeEdIdx = Math.max(0, editionsList.findIndex((e) => e.id === book.id || (book.editionId && e.editionId === book.editionId)));
    const sameAuthor = allBooks.filter((b) => b.id !== book.id && b.author.toLowerCase() === book.author.toLowerCase()).slice(0, 6);
    const similarBooks = allBooks.filter((b) => b.id !== book.id && b.topic === book.topic && b.author.toLowerCase() !== book.author.toLowerCase()).slice(0, 6);
    const legalLinks = global.HelixAPI.buildLegalLinks(book);
    const collections = App.state.collections || [];

    const buildAttrHtml = (desc) => {
      if (!desc || !desc.source) return '';
      const label = desc.attribution || desc.source;
      const safeHref = desc.sourceUrl ? sanitizeUrl(desc.sourceUrl) : '';
      return safeHref
        ? `Cover: <a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="color:var(--accent); text-decoration:underline;">${escapeHtml(label)}</a>`
        : `Cover: ${escapeHtml(label)}`;
    };

    const genreArtMap = {
      Fantasy: 'src/assets/images/genre-fantasy.jpg',
      Mystery: 'src/assets/images/genre-mystery.jpg',
      Romance: 'src/assets/images/genre-romance.jpg',
      Science: 'src/assets/images/genre-scifi.jpg',
      'Science Fiction': 'src/assets/images/genre-scifi.jpg',
      Technology: 'src/assets/images/genre-scifi.jpg',
      History: 'src/assets/images/genre-history.jpg',
      Biography: 'src/assets/images/genre-history.jpg',
      Economics: 'src/assets/images/genre-history.jpg',
      Horror: 'src/assets/images/genre-horror.jpg',
      Philosophy: 'src/assets/images/genre-philosophy.jpg',
      Education: 'src/assets/images/genre-philosophy.jpg',
      Psychology: 'src/assets/images/genre-philosophy.jpg',
      Adventure: 'src/assets/images/genre-adventure.jpg',
      Fiction: 'src/assets/images/hero-observatory.jpg',
      'World Literature': 'src/assets/images/world-cartography.jpg'
    };
    const genreBackdrop = genreArtMap[book.topic] || genreArtMap[book.genre] || 'src/assets/images/hero-observatory.jpg';

    target.innerHTML = `
      <button class="btn-secondary btn-sm" onclick="HelixApp.navigate('home')" style="margin-bottom:1.25rem;">← Back to Home</button>

      <div class="detail-hero-card detail-showcase-stage">
        <div class="detail-atelier-aura" style="background-image:url('${genreBackdrop}');" aria-hidden="true"></div>
        <div class="detail-atelier-vignette" aria-hidden="true"></div>
        <div class="detail-cover-col">
          <img id="detail-cover-img" style="display:none;" src="${cover}" alt="Cover of ${escapeHtml(book.title)}" data-book-id="${escapeHtml(book.id)}" data-size="L" data-isbn="${escapeHtml(book.isbn || '')}" data-title="${escapeHtml(book.title)}" data-author="${escapeHtml(book.author)}" data-topic="${escapeHtml(book.topic)}" onload="HelixAPI.onCoverLoad(this)" onerror="HelixAPI.onCoverError(this)" />
          <div id="detail-3d-tome" class="detail-3d-tome detail-3d-showcase" title="Drag to orbit 3D hardcover edition"></div>
          <div class="detail-3d-controls" role="group" aria-label="Rotate 3D hardcover inspection angle">
            <button type="button" class="filter-chip detail-angle-btn active" onclick="HelixApp.setDetail3DAngle(-0.42, 0.08, this)">Front Cover</button>
            <button type="button" class="filter-chip detail-angle-btn" onclick="HelixApp.setDetail3DAngle(1.18, 0.06, this)">Spine Craft</button>
            <button type="button" class="filter-chip detail-angle-btn" onclick="HelixApp.setDetail3DAngle(-1.22, 0.06, this)">Paper Edges</button>
          </div>
          <div class="detail-3d-hint">Drag anywhere on the tome to rotate 360°</div>
          <span class="status-tag ${book.public_domain || book.isCustom ? '' : 'preview'}" style="font-size:0.74rem; padding:0.25rem 0.7rem;">
            ${escapeHtml(copyrightInfo)}
          </span>
          <div id="detail-cover-attribution" style="font-size:0.72rem; color:var(--text3); margin-top:0.2rem; text-align:center; line-height:1.4;">${buildAttrHtml(coverDesc)}</div>
        </div>

        <div class="detail-editorial-col">
          <div class="detail-genre-eyebrow">${escapeHtml(book.topic)} · ${escapeHtml(availText)}</div>
          <h1 class="detail-display-title">${escapeHtml(book.title)}</h1>
          <div class="detail-byline">
            by <button type="button" class="detail-author-btn" data-author="${escapeHtml(book.author)}" onclick="HelixApp.openAuthorProfile(this.dataset.author)">${escapeHtml(book.author)}</button>
            <span class="detail-byline-dot" aria-hidden="true">·</span>
            <span>${escapeHtml(pubInfo + translatorLine)}</span>
          </div>

          <div class="detail-fact-strip" aria-label="Book Summary Attributes">
            <span class="detail-fact-pill">${escapeHtml(book.language || 'English')}</span>
            <span class="detail-fact-pill">${escapeHtml(durationText)}</span>
            <span class="detail-fact-pill">${escapeHtml(formats)}</span>
          </div>

          <p class="detail-summary-prose">${escapeHtml(book.summary || 'No description available for this edition.')}</p>

          <div class="detail-actions">
            ${(() => {
              const safeBookId = escapeHtml(book.id);
              const isInAppFull = Boolean(book.isCustom || book.availabilityStatus === 'full_text' || (book.public_domain && (book.verifiedComplete || book.bundledChapters || book.gutenberg_id || book.wikisource_title || book.archive_id)));
              if (isInAppFull) {
                return `<button class="btn-primary detail-read-cta" data-book-id="${safeBookId}" onclick="HelixApp.launchBookWithTransition(this.dataset.bookId)">Read Full Book</button>`;
              }
              if (availText === 'Open Access') {
                const oaHref = sanitizeUrl(book.openAccessUrl || book.ol_work_url || book.doiUrl || (legalLinks[0] && legalLinks[0].url) || '');
                return (oaHref
                  ? `<a class="btn-primary detail-read-cta" href="${escapeHtml(oaHref)}" target="_blank" rel="noopener noreferrer">↗ Read Open Access</a>`
                  : `<button class="btn-primary detail-read-cta" data-book-id="${safeBookId}" onclick="HelixApp.launchBookWithTransition(this.dataset.bookId)">Read Open Access</button>`) +
                  (oaHref ? `<button class="btn-secondary" data-book-id="${safeBookId}" onclick="HelixApp.launchBookWithTransition(this.dataset.bookId)">Edition Overview</button>` : '');
              }
              if (availText === 'Borrow Available') {
                const borrowHref = sanitizeUrl((book.archive_id ? `https://archive.org/details/${encodeURIComponent(book.archive_id)}` : '') || book.ol_work_url || (legalLinks[0] && legalLinks[0].url) || '');
                return (borrowHref ? `<a class="btn-primary detail-read-cta" href="${escapeHtml(borrowHref)}" target="_blank" rel="noopener noreferrer">↗ Borrow Edition</a>` : '') +
                  `<button class="btn-secondary" data-book-id="${safeBookId}" onclick="HelixApp.launchBookWithTransition(this.dataset.bookId)">Read Overview</button>`;
              }
              if (availText === 'Purchase Available') {
                const buyHref = sanitizeUrl(book.purchaseUrl || (legalLinks[0] && legalLinks[0].url) || '');
                const buyLbl = book.priceLabel ? `Purchase Edition (${book.priceLabel})` : 'Purchase Edition';
                return (buyHref ? `<a class="btn-primary detail-read-cta" href="${escapeHtml(buyHref)}" target="_blank" rel="noopener noreferrer">↗ ${escapeHtml(buyLbl)}</a>` : '') +
                  `<button class="btn-secondary" data-book-id="${safeBookId}" onclick="HelixApp.launchBookWithTransition(this.dataset.bookId)">Edition Synopsis</button>`;
              }
              if (availText === 'Metadata Only') {
                const metaHref = sanitizeUrl(book.doiUrl || book.ol_work_url || (legalLinks[0] && legalLinks[0].url) || `https://openlibrary.org/search?q=${encodeURIComponent(book.title + ' ' + book.author)}`);
                return `<a class="btn-primary detail-read-cta" href="${escapeHtml(metaHref)}" target="_blank" rel="noopener noreferrer">↗ Inspect Catalog Record</a>`;
              }
              return `<button class="btn-primary detail-read-cta" data-book-id="${safeBookId}" onclick="HelixApp.launchBookWithTransition(this.dataset.bookId)">Read Preview</button>` +
                (legalLinks[0] ? `<a class="btn-secondary" href="${escapeHtml(sanitizeUrl(legalLinks[0].url))}" target="_blank" rel="noopener noreferrer">↗ ${escapeHtml(legalLinks[0].label)}</a>` : '');
            })()}
            <button class="btn-secondary detail-save-cta" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.toggleLibraryMembership(this.dataset.bookId)">${inLibrary ? '✓ Saved in Library' : '+ Save to Library'}</button>
            <button class="btn-secondary" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.openUniverseForBook(this.dataset.bookId)">🌌 Explore in Universe</button>
          </div>

          <div class="detail-secondary-actions">
            <button class="btn-secondary btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.toggleWantToRead(this.dataset.bookId)">${inWant ? '✓ Want to Read' : '+ Want to Read'}</button>
            ${
              book.public_domain || book.isCustom
                ? `<span id="detail-offline-ctrl"><button class="btn-gold btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.startOfflineDownload(this.dataset.bookId)">⬇ Save Offline</button></span>
                   <button class="btn-secondary btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.handleLegalDownload(this.dataset.bookId)">Export File</button>`
                : ''
            }
            <button class="btn-secondary btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.toggleFavorite(this.dataset.bookId, false)">${isFav ? '♥ Favorited' : '♡ Favorite'}</button>
            <button class="btn-secondary btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixApp.toggleCompleted(this.dataset.bookId)">${isDone ? '✓ Completed' : 'Mark Completed'}</button>
            <button class="btn-secondary btn-sm" data-book-id="${escapeHtml(book.id)}" onclick="HelixTools.openCitationModal(this.dataset.bookId)">Cite</button>
            ${
              collections.length > 0
                ? `<select class="editorial-select" aria-label="Add to collection" data-book-id="${escapeHtml(book.id)}" onchange="if(this.value){ HelixApp.addBookToCollection(this.value, this.dataset.bookId); this.value=''; }">
                     <option value="">+ Collection...</option>
                     ${collections.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}
                   </select>`
                : ''
            }
          </div>

          <details class="detail-tech-accordion">
            <summary class="detail-tech-summary">
              <span>Bibliographic Specification, Editions (${editionsList.length || 1}) &amp; Provenance</span>
              <span class="detail-tech-summary-hint">${escapeHtml(contentSource)} · Expand ▾</span>
            </summary>
            <div class="detail-meta-grid">
              <div class="meta-cell"><div class="meta-cell-label">Publication Info</div><div class="meta-cell-val">${escapeHtml(pubInfo + translatorLine)}${book.publisher ? ` · ${escapeHtml(book.publisher)}` : ''}</div></div>
              <div class="meta-cell">
                <div class="meta-cell-label">Editions &amp; Identifiers (${editionsList.length || 1})</div>
                <div class="meta-cell-val">${escapeHtml([book.editionId, book.olid ? `OL:${book.olid}` : '', book.gutenbergId ? `PG #${book.gutenbergId}` : '', book.isbn ? `ISBN ${book.isbn}` : ''].filter(Boolean).join(' · ') || book.id)}</div>
                ${editionsList.length > 1 ? `
                  <select id="detail-edition-select" class="editorial-select" aria-label="Select book edition" style="width:100%; margin-top:0.4rem; padding:0.3rem 0.45rem; font-size:0.75rem;" data-book-id="${escapeHtml(book.id)}" onchange="HelixApp.switchBookEdition(this.dataset.bookId, Number(this.value))">
                    ${editionsList.map((ed, idx) => `<option value="${idx}" ${idx === activeEdIdx ? 'selected' : ''}>${escapeHtml(ed.contentSource)} · ${escapeHtml(ed.year || '')} ${ed.isbn ? '(ISBN ' + escapeHtml(ed.isbn) + ')' : ''} — ${escapeHtml(ed.availabilityLabel)}</option>`).join('')}
                  </select>` : ''}
              </div>
              <div class="meta-cell"><div class="meta-cell-label">Available Languages</div><div class="meta-cell-val">${escapeHtml(book.language || 'English')}</div></div>
              <div class="meta-cell"><div class="meta-cell-label">Reading Duration</div><div class="meta-cell-val">${escapeHtml(durationText)}</div></div>
              <div class="meta-cell"><div class="meta-cell-label">Available Formats</div><div class="meta-cell-val">${escapeHtml(formats)}</div></div>
              <div class="meta-cell"><div class="meta-cell-label">Availability</div><div class="meta-cell-val">${escapeHtml(availText)}</div></div>
              <div class="meta-cell"><div class="meta-cell-label">Copyright / Licence</div><div class="meta-cell-val">${escapeHtml(copyrightInfo)}</div></div>
              <div class="meta-cell"><div class="meta-cell-label">Content &amp; Cover Source</div><div id="detail-cover-source-val" class="meta-cell-val">${escapeHtml(contentSource)} · ${escapeHtml(coverDesc.source)}</div></div>
            </div>
            ${
              legalLinks.length > 0
                ? `<div style="margin-top:0.85rem; display:flex; flex-wrap:wrap; gap:0.45rem; align-items:center;">
                     <span style="font-size:0.74rem; color:var(--text3); font-weight:700;">Verified Sources:</span>
                     ${legalLinks.map((l) => `<a class="filter-chip" style="font-size:0.74rem; padding:0.2rem 0.6rem;" href="${sanitizeUrl(l.url)}" target="_blank" rel="noopener noreferrer">↗ ${escapeHtml(l.label)}</a>`).join('')}
                   </div>`
                : ''
            }
          </details>
        </div>
      </div>

      <div class="detail-two-col">
        <div>
          <div class="home-chapter-eyebrow">Opening Leaf</div>
          <h3 class="section-heading" style="margin-bottom:0.8rem;">Opening Preview</h3>
          <div class="excerpt-box excerpt-folio-sheet">${escapeHtml(book.excerpt || book.summary || 'Click Read Full Book above to open this edition.')}</div>
        </div>
        <div>
          <div class="home-chapter-eyebrow">Scholar Check</div>
          <h3 class="section-heading" style="margin-bottom:0.8rem;">Comprehension Challenge</h3>
          <div id="quiz-box-target"></div>
        </div>
      </div>

      ${
        sameAuthor.length > 0
          ? `<section class="shelf-section detail-related-section">
               <div class="section-header">
                 <div>
                   <div class="home-chapter-eyebrow">Author Bibliography</div>
                   <h3 class="section-heading">More by ${escapeHtml(book.author)}</h3>
                 </div>
               </div>
               <div class="shelf-row helix-hardcover-gallery">${sameAuthor.map(App.renderBookCard).join('')}</div>
             </section>`
          : ''
      }

      ${
        similarBooks.length > 0
          ? `<section class="shelf-section detail-related-section">
               <div class="section-header">
                 <div>
                   <div class="home-chapter-eyebrow">Companion Shelves</div>
                   <h3 class="section-heading">Curated in ${escapeHtml(book.topic)}</h3>
                 </div>
               </div>
               <div class="shelf-row helix-hardcover-gallery">${similarBooks.map(App.renderBookCard).join('')}</div>
             </section>`
          : ''
      }
    `;

    App.navigate('book', true);
    if (window.history && window.history.replaceState) {
      try { window.history.replaceState(null, '', `#book/${encodeURIComponent(book.id)}`); } catch (_) {}
    }
    if (global.HelixTools && typeof global.HelixTools.renderQuiz === 'function') {
      global.HelixTools.renderQuiz(book);
    }

    // Async cover resolution upgrade for detail view ONLY if initial descriptor is fallback (onerror handles broken URLs)
    if (global.HelixCoverResolver && !book.isCustom && coverDesc.source === 'Typography Fallback') {
      global.HelixCoverResolver.resolveBookCoverAsync(book, 'L').then((resolved) => {
        const imgEl = document.getElementById('detail-cover-img');
        if (!imgEl || imgEl.dataset.bookId !== String(book.id) || !resolved || !resolved.url) return;
        if (resolved.url !== imgEl.getAttribute('src')) {
          imgEl.src = resolved.url;
        }
        const attrEl = document.getElementById('detail-cover-attribution');
        if (attrEl) attrEl.innerHTML = buildAttrHtml(resolved);
        const srcCell = document.getElementById('detail-cover-source-val');
        if (srcCell) srcCell.textContent = `${contentSource} · ${resolved.source}`;
      }).catch(() => {});
    }

    if (book.public_domain && !book.isCustom) {
      App.refreshOfflineDetailButton(book.id);
    }

    // Live Universal Book Access Resolver (verifies local/Wikisource/IA full text for federated editions)
    if (global.HelixAPI && typeof global.HelixAPI.resolveUniversalAccess === 'function' && !book.isCustom && !book.verifiedComplete) {
      global.HelixAPI.resolveUniversalAccess(book, App.masterBooks).then((resolved) => {
        if (!resolved || document.getElementById('detail-cover-img')?.dataset?.bookId !== String(book.id)) return;
        const primaryEl = document.querySelector('#book-detail-target .detail-actions .btn-primary');
        const availCells = document.querySelectorAll('#book-detail-target .meta-cell');
        if (resolved.canReadInApp) {
          availCells.forEach((cell) => {
            if (cell.textContent.includes('Availability')) {
              const v = cell.querySelector('.meta-cell-val');
              if (v) v.textContent = `${resolved.label} (${resolved.source})`;
            }
          });
          if (primaryEl && primaryEl.tagName === 'A') {
            const readBtn = document.createElement('button');
            readBtn.type = 'button';
            readBtn.className = 'btn-primary detail-read-cta';
            readBtn.dataset.bookId = book.id;
            readBtn.textContent = 'Read Full Book';
            readBtn.onclick = () => App.launchBookWithTransition(book.id);
            primaryEl.parentNode.insertBefore(readBtn, primaryEl);
            primaryEl.className = 'btn-secondary';
          } else if (primaryEl && primaryEl.tagName === 'BUTTON') {
            primaryEl.textContent = 'Read Full Book';
          }
          const eyebrowEl = document.querySelector('#book-detail-target .detail-genre-eyebrow');
          if (eyebrowEl) {
            eyebrowEl.textContent = `${book.topic} · ${resolved.label || 'Full Book Available'}`;
          }
        }
      }).catch(() => {});
    }

    // Mount interactive 3D bound edition viewer on Book Details
    const mountDetail3D = () => {
      const box = document.getElementById('detail-3d-tome');
      if (!box || !global.Helix3D) return;
      global.Helix3D.mountBookShowcase(box, {
        key: 'detail-tome',
        hero: true,
        coverUrl: cover,
        title: book.title,
        author: book.author
      }).then((h) => {
        App._detail3dHandle = h;
      });
    };
    if (global.Helix3D) mountDetail3D();
    else window.addEventListener('helix-3d-ready', mountDetail3D, { once: true });
  };

  App.setDetail3DAngle = function (ry, rx, btnEl) {
    if (App._detail3dHandle && typeof App._detail3dHandle.setAngle === 'function') {
      App._detail3dHandle.setAngle(ry, rx);
    }
    if (btnEl && btnEl.parentElement) {
      btnEl.parentElement.querySelectorAll('.detail-angle-btn').forEach((b) => b.classList.toggle('active', b === btnEl));
    }
  };

  App.launchBookWithTransition = function (bookId) {
    const stage = document.getElementById('detail-3d-tome');
    const reduced = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!stage || reduced) {
      global.HelixReader.openBook(bookId);
      return;
    }
    stage.classList.add('is-opening-book');
    setTimeout(() => {
      stage.classList.remove('is-opening-book');
      global.HelixReader.openBook(bookId);
    }, 240);
  };

  App._offlineAbortMap = new Map();

  App.refreshOfflineDetailButton = async function (bookId) {
    const ctrl = document.getElementById('detail-offline-ctrl');
    if (!ctrl) return;
    const saved = await global.HelixStorage.getBookText(bookId);
    const safeId = escapeHtml(bookId);
    if (saved && saved.chapters && saved.chapters.length > 0) {
      const kb = Math.max(1, Math.round((saved.byteLength || 0) / 1024));
      ctrl.innerHTML = `<button class="btn-secondary" data-book-id="${safeId}" onclick="HelixApp.removeOfflineBook(this.dataset.bookId)" title="Saved locally in IndexedDB (${kb} KB)">✓ Saved Offline (${kb} KB) · Remove</button>`;
    } else {
      ctrl.innerHTML = `<button class="btn-gold" data-book-id="${safeId}" onclick="HelixApp.startOfflineDownload(this.dataset.bookId)">⬇ Save Offline</button>`;
    }
  };

  App.startOfflineDownload = async function (bookId) {
    const book = App.findBookById(bookId);
    const ctrl = document.getElementById('detail-offline-ctrl');
    if (!book || !book.public_domain) {
      App.showNotification('Offline saving is only available for eligible public-domain books.');
      return;
    }
    const abortCtrl = new AbortController();
    App._offlineAbortMap.set(bookId, abortCtrl);
    const safeId = escapeHtml(bookId);
    if (ctrl) {
      ctrl.innerHTML = `
        <span style="display:inline-flex; align-items:center; gap:0.45rem;">
          <span id="offline-dl-pct-${safeId}" style="font-size:0.8rem; font-weight:700; color:var(--accent);">Downloading 0%</span>
          <button class="btn-secondary btn-sm" data-book-id="${safeId}" onclick="HelixApp.cancelOfflineDownload(this.dataset.bookId)">Cancel</button>
        </span>
      `;
    }
    try {
      const res = await global.HelixAPI.downloadBookOffline(
        book,
        (prog) => {
          const pctEl = document.getElementById(`offline-dl-pct-${bookId}`);
          if (pctEl) pctEl.textContent = `Downloading ${prog.percent || 0}%`;
        },
        abortCtrl.signal
      );
      App._offlineAbortMap.delete(bookId);
      if (res && res.ok) {
        App.showNotification(`Saved "${book.title}" for offline reading (${res.chapterCount} chapters).`);
      } else {
        App.showNotification((res && res.message) || 'Offline download unavailable.');
      }
    } catch (err) {
      App._offlineAbortMap.delete(bookId);
      if (err && err.name === 'AbortError') App.showNotification('Offline download cancelled.');
      else App.showNotification('Offline download failed.');
    }
    App.refreshOfflineDetailButton(bookId);
  };

  App.cancelOfflineDownload = function (bookId) {
    const c = App._offlineAbortMap.get(bookId);
    if (c) c.abort();
  };

  App.removeOfflineBook = async function (bookId) {
    await global.HelixStorage.deleteBookText(bookId);
    App.showNotification('Removed offline copy from local browser storage.');
    App.refreshOfflineDetailButton(bookId);
    if (App.currentPage === 'settings') App.renderSettingsPage();
  };

  App.switchBookEdition = function (bookId, idx) {
    const book = App.findBookById(bookId);
    if (!book || !Array.isArray(book._resolvedEditions) || !book._resolvedEditions[idx]) return;
    const ed = book._resolvedEditions[idx];
    if (ed.id && App.findBookById(ed.id) && ed.id !== book.id) {
      App.openBookDetails(ed.id);
      return;
    }
    book.editionId = ed.editionId;
    book.isbn = ed.isbn || book.isbn;
    book.publisher = ed.publisher || book.publisher;
    book.year = ed.year || book.year;
    book.publicationYear = ed.year || book.publicationYear;
    book.language = ed.language || book.language;
    book.contentSource = ed.contentSource || book.contentSource;
    book.availabilityStatus = ed.availabilityStatus || book.availabilityStatus;
    book.availabilityLabel = ed.availabilityLabel || (global.HelixCatalog.getAvailabilityLabel ? global.HelixCatalog.getAvailabilityLabel(book) : book.availabilityLabel);
    book.fullTextAvailable = book.availabilityStatus === 'full_text';
    book.gutenbergId = ed.gutenbergId || book.gutenbergId;
    book.gutenberg_id = ed.gutenbergId || book.gutenberg_id;
    book.wikisourceTitle = ed.wikisourceTitle || book.wikisourceTitle;
    book.wikisource_title = ed.wikisourceTitle || book.wikisource_title;
    book.archiveId = ed.archiveId || book.archiveId;
    book.archive_id = ed.archiveId || book.archive_id;
    if (ed.coverUrl) book.coverUrl = ed.coverUrl;
    if (ed.googleInfoUrl) book.googleInfoUrl = ed.googleInfoUrl;
    if (ed.purchaseUrl) book.purchaseUrl = ed.purchaseUrl;
    if (ed.priceLabel) book.priceLabel = ed.priceLabel;
    if (ed.openAccessUrl) book.openAccessUrl = ed.openAccessUrl;
    if (ed.doiUrl) book.doiUrl = ed.doiUrl;
    if (ed.ol_work_url) book.ol_work_url = ed.ol_work_url;
    App.openBookDetails(book.id);
  };

  App.toggleLibraryMembership = function (bookId) {
    if (!App.state.libraryBooks) App.state.libraryBooks = [];
    const idx = App.state.libraryBooks.indexOf(bookId);
    if (idx > -1) {
      App.state.libraryBooks.splice(idx, 1);
      App.showNotification('Removed from My Library.');
    } else {
      App.state.libraryBooks.unshift(bookId);
      App.showNotification('Added to My Library.');
    }
    App.saveCurrentState();
    if (App.currentPage === 'book') App.openBookDetails(bookId);
  };

  App.handleLegalDownload = async function (bookId) {
    const book = App.findBookById(bookId);
    if (!book) return;
    App.showNotification('Preparing legal download...');
    const res = await global.HelixAPI.downloadLegalBook(book);
    App.showNotification(res.ok ? 'Download started.' : res.message);
  };

  App.toggleFavorite = function (bookId, stayOnPage = false) {
    const idx = App.state.favorites.indexOf(bookId);
    if (idx > -1) {
      App.state.favorites.splice(idx, 1);
      App.showNotification('Removed from Favorites.');
    } else {
      App.state.favorites.unshift(bookId);
      App.showNotification('Saved to Favorites.');
    }
    App.saveCurrentState();
    App.updateSidebarCounts();
    if (stayOnPage) {
      if (App.currentPage === 'home' || App.currentPage === 'discover' || App.currentPage === 'universe') {
        const isFavNow = App.state.favorites.includes(bookId);
        document.querySelectorAll(`.book-fav-btn[data-book-id="${CSS.escape(bookId)}"]`).forEach((btn) => {
          btn.classList.toggle('is-fav', isFavNow);
          btn.setAttribute('aria-label', isFavNow ? 'Remove from Favorites' : 'Add to Favorites');
          btn.textContent = isFavNow ? '♥' : '♡';
        });
      }
      else if (App.currentPage === 'browse') App.renderBrowsePage();
      else if (App.currentPage === 'favorites') App.renderFavoritesPage();
      else if (App.currentPage === 'library') App.renderLibraryPage();
    } else if (App.currentPage === 'book') {
      App.openBookDetails(bookId);
    }
  };

  App.toggleWantToRead = function (bookId) {
    if (!App.state.wantToRead) App.state.wantToRead = [];
    const idx = App.state.wantToRead.indexOf(bookId);
    if (idx > -1) {
      App.state.wantToRead.splice(idx, 1);
      App.showNotification('Removed from Want to Read.');
    } else {
      App.state.wantToRead.unshift(bookId);
      App.showNotification('Added to Want to Read list.');
    }
    App.saveCurrentState();
    App.updateSidebarCounts();
    if (App.currentPage === 'book') App.openBookDetails(bookId);
    if (App.currentPage === 'library') App.renderLibraryPage();
  };

  // ── HELIX UNIVERSE (Interactive Literary Knowledge Graph & Atlas) ──
  App.activeUniverseContinent = 'All';
  App.activeUniverseEra = 'All';
  App.activeUniverseFocusId = '';

  App.openUniverseForBook = function (bookId) {
    App.activeUniverseFocusId = bookId || '';
    App.navigate('universe');
  };

  App.renderUniversePage = function (continent, era) {
    if (continent !== undefined) App.activeUniverseContinent = continent;
    if (era !== undefined) App.activeUniverseEra = era;
    const host = document.getElementById('universe-page-body');
    if (!host) return;
    if (global.HelixUniverse && typeof global.HelixUniverse.render === 'function') {
      const focusId = App.activeUniverseFocusId || '';
      App.activeUniverseFocusId = '';
      global.HelixUniverse.render(host, {
        continent: App.activeUniverseContinent,
        era: App.activeUniverseEra,
        focusBookId: focusId || undefined
      });
    }
  };

  // ── ⌘K COMMAND PALETTE (Accessible Keyboard Navigation) ──
  App._cmdkItems = [];
  App._cmdkIndex = 0;

  App.openCommandPalette = function () {
    const modal = document.getElementById('command-palette-modal');
    const inp = document.getElementById('cmdk-input');
    if (!modal) return;
    modal.classList.add('show');
    App.renderCommandPaletteResults(inp?.value || '');
    setTimeout(() => { if (inp) { inp.focus(); inp.select(); } }, 30);
  };

  App.closeCommandPalette = function () {
    const modal = document.getElementById('command-palette-modal');
    if (modal) modal.classList.remove('show');
  };

  App.renderCommandPaletteResults = function (rawQuery = '') {
    const listEl = document.getElementById('cmdk-results');
    if (!listEl) return;
    const q = String(rawQuery || '').trim();
    const qLower = q.toLowerCase();
    const items = [];

    if (!qLower) {
      const navActions = [
        { label: 'Home · Editorial Reading Desk', tag: 'Page', run: () => App.navigate('home') },
        { label: 'Discover · Multi-Faceted Shelves', tag: 'Page', run: () => App.navigate('discover') },
        { label: 'Helix Universe · World Literature Atlas', tag: 'Page', run: () => App.navigate('universe') },
        { label: 'Browse Books & Global Search', tag: 'Page', run: () => App.openGlobalSearch() },
        { label: 'My Library & Personal Shelves', tag: 'Page', run: () => App.navigate('library') },
        { label: 'Reading Activity & Streaks', tag: 'Page', run: () => App.navigate('activity') },
        { label: 'Reading Wrapped · Monthly & Annual Summary', tag: 'Page', run: () => App.navigate('wrapped') },
        { label: 'Reading Passport · World Literature Map', tag: 'Page', run: () => App.navigate('passport') },
        { label: 'Knowledge Vault · Private Notes & Graph', tag: 'Page', run: () => App.navigate('vault') },
        { label: 'Import Personal EPUB / PDF / TXT', tag: 'Action', run: () => App.navigate('importer') },
        { label: 'Settings & Account Preferences', tag: 'Page', run: () => App.navigate('settings') }
      ];
      navActions.forEach((a) => items.push(a));

      (App.state.recentSearches || []).slice(0, 3).forEach((rq) => {
        items.push({ label: `Recent Search: ${rq}`, tag: 'History', run: () => App.searchQuery(rq) });
      });

      const classicQuick = App.masterBooks.filter((b) => b.verifiedComplete).slice(0, 4);
      classicQuick.forEach((b) => {
        items.push({
          label: `${b.title} — ${b.author}`,
          tag: 'Full Book',
          run: () => App.openBookDetails(b.id)
        });
      });
    } else {
      const pool = [...App.masterBooks, ...App.customBooks, ...(App.dynamicSearchCache || [])];
      if (global.HelixSemanticSearch && typeof global.HelixSemanticSearch.rankPool === 'function') {
        const ranked = global.HelixSemanticSearch.rankPool(q, pool, { minScore: 14, limit: 8 });
        for (const r of ranked.items) {
          const b = r.book;
          const avail = global.HelixCatalog.getAvailabilityLabel ? global.HelixCatalog.getAvailabilityLabel(b) : 'Edition';
          items.push({
            label: `${b.title} — ${b.author}`,
            tag: (r.reasons && r.reasons[0]) || avail,
            run: () => App.openBookDetails(b.id)
          });
        }
      } else {
        const seen = new Set();
        for (const b of pool) {
          if (seen.has(b.id)) continue;
          const hit =
            (b.title || '').toLowerCase().includes(qLower) ||
            (b.author || '').toLowerCase().includes(qLower) ||
            (b.topic || '').toLowerCase().includes(qLower) ||
            (b.isbn || '').toLowerCase().includes(qLower);
          if (hit) {
            seen.add(b.id);
            const avail = global.HelixCatalog.getAvailabilityLabel ? global.HelixCatalog.getAvailabilityLabel(b) : 'Edition';
            items.push({
              label: `${b.title} — ${b.author}`,
              tag: avail,
              run: () => App.openBookDetails(b.id)
            });
            if (items.length >= 8) break;
          }
        }
      }
      global.HelixCatalog.SUPPORTED_GENRES
        .filter((g) => g.toLowerCase().includes(qLower))
        .slice(0, 3)
        .forEach((g) => {
          items.push({ label: `Browse Genre: ${g}`, tag: 'Genre', run: () => App.browseByGenre(g) });
        });
      items.push({
        label: `Search worldwide registries for "${q}"`,
        tag: 'Global Search',
        run: () => App.searchQuery(q)
      });
    }

    App._cmdkItems = items;
    App._cmdkIndex = 0;

    listEl.innerHTML = items.map((it, idx) => `
      <button type="button" class="v3-cmdk-item ${idx === 0 ? 'is-highlighted' : ''}" role="option" aria-selected="${idx === 0 ? 'true' : 'false'}"
        onclick="HelixApp.executeCommandPaletteItem(${idx})">
        <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(it.label)}</span>
        <span class="status-tag preview" style="flex-shrink:0;">${escapeHtml(it.tag)}</span>
      </button>
    `).join('');
  };

  App.executeCommandPaletteItem = function (idx) {
    const item = App._cmdkItems[idx];
    if (!item) return;
    App.closeCommandPalette();
    item.run();
  };

  App.handleCommandKeyDown = function (event) {
    const items = App._cmdkItems || [];
    if (!items.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      App._cmdkIndex = (App._cmdkIndex + 1) % items.length;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      App._cmdkIndex = (App._cmdkIndex - 1 + items.length) % items.length;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      App.executeCommandPaletteItem(App._cmdkIndex);
      return;
    } else {
      return;
    }
    const nodes = document.querySelectorAll('#cmdk-results .v3-cmdk-item');
    nodes.forEach((el, i) => {
      const active = i === App._cmdkIndex;
      el.classList.toggle('is-highlighted', active);
      el.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) el.scrollIntoView({ block: 'nearest' });
    });
  };

  App.toggleCompleted = function (bookId) {
    const idx = App.state.completed.indexOf(bookId);
    if (!App.state.readingStats) App.state.readingStats = { totalActiveSeconds: 0, dailySeconds: {}, completedDates: {}, chaptersCompleted: [] };
    if (!App.state.readingStats.completedDates) App.state.readingStats.completedDates = {};
    if (idx > -1) {
      App.state.completed.splice(idx, 1);
      delete App.state.readingStats.completedDates[bookId];
      App.showNotification('Marked as unfinished.');
    } else {
      App.state.completed.unshift(bookId);
      App.state.progress[bookId] = 100;
      App.state.readingStats.completedDates[bookId] = new Date().toISOString().slice(0, 10);
      App.addXP(150);
      App.checkBadgesUnlock();
      App.showNotification('Marked completed (+150 XP).');
    }
    App.saveCurrentState();
    if (App.currentPage === 'book') App.openBookDetails(bookId);
  };

  App.openAuthorProfile = function (authorName) {
    const target = document.getElementById('author-target');
    if (!target) return;
    const aut = global.HelixCatalog.FAMOUS_AUTHORS.find((a) => a.name.toLowerCase() === authorName.toLowerCase()) || {
      name: authorName,
      initials: authorName.slice(0, 2).toUpperCase(),
      era: 'World Literature',
      bio: `Explore works by ${authorName} in the Helix Reader catalog and connected open libraries.`,
      color: '#1b4d3e',
      image: ''
    };
    const works = [...App.masterBooks, ...App.customBooks].filter((b) => b.author.toLowerCase().includes(authorName.toLowerCase()));

    target.innerHTML = `
      <button class="btn-secondary btn-sm" onclick="HelixApp.navigate('home')" style="margin-bottom:1.25rem;">← Back to Home</button>
      <div class="detail-hero-card" style="align-items:center;">
        <div class="author-avatar" style="background:${aut.color}; width:110px; height:110px; margin:0; flex-shrink:0;">
          ${aut.image ? `<img src="${sanitizeUrl(aut.image)}" alt="${escapeHtml(aut.name)}" onerror="this.style.display='none'" />` : ''}
          <span class="author-initials">${escapeHtml(aut.initials)}</span>
        </div>
        <div>
          <div class="welcome-eyebrow">${escapeHtml(aut.era)}</div>
          <h1 class="section-heading-lg">${escapeHtml(aut.name)}</h1>
          <p style="font-size:0.94rem; color:var(--text2); margin:0.65rem 0 1rem;">${escapeHtml(aut.bio)}</p>
          <button class="btn-primary btn-sm" data-author="${escapeHtml(aut.name)}" onclick="HelixApp.searchQuery(this.dataset.author)">Search Global Editions</button>
        </div>
      </div>
      <h3 class="section-heading" style="margin-bottom:1rem;">Works in Catalog (${works.length})</h3>
      <div class="books-grid">${works.length ? works.map(App.renderBookCard).join('') : '<p style="color:var(--text3);">No local catalog entries — use Search Global Editions above.</p>'}</div>
    `;
    App.navigate('author');
  };

  // ── MY LIBRARY, CONTINUE READING, FAVORITES, COLLECTIONS, ACTIVITY, SETTINGS ──
  App.switchLibTab = function (tab) {
    App.activeLibTab = tab;
    document.querySelectorAll('#library-page .filter-chip').forEach((b) => b.classList.remove('active'));
    const btn = document.getElementById(`lib-tab-${tab}`);
    if (btn) btn.classList.add('active');
    document.querySelectorAll('.lib-content-section').forEach((s) => (s.style.display = 'none'));
    const sec = document.getElementById(`lib-section-${tab}`);
    if (sec) sec.style.display = 'block';
    const pwaDlMount = document.getElementById('pwa-downloads-mount');
    if (pwaDlMount) {
      pwaDlMount.style.display = tab === 'downloaded' ? 'block' : 'none';
      if (tab === 'downloaded' && global.HelixPWA) global.HelixPWA.renderDownloadsPanel();
    }
    App.renderLibraryPage();
  };

  App.renderLibraryPage = function () {
    const customBadge = document.getElementById('custom-count-badge');
    if (customBadge) customBadge.textContent = App.customBooks.length;

    const overviewEl = document.getElementById('lib-section-overview');
    if (overviewEl && global.HelixBookshelf) {
      global.HelixBookshelf.renderOverview(overviewEl);
    }

    const readingEl = document.getElementById('lib-section-reading');
    if (readingEl) {
      const ids = Array.from(new Set([...(App.state.reading || []), ...(App.state.libraryBooks || [])]));
      const list = ids.map((id) => App.findBookById(id)).filter(Boolean);
      readingEl.innerHTML = list.length
        ? list
            .map(
              (b) => `
          <div class="record-card">
            <div style="flex:1; min-width:0;">
              <strong style="cursor:pointer;" data-book-id="${escapeHtml(b.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">${escapeHtml(b.title)}</strong>
              <span style="font-size:0.8rem; color:var(--text3); margin-left:0.4rem;">by ${escapeHtml(b.author)}</span>
              <div class="progress-track" style="max-width:320px;"><div class="progress-fill" style="width:${App.state.progress[b.id] || 0}%"></div></div>
              <div style="font-size:0.74rem; color:var(--text3);">${App.state.progress[b.id] || 0}% complete</div>
            </div>
            <div style="display:flex; gap:0.5rem;">
              <button class="btn-primary btn-sm" data-book-id="${escapeHtml(b.id)}" onclick="HelixReader.openBook(this.dataset.bookId)">Read</button>
              <button class="btn-secondary btn-sm" data-book-id="${escapeHtml(b.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">Details</button>
            </div>
          </div>`
            )
            .join('')
        : App.renderEmptyStateCard('Empty Reading Shelf', 'Nothing Currently Open', 'Open any curated edition or search global libraries to begin reading.', 'src/assets/images/empty-library-alcove.jpg', '<button type="button" class="btn-primary btn-sm" onclick="HelixApp.navigate(\'discover\')">Explore Discover →</button>');
    }

    const wantEl = document.getElementById('lib-section-want');
    if (wantEl) {
      const wantBooks = (App.state.wantToRead || []).map((id) => App.findBookById(id)).filter(Boolean);
      wantEl.innerHTML = wantBooks.length
        ? `<div class="books-grid">${wantBooks.map(App.renderBookCard).join('')}</div>`
        : App.renderEmptyStateCard('Reading Queue', 'Want to Read Is Empty', 'Save upcoming editions from Home, Discover, or Search to queue your next read.', 'src/assets/images/empty-library-alcove.jpg', '<button type="button" class="btn-secondary btn-sm" onclick="HelixApp.navigate(\'browse\')">Browse Catalog →</button>');
    }

    const recentEl = document.getElementById('lib-section-recent');
    if (recentEl) {
      const recBooks = (App.state.recentBooks || []).map((id) => App.findBookById(id)).filter(Boolean);
      recentEl.innerHTML = recBooks.length
        ? `<div class="books-grid">${recBooks.map(App.renderBookCard).join('')}</div>`
        : App.renderEmptyStateCard('History', 'No Recently Opened Volumes', 'Editions you inspect or read appear here automatically.', 'src/assets/images/empty-library-alcove.jpg');
    }

    const dlEl = document.getElementById('lib-section-downloaded');
    if (dlEl) {
      dlEl.innerHTML = '<div class="loading-inline-bar"><span class="loading-spinner-ring"></span><span>Inspecting offline IndexedDB books…</span></div>';
      if (global.HelixPWA && typeof global.HelixPWA.renderSettingsPanel === 'function') {
      global.HelixPWA.renderSettingsPanel();
    }

    global.HelixStorage.getOfflineStorageStats().then((stats) => {
        const box = document.getElementById('lib-section-downloaded');
        if (!box) return;
        box.innerHTML = stats.records.length
          ? stats.records
              .map(
                (r) => `
              <div class="record-card">
                <div>
                  <strong style="cursor:pointer;" data-book-id="${escapeHtml(r.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">${escapeHtml(r.title)}</strong>
                  <div style="font-size:0.78rem; color:var(--text3);">${escapeHtml(r.sourceLabel)} · ${(r.bytes / 1024).toFixed(0)} KB stored offline</div>
                </div>
                <div style="display:flex; gap:0.5rem;">
                  <button class="btn-primary btn-sm" data-book-id="${escapeHtml(r.id)}" onclick="HelixReader.openBook(this.dataset.bookId)">Read Offline</button>
                  <button class="btn-secondary btn-sm" style="color:var(--coral);" data-book-id="${escapeHtml(r.id)}" onclick="HelixApp.removeOfflineBook(this.dataset.bookId).then(() => HelixApp.renderLibraryPage())">Delete</button>
                </div>
              </div>`
              )
              .join('')
          : App.renderEmptyStateCard('Offline Cache', 'No Offline Books Stored Yet', 'Open any eligible public-domain book and choose Save Offline to read anywhere.', 'src/assets/images/empty-library-alcove.jpg');
      });
    }

    const favEl = document.getElementById('lib-section-favorites');
    if (favEl) {
      const favs = (App.state.favorites || []).map((id) => App.findBookById(id)).filter(Boolean);
      favEl.innerHTML = favs.length ? `<div class="books-grid">${favs.map(App.renderBookCard).join('')}</div>` : App.renderEmptyStateCard('Starred Editions', 'No Favorite Books Yet', 'Click the heart icon on any edition to keep it on your favorites shelf.', 'src/assets/images/empty-library-alcove.jpg');
    }

    const compEl = document.getElementById('lib-section-completed');
    if (compEl) {
      const done = (App.state.completed || []).map((id) => App.findBookById(id)).filter(Boolean);
      compEl.innerHTML = done.length ? `<div class="books-grid">${done.map(App.renderBookCard).join('')}</div>` : App.renderEmptyStateCard('Completed Ledger', 'No Completed Volumes Yet', 'Finish a book in Studio Reader or mark an edition done to earn Reading Passport stamps.', 'src/assets/images/empty-library-alcove.jpg');
    }

    const customEl = document.getElementById('lib-section-custom');
    if (customEl) {
      customEl.innerHTML = App.customBooks.length
        ? App.customBooks
            .map(
              (b) => `
          <div class="record-card">
            <div style="flex:1;">
              <strong>${escapeHtml(b.title)}</strong>
              <div style="font-size:0.8rem; color:var(--text3);">by ${escapeHtml(b.author)} · ${escapeHtml(b.pages)} pages</div>
            </div>
            <div style="display:flex; gap:0.5rem;">
              <button class="btn-primary btn-sm" data-book-id="${escapeHtml(b.id)}" onclick="HelixReader.openBook(this.dataset.bookId)">Read</button>
              <button class="btn-secondary btn-sm" style="color:var(--coral);" data-book-id="${escapeHtml(b.id)}" onclick="HelixApp.deleteImportedBook(this.dataset.bookId)">Delete</button>
            </div>
          </div>`
            )
            .join('')
        : App.renderEmptyStateCard('Private Imports', 'No Local Files Imported', 'Import private EPUB, PDF, TXT, MD, or HTML volumes directly inside your browser.', 'src/assets/images/empty-library-alcove.jpg', '<button type="button" class="btn-primary btn-sm" onclick="HelixApp.navigate(\'importer\')">Open Importer →</button>');
    }

    const hlEl = document.getElementById('lib-section-highlights');
    if (hlEl) {
      App.renderKnowledgeSection(hlEl);
    }

    const vocabEl = document.getElementById('lib-section-vocab');
    if (vocabEl) {
      vocabEl.innerHTML = (App.state.vocab || []).length
        ? App.state.vocab
            .map(
              (v, i) => `
          <div class="record-card">
            <div>
              <strong style="color:var(--accent);">${escapeHtml(v.word)}</strong>
              <span style="font-size:0.75rem; color:var(--text3); margin-left:0.4rem;">${escapeHtml(v.book)}</span>
              <p style="font-size:0.86rem; color:var(--text2); margin-top:0.2rem;">${escapeHtml(v.def)}</p>
            </div>
            <button class="record-del" onclick="HelixApp.state.vocab.splice(${i},1); HelixApp.saveCurrentState(); HelixApp.renderLibraryPage();">✕</button>
          </div>`
            )
            .join('')
        : '<p style="text-align:center; padding:3rem 0; color:var(--text3);">No saved vocabulary words yet.</p>';
    }

    const badgesEl = document.getElementById('badges-unlocked-grid');
    if (badgesEl) {
      badgesEl.innerHTML = ALL_BADGES.map(
        (b) => `
        <div class="badge-card ${(App.state.badges || []).includes(b.id) ? 'unlocked' : ''}">
          <div class="badge-icon">${b.icon}</div>
          <div class="badge-title">${escapeHtml(b.title)}</div>
          <div class="badge-desc">${escapeHtml(b.desc)}</div>
        </div>`
      ).join('');
    }
  };

  App.knowledgeFilterQuery = '';
  App.knowledgeFilterBook = 'All';
  App.knowledgeFilterTag = 'All';
  App.knowledgeFilterColor = 'All';
  App.knowledgeShowVocab = false;

  App.addKnowledgeTag = function (kind, index, rawTag) {
    const clean = String(rawTag || '').trim().replace(/^#/, '').toLowerCase();
    if (!clean) return;
    const arr = kind === 'highlight' ? (App.state.highlights || []) : (App.state.notes || []);
    const item = arr[index];
    if (!item) return;
    if (!Array.isArray(item.tags)) item.tags = [];
    if (!item.tags.includes(clean)) {
      item.tags.push(clean);
      App.saveCurrentState();
      App.renderLibraryPage();
    }
  };

  App.exportPersonalKnowledge = function (format) {
    const hls = App.state.highlights || [];
    const notes = App.state.notes || [];
    const safeHl = hls.map((h) => {
      const b = App.findBookById(h.bookId);
      const canQuote = !b || b.public_domain || b.isCustom;
      return {
        book: h.book,
        bookId: h.bookId,
        chapter: (h.chapterIdx || 0) + 1,
        color: h.color,
        tags: h.tags || [],
        excerptPermitted: canQuote,
        text: canQuote ? h.text : '[Highlighted excerpt omitted under publisher copyright licence]'
      };
    });
    const safeNotes = notes.map((n) => {
      const b = App.findBookById(n.bookId);
      const canQuote = !b || b.public_domain || b.isCustom;
      return {
        book: n.book,
        bookId: n.bookId,
        chapter: (n.chapterIdx || 0) + 1,
        tags: n.tags || [],
        quote: n.quote ? (canQuote ? n.quote : '[Passage quote omitted under publisher copyright licence]') : '',
        note: n.note,
        createdAt: n.createdAt
      };
    });

    let contentStr = '';
    let mime = 'application/json';
    let ext = 'json';
    if (format === 'md') {
      mime = 'text/markdown;charset=utf-8';
      ext = 'md';
      const lines = ['# Helix Reader — Personal Knowledge Export', `Exported: ${new Date().toISOString()}`, ''];
      lines.push('## Notes');
      safeNotes.forEach((n) => {
        lines.push(`### ${n.book} (Chapter ${n.chapter})${n.tags.length ? ' · #' + n.tags.join(' #') : ''}`);
        if (n.quote) lines.push(`> ${n.quote}`);
        lines.push(n.note, '');
      });
      lines.push('## Highlights');
      safeHl.forEach((h) => {
        lines.push(`- **${h.book} (Ch. ${h.chapter}, ${h.color})**${h.tags.length ? ' [#' + h.tags.join(' #') + ']' : ''}: "${h.text}"`);
      });
      contentStr = lines.join('\n');
    } else {
      contentStr = JSON.stringify({ exportedAt: new Date().toISOString(), notes: safeNotes, highlights: safeHl }, null, 2);
    }

    const blob = new Blob([contentStr], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `helix-knowledge-${new Date().toISOString().slice(0, 10)}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    App.showNotification(`Exported personal notes (${ext.toUpperCase()}) respecting book licences.`);
  };

  App.renderKnowledgeSection = function (container) {
    const hls = App.state.highlights || [];
    const notes = App.state.notes || [];
    const vocabCount = (App.state.vocab || []).length;
    const books = Array.from(new Set([...hls.map((h) => h.book), ...notes.map((n) => n.book)].filter(Boolean))).sort();
    const allTags = Array.from(new Set([
      ...hls.flatMap((h) => h.tags || []),
      ...notes.flatMap((n) => n.tags || [])
    ])).sort();

    const controlsHtml = `
      <div class="editorial-card" style="margin-bottom:1.15rem; padding:1rem 1.2rem;">
        <div class="search-controls-bar" style="margin-top:0; margin-bottom:0.75rem;">
          <input type="text" id="knowledge-search-input" class="header-search-input" style="border-radius:var(--radius-sm); padding-left:0.85rem;" placeholder="Search notes, quotes, or tags..." value="${escapeHtml(App.knowledgeFilterQuery)}" oninput="HelixApp.knowledgeFilterQuery=this.value; HelixApp.renderKnowledgeSection(document.getElementById('lib-section-highlights'));" />
          <select id="knowledge-book-select" class="editorial-select" aria-label="Filter highlights by book" onchange="HelixApp.knowledgeFilterBook=this.value; HelixApp.renderKnowledgeSection(document.getElementById('lib-section-highlights'));">
            <option value="All">All Books (${books.length})</option>
            ${books.map((bk) => `<option value="${escapeHtml(bk)}" ${App.knowledgeFilterBook === bk ? 'selected' : ''}>${escapeHtml(bk)}</option>`).join('')}
          </select>
          <select id="knowledge-color-select" class="editorial-select" aria-label="Filter highlights by color" onchange="HelixApp.knowledgeFilterColor=this.value; HelixApp.renderKnowledgeSection(document.getElementById('lib-section-highlights'));">
            <option value="All" ${App.knowledgeFilterColor === 'All' ? 'selected' : ''}>All Highlight Colors</option>
            <option value="yellow" ${App.knowledgeFilterColor === 'yellow' ? 'selected' : ''}>Yellow</option>
            <option value="green" ${App.knowledgeFilterColor === 'green' ? 'selected' : ''}>Green</option>
            <option value="blue" ${App.knowledgeFilterColor === 'blue' ? 'selected' : ''}>Blue</option>
            <option value="pink" ${App.knowledgeFilterColor === 'pink' ? 'selected' : ''}>Pink</option>
          </select>
          <button class="btn-secondary btn-sm" onclick="HelixApp.exportPersonalKnowledge('md')">Export Markdown</button>
          <button class="btn-secondary btn-sm" onclick="HelixApp.exportPersonalKnowledge('json')">Export JSON</button>
        </div>
        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.5rem;">
          <div class="filters-row" style="margin:0;">
            <button class="filter-chip ${App.knowledgeFilterTag === 'All' ? 'active' : ''}" onclick="HelixApp.knowledgeFilterTag='All'; HelixApp.renderKnowledgeSection(document.getElementById('lib-section-highlights'));">All Tags</button>
            ${allTags.map((tg) => `<button class="filter-chip ${App.knowledgeFilterTag === tg ? 'active' : ''}" data-tag="${escapeHtml(tg)}" onclick="HelixApp.knowledgeFilterTag=this.dataset.tag; HelixApp.renderKnowledgeSection(document.getElementById('lib-section-highlights'));">#${escapeHtml(tg)}</button>`).join('')}
          </div>
          <div style="display:flex; gap:0.55rem; align-items:center;">
            <button class="filter-chip ${App.knowledgeShowVocab ? 'active' : ''}" onclick="HelixApp.knowledgeShowVocab=!HelixApp.knowledgeShowVocab; HelixApp.renderKnowledgeSection(document.getElementById('lib-section-highlights'));">Inline Vocab Review (${vocabCount})</button>
            <button class="section-link" onclick="HelixApp.switchLibTab('vocab')">Full Vocabulary Tab →</button>
          </div>
        </div>
        ${App.knowledgeShowVocab ? `
          <div id="knowledge-vocab-preview" style="margin-top:0.85rem; padding-top:0.75rem; border-top:1px solid var(--border); display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:0.55rem;">
            ${(App.state.vocab || []).length ? (App.state.vocab || []).slice(0, 6).map((v) => `<div style="padding:0.55rem 0.7rem; border-radius:6px; background:var(--bg2); border:1px solid var(--border);"><strong style="color:var(--accent); font-size:0.84rem;">${escapeHtml(v.word)}</strong><div style="font-size:0.76rem; color:var(--text2); margin-top:0.15rem;">${escapeHtml(v.def)}</div></div>`).join('') : '<span style="font-size:0.8rem; color:var(--text3);">No vocabulary words saved yet.</span>'}
          </div>
        ` : ''}
      </div>
    `;

    const q = App.knowledgeFilterQuery.trim().toLowerCase();
    const matchItem = (text, book, tags, color) => {
      if (App.knowledgeFilterBook !== 'All' && book !== App.knowledgeFilterBook) return false;
      if (App.knowledgeFilterColor !== 'All' && color && color !== App.knowledgeFilterColor) return false;
      if (App.knowledgeFilterTag !== 'All' && !(tags || []).includes(App.knowledgeFilterTag)) return false;
      if (q && !(text || '').toLowerCase().includes(q) && !(book || '').toLowerCase().includes(q) && !(tags || []).some((t) => t.toLowerCase().includes(q))) return false;
      return true;
    };

    const filteredHls = hls.map((h, i) => ({ h, i })).filter(({ h }) => matchItem(h.text, h.book, h.tags, h.color || 'yellow'));
    const filteredNotes = App.knowledgeFilterColor !== 'All'
      ? []
      : notes.map((n, i) => ({ n, i })).filter(({ n }) => matchItem(`${n.note} ${n.quote || ''}`, n.book, n.tags, null));

    if (hls.length === 0 && notes.length === 0) {
      container.innerHTML = controlsHtml + '<p style="text-align:center; padding:2.5rem 0; color:var(--text3);">Select text inside the reader to save highlights and study notes here.</p>';
      return;
    }

    const itemsHtml =
      filteredNotes
        .map(
          ({ n, i }) => `
        <div class="record-card">
          <div style="flex:1;">
            <div style="font-size:0.74rem; color:var(--accent); font-weight:700;">Note · ${escapeHtml(n.book)} · Ch. ${(n.chapterIdx || 0) + 1}</div>
            ${n.quote ? `<div style="font-size:0.8rem; color:var(--text3); font-style:italic; margin:0.2rem 0;">"${escapeHtml(n.quote)}"</div>` : ''}
            <p style="margin-top:0.2rem;">${escapeHtml(n.note)}</p>
            <div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.45rem; align-items:center;">
              ${(n.tags || []).map((t) => `<span class="genre-tag">#${escapeHtml(t)}</span>`).join('')}
              <button class="filter-chip" style="font-size:0.7rem; padding:0.12rem 0.45rem;" onclick="const t=prompt('Tag name:'); if(t) HelixApp.addKnowledgeTag('note', ${i}, t);">+ Tag</button>
            </div>
          </div>
          <button class="record-del" aria-label="Delete note" onclick="HelixApp.state.notes.splice(${i},1); HelixApp.saveCurrentState(); HelixApp.renderLibraryPage();">✕</button>
        </div>`
        )
        .join('') +
      filteredHls
        .map(
          ({ h, i }) => `
        <div class="record-card">
          <div style="flex:1;">
            <div style="font-size:0.74rem; color:var(--text3); font-weight:700;">Highlight · ${escapeHtml(h.book)} · ${escapeHtml(h.color)}</div>
            <p style="font-family:var(--reader-font); font-style:italic; margin-top:0.2rem;">"${escapeHtml(h.text)}"</p>
            <div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.45rem; align-items:center;">
              ${(h.tags || []).map((t) => `<span class="genre-tag">#${escapeHtml(t)}</span>`).join('')}
              <button class="filter-chip" style="font-size:0.7rem; padding:0.12rem 0.45rem;" onclick="const t=prompt('Tag name:'); if(t) HelixApp.addKnowledgeTag('highlight', ${i}, t);">+ Tag</button>
            </div>
          </div>
          <button class="record-del" aria-label="Delete highlight" onclick="HelixApp.state.highlights.splice(${i},1); HelixApp.saveCurrentState(); HelixApp.renderLibraryPage();">✕</button>
        </div>`
        )
        .join('');

    container.innerHTML = controlsHtml + (itemsHtml || '<p style="text-align:center; padding:2rem 0; color:var(--text3);">No notes or highlights match your current filter.</p>');
  };

  App.renderContinuePage = function () {
    const target = document.getElementById('continue-list-target');
    if (!target) return;
    const books = (App.state.reading || []).map((id) => App.findBookById(id)).filter(Boolean);
    target.innerHTML = books.length
      ? `<div class="books-grid">${books.map(App.renderBookCard).join('')}</div>`
      : App.renderEmptyStateCard(
          'In Progress',
          'No Books in Progress',
          'Open any curated or imported edition from Discover or Catalog Search to resume reading.',
          'src/assets/images/empty-library-alcove.jpg',
          '<button class="btn-primary btn-sm" onclick="HelixApp.navigate(\'browse\')">Browse Catalog</button>'
        );
  };

  App.renderFavoritesPage = function () {
    const target = document.getElementById('favorites-list-target');
    if (!target) return;
    const books = (App.state.favorites || []).map((id) => App.findBookById(id)).filter(Boolean);
    target.innerHTML = books.length
      ? `<div class="books-grid">${books.map(App.renderBookCard).join('')}</div>`
      : App.renderEmptyStateCard(
          'Starred Collection',
          'No Favorite Books Yet',
          'Tap the heart icon on any edition card or Detail showcase to keep cherished volumes here.',
          'src/assets/images/empty-library-alcove.jpg',
          '<button class="btn-primary btn-sm" onclick="HelixApp.navigate(\'discover\')">Explore Discover</button>'
        );
  };

  // ── COLLECTIONS PAGE ──
  App.createCollection = function () {
    const inp = document.getElementById('new-collection-name');
    if (!inp) return;
    const name = inp.value.trim();
    if (!name) return;
    if (!App.state.collections) App.state.collections = [];
    App.state.collections.unshift({ id: `col-${Date.now()}`, name, bookIds: [] });
    inp.value = '';
    App.saveCurrentState();
    App.renderCollectionsPage();
    App.showNotification(`Created collection "${name}"`);
  };

  App.addBookToCollection = function (colId, bookId) {
    const col = (App.state.collections || []).find((c) => c.id === colId);
    if (!col) return;
    if (!col.bookIds.includes(bookId)) {
      col.bookIds.unshift(bookId);
      App.saveCurrentState();
      App.showNotification(`Added to "${col.name}"`);
    } else {
      App.showNotification(`Already in "${col.name}"`);
    }
  };

  App.deleteCollection = function (colId) {
    App.state.collections = (App.state.collections || []).filter((c) => c.id !== colId);
    App.saveCurrentState();
    App.renderCollectionsPage();
  };

  App.handleCollectionDrop = function (ev, colId) {
    ev.preventDefault();
    if (ev.currentTarget) ev.currentTarget.classList.remove('dragover');
    const raw = ev.dataTransfer ? ev.dataTransfer.getData('text/plain') : '';
    let bookId = raw;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.bookId) bookId = parsed.bookId;
    } catch (_) {}
    if (bookId) {
      App.addBookToCollection(colId, bookId);
      App.renderCollectionsPage();
    }
  };

  App.removeBookFromCollection = function (colId, bookId) {
    const col = (App.state.collections || []).find((c) => c.id === colId);
    if (!col) return;
    col.bookIds = (col.bookIds || []).filter((id) => id !== bookId);
    App.saveCurrentState();
    App.renderCollectionsPage();
  };

  App.collectionFilterQuery = '';
  App.collectionSortBy = 'recent';
  App.collectionShelfFilter = 'all';
  App.collectionBookSortBy = 'added';

  App.renderCollectionsPage = function () {
    const target = document.getElementById('collections-list-target');
    if (!target) return;
    let cols = [...(App.state.collections || [])];
    const cq = App.collectionFilterQuery.trim().toLowerCase();
    if (App.collectionShelfFilter === 'nonempty') {
      cols = cols.filter((c) => (c.bookIds || []).length > 0);
    }
    if (cq) {
      cols = cols.filter((c) => {
        if ((c.name || '').toLowerCase().includes(cq)) return true;
        return (c.bookIds || []).some((id) => {
          const b = App.findBookById(id);
          return b && (`${b.title} ${b.author}`).toLowerCase().includes(cq);
        });
      });
    }
    if (App.collectionSortBy === 'name') {
      cols.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    } else if (App.collectionSortBy === 'count') {
      cols.sort((a, b) => (b.bookIds || []).length - (a.bookIds || []).length);
    }

    const poolIds = Array.from(new Set([...(App.state.reading || []), ...(App.state.wantToRead || []), ...(App.state.favorites || []), ...(App.state.libraryBooks || [])])).slice(0, 12);
    const poolBooks = (poolIds.length ? poolIds.map((id) => App.findBookById(id)).filter(Boolean) : App.masterBooks.slice(0, 8));

    const filterSortBar = `
      <div class="editorial-card" style="margin-bottom:1.15rem; padding:0.95rem 1.2rem;">
        <div class="search-controls-bar" style="margin-top:0;">
          <input type="text" id="collections-search-input" class="header-search-input" style="border-radius:var(--radius-sm); padding-left:0.85rem;" placeholder="Search collections or books..." value="${escapeHtml(App.collectionFilterQuery)}" oninput="HelixApp.collectionFilterQuery=this.value; HelixApp.renderCollectionsPage();" />
          <select id="collections-filter-select" class="editorial-select" aria-label="Filter collections" onchange="HelixApp.collectionShelfFilter=this.value; HelixApp.renderCollectionsPage();">
            <option value="all" ${App.collectionShelfFilter === 'all' ? 'selected' : ''}>All Bookshelves (${(App.state.collections || []).length})</option>
            <option value="nonempty" ${App.collectionShelfFilter === 'nonempty' ? 'selected' : ''}>Non-Empty Only</option>
          </select>
          <select id="collections-sort-select" class="editorial-select" aria-label="Sort collections" onchange="HelixApp.collectionSortBy=this.value; HelixApp.renderCollectionsPage();">
            <option value="recent" ${App.collectionSortBy === 'recent' ? 'selected' : ''}>Sort: Custom Order</option>
            <option value="name" ${App.collectionSortBy === 'name' ? 'selected' : ''}>Sort: Name (A–Z)</option>
            <option value="count" ${App.collectionSortBy === 'count' ? 'selected' : ''}>Sort: Most Books</option>
          </select>
          <select id="collections-book-sort" class="editorial-select" aria-label="Sort books inside collections" onchange="HelixApp.collectionBookSortBy=this.value; HelixApp.renderCollectionsPage();">
            <option value="added" ${App.collectionBookSortBy === 'added' ? 'selected' : ''}>Books: Added Order</option>
            <option value="title" ${App.collectionBookSortBy === 'title' ? 'selected' : ''}>Books: Title A–Z</option>
            <option value="progress" ${App.collectionBookSortBy === 'progress' ? 'selected' : ''}>Books: Progress %</option>
          </select>
        </div>
      </div>
    `;

    const dragPoolHtml = `
      <div class="editorial-card" style="margin-bottom:1.25rem; padding:1rem 1.2rem;">
        <div style="font-size:0.8rem; font-weight:700; color:var(--text2); margin-bottom:0.65rem;">Drag a book onto any collection below (or pick from the menu):</div>
        <div style="display:flex; gap:0.55rem; flex-wrap:wrap;">
          ${poolBooks
            .map(
              (b) => `<div class="filter-chip" draggable="true" style="cursor:grab; max-width:100%; overflow:hidden; text-overflow:ellipsis;" ondragstart="event.dataTransfer.setData('text/plain', '${escapeHtml(b.id)}')">⋮⋮ ${escapeHtml(b.title.length > 28 ? b.title.slice(0, 26) + '…' : b.title)}</div>`
            )
            .join('')}
        </div>
      </div>
    `;

    const customHtml = cols
      .map((col) => {
        let books = (col.bookIds || []).map((id) => App.findBookById(id)).filter(Boolean);
        if (App.collectionBookSortBy === 'title') {
          books = [...books].sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        } else if (App.collectionBookSortBy === 'progress') {
          books = [...books].sort((a, b) => (App.state.progress[b.id] || 0) - (App.state.progress[a.id] || 0));
        }
        return `
          <div class="editorial-card collection-dropzone" style="margin-bottom:1.25rem;"
            data-col-id="${escapeHtml(col.id)}"
            ondragover="event.preventDefault(); this.classList.add('dragover');"
            ondragleave="this.classList.remove('dragover');"
            ondrop="HelixApp.handleCollectionDrop(event, this.dataset.colId)">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.6rem; margin-bottom:0.9rem;">
              <div>
                <h3 class="section-heading">${escapeHtml(col.name)}</h3>
                <span style="font-size:0.8rem; color:var(--text3);">${books.length} book${books.length !== 1 ? 's' : ''} · Custom Bookshelf</span>
              </div>
              <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap; max-width:100%;">
                <select class="editorial-select" style="max-width:210px; min-width:0; flex:1 1 150px;" aria-label="Add book to ${escapeHtml(col.name)}" data-col-id="${escapeHtml(col.id)}" onchange="if(this.value){ HelixApp.addBookToCollection(this.dataset.colId, this.value); HelixApp.renderCollectionsPage(); }">
                  <option value="">+ Add book...</option>
                  ${poolBooks.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.title)}</option>`).join('')}
                </select>
                <button class="btn-secondary btn-sm" style="color:var(--coral);" data-col-id="${escapeHtml(col.id)}" onclick="HelixApp.deleteCollection(this.dataset.colId)">Delete</button>
              </div>
            </div>
            ${
              books.length
                ? `<div class="shelf-row">${books
                    .map(
                      (b) => `<div style="position:relative;">${App.renderBookCard(b)}<button class="btn-secondary btn-sm" style="position:absolute; top:0.4rem; left:0.4rem; z-index:4; padding:0.1rem 0.4rem; font-size:0.7rem;" title="Remove from collection" data-col-id="${escapeHtml(col.id)}" data-book-id="${escapeHtml(b.id)}" onclick="event.stopPropagation(); HelixApp.removeBookFromCollection(this.dataset.colId, this.dataset.bookId)">✕</button></div>`
                    )
                    .join('')}</div>`
                : '<p style="font-size:0.85rem; color:var(--text3);">Drag any title above or use "+ Add book..." to curate this bookshelf.</p>'
            }
          </div>`;
      })
      .join('');

    // Curated Editorial Collections
    const all = App.masterBooks;
    const stoic = all.filter((b) => b.topic === 'Philosophy').slice(0, 8);
    const pd = all.filter((b) => b.public_domain).slice(0, 8);

    target.innerHTML = `
      ${filterSortBar}
      ${dragPoolHtml}
      ${customHtml || '<div class="editorial-card" style="margin-bottom:1.25rem; text-align:center; padding:1.5rem; color:var(--text3);">No custom bookshelves match your filter.</div>'}
      <div class="editorial-card" style="margin-bottom:1.25rem;">
        <div class="welcome-eyebrow">Curated Shelf</div>
        <h3 class="section-heading" style="margin-bottom:1rem;">Public Domain Essentials</h3>
        <div class="shelf-row">${pd.map(App.renderBookCard).join('')}</div>
      </div>
      <div class="editorial-card">
        <div class="welcome-eyebrow">Curated Shelf</div>
        <h3 class="section-heading" style="margin-bottom:1rem;">Philosophy &amp; Ethics</h3>
        <div class="shelf-row">${stoic.map(App.renderBookCard).join('')}</div>
      </div>
    `;
  };

  App.computeReadingStreak = function (dailySeconds = {}) {
    let streak = 0;
    const d = new Date();
    const todayIso = d.toISOString().slice(0, 10);
    if ((dailySeconds[todayIso] || 0) < 60) {
      d.setDate(d.getDate() - 1);
    }
    while (true) {
      const iso = d.toISOString().slice(0, 10);
      if ((dailySeconds[iso] || 0) >= 60) {
        streak++;
        d.setDate(d.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  };

  App.updateGoalField = function (field, delta) {
    if (!App.state.readingStats) App.state.readingStats = { dailyMinutesGoal: 20, monthlyBooksGoal: 2 };
    if (field === 'daily') {
      App.state.readingStats.dailyMinutesGoal = Math.max(5, Math.min(240, (App.state.readingStats.dailyMinutesGoal || 20) + delta));
    } else if (field === 'monthly') {
      App.state.readingStats.monthlyBooksGoal = Math.max(1, Math.min(30, (App.state.readingStats.monthlyBooksGoal || 2) + delta));
    }
    App.saveCurrentState();
    App.renderActivityPage();
  };

  App.toggleReadingReminders = async function () {
    if (!App.state.readingStats) App.state.readingStats = {};
    if (!('Notification' in window)) {
      App.showNotification('Browser notifications are not supported in this browser.');
      return;
    }
    if (!App.state.readingStats.remindersEnabled) {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        App.state.readingStats.remindersEnabled = true;
        new Notification('Helix Reader Reminders Enabled', { body: 'Your daily reading goal reminder is active.' });
        App.showNotification('Daily reading reminders enabled.');
      } else {
        App.showNotification('Notification permission was declined by browser.');
      }
    } else {
      App.state.readingStats.remindersEnabled = false;
      App.showNotification('Daily reading reminders turned off.');
    }
    App.saveCurrentState();
    App.renderActivityPage();
  };

  // ── READING ACTIVITY & GOALS PAGE ──
  App.renderActivityPage = function () {
    const target = document.getElementById('activity-content-target');
    if (!target) return;
    const stats = App.state.readingStats || { totalActiveSeconds: 0, dailySeconds: {}, dailyMinutesGoal: 20, monthlyBooksGoal: 2, completedDates: {}, chaptersCompleted: [], remindersEnabled: false };
    const completed = (App.state.completed || []).length;
    const annualGoal = App.state.readingGoal || 12;
    const annualPct = Math.min(100, Math.round((completed / annualGoal) * 100));

    const totalSec = stats.totalActiveSeconds || 0;
    const totalHrs = Math.floor(totalSec / 3600);
    const totalRemMin = Math.floor((totalSec % 3600) / 60);
    const totalTimeLabel = totalSec === 0 ? '0m' : (totalHrs > 0 ? `${totalHrs}h ${totalRemMin}m` : `${Math.max(1, totalRemMin)}m`);

    const todayIso = new Date().toISOString().slice(0, 10);
    const todayMin = Math.floor(((stats.dailySeconds || {})[todayIso] || 0) / 60);
    const dailyGoal = stats.dailyMinutesGoal || 20;
    const dailyPct = Math.min(100, Math.round((todayMin / dailyGoal) * 100));

    const curMonth = todayIso.slice(0, 7);
    const monthCompletedCount = Object.values(stats.completedDates || {}).filter((dt) => String(dt).startsWith(curMonth)).length;
    const monthlyGoal = stats.monthlyBooksGoal || 2;
    const monthlyPct = Math.min(100, Math.round((monthCompletedCount / monthlyGoal) * 100));

    const streak = App.computeReadingStreak(stats.dailySeconds || {});
    const chaptersCompleted = (stats.chaptersCompleted || []).length;
    const highlights = (App.state.highlights || []).length;
    const notes = (App.state.notes || []).length;
    const logs = global.HelixStorage.getLocalTelemetry();

    // Real Genre Distribution from user's Reading / Completed / Want to Read books
    const userBookIds = Array.from(new Set([...(App.state.reading || []), ...(App.state.completed || []), ...(App.state.wantToRead || [])]));
    const genreCounts = {};
    userBookIds.forEach((id) => {
      const b = App.findBookById(id);
      if (b && b.topic) genreCounts[b.topic] = (genreCounts[b.topic] || 0) + 1;
    });
    const genreEntries = Object.entries(genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);

    // Real 7-day breakdown (no fabricated history!)
    const last7 = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      last7.push({ label: iso.slice(5), mins: Math.round(((stats.dailySeconds || {})[iso] || 0) / 60) });
    }

    // Real 6-Month Monthly Reading History (strictly aggregated from real dailySeconds + completedDates)
    const monthlyMap = {};
    const nowRef = new Date();
    const last6Months = [];
    for (let m = 5; m >= 0; m--) {
      const dt = new Date(nowRef.getFullYear(), nowRef.getMonth() - m, 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      monthlyMap[ym] = { ym, label: dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }), mins: 0, books: 0 };
      last6Months.push(monthlyMap[ym]);
    }
    for (const [dayIso, sec] of Object.entries(stats.dailySeconds || {})) {
      const ym = String(dayIso).slice(0, 7);
      if (monthlyMap[ym]) monthlyMap[ym].mins += Math.round((Number(sec) || 0) / 60);
    }
    for (const dtStr of Object.values(stats.completedDates || {})) {
      const ym = String(dtStr).slice(0, 7);
      if (monthlyMap[ym]) monthlyMap[ym].books += 1;
    }
    const avgGoalPct = Math.round((dailyPct + monthlyPct + annualPct) / 3);

    const isNewUser = totalSec === 0 && completed === 0 && chaptersCompleted === 0;
    const emptyBannerHtml = isNewUser
      ? `<div class="editorial-card" style="margin-bottom:1.25rem; border-left:4px solid var(--accent);">
           <h3 class="section-heading">Start Your Authentic Reading Log</h3>
           <p style="font-size:0.86rem; color:var(--text2); margin-top:0.25rem;">Your statistics start at zero and never fabricate historical data. Open any book and turn pages to automatically record active reading time (idle browser time is excluded), streaks, and chapters completed.</p>
         </div>`
      : '';

    target.innerHTML = `
      ${emptyBannerHtml}
      <div class="stats-grid">
        <div class="stat-tile"><div class="stat-tile-val">${totalTimeLabel}</div><div class="stat-tile-lbl">Active Reading Time</div></div>
        <div class="stat-tile"><div class="stat-tile-val">${streak} day${streak === 1 ? '' : 's'}</div><div class="stat-tile-lbl">Current Streak</div></div>
        <div class="stat-tile"><div class="stat-tile-val">${chaptersCompleted}</div><div class="stat-tile-lbl">Chapters Completed</div></div>
        <div class="stat-tile"><div class="stat-tile-val">${completed} / ${annualGoal}</div><div class="stat-tile-lbl">Books Completed (${annualPct}%)</div></div>
      </div>

      <div class="editorial-card" style="margin-bottom:1.25rem;">
        <h3 class="section-heading" style="margin-bottom:0.85rem;">Reading Goals &amp; Reminders</h3>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:1rem;">
          <div>
            <div style="display:flex; justify-content:space-between; font-size:0.84rem; font-weight:700;">
              <span>Daily Target: ${todayMin} / ${dailyGoal} min</span>
              <div>
                <button class="btn-secondary btn-sm" style="padding:0.1rem 0.45rem;" onclick="HelixApp.updateGoalField('daily', -5)">−</button>
                <button class="btn-secondary btn-sm" style="padding:0.1rem 0.45rem;" onclick="HelixApp.updateGoalField('daily', 5)">+</button>
              </div>
            </div>
            <div class="progress-track" style="margin-top:0.45rem;"><div class="progress-fill" style="width:${dailyPct}%"></div></div>
          </div>
          <div>
            <div style="display:flex; justify-content:space-between; font-size:0.84rem; font-weight:700;">
              <span>Monthly Target: ${monthCompletedCount} / ${monthlyGoal} books</span>
              <div>
                <button class="btn-secondary btn-sm" style="padding:0.1rem 0.45rem;" onclick="HelixApp.updateGoalField('monthly', -1)">−</button>
                <button class="btn-secondary btn-sm" style="padding:0.1rem 0.45rem;" onclick="HelixApp.updateGoalField('monthly', 1)">+</button>
              </div>
            </div>
            <div class="progress-track" style="margin-top:0.45rem;"><div class="progress-fill" style="width:${monthlyPct}%"></div></div>
          </div>
          <div>
            <div style="display:flex; justify-content:space-between; font-size:0.84rem; font-weight:700;">
              <span>Annual Challenge: ${completed} / ${annualGoal} books</span>
              <div>
                <button class="btn-secondary btn-sm" style="padding:0.1rem 0.45rem;" onclick="HelixApp.updateReadingGoal(-1)">−</button>
                <button class="btn-secondary btn-sm" style="padding:0.1rem 0.45rem;" onclick="HelixApp.updateReadingGoal(1)">+</button>
              </div>
            </div>
            <div class="progress-track" style="margin-top:0.45rem;"><div class="progress-fill" style="width:${annualPct}%"></div></div>
          </div>
        </div>
        <div style="margin-top:1rem; padding-top:0.85rem; border-top:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0.6rem;">
          <span style="font-size:0.82rem; color:var(--text2);">Optional Browser Reminders: <strong>${stats.remindersEnabled ? 'Enabled' : 'Off'}</strong></span>
          <button class="btn-secondary btn-sm" onclick="HelixApp.toggleReadingReminders()">${stats.remindersEnabled ? 'Disable Reminders' : 'Enable Daily Reminder'}</button>
        </div>
      </div>

      <div class="detail-two-col" style="margin-bottom:1.25rem;">
        <div class="editorial-card">
          <h3 class="section-heading" style="margin-bottom:0.85rem;">Daily Reading Time (Last 7 Days)</h3>
          <div style="display:flex; align-items:flex-end; gap:0.6rem; height:110px; padding-top:0.5rem;">
            ${last7
              .map((d) => {
                const barH = Math.max(4, Math.min(82, Math.round((d.mins / Math.max(20, dailyGoal)) * 82)));
                return `<div style="flex:1; display:flex; flex-direction:column; align-items:center; gap:0.25rem;"><span style="font-size:0.68rem; color:var(--text3);">${d.mins}m</span><div style="width:100%; max-width:34px; height:${barH}px; border-radius:4px; background:${d.mins > 0 ? 'var(--accent)' : 'var(--border)'};"></div><span style="font-size:0.7rem; color:var(--text3);">${escapeHtml(d.label)}</span></div>`;
              })
              .join('')}
          </div>
        </div>
        <div class="editorial-card">
          <h3 class="section-heading" style="margin-bottom:0.85rem;">Genre Distribution (${userBookIds.length} Library Titles)</h3>
          ${
            genreEntries.length
              ? genreEntries
                  .map(([g, cnt]) => {
                    const pct = Math.round((cnt / userBookIds.length) * 100);
                    return `<div style="margin-bottom:0.55rem;"><div style="display:flex; justify-content:space-between; font-size:0.8rem; font-weight:600;"><span>${escapeHtml(g)}</span><span>${cnt} (${pct}%)</span></div><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div></div>`;
                  })
                  .join('')
              : '<p style="font-size:0.84rem; color:var(--text3);">Add or open books to see your personal genre breakdown.</p>'
          }
          <div style="font-size:0.78rem; color:var(--text3); margin-top:0.75rem;">${highlights + notes} highlights &amp; personal notes saved.</div>
        </div>
      </div>

      <div class="editorial-card" style="margin-bottom:1.25rem;" id="activity-monthly-history">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.85rem;">
          <h3 class="section-heading">Monthly Reading History (Last 6 Months)</h3>
          <span class="status-tag">Combined Goal Progress: ${avgGoalPct}%</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:0.6rem;">
          ${last6Months.map((mo) => `
            <div style="padding:0.65rem 0.75rem; border-radius:var(--radius-sm); background:var(--bg2); border:1px solid var(--border);">
              <div style="font-size:0.75rem; font-weight:700; color:var(--text3);">${escapeHtml(mo.label)}</div>
              <div style="font-size:1rem; font-weight:800; color:var(--text1); margin-top:0.15rem;">${mo.mins} min</div>
              <div style="font-size:0.74rem; color:var(--accent2);">${mo.books} book${mo.books === 1 ? '' : 's'} completed</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="editorial-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
          <h3 class="section-heading">Recent Local Sessions</h3>
          <a class="btn-secondary btn-sm" href="monitor.html">Open Full Monitor</a>
        </div>
        ${
          logs.length
            ? logs
                .slice(0, 8)
                .map(
                  (l) => `
              <div class="record-card" style="margin-bottom:0.5rem;">
                <div><strong>${escapeHtml(l.user)}</strong> <span class="status-tag">${escapeHtml(l.method)}</span></div>
                <span style="font-size:0.78rem; color:var(--text3);">${escapeHtml(new Date(l.time).toLocaleString())}</span>
              </div>`
                )
                .join('')
            : '<p style="font-size:0.86rem; color:var(--text3);">No local sign-in events recorded yet.</p>'
        }
      </div>
    `;
  };

  // ── SETTINGS PAGE ──
  App.renderSettingsPage = function () {
    const target = document.getElementById('settings-content-target');
    if (!target) return;
    const theme = App.state.theme || 'ivory';

    const themeSpecs = [
      { id: 'ivory', name: 'Warm Ivory (Light)', sub: 'Cream editorial paper & forest green ink', bg: '#f7f3e9', card: '#fffdf8', bar: '#163c30', ink: '#1e2722', gold: '#c6a464' },
      { id: 'charcoal', name: 'Deep Charcoal (Dark)', sub: 'Nocturnal forest sanctuary & burnished brass', bg: '#07140f', card: '#0d2119', bar: '#112c22', ink: '#f2ead6', gold: '#d6b16a' },
      { id: 'sepia', name: 'Classic Sepia', sub: 'Soft aged vellum for low-glare reading', bg: '#efe4cf', card: '#f8efdd', bar: '#3f2e1f', ink: '#2d2217', gold: '#a57c3a' }
    ];

    target.innerHTML = `
      <div class="editorial-card settings-group-card" style="margin-bottom:1.25rem;">
        <div class="settings-group-head">
          <div>
            <div class="welcome-eyebrow">Visual Atmosphere</div>
            <h2 class="section-heading" style="margin-bottom:0.2rem;">Appearance &amp; Palette Preview</h2>
            <p style="font-size:0.84rem; color:var(--text2);">Preview and choose an editorial palette for reading and library organization.</p>
          </div>
          <span class="filter-chip" style="cursor:default;">Active: ${escapeHtml(themeSpecs.find((t) => t.id === theme)?.name || theme)}</span>
        </div>
        <div class="settings-theme-grid">
          ${themeSpecs.map((t) => `
            <button type="button" class="settings-theme-card ${theme === t.id ? 'is-active' : ''}" data-theme-preview="${t.id}" onclick="HelixApp.applyTheme('${t.id}')">
              <div class="settings-theme-swatch" style="background:${t.bg}; border-color:${t.gold}44;" aria-hidden="true">
                <div class="swatch-sidebar" style="background:${t.bar};">
                  <span style="background:${t.gold};"></span>
                  <span style="background:rgba(255,255,255,0.28); width:70%;"></span>
                  <span style="background:rgba(255,255,255,0.18); width:55%;"></span>
                </div>
                <div class="swatch-canvas">
                  <div class="swatch-hero" style="background:${t.card}; border:1px solid ${t.gold}55;">
                    <div class="swatch-line-lg" style="background:${t.ink};"></div>
                    <div class="swatch-line-sm" style="background:${t.gold};"></div>
                  </div>
                  <div class="swatch-cards">
                    <span style="background:${t.card}; border-top:2px solid ${t.gold};"></span>
                    <span style="background:${t.card}; border-top:2px solid ${t.gold};"></span>
                  </div>
                </div>
              </div>
              <div class="settings-theme-meta">
                <strong>${t.name}</strong>
                <span>${t.sub}</span>
              </div>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="settings-two-col" style="margin-bottom:1.25rem;">
        <div class="editorial-card settings-group-card">
          <div class="welcome-eyebrow">Curated Tastes</div>
          <h2 class="section-heading" style="margin-bottom:0.25rem;">Reading Interests</h2>
          <p style="font-size:0.84rem; color:var(--text2); margin-bottom:0.85rem;">Selected genres tailor your Recommended Books shelf on Home.</p>
          <div class="filters-row">
            ${AVAILABLE_INTERESTS.map((t) => {
              const active = (App.state.interests || []).includes(t);
              return `<button class="filter-chip ${active ? 'active' : ''}" onclick="HelixApp.toggleInterest('${t}'); HelixApp.renderSettingsPage();">${t}</button>`;
            }).join('')}
          </div>
        </div>

        <div class="editorial-card settings-group-card">
          <div class="welcome-eyebrow">Device Cache &amp; Books</div>
          <h2 class="section-heading" style="margin-bottom:0.25rem;">Offline Library &amp; Storage</h2>
          <p style="font-size:0.84rem; color:var(--text2); margin-bottom:0.85rem;">Public-domain editions saved in IndexedDB for offline reading.</p>
          <div id="settings-offline-storage-target" style="font-size:0.85rem; color:var(--text3);">Calculating browser storage...</div>
        </div>
      </div>

      <div class="editorial-card" id="settings-account-card">
        <h3 class="section-heading" style="margin-bottom:0.35rem;">Account, Cloud Sync &amp; Data Portability</h3>
        <p style="font-size:0.85rem; color:var(--text2); margin-bottom:0.75rem;">Active profile: <strong>${escapeHtml(App.currentUser)}</strong> · Mode: <strong>${global.HelixFirebase && global.HelixFirebase.getStatus().configured ? escapeHtml(global.HelixFirebase.getStatus().mode.toUpperCase()) : 'Local-Only Fallback'}</strong>${global.HelixFirebase && global.HelixFirebase.getStatus().signedIn ? ` · ${global.HelixFirebase.getStatus().emailVerified ? 'Verified Account' : 'Unverified Email'}` : ''} · Sync: <strong id="settings-sync-state">${escapeHtml((global.HelixFirebase && global.HelixFirebase.getSyncDiagnostics().state) || 'local')}</strong></p>
        <form onsubmit="event.preventDefault(); HelixAuth.updateDisplayName(document.getElementById('settings-display-name-input')?.value);" style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center; margin-bottom:0.9rem;">
          <input type="text" id="settings-display-name-input" value="${escapeHtml(App.currentUser)}" placeholder="Reader display name..." style="padding:0.42rem 0.7rem; border:1px solid var(--border); border-radius:6px; background:var(--bg2); font-size:0.82rem; min-width:190px;" />
          <button type="submit" class="btn-secondary btn-sm">Save Display Name</button>
        </form>
        <div style="display:flex; flex-direction:column; gap:0.55rem; margin-bottom:1rem;">
          <label style="display:inline-flex; align-items:center; gap:0.5rem; font-size:0.84rem; cursor:pointer;">
            <input type="checkbox" ${global.HelixStorage.isTelemetryEnabled() ? 'checked' : ''} onchange="HelixStorage.setTelemetryEnabled(this.checked); HelixApp.showNotification(this.checked ? 'Local session log enabled (stored strictly on this device).' : 'Local session log disabled & cleared.');" style="accent-color:var(--accent);" />
            Optional Local Sign-In Log (offline only)
          </label>
          <label style="display:inline-flex; align-items:center; gap:0.5rem; font-size:0.84rem; cursor:pointer;">
            <input type="checkbox" ${Boolean(App.state.notesConsent)} onchange="HelixApp.state.notesConsent=this.checked; HelixApp.saveCurrentState(); HelixApp.showNotification(this.checked ? 'Cloud sync enabled for personal highlights & notes (UID-protected).' : 'Notes & highlights kept strictly local.');" style="accent-color:var(--accent);" />
            Consent to Sync Highlights &amp; Notes to Cloud Firestore (private imported ebooks always stay local)
          </label>
          <label style="display:inline-flex; align-items:center; gap:0.5rem; font-size:0.84rem; cursor:pointer;">
            <input type="checkbox" ${global.HelixTelemetry && global.HelixTelemetry.hasCloudConsent() ? 'checked' : ''} onchange="HelixTelemetry?.setCloudConsent(this.checked); HelixApp.showNotification(this.checked ? 'Sanitized diagnostic telemetry upload enabled.' : 'Telemetry restricted strictly to local browser channel.');" style="accent-color:var(--accent);" />
            Consent to Send Sanitized Diagnostic Logs (never logs emails, passwords, tokens, notes, or search queries)
          </label>
        </div>
        <div style="display:flex; gap:0.65rem; flex-wrap:wrap; margin-bottom:1rem;">
          <button class="btn-primary btn-sm" onclick="HelixAuth.exportLibraryBackup()">Export Library Backup (.json)</button>
          <label class="btn-secondary btn-sm" style="cursor:pointer;">
            Restore Backup
            <input type="file" accept=".json" style="display:none;" onchange="if(this.files[0]) HelixAuth.importLibraryBackup(this.files[0]); this.value='';" />
          </label>
          <button class="btn-secondary btn-sm" onclick="HelixApp.navigate('auth')">Switch / Sign In</button>
          <button class="btn-secondary btn-sm" onclick="HelixAuth.logoutUser()">Sign Out</button>
          ${global.HelixFirebase && global.HelixFirebase.getStatus().signedIn ? `<button class="btn-secondary btn-sm" onclick="HelixFirebase.syncUserStateToCloud(HelixApp.state).then(r => HelixApp.showNotification(r.ok ? 'Synced cleanly to Firestore.' : (r.error || 'Queued for retry')))">Sync Cloud Now</button>` : ''}
          ${global.HelixFirebase && global.HelixFirebase.getStatus().signedIn && !global.HelixFirebase.getStatus().emailVerified && !global.HelixFirebase.getStatus().isAnonymous ? `<button class="btn-secondary btn-sm" onclick="HelixAuth.resendVerification()">Resend Verification Email</button>` : ''}
          ${global.HelixFirebase && global.HelixFirebase.getStatus().signedIn && !global.HelixFirebase.getStatus().isAnonymous && !(global.HelixFirebase.getStatus().linkedProviders || []).includes('google.com') ? `<button class="btn-secondary btn-sm" onclick="HelixAuth.linkExternalProvider('Google')">Link Google Account</button>` : ''}
          ${global.HelixFirebase && global.HelixFirebase.getStatus().signedIn && !global.HelixFirebase.getStatus().isAnonymous && !(global.HelixFirebase.getStatus().linkedProviders || []).includes('github.com') ? `<button class="btn-secondary btn-sm" onclick="HelixAuth.linkExternalProvider('GitHub')">Link GitHub Account</button>` : ''}
          <button class="btn-secondary btn-sm" onclick="HelixApp.clearRecentSearches(); HelixApp.showNotification('Search history cleared.');">Clear Search History</button>
          <button class="btn-secondary btn-sm" style="color:var(--coral);" onclick="HelixApp.confirmDeleteAllLocalData()">Delete All Local Data</button>
          <button class="btn-secondary btn-sm" id="settings-delete-account-btn" style="color:var(--coral); border-color:var(--coral);" onclick="HelixAuth.deleteAccount()">Delete Account</button>
        </div>
        <form onsubmit="HelixAuth.handleChangePasswordUI(event)" style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center; padding-top:0.75rem; border-top:1px solid var(--border);">
          <input type="password" id="settings-cur-pw" placeholder="Current password" style="padding:0.4rem 0.65rem; border:1px solid var(--border); border-radius:6px; background:var(--bg2); font-size:0.82rem;" required />
          <input type="password" id="settings-new-pw" placeholder="New password (min 6 chars)" style="padding:0.4rem 0.65rem; border:1px solid var(--border); border-radius:6px; background:var(--bg2); font-size:0.82rem;" required />
          <button type="submit" class="btn-secondary btn-sm">Change Account Password</button>
        </form>
      </div>

      <div class="editorial-card" style="margin-top:1.25rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.35rem;">
          <h3 class="section-heading">Developer Access</h3>
          ${global.HelixDevTools && global.HelixDevTools.isDevMode() ? '<span class="status-tag" style="border-color:var(--accent); color:var(--accent);">🛠️ Developer Mode Active</span>' : ''}
        </div>
        <p style="font-size:0.85rem; color:var(--text2); margin-bottom:0.85rem;">Enter Developer Mode using an authorized Firebase developer account (server-verified <code>admin</code> or <code>developer</code> Custom Claim) to inspect diagnostics, feature flags, and live telemetry.</p>
        <div style="display:flex; gap:0.65rem; flex-wrap:wrap; align-items:center;">
          ${
            global.HelixDevTools && global.HelixDevTools.isDevMode()
              ? `<button class="btn-primary btn-sm" onclick="HelixApp.navigate('developer')">Open Developer Settings</button><a class="btn-secondary btn-sm" href="monitor.html" target="_blank" rel="noopener noreferrer">Open Live Monitor ↗</a><button class="btn-secondary btn-sm" style="color:var(--coral);" onclick="HelixDevTools.exitDeveloperMode()">Exit Developer Mode</button>`
              : `<button class="btn-secondary btn-sm" id="settings-enter-dev-btn" onclick="HelixDevTools?.promptUnlockAndOpen()">Enter Developer Mode</button>`
          }
        </div>
      </div>
    `;

    if (global.HelixPWA && typeof global.HelixPWA.renderSettingsPanel === 'function') {
      global.HelixPWA.renderSettingsPanel();
    }

    global.HelixStorage.getOfflineStorageStats().then((stats) => {
      const box = document.getElementById('settings-offline-storage-target');
      if (!box) return;
      const usedMb = (stats.bytesUsed / (1024 * 1024)).toFixed(2);
      const quotaMb = Math.round(stats.quotaBytes / (1024 * 1024));
      if (stats.records.length === 0) {
        box.innerHTML = `<div>Using <strong>${usedMb} MB</strong> of ${quotaMb} MB offline allowance. No public-domain downloads cached yet.</div>`;
        return;
      }
      box.innerHTML = `
        <div style="margin-bottom:0.75rem;">Using <strong>${usedMb} MB</strong> of ${quotaMb} MB (${stats.records.length} offline title${stats.records.length === 1 ? '' : 's'})</div>
        <div style="display:flex; flex-direction:column; gap:0.5rem;">
          ${stats.records
            .map(
              (r) => `
            <div class="record-card" style="padding:0.65rem 0.9rem;">
              <div>
                <div style="font-weight:700; font-size:0.86rem;">${escapeHtml(r.title)}</div>
                <div style="font-size:0.75rem; color:var(--text3);">${escapeHtml(r.sourceLabel)} · ${(r.bytes / 1024).toFixed(0)} KB</div>
              </div>
              <div style="display:flex; gap:0.4rem;">
                <button class="btn-secondary btn-sm" data-book-id="${escapeHtml(r.id)}" onclick="HelixReader.openBook(this.dataset.bookId)">Open</button>
                <button class="btn-secondary btn-sm" style="color:var(--coral);" data-book-id="${escapeHtml(r.id)}" onclick="HelixApp.removeOfflineBook(this.dataset.bookId)">Delete</button>
              </div>
            </div>`
            )
            .join('')}
        </div>
      `;
    });
  };

  App.deleteImportedBook = async function (bookId) {
    if (!window.confirm('Delete this imported book from your local library?')) return;
    await global.HelixStorage.deleteCustomBook(bookId);
    await global.HelixStorage.deleteBookText(bookId);
    App.customBooks = App.customBooks.filter((b) => b.id !== bookId);
    App.state.reading = App.state.reading.filter((id) => id !== bookId);
    App.state.favorites = App.state.favorites.filter((id) => id !== bookId);
    App.state.completed = App.state.completed.filter((id) => id !== bookId);
    App.saveCurrentState();
    App.renderLibraryPage();
    App.showNotification('Deleted imported book.');
  };

  App.confirmDeleteAllLocalData = async function () {
    if (!window.confirm('Delete ALL local reading progress, highlights, notes, collections, preferences, and imported books from this browser?')) return;
    await global.HelixStorage.deleteAllLocalData(App.currentUser);
    App.state = global.HelixStorage.createEmptyUserState();
    App.customBooks = [];
    App.applyTheme(App.state.theme);
    App.updateNavProfile();
    App.renderSettingsPage();
    App.renderHomePage();
    App.showNotification('All local reading data deleted.');
  };

  App.handleFileImport = async function (file) {
    if (!file) return;
    const statusEl = document.getElementById('import-file-status');
    try {
      if (statusEl) statusEl.textContent = `Validating & parsing "${file.name}"...`;
      const parsed = await global.HelixImporter.importFile(file);
      const duplicate = global.HelixImporter.findDuplicateImport(parsed, [...App.customBooks, ...App.masterBooks]);
      if (duplicate) {
        if (statusEl) statusEl.textContent = `Duplicate detected: "${duplicate.title}" is already in your library.`;
        App.showNotification(`"${duplicate.title}" is already in your library — opening existing copy.`);
        global.HelixReader.openBook(duplicate.id);
        return;
      }

      const book = global.HelixImporter.buildImportedBookObject(parsed);
      const rawBuf = book._rawBuffer;
      delete book._rawBuffer;
      if (rawBuf) {
        const fileSave = await global.HelixStorage.saveBookFile(book.id, rawBuf, { title: book.title, format: book.importFormat });
        if (!fileSave || !fileSave.ok) {
          throw new Error('Browser storage quota exceeded for this file. Free space in Settings → Offline Library.');
        }
      }
      await global.HelixStorage.saveCustomBook(book);
      App.customBooks.unshift(book);
      if (!App.state.reading.includes(book.id)) App.state.reading.unshift(book.id);
      App.addXP(100);
      App.saveCurrentState();
      if (statusEl) statusEl.textContent = `Imported "${book.title}" (${book.chapters.length} chapters${book.coverUrl ? ' · Embedded cover extracted' : ''})`;
      App.showNotification(`Imported "${book.title}" (+100 XP)`);
      global.HelixReader.openBook(book.id);
    } catch (e) {
      if (statusEl) statusEl.textContent = e.message;
      App.showNotification(e.message);
    }
  };

  App.submitPastedBook = async function () {
    const title = document.getElementById('import-title').value.trim();
    const author = document.getElementById('import-author').value.trim();
    const topic = document.getElementById('import-category').value;
    const content = document.getElementById('import-content').value.trim();
    if (!title || !author || !content) {
      App.showNotification('Title, author, and text content are required.');
      return;
    }
    const chapters = global.HelixAPI.parseChaptersFromPlainText(content, title);
    const book = global.HelixImporter.buildImportedBookObject({ title, author, topic, chapters });
    await global.HelixStorage.saveCustomBook(book);
    App.customBooks.unshift(book);
    if (!App.state.reading.includes(book.id)) App.state.reading.unshift(book.id);
    App.addXP(100);
    App.saveCurrentState();

    document.getElementById('import-title').value = '';
    document.getElementById('import-author').value = '';
    document.getElementById('import-content').value = '';
    App.showNotification(`Saved "${title}" (+100 XP)`);
    global.HelixReader.openBook(book.id);
  };

  async function init() {
    App.currentUser = global.HelixAuth.getActiveUsername();
    App.state = global.HelixStorage.loadLocalState(App.currentUser);
    App.applyTheme(App.state.theme || 'ivory', false);
    App.updateNavProfile();
    if (global.HelixDevTools && typeof global.HelixDevTools.syncDevNavVisibility === 'function') {
      global.HelixDevTools.syncDevNavVisibility();
    }
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('INFO', 'System', 'APP_BOOT', 'Helix Reader workspace initialized');
    }

    const dropzone = document.getElementById('ebook-dropzone');
    const fileInput = document.getElementById('ebook-file-input');
    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => fileInput.click());
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) App.handleFileImport(e.dataTransfer.files[0]);
      });
      fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          App.handleFileImport(e.target.files[0]);
          e.target.value = '';
        }
      });
    }

    setInterval(() => {
      App.quoteIdx = (App.quoteIdx + 1) % AUTH_QUOTES.length;
      const qTxt = document.getElementById('auth-quote-text');
      const qAut = document.getElementById('auth-quote-author');
      if (qTxt && qAut) {
        qTxt.textContent = AUTH_QUOTES[App.quoteIdx].text;
        qAut.textContent = AUTH_QUOTES[App.quoteIdx].author;
      }
    }, 6500);

    window.addEventListener('click', (e) => {
      const dd = document.getElementById('profile-dropdown');
      if (dd) dd.classList.remove('show');
      const sug = document.getElementById('header-suggestions');
      if (sug && !e.target.closest('.header-search-wrap')) sug.classList.remove('show');
      const heroSug = document.getElementById('home-hero-suggestions');
      if (heroSug && !e.target.closest('.welcome-search-form')) heroSug.classList.remove('show');
    });

    window.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault();
        const cmdk = document.getElementById('command-palette-modal');
        if (cmdk && cmdk.classList.contains('show')) App.closeCommandPalette();
        else App.openCommandPalette();
        return;
      }
      if (e.key !== 'Escape') return;
      App.closeCommandPalette();
      const dd = document.getElementById('profile-dropdown');
      if (dd) dd.classList.remove('show');
      const sug = document.getElementById('header-suggestions');
      if (sug) sug.classList.remove('show');
      const heroSug = document.getElementById('home-hero-suggestions');
      if (heroSug) heroSug.classList.remove('show');
      App.closeQuickPreview();
      App.closeMobileMoreSheet();
      const citModal = document.getElementById('citation-modal');
      if (citModal) citModal.classList.remove('show');
      const copilotDrawer = document.getElementById('helix-copilot-drawer');
      if (copilotDrawer && copilotDrawer.classList.contains('show')) copilotDrawer.classList.remove('show');
      const transPanel = document.getElementById('translate-popup-panel');
      if (transPanel) transPanel.classList.remove('show');
      if (global.HelixReader && typeof global.HelixReader.hideDictPopup === 'function') {
        global.HelixReader.hideDictPopup();
      }
      if (global.HelixDevTools && typeof global.HelixDevTools.closeDevAuthModal === 'function') {
        global.HelixDevTools.closeDevAuthModal();
      }
    });

    const [catalogBooks, customBooks] = await Promise.all([
      global.HelixCatalog.loadCatalog(),
      global.HelixStorage.getAllCustomBooks()
    ]);
    App.masterBooks = catalogBooks;
    App.customBooks = customBooks;
    App.checkBadgesUnlock();
    App.updateSidebarCounts();

    const applyHashRoute = () => {
      const rawHash = (window.location.hash || '').replace(/^#\/?/, '').trim();
      if (!rawHash) {
        App.navigate('home', true);
        return;
      }
      if (rawHash.startsWith('read/')) {
        const bid = decodeURIComponent(rawHash.slice(5));
        if (App.findBookById(bid) && global.HelixReader) {
          global.HelixReader.openBook(bid);
          return;
        }
      }
      if (rawHash.startsWith('book/')) {
        const bid = decodeURIComponent(rawHash.slice(5));
        if (App.findBookById(bid)) {
          App.openBookDetails(bid);
          return;
        }
      }
      const route = rawHash.split('/')[0].toLowerCase();
      if (HASH_ROUTES.has(route)) {
        App.navigate(route, true);
      } else {
        App.navigate('home', true);
      }
    };

    window.addEventListener('hashchange', applyHashRoute);
    applyHashRoute();
    App.hydrateCatalogueFromStorage()
      .then((cachedBrowseSnap) => App.startAutomaticCataloguePreload(cachedBrowseSnap))
      .catch(() => App.startAutomaticCataloguePreload(null));

    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
        if (reg) {
          if (global.HelixPWA && typeof global.HelixPWA.bindServiceWorkerUpdates === 'function') {
            global.HelixPWA.bindServiceWorkerUpdates(reg);
          }
          reg.addEventListener('updatefound', () => {
            if (global.HelixTelemetry) {
              global.HelixTelemetry.emit('INFO', 'ServiceWorker', 'SW_UPDATE', 'Service worker update detected in clone scope');
            }
          });
        }
      }).catch(() => {});
    }

    App.applyCloudSnapshotMerge = function (remote) {
      if (!remote || typeof remote !== 'object' || !global.HelixFirebase) return;
      const merged = global.HelixFirebase.mergeStatesWithConflictResolution(App.state, remote);
      App.state = merged;
      if (remote.displayName && typeof remote.displayName === 'string' && remote.displayName.trim().length >= 2 && App.currentUser === 'Guest Reader') {
        App.currentUser = remote.displayName.trim().slice(0, 80);
        global.HelixStorage.safeStore.setItem('helix_v2_current_user', App.currentUser);
      }
      global.HelixStorage.saveLocalState(App.currentUser, App.state);
      App.applyTheme(App.state.theme || 'ivory', false);
      App.updateSidebarCounts();
      App.updateNavProfile();
      if (App.currentPage === 'settings') App.renderSettingsPage();
      if (App.currentPage === 'library') App.renderLibraryPage();
      if (App.currentPage === 'collections') App.renderCollectionsPage();
      if (App.currentPage === 'activity') App.renderActivityPage();
    };

    if (global.HelixFirebase && typeof global.HelixFirebase.init === 'function') {
      global.HelixFirebase.subscribeAuth(async (fbStatus) => {
        if (global.HelixAuth && typeof global.HelixAuth.renderAuthConnectivityStatus === 'function') {
          global.HelixAuth.renderAuthConnectivityStatus();
        }
        if (global.HelixDevTools && typeof global.HelixDevTools.syncDevNavVisibility === 'function') {
          global.HelixDevTools.syncDevNavVisibility();
        }
        if (fbStatus.signedIn) {
          const provId = fbStatus.providerId || '';
          const providerLabel = provId.includes('google') ? 'Google OAuth (Firebase)'
            : provId.includes('github') ? 'GitHub OAuth (Firebase)'
            : (fbStatus.isAnonymous ? 'Firebase Guest' : 'Firebase Email Account');
          if (!fbStatus.isAnonymous) {
            const fbName = (fbStatus.displayName || 'Helix Member').trim();
            if (fbName && (!App.currentUser || App.currentUser === 'Guest Reader')) {
              if (global.HelixAuth && typeof global.HelixAuth.setActiveSession === 'function') {
                global.HelixAuth.setActiveSession(fbName, providerLabel);
              } else {
                App.loadUserSession(fbName);
              }
            } else {
              global.HelixStorage.safeStore.setItem('helix_v2_auth_provider', providerLabel);
            }
          }
          App.updateNavProfile();
          if (App.currentPage === 'settings') App.renderSettingsPage();
          const remote = await global.HelixFirebase.pullUserStateFromCloud();
          if (remote && typeof remote === 'object') {
            App.applyCloudSnapshotMerge(remote);
          }
        }
      });
      global.HelixFirebase.init();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
  global.HelixApp = App;
})(window);
