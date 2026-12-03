/* ==========================================================================
   Helix Reader — Validated Metadata Search & Legal Full-Text Pipeline
   Integrates Open Library, Gutendex (Project Gutenberg), Google Books
   (strict attribution, no exposed keys), and Wikisource (CORS origin=*).
   ========================================================================== */
(function (global) {
  'use strict';

  const { sanitizeUrl } = global.HelixSecurity;

  const remoteSearchCache = new Map();
  const sessionBookTextCache = new Map();
  let lastProviderStats = {};
  const providerWindows = new Map();

  const PROVIDER_RATE_LIMITS = {
    'Open Library': { max: 55, windowMs: 300000 },
    'Google Books': { max: 40, windowMs: 60000 },
    'Gutendex': { max: 30, windowMs: 60000 },
    'Wikisource': { max: 45, windowMs: 60000 },
    'DOAB': { max: 25, windowMs: 60000 },
    'Standard Ebooks': { max: 20, windowMs: 60000 }
  };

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

  function normalizeIsbnQuery(raw) {
    const stripped = String(raw || '').replace(/[-\s]/g, '');
    return /^(\d{9}[\dXx]|\d{13})$/.test(stripped) ? stripped.toUpperCase() : '';
  }

  function langNameToIso(lang) {
    const map = {
      english: { ol: 'eng', bcp: 'en' },
      french: { ol: 'fre', bcp: 'fr' },
      spanish: { ol: 'spa', bcp: 'es' },
      german: { ol: 'ger', bcp: 'de' },
      italian: { ol: 'ita', bcp: 'it' },
      portuguese: { ol: 'por', bcp: 'pt' },
      russian: { ol: 'rus', bcp: 'ru' },
      arabic: { ol: 'ara', bcp: 'ar' },
      latin: { ol: 'lat', bcp: 'la' },
      greek: { ol: 'gre', bcp: 'el' },
      chinese: { ol: 'chi', bcp: 'zh' },
      japanese: { ol: 'jpn', bcp: 'ja' },
      hindi: { ol: 'hin', bcp: 'hi' }
    };
    const key = String(lang || '').trim().toLowerCase();
    return map[key] || null;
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
      fetchedAt: new Date().toISOString()
    };
  }

  function getLastProviderStats() {
    return { ...lastProviderStats };
  }

  async function trackedFetch(provider, url, options = {}) {
    if (isSimulatedOffline()) {
      recordProviderCall(provider, { ok: false, latencyMs: 0, error: 'Simulated offline mode' });
      throw new Error('Offline simulation mode active');
    }
    if (!checkRateLimit(provider)) {
      recordProviderCall(provider, { ok: false, latencyMs: 0, error: 'Client rate limit reached (cooldown)' });
      throw new Error(`Client rate-limit guard active for ${provider}`);
    }
    const start = performance.now();
    try {
      const res = await fetch(url, options);
      const latencyMs = Math.round(performance.now() - start);
      const rateLimitInfo = res.headers ? (res.headers.get('x-ratelimit-remaining') || res.headers.get('retry-after') || '') : '';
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

    if (imgEl.dataset.resolvedOnce === 'true') {
      imgEl.onerror = null;
      imgEl.src = global.HelixSecurity.getFallbackCoverSvg(bookStub.title, bookStub.author, bookStub.genre);
      imgEl.classList.add('loaded');
      return;
    }
    imgEl.dataset.resolvedOnce = 'true';

    if (global.HelixCoverResolver) {
      global.HelixCoverResolver.resolveBookCoverAsync(bookStub, imgEl.dataset.size || 'M').then((desc) => {
        imgEl.src = desc.url;
        imgEl.classList.add('loaded');
      });
    } else {
      imgEl.onerror = null;
      imgEl.src = global.HelixSecurity.getFallbackCoverSvg(bookStub.title, bookStub.author, bookStub.genre);
      imgEl.classList.add('loaded');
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

  function computeFuzzyScore(book, rawQuery) {
    const q = String(rawQuery || '').toLowerCase().trim();
    if (!q) return 0;
    const title = (book.title || '').toLowerCase();
    const author = (book.author || '').toLowerCase();
    const isbn = (book.isbn || '').toLowerCase();
    const publisher = (book.publisher || '').toLowerCase();
    const keywords = Array.isArray(book.keywords) ? book.keywords.join(' ').toLowerCase() : '';
    let score = 0;

    if (isbn && (isbn === q || isbn.includes(q))) score += 140;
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

  async function searchGutendex(query, signal, page = 1, options = {}) {
    const t = withTimeoutSignal(signal, 4800);
    try {
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      const langParam = iso ? `&languages=${iso.bcp}` : '';
      const url = `https://gutendex.com/books/?search=${encodeURIComponent(query)}${langParam}&page=${Math.max(1, page)}`;
      const { res, latencyMs } = await trackedFetch('Gutendex', url, { signal: t.signal });
      if (!res.ok) return [];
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
      recordProviderSearchStats('Gutendex', { totalFound: data.count || mapped.length, returnedCount: mapped.length, latencyMs, ok: true });
      return mapped;
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchOpenLibrary(query, signal, page = 1, options = {}) {
    const t = withTimeoutSignal(signal, 5500);
    try {
      const isbn = normalizeIsbnQuery(query);
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      const baseParam = isbn ? `isbn=${encodeURIComponent(isbn)}` : `q=${encodeURIComponent(query)}${iso ? `&language=${iso.ol}` : ''}`;
      const url = `https://openlibrary.org/search.json?${baseParam}&page=${Math.max(1, page)}&limit=14&fields=key,title,author_name,publisher,first_publish_year,cover_i,isbn,edition_key,subject,ia,public_scan_b,number_of_pages_median,language`;
      const { res, latencyMs } = await trackedFetch('Open Library', url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      const mapped = (data.docs || [])
        .map((doc, idx) => {
          const author = (doc.author_name && doc.author_name[0]) || 'Unknown Author';
          const publisher = (doc.publisher && doc.publisher[0]) || '';
          const isbn = (doc.isbn && doc.isbn[0]) || '';
          const olid = (doc.edition_key && doc.edition_key[0]) || (doc.key || '').split('/').pop();
          const iaId = Array.isArray(doc.ia) && doc.ia.length ? doc.ia[0] : '';
          const subject = (doc.subject && doc.subject[0]) || 'Fiction';
          const genre = global.HelixCatalog.mapToCanonicalGenre(subject, doc.title);
          const workKey = doc.key || `/works/OL${idx}`;
          const isPd = Boolean(doc.public_scan_b && doc.first_publish_year && doc.first_publish_year < 1928);
          const availStatus = isPd && iaId ? 'full_text' : (iaId ? 'externally_borrowable' : 'preview_only');

          return global.HelixCatalog.normalizeBook({
            id: `ol-${workKey.replace(/[^a-zA-Z0-9_-]/g, '')}`,
            title: doc.title,
            author,
            publisher,
            genre,
            year: doc.first_publish_year || 1950,
            language: (doc.language && doc.language[0]) ? doc.language[0].toUpperCase() : 'English',
            pages: doc.number_of_pages_median || 240,
            isbn,
            olid,
            editionId: olid,
            coverId: doc.cover_i || null,
            ol_work_url: `https://openlibrary.org${workKey}`,
            archive_id: iaId,
            public_domain: isPd,
            availabilityStatus: availStatus,
            availableFormats: iaId ? ['Open Library Borrow', 'Archive Scan'] : ['Catalog Preview'],
            coverSource: doc.cover_i ? 'Open Library' : 'Typography Fallback',
            contentSource: iaId ? 'Open Library / Internet Archive' : 'Open Library',
            description: `Cataloged in Open Library (${doc.first_publish_year || 'Classic edition'})${publisher ? ` · ${publisher}` : ''}. ${(doc.subject || []).slice(0, 3).join(', ')}.`,
            keywords: (doc.subject || []).slice(0, 4)
          });
        })
        .filter(validateRemoteRecord);
      recordProviderSearchStats('Open Library', { totalFound: data.numFound || mapped.length, returnedCount: mapped.length, latencyMs, ok: true });
      return mapped;
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchGoogleBooksMetadata(query, signal, page = 1, options = {}) {
    const t = withTimeoutSignal(signal, 4800);
    try {
      const startIndex = Math.max(0, (Math.max(1, page) - 1) * 8);
      const isbn = normalizeIsbnQuery(query);
      const iso = options.language && options.language !== 'All' ? langNameToIso(options.language) : null;
      const qExpr = isbn ? `isbn:${isbn}` : query;
      const langParam = iso ? `&langRestrict=${iso.bcp}` : '';
      const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(qExpr)}${langParam}&startIndex=${startIndex}&maxResults=8&fields=totalItems,items(id,saleInfo(buyLink,saleability),accessInfo(viewability),volumeInfo(title,authors,publisher,categories,publishedDate,language,pageCount,description,industryIdentifiers,infoLink,imageLinks))`;
      const { res, latencyMs } = await trackedFetch('Google Books', url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      const mapped = (data.items || [])
        .map((item) => {
          const info = item.volumeInfo || {};
          const ids = info.industryIdentifiers || [];
          const isbn13 = ids.find((x) => x.type === 'ISBN_13')?.identifier || ids[0]?.identifier || '';
          const rawThumb = info.imageLinks ? (info.imageLinks.thumbnail || info.imageLinks.smallThumbnail || '').replace('http:', 'https:') : '';
          const pubYear = info.publishedDate ? parseInt(info.publishedDate.slice(0, 4), 10) : 2000;
          const genre = global.HelixCatalog.mapToCanonicalGenre((info.categories && info.categories[0]) || 'Fiction', info.title);
          const buyUrl = item.saleInfo && item.saleInfo.buyLink ? sanitizeUrl(item.saleInfo.buyLink) : '';
          const viewability = (item.accessInfo && item.accessInfo.viewability) || '';
          const availStatus = viewability === 'NO_PAGES' && buyUrl ? 'purchase_available' : 'preview_only';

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
            googleInfoUrl: sanitizeUrl(info.infoLink || `https://books.google.com/books?id=${item.id}`),
            purchaseUrl: buyUrl,
            coverUrl: sanitizeUrl(rawThumb),
            coverSource: rawThumb ? 'Google Books' : 'Typography Fallback',
            coverAttribution: rawThumb ? 'Metadata & Cover via Google Books' : '',
            public_domain: false,
            availabilityStatus: availStatus,
            availableFormats: buyUrl ? ['Google Books Preview', 'Purchase Edition'] : ['Google Books Preview'],
            contentSource: 'Google Books',
            description: String(info.description || '').replace(/<[^>]*>/g, '') || `Google Books volume record (${item.id}).`,
            keywords: (info.categories || []).slice(0, 4)
          });
        })
        .filter(validateRemoteRecord);
      recordProviderSearchStats('Google Books', { totalFound: data.totalItems || mapped.length, returnedCount: mapped.length, latencyMs, ok: true });
      return mapped;
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchWikisourceBooks(query, signal, page = 1) {
    const t = withTimeoutSignal(signal, 3800);
    try {
      const sroffset = Math.max(0, (Math.max(1, page) - 1) * 6);
      const url = `https://en.wikisource.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=6&sroffset=${sroffset}&format=json&origin=*`;
      const { res, latencyMs } = await trackedFetch('Wikisource', url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      const mapped = ((data.query && data.query.search) || [])
        .filter((h) => !h.title.includes('/') && !h.title.startsWith('Author:'))
        .map((h, idx) =>
          global.HelixCatalog.normalizeBook({
            id: `ws-${h.pageid || idx}`,
            title: h.title,
            author: 'Wikisource Public Domain',
            publisher: 'Wikisource',
            genre: 'World Literature',
            year: 1900,
            language: 'English',
            pages: 220,
            wikisource_title: h.title.replace(/ /g, '_'),
            public_domain: true,
            availabilityStatus: 'full_text',
            availableFormats: ['In-App Reader'],
            contentSource: 'Wikisource',
            description: (h.snippet || '').replace(/<[^>]*>/g, '') || `Public-domain full-text edition on Wikisource: ${h.title}.`
          })
        )
        .filter(validateRemoteRecord);
      const totalHits = (data.query && data.query.searchinfo && data.query.searchinfo.totalhits) || mapped.length;
      recordProviderSearchStats('Wikisource', { totalFound: totalHits, returnedCount: mapped.length, latencyMs, ok: true });
      return mapped;
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchDoabBooks(query, signal) {
    const t = withTimeoutSignal(signal, 4500);
    try {
      const url = `https://directory.doabooks.org/rest/search?query=${encodeURIComponent(query)}&expand=metadata`;
      const { res, latencyMs } = await trackedFetch('DOAB', url, { signal: t.signal });
      if (!res.ok) return [];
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
            genre: 'Academia',
            year: !isNaN(yearRaw) ? yearRaw : 2020,
            language: 'English',
            pages: 280,
            isbn: findMeta('oapen.identifier.isbn') || '',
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
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchStandardEbooks(query, signal) {
    const t = withTimeoutSignal(signal, 4200);
    try {
      const url = `https://standardebooks.org/opds/all?query=${encodeURIComponent(query)}`;
      const { res, latencyMs } = await trackedFetch('Standard Ebooks', url, { signal: t.signal });
      if (!res.ok) return [];
      const xmlText = await res.text();
      const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
      const entries = Array.from(doc.querySelectorAll('entry')).slice(0, 6);
      const mapped = entries.map((ent, idx) => {
        const title = ent.querySelector('title')?.textContent?.trim() || '';
        const author = ent.querySelector('author > name')?.textContent?.trim() || 'Standard Ebooks Contributor';
        const link = ent.querySelector('link[rel="alternate"]')?.getAttribute('href') || ent.querySelector('id')?.textContent?.trim() || '';
        const coverHref = ent.querySelector('link[rel*="image"]')?.getAttribute('href') || '';
        const summary = ent.querySelector('summary, content')?.textContent?.trim() || 'Public-domain formatted edition from Standard Ebooks.';
        const fullUrl = link.startsWith('http') ? link : `https://standardebooks.org${link}`;
        const fullCover = coverHref ? (coverHref.startsWith('http') ? coverHref : `https://standardebooks.org${coverHref}`) : '';
        return global.HelixCatalog.normalizeBook({
          id: `se-${idx}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '')}`,
          title,
          author,
          publisher: 'Standard Ebooks',
          genre: 'Fiction',
          year: 1900,
          language: 'English',
          pages: 250,
          editionId: `SE-${idx + 1}`,
          ol_work_url: sanitizeUrl(fullUrl),
          coverUrl: sanitizeUrl(fullCover),
          coverSource: fullCover ? 'Standard Ebooks' : 'Typography Fallback',
          public_domain: true,
          availabilityStatus: 'open_access',
          availableFormats: ['Standard Ebooks EPUB / Web'],
          contentSource: 'Standard Ebooks',
          copyrightStatus: 'CC0 / Public Domain Edition',
          description: summary
        });
      }).filter(validateRemoteRecord);
      recordProviderSearchStats('Standard Ebooks', { totalFound: entries.length, returnedCount: mapped.length, latencyMs, ok: true });
      return mapped;
    } catch (_) {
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
      ol_work_url: b.ol_work_url || ''
    };
  }

  async function searchGlobalCatalog(query, signal, onPartial, options = {}) {
    const cleanQ = String(query || '').trim();
    if (!cleanQ) return [];
    const page = Math.max(1, Number(options.page || 1));
    const providerFilter = String(options.provider || 'all').toLowerCase();
    const langOpt = String(options.language || 'All');
    const cacheKey = `${cleanQ.toLowerCase()}::p${page}::${providerFilter}::${langOpt.toLowerCase()}`;

    if (remoteSearchCache.has(cacheKey)) {
      const cached = remoteSearchCache.get(cacheKey);
      const tel = getTelemetry();
      if (tel) {
        tel.recordSearchExecution(Object.keys(lastProviderStats).length || 4, cached.length, cleanQ.split(/\s+/).length, 1);
      }
      if (typeof onPartial === 'function') onPartial(cached);
      return cached;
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
          // Promote cover/ISBN/publisher metadata or higher full-text availability if primary lacked it
          if (!existing.coverUrl && b.coverUrl) {
            existing.coverUrl = b.coverUrl;
            existing.coverSource = b.coverSource;
          }
          if (!existing.isbn && b.isbn) existing.isbn = b.isbn;
          if (!existing.publisher && b.publisher) existing.publisher = b.publisher;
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
        b._searchScore = computeFuzzyScore(b, cleanQ);
        combined.push(b);
        added = true;
      }
      if (added) {
        combined.sort((a, b) => (b._searchScore || 0) - (a._searchScore || 0));
        if (typeof onPartial === 'function') onPartial([...combined]);
      }
    };

    const tasks = [];
    const wantAll = providerFilter === 'all';
    const providerOpts = { language: langOpt };
    if (wantAll || providerFilter.includes('wikisource')) tasks.push(searchWikisourceBooks(cleanQ, signal, page).then(mergeAndNotify));
    if (wantAll || providerFilter.includes('open library')) tasks.push(searchOpenLibrary(cleanQ, signal, page, providerOpts).then(mergeAndNotify));
    if (wantAll || providerFilter.includes('gutenberg') || providerFilter.includes('gutendex')) tasks.push(searchGutendex(cleanQ, signal, page, providerOpts).then(mergeAndNotify));
    if (wantAll || providerFilter.includes('google')) tasks.push(searchGoogleBooksMetadata(cleanQ, signal, page, providerOpts).then(mergeAndNotify));
    const expEnabled = getTelemetry()?.isFlag('experimentalFederatedSources');
    if ((wantAll && expEnabled) || providerFilter.includes('doab')) {
      tasks.push(searchDoabBooks(cleanQ, signal).then(mergeAndNotify));
    }
    if ((wantAll && expEnabled) || providerFilter.includes('standard')) {
      tasks.push(searchStandardEbooks(cleanQ, signal).then(mergeAndNotify));
    }

    await Promise.allSettled(tasks);

    const searchDurationMs = Math.round(performance.now() - searchStart);
    const tel = getTelemetry();
    if (tel) {
      tel.recordSearchExecution(tasks.length, combined.length, cleanQ.split(/\s+/).filter(Boolean).length, searchDurationMs);
    }

    if (combined.length > 0) remoteSearchCache.set(cacheKey, combined);
    return combined;
  }

  // ── Plain-text / HTML Chapter Splitter ──
  function parseChaptersFromPlainText(rawText, fallbackTitle) {
    const cleaned = String(rawText || '')
      .replace(/\r\n/g, '\n')
      .replace(/\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG[\s\S]*?\*\*\*/i, '')
      .replace(/\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG[\s\S]*/i, '')
      .trim();
    if (!cleaned) return [];

    const lines = cleaned.split('\n');
    const headingRe = /^(chapter\s+[ivxlcdm0-9]+.*|book\s+[ivxlcdm0-9]+.*|part\s+[ivxlcdm0-9]+.*|letter\s+[ivxlcdm0-9]+.*|act\s+[ivxlcdm0-9]+.*|prologue|epilogue|introduction|preface|section\s+[ivxlcdm0-9]+.*)$/i;
    const chapters = [];
    let currentTitle = fallbackTitle || 'Full Text';
    let buffer = [];

    const flushChapter = () => {
      const body = buffer.join('\n').trim();
      if (body.length > 40) {
        const paragraphs = body
          .split(/\n{2,}/)
          .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (paragraphs.length > 0) chapters.push({ title: currentTitle, paragraphs });
      }
      buffer = [];
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.length > 0 && trimmed.length < 90 && headingRe.test(trimmed)) {
        flushChapter();
        currentTitle = trimmed;
      } else {
        buffer.push(line);
      }
    }
    flushChapter();

    if (chapters.length === 0) {
      const paras = cleaned
        .split(/\n{2,}/)
        .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      for (let i = 0; i < paras.length; i += 25) {
        const idx = Math.floor(i / 25) + 1;
        chapters.push({
          title: paras.length > 25 ? `Section ${idx}` : (fallbackTitle || 'Text'),
          paragraphs: paras.slice(i, i + 25)
        });
      }
    }
    return chapters;
  }

  function extractParagraphsFromWikisourceHtml(htmlString) {
    const doc = new DOMParser().parseFromString(htmlString, 'text/html');
    doc.querySelectorAll('.mw-editsection, .ws-noexport, .noprint, table.toc, .headertemplate, style, script').forEach((el) => el.remove());
    const paras = [];
    doc.querySelectorAll('p, blockquote, h2, h3, h4, .poem').forEach((node) => {
      const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length > 1) paras.push(text);
    });
    return paras;
  }

  async function fetchWikisourceSubpage(pageTitle) {
    const url = `https://en.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&prop=text&format=json&origin=*`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.parse || !data.parse.text) return null;
    return extractParagraphsFromWikisourceHtml(data.parse.text['*']);
  }

  async function resolveWikisourceTitle(book) {
    if (book.wikisource_title) return decodeURIComponent(book.wikisource_title);
    const searchUrl = `https://en.wikisource.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(book.title + ' ' + book.author)}&srlimit=3&format=json&origin=*`;
    const res = await fetch(searchUrl);
    if (!res.ok) return '';
    const data = await res.json();
    const hits = (data.query && data.query.search) || [];
    const titleLower = book.title.toLowerCase();
    const match = hits.find((h) => h.title.toLowerCase().includes(titleLower)) || hits[0];
    return match ? match.title.replace(/ /g, '_') : '';
  }

  async function fetchFromWikisource(book) {
    try {
      const rootTitle = await resolveWikisourceTitle(book);
      if (!rootTitle) return null;

      const prefixUrl = `https://en.wikisource.org/w/api.php?action=query&list=allpages&apprefix=${encodeURIComponent(rootTitle + '/')}&aplimit=40&format=json&origin=*`;
      const prefixRes = await fetch(prefixUrl);
      let subpages = [];
      if (prefixRes.ok) {
        const prefixData = await prefixRes.json();
        subpages = ((prefixData.query && prefixData.query.allpages) || [])
          .map((p) => p.title)
          .filter((t) => !/\/(Index|Notes|Preface|Cover|Illustrations)$/i.test(t));
      }

      if (subpages.length > 0) {
        const fetched = await Promise.all(
          subpages.slice(0, 15).map(async (subTitle) => {
            const paras = await fetchWikisourceSubpage(subTitle);
            if (!paras || paras.length === 0) return null;
            return { title: subTitle.split('/').slice(1).join(' · ') || subTitle, paragraphs: paras, wikisourcePage: subTitle };
          })
        );
        const chapters = fetched.filter(Boolean);
        for (const remTitle of subpages.slice(15)) {
          chapters.push({ title: remTitle.split('/').slice(1).join(' · ') || remTitle, paragraphs: null, wikisourcePage: remTitle });
        }
        if (chapters.length > 0) {
          return {
            sourceLabel: 'Wikisource Public Domain Edition',
            sourceUrl: `https://en.wikisource.org/wiki/${encodeURIComponent(rootTitle)}`,
            chapters
          };
        }
      }

      const rootParas = await fetchWikisourceSubpage(rootTitle);
      if (rootParas && rootParas.length >= 4) {
        const chapters = parseChaptersFromPlainText(rootParas.join('\n\n'), book.title);
        if (chapters.length > 0) {
          return {
            sourceLabel: 'Wikisource Public Domain Edition',
            sourceUrl: `https://en.wikisource.org/wiki/${encodeURIComponent(rootTitle)}`,
            chapters
          };
        }
      }
    } catch (_) {}
    return null;
  }

  async function fetchFromInternetArchive(archiveId, bookTitle, authorName = '') {
    let targetId = archiveId;
    if (!targetId && bookTitle) {
      try {
        const qStr = `title:(${bookTitle}) AND mediatype:(texts)${authorName ? ` AND creator:(${authorName})` : ''}`;
        const srRes = await fetch(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(qStr)}&fl[]=identifier&rows=3&output=json`, {
          signal: AbortSignal.timeout(4500)
        });
        if (srRes.ok) {
          const srData = await srRes.json();
          const docs = (srData.response && srData.response.docs) || [];
          if (docs[0] && docs[0].identifier) targetId = docs[0].identifier;
        }
      } catch (_) {}
    }
    if (!targetId) return null;
    try {
      const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(targetId)}`);
      if (!metaRes.ok) return null;
      const meta = await metaRes.json();
      const files = meta.files || [];
      const txtFile = files.find((f) => f.name && f.name.endsWith('_djvu.txt')) || files.find((f) => f.name && f.name.endsWith('.txt'));
      if (!txtFile) return null;

      const txtRes = await fetch(`https://archive.org/download/${encodeURIComponent(targetId)}/${encodeURIComponent(txtFile.name)}`);
      if (!txtRes.ok) return null;
      const rawText = await txtRes.text();
      if (!rawText || rawText.length < 300) return null;

      const chapters = parseChaptersFromPlainText(rawText.slice(0, 600000), bookTitle);
      if (chapters.length > 0) {
        return {
          sourceLabel: 'Internet Archive Public Domain Text',
          sourceUrl: `https://archive.org/details/${encodeURIComponent(targetId)}`,
          chapters
        };
      }
    } catch (_) {}
    return null;
  }

  function buildLegalLinks(book) {
    const links = [];
    if (book.purchaseUrl) {
      links.push({ label: 'Purchase Official Edition', url: book.purchaseUrl });
    }
    if (book.gutenberg_id) {
      links.push({ label: 'Project Gutenberg HTML', url: `https://www.gutenberg.org/ebooks/${book.gutenberg_id}.html.images` });
    }
    if (book.wikisource_title) {
      links.push({ label: 'Wikisource Edition', url: `https://en.wikisource.org/wiki/${book.wikisource_title}` });
    }
    if (book.archive_id) {
      links.push({ label: 'Internet Archive Reader', url: `https://archive.org/details/${book.archive_id}` });
    }
    if (book.googleInfoUrl) {
      links.push({ label: 'View on Google Books', url: book.googleInfoUrl });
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
    if (book.public_domain) {
      const bundled = await fetchBundledFullText(book);
      if (bundled && bundled.chapters.length > 0) {
        sessionBookTextCache.set(book.id, bundled);
        return bundled;
      }

      // 4. Live CORS-friendly Wikisource / Internet Archive for dynamic remote search books
      const wsResult = await fetchFromWikisource(book);
      if (wsResult && wsResult.chapters.length > 0) {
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

      if (book.public_domain || book.availabilityStatus === 'public_domain' || book.availabilityStatus === 'full_text') {
        const iaResult = await fetchFromInternetArchive(book.archive_id, book.title, book.author);
        if (iaResult && iaResult.chapters.length > 0) {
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
      }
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
        const ws = await fetchFromWikisource(book);
        if (ws && ws.chapters.length > 0) {
          // Resolve remaining lazy chapters for full offline availability
          for (let i = 0; i < ws.chapters.length; i++) {
            if (abortSignal && abortSignal.aborted) throw new DOMException('Aborted', 'AbortError');
            if (!ws.chapters[i].paragraphs && ws.chapters[i].wikisourcePage) {
              const paras = await fetchWikisourceSubpage(ws.chapters[i].wikisourcePage);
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
        } else if (book.archive_id) {
          const ia = await fetchFromInternetArchive(book.archive_id, book.title);
          if (ia) payload = { title: book.title, ...ia };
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
    if (chapter.wikisourcePage) {
      const paras = await fetchWikisourceSubpage(chapter.wikisourcePage);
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
      { provider: 'Gutendex', url: 'https://gutendex.com/books/?search=pride' },
      { provider: 'Google Books', url: 'https://www.googleapis.com/books/v1/volumes?q=odyssey&maxResults=1' },
      { provider: 'Wikisource', url: 'https://en.wikisource.org/w/api.php?action=query&meta=siteinfo&format=json&origin=*' },
      { provider: 'DOAB', url: 'https://directory.doabooks.org/rest/search?query=philosophy&limit=1' }
    ];
    const results = [];
    await Promise.allSettled(targets.map(async (tgt) => {
      const t = withTimeoutSignal(null, 4500);
      try {
        const { res, latencyMs } = await trackedFetch(tgt.provider, tgt.url, { signal: t.signal });
        results.push({ provider: tgt.provider, ok: res.ok, status: res.status, latencyMs });
      } catch (err) {
        results.push({ provider: tgt.provider, ok: false, error: (err && err.message) || 'Unavailable', latencyMs: 0 });
      } finally {
        t.cleanup();
      }
    }));
    getTelemetry()?.emit(results.every((r) => r.ok) ? 'SUCCESS' : 'WARNING', 'Diagnostics', 'API_PROBE', `Connectivity probe completed across ${results.length} providers.`);
    return results;
  }

  global.HelixAPI = {
    resolveCoverUrl,
    onCoverLoad,
    onCoverError,
    searchGlobalCatalog,
    getLastProviderStats,
    computeFuzzyScore,
    normalizeIsbnQuery,
    checkRateLimit,
    runProviderConnectivityChecks,
    parseChaptersFromPlainText,
    fetchLegalFullText,
    downloadBookOffline,
    ensureChapterLoaded,
    buildLegalLinks,
    downloadLegalBook,
    lookupDictionaryWord,
    fetchWikipediaSummary
  };
})(window);
