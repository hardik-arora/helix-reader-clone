/* ==========================================================================
   Helix Reader v2 — Core Application Controller & Views
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml, sanitizeUrl } = global.HelixSecurity;

  const ALL_THEMES = [
    'dark', 'light', 'sepia', 'old-money', 'mahogany', 'midnight', 'emerald', 'amethyst',
    'matcha', 'autumn', 'cyberpunk', 'sakura', 'solarized', 'quartz', 'ember', 'synthwave',
    'forest-gold', 'cappuccino', 'eclipse', 'nordic-frost', 'nebula', 'sunset', 'matrix',
    'candy', 'supernova', 'glacial', 'saturn', 'holographic', 'obsidian', 'bloodmoon',
    'toxic', 'deepsea', 'phantom', 'alien', 'magma', 'peacock', 'glitch', 'quantum',
    'timewarp', 'acidcyber', 'singularity', 'jadedynasty', 'galacticrust', 'plasmastorm'
  ];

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

  const App = {
    masterBooks: [],
    dynamicSearchCache: [],
    customBooks: [],
    currentUser: 'Guest Reader',
    state: global.HelixStorage.createEmptyUserState(),
    currentPage: 'home',
    activeSearchCategory: 'All',
    activeSearchContinent: 'All',
    activeSearchQuery: '',
    activeSearchSort: 'relevance',
    activeLibTab: 'reading',
    slideIdx: 0,
    slideTimer: null,
    featuredBooks: [],
    quoteIdx: 0,
    searchTimer: null,
    searchAbort: null,
    lastGlobalQuery: ''
  };

  App.getAllBooks = function () {
    return [...App.masterBooks, ...App.dynamicSearchCache, ...App.customBooks];
  };

  App.findBookById = function (bookId) {
    return App.getAllBooks().find((b) => b.id === bookId) || null;
  };

  App.saveCurrentState = function () {
    global.HelixStorage.saveLocalState(App.currentUser, App.state);
  };

  App.loadUserSession = function (username) {
    App.currentUser = username || 'Guest Reader';
    App.state = global.HelixStorage.loadLocalState(App.currentUser);
    App.applyTheme(App.state.theme || 'old-money');
    App.updateNavProfile();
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
    const dashXp = document.getElementById('dash-xp');
    if (dashXp) dashXp.textContent = `${App.state.xp} XP`;
    const profXp = document.getElementById('profile-xp');
    if (profXp) profXp.textContent = `${App.state.xp} XP`;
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
        if (badge) App.showNotification(`🏆 Achievement Unlocked: ${badge.title}!`);
      }
    });
    App.saveCurrentState();
  };

  App.applyTheme = function (themeName) {
    ALL_THEMES.forEach((t) => document.body.classList.remove(`${t}-theme`));
    const valid = ALL_THEMES.includes(themeName) ? themeName : 'old-money';
    App.state.theme = valid;
    if (valid !== 'dark') {
      document.body.classList.add(`${valid}-theme`);
    }
    App.saveCurrentState();
    document.querySelectorAll('.theme-slide-card').forEach((card) => {
      card.classList.toggle('active', card.dataset.theme === valid);
    });
    const dd = document.getElementById('theme-dropdown');
    if (dd) dd.classList.remove('show');
    App.closeMobileThemeSheet();
  };

  App.toggleThemeDropdown = function (e) {
    if (e) e.stopPropagation();
    const profDd = document.getElementById('profile-dropdown');
    if (profDd) profDd.classList.remove('show');
    if (window.innerWidth <= 768) {
      const overlay = document.getElementById('mobile-theme-overlay');
      if (overlay) overlay.classList.add('show');
    } else {
      const dd = document.getElementById('theme-dropdown');
      if (dd) dd.classList.toggle('show');
    }
  };

  App.closeMobileThemeSheet = function () {
    const overlay = document.getElementById('mobile-theme-overlay');
    if (overlay) overlay.classList.remove('show');
  };

  App.slideThemes = function (dir, containerId, e) {
    if (e) e.stopPropagation();
    const el = document.getElementById(containerId);
    if (el) el.scrollBy({ left: dir === 'left' ? -200 : 200, behavior: 'smooth' });
  };

  App.updateNavProfile = function () {
    const nameEl = document.getElementById('profile-name');
    const xpEl = document.getElementById('profile-xp');
    const avEl = document.getElementById('profile-avatar');
    const provEl = document.getElementById('profile-provider');
    const user = App.currentUser || 'Guest Reader';
    if (nameEl) nameEl.textContent = user;
    if (xpEl) xpEl.textContent = `${App.state.xp || 0} XP`;
    if (avEl) avEl.textContent = user.charAt(0).toUpperCase();
    if (provEl) provEl.textContent = user === 'Guest Reader' ? '🍃 Guest Local Session' : '🔐 Local Encrypted Profile';
  };

  App.toggleProfileDropdown = function (e) {
    if (e) e.stopPropagation();
    const dd = document.getElementById('profile-dropdown');
    if (dd) dd.classList.toggle('show');
  };

  App.navigate = function (pageId) {
    App.currentPage = pageId;
    const nav = document.getElementById('main-top-nav');
    if (nav) nav.style.display = (pageId === 'auth' || pageId === 'reader') ? 'none' : 'flex';

    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));

    const pageEl = document.getElementById(`${pageId}-page`);
    if (pageEl) pageEl.classList.add('active');
    const navBtn = document.getElementById(`nav-${pageId}`);
    if (navBtn) navBtn.classList.add('active');

    if (pageId === 'home') App.renderDiscoverPage();
    if (pageId === 'search') App.renderSearchPage();
    if (pageId === 'library') App.renderLibraryPage();

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  App.showReaderView = function () {
    App.navigate('reader');
  };

  // ── Book Card Renderer ──
  App.renderBookCard = function (book) {
    const coverSrc = global.HelixAPI.resolveCoverUrl(book);
    const safeTitle = escapeHtml(book.title);
    const safeAuthor = escapeHtml(book.author);
    const safeTopic = escapeHtml(book.topic || 'General');
    const safeIsbn = escapeHtml(book.isbn || '');
    const badgeHtml = book.isCustom
      ? '<span class="book-badge-pill">Imported</span>'
      : (book.public_domain ? '<span class="book-badge-pill">Full Text</span>' : '<span class="book-badge-pill preview">Preview</span>');

    return `
      <div class="book-card" onclick="HelixApp.openBookDetails('${escapeHtml(book.id)}')">
        <div class="book-cover">
          ${badgeHtml}
          <img
            src="${coverSrc}"
            alt="${safeTitle}"
            loading="lazy"
            class="book-cover-img"
            onerror="HelixAPI.handleCoverImageError(this, '${safeIsbn}', '${safeTitle.replace(/'/g, '')}', '${safeAuthor.replace(/'/g, '')}', '${safeTopic.replace(/'/g, '')}')"
          />
        </div>
        <div class="book-card-info">
          <div class="book-title" title="${safeTitle}">${safeTitle}</div>
          <div class="book-author" title="${safeAuthor}">${safeAuthor}</div>
          <div class="book-card-meta">
            <span>${safeTopic}</span>
            <span>⭐ ${escapeHtml(book.rating || '4.6')}</span>
          </div>
        </div>
      </div>
    `;
  };

  App.scrollShelf = function (shelfId, dir) {
    const el = document.getElementById(shelfId);
    if (el) el.scrollBy({ left: dir * 520, behavior: 'smooth' });
  };

  // ── Discover / Home Page ──
  App.renderDiscoverPage = function () {
    const dashRead = document.getElementById('dash-read');
    const dashXp = document.getElementById('dash-xp');
    const dashBadges = document.getElementById('dash-badges');
    const dashStreak = document.getElementById('dash-streak');
    if (dashRead) dashRead.textContent = App.state.completed.length;
    if (dashXp) dashXp.textContent = `${App.state.xp || 0} XP`;
    if (dashBadges) dashBadges.textContent = `${App.state.badges.length} / ${ALL_BADGES.length}`;
    if (dashStreak) {
      const streak = Math.max(1, Math.min(30, 1 + App.state.reading.length + App.state.completed.length));
      dashStreak.textContent = `${streak} Day${streak > 1 ? 's' : ''}`;
    }

    const allBooks = [...App.masterBooks, ...App.customBooks];

    // Continue Reading Banner
    const continueTarget = document.getElementById('continue-reading-target');
    if (continueTarget) {
      const activeId = App.state.reading[0];
      const activeBook = activeId ? App.findBookById(activeId) : null;
      if (activeBook) {
        const pct = App.state.progress[activeBook.id] || 0;
        const cover = global.HelixAPI.resolveCoverUrl(activeBook);
        continueTarget.innerHTML = `
          <div class="continue-banner">
            <div class="continue-banner-left">
              <img src="${cover}" alt="${escapeHtml(activeBook.title)}" class="continue-mini-cover" />
              <div class="continue-meta">
                <div style="font-size:0.72rem; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.6px;">Continue Reading</div>
                <h3>${escapeHtml(activeBook.title)}</h3>
                <p>by ${escapeHtml(activeBook.author)} · ${pct}% complete</p>
                <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${pct}%"></div></div>
              </div>
            </div>
            <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
              <button class="btn-primary" onclick="HelixReader.openBook('${escapeHtml(activeBook.id)}')">📖 Resume Reading</button>
              <button class="btn-secondary" onclick="HelixApp.openBookDetails('${escapeHtml(activeBook.id)}')">Details</button>
            </div>
          </div>
        `;
      } else {
        continueTarget.innerHTML = '';
      }
    }

    // Shelves
    const setShelf = (id, list) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = list.slice(0, 14).map(App.renderBookCard).join('');
    };

    setShelf('shelf-public-domain', allBooks.filter((b) => b.public_domain));
    setShelf('shelf-science', allBooks.filter((b) => b.topic === 'Science' || b.topic === 'Technology'));
    setShelf('shelf-fiction', allBooks.filter((b) => ['Fiction', 'Romance', 'Mystery', 'Adventure', 'Poetry', 'Drama'].includes(b.topic)));
    setShelf('shelf-philosophy', allBooks.filter((b) => b.topic === 'Philosophy'));
    setShelf('shelf-history', allBooks.filter((b) => b.topic === 'History' || b.topic === 'Biography'));

    // Authors Spotlight
    const authorShelf = document.getElementById('shelf-authors');
    if (authorShelf) {
      authorShelf.innerHTML = global.HelixCatalog.FAMOUS_AUTHORS.map(
        (aut) => `
        <div class="author-item" onclick="HelixApp.openAuthorProfile('${escapeHtml(aut.name)}')">
          <div class="author-portrait" style="background:${aut.color}">
            <img src="${sanitizeUrl(aut.image)}" alt="${escapeHtml(aut.name)}" onerror="this.style.display='none'" />
            <span class="author-initials">${escapeHtml(aut.initials)}</span>
          </div>
          <div style="font-weight:700; font-size:0.9rem;">${escapeHtml(aut.name)}</div>
          <div style="font-size:0.74rem; color:var(--text3); margin-top:0.2rem;">${escapeHtml(aut.era)}</div>
        </div>`
      ).join('');
    }

    // Featured Hero Carousel (prefer public-domain flagships)
    const featuredPool = allBooks.filter((b) => b.public_domain).slice(0, 6);
    App.initFeaturedSlider(featuredPool.length ? featuredPool : allBooks.slice(0, 6));
  };

  App.initFeaturedSlider = function (books) {
    clearInterval(App.slideTimer);
    App.featuredBooks = books;
    App.slideIdx = 0;

    const slidesEl = document.getElementById('featured-slides-target');
    const dotsEl = document.getElementById('slider-dots-target');
    if (!slidesEl || !dotsEl || books.length === 0) return;

    slidesEl.innerHTML = books
      .map((book, idx) => {
        const cover = global.HelixAPI.resolveCoverUrl(book);
        return `
        <div class="featured-slide ${idx === 0 ? 'active' : ''}">
          <div class="featured-cover-wrap">
            <img src="${cover}" alt="${escapeHtml(book.title)}" onerror="HelixAPI.handleCoverImageError(this, '${escapeHtml(book.isbn || '')}', '${escapeHtml(book.title)}', '${escapeHtml(book.author)}', '${escapeHtml(book.topic)}')" />
          </div>
          <div class="featured-info">
            <span class="featured-eyebrow">${book.public_domain ? '✨ Public Domain Full Text' : '⭐ Featured Edition'} · ${escapeHtml(book.topic)}</span>
            <h2 class="featured-title">${escapeHtml(book.title)}</h2>
            <div class="featured-author">by ${escapeHtml(book.author)} · ${book.year < 0 ? Math.abs(book.year) + ' BC' : book.year}</div>
            <p class="featured-summary">${escapeHtml(book.summary)}</p>
            <div class="featured-actions">
              <button class="btn-primary" onclick="HelixReader.openBook('${escapeHtml(book.id)}')">📖 Read Full Book</button>
              <button class="btn-secondary" onclick="HelixApp.openBookDetails('${escapeHtml(book.id)}')">Overview & Quiz</button>
            </div>
          </div>
        </div>`;
      })
      .join('');

    dotsEl.innerHTML = books
      .map((_, idx) => `<span class="slider-dot ${idx === 0 ? 'active' : ''}" onclick="HelixApp.goToSlide(${idx})"></span>`)
      .join('');

    App.slideTimer = setInterval(() => App.navigateSlide(1), 6500);
  };

  App.goToSlide = function (idx) {
    const slides = document.querySelectorAll('.featured-slide');
    const dots = document.querySelectorAll('.slider-dot');
    if (!slides.length) return;
    App.slideIdx = ((idx % slides.length) + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle('active', i === App.slideIdx));
    dots.forEach((d, i) => d.classList.toggle('active', i === App.slideIdx));
  };

  App.navigateSlide = function (dir) {
    App.goToSlide(App.slideIdx + dir);
  };

  // ── Browse & Live Global Search ──
  App.handleSearchInput = function (val) {
    const globalInp = document.getElementById('global-search-input');
    const pageInp = document.getElementById('page-search-input');
    if (globalInp && globalInp.value !== val) globalInp.value = val;
    if (pageInp && pageInp.value !== val) pageInp.value = val;

    clearTimeout(App.searchTimer);
    App.searchTimer = setTimeout(() => {
      App.activeSearchQuery = val.trim();
      if (App.currentPage !== 'search') {
        App.navigate('search');
      } else {
        App.renderSearchPage();
      }
    }, 320);
  };

  App.searchQuery = function (q) {
    App.activeSearchQuery = q;
    App.activeSearchCategory = 'All';
    App.activeSearchContinent = 'All';
    const globalInp = document.getElementById('global-search-input');
    const pageInp = document.getElementById('page-search-input');
    if (globalInp) globalInp.value = q;
    if (pageInp) pageInp.value = q;
    App.navigate('search');
  };

  App.filterByTopic = function (topic) {
    App.activeSearchCategory = topic;
    App.activeSearchContinent = 'All';
    App.activeSearchQuery = '';
    App.navigate('search');
  };

  App.selectSearchCategory = function (cat) {
    App.activeSearchCategory = cat;
    App.renderSearchPage();
  };

  App.selectSearchContinent = function (cont) {
    App.activeSearchContinent = cont;
    App.renderSearchPage();
  };

  App.setSearchSort = function (sortVal) {
    App.activeSearchSort = sortVal;
    App.renderSearchPage();
  };

  App.renderSearchPage = function () {
    const categories = ['All', 'Public Domain', 'Fiction', 'Romance', 'Mystery', 'Adventure', 'Science', 'Technology', 'Philosophy', 'History', 'Biography', 'Poetry', 'Drama'];
    const continents = ['All', 'Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania'];

    const catRow = document.getElementById('categories-filter-row');
    if (catRow) {
      catRow.innerHTML = categories
        .map((c) => `<button class="filter-chip ${App.activeSearchCategory === c ? 'active' : ''}" onclick="HelixApp.selectSearchCategory('${c}')">${c}</button>`)
        .join('');
    }
    const contRow = document.getElementById('continents-filter-row');
    if (contRow) {
      contRow.innerHTML = continents
        .map((c) => `<button class="filter-chip ${App.activeSearchContinent === c ? 'active' : ''}" onclick="HelixApp.selectSearchContinent('${c}')">${c}</button>`)
        .join('');
    }

    let pool = [...App.masterBooks, ...App.customBooks];
    if (App.activeSearchQuery && App.dynamicSearchCache.length > 0) {
      const uniqueGlobal = App.dynamicSearchCache.filter(
        (gb) => !pool.some((lb) => lb.title.toLowerCase().trim() === gb.title.toLowerCase().trim())
      );
      pool = [...pool, ...uniqueGlobal];
    }

    let filtered = pool.filter((b) => {
      if (App.activeSearchCategory === 'Public Domain' && !b.public_domain) return false;
      if (App.activeSearchCategory !== 'All' && App.activeSearchCategory !== 'Public Domain' && b.topic !== App.activeSearchCategory) return false;
      if (App.activeSearchContinent !== 'All' && b.continent !== App.activeSearchContinent) return false;
      if (App.activeSearchQuery) {
        const words = App.activeSearchQuery.toLowerCase().split(/\s+/).filter(Boolean);
        return words.every(
          (w) =>
            b.title.toLowerCase().includes(w) ||
            b.author.toLowerCase().includes(w) ||
            (b.topic || '').toLowerCase().includes(w) ||
            (b.summary || '').toLowerCase().includes(w) ||
            (b.keywords || []).some((k) => k.toLowerCase().includes(w))
        );
      }
      return true;
    });

    // Sort
    if (App.activeSearchSort === 'title') {
      filtered.sort((a, b) => a.title.localeCompare(b.title));
    } else if (App.activeSearchSort === 'oldest') {
      filtered.sort((a, b) => (a.year || 1900) - (b.year || 1900));
    } else if (App.activeSearchSort === 'newest') {
      filtered.sort((a, b) => (b.year || 0) - (a.year || 0));
    } else if (App.activeSearchQuery) {
      const qLower = App.activeSearchQuery.toLowerCase();
      filtered.sort((a, b) => {
        const aExact = a.title.toLowerCase() === qLower ? 1 : 0;
        const bExact = b.title.toLowerCase() === qLower ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;
        const aStarts = a.title.toLowerCase().startsWith(qLower) ? 1 : 0;
        const bStarts = b.title.toLowerCase().startsWith(qLower) ? 1 : 0;
        return bStarts - aStarts;
      });
    }

    const heading = document.getElementById('search-heading-text');
    if (heading) {
      heading.textContent = App.activeSearchQuery
        ? `Results for "${App.activeSearchQuery}" (${filtered.length})`
        : `Browse Catalog · ${App.activeSearchCategory} (${filtered.length})`;
    }

    const grid = document.getElementById('search-results-grid');
    if (grid) {
      grid.innerHTML = filtered.length
        ? filtered.slice(0, 60).map(App.renderBookCard).join('')
        : `<div style="grid-column:1/-1; text-align:center; padding:3.5rem 1rem; color:var(--text3);">
             <div style="font-size:2.5rem; margin-bottom:0.75rem;">🔍</div>
             <p>No matches found locally. ${App.activeSearchQuery ? 'Searching Gutendex & Open Library...' : 'Try adjusting filters or typing a title/author.'}</p>
           </div>`;
    }

    if (App.activeSearchQuery && App.activeSearchQuery !== App.lastGlobalQuery) {
      App.triggerGlobalSearch(App.activeSearchQuery);
    }
  };

  App.triggerGlobalSearch = async function (query) {
    const ind = document.getElementById('global-search-indicator');
    App.lastGlobalQuery = query;
    if (App.searchAbort) App.searchAbort.abort();
    App.searchAbort = new AbortController();

    if (ind) {
      ind.style.display = 'block';
      ind.textContent = '🌐 Querying Project Gutenberg (Gutendex) & Open Library global catalog...';
    }

    try {
      const results = await global.HelixAPI.searchGlobalCatalog(query, App.searchAbort.signal, (partial) => {
        if (query !== App.activeSearchQuery) return;
        App.dynamicSearchCache = partial;
        App.renderSearchPage();
      });
      if (query !== App.activeSearchQuery) return;
      App.dynamicSearchCache = results;
      if (ind) ind.style.display = 'none';
      App.renderSearchPage();
    } catch (e) {
      if (e.name !== 'AbortError' && ind) {
        ind.style.display = 'none';
      }
    }
  };

  // ── Book Detail Page ──
  App.openBookDetails = function (bookId) {
    const book = App.findBookById(bookId);
    if (!book) return;
    const target = document.getElementById('book-detail-target');
    if (!target) return;

    const cover = global.HelixAPI.resolveCoverUrl(book);
    const isFav = App.state.favorites.includes(bookId);
    const isDone = App.state.completed.includes(bookId);
    const pct = App.state.progress[bookId] || 0;
    const yearDisplay = book.year < 0 ? `${Math.abs(book.year)} BC` : (book.year || 'Classic');
    const nlp = global.HelixTools.analyzeReadability(`${book.summary} ${book.excerpt}`);
    const estHours = Math.max(0.5, Math.round(((book.pages || 240) / 45) * 10) / 10);
    const legalLinks = global.HelixAPI.buildLegalLinks(book);

    target.innerHTML = `
      <button class="btn-secondary btn-sm" onclick="HelixApp.navigate('home')" style="margin-bottom:1.25rem;">← Back to Discover</button>

      <div class="detail-card">
        <div class="detail-cover-area">
          <div class="detail-cover-frame">
            <img src="${cover}" alt="${escapeHtml(book.title)}" onerror="HelixAPI.handleCoverImageError(this, '${escapeHtml(book.isbn || '')}', '${escapeHtml(book.title)}', '${escapeHtml(book.author)}', '${escapeHtml(book.topic)}')" />
          </div>
          <span class="detail-meta-chip" style="color:${book.public_domain ? 'var(--green)' : 'var(--gold)'};">
            ${book.isCustom ? '📥 Personal Imported Book' : (book.public_domain ? '✅ Public Domain Full Text' : '🔒 Copyrighted · Preview Mode')}
          </span>
        </div>

        <div class="detail-info-area">
          <div style="font-size:0.75rem; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:1px;">${escapeHtml(book.topic)}</div>
          <h1 style="font-family:var(--heading-font); font-size:clamp(1.8rem, 3.5vw, 2.5rem); font-weight:800; margin-top:0.2rem;">${escapeHtml(book.title)}</h1>
          <div style="font-size:1rem; color:var(--text2); font-weight:600; margin-top:0.25rem;">by ${escapeHtml(book.author)}</div>

          <div class="detail-meta-group">
            <span class="detail-meta-chip">📚 ${escapeHtml(book.pages)} Pages</span>
            <span class="detail-meta-chip">⏱️ ~${estHours} hrs</span>
            <span class="detail-meta-chip">⭐ ${escapeHtml(book.rating)}</span>
            <span class="detail-meta-chip">🌐 ${escapeHtml(book.language)}</span>
            <span class="detail-meta-chip">📅 ${escapeHtml(yearDisplay)}</span>
          </div>

          <p class="detail-description">${escapeHtml(book.summary)}</p>

          <div class="detail-quick-stats">
            <div class="quick-stat-box"><div class="quick-stat-lbl">Readability</div><div class="quick-stat-val">${escapeHtml(nlp.level)} (FRE ${nlp.score})</div></div>
            <div class="quick-stat-box"><div class="quick-stat-lbl">Your Progress</div><div class="quick-stat-val">${pct}%</div></div>
            <div class="quick-stat-box"><div class="quick-stat-lbl">Origin</div><div class="quick-stat-val">${escapeHtml(book.continent || 'Global')}</div></div>
          </div>

          <div class="detail-action-row">
            <button class="btn-primary" onclick="HelixReader.openBook('${escapeHtml(book.id)}')">
              📖 ${pct > 0 ? 'Continue Reading Inside Helix' : (book.public_domain || book.isCustom ? 'Read Full Book Inside Helix' : 'Open Preview Reader')}
            </button>
            <button class="btn-secondary" onclick="HelixApp.toggleFavorite('${escapeHtml(book.id)}')">${isFav ? '❤️ Favorited' : '♡ Favorite'}</button>
            <button class="btn-secondary" onclick="HelixApp.toggleCompleted('${escapeHtml(book.id)}')">${isDone ? '✅ Completed' : '☑ Mark Complete'}</button>
            <button class="btn-secondary" onclick="HelixTools.openCitationModal('${escapeHtml(book.id)}')">📜 Cite</button>
          </div>

          ${
            legalLinks.length > 0
              ? `<div style="margin-top:1rem; display:flex; flex-wrap:wrap; gap:0.45rem; align-items:center;">
                   <span style="font-size:0.75rem; color:var(--text3); font-weight:700;">Verified Sources:</span>
                   ${legalLinks.map((l) => `<a class="detail-meta-chip" href="${sanitizeUrl(l.url)}" target="_blank" rel="noopener noreferrer">↗ ${escapeHtml(l.label)}</a>`).join('')}
                 </div>`
              : ''
          }
        </div>
      </div>

      <div class="detail-two-col">
        <div>
          <h3 style="font-family:var(--heading-font); font-size:1.3rem; font-weight:800; margin-bottom:0.85rem;">📜 Opening Preview</h3>
          <div class="excerpt-preview-box">${escapeHtml(book.excerpt || book.summary || 'Open the reader above to start reading this edition.')}</div>
        </div>
        <div>
          <h3 style="font-family:var(--heading-font); font-size:1.3rem; font-weight:800; margin-bottom:0.85rem;">🎒 Key Glossary (${Object.keys(book.dictionary || {}).length})</h3>
          ${
            Object.entries(book.dictionary || {}).length > 0
              ? Object.entries(book.dictionary)
                  .map(
                    ([w, def]) => `
                  <div class="record-card" style="padding:0.8rem 1rem;">
                    <div>
                      <strong style="color:var(--accent);">${escapeHtml(w)}</strong>
                      <p style="font-size:0.8rem; color:var(--text2); margin-top:0.15rem;">${escapeHtml(def)}</p>
                    </div>
                    <button class="btn-secondary btn-sm" onclick="HelixApp.saveVocabDirect('${escapeHtml(w)}', '${escapeHtml(def)}', '${escapeHtml(book.title)}')">＋</button>
                  </div>`
                  )
                  .join('')
              : '<p style="font-size:0.85rem; color:var(--text3);">Select any word inside the reader to view its live definition and save it.</p>'
          }
        </div>
      </div>

      <div style="margin-bottom:2rem;">
        <h3 style="font-family:var(--heading-font); font-size:1.3rem; font-weight:800;">🧠 Comprehension Challenge</h3>
        <p style="font-size:0.84rem; color:var(--text3);">Answer correctly to earn +100 XP and unlock the First Step badge.</p>
        <div id="quiz-box-target"></div>
      </div>
    `;

    App.navigate('book');
    global.HelixTools.renderQuiz(book);
  };

  App.saveVocabDirect = function (word, def, bookTitle) {
    if (!App.state.vocab.some((v) => v.word.toLowerCase() === word.toLowerCase())) {
      App.state.vocab.unshift({ word, def, book: bookTitle });
      App.addXP(10);
      App.checkBadgesUnlock();
      App.saveCurrentState();
      App.showNotification(`Saved "${word}" to Vocabulary Sanctuary (+10 XP)`);
    }
  };

  App.toggleFavorite = function (bookId) {
    const idx = App.state.favorites.indexOf(bookId);
    if (idx > -1) {
      App.state.favorites.splice(idx, 1);
      App.showNotification('Removed from Favorites');
    } else {
      App.state.favorites.unshift(bookId);
      App.showNotification('❤️ Added to Favorites');
    }
    App.saveCurrentState();
    App.openBookDetails(bookId);
  };

  App.toggleCompleted = function (bookId) {
    const idx = App.state.completed.indexOf(bookId);
    if (idx > -1) {
      App.state.completed.splice(idx, 1);
      App.showNotification('Marked as unfinished');
    } else {
      App.state.completed.unshift(bookId);
      App.state.progress[bookId] = 100;
      App.addXP(150);
      App.checkBadgesUnlock();
      App.showNotification('✅ Book marked completed! (+150 XP)');
    }
    App.saveCurrentState();
    App.openBookDetails(bookId);
  };

  App.openAuthorProfile = function (authorName) {
    const target = document.getElementById('author-target');
    if (!target) return;
    const aut = global.HelixCatalog.FAMOUS_AUTHORS.find((a) => a.name === authorName) || {
      name: authorName,
      initials: authorName.slice(0, 2).toUpperCase(),
      era: 'World Literature',
      bio: 'Celebrated author represented in the Helix Reader digital library.',
      color: '#312e81',
      image: ''
    };
    const works = App.getAllBooks().filter((b) => b.author.toLowerCase().includes(authorName.toLowerCase()));

    target.innerHTML = `
      <button class="btn-secondary btn-sm" onclick="HelixApp.navigate('home')" style="margin-bottom:1.25rem;">← Back to Discover</button>
      <div class="detail-card" style="align-items:center;">
        <div class="author-portrait" style="background:${aut.color}; width:120px; height:120px; margin:0;">
          ${aut.image ? `<img src="${sanitizeUrl(aut.image)}" alt="${escapeHtml(aut.name)}" onerror="this.style.display='none'" />` : ''}
          <span class="author-initials">${escapeHtml(aut.initials)}</span>
        </div>
        <div class="detail-info-area">
          <div style="font-size:0.75rem; font-weight:800; color:var(--accent); text-transform:uppercase;">${escapeHtml(aut.era)}</div>
          <h1 style="font-family:var(--heading-font); font-size:2.2rem; font-weight:800;">${escapeHtml(aut.name)}</h1>
          <p class="detail-description" style="margin-top:0.6rem;">${escapeHtml(aut.bio)}</p>
          <button class="btn-primary btn-sm" onclick="HelixApp.searchQuery('${escapeHtml(aut.name)}')">🔍 Search All Works Online</button>
        </div>
      </div>
      <h3 style="font-family:var(--heading-font); font-size:1.35rem; font-weight:800; margin-bottom:1rem;">Available in Helix Catalog (${works.length})</h3>
      <div class="results-grid">${works.length ? works.map(App.renderBookCard).join('') : '<p style="color:var(--text3);">No local works found — click Search All Works Online above.</p>'}</div>
    `;
    App.navigate('author');
  };

  // ── My Library Sanctuary ──
  App.switchLibTab = function (tab) {
    App.activeLibTab = tab;
    document.querySelectorAll('#library-page .filter-chip').forEach((btn) => btn.classList.remove('active'));
    const activeBtn = document.getElementById(`lib-tab-${tab}`);
    if (activeBtn) activeBtn.classList.add('active');
    document.querySelectorAll('.lib-content-section').forEach((sec) => (sec.style.display = 'none'));
    const activeSec = document.getElementById(`lib-section-${tab}`);
    if (activeSec) activeSec.style.display = 'block';
    App.renderLibraryPage();
  };

  App.renderLibraryPage = function () {
    const customBadge = document.getElementById('custom-count-badge');
    if (customBadge) customBadge.textContent = App.customBooks.length;

    const readingEl = document.getElementById('lib-section-reading');
    if (readingEl) {
      const list = App.state.reading.map((id) => App.findBookById(id)).filter(Boolean);
      readingEl.innerHTML = list.length
        ? list
            .map(
              (b) => `
          <div class="record-card">
            <div style="flex:1; min-width:0;">
              <strong style="cursor:pointer;" onclick="HelixApp.openBookDetails('${escapeHtml(b.id)}')">${escapeHtml(b.title)}</strong>
              <span style="font-size:0.8rem; color:var(--text3); margin-left:0.4rem;">by ${escapeHtml(b.author)}</span>
              <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${App.state.progress[b.id] || 0}%"></div></div>
              <div style="font-size:0.74rem; color:var(--text3); margin-top:0.2rem;">${App.state.progress[b.id] || 0}% complete</div>
            </div>
            <div style="display:flex; gap:0.5rem;">
              <button class="btn-primary btn-sm" onclick="HelixReader.openBook('${escapeHtml(b.id)}')">📖 Read</button>
              <button class="btn-secondary btn-sm" onclick="HelixApp.openBookDetails('${escapeHtml(b.id)}')">Details</button>
            </div>
          </div>`
            )
            .join('')
        : '<p style="text-align:center; padding:3rem 0; color:var(--text3);">No active books yet. Open any book to start reading!</p>';
    }

    const favEl = document.getElementById('lib-section-favorites');
    if (favEl) {
      const favs = App.state.favorites.map((id) => App.findBookById(id)).filter(Boolean);
      favEl.innerHTML = favs.length
        ? `<div class="results-grid">${favs.map(App.renderBookCard).join('')}</div>`
        : '<p style="text-align:center; padding:3rem 0; color:var(--text3);">No favorite books saved yet.</p>';
    }

    const compEl = document.getElementById('lib-section-completed');
    if (compEl) {
      const done = App.state.completed.map((id) => App.findBookById(id)).filter(Boolean);
      compEl.innerHTML = done.length
        ? `<div class="results-grid">${done.map(App.renderBookCard).join('')}</div>`
        : '<p style="text-align:center; padding:3rem 0; color:var(--text3);">Completed books will appear here.</p>';
    }

    const customEl = document.getElementById('lib-section-custom');
    if (customEl) {
      customEl.innerHTML = App.customBooks.length
        ? App.customBooks
            .map(
              (b) => `
          <div class="record-card">
            <div style="flex:1;">
              <strong>📝 ${escapeHtml(b.title)}</strong>
              <div style="font-size:0.8rem; color:var(--text3);">by ${escapeHtml(b.author)} · ${escapeHtml(b.topic)} · ${escapeHtml(b.pages)} pages</div>
              <p style="font-size:0.84rem; color:var(--text2); margin-top:0.35rem; font-style:italic;">"${escapeHtml(b.excerpt)}"</p>
            </div>
            <div style="display:flex; gap:0.5rem;">
              <button class="btn-primary btn-sm" onclick="HelixReader.openBook('${escapeHtml(b.id)}')">📖 Read</button>
              <button class="btn-secondary btn-sm" style="color:var(--coral);" onclick="HelixApp.deleteImportedBook('${escapeHtml(b.id)}')">Delete</button>
            </div>
          </div>`
            )
            .join('')
        : `<div style="text-align:center; padding:3rem 0; color:var(--text3);">
             <p style="margin-bottom:1rem;">No imported ebooks or documents yet.</p>
             <button class="btn-primary" onclick="HelixApp.navigate('importer')">📥 Import EPUB, TXT, MD, or HTML</button>
           </div>`;
    }

    const vocabEl = document.getElementById('lib-section-vocab');
    if (vocabEl) {
      vocabEl.innerHTML = App.state.vocab.length
        ? App.state.vocab
            .map(
              (v, i) => `
          <div class="record-card">
            <div>
              <strong style="color:var(--accent);">${escapeHtml(v.word)}</strong>
              <span style="font-size:0.75rem; color:var(--text3); margin-left:0.4rem;">${escapeHtml(v.book)}</span>
              <p style="font-size:0.86rem; color:var(--text2); margin-top:0.2rem;">${escapeHtml(v.def)}</p>
            </div>
            <button class="record-del" onclick="HelixApp.deleteVocab(${i})">✕</button>
          </div>`
            )
            .join('')
        : '<p style="text-align:center; padding:3rem 0; color:var(--text3);">Saved vocabulary words appear here.</p>';
    }

    const hlEl = document.getElementById('lib-section-highlights');
    if (hlEl) {
      const hls = App.state.highlights || [];
      const notes = App.state.notes || [];
      let html = '';
      if (hls.length === 0 && notes.length === 0) {
        html = '<p style="text-align:center; padding:3rem 0; color:var(--text3);">Select passages inside the Reader to create highlights and margin notes.</p>';
      } else {
        html += hls
          .map(
            (h, i) => `
          <div class="record-card">
            <div>
              <div style="font-size:0.74rem; color:var(--text3); font-weight:700;">${escapeHtml(h.book)} · ${escapeHtml(h.color)} highlight</div>
              <p style="font-family:var(--reader-font); font-style:italic; margin-top:0.25rem;">"${escapeHtml(h.text)}"</p>
            </div>
            <button class="record-del" onclick="HelixApp.deleteHighlight(${i})">✕</button>
          </div>`
          )
          .join('');
        html += notes
          .map(
            (n, i) => `
          <div class="record-card">
            <div>
              <div style="font-size:0.74rem; color:var(--accent); font-weight:700;">📝 Note · ${escapeHtml(n.book)}</div>
              ${n.quote ? `<p style="font-size:0.8rem; color:var(--text3); font-style:italic;">"${escapeHtml(n.quote)}"</p>` : ''}
              <p style="font-size:0.88rem; margin-top:0.2rem;">${escapeHtml(n.note)}</p>
            </div>
            <button class="record-del" onclick="HelixApp.deleteNote(${i})">✕</button>
          </div>`
          )
          .join('');
      }
      hlEl.innerHTML = html;
    }

    const badgesEl = document.getElementById('badges-unlocked-grid');
    if (badgesEl) {
      badgesEl.innerHTML = ALL_BADGES.map((b) => {
        const unlocked = App.state.badges.includes(b.id);
        return `
          <div class="badge-card ${unlocked ? 'unlocked' : ''}">
            <div class="badge-icon">${b.icon}</div>
            <div class="badge-title">${escapeHtml(b.title)}</div>
            <div class="badge-desc">${escapeHtml(b.desc)}</div>
          </div>`;
      }).join('');
    }
  };

  App.deleteVocab = function (idx) {
    App.state.vocab.splice(idx, 1);
    App.saveCurrentState();
    App.renderLibraryPage();
  };

  App.deleteHighlight = function (idx) {
    App.state.highlights.splice(idx, 1);
    App.saveCurrentState();
    App.renderLibraryPage();
  };

  App.deleteNote = function (idx) {
    App.state.notes.splice(idx, 1);
    App.saveCurrentState();
    App.renderLibraryPage();
  };

  App.deleteImportedBook = async function (bookId) {
    if (!window.confirm('Delete this imported book from your local library?')) return;
    await global.HelixStorage.deleteCustomBook(bookId);
    App.customBooks = App.customBooks.filter((b) => b.id !== bookId);
    App.state.reading = App.state.reading.filter((id) => id !== bookId);
    App.state.favorites = App.state.favorites.filter((id) => id !== bookId);
    App.state.completed = App.state.completed.filter((id) => id !== bookId);
    App.saveCurrentState();
    App.renderLibraryPage();
    App.showNotification('Deleted imported book.');
  };

  // ── Importer Handlers ──
  App.handleFileImport = async function (file) {
    if (!file) return;
    const statusEl = document.getElementById('import-file-status');
    try {
      if (statusEl) statusEl.textContent = `Parsing "${file.name}"...`;
      const parsed = await global.HelixImporter.importFile(file);
      const book = global.HelixImporter.buildImportedBookObject(parsed);
      await global.HelixStorage.saveCustomBook(book);
      App.customBooks.unshift(book);
      if (!App.state.reading.includes(book.id)) App.state.reading.unshift(book.id);
      App.addXP(100);
      App.saveCurrentState();
      if (statusEl) statusEl.textContent = `✅ Imported "${book.title}" (${book.chapters.length} chapters)`;
      App.showNotification(`📥 Imported "${book.title}" (+100 XP)`);
      global.HelixReader.openBook(book.id);
    } catch (e) {
      if (statusEl) statusEl.textContent = `❌ ${e.message}`;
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
    App.showNotification(`📥 Saved "${title}" (+100 XP)`);
    global.HelixReader.openBook(book.id);
  };

  // ── Boot & Event Listeners ──
  async function init() {
    App.currentUser = global.HelixAuth.getActiveUsername();
    App.state = global.HelixStorage.loadLocalState(App.currentUser);
    App.applyTheme(App.state.theme || 'old-money');
    App.updateNavProfile();

    // Setup Dropzone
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
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          App.handleFileImport(e.dataTransfer.files[0]);
        }
      });
      fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          App.handleFileImport(e.target.files[0]);
          e.target.value = '';
        }
      });
    }

    // Rotate Auth Quotes
    setInterval(() => {
      App.quoteIdx = (App.quoteIdx + 1) % AUTH_QUOTES.length;
      const qTxt = document.getElementById('auth-quote-text');
      const qAut = document.getElementById('auth-quote-author');
      if (qTxt && qAut) {
        qTxt.textContent = AUTH_QUOTES[App.quoteIdx].text;
        qAut.textContent = AUTH_QUOTES[App.quoteIdx].author;
      }
    }, 6500);

    // Close dropdowns on outside click
    window.addEventListener('click', () => {
      const tdd = document.getElementById('theme-dropdown');
      const pdd = document.getElementById('profile-dropdown');
      if (tdd) tdd.classList.remove('show');
      if (pdd) pdd.classList.remove('show');
    });

    // Load catalog + custom IndexedDB books
    const [catalogBooks, customBooks] = await Promise.all([
      global.HelixCatalog.loadCatalog(),
      global.HelixStorage.getAllCustomBooks()
    ]);
    App.masterBooks = catalogBooks;
    App.customBooks = customBooks;
    App.checkBadgesUnlock();
    App.navigate('home');
  }

  document.addEventListener('DOMContentLoaded', init);

  global.HelixApp = App;
})(window);
