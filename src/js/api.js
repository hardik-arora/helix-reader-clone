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

  async function fetchBundledFullText(book, onProgress, signal) {
    if (!book || !book.id) return null;
    const bundleUrl = book.fullTextBundle || `data/books/${encodeURIComponent(book.id)}.json`;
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

  async function searchGutendex(query, signal) {
    const t = withTimeoutSignal(signal, 4500);
    try {
      const url = `https://gutendex.com/books/?search=${encodeURIComponent(query)}`;
      const res = await fetch(url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.results || [])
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
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchOpenLibrary(query, signal) {
    const t = withTimeoutSignal(signal, 5500);
    try {
      const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=14&fields=key,title,author_name,first_publish_year,cover_i,isbn,edition_key,subject,ia,public_scan_b,number_of_pages_median,language`;
      const res = await fetch(url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.docs || [])
        .map((doc, idx) => {
          const author = (doc.author_name && doc.author_name[0]) || 'Unknown Author';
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
            description: `Cataloged in Open Library (${doc.first_publish_year || 'Classic edition'}). ${(doc.subject || []).slice(0, 3).join(', ')}.`,
            keywords: (doc.subject || []).slice(0, 4)
          });
        })
        .filter(validateRemoteRecord);
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchGoogleBooksMetadata(query, signal) {
    const t = withTimeoutSignal(signal, 4500);
    try {
      const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=8&fields=items(id,volumeInfo(title,authors,categories,publishedDate,language,pageCount,description,industryIdentifiers,infoLink,imageLinks))`;
      const res = await fetch(url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.items || [])
        .map((item) => {
          const info = item.volumeInfo || {};
          const ids = info.industryIdentifiers || [];
          const isbn13 = ids.find((x) => x.type === 'ISBN_13')?.identifier || ids[0]?.identifier || '';
          const rawThumb = info.imageLinks ? (info.imageLinks.thumbnail || info.imageLinks.smallThumbnail || '').replace('http:', 'https:') : '';
          const pubYear = info.publishedDate ? parseInt(info.publishedDate.slice(0, 4), 10) : 2000;
          const genre = global.HelixCatalog.mapToCanonicalGenre((info.categories && info.categories[0]) || 'Fiction', info.title);

          return global.HelixCatalog.normalizeBook({
            id: `gb-${item.id}`,
            title: info.title,
            author: Array.isArray(info.authors) ? info.authors.join(', ') : (info.authors || 'Unknown Author'),
            genre,
            year: !isNaN(pubYear) ? pubYear : 2000,
            language: info.language ? info.language.toUpperCase() : 'English',
            pages: info.pageCount || 240,
            isbn: isbn13,
            editionId: item.id,
            googleInfoUrl: sanitizeUrl(info.infoLink || `https://books.google.com/books?id=${item.id}`),
            coverUrl: sanitizeUrl(rawThumb),
            coverSource: rawThumb ? 'Google Books' : 'Typography Fallback',
            coverAttribution: rawThumb ? 'Metadata & Cover via Google Books' : '',
            public_domain: false,
            availabilityStatus: 'preview_only',
            availableFormats: ['Google Books Preview'],
            contentSource: 'Google Books',
            description: String(info.description || '').replace(/<[^>]*>/g, '') || `Google Books volume record (${item.id}).`,
            keywords: (info.categories || []).slice(0, 4)
          });
        })
        .filter(validateRemoteRecord);
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchWikisourceBooks(query, signal) {
    const t = withTimeoutSignal(signal, 3500);
    try {
      const url = `https://en.wikisource.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=6&format=json&origin=*`;
      const res = await fetch(url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      return ((data.query && data.query.search) || [])
        .filter((h) => !h.title.includes('/') && !h.title.startsWith('Author:'))
        .map((h, idx) =>
          global.HelixCatalog.normalizeBook({
            id: `ws-${h.pageid || idx}`,
            title: h.title,
            author: 'Wikisource Public Domain',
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
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchGlobalCatalog(query, signal, onPartial) {
    const cleanQ = String(query || '').trim();
    if (!cleanQ) return [];
    const cacheKey = cleanQ.toLowerCase();
    if (remoteSearchCache.has(cacheKey)) {
      const cached = remoteSearchCache.get(cacheKey);
      if (typeof onPartial === 'function') onPartial(cached);
      return cached;
    }

    const combined = [];
    const seen = new Set();

    const mergeAndNotify = (list) => {
      let added = false;
      for (const b of list) {
        const key = `${b.title.toLowerCase().replace(/[^a-z0-9]+/g, '')}::${b.author.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
        if (!seen.has(key)) {
          seen.add(key);
          combined.push(b);
          added = true;
        }
      }
      if (added && typeof onPartial === 'function') {
        onPartial([...combined]);
      }
    };

    await Promise.allSettled([
      searchWikisourceBooks(cleanQ, signal).then(mergeAndNotify),
      searchOpenLibrary(cleanQ, signal).then(mergeAndNotify),
      searchGutendex(cleanQ, signal).then(mergeAndNotify),
      searchGoogleBooksMetadata(cleanQ, signal).then(mergeAndNotify)
    ]);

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

  async function fetchFromInternetArchive(archiveId, bookTitle) {
    if (!archiveId) return null;
    try {
      const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(archiveId)}`);
      if (!metaRes.ok) return null;
      const meta = await metaRes.json();
      const files = meta.files || [];
      const txtFile = files.find((f) => f.name && f.name.endsWith('_djvu.txt')) || files.find((f) => f.name && f.name.endsWith('.txt'));
      if (!txtFile) return null;

      const txtRes = await fetch(`https://archive.org/download/${encodeURIComponent(archiveId)}/${encodeURIComponent(txtFile.name)}`);
      if (!txtRes.ok) return null;
      const rawText = await txtRes.text();
      if (!rawText || rawText.length < 300) return null;

      const chapters = parseChaptersFromPlainText(rawText.slice(0, 600000), bookTitle);
      if (chapters.length > 0) {
        return {
          sourceLabel: 'Internet Archive Public Domain Text',
          sourceUrl: `https://archive.org/details/${encodeURIComponent(archiveId)}`,
          chapters
        };
      }
    } catch (_) {}
    return null;
  }

  function buildLegalLinks(book) {
    const links = [];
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

      if (book.archive_id) {
        const iaResult = await fetchFromInternetArchive(book.archive_id, book.title);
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
      const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`);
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
      const dmRes = await fetch(`https://api.datamuse.com/words?sp=${encodeURIComponent(clean)}&md=d&max=1`);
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

  global.HelixAPI = {
    resolveCoverUrl,
    onCoverLoad,
    onCoverError,
    searchGlobalCatalog,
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
