/* ==========================================================================
   Helix Reader — 5-Tier Intelligent Cover Resolution & Attribution Engine
   Priority:
     1. Exact ISBN (Open Library ISBN -> Google Books ISBN with title verification)
     2. Edition Identifier (Open Library Cover ID / OLID / Gutenberg ID)
     3. Exact Title + Author Search (verified title & author surname match)
     4. Verified Source Cover (Gutendex JPEG / Wikimedia Commons licensed artwork)
     5. Locally Designed Typographic Fallback Cover (Bespoke SVG)
   ========================================================================== */
(function (global) {
  'use strict';

  const { sanitizeUrl, getFallbackCoverSvg } = global.HelixSecurity;

  // Session-only memory cache (supports transient Google Books attribution without permanent storage)
  const sessionCache = new Map();
  const inflightMap = new Map();

  // Client-side Open Library ISBN rate-limiter guard (max 80 per 5 min, well below 100 limit)
  const olIsbnTimestamps = [];
  function canUseOlIsbnEndpoint() {
    const now = Date.now();
    while (olIsbnTimestamps.length && now - olIsbnTimestamps[0] > 300000) {
      olIsbnTimestamps.shift();
    }
    if (olIsbnTimestamps.length >= 80) return false;
    olIsbnTimestamps.push(now);
    return true;
  }

  function isLowBandwidth() {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return false;
    return Boolean(conn.saveData || (conn.effectiveType && /2g/.test(conn.effectiveType)));
  }

  function pickOlSize(requestedSize) {
    if (isLowBandwidth()) return 'S';
    return requestedSize === 'L' ? 'L' : 'M';
  }

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function titlesMatch(expectedTitle, candidateTitle) {
    const a = normalizeText(expectedTitle);
    const b = normalizeText(candidateTitle);
    if (!a || !b) return false;
    return a === b || b.startsWith(a) || a.startsWith(b);
  }

  function authorsMatch(expectedAuthor, candidateAuthors) {
    const parts = normalizeText(expectedAuthor).split(' ').filter(Boolean);
    const surname = parts[parts.length - 1] || '';
    if (!surname) return true;
    const candList = Array.isArray(candidateAuthors) ? candidateAuthors : [candidateAuthors];
    return candList.some((c) => normalizeText(c).includes(surname));
  }

  function validateImageLoads(url, timeoutMs = 4500) {
    return new Promise((resolve) => {
      if (!url) return resolve(false);
      const img = new Image();
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          resolve(false);
        }
      }, timeoutMs);
      img.onload = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(img.naturalWidth > 12 && img.naturalHeight > 12);
      };
      img.onerror = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(false);
      };
      img.src = url;
    });
  }

  function getImmediateCoverDescriptor(book, requestedSize = 'M') {
    if (!book) {
      return {
        url: getFallbackCoverSvg('Helix Reader', '', 'General'),
        source: 'Typography Fallback',
        attribution: 'Helix Editorial Jacket',
        sourceUrl: ''
      };
    }

    const size = pickOlSize(requestedSize);
    const cached = sessionCache.get(`${book.id}:${size}`);
    if (cached) return cached;

    // Tier 2 CDN Cover ID (fastest, zero ISBN rate-limit penalty)
    if (book.coverId || book.cover_id) {
      const cid = book.coverId || book.cover_id;
      return {
        url: `https://covers.openlibrary.org/b/id/${cid}-${size}.jpg?default=false`,
        source: 'Open Library',
        attribution: 'Cover via Open Library Covers API',
        sourceUrl: book.olid ? `https://openlibrary.org/books/${book.olid}` : 'https://openlibrary.org'
      };
    }

    // Explicit verified cover URL from catalog/Gutendex
    const direct = sanitizeUrl(book.coverUrl || book.cover_url || book.cover || '');
    if (direct) {
      let url = direct;
      if (url.includes('covers.openlibrary.org') && size === 'M') {
        url = url.replace('-L.jpg', '-M.jpg');
      } else if (url.includes('covers.openlibrary.org') && size === 'L') {
        url = url.replace('-M.jpg', '-L.jpg');
      }
      const isGoogle = url.includes('books.google.com');
      const isGutenberg = url.includes('gutenberg.org');
      return {
        url,
        source: book.coverSource || book.cover_source || (isGoogle ? 'Google Books' : (isGutenberg ? 'Project Gutenberg' : 'Open Library')),
        attribution: book.coverAttribution || (isGoogle ? 'Cover via Google Books' : (isGutenberg ? 'Cover via Project Gutenberg' : 'Cover via Open Library')),
        sourceUrl: isGoogle && book.isbn ? `https://books.google.com/books?vid=ISBN${encodeURIComponent(book.isbn)}` : (book.olid ? `https://openlibrary.org/books/${book.olid}` : '')
      };
    }

    // Tier 1: Exact ISBN Open Library fallback (if within rate limit)
    if (book.isbn && canUseOlIsbnEndpoint()) {
      return {
        url: `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(book.isbn)}-${size}.jpg?default=false`,
        source: 'Open Library',
        attribution: 'Cover via Open Library (ISBN match)',
        sourceUrl: `https://openlibrary.org/isbn/${encodeURIComponent(book.isbn)}`
      };
    }

    // Tier 2b: Matched Internet Archive item cover thumbnail
    if (book.archiveId || book.archive_id) {
      const iaId = book.archiveId || book.archive_id;
      return {
        url: `https://archive.org/services/img/${encodeURIComponent(iaId)}`,
        source: 'Internet Archive',
        attribution: 'Cover via Internet Archive Item Metadata',
        sourceUrl: `https://archive.org/details/${encodeURIComponent(iaId)}`
      };
    }

    return {
      url: getFallbackCoverSvg(book.title, book.author, book.genre || book.topic),
      source: 'Typography Fallback',
      attribution: 'Original Helix Editorial Jacket',
      sourceUrl: ''
    };
  }

  async function queryGoogleBooksByIsbn(isbn, expectedTitle) {
    if (!isbn) return null;
    try {
      const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}&maxResults=2&fields=items(id,volumeInfo(title,infoLink,imageLinks))`, {
        signal: AbortSignal.timeout(4500)
      });
      if (!res.ok) return null;
      const data = await res.json();
      const hit = (data.items || []).find((item) => item.volumeInfo && item.volumeInfo.imageLinks && titlesMatch(expectedTitle, item.volumeInfo.title));
      if (!hit) return null;
      const links = hit.volumeInfo.imageLinks;
      const rawUrl = (links.large || links.medium || links.thumbnail || links.smallThumbnail || '').replace('http:', 'https:');
      const safe = sanitizeUrl(rawUrl);
      if (!safe) return null;
      return {
        url: safe,
        source: 'Google Books',
        attribution: 'Cover via Google Books',
        sourceUrl: sanitizeUrl(hit.volumeInfo.infoLink || `https://books.google.com/books?id=${hit.id}`)
      };
    } catch (_) {
      return null;
    }
  }

  async function queryGoogleBooksTitleAuthor(title, author) {
    if (!title) return null;
    try {
      const q = `intitle:${title}${author && !/unknown|wikisource|public domain/i.test(author) ? ` inauthor:${author}` : ''}`;
      const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=3&fields=items(id,volumeInfo(title,authors,infoLink,imageLinks))`, {
        signal: AbortSignal.timeout(4000)
      });
      if (!res.ok) return null;
      const data = await res.json();
      const hit = (data.items || []).find(
        (item) =>
          item.volumeInfo &&
          item.volumeInfo.imageLinks &&
          titlesMatch(title, item.volumeInfo.title) &&
          (!author || /unknown|wikisource|public domain/i.test(author) || authorsMatch(author, item.volumeInfo.authors || []))
      );
      if (!hit) return null;
      const links = hit.volumeInfo.imageLinks;
      const rawUrl = (links.thumbnail || links.smallThumbnail || '').replace('http:', 'https:');
      const safe = sanitizeUrl(rawUrl);
      if (!safe) return null;
      return {
        url: safe,
        source: 'Google Books',
        attribution: 'Cover via Google Books (Verified Match)',
        sourceUrl: sanitizeUrl(hit.volumeInfo.infoLink || `https://books.google.com/books?id=${hit.id}`)
      };
    } catch (_) {
      return null;
    }
  }

  async function queryOpenLibraryExactMatch(title, author, size) {
    if (!title || !author) return null;
    try {
      const url = `https://openlibrary.org/search.json?title=${encodeURIComponent(title)}&author=${encodeURIComponent(author)}&limit=5&fields=key,title,author_name,cover_i,edition_key`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return null;
      const data = await res.json();
      const hit = (data.docs || []).find(
        (d) => d.cover_i && titlesMatch(title, d.title) && authorsMatch(author, d.author_name || [])
      );
      if (!hit) return null;
      return {
        url: `https://covers.openlibrary.org/b/id/${hit.cover_i}-${size}.jpg?default=false`,
        coverId: hit.cover_i,
        olid: hit.edition_key && hit.edition_key[0] ? hit.edition_key[0] : '',
        source: 'Open Library',
        attribution: 'Cover via Open Library (Verified Title & Author Match)',
        sourceUrl: hit.key ? `https://openlibrary.org${hit.key}` : 'https://openlibrary.org'
      };
    } catch (_) {
      return null;
    }
  }

  async function queryWikimediaLicensedCover(title, author) {
    if (!title) return null;
    try {
      const q = `${title} ${author || ''} book cover frontispiece`.trim();
      const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q)}&gsrlimit=4&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=400&format=json&origin=*`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (!res.ok) return null;
      const data = await res.json();
      const pages = Object.values((data.query && data.query.pages) || {});
      for (const p of pages) {
        const info = p.imageinfo && p.imageinfo[0];
        if (!info || !info.extmetadata) continue;
        const licenseShort = (info.extmetadata.LicenseShortName && info.extmetadata.LicenseShortName.value) || '';
        const licenseUrl = (info.extmetadata.LicenseUrl && info.extmetadata.LicenseUrl.value) || '';
        const artist = ((info.extmetadata.Artist && info.extmetadata.Artist.value) || '').replace(/<[^>]*>/g, '').trim();
        // Accept strictly Public Domain / CC0 / CC-BY / CC-BY-SA
        if (!/public domain|cc0|cc-by|pd/i.test(licenseShort)) continue;
        if (!titlesMatch(title, p.title.replace(/^File:/, '').replace(/\.[^.]+$/, ''))) continue;

        const thumb = sanitizeUrl(info.thumburl || info.url);
        if (!thumb) continue;
        return {
          url: thumb,
          source: 'Wikimedia Commons',
          attribution: `${artist ? artist + ' · ' : ''}${licenseShort || 'Public Domain'} (Wikimedia Commons)`,
          sourceUrl: sanitizeUrl(info.descriptionurl || licenseUrl || 'https://commons.wikimedia.org')
        };
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  const MAX_CONCURRENT_COVERS = 4;
  let activeCoverLookups = 0;
  const coverQueue = [];

  function runWithCoverSlot(fn) {
    return new Promise((resolve, reject) => {
      const execute = () => {
        activeCoverLookups++;
        Promise.resolve()
          .then(fn)
          .then(resolve, reject)
          .finally(() => {
            activeCoverLookups--;
            if (coverQueue.length > 0) {
              const next = coverQueue.shift();
              next();
            }
          });
      };
      if (activeCoverLookups < MAX_CONCURRENT_COVERS) execute();
      else coverQueue.push(execute);
    });
  }

  async function resolveBookCoverAsync(book, requestedSize = 'M') {
    if (!book) return getImmediateCoverDescriptor(null);
    const size = pickOlSize(requestedSize);
    const cacheKey = `${book.id}:${size}`;

    if (sessionCache.has(cacheKey)) return sessionCache.get(cacheKey);
    if (inflightMap.has(cacheKey)) return inflightMap.get(cacheKey);

    const task = runWithCoverSlot(async () => {
      // Check IndexedDB cache (permitted Open Library / Wikimedia / Gutenberg sources only)
      const startMs = performance.now();
      const emitCover = (desc, cached = false) => {
        if (global.HelixTelemetry && typeof global.HelixTelemetry.emit === 'function') {
          const dur = Math.round(performance.now() - startMs);
          global.HelixTelemetry.emit(
            cached ? 'DEBUG' : 'INFO',
            'Covers',
            'COVER_LOAD',
            `Resolved cover via ${desc.source}${cached ? ' (cache)' : ''}`,
            { provider: desc.source, durationMs: dur }
          );
        }
        return desc;
      };

      const persisted = await global.HelixStorage.getCachedCover(cacheKey);
      if (persisted && persisted.url) {
        sessionCache.set(cacheKey, persisted);
        return emitCover(persisted, true);
      }

      const offlineOrConstrained = (navigator.onLine === false) || isLowBandwidth();

      const isTransientCommercial = (src) => src === 'Google Books' || src === 'Apple Books';

      // Try Tier 1 & 2 immediate candidate first (skip remote probes if offline)
      const initial = getImmediateCoverDescriptor(book, size);
      if (!offlineOrConstrained && initial.source !== 'Typography Fallback') {
        const ok = await validateImageLoads(initial.url);
        if (ok) {
          sessionCache.set(cacheKey, initial);
          if (!isTransientCommercial(initial.source)) {
            await global.HelixStorage.saveCachedCover(cacheKey, { ...initial, coverSource: initial.source });
          }
          return emitCover(initial, false);
        }
      }

      if (!offlineOrConstrained) {
        // Tier 1b: Google Books exact ISBN lookup (session-only cache)
        if (book.isbn) {
          const gb = await queryGoogleBooksByIsbn(book.isbn, book.title);
          if (gb && (await validateImageLoads(gb.url))) {
            sessionCache.set(cacheKey, gb);
            return emitCover(gb, false);
          }
        }

        // Tier 3: Exact Title + Author Search on Open Library
        const ol = await queryOpenLibraryExactMatch(book.title, book.author, size);
        if (ol && (await validateImageLoads(ol.url))) {
          sessionCache.set(cacheKey, ol);
          await global.HelixStorage.saveCachedCover(cacheKey, { ...ol, coverSource: ol.source });
          return emitCover(ol, false);
        }

        // Tier 3b: Verified Google Books Title + Author fallback (session-only cache)
        const gbTa = await queryGoogleBooksTitleAuthor(book.title, book.author);
        if (gbTa && (await validateImageLoads(gbTa.url))) {
          sessionCache.set(cacheKey, gbTa);
          return emitCover(gbTa, false);
        }

        // Tier 4: Wikimedia Commons licensed artwork (for public-domain classics)
        if (book.public_domain || book.fullTextAvailable) {
          const wm = await queryWikimediaLicensedCover(book.title, book.author);
          if (wm && (await validateImageLoads(wm.url))) {
            sessionCache.set(cacheKey, wm);
            await global.HelixStorage.saveCachedCover(cacheKey, { ...wm, coverSource: wm.source });
            return emitCover(wm, false);
          }
        }
      }

      // Tier 5: Locally designed typographic fallback cover
      const fallback = {
        url: getFallbackCoverSvg(book.title, book.author, book.genre || book.topic),
        source: 'Typography Fallback',
        attribution: 'Original Helix Editorial Jacket',
        sourceUrl: ''
      };
      sessionCache.set(cacheKey, fallback);
      return emitCover(fallback, false);
    });

    inflightMap.set(cacheKey, task);
    try {
      return await task;
    } finally {
      inflightMap.delete(cacheKey);
    }
  }

  global.HelixCoverResolver = {
    getImmediateCoverDescriptor,
    resolveBookCoverAsync,
    isLowBandwidth,
    titlesMatch,
    authorsMatch
  };
})(window);
