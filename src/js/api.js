/* ==========================================================================
   Helix Reader v2 — Live Discovery, Cover Pipeline & Legal Full-Text APIs
   Integrates Gutendex (Project Gutenberg), Wikisource (CORS origin=*),
   Open Library, Internet Archive, Google Books, and Free Dictionary API.
   ========================================================================== */
(function (global) {
  'use strict';

  const { sanitizeUrl, getFallbackCoverSvg } = global.HelixSecurity;

  function resolveCoverUrl(book, size = 'M') {
    if (!book) return getFallbackCoverSvg('Helix Reader', '', 'General');
    let primary = book.cover_url || book.cover || '';
    if (primary && size === 'M' && primary.includes('covers.openlibrary.org') && primary.includes('-L.jpg')) {
      primary = primary.replace('-L.jpg', '-M.jpg');
    }
    const candidates = [
      primary,
      book.cover_id ? `https://covers.openlibrary.org/b/id/${book.cover_id}-${size}.jpg?default=false` : '',
      book.isbn ? `https://books.google.com/books/content?vid=isbn${encodeURIComponent(book.isbn)}&printsec=frontcover&img=1&zoom=1` : '',
      book.isbn ? `https://covers.openlibrary.org/b/isbn/${book.isbn}-${size}.jpg?default=false` : '',
      book.olid ? `https://covers.openlibrary.org/b/olid/${book.olid}-${size}.jpg?default=false` : ''
    ];
    for (const url of candidates) {
      const safe = sanitizeUrl(url);
      if (safe) return safe;
    }
    return getFallbackCoverSvg(book.title, book.author, book.topic);
  }

  function onCoverLoad(imgEl) {
    if (!imgEl) return;
    if (imgEl.naturalWidth && imgEl.naturalWidth > 12) {
      imgEl.classList.add('loaded');
    } else {
      onCoverError(imgEl);
    }
  }

  function onCoverError(imgEl) {
    if (!imgEl) return;
    const isbn = imgEl.dataset.isbn || '';
    const title = imgEl.dataset.title || '';
    const author = imgEl.dataset.author || '';
    const topic = imgEl.dataset.topic || 'General';
    if (isbn && !imgEl.dataset.triedGoogle) {
      imgEl.dataset.triedGoogle = 'true';
      imgEl.src = `https://books.google.com/books/content?vid=isbn${encodeURIComponent(isbn)}&printsec=frontcover&img=1&zoom=1`;
      return;
    }
    imgEl.onerror = null;
    imgEl.src = getFallbackCoverSvg(title, author, topic);
    imgEl.classList.add('loaded');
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

  async function searchGutendex(query, signal) {
    const t = withTimeoutSignal(signal, 4500);
    try {
      const url = `https://gutendex.com/books/?search=${encodeURIComponent(query)}`;
      const res = await fetch(url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.results || []).slice(0, 12).map((item) => {
        const author = (item.authors && item.authors[0] && item.authors[0].name) || 'Public Domain Author';
        const formattedAuthor = author.includes(',') ? author.split(',').reverse().map((s) => s.trim()).join(' ') : author;
        const formats = item.formats || {};
        const cover = formats['image/jpeg'] || '';
        const subject = (item.subjects && item.subjects[0]) || (item.bookshelves && item.bookshelves[0]) || 'Classic';
        const topic = subject.includes('Fiction') ? 'Fiction'
          : subject.includes('Philosophy') ? 'Philosophy'
          : subject.includes('Science') ? 'Science'
          : subject.includes('History') ? 'History'
          : subject.includes('Poetry') ? 'Poetry'
          : subject.includes('Biography') ? 'Biography'
          : 'Fiction';

        return {
          id: `pg-${item.id}`,
          title: item.title || 'Untitled',
          author: formattedAuthor,
          topic,
          continent: global.HelixCatalog ? global.HelixCatalog.inferContinent(formattedAuthor) : 'Global',
          reading_level: 'High School',
          year: (item.authors && item.authors[0] && item.authors[0].death_year) ? item.authors[0].death_year - 20 : 1900,
          language: (item.languages && item.languages[0] || 'en').toUpperCase(),
          pages: 260,
          rating: 4.7,
          gutenberg_id: item.id,
          gutenberg_formats: formats,
          public_domain: true,
          cover_url: sanitizeUrl(cover),
          summary: `Public-domain work from Project Gutenberg (#${item.id}) · Subjects: ${(item.subjects || []).slice(0, 3).join('; ') || topic}.`,
          excerpt: '',
          keywords: (item.subjects || []).slice(0, 4),
          dictionary: {}
        };
      });
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchOpenLibrary(query, signal) {
    const t = withTimeoutSignal(signal, 5500);
    try {
      const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=12&fields=key,title,author_name,first_publish_year,cover_i,isbn,subject,ia,public_scan_b,number_of_pages_median`;
      const res = await fetch(url, { signal: t.signal });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.docs || []).map((doc, idx) => {
        const author = (doc.author_name && doc.author_name[0]) || 'Unknown Author';
        const isbn = (doc.isbn && doc.isbn[0]) || '';
        const coverUrl = doc.cover_i
          ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg?default=false`
          : (isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false` : '');
        const iaId = Array.isArray(doc.ia) && doc.ia.length ? doc.ia[0] : '';
        const subject = (doc.subject && doc.subject[0]) || 'General';
        const workKey = doc.key || `/works/OL${idx}`;

        return {
          id: `ol-${workKey.replace(/[^a-zA-Z0-9_-]/g, '')}`,
          title: doc.title || 'Untitled',
          author,
          topic: subject,
          continent: global.HelixCatalog ? global.HelixCatalog.inferContinent(author) : 'Global',
          reading_level: 'High School',
          year: doc.first_publish_year || 1950,
          language: 'English',
          pages: doc.number_of_pages_median || 240,
          rating: 4.5,
          isbn,
          olid: workKey.split('/').pop(),
          ol_work_url: `https://openlibrary.org${workKey}`,
          archive_id: iaId,
          public_domain: Boolean(doc.public_scan_b && doc.first_publish_year && doc.first_publish_year < 1928),
          cover_url: sanitizeUrl(coverUrl),
          summary: `Cataloged in Open Library (${doc.first_publish_year || 'Classic edition'}). ${(doc.subject || []).slice(0, 3).join(', ')}.`,
          excerpt: '',
          keywords: (doc.subject || []).slice(0, 4),
          dictionary: {}
        };
      });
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
      const hits = (data.query && data.query.search) || [];
      return hits
        .filter((h) => !h.title.includes('/') && !h.title.startsWith('Author:'))
        .map((h, idx) => ({
          id: `ws-${h.pageid || idx}`,
          title: h.title,
          author: 'Wikisource Public Domain',
          topic: 'Fiction',
          continent: 'Global',
          reading_level: 'High School',
          year: 1900,
          language: 'English',
          pages: 220,
          rating: 4.6,
          wikisource_title: h.title.replace(/ /g, '_'),
          public_domain: true,
          cover_url: '',
          summary: (h.snippet || '').replace(/<[^>]*>/g, '') || `Public domain full-text edition on Wikisource: ${h.title}.`,
          excerpt: '',
          keywords: ['wikisource', 'public domain'],
          dictionary: {}
        }));
    } catch (_) {
      return [];
    } finally {
      t.cleanup();
    }
  }

  async function searchGlobalCatalog(query, signal, onPartial) {
    if (!query || !query.trim()) return [];
    const combined = [];
    const seen = new Set();

    const mergeAndNotify = (list) => {
      let added = false;
      for (const b of list) {
        const key = `${b.title.toLowerCase().trim()}::${b.author.toLowerCase().trim()}`;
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
      searchWikisourceBooks(query, signal).then(mergeAndNotify),
      searchOpenLibrary(query, signal).then(mergeAndNotify),
      searchGutendex(query, signal).then(mergeAndNotify)
    ]);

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
          .filter((p) => p.length > 0);
        if (paragraphs.length > 0) {
          chapters.push({ title: currentTitle, paragraphs });
        }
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
      if (paras.length > 0) {
        // Chunk into readable ~25-paragraph sections if no headings found
        for (let i = 0; i < paras.length; i += 25) {
          const idx = Math.floor(i / 25) + 1;
          chapters.push({
            title: paras.length > 25 ? `Section ${idx}` : (fallbackTitle || 'Text'),
            paragraphs: paras.slice(i, i + 25)
          });
        }
      }
    }
    return chapters;
  }

  function extractParagraphsFromWikisourceHtml(htmlString) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlString, 'text/html');
    // Remove navigation, edit links, TOC boxes, footnotes clutter
    doc.querySelectorAll('.mw-editsection, .ws-noexport, .noprint, table.toc, .headertemplate, style, script').forEach((el) => el.remove());

    const paras = [];
    doc.querySelectorAll('p, blockquote, h2, h3, h4, .poem').forEach((node) => {
      const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length > 1) {
        paras.push(text);
      }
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

      // Check for chapter subpages first using allpages prefix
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
        // Fetch initial batch of chapters (up to 15) immediately and attach lazy titles for remaining
        const initialSlice = subpages.slice(0, 15);
        const fetched = await Promise.all(
          initialSlice.map(async (subTitle) => {
            const paras = await fetchWikisourceSubpage(subTitle);
            if (!paras || paras.length === 0) return null;
            const shortName = subTitle.split('/').slice(1).join(' · ') || subTitle;
            return { title: shortName, paragraphs: paras, wikisourcePage: subTitle };
          })
        );
        const chapters = fetched.filter(Boolean);
        // Add remaining chapters as lazy-loadable stubs
        for (const remTitle of subpages.slice(15)) {
          const shortName = remTitle.split('/').slice(1).join(' · ') || remTitle;
          chapters.push({ title: shortName, paragraphs: null, wikisourcePage: remTitle });
        }
        if (chapters.length > 0) {
          return {
            sourceLabel: 'Wikisource Public Domain Edition',
            sourceUrl: `https://en.wikisource.org/wiki/${encodeURIComponent(rootTitle)}`,
            chapters
          };
        }
      }

      // Otherwise parse the single root page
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
    } catch (e) {
      console.warn('Wikisource fetch failed:', e);
    }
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
    } catch (e) {
      console.warn('Internet Archive fetch failed:', e);
    }
    return null;
  }

  function buildLegalLinks(book) {
    const links = [];
    if (book.gutenberg_id) {
      links.push({
        label: 'Project Gutenberg HTML Edition',
        url: `https://www.gutenberg.org/ebooks/${book.gutenberg_id}.html.images`
      });
    }
    if (book.wikisource_title) {
      links.push({
        label: 'Wikisource Edition',
        url: `https://en.wikisource.org/wiki/${book.wikisource_title}`
      });
    }
    if (book.archive_id) {
      links.push({
        label: 'Internet Archive Reader',
        url: `https://archive.org/details/${book.archive_id}`
      });
    }
    if (book.ol_work_url || book.olid) {
      links.push({
        label: 'Open Library Borrow / Read',
        url: book.ol_work_url || `https://openlibrary.org/books/${book.olid}`
      });
    } else {
      links.push({
        label: 'Search Open Library',
        url: `https://openlibrary.org/search?q=${encodeURIComponent(book.title + ' ' + book.author)}&has_fulltext=true`
      });
    }
    return links;
  }

  async function fetchLegalFullText(book) {
    if (!book) return null;

    // 1. Custom / Imported full text already attached
    if (book.chapters && Array.isArray(book.chapters) && book.chapters.length > 0) {
      return {
        isFullText: true,
        sourceLabel: book.source || 'Personal Imported Library',
        chapters: book.chapters,
        externalLinks: []
      };
    }
    if (book.content && book.content.trim().length > 0) {
      const chapters = parseChaptersFromPlainText(book.content, book.title);
      return {
        isFullText: true,
        sourceLabel: 'Personal Imported Library',
        chapters,
        externalLinks: []
      };
    }

    // 2. IndexedDB cached full text
    const cached = await global.HelixStorage.getBookText(book.id);
    if (cached && cached.chapters && cached.chapters.length > 0) {
      return {
        isFullText: true,
        sourceLabel: cached.sourceLabel || 'Cached Offline Edition',
        sourceUrl: cached.sourceUrl || '',
        chapters: cached.chapters,
        externalLinks: buildLegalLinks(book)
      };
    }

    // 3. Public-Domain live fetch (Wikisource -> Internet Archive)
    if (book.public_domain || book.wikisource_title || book.gutenberg_id) {
      const wsResult = await fetchFromWikisource(book);
      if (wsResult && wsResult.chapters.length > 0) {
        // Cache fully loaded chapters in IndexedDB (skip null stubs if any, or store with page refs)
        await global.HelixStorage.saveBookText(book.id, wsResult);
        return {
          isFullText: true,
          sourceLabel: wsResult.sourceLabel,
          sourceUrl: wsResult.sourceUrl,
          chapters: wsResult.chapters,
          externalLinks: buildLegalLinks(book)
        };
      }

      if (book.archive_id) {
        const iaResult = await fetchFromInternetArchive(book.archive_id, book.title);
        if (iaResult && iaResult.chapters.length > 0) {
          await global.HelixStorage.saveBookText(book.id, iaResult);
          return {
            isFullText: true,
            sourceLabel: iaResult.sourceLabel,
            sourceUrl: iaResult.sourceUrl,
            chapters: iaResult.chapters,
            externalLinks: buildLegalLinks(book)
          };
        }
      }
    }

    // 4. Copyrighted or unreachable external host -> Clean Preview Edition inside Helix Reader
    const previewParas = [];
    if (book.summary) previewParas.push(book.summary);
    if (book.excerpt) previewParas.push(book.excerpt);
    if (previewParas.length === 0) {
      previewParas.push(`"${book.title}" by ${book.author} is a copyrighted or external registry edition. Use the verified legal reading links below to borrow or view the complete work on Open Library or Project Gutenberg.`);
    }

    return {
      isFullText: false,
      sourceLabel: book.public_domain ? 'Catalog Preview (Full text available via external link)' : 'Copyrighted Edition · Preview & Study Mode',
      chapters: [{ title: 'Edition Overview & Opening Preview', paragraphs: previewParas }],
      externalLinks: buildLegalLinks(book)
    };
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

  async function lookupDictionaryWord(rawWord) {
    const clean = String(rawWord || '').trim().toLowerCase().replace(/[^a-z0-9\s-]/g, '');
    if (!clean) return null;

    // 1. Free Dictionary API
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
              meanings.push({
                pos: m.partOfSpeech || 'noun',
                def: d.definition,
                example: d.example || ''
              });
            }
          }
          if (meanings.length > 0) {
            return {
              word: entry.word || rawWord,
              phonetic,
              audioUrl: sanitizeUrl(audioUrl),
              meanings,
              primaryDef: meanings[0].def
            };
          }
        }
      }
    } catch (_) {}

    // 2. Datamuse fallback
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
          return {
            word: dmData[0].word || rawWord,
            phonetic: '',
            audioUrl: '',
            meanings,
            primaryDef: meanings[0].def
          };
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

  async function downloadLegalBook(book) {
    if (!book || (!book.public_domain && !book.isCustom)) {
      return { ok: false, message: 'Download is only available for public-domain or personal imported books.' };
    }
    // Check if local chapters exist in book or IndexedDB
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
    // Attempt live fetch and download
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

  global.HelixAPI = {
    resolveCoverUrl,
    onCoverLoad,
    onCoverError,
    searchGlobalCatalog,
    parseChaptersFromPlainText,
    fetchLegalFullText,
    ensureChapterLoaded,
    buildLegalLinks,
    downloadLegalBook,
    lookupDictionaryWord,
    fetchWikipediaSummary
  };
})(window);
