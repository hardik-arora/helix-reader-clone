/* ==========================================================================
   Helix Reader — Validated Metadata Search & Legal Full-Text Pipeline
   Integrates Open Library, Gutendex (Project Gutenberg), Google Books
   (strict attribution, no exposed keys), and Wikisource (CORS origin=*).
   ========================================================================== */
(function (global) {
  'use strict';

  const { sanitizeUrl } = global.HelixSecurity;

  const remoteSearchCache = new Map();
  const inflightSearchMap = new Map();
  const sessionBookTextCache = new Map();
  const suggestionCache = new Map();
  const preloadedCoverUrls = new Set();
  let lastProviderStats = {};
  const providerWindows = new Map();
  const providerCircuits = new Map();

  const PROVIDER_RATE_LIMITS = {
    'Open Library': { max: 55, windowMs: 300000 },
    'Internet Archive': { max: 45, windowMs: 60000 },
    'Google Books': { max: 40, windowMs: 60000 },
    'Apple Books': { max: 30, windowMs: 60000 },
    'Gutendex': { max: 30, windowMs: 60000 },
    'Wikisource': { max: 45, windowMs: 60000 },
    'Wikimedia Commons': { max: 35, windowMs: 60000 },
    'OpenStax': { max: 25, windowMs: 60000 },
    'Open Textbook Library': { max: 25, windowMs: 60000 },
    'ERIC': { max: 30, windowMs: 60000 },
    'HathiTrust': { max: 30, windowMs: 60000 },
    'OpenAlex': { max: 30, windowMs: 60000 },
    'Crossref': { max: 40, windowMs: 60000 },
    'DOAB': { max: 25, windowMs: 60000 },
    'Standard Ebooks': { max: 20, windowMs: 60000 }
  };

  let openStaxCatalogCache = null;
  const openTextbookCache = new Map();

  function checkRateLimit(provider) {
    const rule = PROVIDER_RATE_LIMITS[provider];
    if (!rule) return true;
    const now = Date.now();
    const list = (providerWindows.get(provider) || []).filter((ts) => now - ts < rule.windowMs);
    if (list.length >= rule.max) {
      return false;
    }
    list.push(now);
    providerWindows.set(provider, list);
    return true;
  }

  function isCircuitOpen(provider) {
    const c = providerCircuits.get(provider);
    if (!c) return false;
    if (Date.now() < c.openUntil) return true;
    providerCircuits.delete(provider);
    return false;
  }

  function tripCircuit(provider, reason, cooldownMs = 180000) {
    providerCircuits.set(provider, { openUntil: Date.now() + cooldownMs, reason: String(reason || 'Unavailable') });
  }

  function resetProviderHealth(clearWindows = true, clearCircuits = true) {
    if (clearCircuits) providerCircuits.clear();
    if (clearWindows) providerWindows.clear();
    lastProviderStats = {};
  }

  function normalizeIsbnQuery(raw) {
    const stripped = String(raw || '').replace(/[-\s]/g, '');
    return /^(\d{9}[\dXx]|\d{13})$/.test(stripped) ? stripped.toUpperCase() : '';
  }

  function langNameToIso(lang) {
    if (global.HelixCatalog && typeof global.HelixCatalog.getLanguageIso === 'function') {
      return global.HelixCatalog.getLanguageIso(lang);
    }
    return null;
  }

  function parseSearchQuery(rawQuery, explicitField = 'all') {
    const raw = String(rawQuery || '').trim();
    const fieldOpt = String(explicitField || 'all').toLowerCase();
    const prefixMatch = raw.match(/^(title|author|subject|genre|isbn|publisher)\s*:\s*(.+)$/i);
    if (prefixMatch) {
      const pf = prefixMatch[1].toLowerCase() === 'genre' ? 'subject' : prefixMatch[1].toLowerCase();
      const term = prefixMatch[2].trim();
      return { raw, cleanTerm: term, field: pf, isbn: pf === 'isbn' ? normalizeIsbnQuery(term) : normalizeIsbnQuery(term) };
    }
    const isbn = normalizeIsbnQuery(raw);
    const field = isbn ? 'isbn' : fieldOpt;
    return { raw, cleanTerm: raw, field, isbn };
  }

  function getYearBounds(yearRange) {
    switch (String(yearRange || 'All')) {
      case 'classic': return { min: -3000, max: 1799 };
      case '19c': return { min: 1800, max: 1899 };
      case 'early20': return { min: 1900, max: 1949 };
      case 'mid20': return { min: 1950, max: 1999 };
      case 'modern': return { min: 2000, max: new Date().getFullYear() + 1 };
      default: return null;
    }
  }

  function getTelemetry() {
    return global.HelixTelemetry || null;
  }

  function isSimulatedOffline() {
    const tel = getTelemetry();
    return Boolean(tel && typeof tel.isFlag === 'function' && tel.isFlag('offlineSimulation'));
  }

  function recordProviderCall(provider, meta) {
    const tel = getTelemetry();
    if (tel && typeof tel.recordApiCall === 'function') {
      tel.recordApiCall(provider, meta);
    }
  }

  function recordProviderSearchStats(provider, info) {
    lastProviderStats[provider] = {
      totalFound: Number(info.totalFound || 0),
      returnedCount: Number(info.returnedCount || 0),
      latencyMs: Number(info.latencyMs || 0),
      ok: Boolean(info.ok),
      hasMore: Boolean(info.hasMore),
      error: info.error ? String(info.error) : '',
      circuitOpen: Boolean(info.circuitOpen),
      fetchedAt: new Date().toISOString()
    };
  }

  function getLastProviderStats() {
    return { ...lastProviderStats };
  }

  function getLastSearchHasMore() {
    return Object.values(lastProviderStats).some((s) => s && s.ok && s.hasMore);
  }

  function isSlowConnection() {
    try {
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (!conn) return false;
      return Boolean(conn.saveData || (conn.effectiveType && /2g/.test(conn.effectiveType)));
    } catch (_) {
      return false;
    }
  }

  function preloadBookCovers(books, maxCovers = 16) {
    if (!Array.isArray(books) || !books.length || isSlowConnection() || isSimulatedOffline()) return;
    if (!global.HelixCoverResolver || typeof global.HelixCoverResolver.getImmediateCoverDescriptor !== 'function') return;
    const urls = [];
    for (const b of books) {
      if (!b || urls.length >= maxCovers) break;
      const desc = global.HelixCoverResolver.getImmediateCoverDescriptor(b, 'M');
      const u = desc && desc.url;
      if (u && u.startsWith('http') && !preloadedCoverUrls.has(u)) {
        preloadedCoverUrls.add(u);
        if (preloadedCoverUrls.size > 1200) preloadedCoverUrls.clear();
        urls.push(u);
      }
    }
    if (!urls.length) return;
    let idx = 0;
    const pump = () => {
      if (idx >= urls.length) return;
      const img = new Image();
      img.decoding = 'async';
      img.onload = img.onerror = () => setTimeout(pump, 40);
      img.src = urls[idx++];
    };
    const workers = Math.min(3, urls.length);
    for (let w = 0; w < workers; w++) setTimeout(pump, w * 50);
  }

  const providerNextAllowedAt = new Map();
  async function waitProviderPace(provider, minGapMs = 650, signal = null) {
    if (provider !== 'Internet Archive') return;
    const now = Date.now();
    const nextAt = providerNextAllowedAt.get(provider) || 0;
    const waitMs = Math.max(0, nextAt - now);
    providerNextAllowedAt.set(provider, Math.max(now, nextAt) + minGapMs);
    if (waitMs > 0) {
      await new Promise((resolve, reject) => {
        if (signal && signal.aborted) return reject(new DOMException('Aborted', 'AbortError'));
        const timer = setTimeout(resolve, waitMs);
        if (signal) {
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          }, { once: true });
        }
      });
    }
  }

  async function trackedFetch(provider, url, options = {}) {
    if (isSimulatedOffline()) {
      recordProviderCall(provider, { ok: false, latencyMs: 0, error: 'Simulated offline mode' });
      throw new Error('Offline simulation mode active');
    }
    if (!options.bypassCircuit && isCircuitOpen(provider)) {
      const c = providerCircuits.get(provider);
      recordProviderSearchStats(provider, { ok: false, error: c?.reason || 'Cooldown active', circuitOpen: true });
      throw new Error(`Circuit breaker open for ${provider}`);
    }
    if (!checkRateLimit(provider)) {
      recordProviderCall(provider, { ok: false, latencyMs: 0, error: 'Client rate limit reached (cooldown)' });
      throw new Error(`Client rate-limit guard active for ${provider}`);
    }
    await waitProviderPace(provider, 650, options.signal || null);
    if (!options.bypassCircuit && isCircuitOpen(provider)) {
      throw new Error(`Circuit breaker open for ${provider}`);
    }
    const start = performance.now();
    try {
      let res = await fetch(url, options);
      if (!res.ok && (res.status === 502 || res.status === 503 || res.status === 504) && !options._retried && !(options.signal && options.signal.aborted)) {
        await new Promise((r) => setTimeout(r, 450));
        if (!(options.signal && options.signal.aborted)) {
          res = await fetch(url, { ...options, _retried: true });
        }
      }
      const latencyMs = Math.round(performance.now() - start);
      const rateLimitInfo = res.headers ? (res.headers.get('x-ratelimit-remaining') || res.headers.get('retry-after') || '') : '';
      if (res.status === 401 || res.status === 403) {
        tripCircuit(provider, `HTTP ${res.status} (access restricted)`, 300000);
      } else if (res.status === 429) {
        tripCircuit(provider, 'HTTP 429 (quota/rate limit)', 120000);
      }
      recordProviderCall(provider, {
        ok: res.ok,
        latencyMs,
        cacheHit: false,
        error: res.ok ? null : `HTTP ${res.status}`,
        rateLimitInfo
      });
      return { res, latencyMs };
    } catch (err) {
      const latencyMs = Math.round(performance.now() - start);
      if (!err || err.name !== 'AbortError') {
        if (/Failed to fetch|NetworkError|Load failed/i.test((err && err.message) || '')) {
          tripCircuit(provider, 'Network / CORS cooldown', 180000);
        }
        recordProviderCall(provider, {
          ok: false,
          latencyMs,
          error: (err && err.message) || 'Network / CORS error'
        });
      }
      throw err;
    }
  }

  async function fetchBundledFullText(book, onProgress, signal) {
    if (!book || !book.id) return null;
    const bundleUrl = book.fullTextBundle || `data/books/${encodeURIComponent(book.id)}.json`;
    const fetchStart = performance.now();
    try {
      const res = await fetch(bundleUrl, { signal });
      if (!res.ok) return null;

      const totalBytes = parseInt(res.headers.get('content-length') || '0', 10) || 0;
      let jsonText = '';

      if (res.body && typeof res.body.getReader === 'function' && typeof onProgress === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let loadedBytes = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          loadedBytes += value.byteLength;
          onProgress({
            loadedBytes,
            totalBytes,
            percent: totalBytes > 0 ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100)) : 50
          });
        }
        const merged = new Uint8Array(loadedBytes);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        jsonText = new TextDecoder('utf-8').decode(merged);
      } else {
        jsonText = await res.text();
      }

      const bundle = JSON.parse(jsonText);
      if (!bundle || !Array.isArray(bundle.chapters) || bundle.chapters.length === 0) return null;
      getTelemetry()?.recordResourceLoad?.('Bundled Book JSON', Math.round(performance.now() - fetchStart), true);
      return {
        isFullText: true,
        sourceLabel: bundle.sourceLabel || 'Project Gutenberg Verified Full Text',
        sourceUrl: bundle.sourceUrl || '',
        copyrightStatus: bundle.copyrightStatus || book.copyrightStatus || 'Public Domain',
        copyrightScope: bundle.copyrightScope || book.copyrightScope || '',
        licenceNotice: bundle.licenceNotice || book.licenceInfo || '',
        translator: bundle.translator || book.translator || '',
        verifiedComplete: Boolean(bundle.verifiedComplete),
        chapters: bundle.chapters,
        externalLinks: buildLegalLinks(book)
      };
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      return null;
    }
  }

  function resolveCoverUrl(book, size = 'M') {
    if (global.HelixCoverResolver) {
      return global.HelixCoverResolver.getImmediateCoverDescriptor(book, size).url;
    }
    return global.HelixSecurity.getFallbackCoverSvg(book?.title, book?.author, book?.genre || book?.topic);
  }

  function onCoverLoad(imgEl) {
    if (global.HelixCoverResolver && imgEl) {
      if (imgEl.naturalWidth && imgEl.naturalWidth > 12) {
        imgEl.classList.add('loaded');
      } else {
        onCoverError(imgEl);
      }
    }
  }

  function onCoverError(imgEl) {
    if (!imgEl) return;
    const bookStub = {
      id: imgEl.dataset.bookId || `tmp-${Date.now()}`,
      isbn: imgEl.dataset.isbn || '',
      title: imgEl.dataset.title || '',
      author: imgEl.dataset.author || '',
      genre: imgEl.dataset.topic || 'General',
      public_domain: imgEl.dataset.pd === 'true'
    };

    const fallbackSvg = global.HelixSecurity.getFallbackCoverSvg(bookStub.title, bookStub.author, bookStub.genre);

    if (imgEl.dataset.resolvedOnce === 'true') {
      imgEl.onerror = null;
      imgEl.src = fallbackSvg;
      imgEl.classList.add('loaded');
      return;
    }
    imgEl.dataset.resolvedOnce = 'true';

    // Immediately render deterministic SVG artwork so naturalWidth is never 0 during async retry
    imgEl.src = fallbackSvg;
    imgEl.classList.add('loaded');

    if (global.HelixCoverResolver) {
      global.HelixCoverResolver.resolveBookCoverAsync(bookStub, imgEl.dataset.size || 'M').then((desc) => {
        if (desc && desc.url && !desc.isFallback && !String(desc.url).startsWith('data:image/svg')) {
          imgEl.src = desc.url;
        }
      }).catch(() => {});
    } else {
      imgEl.onerror = null;
    }
  }

  function withTimeoutSignal(parentSignal, ms) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    if (parentSignal) {
      if (parentSignal.aborted) controller.abort();
      else parentSignal.addEventListener('abort', () => controller.abort(), { once: true });
    }
    return { signal: controller.signal, cleanup: () => clearTimeout(timer) };
  }

  function validateRemoteRecord(rec) {
    return rec && typeof rec.title === 'string' && rec.title.trim().length > 0 && rec.title.length < 220;
  }

  function editDistanceBounded(a, b, maxDist = 2) {
    if (a === b) return 0;
    const al = a.length;
    const bl = b.length;
    if (Math.abs(al - bl) > maxDist) return maxDist + 1;
    const prev = Array.from({ length: bl + 1 }, (_, i) => i);
    for (let i = 1; i <= al; i++) {
      const cur = [i];
      let rowMin = i;
      for (let j = 1; j <= bl; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        const val = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
        cur[j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
      for (let j = 0; j <= bl; j++) prev[j] = cur[j];
    }
    return prev[bl];
  }

  function computeFuzzyScore(book, rawQuery, pool = null) {
    if (global.HelixSemanticSearch && typeof global.HelixSemanticSearch.scoreBook === 'function') {
      const res = global.HelixSemanticSearch.scoreBook(book, rawQuery, pool);
      if (res && typeof res.score === 'number') return res.score;
    }
    const q = String(rawQuery || '').toLowerCase().trim();
    if (!q) return 0;
    const title = (book.title || '').toLowerCase();
    const author = (book.author || '').toLowerCase();
    const isbn = (book.isbn || '').toLowerCase();
    const isbnClean = isbn.replace(/[^0-9x]/g, '');
    const qIsbnClean = q.replace(/[^0-9x]/g, '');
    const publisher = (book.publisher || '').toLowerCase();
    const keywords = Array.isArray(book.keywords) ? book.keywords.join(' ').toLowerCase() : '';
    let score = 0;

    if (isbn && (isbn === q || isbn.includes(q) || (qIsbnClean.length >= 10 && isbnClean && (isbnClean === qIsbnClean || isbnClean.includes(qIsbnClean))))) {
      score += (isbnClean === qIsbnClean ? 220 : 150);
    }
    if (title === q) score += 120;
    else if (title.startsWith(q)) score += 90;
    else if (title.includes(q)) score += 65;

    if (author === q) score += 85;
    else if (author.includes(q)) score += 50;
    if (publisher && publisher.includes(q)) score += 30;
    if (keywords && keywords.includes(q)) score += 20;

    const qTokens = q.split(/\s+/).filter((t) => t.length >= 2);
    const haystackWords = `${title} ${author} ${publisher}`.split(/[^a-z0-9]+/).filter(Boolean);
    for (const qt of qTokens) {
      if (title.includes(qt)) score += 18;
      else if (author.includes(qt)) score += 14;
      else if (qt.length >= 4) {
        const fuzzyHit = haystackWords.some((hw) => hw.length >= 4 && editDistanceBounded(qt, hw, 2) <= 2);
        if (fuzzyHit) score += 10;
      }
    }
    if (book.availabilityStatus === 'full_text') score += 6;
    if (book.coverUrl) score += 3;
    return score;
  }

  const GENRE_SUBJECT_SLUGS = {
    Fiction: 'fiction',
    Philosophy: 'philosophy',
    Psychology: 'psychology',
    History: 'history',
    Science: 'science',
    Technology: 'technology',
    Poetry: 'poetry',
    Mystery: 'mystery_and_detective_stories',
    Adventure: 'adventure_stories',
    Romance: 'love_stories',
    Horror: 'horror',
    Biography: 'biography',
    Economics: 'economics',
    Education: 'education',
    "Children's Literature": 'childrens_literature',
    'World Literature': 'literature'
  };

  function resolveBrowseTopicTerm(parsed, options = {}) {
    if (parsed && parsed.cleanTerm) return parsed.cleanTerm;
    if (options.genre && options.genre !== 'All') return options.genre;
    if (options.country && options.country !== 'All') return options.country;
    if (options.language && options.language !== 'All') return 'literature';
    return 'literature';
  }

  async function searchProjectGutenbergOPDS(parsed, signal, page = 1, options = {}) {
    const t = withTimeoutSignal(signal, 4200);
    try {
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      const tokens = [];
      if (parsed && parsed.cleanTerm) {
        tokens.push(parsed.cleanTerm);
      } else if (options.genre && options.genre !== 'All') {
        tokens.push(options.genre);
      } else if (options.country && options.country !== 'All') {
        tokens.push(options.country);
      }
      if (iso && iso.bcp) tokens.push(`l.${iso.bcp}`);
      const startIndex = Math.max(1, (Math.max(1, page) - 1) * 25 + 1);
      const qStr = tokens.join(' ').trim();
      const url = qStr
        ? `https://www.gutenberg.org/ebooks/search.opds/?query=${encodeURIComponent(qStr)}&start_index=${startIndex}`
        : `https://www.gutenberg.org/ebooks/search.opds/?sort_order=downloads&start_index=${startIndex}`;
      const { res, latencyMs } = await trackedFetch('Project Gutenberg', url, { signal: t.signal });
      if (!res.ok) return { items: [], ok: false, error: `HTTP ${res.status}`, latencyMs, totalFound: 0, hasMore: false };
      const xmlText = await res.text();
      const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
      const hasNextLink = Boolean(doc.querySelector('link[rel="next"]'));
      const rawEntries = Array.from(doc.querySelectorAll('entry'));
      const mapped = [];
      for (const ent of rawEntries) {
        const idTxt = ent.querySelector('id')?.textContent?.trim() || '';
        const pgMatch = idTxt.match(/\/ebooks\/(\d+)\.opds/i);
        if (!pgMatch) continue;
        const pgId = Number(pgMatch[1]);
        const title = ent.querySelector('title')?.textContent?.trim() || '';
        if (!title) continue;
        const authorTxt = ent.querySelector('content')?.textContent?.trim() || 'Public Domain Author';
        const author = authorTxt.split('\n')[0].trim() || 'Public Domain Author';
        const lang = options.language && options.language !== 'All' ? options.language : 'English';
        const genre = global.HelixCatalog.mapToCanonicalGenre(options.genre && options.genre !== 'All' ? options.genre : 'Fiction', title);
        const coverUrl = `https://www.gutenberg.org/cache/epub/${pgId}/pg${pgId}.cover.medium.jpg`;
        mapped.push(global.HelixCatalog.normalizeBook({
          id: `pg-${pgId}`,
          title,
          author,
          publisher: 'Project Gutenberg',
          genre,
          year: 1900,
          language: lang,
          pages: 260,
          gutenberg_id: pgId,
          editionId: `PG-${pgId}`,
          public_domain: true,
          availabilityStatus: 'full_text',
          availableFormats: ['In-App Reader', 'EPUB', 'Plain Text'],
          coverUrl: sanitizeUrl(coverUrl),
          coverSource: 'Project Gutenberg',
          coverAttribution: 'Cover via Project Gutenberg OPDS',
          contentSource: 'Project Gutenberg',
          description: `Public-domain edition from Project Gutenberg (#${pgId}). Verified OPDS catalog record.`,
          keywords: [genre, 'Project Gutenberg'].filter(Boolean)
        }));
      }
      const items = mapped.filter(validateRemoteRecord).slice(0, 25);
      const totalApprox = qStr ? (hasNextLink ? Math.max(startIndex + 25, 100) : startIndex + items.length - 1) : 75000;
      recordProviderSearchStats('Gutendex', {
        totalFound: totalApprox,
        returnedCount: items.length,
        latencyMs,
        ok: true,
        hasMore: hasNextLink
      });
      return { items, ok: true, latencyMs, totalFound: totalApprox, hasMore: hasNextLink };
    } catch (err) {
      return { items: [], ok: false, error: (err && err.message) || 'Unavailable', latencyMs: 0, totalFound: 0, hasMore: false };
    } finally {
      t.cleanup();
    }
  }

  async function searchInternetArchiveGutenbergMirror(parsed, signal, page = 1, options = {}) {
    const t = withTimeoutSignal(signal, 5000);
    try {
      const term = resolveBrowseTopicTerm(parsed, options);
      const clause = !parsed.cleanTerm
        ? ((options.genre && options.genre !== 'All') ? `subject:(${options.genre})` : 'mediatype:(texts)')
        : (parsed.field === 'author'
          ? `creator:(${term})`
          : (parsed.field === 'title' ? `title:(${term})` : `(${term})`));
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      const langClause = iso ? ` AND (language:(${iso.ol}) OR language:(${iso.bcp}))` : '';
      const q = `${clause} AND collection:(gutenberg) AND mediatype:(texts)${langClause}`;
      const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier,title,creator,year,language,subject,publisher&rows=12&page=${Math.max(1, page)}&output=json`;
      const { res, latencyMs } = await trackedFetch('Internet Archive', url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      const docs = (data.response && data.response.docs) || [];
      const totalFound = Number((data.response && data.response.numFound) || 0);
      const mapped = docs.map((d) => {
        const subject = Array.isArray(d.subject) ? d.subject[0] : (d.subject || 'Fiction');
        const genre = global.HelixCatalog.mapToCanonicalGenre(subject, d.title);
        const yr = parseInt(String(d.year || '').slice(0, 4), 10);
        const lang = Array.isArray(d.language) ? d.language[0] : (d.language || 'English');
        return global.HelixCatalog.normalizeBook({
          id: `ia-gut-${d.identifier}`,
          title: d.title,
          author: Array.isArray(d.creator) ? d.creator[0] : (d.creator || 'Public Domain Author'),
          publisher: d.publisher || 'Project Gutenberg (Archive Mirror)',
          genre,
          year: !isNaN(yr) ? yr : 1900,
          language: lang,
          pages: 250,
          archive_id: d.identifier,
          editionId: d.identifier,
          public_domain: true,
          availabilityStatus: 'full_text',
          availableFormats: ['In-App Reader', 'Archive Scan'],
          coverUrl: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
          coverSource: 'Internet Archive',
          coverAttribution: 'Cover via Internet Archive Gutenberg Collection',
          contentSource: 'Project Gutenberg (Archive Mirror)',
          description: `Verified Project Gutenberg public-domain mirror hosted on Internet Archive (${d.identifier}).`,
          keywords: Array.isArray(d.subject) ? d.subject.slice(0, 4) : []
        });
      }).filter(validateRemoteRecord);
      recordProviderSearchStats('Gutendex', {
        totalFound: totalFound || mapped.length,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: docs.length > 0 && (page * 12) < totalFound,
        error: 'Using Internet Archive Gutenberg Mirror'
      });
      return mapped;
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchGutendex(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    // Primary official Project Gutenberg OPDS catalog feed (fast CORS XML)
    const opdsRes = await searchProjectGutenbergOPDS(parsed, signal, page, options);
    if (opdsRes.ok) {
      return opdsRes.items;
    }
    const t = withTimeoutSignal(signal, 4800);
    try {
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      const langParam = iso ? `&languages=${iso.bcp}` : '';
      const topicParam = (parsed.field === 'subject' || (options.genre && options.genre !== 'All'))
        ? `&topic=${encodeURIComponent(parsed.field === 'subject' ? parsed.cleanTerm : options.genre)}`
        : '';
      const searchQ = (parsed.field === 'subject' || !parsed.cleanTerm) ? '' : `&search=${encodeURIComponent(parsed.cleanTerm)}`;
      const url = `https://gutendex.com/books/?page=${Math.max(1, page)}${searchQ}${langParam}${topicParam}`;
      const { res, latencyMs } = await trackedFetch('Gutendex', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('Gutendex', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}` });
        return await searchInternetArchiveGutenbergMirror(parsed, signal, page, options);
      }
      const data = await res.json();
      const mapped = (data.results || [])
        .slice(0, 12)
        .map((item) => {
          const authorRaw = (item.authors && item.authors[0] && item.authors[0].name) || 'Public Domain Author';
          const author = authorRaw.includes(',') ? authorRaw.split(',').reverse().map((s) => s.trim()).join(' ') : authorRaw;
          const formats = item.formats || {};
          const subject = (item.subjects && item.subjects[0]) || (item.bookshelves && item.bookshelves[0]) || 'Fiction';
          const genre = global.HelixCatalog.mapToCanonicalGenre(subject, item.title);
          const availFormats = ['In-App Reader'];
          if (formats['application/epub+zip']) availFormats.push('EPUB');
          if (formats['text/plain; charset=utf-8'] || formats['text/plain']) availFormats.push('Plain Text');
          if (formats['text/html']) availFormats.push('HTML');

          return global.HelixCatalog.normalizeBook({
            id: `pg-${item.id}`,
            title: item.title,
            author,
            publisher: 'Project Gutenberg',
            genre,
            year: (item.authors && item.authors[0] && item.authors[0].death_year) ? item.authors[0].death_year - 20 : 1900,
            language: ((item.languages && item.languages[0]) || 'en').toUpperCase(),
            pages: 260,
            gutenberg_id: item.id,
            editionId: `PG-${item.id}`,
            public_domain: true,
            availabilityStatus: 'full_text',
            availableFormats: availFormats,
            coverUrl: sanitizeUrl(formats['image/jpeg'] || ''),
            coverSource: formats['image/jpeg'] ? 'Project Gutenberg' : 'Typography Fallback',
            coverAttribution: formats['image/jpeg'] ? 'Cover via Project Gutenberg / Gutendex' : '',
            contentSource: 'Project Gutenberg',
            description: `Public-domain edition from Project Gutenberg (#${item.id}). Subjects: ${(item.subjects || []).slice(0, 3).join('; ') || genre}.`,
            keywords: (item.subjects || []).slice(0, 4)
          });
        })
        .filter(validateRemoteRecord);
      recordProviderSearchStats('Gutendex', {
        totalFound: data.count || mapped.length,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: Boolean(data.next)
      });
      return mapped;
    } catch (err) {
      if (err && err.name === 'AbortError' && signal && signal.aborted) return [];
      recordProviderSearchStats('Gutendex', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Timeout / unavailable' });
      return await searchInternetArchiveGutenbergMirror(parsed, signal, page, options);
    } finally {
      t.cleanup();
    }
  }

  async function searchOpenLibrary(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 4200);
    try {
      const isbn = parsed.isbn;
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      const yearBounds = getYearBounds(options.yearRange);
      const wantPdOnly = options.availability === 'full_text' || options.availability === 'public_domain';
      const genreSlug = options.genre && options.genre !== 'All' ? (GENRE_SUBJECT_SLUGS[options.genre] || String(options.genre).toLowerCase().replace(/[^a-z0-9]+/g, '_')) : '';

      // Browse without query via /subjects/*.json when clean subject browse applies cleanly
      if (!parsed.cleanTerm && genreSlug && (!options.country || options.country === 'All') && !iso && !yearBounds && !wantPdOnly) {
        const limit = 16;
        const offset = (Math.max(1, page) - 1) * limit;
        const subjUrl = `https://openlibrary.org/subjects/${encodeURIComponent(genreSlug)}.json?limit=${limit}&offset=${offset}`;
        const { res, latencyMs } = await trackedFetch('Open Library', subjUrl, { signal: t.signal });
        if (res.ok) {
          const data = await res.json();
          const works = Array.isArray(data.works) ? data.works : [];
          const mapped = works.map((w, idx) => {
            const author = (w.authors && w.authors[0] && w.authors[0].name) || 'Unknown Author';
            const iaId = w.ia || (Array.isArray(w.ia_collection) && w.ia_collection.length ? w.lending_edition : '') || '';
            const yr = w.first_publish_year || 1950;
            const isPd = Boolean(w.public_scan_b && yr < 1928) || Boolean(w.has_fulltext && w.lending_edition && yr < 1928);
            const availStatus = isPd && iaId ? 'full_text' : (iaId ? 'externally_borrowable' : 'unavailable');
            const subj = (w.subject && w.subject[0]) || options.genre || 'Fiction';
            return global.HelixCatalog.normalizeBook({
              id: `ol-${String(w.key || '/works/OLS' + idx).replace(/[^a-zA-Z0-9_-]/g, '')}`,
              title: w.title,
              author,
              genre: options.genre || global.HelixCatalog.mapToCanonicalGenre(subj, w.title),
              year: yr,
              language: 'English',
              coverId: w.cover_id || null,
              olid: w.cover_edition_key || '',
              editionId: w.cover_edition_key || '',
              ol_work_url: `https://openlibrary.org${w.key || ''}`,
              archive_id: iaId,
              public_domain: isPd,
              availabilityStatus: availStatus,
              availableFormats: isPd && iaId ? ['In-App Reader', 'Archive Scan'] : (iaId ? ['Open Library Borrow', 'Archive Scan'] : ['Catalog Record']),
              coverSource: w.cover_id ? 'Open Library' : 'Typography Fallback',
              contentSource: iaId ? 'Open Library / Internet Archive' : 'Open Library',
              description: `Cataloged under ${data.name || options.genre} in Open Library (${yr}).`,
              keywords: (w.subject || []).slice(0, 4)
            });
          }).filter(validateRemoteRecord);
          const totalWorks = Number(data.work_count || mapped.length);
          recordProviderSearchStats('Open Library', {
            totalFound: totalWorks,
            returnedCount: mapped.length,
            latencyMs,
            ok: true,
            hasMore: works.length > 0 && (offset + limit) < totalWorks
          });
          return mapped;
        }
      }

      const yrClause = yearBounds ? ` first_publish_year:[${Math.max(0, yearBounds.min)} TO ${yearBounds.max}]` : '';
      const pdClause = wantPdOnly ? ' ebook_access:public' : '';
      const countryClause = options.country && options.country !== 'All' ? ` place:"${options.country.replace(/"/g, '')}"` : '';
      const genreClause = (!parsed.cleanTerm && options.genre && options.genre !== 'All') ? ` subject:"${options.genre.replace(/"/g, '')}"` : '';
      let baseParam = '';
      if (isbn) {
        baseParam = `isbn=${encodeURIComponent(isbn)}`;
      } else if (parsed.cleanTerm && parsed.field === 'title') {
        baseParam = `title=${encodeURIComponent(parsed.cleanTerm)}`;
      } else if (parsed.cleanTerm && parsed.field === 'author') {
        baseParam = `author=${encodeURIComponent(parsed.cleanTerm)}`;
      } else if (parsed.cleanTerm && parsed.field === 'subject') {
        baseParam = `subject=${encodeURIComponent(parsed.cleanTerm)}`;
      } else if (parsed.cleanTerm && parsed.field === 'publisher') {
        baseParam = `publisher=${encodeURIComponent(parsed.cleanTerm)}`;
      } else {
        const coreQ = parsed.cleanTerm || genreClause.trim() || countryClause.trim() || (iso ? 'language:' + iso.ol : '') || 'subject:literature';
        const extraFilters = [
          parsed.cleanTerm ? genreClause : '',
          parsed.cleanTerm || !coreQ.startsWith('place:') ? countryClause : '',
          yrClause,
          pdClause
        ].filter(Boolean).join('');
        baseParam = `q=${encodeURIComponent((coreQ + extraFilters).trim())}`;
      }
      if (!isbn && iso && !baseParam.includes('language=')) baseParam += `&language=${iso.ol}`;
      const limit = 16;
      const url = `https://openlibrary.org/search.json?${baseParam}&page=${Math.max(1, page)}&limit=${limit}&fields=key,title,author_name,publisher,first_publish_year,cover_i,isbn,edition_key,subject,ia,public_scan_b,ebook_access,number_of_pages_median,language,place`;
      const { res, latencyMs } = await trackedFetch('Open Library', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('Open Library', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const mapped = (data.docs || [])
        .map((doc, idx) => {
          const author = (doc.author_name && doc.author_name[0]) || 'Unknown Author';
          const publisher = (doc.publisher && doc.publisher[0]) || '';
          const docIsbn = (doc.isbn && doc.isbn[0]) || '';
          const olid = (doc.edition_key && doc.edition_key[0]) || (doc.key || '').split('/').pop();
          const iaId = Array.isArray(doc.ia) && doc.ia.length ? doc.ia[0] : '';
          const subject = (doc.subject && doc.subject[0]) || (options.genre && options.genre !== 'All' ? options.genre : 'Fiction');
          const genre = global.HelixCatalog.mapToCanonicalGenre(subject, doc.title);
          const workKey = doc.key || `/works/OL${idx}`;
          const isPd = Boolean((doc.ebook_access === 'public' || doc.public_scan_b) && (!doc.first_publish_year || doc.first_publish_year < 1928 || doc.ebook_access === 'public'));
          const availStatus = isPd && iaId ? 'full_text' : (iaId ? 'externally_borrowable' : 'unavailable');
          const placeStr = Array.isArray(doc.place) ? doc.place.join(' ') : (doc.place || '');

          return global.HelixCatalog.normalizeBook({
            id: `ol-${workKey.replace(/[^a-zA-Z0-9_-]/g, '')}`,
            title: doc.title,
            author,
            publisher,
            genre,
            year: doc.first_publish_year || 1950,
            language: (doc.language && doc.language[0]) ? doc.language[0].toUpperCase() : 'English',
            originCountry: (global.HelixCatalog.inferOriginCountry && global.HelixCatalog.inferOriginCountry({ title: doc.title, author, publisher, keywords: doc.subject || [], description: placeStr })) || '',
            pages: doc.number_of_pages_median || 240,
            isbn: docIsbn,
            olid,
            editionId: olid,
            coverId: doc.cover_i || null,
            ol_work_url: `https://openlibrary.org${workKey}`,
            archive_id: iaId,
            public_domain: isPd,
            availabilityStatus: availStatus,
            availableFormats: isPd && iaId ? ['In-App Reader', 'Archive Scan'] : (iaId ? ['Open Library Borrow', 'Archive Scan'] : ['Catalog Record']),
            coverSource: doc.cover_i ? 'Open Library' : 'Typography Fallback',
            contentSource: iaId ? 'Open Library / Internet Archive' : 'Open Library',
            description: `Cataloged in Open Library (${doc.first_publish_year || 'Classic edition'})${publisher ? ` · ${publisher}` : ''}. ${(doc.subject || []).slice(0, 3).join(', ')}.`,
            keywords: (doc.subject || []).slice(0, 4)
          });
        })
        .filter(validateRemoteRecord);
      const numFound = Number(data.numFound || mapped.length);
      recordProviderSearchStats('Open Library', {
        totalFound: numFound,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: (data.docs || []).length > 0 && (page * limit) < numFound
      });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('Open Library', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchInternetArchive(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 4200);
    try {
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      const yb = getYearBounds(options.yearRange);
      const wantPdOnly = options.availability === 'full_text' || options.availability === 'public_domain';
      const sanitizeArchiveClauseTerm = (raw) => {
        const stop = new Set(['a', 'an', 'the', 'about', 'for', 'with', 'that', 'this', 'from', 'into', 'who', 'where', 'when', 'book', 'books', 'novel', 'story']);
        const words = String(raw || '').replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
        const filtered = words.length > 4 ? words.filter((w) => !stop.has(w.toLowerCase())) : words;
        return (filtered.length ? filtered : words).slice(0, 5).join(' ');
      };
      const safeTerm = sanitizeArchiveClauseTerm(parsed.cleanTerm);
      let coreClause = '';
      if (parsed.isbn) coreClause = `isbn:(${parsed.isbn})`;
      else if (safeTerm && parsed.field === 'title') coreClause = `title:(${safeTerm})`;
      else if (safeTerm && parsed.field === 'author') coreClause = `creator:(${safeTerm})`;
      else if (safeTerm && parsed.field === 'subject') coreClause = `subject:(${safeTerm})`;
      else if (safeTerm && parsed.field === 'publisher') coreClause = `publisher:(${safeTerm})`;
      else if (safeTerm) coreClause = `(${safeTerm})`;

      const parts = ['mediatype:(texts)'];
      if (coreClause) parts.push(coreClause);
      else if (options.genre && options.genre !== 'All') parts.push(`subject:(${options.genre})`);
      else if (options.country && options.country !== 'All') parts.push(`subject:(${options.country})`);
      else parts.push(wantPdOnly ? 'collection:(gutenberg OR americana OR toronto OR biodiversity)' : 'collection:(gutenberg OR americana OR universallibrary OR biodiversity)');

      if (iso) parts.push(`(language:(${iso.ol}) OR language:(${iso.bcp}))`);
      if (yb) parts.push(`year:[${Math.max(0, yb.min)} TO ${yb.max}]`);
      if (wantPdOnly) {
        if (!parts.some((p) => p.includes('collection:(gutenberg'))) {
          parts.push('(collection:(gutenberg OR americana OR toronto OR biodiversity) OR year:[1000 TO 1927])');
        }
        parts.push('format:(DjVuTXT)');
        parts.push('-access-restricted-item:true');
      }

      const rows = 14;
      const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(parts.join(' AND '))}&fl[]=identifier,title,creator,year,language,subject,publisher,licenseurl,collection&rows=${rows}&page=${Math.max(1, page)}&output=json`;
      const { res, latencyMs } = await trackedFetch('Internet Archive', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('Internet Archive', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const docs = (data.response && data.response.docs) || [];
      const mapped = docs.map((d) => {
        const yr = parseInt(String(d.year || '').slice(0, 4), 10);
        const lic = String(d.licenseurl || '').toLowerCase();
        const collections = Array.isArray(d.collection) ? d.collection.join(' ').toLowerCase() : String(d.collection || '').toLowerCase();
        const isPd = Boolean(collections.includes('gutenberg') || /publicdomain|cc0|zero\/1\.0/.test(lic) || (!isNaN(yr) && yr < 1928));
        const isOa = Boolean(!isPd && /creativecommons\.org\/licenses/.test(lic));
        const subject = Array.isArray(d.subject) ? d.subject[0] : (d.subject || (options.genre && options.genre !== 'All' ? options.genre : 'History'));
        const genre = global.HelixCatalog.mapToCanonicalGenre(subject, d.title);
        const author = Array.isArray(d.creator) ? d.creator[0] : (d.creator || 'Internet Archive Contributor');
        const availStatus = isPd ? 'full_text' : (isOa ? 'open_access' : 'externally_borrowable');
        return global.HelixCatalog.normalizeBook({
          id: `ia-${d.identifier}`,
          title: d.title,
          author,
          publisher: d.publisher || 'Internet Archive',
          genre,
          year: !isNaN(yr) ? yr : 1920,
          language: Array.isArray(d.language) ? d.language[0] : (d.language || 'English'),
          pages: 260,
          archive_id: d.identifier,
          editionId: d.identifier,
          ol_work_url: `https://archive.org/details/${encodeURIComponent(d.identifier)}`,
          openAccessUrl: (isPd || isOa) ? `https://archive.org/details/${encodeURIComponent(d.identifier)}` : '',
          public_domain: isPd,
          availabilityStatus: availStatus,
          availableFormats: isPd ? ['In-App Reader', 'Archive Scan'] : (isOa ? ['Open Access', 'Archive Scan'] : ['Internet Archive Borrow']),
          coverUrl: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
          coverSource: 'Internet Archive',
          coverAttribution: 'Cover via Internet Archive Item Metadata',
          contentSource: 'Internet Archive',
          copyrightStatus: isPd ? 'Public Domain' : (isOa ? 'Open Access (Creative Commons)' : 'Copyrighted / Borrowable Scan'),
          description: `Digitized text volume in Internet Archive (${d.identifier})${d.publisher ? ` · ${d.publisher}` : ''}.`,
          keywords: Array.isArray(d.subject) ? d.subject.slice(0, 4) : []
        });
      }).filter(validateRemoteRecord);
      const numFound = Number((data.response && data.response.numFound) || mapped.length);
      recordProviderSearchStats('Internet Archive', {
        totalFound: numFound,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: docs.length > 0 && (page * rows) < numFound
      });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('Internet Archive', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchAppleBooks(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const term = parsed.isbn || parsed.cleanTerm || resolveBrowseTopicTerm(parsed, options);
    const t = withTimeoutSignal(signal, 4200);
    try {
      const entityParam = parsed.cleanTerm && parsed.field === 'author' ? '&attribute=authorTerm' : (parsed.cleanTerm && parsed.field === 'title' ? '&attribute=titleTerm' : '');
      const offset = (Math.max(1, page) - 1) * 8;
      if (offset >= 200) {
        recordProviderSearchStats('Apple Books', { totalFound: 200, returnedCount: 0, latencyMs: 0, ok: true, hasMore: false });
        return [];
      }
      const offsetParam = page > 1 ? `&offset=${offset}` : '';
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=ebook${entityParam}&limit=8${offsetParam}`;
      const { res, latencyMs } = await trackedFetch('Apple Books', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('Apple Books', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const rawResults = data.results || [];
      const mapped = rawResults
        .map((item) => {
          const yr = item.releaseDate ? parseInt(item.releaseDate.slice(0, 4), 10) : 2020;
          const genreRaw = (item.genres || []).find((g) => g !== 'Books') || 'Fiction';
          const genre = global.HelixCatalog.mapToCanonicalGenre(genreRaw, item.trackName);
          const art = (item.artworkUrl100 || '').replace('100x100bb', '400x400bb');
          const price = Number(item.price || 0);
          const priceLbl = item.formattedPrice || (price > 0 ? `$${price.toFixed(2)}` : 'Free');
          return global.HelixCatalog.normalizeBook({
            id: `ab-${item.trackId}`,
            title: item.trackName,
            author: item.artistName || 'Author',
            publisher: 'Apple Books Store',
            genre,
            year: !isNaN(yr) ? yr : 2020,
            language: 'English',
            pages: 260,
            editionId: `AB-${item.trackId}`,
            purchaseUrl: sanitizeUrl(item.trackViewUrl || ''),
            priceLabel: priceLbl,
            coverUrl: sanitizeUrl(art),
            coverSource: art ? 'Apple Books' : 'Typography Fallback',
            coverAttribution: art ? 'Cover via Apple Books' : '',
            public_domain: false,
            availabilityStatus: 'purchase_available',
            availableFormats: [`Apple Books (${priceLbl})`],
            contentSource: 'Apple Books',
            description: String(item.description || '').replace(/<[^>]*>/g, '').slice(0, 420) || `Edition available via Apple Books (${priceLbl}).`,
            keywords: (item.genres || []).slice(0, 4)
          });
        })
        .filter(validateRemoteRecord);
      recordProviderSearchStats('Apple Books', {
        totalFound: data.resultCount || mapped.length,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: rawResults.length === 8 && (offset + 8) < 200
      });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('Apple Books', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchGoogleBooksMetadata(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 4800);
    try {
      const startIndex = Math.max(0, (Math.max(1, page) - 1) * 8);
      const isbn = parsed.isbn;
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      let qExpr = parsed.cleanTerm || `subject:${options.genre && options.genre !== 'All' ? options.genre : 'literature'}`;
      if (isbn) qExpr = `isbn:${isbn}`;
      else if (parsed.cleanTerm && parsed.field === 'title') qExpr = `intitle:${parsed.cleanTerm}`;
      else if (parsed.cleanTerm && parsed.field === 'author') qExpr = `inauthor:${parsed.cleanTerm}`;
      else if (parsed.cleanTerm && parsed.field === 'subject') qExpr = `subject:${parsed.cleanTerm}`;
      else if (parsed.cleanTerm && parsed.field === 'publisher') qExpr = `inpublisher:${parsed.cleanTerm}`;
      const langParam = iso ? `&langRestrict=${iso.bcp}` : '';
      const filterParam = (options.availability === 'full_text' || options.availability === 'public_domain') ? '&filter=free-ebooks' : '';
      const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(qExpr)}${langParam}${filterParam}&startIndex=${startIndex}&maxResults=8&fields=totalItems,items(id,saleInfo(buyLink,saleability),accessInfo(viewability,publicDomain),volumeInfo(title,authors,publisher,categories,publishedDate,language,pageCount,description,industryIdentifiers,infoLink,imageLinks))`;
      const { res, latencyMs } = await trackedFetch('Google Books', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('Google Books', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: res.status === 429 ? 'HTTP 429 (Anonymous quota limit)' : `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const items = data.items || [];
      const mapped = items
        .map((item) => {
          const info = item.volumeInfo || {};
          const ids = info.industryIdentifiers || [];
          const isbn13 = ids.find((x) => x.type === 'ISBN_13')?.identifier || ids[0]?.identifier || '';
          const rawThumb = info.imageLinks ? (info.imageLinks.thumbnail || info.imageLinks.smallThumbnail || '').replace('http:', 'https:') : '';
          const pubYear = info.publishedDate ? parseInt(info.publishedDate.slice(0, 4), 10) : 2000;
          const genre = global.HelixCatalog.mapToCanonicalGenre((info.categories && info.categories[0]) || 'Fiction', info.title);
          const buyUrl = item.saleInfo && item.saleInfo.buyLink ? sanitizeUrl(item.saleInfo.buyLink) : '';
          const viewability = (item.accessInfo && item.accessInfo.viewability) || '';
          const isPd = Boolean(item.accessInfo && item.accessInfo.publicDomain);
          const availStatus = isPd && viewability === 'ALL_PAGES' ? 'open_access' : (viewability === 'NO_PAGES' ? (buyUrl ? 'purchase_available' : 'unavailable') : 'preview_only');

          return global.HelixCatalog.normalizeBook({
            id: `gb-${item.id}`,
            title: info.title,
            author: Array.isArray(info.authors) ? info.authors.join(', ') : (info.authors || 'Unknown Author'),
            publisher: info.publisher || '',
            genre,
            year: !isNaN(pubYear) ? pubYear : 2000,
            language: info.language ? info.language.toUpperCase() : 'English',
            pages: info.pageCount || 240,
            isbn: isbn13,
            editionId: item.id,
            openAccessUrl: isPd ? sanitizeUrl(info.infoLink || `https://books.google.com/books?id=${item.id}`) : '',
            googleInfoUrl: sanitizeUrl(info.infoLink || `https://books.google.com/books?id=${item.id}`),
            purchaseUrl: buyUrl,
            coverUrl: sanitizeUrl(rawThumb),
            coverSource: rawThumb ? 'Google Books' : 'Typography Fallback',
            coverAttribution: rawThumb ? 'Metadata & Cover via Google Books' : '',
            public_domain: isPd,
            availabilityStatus: availStatus,
            availableFormats: buyUrl ? ['Google Books Preview', 'Purchase Edition'] : (availStatus === 'preview_only' ? ['Google Books Preview'] : ['Catalog Record']),
            contentSource: 'Google Books',
            description: String(info.description || '').replace(/<[^>]*>/g, '') || `Google Books volume record (${item.id}).`,
            keywords: (info.categories || []).slice(0, 4)
          });
        })
        .filter(validateRemoteRecord);
      const totalItems = Number(data.totalItems || mapped.length);
      recordProviderSearchStats('Google Books', {
        totalFound: totalItems,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: items.length === 8 && (startIndex + 8) < totalItems
      });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('Google Books', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  const WIKISOURCE_SUBDOMAINS = new Set(['en', 'fr', 'es', 'de', 'it', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'la', 'el']);

  async function searchWikisourceBooks(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 4200);
    try {
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      const sub = iso && WIKISOURCE_SUBDOMAINS.has(iso.bcp) ? iso.bcp : 'en';
      const sroffset = Math.max(0, (Math.max(1, page) - 1) * 8);
      const searchTerm = parsed.cleanTerm || resolveBrowseTopicTerm(parsed, options);
      const url = `https://${sub}.wikisource.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchTerm)}&srlimit=8&sroffset=${sroffset}&format=json&origin=*`;
      const { res, latencyMs } = await trackedFetch('Wikisource', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('Wikisource', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const hits = (data.query && data.query.search) || [];
      const mapped = hits
        .filter((h) => h.title && !h.title.includes('/') && !/^(Author|Portal|Index|Category|Wikisource):/i.test(h.title))
        .map((h, idx) =>
          global.HelixCatalog.normalizeBook({
            id: `ws-${sub}-${h.pageid || idx}`,
            title: h.title,
            author: 'Wikisource Public Domain',
            publisher: `Wikisource (${sub.toUpperCase()})`,
            genre: options.genre && options.genre !== 'All' ? options.genre : 'World Literature',
            year: 1900,
            language: options.language && options.language !== 'All' ? options.language : 'English',
            pages: 220,
            wikisource_title: h.title.replace(/ /g, '_'),
            wikisourceLang: sub,
            public_domain: true,
            availabilityStatus: 'full_text',
            availableFormats: ['In-App Reader'],
            contentSource: 'Wikisource',
            description: (h.snippet || '').replace(/<[^>]*>/g, '') || `Public-domain full-text edition on Wikisource: ${h.title}.`
          })
        )
        .filter(validateRemoteRecord);
      const totalHits = Number((data.query && data.query.searchinfo && data.query.searchinfo.totalhits) || mapped.length);
      recordProviderSearchStats('Wikisource', {
        totalFound: totalHits,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: Boolean(data.continue && data.continue.sroffset) || (sroffset + 8) < totalHits
      });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('Wikisource', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchOpenAlexBooks(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 5000);
    try {
      const filters = ['type:book', 'is_oa:true'];
      const yb = getYearBounds(options.yearRange);
      if (yb && yb.min > 0) filters.push(`publication_year:${yb.min}-${yb.max}`);
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      if (iso) filters.push(`language:${iso.bcp}`);
      const qTerm = parsed.cleanTerm || (options.genre && options.genre !== 'All' ? options.genre : '');
      const searchParam = qTerm ? `search=${encodeURIComponent(qTerm)}&` : '';
      const perPage = 8;
      const url = `https://api.openalex.org/works?${searchParam}filter=${filters.join(',')}&page=${Math.max(1, page)}&per-page=${perPage}`;
      const { res, latencyMs } = await trackedFetch('OpenAlex', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('OpenAlex', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const rawResults = data.results || [];
      const mapped = rawResults.map((w) => {
        const authors = (w.authorships || []).slice(0, 3).map((a) => a.author && a.author.display_name).filter(Boolean);
        const oaUrl = sanitizeUrl((w.open_access && w.open_access.oa_url) || w.doi || w.id || '');
        const publisher = (w.primary_location && w.primary_location.source && w.primary_location.source.display_name) || 'OpenAlex Open Access';
        const topic = (w.primary_topic && w.primary_topic.display_name) || (options.genre && options.genre !== 'All' ? options.genre : 'Science');
        return global.HelixCatalog.normalizeBook({
          id: `oa-${String(w.id || '').split('/').pop()}`,
          title: w.title,
          author: authors.join(', ') || 'Academic Author',
          publisher,
          genre: global.HelixCatalog.mapToCanonicalGenre(topic, w.title),
          year: w.publication_year || 2020,
          language: w.language || 'en',
          pages: 280,
          doiUrl: sanitizeUrl(w.doi || ''),
          openAccessUrl: oaUrl,
          ol_work_url: oaUrl,
          public_domain: false,
          availabilityStatus: oaUrl ? 'open_access' : 'unavailable',
          availableFormats: oaUrl ? ['Open Access PDF/Web'] : ['Catalog Metadata'],
          contentSource: 'OpenAlex Open Access',
          copyrightStatus: 'Open Access Scholarly Edition',
          description: `Open-access monograph indexed via OpenAlex (${w.publication_year || 'Recent'})${publisher ? ` · ${publisher}` : ''}.`,
          keywords: [topic].filter(Boolean)
        });
      }).filter(validateRemoteRecord);
      const count = Number((data.meta && data.meta.count) || mapped.length);
      recordProviderSearchStats('OpenAlex', {
        totalFound: count,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: rawResults.length === perPage && (page * perPage) < count
      });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('OpenAlex', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchCrossrefBooks(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 5000);
    try {
      const rows = 8;
      const offset = Math.max(0, (Math.max(1, page) - 1) * rows);
      const qTerm = parsed.isbn || parsed.cleanTerm || (options.genre && options.genre !== 'All' ? options.genre : '');
      const qParam = !qTerm
        ? 'query=book&'
        : (parsed.cleanTerm && parsed.field === 'author'
          ? `query.author=${encodeURIComponent(qTerm)}&`
          : (parsed.cleanTerm && parsed.field === 'title' ? `query.title=${encodeURIComponent(qTerm)}&` : `query=${encodeURIComponent(qTerm)}&`));
      const yb = getYearBounds(options.yearRange);
      const dateFilter = yb && yb.min > 0 ? `,from-pub-date:${yb.min},until-pub-date:${yb.max}` : '';
      const url = `https://api.crossref.org/works?${qParam}filter=type:book,type:monograph${dateFilter}&rows=${rows}&offset=${offset}`;
      const { res, latencyMs } = await trackedFetch('Crossref', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('Crossref', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const items = (data.message && data.message.items) || [];
      const mapped = items.map((item, idx) => {
        const title = Array.isArray(item.title) ? item.title[0] : (item.title || '');
        const authors = (item.author || []).slice(0, 3).map((a) => `${a.given || ''} ${a.family || ''}`.trim()).filter(Boolean);
        const yr = item.issued && item.issued['date-parts'] && item.issued['date-parts'][0] && item.issued['date-parts'][0][0];
        const isbn = Array.isArray(item.ISBN) && item.ISBN[0] ? String(item.ISBN[0]).split('/').pop() : '';
        const ccLic = (item.license || []).find((l) => /creativecommons\.org/i.test(l.URL || ''));
        const oaLink = ccLic ? sanitizeUrl(item.URL || (item.link && item.link[0] && item.link[0].URL) || '') : '';
        const doiUrl = sanitizeUrl(item.URL || (item.DOI ? `https://doi.org/${item.DOI}` : ''));
        return global.HelixCatalog.normalizeBook({
          id: `cr-${(item.DOI || String(idx)).replace(/[^a-zA-Z0-9_-]/g, '')}`,
          title,
          author: authors.join(', ') || item.publisher || 'Academic Contributor',
          publisher: item.publisher || 'Crossref Registry',
          genre: global.HelixCatalog.mapToCanonicalGenre(options.genre && options.genre !== 'All' ? options.genre : 'Education', title),
          year: yr || 2020,
          language: item.language || 'English',
          pages: 260,
          isbn,
          doiUrl,
          openAccessUrl: oaLink,
          ol_work_url: doiUrl,
          public_domain: false,
          availabilityStatus: oaLink ? 'open_access' : 'unavailable',
          availableFormats: oaLink ? ['Open Access DOI'] : ['Bibliographic Metadata (DOI)'],
          contentSource: 'Crossref',
          copyrightStatus: ccLic ? 'Open Access (Creative Commons License)' : 'Bibliographic Metadata Record',
          description: String(item.abstract || '').replace(/<[^>]*>/g, '').slice(0, 380) || `Crossref DOI bibliographic record${item.publisher ? ` · ${item.publisher}` : ''}.`
        });
      }).filter(validateRemoteRecord);
      const totalResults = Number((data.message && data.message['total-results']) || mapped.length);
      recordProviderSearchStats('Crossref', {
        totalFound: totalResults,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: items.length === rows && (offset + rows) < totalResults
      });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('Crossref', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchDoabBooks(queryOrParsed, signal) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed) : queryOrParsed;
    const t = withTimeoutSignal(signal, 4500);
    try {
      const url = `https://directory.doabooks.org/rest/search?query=${encodeURIComponent(parsed.cleanTerm)}&expand=metadata`;
      const { res, latencyMs } = await trackedFetch('DOAB', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('DOAB', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status} (IP/API restricted)` });
        return [];
      }
      const data = await res.json();
      const items = Array.isArray(data) ? data.slice(0, 6) : [];
      const mapped = items
        .map((item, idx) => {
          const meta = Array.isArray(item.metadata) ? item.metadata : [];
          const findMeta = (k) => (meta.find((m) => m.key === k) || {}).value || '';
          const title = findMeta('dc.title') || item.name || '';
          const author = findMeta('dc.contributor.author') || findMeta('dc.contributor.editor') || 'DOAB Academic Author';
          const publisher = findMeta('publisher.name') || 'Directory of Open Access Books';
          const yearRaw = parseInt((findMeta('dc.date.issued') || '').slice(0, 4), 10);
          const handle = findMeta('dc.identifier.uri') || (item.handle ? `https://directory.doabooks.org/handle/${item.handle}` : '');
          const desc = findMeta('dc.description.abstract') || 'Open-access scholarly volume indexed by the Directory of Open Access Books (DOAB).';
          return global.HelixCatalog.normalizeBook({
            id: `doab-${item.uuid || item.id || idx}`,
            title,
            author,
            publisher,
            genre: 'Education',
            year: !isNaN(yearRaw) ? yearRaw : 2020,
            language: 'English',
            pages: 280,
            isbn: findMeta('oapen.identifier.isbn') || '',
            openAccessUrl: sanitizeUrl(handle),
            ol_work_url: sanitizeUrl(handle),
            public_domain: false,
            availabilityStatus: 'open_access',
            availableFormats: ['Open Access'],
            contentSource: 'DOAB Open Access',
            copyrightStatus: 'Open Access (Creative Commons / Publisher Open License)',
            description: desc.slice(0, 400)
          });
        })
        .filter(validateRemoteRecord);
      recordProviderSearchStats('DOAB', { totalFound: Array.isArray(data) ? data.length : mapped.length, returnedCount: mapped.length, latencyMs, ok: true });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('DOAB', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable / CORS' });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchWikimediaCommonsBooks(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 4800);
    try {
      const term = parsed.cleanTerm || resolveBrowseTopicTerm(parsed, options);
      const sroffset = Math.max(0, (Math.max(1, page) - 1) * 6);
      const url = `https://commons.wikimedia.org/w/api.php?action=query&list=search&srnamespace=6&srsearch=${encodeURIComponent(`filemime:pdf ${term}`)}&srlimit=6&sroffset=${sroffset}&format=json&origin=*`;
      const { res, latencyMs } = await trackedFetch('Wikimedia Commons', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('Wikimedia Commons', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const hits = (data.query && data.query.search) || [];
      if (!hits.length) {
        recordProviderSearchStats('Wikimedia Commons', { totalFound: 0, returnedCount: 0, latencyMs, ok: true, hasMore: false });
        return [];
      }
      const titlesParam = hits.map((h) => h.title).join('|');
      const infoUrl = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(titlesParam)}&prop=imageinfo&iiprop=url|size|mime&format=json&origin=*`;
      const infoRes = await fetch(infoUrl, { signal: t.signal });
      const infoJson = infoRes.ok ? await infoRes.json() : {};
      const pageMap = new Map();
      Object.values((infoJson.query && infoJson.query.pages) || {}).forEach((p) => {
        if (p && p.title && p.imageinfo && p.imageinfo[0]) pageMap.set(p.title, p.imageinfo[0]);
      });

      const mapped = hits.map((h, idx) => {
        const ii = pageMap.get(h.title);
        if (!ii || ii.mime !== 'application/pdf' || !ii.url) return null;
        const cleanTitle = h.title.replace(/^File:/i, '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim();
        return global.HelixCatalog.normalizeBook({
          id: `wc-${h.pageid || idx}`,
          title: cleanTitle,
          author: 'Wikimedia Commons Public Domain / Open Archive',
          publisher: 'Wikimedia Commons PDF',
          genre: global.HelixCatalog.mapToCanonicalGenre(options.genre && options.genre !== 'All' ? options.genre : 'History', cleanTitle),
          year: 1900,
          language: options.language && options.language !== 'All' ? options.language : 'English',
          pages: Math.max(40, Math.round((ii.size || 2000000) / 35000)),
          remotePdfUrl: sanitizeUrl(ii.url),
          openAccessUrl: sanitizeUrl(ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}`),
          public_domain: true,
          availabilityStatus: 'full_text',
          availableFormats: ['In-App PDF Reader', 'PDF'],
          contentSource: 'Wikimedia Commons',
          copyrightStatus: 'Public Domain / Open License PDF',
          description: `Public-domain or openly licensed digitized PDF volume hosted on Wikimedia Commons (${Math.round((ii.size || 0) / 1024)} KB).`
        });
      }).filter(Boolean).filter(validateRemoteRecord);

      const totalHits = Number((data.query && data.query.searchinfo && data.query.searchinfo.totalhits) || mapped.length);
      recordProviderSearchStats('Wikimedia Commons', {
        totalFound: totalHits,
        returnedCount: mapped.length,
        latencyMs,
        ok: true,
        hasMore: Boolean(data.continue && data.continue.sroffset)
      });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('Wikimedia Commons', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchOpenStaxBooks(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 4800);
    try {
      let latencyMs = 0;
      if (!openStaxCatalogCache) {
        const url = `https://openstax.org/apps/cms/api/v2/pages/?type=books.Book&fields=title,slug,book_subjects,cnx_id,webview_link,high_resolution_pdf_url&limit=150`;
        const resObj = await trackedFetch('OpenStax', url, { signal: t.signal });
        latencyMs = resObj.latencyMs;
        if (!resObj.res.ok) {
          recordProviderSearchStats('OpenStax', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${resObj.res.status}`, hasMore: false });
          return [];
        }
        const data = await resObj.res.json();
        openStaxCatalogCache = (data.items || []).map((item) => {
          const subj = (item.book_subjects && item.book_subjects[0] && item.book_subjects[0].subject_name) || 'Education';
          const webUrl = item.webview_link || (item.meta && item.meta.html_url) || '';
          return global.HelixCatalog.normalizeBook({
            id: `os-${item.id || (item.meta && item.meta.slug)}`,
            title: item.title,
            author: 'OpenStax · Rice University',
            publisher: 'OpenStax (CC-BY 4.0)',
            genre: global.HelixCatalog.mapToCanonicalGenre(subj, item.title),
            year: 2024,
            language: 'English',
            pages: 580,
            openAccessUrl: sanitizeUrl(webUrl || item.high_resolution_pdf_url || ''),
            remotePdfUrl: '',
            public_domain: false,
            availabilityStatus: 'open_access',
            availableFormats: ['Open Access Web Textbook', 'PDF (Publisher)'],
            contentSource: 'OpenStax',
            copyrightStatus: 'Creative Commons CC-BY 4.0 Open Textbook',
            description: `Peer-reviewed free open-access college textbook from OpenStax (${subj}).`,
            keywords: (item.book_subjects || []).map((s) => s.subject_name).filter(Boolean)
          });
        }).filter(validateRemoteRecord);
      }
      const q = (parsed.cleanTerm || (options.genre && options.genre !== 'All' ? options.genre : '')).toLowerCase();
      const matched = q
        ? openStaxCatalogCache.filter((b) => (`${b.title} ${b.genre} ${(b.keywords || []).join(' ')}`).toLowerCase().includes(q))
        : openStaxCatalogCache;
      const offset = (Math.max(1, page) - 1) * 8;
      const sliced = matched.slice(offset, offset + 8);
      recordProviderSearchStats('OpenStax', {
        totalFound: matched.length,
        returnedCount: sliced.length,
        latencyMs,
        ok: true,
        hasMore: (offset + 8) < matched.length
      });
      return sliced;
    } catch (err) {
      recordProviderSearchStats('OpenStax', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchOpenTextbookLibrary(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 5000);
    try {
      const otlPage = Math.max(1, page);
      let list = openTextbookCache.get(otlPage);
      let latencyMs = 0;
      let totalCount = 2061;
      let hasMore = otlPage < 207;
      if (!list) {
        const url = `https://open.umn.edu/opentextbooks/textbooks.json?page=${otlPage}`;
        const resObj = await trackedFetch('Open Textbook Library', url, { signal: t.signal });
        latencyMs = resObj.latencyMs;
        if (!resObj.res.ok) {
          recordProviderSearchStats('Open Textbook Library', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${resObj.res.status}`, hasMore: false });
          return [];
        }
        const data = await resObj.res.json();
        totalCount = Number((data.links && data.links.total_count) || 2061);
        hasMore = Boolean(data.links && data.links.next);
        list = (data.data || []).map((item) => {
          const contribs = Array.isArray(item.contributors) ? item.contributors.map((c) => `${c.first_name || ''} ${c.last_name || ''}`.trim()).filter(Boolean) : [];
          const subj = (item.subjects && item.subjects[0] && item.subjects[0].name) || 'Education';
          const formatUrl = (item.formats && item.formats[0] && item.formats[0].url) || `https://open.umn.edu/opentextbooks/textbooks/${item.id}`;
          return global.HelixCatalog.normalizeBook({
            id: `otl-${item.id}`,
            title: item.title,
            author: contribs.join(', ') || 'Open Textbook Author',
            publisher: 'Open Textbook Library (UMN)',
            genre: global.HelixCatalog.mapToCanonicalGenre(subj, item.title),
            year: item.copyright_year || 2020,
            language: item.language || 'English',
            isbn: item.isbn13 || item.isbn10 || '',
            pages: 320,
            openAccessUrl: sanitizeUrl(formatUrl),
            public_domain: false,
            availabilityStatus: 'open_access',
            availableFormats: ['Open Access Textbook'],
            contentSource: 'Open Textbook Library',
            copyrightStatus: item.license ? `Open License (${item.license})` : 'Open Access Textbook',
            description: String(item.description || '').replace(/<[^>]*>/g, '').slice(0, 420),
            keywords: (item.subjects || []).map((s) => s.name).filter(Boolean)
          });
        }).filter(validateRemoteRecord);
        openTextbookCache.set(otlPage, list);
      }
      const q = (parsed.cleanTerm || '').toLowerCase();
      const filtered = q ? list.filter((b) => (`${b.title} ${b.author} ${b.description} ${(b.keywords || []).join(' ')}`).toLowerCase().includes(q)) : list;
      recordProviderSearchStats('Open Textbook Library', { totalFound: totalCount, returnedCount: filtered.length, latencyMs, ok: true, hasMore });
      return filtered;
    } catch (err) {
      recordProviderSearchStats('Open Textbook Library', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchEricBooks(queryOrParsed, signal, page = 1, options = {}) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed, options.field) : (queryOrParsed || { cleanTerm: '', field: 'all' });
    const t = withTimeoutSignal(signal, 4800);
    try {
      const start = Math.max(0, (Math.max(1, page) - 1) * 8);
      const qTerm = parsed.cleanTerm || resolveBrowseTopicTerm(parsed, options);
      const ericQ = `${qTerm} AND e_fulltextauth:1 AND publicationtype:(Books)`;
      const url = `https://api.ies.ed.gov/eric/?search=${encodeURIComponent(ericQ)}&format=json&rows=8&start=${start}`;
      const { res, latencyMs } = await trackedFetch('ERIC', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('ERIC', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const docs = (data.response && data.response.docs) || [];
      const mapped = docs.map((d) => {
        const authors = Array.isArray(d.author) ? d.author.slice(0, 3).join(', ') : (d.author || 'ERIC Contributor');
        return global.HelixCatalog.normalizeBook({
          id: `eric-${d.id}`,
          title: d.title,
          author: authors,
          publisher: 'ERIC · U.S. Dept. of Education',
          genre: global.HelixCatalog.mapToCanonicalGenre((d.subject && d.subject[0]) || 'Education', d.title),
          year: Number(d.publicationdateyear) || 2020,
          language: Array.isArray(d.language) ? d.language[0] : (d.language || 'English'),
          pages: 220,
          openAccessUrl: sanitizeUrl(`https://files.eric.ed.gov/fulltext/${encodeURIComponent(d.id)}.pdf`),
          ol_work_url: sanitizeUrl(`https://eric.ed.gov/?id=${encodeURIComponent(d.id)}`),
          public_domain: false,
          availabilityStatus: 'open_access',
          availableFormats: ['Open Access PDF (ERIC)'],
          contentSource: 'ERIC',
          copyrightStatus: 'ERIC Authorized Open Full Text',
          description: String(d.description || '').slice(0, 420),
          keywords: Array.isArray(d.subject) ? d.subject.slice(0, 4) : []
        });
      }).filter(validateRemoteRecord);
      const total = Number((data.response && data.response.numFound) || mapped.length);
      recordProviderSearchStats('ERIC', { totalFound: total, returnedCount: mapped.length, latencyMs, ok: true, hasMore: (start + 8) < total });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('ERIC', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchStandardEbooks(queryOrParsed, signal, page = 1) {
    const parsed = typeof queryOrParsed === 'string' ? parseSearchQuery(queryOrParsed) : (queryOrParsed || { cleanTerm: '' });
    const t = withTimeoutSignal(signal, 4800);
    try {
      // Official Standard Ebooks public open-source GitHub repositories (CC0 editions; replaces patron-gated /opds/all)
      const qTerm = (parsed.cleanTerm || 'classics').replace(/[^\w\s-]/g, ' ').trim();
      const qExpr = qTerm && parsed.cleanTerm ? `${qTerm} org:standardebooks` : 'org:standardebooks';
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(qExpr)}&per-page=8&page=${Math.max(1, page)}`;
      const { res, latencyMs } = await trackedFetch('Standard Ebooks', url, { signal: t.signal });
      if (!res.ok) {
        recordProviderSearchStats('Standard Ebooks', { totalFound: 0, returnedCount: 0, latencyMs, ok: false, error: `HTTP ${res.status}`, hasMore: false });
        return [];
      }
      const data = await res.json();
      const items = (data.items || []).filter((r) => r.name && !/^(\.github|tools|web|manual|corpus)$/i.test(r.name) && r.name.includes('_'));
      const mapped = items.map((repo) => {
        const [rawAuthor, ...rawTitleParts] = repo.name.split('_');
        const fmt = (s) => s.split('-').map((w) => w ? (w[0].toUpperCase() + w.slice(1)) : '').join(' ');
        const title = fmt(rawTitleParts.join('_') || repo.name);
        const author = fmt(rawAuthor || 'Standard Ebooks');
        return global.HelixCatalog.normalizeBook({
          id: `se-gh-${repo.name.toLowerCase().replace(/[^a-z0-9_-]/g, '')}`,
          title,
          author,
          publisher: 'Standard Ebooks (CC0)',
          genre: global.HelixCatalog.mapToCanonicalGenre('Fiction', title),
          year: 1910,
          language: 'English',
          pages: 260,
          editionId: `SE-${repo.id}`,
          standardEbooksRepo: repo.name,
          openAccessUrl: sanitizeUrl(`https://standardebooks.org/ebooks/${repo.name.replace(/_/g, '/')}`),
          coverUrl: sanitizeUrl(`https://raw.githubusercontent.com/standardebooks/${repo.name}/master/src/epub/images/cover.jpg`),
          coverSource: 'Standard Ebooks',
          public_domain: true,
          availabilityStatus: 'full_text',
          availableFormats: ['In-App Reader', 'Standard Ebooks CC0 XHTML'],
          contentSource: 'Standard Ebooks',
          copyrightStatus: 'CC0 / Public Domain Edition',
          description: repo.description || `Open-source CC0 formatted edition of ${title} from Standard Ebooks.`
        });
      }).filter(validateRemoteRecord);
      const total = Math.min(1560, Number(data.total_count || mapped.length));
      recordProviderSearchStats('Standard Ebooks', { totalFound: total, returnedCount: mapped.length, latencyMs, ok: true, hasMore: (page * 8) < total });
      return mapped;
    } catch (err) {
      recordProviderSearchStats('Standard Ebooks', { totalFound: 0, returnedCount: 0, latencyMs: 0, ok: false, error: (err && err.message) || 'Unavailable', hasMore: false });
      return [];
    } finally {
      t.cleanup();
    }
  }

  function makeEditionEntry(b) {
    return {
      id: b.id,
      title: b.title,
      author: b.author,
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
      availabilityLabel: global.HelixCatalog.getAvailabilityLabel ? global.HelixCatalog.getAvailabilityLabel(b) : b.availabilityStatus,
      coverUrl: b.coverUrl || '',
      coverSource: b.coverSource || '',
      googleInfoUrl: b.googleInfoUrl || '',
      purchaseUrl: b.purchaseUrl || '',
      priceLabel: b.priceLabel || '',
      openAccessUrl: b.openAccessUrl || '',
      doiUrl: b.doiUrl || '',
      ol_work_url: b.ol_work_url || ''
    };
  }

  async function searchGlobalCatalog(query, signal, onPartial, options = {}) {
    const rawQueryStr = String(query || '').trim();
    const semAnalyzed = (!options._semanticExpanded && global.HelixSemanticSearch && typeof global.HelixSemanticSearch.analyzeQuery === 'function')
      ? global.HelixSemanticSearch.analyzeQuery(rawQueryStr, options.field || 'all')
      : null;
    const effectiveQueryStr = (semAnalyzed && semAnalyzed.providerQueries && semAnalyzed.providerQueries.length > 0 && semAnalyzed.field === 'all')
      ? semAnalyzed.providerQueries[0]
      : rawQueryStr;
    const parsed = parseSearchQuery(effectiveQueryStr, options.field || 'all');
    const cleanQ = rawQueryStr ? (parseSearchQuery(rawQueryStr, options.field || 'all').cleanTerm) : '';
    const browseMode = Boolean(options.browseMode);
    if (!cleanQ && !browseMode) return [];
    const page = Math.max(1, Number(options.page || 1));
    const providerFilter = String(options.provider || 'all').toLowerCase();
    if (providerFilter === 'local' || providerFilter === 'curated local catalog') return [];
    const langOpt = String(options.language || 'All');
    const yearRange = String(options.yearRange || 'All');
    const genreOpt = String(options.genre || 'All');
    const countryOpt = String(options.country || 'All');
    const availOpt = String(options.availability || 'All');
    if (availOpt === 'imported') return [];

    const cacheKey = `${cleanQ.toLowerCase()}::bm=${browseMode ? 1 : 0}::f=${parsed.field}::p${page}::${providerFilter}::${langOpt.toLowerCase()}::y=${yearRange.toLowerCase()}::g=${genreOpt.toLowerCase()}::c=${countryOpt.toLowerCase()}::av=${availOpt.toLowerCase()}`;

    if (!options.forceRefresh && remoteSearchCache.has(cacheKey)) {
      const cached = remoteSearchCache.get(cacheKey);
      const tel = getTelemetry();
      if (tel) {
        tel.recordSearchExecution(Object.keys(lastProviderStats).length || 5, cached.length, cleanQ.split(/\s+/).length, 1);
      }
      if (typeof onPartial === 'function') onPartial(cached);
      setTimeout(() => preloadBookCovers(cached, 12), 40);
      return cached;
    }

    if (!options.forceRefresh && inflightSearchMap.has(cacheKey)) {
      const shared = await inflightSearchMap.get(cacheKey);
      if (typeof onPartial === 'function' && Array.isArray(shared) && shared.length > 0) {
        onPartial(shared);
      }
      return shared;
    }

    if (!options.forceRefresh && global.HelixStorage && typeof global.HelixStorage.getCatalogCache === 'function') {
      const dbCached = await global.HelixStorage.getCatalogCache(cacheKey);
      if (dbCached && Array.isArray(dbCached.books) && dbCached.books.length > 0) {
        remoteSearchCache.set(cacheKey, dbCached.books);
        if (dbCached.providerStats && Object.keys(dbCached.providerStats).length) {
          lastProviderStats = { ...lastProviderStats, ...dbCached.providerStats };
        }
        if (typeof onPartial === 'function') onPartial([...dbCached.books], { fromCache: true, stale: !dbCached.isFresh });
        setTimeout(() => preloadBookCovers(dbCached.books, 14), 50);
        if (dbCached.isFresh || isSimulatedOffline() || options.skipBackgroundRefresh) {
          return dbCached.books;
        }
        // Silently refresh outdated IndexedDB records in the background without wiping visible UI
        setTimeout(() => {
          searchGlobalCatalog(
            query,
            undefined,
            (fresh) => { if (typeof onPartial === 'function') onPartial(fresh, { refreshed: true }); },
            { ...options, forceRefresh: true, skipBackgroundRefresh: true, _background: true }
          ).catch(() => {});
        }, 250);
        return dbCached.books;
      }
    }

    const searchStart = performance.now();
    const combined = [];
    const seenMap = new Map();

    const availPriority = { full_text: 5, open_access: 4, externally_borrowable: 3, purchase_available: 2, preview_only: 1, unavailable: 0 };

    const mergeAndNotify = (list) => {
      let added = false;
      for (const b of list) {
        const isbnKey = b.isbn ? `isbn:${b.isbn.replace(/[^0-9Xx]/g, '')}` : '';
        const textKey = `${b.title.toLowerCase().replace(/[^a-z0-9]+/g, '')}::${b.author.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
        const existing = (isbnKey && seenMap.get(isbnKey)) || seenMap.get(textKey);

        if (existing) {
          if (!Array.isArray(existing.editions)) existing.editions = [makeEditionEntry(existing)];
          const candidateEd = makeEditionEntry(b);
          if (!existing.editions.some((e) => e.id === candidateEd.id || (e.isbn && candidateEd.isbn && e.isbn === candidateEd.isbn))) {
            existing.editions.push(candidateEd);
          }
          if (!existing.coverUrl && b.coverUrl) {
            existing.coverUrl = b.coverUrl;
            existing.coverSource = b.coverSource;
          }
          if (!existing.isbn && b.isbn) existing.isbn = b.isbn;
          if (!existing.publisher && b.publisher) existing.publisher = b.publisher;
          if (!existing.purchaseUrl && b.purchaseUrl) existing.purchaseUrl = b.purchaseUrl;
          if (!existing.openAccessUrl && b.openAccessUrl) existing.openAccessUrl = b.openAccessUrl;
          if (!existing.doiUrl && b.doiUrl) existing.doiUrl = b.doiUrl;
          if ((availPriority[b.availabilityStatus] || 0) > (availPriority[existing.availabilityStatus] || 0)) {
            existing.availabilityStatus = b.availabilityStatus;
            existing.fullTextAvailable = b.fullTextAvailable;
            existing.availabilityLabel = b.availabilityLabel;
            existing.gutenbergId = existing.gutenbergId || b.gutenbergId;
            existing.gutenberg_id = existing.gutenberg_id || b.gutenberg_id;
            existing.wikisourceTitle = existing.wikisourceTitle || b.wikisourceTitle;
            existing.wikisource_title = existing.wikisource_title || b.wikisource_title;
            existing.archiveId = existing.archiveId || b.archiveId;
            existing.archive_id = existing.archive_id || b.archive_id;
          }
          continue;
        }

        b.editions = [makeEditionEntry(b)];
        if (isbnKey) seenMap.set(isbnKey, b);
        seenMap.set(textKey, b);
        if (semAnalyzed && global.HelixSemanticSearch) {
          const semRes = global.HelixSemanticSearch.scoreBook(b, semAnalyzed);
          b._searchScore = cleanQ ? (semRes.score > 0 ? semRes.score : computeFuzzyScore(b, parsed.cleanTerm)) : ((availPriority[b.availabilityStatus] || 0) * 10 + (b.coverUrl ? 4 : 0));
          b._semanticReasons = semRes.reasons || [];
        } else {
          b._searchScore = cleanQ ? computeFuzzyScore(b, cleanQ) : ((availPriority[b.availabilityStatus] || 0) * 10 + (b.coverUrl ? 4 : 0));
        }
        combined.push(b);
        added = true;
      }
      if (added) {
        combined.sort((a, b) => (b._searchScore || 0) - (a._searchScore || 0));
        if (typeof onPartial === 'function') onPartial([...combined]);
        if (combined.length >= 12 && global.HelixStorage && typeof global.HelixStorage.saveCatalogCache === 'function') {
          clearTimeout(mergeAndNotify._idbTimer);
          mergeAndNotify._idbTimer = setTimeout(() => {
            global.HelixStorage.saveCatalogCache(cacheKey, {
              books: combined,
              providerStats: getLastProviderStats(),
              hasMore: true,
              page
            }).catch(() => {});
          }, 180);
        }
      }
    };

    const tasks = [];
    const wantAll = providerFilter === 'all' || providerFilter === 'all sources';
    const providerOpts = { language: langOpt, yearRange, field: parsed.field, genre: genreOpt, country: countryOpt, availability: availOpt, browseMode };
    const expEnabled = getTelemetry()?.isFlag('experimentalFederatedSources');
    const wantFullOnly = availOpt === 'full_text' || availOpt === 'public_domain';
    const wantOaOnly = availOpt === 'open_access';
    const wantBorrowOnly = availOpt === 'externally_borrowable';
    const wantPreviewOnly = availOpt === 'preview_only';
    const wantPurchaseOnly = availOpt === 'purchase_available';

    const allowPdProviders = !wantPurchaseOnly && !wantPreviewOnly && !wantBorrowOnly && !wantOaOnly;
    const allowMixedRepoProviders = !wantFullOnly && !wantPurchaseOnly && !wantPreviewOnly;
    const allowStoreProviders = !wantFullOnly && !wantOaOnly && !wantBorrowOnly;
    const allowAcademicOa = !wantFullOnly && !wantPurchaseOnly && !wantPreviewOnly && !wantBorrowOnly;

    if ((wantAll && allowPdProviders) || providerFilter.includes('wikisource')) tasks.push(searchWikisourceBooks(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && !wantPurchaseOnly && !wantPreviewOnly) || providerFilter.includes('open library')) tasks.push(searchOpenLibrary(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && !wantPurchaseOnly && !wantPreviewOnly) || providerFilter.includes('internet archive') || providerFilter === 'archive') tasks.push(searchInternetArchive(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && allowPdProviders) || providerFilter.includes('gutenberg') || providerFilter.includes('gutendex')) tasks.push(searchGutendex(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && allowPdProviders) || providerFilter.includes('wikimedia')) tasks.push(searchWikimediaCommonsBooks(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && allowPdProviders) || providerFilter.includes('standard')) tasks.push(searchStandardEbooks(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && allowAcademicOa) || providerFilter.includes('openstax')) tasks.push(searchOpenStaxBooks(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && allowAcademicOa) || providerFilter.includes('open textbook') || providerFilter.includes('otl')) tasks.push(searchOpenTextbookLibrary(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && allowAcademicOa) || providerFilter.includes('eric')) tasks.push(searchEricBooks(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && !wantBorrowOnly && !wantOaOnly) || providerFilter.includes('google')) tasks.push(searchGoogleBooksMetadata(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && allowStoreProviders) || providerFilter.includes('apple')) tasks.push(searchAppleBooks(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && allowAcademicOa && expEnabled !== false) || providerFilter.includes('openalex')) tasks.push(searchOpenAlexBooks(parsed, signal, page, providerOpts).then(mergeAndNotify));
    if ((wantAll && allowMixedRepoProviders && expEnabled !== false) || providerFilter.includes('crossref')) tasks.push(searchCrossrefBooks(parsed, signal, page, providerOpts).then(mergeAndNotify));
    // DOAB REST returns HTTP 403 to browser clients; query only when explicitly selected (OpenAlex already surfaces DOAB OA works)
    if (providerFilter.includes('doab')) {
      tasks.push(searchDoabBooks(parsed, signal).then(mergeAndNotify));
    }

    // For natural-language or multi-concept queries on page 1, expand secondary concept query across key free full-text/catalogue registries
    if (page === 1 && !options._semanticExpanded && semAnalyzed && semAnalyzed.isNaturalLanguage && Array.isArray(semAnalyzed.providerQueries) && semAnalyzed.providerQueries.length > 1) {
      const altParsed = parseSearchQuery(semAnalyzed.providerQueries[1], options.field || 'all');
      if (altParsed.cleanTerm) {
        if ((wantAll && !wantPurchaseOnly && !wantPreviewOnly) || providerFilter.includes('open library')) {
          tasks.push(searchOpenLibrary(altParsed, signal, 1, providerOpts).then(mergeAndNotify));
        }
        if ((wantAll && allowPdProviders) || providerFilter.includes('gutenberg') || providerFilter.includes('gutendex')) {
          tasks.push(searchGutendex(altParsed, signal, 1, providerOpts).then(mergeAndNotify));
        }
        if ((wantAll && !wantPurchaseOnly && !wantPreviewOnly) || providerFilter.includes('internet archive') || providerFilter === 'archive') {
          tasks.push(searchInternetArchive(altParsed, signal, 1, providerOpts).then(mergeAndNotify));
        }
      }
    }

    const taskPromise = (async () => {
      await Promise.allSettled(tasks);

      const searchDurationMs = Math.round(performance.now() - searchStart);
      const tel = getTelemetry();
      if (tel) {
        tel.recordSearchExecution(tasks.length, combined.length, cleanQ.split(/\s+/).filter(Boolean).length, searchDurationMs);
      }

      if (combined.length > 0) {
        clearTimeout(mergeAndNotify._idbTimer);
        remoteSearchCache.set(cacheKey, combined);
        if (global.HelixStorage && typeof global.HelixStorage.saveCatalogCache === 'function') {
          global.HelixStorage.saveCatalogCache(cacheKey, {
            books: combined,
            providerStats: getLastProviderStats(),
            hasMore: getLastSearchHasMore(),
            page
          }).catch(() => {});
        }
        setTimeout(() => preloadBookCovers(combined, options._background ? 10 : 18), 60);
      }
      return combined;
    })();

    inflightSearchMap.set(cacheKey, taskPromise);
    try {
      return await taskPromise;
    } finally {
      if (inflightSearchMap.get(cacheKey) === taskPromise) {
        inflightSearchMap.delete(cacheKey);
      }
    }
  }

  async function prefetchCatalogPage(query, options = {}) {
    if (isSimulatedOffline() || (isSlowConnection() && !options.allowOnSlow)) return [];
    try {
      return await searchGlobalCatalog(query || '', options.signal, options.onPartial || null, {
        ...options,
        _background: true
      });
    } catch (_) {
      return [];
    }
  }

  async function fetchSearchSuggestions(query, signal) {
    const cleanRaw = String(query || '').trim();
    if (cleanRaw.length < 2) return [];
    const sem = (global.HelixSemanticSearch && typeof global.HelixSemanticSearch.analyzeQuery === 'function')
      ? global.HelixSemanticSearch.analyzeQuery(cleanRaw, 'all')
      : null;
    const clean = (sem && sem.providerQueries && sem.providerQueries[0]) ? sem.providerQueries[0] : cleanRaw;
    const cacheKey = cleanRaw.toLowerCase();
    if (suggestionCache.has(cacheKey)) return suggestionCache.get(cacheKey);
    const t = withTimeoutSignal(signal, 2500);
    try {
      const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(clean)}&limit=5&fields=key,title,author_name,first_publish_year,isbn,cover_i,ia,public_scan_b,edition_key,publisher,subject`;
      const { res } = await trackedFetch('Open Library', url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      const hits = (data.docs || []).map((doc, idx) => {
        const iaId = Array.isArray(doc.ia) && doc.ia.length ? doc.ia[0] : '';
        const isPd = Boolean(doc.public_scan_b && doc.first_publish_year && doc.first_publish_year < 1928);
        return global.HelixCatalog.normalizeBook({
          id: `ol-${(doc.key || '/works/OL' + idx).replace(/[^a-zA-Z0-9_-]/g, '')}`,
          title: doc.title,
          author: (doc.author_name && doc.author_name[0]) || 'Unknown Author',
          publisher: (doc.publisher && doc.publisher[0]) || '',
          genre: global.HelixCatalog.mapToCanonicalGenre((doc.subject && doc.subject[0]) || 'Fiction', doc.title),
          year: doc.first_publish_year || 1950,
          isbn: (doc.isbn && doc.isbn[0]) || '',
          olid: (doc.edition_key && doc.edition_key[0]) || '',
          coverId: doc.cover_i || null,
          ol_work_url: `https://openlibrary.org${doc.key || ''}`,
          archive_id: iaId,
          public_domain: isPd,
          availabilityStatus: isPd && iaId ? 'full_text' : (iaId ? 'externally_borrowable' : 'unavailable'),
          contentSource: iaId ? 'Open Library / Internet Archive' : 'Open Library'
        });
      }).filter(validateRemoteRecord);
      suggestionCache.set(cacheKey, hits);
      return hits;
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  function suggestSpellCorrection(rawQuery, pool) {
    if (global.HelixSemanticSearch && typeof global.HelixSemanticSearch.suggestSpellCorrection === 'function') {
      return global.HelixSemanticSearch.suggestSpellCorrection(rawQuery, pool);
    }
    const q = String(rawQuery || '').trim().toLowerCase();
    if (q.length < 4 || !Array.isArray(pool) || pool.length === 0) return '';
    const tokens = new Set();
    pool.forEach((b) => {
      String(b.title || '').split(/[^a-zA-Z]+/).forEach((w) => { if (w.length >= 4) tokens.add(w.toLowerCase()); });
      String(b.author || '').split(/[^a-zA-Z]+/).forEach((w) => { if (w.length >= 4) tokens.add(w.toLowerCase()); });
    });
    const qWords = q.split(/\s+/).filter(Boolean);
    let changed = false;
    const corrected = qWords.map((qw) => {
      if (tokens.has(qw) || qw.length < 4) return qw;
      let best = qw;
      let bestDist = 3;
      for (const tok of tokens) {
        if (Math.abs(tok.length - qw.length) > 2) continue;
        const d = editDistanceBounded(qw, tok, 2);
        if (d > 0 && d < bestDist) {
          bestDist = d;
          best = tok;
        }
      }
      if (best !== qw) changed = true;
      return best;
    });
    return changed ? corrected.join(' ') : '';
  }

  // ── Plain-text / HTML Chapter Splitter ──
  function parseChaptersFromPlainText(rawText, fallbackTitle) {
    const cleaned = String(rawText || '')
      .replace(/\r\n/g, '\n')
      .replace(/^[\s\S]{0,6000}?\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG[\s\S]{0,300}?\*\*\*\s*/i, '')
      .replace(/\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG[\s\S]*/i, '')
      .trim();
    if (!cleaned) return [];

    const lines = cleaned.split('\n');
    const headingRe = /^\s*(chapter\s+[ivxlcdm0-9]+.*|book\s+[ivxlcdm0-9]+.*|part\s+[ivxlcdm0-9]+.*|letter\s+[ivxlcdm0-9]+.*|act\s+[ivxlcdm0-9]+.*|prologue\b.*|epilogue\b.*|introduction\b.*|preface\b.*|section\s+[ivxlcdm0-9]+.*)$/i;
    const chapters = [];
    let currentTitle = fallbackTitle || 'Opening Section';
    let buffer = [];
    let accumulatedLen = 0;

    const flushChapter = () => {
      const body = buffer.join('\n').trim();
      if (body.length >= 220) {
        const paragraphs = body
          .split(/\n{2,}/)
          .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (paragraphs.length > 0) chapters.push({ title: currentTitle, paragraphs });
        buffer = [];
        accumulatedLen = 0;
      }
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (accumulatedLen >= 220 && trimmed.length > 0 && trimmed.length < 90 && headingRe.test(trimmed)) {
        flushChapter();
        currentTitle = trimmed;
      } else {
        buffer.push(line);
        accumulatedLen += trimmed.length + (trimmed.length ? 1 : 0);
      }
    }
    const tailBody = buffer.join('\n').trim();
    if (tailBody.length > 40) {
      const tailParas = tailBody
        .split(/\n{2,}/)
        .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (tailParas.length > 0) chapters.push({ title: currentTitle, paragraphs: tailParas });
    }

    // If a plain-text / OCR file has many paragraphs without standardized headings, paginate into clean readable sections
    if (chapters.length <= 2) {
      const allParas = chapters.length > 0
        ? chapters.flatMap((c) => c.paragraphs || [])
        : cleaned.split(/\n{2,}/).map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
      if (allParas.length > 35) {
        chapters.length = 0;
        for (let i = 0; i < allParas.length; i += 25) {
          const idx = Math.floor(i / 25) + 1;
          chapters.push({
            title: `Section ${idx}`,
            paragraphs: allParas.slice(i, i + 25)
          });
        }
      } else if (chapters.length === 0 && allParas.length > 0) {
        chapters.push({ title: fallbackTitle || 'Text', paragraphs: allParas });
      }
    }
    return chapters;
  }

  function extractParagraphsFromWikisourceHtml(htmlString) {
    const doc = new DOMParser().parseFromString(htmlString, 'text/html');
    doc.querySelectorAll('.mw-editsection, .ws-noexport, .noprint, table.toc, .headertemplate, style, script').forEach((el) => el.remove());
    const paras = [];
    doc.querySelectorAll('p, blockquote, dd, h2, h3, h4, .poem').forEach((node) => {
      const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length > 1) paras.push(text);
    });
    return paras;
  }

  async function fetchWikisourceSubpage(pageTitle, subLang = 'en') {
    const sub = WIKISOURCE_SUBDOMAINS.has(subLang) ? subLang : 'en';
    const url = `https://${sub}.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&redirects=1&prop=text&format=json&origin=*`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || !data.parse || !data.parse.text) return null;
      return extractParagraphsFromWikisourceHtml(data.parse.text['*']);
    } catch (_) {
      return null;
    }
  }

  function verifyFullTextChapters(chapters) {
    if (!Array.isArray(chapters) || chapters.length === 0) return false;
    let totalChars = 0;
    let paraCount = 0;
    for (const ch of chapters) {
      if (!ch) continue;
      if (ch.wikisourcePage && ch.paragraphs === null) return chapters.length >= 2;
      const paras = Array.isArray(ch.paragraphs) ? ch.paragraphs : [];
      for (const p of paras) {
        const s = String(p || '').trim();
        if (!s || /<!doctype html|<html\b/i.test(s)) continue;
        totalChars += s.length;
        paraCount += 1;
      }
    }
    return totalChars >= 450 && paraCount >= 2;
  }

  async function resolveWikisourceTitle(book) {
    if (!book || !book.title) return null;
    const iso = book.language ? langNameToIso(book.language) : null;
    const sub = book.wikisourceLang || (iso && WIKISOURCE_SUBDOMAINS.has(iso.bcp) ? iso.bcp : 'en');
    if (book.wikisource_title) {
      const clean = decodeURIComponent(book.wikisource_title).replace(/ /g, '_');
      if (!/^(Author|Portal|Index|Category):/i.test(clean)) return { title: clean, lang: sub };
    }
    const searchUrl = `https://${sub}.wikisource.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(book.title + ' ' + (book.author || ''))}&srlimit=5&format=json&origin=*`;
    const res = await fetch(searchUrl, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    const data = await res.json();
    const hits = ((data.query && data.query.search) || []).filter(
      (h) => h.title && !h.title.includes('/') && !/disambiguation|Author:|Portal:|Index:|Category:/i.test(h.title)
    );
    if (!hits.length) return null;
    const normWanted = String(book.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const exactMatch = hits.find((h) => {
      const ht = h.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      return ht === normWanted || (normWanted.length >= 5 && (ht.includes(normWanted) || normWanted.includes(ht)));
    });
    if (!exactMatch) return null;
    return { title: exactMatch.title.replace(/ /g, '_'), lang: sub };
  }

  async function fetchFromWikisource(book) {
    try {
      const resolvedWs = await resolveWikisourceTitle(book);
      if (!resolvedWs || !resolvedWs.title) return null;
      const rootTitle = resolvedWs.title;
      const sub = resolvedWs.lang || 'en';

      let subpages = [];
      let apContinue = '';
      for (let loop = 0; loop < 3; loop++) {
        const contParam = apContinue ? `&apcontinue=${encodeURIComponent(apContinue)}` : '';
        const prefixUrl = `https://${sub}.wikisource.org/w/api.php?action=query&list=allpages&apprefix=${encodeURIComponent(rootTitle + '/')}&aplimit=500${contParam}&format=json&origin=*`;
        const prefixRes = await fetch(prefixUrl, { signal: AbortSignal.timeout(5500) });
        if (!prefixRes.ok) break;
        const prefixData = await prefixRes.json();
        const batch = ((prefixData.query && prefixData.query.allpages) || [])
          .map((p) => p.title)
          .filter((t) => !/\/(Index|Notes|Preface|Cover|Illustrations|Navigation|Chapters)$/i.test(t));
        subpages = subpages.concat(batch);
        apContinue = (prefixData.continue && prefixData.continue.apcontinue) || '';
        if (!apContinue || subpages.length >= 1200) break;
      }

      if (subpages.length > 0) {
        const probeCount = Math.min(4, subpages.length);
        const fetched = await Promise.all(
          subpages.slice(0, probeCount).map(async (subTitle) => {
            const paras = await fetchWikisourceSubpage(subTitle, sub);
            if (!paras || paras.length === 0) return null;
            const totalTextLen = paras.reduce((acc, p) => acc + String(p || '').trim().length, 0);
            if (totalTextLen < 60 && paras.length <= 2) return null;
            return { title: subTitle.split('/').slice(1).join(' · ') || subTitle, paragraphs: paras, wikisourcePage: subTitle, wikisourceLang: sub };
          })
        );
        const chapters = fetched.filter(Boolean);
        for (const remTitle of subpages.slice(probeCount)) {
          chapters.push({ title: remTitle.split('/').slice(1).join(' · ') || remTitle, paragraphs: null, wikisourcePage: remTitle, wikisourceLang: sub });
        }
        if (verifyFullTextChapters(chapters)) {
          return {
            sourceLabel: 'Wikisource Public Domain Edition',
            sourceUrl: `https://${sub}.wikisource.org/wiki/${encodeURIComponent(rootTitle)}`,
            chapters
          };
        }
      }

      const rootParas = await fetchWikisourceSubpage(rootTitle, sub);
      if (rootParas && rootParas.length >= 3) {
        const chapters = parseChaptersFromPlainText(rootParas.join('\n\n'), book.title);
        if (verifyFullTextChapters(chapters)) {
          return {
            sourceLabel: 'Wikisource Public Domain Edition',
            sourceUrl: `https://${sub}.wikisource.org/wiki/${encodeURIComponent(rootTitle)}`,
            chapters
          };
        }
      }
    } catch (_) {}
    return null;
  }

  function titleTokensMatch(candidateTitle, wantedTitle) {
    const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3);
    const wToks = clean(wantedTitle);
    const cToks = clean(candidateTitle);
    if (!wToks.length || !cToks.length) return false;
    const cSet = new Set(cToks);
    const overlap = wToks.filter((t) => cSet.has(t)).length;
    return overlap >= Math.min(2, wToks.length) || cToks.join(' ').includes(wToks.join(' '));
  }

  function combineSignals(signals) {
    const valid = (signals || []).filter(Boolean);
    if (!valid.length) return undefined;
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
      return AbortSignal.any(valid);
    }
    const ctrl = new AbortController();
    for (const s of valid) {
      if (s.aborted) { ctrl.abort(); break; }
      s.addEventListener('abort', () => ctrl.abort(), { once: true });
    }
    return ctrl.signal;
  }

  let activeFullTextDownloads = 0;
  const fullTextWaitQueue = [];
  async function withFullTextSlot(fn) {
    if (activeFullTextDownloads >= 2) {
      await new Promise((resolve) => fullTextWaitQueue.push(resolve));
    }
    activeFullTextDownloads++;
    try {
      return await fn();
    } finally {
      activeFullTextDownloads--;
      const next = fullTextWaitQueue.shift();
      if (next) next();
    }
  }

  async function inspectInternetArchiveTextFile(targetId, externalSignal = null) {
    const sig = combineSignals([AbortSignal.timeout(7000), externalSignal]);
    const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(targetId)}`, { signal: sig });
    if (metaRes.status === 429 || metaRes.status === 503) {
      tripCircuit('Internet Archive', `HTTP ${metaRes.status} (metadata rate limit)`, 30000);
      return { allowed: false, reason: `HTTP ${metaRes.status}` };
    }
    if (!metaRes.ok) return { allowed: false, reason: `HTTP ${metaRes.status}` };
    const meta = await metaRes.json();
    const md = meta.metadata || {};
    if (String(md['access-restricted-item'] || '').toLowerCase() === 'true') {
      return { allowed: false, reason: 'access-restricted-item' };
    }
    const files = Array.isArray(meta.files) ? meta.files : [];
    const publicTxtFiles = files.filter((f) => {
      const name = String(f.name || '');
      if (!name.toLowerCase().endsWith('.txt')) return false;
      if (/_meta\.txt$/i.test(name) || /files\.xml$/i.test(name)) return false;
      if (String(f.private || '').toLowerCase() === 'true') return false;
      return true;
    });
    const txtFile =
      publicTxtFiles.find((f) => /-0\.txt$/i.test(f.name)) ||
      publicTxtFiles.find((f) => /^pg\d+\.txt$/i.test(f.name)) ||
      publicTxtFiles.find((f) => /^\d+(-8)?\.txt$/i.test(f.name)) ||
      publicTxtFiles.find((f) => /_djvu\.txt$/i.test(f.name)) ||
      publicTxtFiles[0];
    if (!txtFile) return { allowed: false, reason: 'no_public_txt' };
    return { allowed: true, fileName: txtFile.name, metadata: md };
  }

  async function fetchFromInternetArchive(archiveId, bookTitle, authorName = '', gutenbergId = null, externalSignal = null) {
    if (isSimulatedOffline() || isCircuitOpen('Internet Archive')) return null;
    let targetId = archiveId;
    const fetchArchiveSearchJson = async (qUrl) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (externalSignal && externalSignal.aborted) return null;
        try {
          await waitProviderPace('Internet Archive', 650, externalSignal);
          const srRes = await fetch(qUrl, { signal: combineSignals([AbortSignal.timeout(4800), externalSignal]) });
          if (srRes.status === 429 || srRes.status === 503) {
            if (attempt === 0) {
              await new Promise((r) => setTimeout(r, 900));
              continue;
            }
            tripCircuit('Internet Archive', `HTTP ${srRes.status}`, 30000);
            return null;
          }
          if (!srRes.ok) return null;
          return await srRes.json();
        } catch (err) {
          if (err && err.name === 'AbortError') return null;
          if (/Failed to fetch|NetworkError/i.test(String(err?.message || ''))) {
            tripCircuit('Internet Archive', 'Network / CORS cooldown', 60000);
            return null;
          }
          if (attempt === 0) await new Promise((r) => setTimeout(r, 350));
        }
      }
      return null;
    };
    if (!targetId && gutenbergId && bookTitle) {
      const shortTitle = String(bookTitle)
        .split(/[:;(]/)[0]
        .replace(/[,\s—-]+complete\b/gi, '')
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const cleanAuthor = String(authorName || '').split(',')[0].replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
      const pgQ = `collection:(gutenberg) AND title:(${shortTitle || bookTitle})${cleanAuthor && !/public domain/i.test(cleanAuthor) ? ` AND creator:(${cleanAuthor})` : ''}`;
      const srData = await fetchArchiveSearchJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(pgQ)}&fl[]=identifier,title,creator&rows=5&output=json`);
      const docs = (srData && srData.response && srData.response.docs) || [];
      const match = docs.find((d) => String(d.identifier || '').includes(String(gutenbergId))) || docs.find((d) => titleTokensMatch(d.title, bookTitle)) || docs[0];
      if (match && match.identifier) targetId = match.identifier;
    }
    if (!targetId && bookTitle) {
      const cleanTitle = String(bookTitle).replace(/[,\s—-]+complete\b/gi, '').replace(/[()":]/g, ' ').replace(/\s+/g, ' ').trim();
      const cleanAuthor = String(authorName || '').split(',')[0].replace(/[()":]/g, ' ').trim();
      const authorClause = cleanAuthor && !/unknown|contributor|public domain/i.test(cleanAuthor) ? ` AND creator:(${cleanAuthor})` : '';
      const qStr = `title:(${cleanTitle}) AND mediatype:(texts)${authorClause} AND (collection:(gutenberg) OR year:[1000 TO 1927]) AND -access-restricted-item:true`;
      const srData = await fetchArchiveSearchJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(qStr)}&fl[]=identifier,title,creator&rows=5&output=json`);
      const docs = (srData && srData.response && srData.response.docs) || [];
      const matched = docs.find((d) => titleTokensMatch(d.title, bookTitle));
      if (matched && matched.identifier) targetId = matched.identifier;
    }
    if (!targetId) return null;
    try {
      const check = await inspectInternetArchiveTextFile(targetId, externalSignal);
      if (!check.allowed || !check.fileName) return null;
      if (externalSignal && externalSignal.aborted) return null;

      const txtRes = await fetch(`https://archive.org/download/${encodeURIComponent(targetId)}/${encodeURIComponent(check.fileName)}`, {
        signal: combineSignals([AbortSignal.timeout(11000), externalSignal])
      });
      if (!txtRes.ok) return null;
      let rawText = '';
      if (txtRes.body && typeof txtRes.body.getReader === 'function') {
        const reader = txtRes.body.getReader();
        const chunks = [];
        let bytesRead = 0;
        // Support full multi-million-character books (up to 6 MB, covering 500-1500+ page classics without truncation)
        const MAX_STREAM_BYTES = 6000000;
        while (bytesRead < MAX_STREAM_BYTES) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          bytesRead += value.byteLength;
        }
        try { await reader.cancel(); } catch (_) {}
        const merged = new Uint8Array(bytesRead);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        rawText = new TextDecoder('utf-8', { fatal: false }).decode(merged);
      } else {
        rawText = (await txtRes.text()).slice(0, 6000000);
      }
      if (!rawText || rawText.length < 600 || /<!doctype html/i.test(rawText.slice(0, 180))) return null;

      const chapters = parseChaptersFromPlainText(rawText, bookTitle);
      if (verifyFullTextChapters(chapters)) {
        return {
          sourceLabel: gutenbergId || String(targetId).endsWith('gut') ? 'Project Gutenberg (Archive Mirror Verified Full Text)' : 'Internet Archive Public Domain Text',
          sourceUrl: `https://archive.org/details/${encodeURIComponent(targetId)}`,
          chapters
        };
      }
    } catch (_) {}
    return null;
  }

  async function fetchStandardEbooksXhtmlChapter(repoName, filePath, fallbackTitle) {
    const rawUrl = `https://raw.githubusercontent.com/standardebooks/${encodeURIComponent(repoName)}/master/${filePath}`;
    const res = await fetch(rawUrl, { signal: AbortSignal.timeout(5500) });
    if (!res.ok) return null;
    const xhtml = await res.text();
    const doc = new DOMParser().parseFromString(xhtml, 'text/html');
    const hTitle = (doc.querySelector('h1, h2, title')?.textContent || fallbackTitle || 'Chapter').replace(/\s+/g, ' ').trim();
    doc.querySelectorAll('script, style, nav').forEach((el) => el.remove());
    const paras = [];
    doc.querySelectorAll('p, blockquote, h2, h3').forEach((n) => {
      const txt = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt) paras.push(txt);
    });
    if (!paras.length) return null;
    return {
      title: hTitle,
      paragraphs: paras,
      html: doc.body ? doc.body.innerHTML : '',
      seRawPath: filePath,
      seRepoName: repoName
    };
  }

  async function fetchFromStandardEbooksGitHub(repoName, bookTitle) {
    if (!repoName) return null;
    try {
      const listUrl = `https://api.github.com/repos/standardebooks/${encodeURIComponent(repoName)}/contents/src/epub/text`;
      const res = await fetch(listUrl, { signal: AbortSignal.timeout(5500) });
      if (!res.ok) return null;
      const files = (await res.json())
        .filter((f) => f && f.name && /\.xhtml$/i.test(f.name) && !/(titlepage|imprint|colophon|uncopyright|halftitlepage|loi)/i.test(f.name))
        .sort((a, b) => a.name.localeCompare(b.name));
      if (!files.length) return null;
      const firstBatch = await Promise.all(
        files.slice(0, 2).map((f) => fetchStandardEbooksXhtmlChapter(repoName, f.path, f.name.replace(/\.xhtml$/i, '')))
      );
      const chapters = firstBatch.filter(Boolean);
      for (const rem of files.slice(2)) {
        chapters.push({
          title: rem.name.replace(/\.xhtml$/i, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          paragraphs: null,
          seRawPath: rem.path,
          seRepoName: repoName
        });
      }
      if (verifyFullTextChapters(chapters)) {
        return {
          sourceLabel: 'Standard Ebooks (CC0 Open GitHub Archive)',
          sourceUrl: `https://standardebooks.org/ebooks/${repoName.replace(/_/g, '/')}`,
          chapters
        };
      }
    } catch (_) {}
    return null;
  }

  async function lookupHathiTrustBrief(book) {
    const isbn = String(book?.isbn || '').replace(/[^0-9Xx]/g, '');
    if (!isbn) return null;
    try {
      const res = await fetch(`https://catalog.hathitrust.org/api/volumes/brief/isbn/${encodeURIComponent(isbn)}.json`, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) return null;
      const data = await res.json();
      const items = Array.isArray(data.items) ? data.items : [];
      const fullView = items.find((i) => i.rightsCode === 'pd' || /Full view/i.test(i.usRightsString || ''));
      if (fullView) return { fullView: true, itemUrl: sanitizeUrl(fullView.itemURL || '') };
      const anyItem = items[0];
      if (anyItem) return { fullView: false, itemUrl: sanitizeUrl(anyItem.itemURL || '') };
    } catch (_) {}
    return null;
  }

  function buildLegalLinks(book) {
    const links = [];
    if (book.openAccessUrl) {
      links.push({ label: 'Open Access Edition', url: book.openAccessUrl });
    }
    if (book.purchaseUrl) {
      links.push({ label: book.priceLabel ? `Purchase Official Edition (${book.priceLabel})` : 'Purchase Official Edition', url: book.purchaseUrl });
    }
    if (book.gutenberg_id) {
      links.push({ label: 'Project Gutenberg HTML', url: `https://www.gutenberg.org/ebooks/${book.gutenberg_id}.html.images` });
    }
    if (book.wikisource_title) {
      const wsLang = book.wikisourceLang || 'en';
      links.push({ label: 'Wikisource Edition', url: `https://${wsLang}.wikisource.org/wiki/${book.wikisource_title}` });
    }
    if (book.archive_id) {
      links.push({ label: 'Internet Archive Reader', url: `https://archive.org/details/${book.archive_id}` });
    }
    if (book.googleInfoUrl) {
      links.push({ label: 'View on Google Books', url: book.googleInfoUrl });
    }
    if (book.doiUrl && book.doiUrl !== book.openAccessUrl) {
      links.push({ label: 'Crossref / DOI Record', url: book.doiUrl });
    }
    if (book.ol_work_url || book.olid) {
      links.push({ label: 'Open Library Edition', url: book.ol_work_url || `https://openlibrary.org/books/${book.olid}` });
    } else if (book.previewLink) {
      links.push({ label: 'Open External Preview', url: book.previewLink });
    } else if (book.isbn) {
      links.push({ label: 'Open Library (ISBN)', url: `https://openlibrary.org/isbn/${encodeURIComponent(book.isbn)}` });
    }
    return links;
  }

  async function fetchLegalFullText(book) {
    if (!book) return null;
    if (book.chapters && Array.isArray(book.chapters) && book.chapters.length > 0) {
      return {
        isFullText: true,
        sourceLabel: book.source || 'Personal Imported Library',
        copyrightStatus: book.copyrightStatus || 'Personal Copy',
        licenceNotice: book.licenceInfo || 'Personal Imported Document',
        chapters: book.chapters,
        externalLinks: []
      };
    }
    if (book.content && book.content.trim().length > 0) {
      return {
        isFullText: true,
        sourceLabel: 'Personal Imported Library',
        copyrightStatus: 'Personal Copy',
        licenceNotice: 'Personal Imported Document',
        chapters: parseChaptersFromPlainText(book.content, book.title),
        externalLinks: []
      };
    }

    // 1. Offline copy in IndexedDB
    const cached = await global.HelixStorage.getBookText(book.id);
    if (cached && cached.chapters && cached.chapters.length > 0) {
      recordProviderCall('IndexedDB Cache', { ok: true, latencyMs: 2, cacheHit: true });
      return {
        isFullText: true,
        isOfflineSaved: true,
        sourceLabel: cached.sourceLabel || 'Saved Offline Edition',
        sourceUrl: cached.sourceUrl || '',
        copyrightStatus: cached.copyrightStatus || book.copyrightStatus,
        copyrightScope: cached.copyrightScope || book.copyrightScope,
        licenceNotice: cached.licenceNotice || book.licenceInfo,
        translator: cached.translator || book.translator,
        chapters: cached.chapters,
        externalLinks: buildLegalLinks(book)
      };
    }

    // 2. Session memory cache
    if (sessionBookTextCache.has(book.id)) {
      return sessionBookTextCache.get(book.id);
    }

    // 3. Static verified repository bundle (GitHub Pages compatible, zero CORS)
    const matchedLocal = (global.HelixApp && Array.isArray(global.HelixApp.masterBooks))
      ? findMatchingLocalCompleteBook(book, global.HelixApp.masterBooks)
      : null;
    const eligiblePd = Boolean(book.public_domain || book.gutenberg_id || book.wikisource_title || (book.archive_id && book.availabilityStatus === 'full_text'));
    if (eligiblePd || matchedLocal) {
      const bundled = await fetchBundledFullText(matchedLocal || book);
      if (bundled && verifyFullTextChapters(bundled.chapters)) {
        book.verifiedRemoteContent = true;
        sessionBookTextCache.set(book.id, bundled);
        return bundled;
      }

      // 4. Direct remote PDF / Standard Ebooks CC0 XHTML / Wikisource / Internet Archive full text
      if (book.remotePdfUrl) {
        book.importFormat = 'pdf';
        book._remotePdfUrl = book.remotePdfUrl;
        book.verifiedRemoteContent = true;
        book.fullTextAvailable = true;
        book.availabilityStatus = 'full_text';
        book.availabilityLabel = 'Full Book Available';
        const pdfPayload = {
          isFullText: true,
          isRemotePdf: true,
          remotePdfUrl: book.remotePdfUrl,
          sourceLabel: `${book.contentSource || 'Public Domain'} Verified PDF`,
          sourceUrl: book.openAccessUrl || book.remotePdfUrl,
          copyrightStatus: book.copyrightStatus || 'Public Domain PDF',
          copyrightScope: book.copyrightScope || '',
          licenceNotice: book.licenceInfo || '',
          chapters: [{ title: `${book.title} (PDF Volume)`, paragraphs: ['Loading verified multi-page PDF canvas...'] }],
          externalLinks: buildLegalLinks(book)
        };
        sessionBookTextCache.set(book.id, pdfPayload);
        return pdfPayload;
      }

      if (book.standardEbooksRepo) {
        const seResult = await fetchFromStandardEbooksGitHub(book.standardEbooksRepo, book.title);
        if (seResult && verifyFullTextChapters(seResult.chapters)) {
          book.verifiedRemoteContent = true;
          book.fullTextAvailable = true;
          book.availabilityStatus = 'full_text';
          book.availabilityLabel = 'Full Book Available';
          const resPayload = {
            isFullText: true,
            sourceLabel: seResult.sourceLabel,
            sourceUrl: seResult.sourceUrl,
            copyrightStatus: 'CC0 Public Domain (Standard Ebooks)',
            copyrightScope: book.copyrightScope || '',
            licenceNotice: book.licenceInfo || '',
            chapters: seResult.chapters,
            externalLinks: buildLegalLinks(book)
          };
          sessionBookTextCache.set(book.id, resPayload);
          return resPayload;
        }
      }

      const preferArchiveFirst = Boolean(book.archive_id || (book.gutenberg_id && !book.wikisource_title));
      const tryWikisource = async () => {
        const wsResult = await fetchFromWikisource(book);
        if (wsResult && verifyFullTextChapters(wsResult.chapters)) {
          book.verifiedRemoteContent = true;
          book.fullTextAvailable = true;
          book.availabilityStatus = 'full_text';
          book.availabilityLabel = 'Full Book Available';
          const resPayload = {
            isFullText: true,
            sourceLabel: wsResult.sourceLabel,
            sourceUrl: wsResult.sourceUrl,
            copyrightStatus: book.copyrightStatus || 'Public Domain',
            copyrightScope: book.copyrightScope || '',
            licenceNotice: book.licenceInfo || '',
            chapters: wsResult.chapters,
            externalLinks: buildLegalLinks(book)
          };
          sessionBookTextCache.set(book.id, resPayload);
          return resPayload;
        }
        return null;
      };
      const tryArchive = async (budgetSignal) => {
        const iaResult = await withFullTextSlot(() => fetchFromInternetArchive(book.archive_id, book.title, book.author, book.gutenberg_id || book.gutenbergId || null, budgetSignal));
        if (iaResult && verifyFullTextChapters(iaResult.chapters)) {
          book.verifiedRemoteContent = true;
          book.fullTextAvailable = true;
          book.availabilityStatus = 'full_text';
          book.availabilityLabel = 'Full Book Available';
          const resPayload = {
            isFullText: true,
            sourceLabel: iaResult.sourceLabel,
            sourceUrl: iaResult.sourceUrl,
            copyrightStatus: book.copyrightStatus || 'Public Domain',
            copyrightScope: book.copyrightScope || '',
            licenceNotice: book.licenceInfo || '',
            chapters: iaResult.chapters,
            externalLinks: buildLegalLinks(book)
          };
          sessionBookTextCache.set(book.id, resPayload);
          return resPayload;
        }
        return null;
      };

      const withBudget = (fn, ms) => {
        const ctrl = new AbortController();
        let timer = null;
        return Promise.race([
          Promise.resolve().then(() => fn(ctrl.signal)),
          new Promise((resolve) => {
            timer = setTimeout(() => {
              try { ctrl.abort(); } catch (_) {}
              resolve(null);
            }, ms);
          })
        ]).finally(() => {
          if (timer) clearTimeout(timer);
        });
      };
      const iaOpen = isCircuitOpen('Internet Archive');
      const primaryFn = (preferArchiveFirst && !iaOpen) ? tryArchive : tryWikisource;
      const fallbackFn = (preferArchiveFirst && !iaOpen) ? tryWikisource : tryArchive;
      const firstPayload = await withBudget(primaryFn, 11500);
      if (firstPayload) return firstPayload;
      const fallbackPayload = await withBudget(fallbackFn, 7500);
      if (fallbackPayload) return fallbackPayload;
    }

    const previewParas = [];
    if (book.description || book.summary) previewParas.push(book.description || book.summary);
    if (book.excerpt) previewParas.push(book.excerpt);
    if (previewParas.length === 0) {
      previewParas.push(`"${book.title}" by ${book.author}. Use the verified partner library links below to borrow or view this edition.`);
    }

    return {
      isFullText: false,
      sourceLabel: book.availabilityStatus === 'externally_borrowable' ? 'Externally Borrowable · Preview Mode' : 'Preview Mode',
      copyrightStatus: book.copyrightStatus || 'Copyrighted',
      licenceNotice: book.licenceInfo || 'Copyrighted Edition — Authorised Preview / External Borrow Only',
      chapters: [{ title: 'Edition Overview & Opening Preview', paragraphs: previewParas }],
      externalLinks: buildLegalLinks(book)
    };
  }

  async function downloadBookOffline(book, onProgress, abortSignal) {
    if (!book || (!book.public_domain && !book.isCustom)) {
      return { ok: false, reason: 'restricted', message: 'Offline caching is only permitted for public-domain or personal imported books.' };
    }

    let payload = null;
    if (book.chapters && book.chapters.length > 0) {
      payload = { title: book.title, sourceLabel: book.source || 'Personal Library', licenceNotice: book.licenceInfo, chapters: book.chapters };
    } else {
      payload = await fetchBundledFullText(book, onProgress, abortSignal);
      if (!payload) {
        if (typeof onProgress === 'function') onProgress({ loadedBytes: 0, totalBytes: 0, percent: 35 });
        if (book.standardEbooksRepo) {
          const se = await fetchFromStandardEbooksGitHub(book.standardEbooksRepo, book.title);
          if (se && se.chapters.length > 0) {
            for (let i = 0; i < se.chapters.length; i++) {
              if (abortSignal && abortSignal.aborted) throw new DOMException('Aborted', 'AbortError');
              if (!se.chapters[i].paragraphs) await ensureChapterLoaded(se.chapters[i]);
              if (typeof onProgress === 'function') {
                onProgress({ loadedBytes: i + 1, totalBytes: se.chapters.length, percent: Math.round(((i + 1) / se.chapters.length) * 95) });
              }
            }
            payload = { title: book.title, sourceLabel: se.sourceLabel, sourceUrl: se.sourceUrl, copyrightStatus: 'CC0 Public Domain', licenceNotice: book.licenceInfo, chapters: se.chapters };
          }
        }
        if (!payload && (book.archive_id || book.gutenberg_id)) {
          const ia = await fetchFromInternetArchive(book.archive_id, book.title, book.author, book.gutenberg_id || book.gutenbergId || null);
          if (ia && ia.chapters.length > 0) payload = { title: book.title, ...ia };
        }
        if (!payload) {
          const ws = await fetchFromWikisource(book);
          if (ws && ws.chapters.length > 0) {
            for (let i = 0; i < ws.chapters.length; i++) {
              if (abortSignal && abortSignal.aborted) throw new DOMException('Aborted', 'AbortError');
              if (!ws.chapters[i].paragraphs && ws.chapters[i].wikisourcePage) {
                const paras = await fetchWikisourceSubpage(ws.chapters[i].wikisourcePage, ws.chapters[i].wikisourceLang || 'en');
                ws.chapters[i].paragraphs = paras && paras.length > 0 ? paras : [''];
              }
              if (typeof onProgress === 'function') {
                onProgress({ loadedBytes: i + 1, totalBytes: ws.chapters.length, percent: Math.round(((i + 1) / ws.chapters.length) * 95) });
              }
            }
            payload = {
              title: book.title,
              sourceLabel: ws.sourceLabel,
              sourceUrl: ws.sourceUrl,
              copyrightStatus: 'Public Domain',
              licenceNotice: book.licenceInfo,
              chapters: ws.chapters
            };
          }
        }
      }
    }

    if (!payload || !payload.chapters || payload.chapters.length === 0) {
      return { ok: false, reason: 'unavailable', message: 'Full text could not be retrieved for offline storage.' };
    }

    if (typeof onProgress === 'function') onProgress({ loadedBytes: 1, totalBytes: 1, percent: 100 });
    const saveRes = await global.HelixStorage.saveBookText(book.id, {
      title: book.title,
      author: book.author,
      sourceLabel: payload.sourceLabel,
      sourceUrl: payload.sourceUrl || '',
      copyrightStatus: payload.copyrightStatus || book.copyrightStatus,
      copyrightScope: payload.copyrightScope || book.copyrightScope,
      licenceNotice: payload.licenceNotice || book.licenceInfo,
      translator: payload.translator || book.translator || '',
      chapters: payload.chapters
    });

    if (!saveRes || !saveRes.ok) {
      return {
        ok: false,
        reason: 'quota_exceeded',
        message: 'Offline storage limit reached. Delete an offline book in Settings or Library to free space.'
      };
    }
    return { ok: true, byteLength: saveRes.byteLength, chapterCount: payload.chapters.length };
  }

  async function ensureChapterLoaded(chapter) {
    if (!chapter) return chapter;
    if (Array.isArray(chapter.paragraphs) && chapter.paragraphs.length > 0) return chapter;
    if (chapter.seRepoName && chapter.seRawPath) {
      const loaded = await fetchStandardEbooksXhtmlChapter(chapter.seRepoName, chapter.seRawPath, chapter.title);
      if (loaded) {
        chapter.paragraphs = loaded.paragraphs;
        if (loaded.html) chapter.html = loaded.html;
        return chapter;
      }
    }
    if (chapter.wikisourcePage) {
      const paras = await fetchWikisourceSubpage(chapter.wikisourcePage, chapter.wikisourceLang || 'en');
      chapter.paragraphs = paras && paras.length > 0 ? paras : ['Unable to load this chapter from Wikisource.'];
    } else {
      chapter.paragraphs = ['No chapter text available.'];
    }
    return chapter;
  }

  async function downloadLegalBook(book) {
    if (!book || (!book.public_domain && !book.isCustom)) {
      return { ok: false, message: 'Download is only permitted for public-domain or personal imported books.' };
    }
    if (book.chapters && book.chapters.length > 0) {
      triggerTextDownload(book.title, book.author, book.chapters);
      return { ok: true, method: 'local-txt' };
    }
    const cached = await global.HelixStorage.getBookText(book.id);
    if (cached && cached.chapters && cached.chapters.length > 0) {
      triggerTextDownload(book.title, book.author, cached.chapters);
      return { ok: true, method: 'cached-txt' };
    }
    if (book.gutenberg_id) {
      window.open(`https://www.gutenberg.org/ebooks/${book.gutenberg_id}.epub.noimages`, '_blank', 'noopener,noreferrer');
      return { ok: true, method: 'gutenberg-epub' };
    }
    const payload = await fetchLegalFullText(book);
    if (payload && payload.isFullText && payload.chapters.length > 0) {
      triggerTextDownload(book.title, book.author, payload.chapters);
      return { ok: true, method: 'fetched-txt' };
    }
    return { ok: false, message: 'Open the book in the reader or use the external source link to download.' };
  }

  function triggerTextDownload(title, author, chapters) {
    const lines = [`${title}`, `by ${author}`, 'Exported from Helix Reader (Public Domain / Personal Library)', '='.repeat(50), ''];
    for (const ch of chapters) {
      if (!Array.isArray(ch.paragraphs)) continue;
      lines.push(ch.title, '-'.repeat(Math.min(40, ch.title.length)), '');
      lines.push(...ch.paragraphs.map((p) => p + '\n'));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(title || 'book').replace(/[^a-z0-9]+/gi, '_').toLowerCase()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function lookupDictionaryWord(rawWord) {
    const clean = String(rawWord || '').trim().toLowerCase().replace(/[^a-z0-9\s-]/g, '');
    if (!clean) return null;
    try {
      const { res } = await trackedFetch('Dictionary API', `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`);
      if (res.ok) {
        const data = await res.json();
        const entry = data && data[0];
        if (entry) {
          const phonetic = entry.phonetic || (entry.phonetics || []).map((p) => p.text).find(Boolean) || '';
          const audioUrl = (entry.phonetics || []).map((p) => p.audio).find(Boolean) || '';
          const meanings = [];
          for (const m of entry.meanings || []) {
            for (const d of (m.definitions || []).slice(0, 2)) {
              meanings.push({ pos: m.partOfSpeech || 'noun', def: d.definition, example: d.example || '' });
            }
          }
          if (meanings.length > 0) {
            return { word: entry.word || rawWord, phonetic, audioUrl: sanitizeUrl(audioUrl), meanings, primaryDef: meanings[0].def };
          }
        }
      }
    } catch (_) {}

    try {
      const { res: dmRes } = await trackedFetch('Datamuse API', `https://api.datamuse.com/words?sp=${encodeURIComponent(clean)}&md=d&max=1`);
      if (dmRes.ok) {
        const dmData = await dmRes.json();
        if (dmData && dmData[0] && dmData[0].defs) {
          const posMap = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb' };
          const meanings = dmData[0].defs.map((d) => {
            const [pos, def] = d.split('\t');
            return { pos: posMap[pos] || pos || 'definition', def: (def || d).trim(), example: '' };
          });
          return { word: dmData[0].word || rawWord, phonetic: '', audioUrl: '', meanings, primaryDef: meanings[0].def };
        }
      }
    } catch (_) {}
    return null;
  }

  async function fetchWikipediaSummary(titleQuery) {
    const clean = String(titleQuery || '').trim().replace(/\s+/g, '_');
    if (!clean) return null;
    try {
      const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(clean)}`);
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || data.type === 'disambiguation' || !data.extract) return null;
      return {
        title: data.title,
        description: data.description || '',
        extract: data.extract,
        thumbnail: data.thumbnail && data.thumbnail.source ? sanitizeUrl(data.thumbnail.source) : ''
      };
    } catch (_) {
      return null;
    }
  }

  async function runProviderConnectivityChecks() {
    const targets = [
      { provider: 'Open Library', url: 'https://openlibrary.org/search.json?q=classic&limit=1' },
      { provider: 'Internet Archive', url: 'https://archive.org/advancedsearch.php?q=title:(classic)+AND+mediatype:(texts)&fl[]=identifier&rows=1&output=json' },
      { provider: 'Gutendex', url: 'https://gutendex.com/books/?search=pride' },
      { provider: 'Google Books', url: 'https://www.googleapis.com/books/v1/volumes?q=odyssey&maxResults=1' },
      { provider: 'Apple Books', url: 'https://itunes.apple.com/search?term=classic&media=ebook&limit=1' },
      { provider: 'Wikisource', url: 'https://en.wikisource.org/w/api.php?action=query&meta=siteinfo&format=json&origin=*' },
      { provider: 'OpenAlex', url: 'https://api.openalex.org/works?search=philosophy&filter=type:book,is_oa:true&per-page=1' },
      { provider: 'Crossref', url: 'https://api.crossref.org/works?query=ethics&filter=type:book&rows=1' },
      { provider: 'DOAB', url: 'https://directory.doabooks.org/rest/search?query=philosophy&limit=1' },
      { provider: 'Standard Ebooks', url: 'https://standardebooks.org/opds/all?query=austen' }
    ];
    const results = [];
    await Promise.allSettled(targets.map(async (tgt) => {
      const t = withTimeoutSignal(null, 4500);
      try {
        const { res, latencyMs } = await trackedFetch(tgt.provider, tgt.url, { signal: t.signal, bypassCircuit: true });
        results.push({ provider: tgt.provider, ok: res.ok, status: res.status, latencyMs });
      } catch (err) {
        results.push({ provider: tgt.provider, ok: false, error: (err && err.message) || 'Unavailable', latencyMs: 0 });
      } finally {
        t.cleanup();
      }
    }));
    const healthyCount = results.filter((r) => r.ok).length;
    getTelemetry()?.emit(healthyCount >= 4 ? 'SUCCESS' : 'WARNING', 'Diagnostics', 'API_PROBE', `Connectivity probe: ${healthyCount}/${results.length} providers reachable.`);
    return results;
  }

  function findMatchingLocalCompleteBook(book, localCatalog = []) {
    if (!book || !Array.isArray(localCatalog) || !localCatalog.length) return null;
    if (book.resolvedLocalBookId) {
      const exactId = localCatalog.find((m) => m.id === book.resolvedLocalBookId && (m.verifiedComplete || m.bundledChapters));
      if (exactId) return exactId;
    }
    const normIsbn = String(book.isbn || '').replace(/[^0-9Xx]/g, '').toLowerCase();
    const normTitle = String(book.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const normAuthor = String(book.author || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    return localCatalog.find((m) => {
      if (!(m.verifiedComplete || m.bundledChapters)) return false;
      const mIsbn = String(m.isbn || '').replace(/[^0-9Xx]/g, '').toLowerCase();
      if (normIsbn && mIsbn && normIsbn === mIsbn) return true;
      const mTitle = String(m.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      const mAuthor = String(m.author || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      return Boolean(normTitle && mTitle && normTitle === mTitle && (!normAuthor || !mAuthor || normAuthor.includes(mAuthor) || mAuthor.includes(normAuthor)));
    }) || null;
  }

  /**
   * Universal Book Access Resolver:
   * Evaluates offline storage, verified bundled complete texts, live Wikisource / Internet Archive,
   * Open Access URLs, controlled lending, previews, and purchase records without circumventing DRM.
   */
  async function resolveUniversalAccess(book, localCatalog = []) {
    if (!book) return { status: 'unavailable', label: 'Metadata Only', canReadInApp: false, source: 'Catalog' };
    if (book.isCustom || (Array.isArray(book.chapters) && book.chapters.length > 0)) {
      return { status: 'imported', label: 'Personal Import', canReadInApp: true, source: 'Local IndexedDB' };
    }
    try {
      const cached = await global.HelixStorage.getBookText(book.id);
      if (cached && Array.isArray(cached.chapters) && cached.chapters.length > 0) {
        return { status: 'full_text', label: 'Complete Book Available', canReadInApp: true, source: 'Offline IndexedDB Cache' };
      }
    } catch (_) {}

    const localMatch = findMatchingLocalCompleteBook(book, localCatalog);
    if (localMatch) {
      book.resolvedLocalBookId = localMatch.id;
      return {
        status: 'full_text',
        label: 'Complete Book Available',
        canReadInApp: true,
        resolvedLocalBookId: localMatch.id,
        source: 'Verified Bundled Edition'
      };
    }

    const isLikelyPd = Boolean(book.public_domain || book.gutenberg_id || book.wikisource_title || (book.year && Number(book.year) < 1928));
    if (isLikelyPd) {
      try {
        const ws = await resolveWikisourceTitle(book);
        if (ws && ws.title) {
          book.wikisource_title = ws.title;
          book.wikisourceLang = ws.lang;
          book.public_domain = true;
          book.availabilityStatus = 'full_text';
          book.fullTextAvailable = true;
          return { status: 'full_text', label: 'Public Domain', canReadInApp: true, source: `Wikisource (${ws.lang})` };
        }
      } catch (_) {}
      if (book.archive_id) {
        try {
          const chk = await inspectInternetArchiveTextFile(book.archive_id);
          if (chk.allowed) {
            book.public_domain = true;
            book.verifiedRemoteContent = true;
            book.availabilityStatus = 'full_text';
            book.fullTextAvailable = true;
            return { status: 'full_text', label: 'Full Book Available', canReadInApp: true, source: 'Internet Archive Verified Text' };
          }
          return { status: 'externally_borrowable', label: 'Borrow Available', canReadInApp: false, externalUrl: `https://archive.org/details/${encodeURIComponent(book.archive_id)}`, source: 'Internet Archive Lending' };
        } catch (_) {}
        return { status: 'public_domain', label: 'Public Domain', canReadInApp: true, source: 'Internet Archive' };
      }
      if (book.gutenberg_id || book.verifiedComplete || book.standardEbooksRepo || book.remotePdfUrl) {
        return { status: 'full_text', label: 'Public Domain', canReadInApp: true, source: book.contentSource || 'Public Domain' };
      }
    }

    if (book.isbn && !book.openAccessUrl) {
      const ht = await lookupHathiTrustBrief(book);
      if (ht && ht.itemUrl) {
        book.hathiTrustUrl = ht.itemUrl;
        if (ht.fullView) {
          book.openAccessUrl = ht.itemUrl;
          return { status: 'open_access', label: 'Open Access', canReadInApp: false, externalUrl: ht.itemUrl, source: 'HathiTrust Public Domain Scan' };
        }
      }
    }

    if (book.openAccessUrl) {
      return { status: 'open_access', label: 'Open Access', canReadInApp: false, externalUrl: book.openAccessUrl, source: book.contentSource || 'Open Access' };
    }
    if (book.archive_id) {
      return { status: 'externally_borrowable', label: 'Borrowable', canReadInApp: false, externalUrl: `https://archive.org/details/${encodeURIComponent(book.archive_id)}`, source: 'Internet Archive Lending' };
    }
    if (book.googleInfoUrl || book.previewLink || book.excerpt) {
      return { status: 'preview_only', label: 'Authorized Preview', canReadInApp: false, externalUrl: book.googleInfoUrl || book.previewLink || '', source: book.contentSource || 'Google Books' };
    }
    if (book.purchaseUrl) {
      return { status: 'purchase_available', label: 'Purchase Available', canReadInApp: false, externalUrl: book.purchaseUrl, source: book.contentSource || 'Storefront' };
    }
    return { status: 'unavailable', label: 'Metadata Only', canReadInApp: false, externalUrl: book.doiUrl || book.ol_work_url || '', source: book.contentSource || 'Bibliographic Record' };
  }

  global.HelixAPI = {
    resolveCoverUrl,
    onCoverLoad,
    onCoverError,
    searchGlobalCatalog,
    prefetchCatalogPage,
    preloadBookCovers,
    fetchSearchSuggestions,
    suggestSpellCorrection,
    parseSearchQuery,
    getLastProviderStats,
    getLastSearchHasMore,
    resetProviderHealth,
    computeFuzzyScore,
    normalizeIsbnQuery,
    checkRateLimit,
    runProviderConnectivityChecks,
    parseChaptersFromPlainText,
    verifyFullTextChapters,
    fetchLegalFullText,
    resolveUniversalAccess,
    downloadBookOffline,
    ensureChapterLoaded,
    buildLegalLinks,
    downloadLegalBook,
    lookupDictionaryWord,
    fetchWikipediaSummary
  };
})(window);
