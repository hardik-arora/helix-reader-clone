/* ==========================================================================
   Helix Reader v2 — Personal Ebook & Document Importer (EPUB, PDF, HTML, TXT, MD)
   Sanitizes all untrusted HTML, extracts embedded EPUB images & CSS/TOC,
   integrates PDF.js for client-side PDF rendering, and stores binaries in IndexedDB.
   ========================================================================== */
(function (global) {
  'use strict';

  const PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const MAX_ZIP_ENTRIES = 2500;
  const MAX_ENTRY_INFLATED_BYTES = 12 * 1024 * 1024;
  const MAX_ARCHIVE_INFLATED_BYTES = 80 * 1024 * 1024;
  let pdfJsLoadingPromise = null;

  async function ensurePdfJsLoaded() {
    if (global.pdfjsLib) {
      global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
      return global.pdfjsLib;
    }
    if (pdfJsLoadingPromise) return pdfJsLoadingPromise;
    pdfJsLoadingPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = PDFJS_CDN;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.referrerPolicy = 'no-referrer';
      script.onload = () => {
        if (global.pdfjsLib) {
          global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
          resolve(global.pdfjsLib);
        } else {
          reject(new Error('PDF.js failed to initialize.'));
        }
      };
      script.onerror = () => reject(new Error('Unable to load PDF.js renderer from CDN.'));
      document.head.appendChild(script);
    });
    return pdfJsLoadingPromise;
  }

  async function inflateRaw(compressedBytes, maxEntryBytes = MAX_ENTRY_INFLATED_BYTES, archiveTracker = null) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser does not support DecompressionStream for compressed EPUB archives.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();

    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxEntryBytes) {
          throw new Error('Archive entry exceeds safe decompressed size limit.');
        }
        if (archiveTracker) {
          archiveTracker.bytes += value.byteLength;
          if (archiveTracker.bytes > MAX_ARCHIVE_INFLATED_BYTES) {
            throw new Error('Archive exceeds safe total decompressed size limit (zip bomb protection).');
          }
        }
        chunks.push(value);
      }
    } catch (err) {
      try { await reader.cancel(); } catch (_) {}
      throw err;
    }

    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  function isSafeArchiveEntryPath(fileName) {
    if (!fileName || fileName.includes('\0') || fileName.startsWith('/') || fileName.startsWith('\\')) return false;
    const segments = fileName.split(/[\\/]/);
    return !segments.some((s) => s === '..');
  }

  async function readZipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) throw new Error('Invalid ZIP/EPUB archive.');

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    if (totalEntries > MAX_ZIP_ENTRIES) {
      throw new Error(`Archive contains too many entries (${totalEntries} > ${MAX_ZIP_ENTRIES}).`);
    }
    let cdOffset = view.getUint32(eocdOffset + 16, true);
    if (cdOffset < 0 || cdOffset >= bytes.length) {
      throw new Error('Corrupt ZIP central directory offset.');
    }
    const entries = new Map();
    const dec = new TextDecoder('utf-8');
    const archiveTracker = { bytes: 0 };

    for (let idx = 0; idx < totalEntries; idx++) {
      if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) break;
      const compressionMethod = view.getUint16(cdOffset + 10, true);
      const compressedSize = view.getUint32(cdOffset + 20, true);
      const uncompressedSize = view.getUint32(cdOffset + 24, true);
      const nameLen = view.getUint16(cdOffset + 28, true);
      const extraLen = view.getUint16(cdOffset + 30, true);
      const commentLen = view.getUint16(cdOffset + 32, true);
      const localHeaderOffset = view.getUint32(cdOffset + 42, true);

      if (cdOffset + 46 + nameLen > bytes.length) break;
      const fileName = dec.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
      cdOffset += 46 + nameLen + extraLen + commentLen;

      if (fileName.endsWith('/')) continue;
      if (!isSafeArchiveEntryPath(fileName)) continue;
      if (uncompressedSize > MAX_ENTRY_INFLATED_BYTES) {
        throw new Error(`Archive entry "${fileName}" exceeds 12 MB uncompressed size limit.`);
      }
      if (localHeaderOffset + 30 > bytes.length) {
        throw new Error('Corrupt ZIP local file header offset.');
      }

      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      if (dataStart < 0 || compressedSize < 0 || dataStart + compressedSize > bytes.length) {
        throw new Error('Invalid compressed entry bounds in ZIP archive.');
      }
      const slice = bytes.subarray(dataStart, dataStart + compressedSize);

      entries.set(fileName, {
        method: compressionMethod,
        slice,
        async getBytes() {
          if (this.method === 0) {
            if (this.slice.byteLength > MAX_ENTRY_INFLATED_BYTES) {
              throw new Error('Archive entry exceeds safe size limit.');
            }
            archiveTracker.bytes += this.slice.byteLength;
            if (archiveTracker.bytes > MAX_ARCHIVE_INFLATED_BYTES) {
              throw new Error('Archive exceeds safe total size limit.');
            }
            return this.slice;
          }
          if (this.method === 8) {
            return await inflateRaw(this.slice, MAX_ENTRY_INFLATED_BYTES, archiveTracker);
          }
          throw new Error(`Unsupported ZIP compression method ${this.method}`);
        },
        async getText() {
          const raw = await this.getBytes();
          return new TextDecoder('utf-8').decode(raw);
        }
      });
    }
    return entries;
  }

  function resolveZipPath(baseFile, relPath) {
    const cleanRel = String(relPath || '').split('#')[0].split('?')[0].replace(/\\/g, '/');
    const baseParts = (baseFile && baseFile.includes('/')) ? baseFile.split('/').slice(0, -1) : [];
    for (const part of cleanRel.split('/')) {
      if (part === '..') {
        if (baseParts.length > 0) baseParts.pop();
      } else if (part !== '.' && part !== '') {
        baseParts.push(part);
      }
    }
    return baseParts.join('/');
  }

  function bytesToBase64(uint8) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < uint8.length; i += chunk) {
      binary += String.fromCharCode.apply(null, uint8.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function sanitizeCssRules(rawCss) {
    return String(rawCss || '')
      .replace(/@import[^;]+;/gi, '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/javascript\s*:/gi, '');
  }

  function getZipEntry(entries, targetPath) {
    if (!targetPath) return null;
    if (entries.has(targetPath)) return entries.get(targetPath);
    const lower = String(targetPath).toLowerCase();
    for (const [k, v] of entries.entries()) {
      if (k.toLowerCase() === lower) return v;
    }
    return null;
  }

  async function buildChapterFromHtml(htmlStr, fallbackTitle, baseZipPath, imageDataMap) {
    const doc = new DOMParser().parseFromString(htmlStr, 'text/html');
    doc.querySelectorAll('script, style, nav[epub\\:type="landmarks"], iframe, object, embed').forEach((el) => el.remove());

    // Rewrite relative EPUB image paths to safe extracted data URIs
    if (imageDataMap && baseZipPath) {
      doc.querySelectorAll('img, image').forEach((img) => {
        const src = img.getAttribute('src') || img.getAttribute('xlink:href');
        if (!src) return;
        let decoded = src;
        try { decoded = decodeURIComponent(src); } catch (_) {}
        const resolved = resolveZipPath(baseZipPath, decoded);
        const mappedImg = imageDataMap.get(resolved) || imageDataMap.get(resolved.toLowerCase());
        if (mappedImg) {
          img.setAttribute('src', mappedImg);
        }
      });
    }

    const heading = doc.querySelector('h1, h2, h3, title');
    const title = heading ? heading.textContent.replace(/\s+/g, ' ').trim() : fallbackTitle;

    const rawBodyHtml = doc.body ? doc.body.innerHTML : htmlStr;
    const safeHtml = global.HelixSecurity.sanitizeBookHtml(rawBodyHtml, { allowBlobImages: true });

    const safeDoc = new DOMParser().parseFromString(safeHtml, 'text/html');
    const paragraphs = [];
    const richBlocks = [];
    safeDoc.querySelectorAll('figure, p, blockquote, li, h1, h2, h3, h4, aside, table, div').forEach((el) => {
      if (el.tagName === 'DIV' && el.querySelector('p, div, h1, h2, h3, blockquote, figure, table')) return;
      if (el.closest('figure') && el.tagName !== 'FIGURE') return;
      if (el.closest('table') && el.tagName !== 'TABLE') return;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const hasMedia = Boolean(el.querySelector('img'));
      if ((t.length > 0 && t !== title) || hasMedia) {
        const blockText = t || `[Illustration: ${el.querySelector('img')?.getAttribute('alt') || 'Figure'}]`;
        paragraphs.push(blockText);
        richBlocks.push({ text: blockText, html: el.outerHTML });
      }
    });

    if (paragraphs.length === 0) {
      const text = (safeDoc.body ? safeDoc.body.textContent : '').replace(/\s+/g, ' ').trim();
      if (text) {
        paragraphs.push(text);
        richBlocks.push({ text, html: `<p>${global.HelixSecurity.escapeHtml(text)}</p>` });
      }
    }
    if (paragraphs.length === 0 && !safeDoc.querySelector('img')) return null;

    return {
      title: title || fallbackTitle,
      paragraphs,
      richBlocks,
      html: safeHtml,
      wordCount: paragraphs.join(' ').split(/\s+/).filter(Boolean).length
    };
  }

  function stripDangerousXmlDeclarations(xml) {
    return String(xml || '').replace(/<!(?:DOCTYPE|ENTITY)[^>]*>/gi, '');
  }

  async function parseEpubFile(file) {
    const buf = await file.arrayBuffer();
    const entries = await readZipEntries(buf);

    const containerEntry = getZipEntry(entries, 'META-INF/container.xml');
    if (!containerEntry) throw new Error('Missing META-INF/container.xml in EPUB.');
    const containerXml = stripDangerousXmlDeclarations(await containerEntry.getText());
    const containerDoc = new DOMParser().parseFromString(containerXml, 'application/xml');
    const rootfileEl = containerDoc.querySelector('rootfile');
    const opfPath = rootfileEl ? rootfileEl.getAttribute('full-path') : '';
    const opfEntry = getZipEntry(entries, opfPath);
    if (!opfEntry) throw new Error('Cannot locate OPF package inside EPUB.');

    const opfXml = stripDangerousXmlDeclarations(await opfEntry.getText());
    const opfDoc = new DOMParser().parseFromString(opfXml, 'application/xml');

    const titleEl = opfDoc.querySelector('metadata title, dc\\:title');
    const creatorEl = opfDoc.querySelector('metadata creator, dc\\:creator');
    const langEl = opfDoc.querySelector('metadata language, dc\\:language');
    const title = (titleEl && titleEl.textContent.trim()) || file.name.replace(/\.epub$/i, '');
    const author = (creatorEl && creatorEl.textContent.trim()) || 'Imported Author';
    const language = (langEl && langEl.textContent.trim().toUpperCase()) || 'English';

    const manifest = new Map();
    const imageDataMap = new Map();
    const cssBuffers = [];
    let coverIdAttr = opfDoc.querySelector('metadata meta[name="cover"]')?.getAttribute('content') || '';
    let coverDataUrl = '';
    const MAX_INLINE_IMAGES = 40;

    for (const item of Array.from(opfDoc.querySelectorAll('manifest > item'))) {
      const id = item.getAttribute('id');
      const href = item.getAttribute('href');
      const mediaType = item.getAttribute('media-type') || '';
      const props = item.getAttribute('properties') || '';
      if (!id || !href) continue;
      let fullPath = resolveZipPath(opfPath, href);
      try { fullPath = decodeURIComponent(fullPath); } catch (_) {}
      manifest.set(id, { path: fullPath, mediaType });

      if (mediaType.startsWith('image/') && !mediaType.includes('svg')) {
        const isExplicitCover = (coverIdAttr && id === coverIdAttr) || /\bcover-image\b/i.test(props) || /cover/i.test(id + ' ' + href);
        if (isExplicitCover || imageDataMap.size < MAX_INLINE_IMAGES) {
          const imgEntry = getZipEntry(entries, fullPath);
          if (imgEntry && imgEntry.slice.byteLength < 1.5 * 1024 * 1024) {
            try {
              const bytes = await imgEntry.getBytes();
              const dataUri = `data:${mediaType};base64,${bytesToBase64(bytes)}`;
              imageDataMap.set(fullPath, dataUri);
              imageDataMap.set(fullPath.toLowerCase(), dataUri);
              if ((coverIdAttr && id === coverIdAttr) || /\bcover-image\b/i.test(props) || (!coverDataUrl && /cover/i.test(id + ' ' + href))) {
                coverDataUrl = dataUri;
              }
            } catch (_) {}
          }
        }
      } else if (mediaType === 'text/css' && cssBuffers.length < 10) {
        const cssEntry = getZipEntry(entries, fullPath);
        if (cssEntry) {
          try {
            cssBuffers.push(sanitizeCssRules(await cssEntry.getText()));
          } catch (_) {}
        }
      }
    }

    const spineRefs = Array.from(opfDoc.querySelectorAll('spine > itemref'))
      .map((ref) => ref.getAttribute('idref'))
      .filter(Boolean);

    const chapters = [];
    for (let i = 0; i < spineRefs.length; i++) {
      const meta = manifest.get(spineRefs[i]);
      if (!meta) continue;
      const entry = getZipEntry(entries, meta.path);
      if (!entry) continue;
      const html = await entry.getText();
      const ch = await buildChapterFromHtml(html, `Section ${chapters.length + 1}`, meta.path, imageDataMap);
      if (ch) {
        // Compute standard EPUB structural CFI spine reference (/6/{(i+1)*2}!)
        ch.cfiBase = `epubcfi(/6/${(i + 1) * 2}!)`;
        chapters.push(ch);
      }
      if (i % 10 === 9) await new Promise((r) => setTimeout(r, 0));
    }

    if (chapters.length === 0) throw new Error('No readable chapters extracted from EPUB.');
    return {
      title,
      author,
      language,
      topic: 'Fiction',
      format: 'epub',
      coverDataUrl,
      chapters,
      epubCss: cssBuffers.join('\n').slice(0, 32000),
      rawBuffer: buf
    };
  }

  async function parsePdfFile(file) {
    const pdfjs = await ensurePdfJsLoaded();
    const buf = await file.arrayBuffer();
    const loadingTask = pdfjs.getDocument({
      data: buf.slice(0),
      isEvalSupported: false,
      disableAutoFetch: true,
      disableStream: true
    });
    const pdfDoc = await loadingTask.promise;

    let metaTitle = '';
    let metaAuthor = '';
    try {
      const meta = await pdfDoc.getMetadata();
      metaTitle = (meta && meta.info && meta.info.Title) || '';
      metaAuthor = (meta && meta.info && meta.info.Author) || '';
    } catch (_) {}

    const baseTitle = metaTitle.trim() || file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
    const author = metaAuthor.trim() || 'Personal PDF Document';

    // Extract PDF outline (if present) or build page-grouped chapters + full search text index
    const numPages = pdfDoc.numPages || 1;
    const maxIndexPages = Math.min(numPages, 250);
    const pagesText = [];
    const statusEl = document.getElementById('import-file-status');
    for (let p = 1; p <= maxIndexPages; p++) {
      try {
        const page = await pdfDoc.getPage(p);
        const tc = await page.getTextContent();
        const text = tc.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
        pagesText.push({ page: p, text });
      } catch (_) {
        pagesText.push({ page: p, text: '' });
      }
      if (p % 15 === 0) {
        if (statusEl) statusEl.textContent = `Indexing PDF pages (${p}/${maxIndexPages})...`;
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    const chapters = pagesText.map((pt) => ({
      title: `Page ${pt.page}`,
      pdfPage: pt.page,
      paragraphs: pt.text ? [pt.text] : [`Page ${pt.page} (Rendered PDF Canvas)`],
      wordCount: pt.text ? pt.text.split(/\s+/).filter(Boolean).length : 0
    }));

    return {
      title: baseTitle,
      author,
      topic: 'Education',
      format: 'pdf',
      numPages,
      chapters,
      rawBuffer: buf
    };
  }

  async function parseHtmlEbook(htmlStr, baseTitle) {
    const doc = new DOMParser().parseFromString(htmlStr, 'text/html');
    const docTitle = (doc.querySelector('title, h1')?.textContent || '').replace(/\s+/g, ' ').trim() || baseTitle;
    doc.querySelectorAll('script, style, iframe, object, embed').forEach((el) => el.remove());

    const sections = Array.from(doc.querySelectorAll('section, article, div.chapter'));
    if (sections.length >= 2) {
      const chapters = [];
      for (let i = 0; i < sections.length; i++) {
        const ch = await buildChapterFromHtml(sections[i].innerHTML, `Section ${i + 1}`, '', null);
        if (ch && ch.paragraphs.length > 0) chapters.push(ch);
      }
      if (chapters.length > 0) return { title: docTitle, chapters };
    }

    const single = await buildChapterFromHtml(htmlStr, docTitle, '', null);
    return { title: docTitle, chapters: single ? [single] : [] };
  }

  function parseMarkdownText(mdText, fallbackTitle) {
    const lines = mdText.replace(/\r\n/g, '\n').split('\n');
    const chapters = [];
    let currentTitle = fallbackTitle || 'Document';
    let buffer = [];

    const flush = () => {
      const raw = buffer.join('\n').trim();
      if (!raw) return;
      const paras = raw
        .split(/\n{2,}/)
        .map((p) =>
          p
            .replace(/^>\s?/gm, '')
            .replace(/[*_`~]/g, '')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/\n+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        )
        .filter(Boolean);
      if (paras.length > 0) {
        chapters.push({
          title: currentTitle,
          paragraphs: paras,
          wordCount: paras.join(' ').split(/\s+/).filter(Boolean).length
        });
      }
      buffer = [];
    };

    for (const line of lines) {
      const m = line.match(/^#{1,3}\s+(.+)$/);
      if (m) {
        flush();
        currentTitle = m[1].trim();
      } else {
        buffer.push(line);
      }
    }
    flush();

    if (chapters.length === 0) {
      return global.HelixAPI.parseChaptersFromPlainText(mdText, fallbackTitle);
    }
    return chapters;
  }

  async function validateImportFile(file) {
    if (!file) throw new Error('No file selected.');
    const MAX_BYTES = 60 * 1024 * 1024;
    if (file.size <= 0) throw new Error('Selected file is empty (0 bytes).');
    if (file.size > MAX_BYTES) throw new Error('File exceeds the 60 MB safe browser import limit.');
    const name = file.name || 'Imported Book';
    const ext = name.split('.').pop().toLowerCase();
    const headBytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    if (ext === 'epub' && !(headBytes[0] === 0x50 && headBytes[1] === 0x4b)) {
      throw new Error('Invalid EPUB file header (expected ZIP archive signature).');
    }
    if (ext === 'pdf') {
      const sig = String.fromCharCode(...headBytes.slice(0, 5));
      if (sig !== '%PDF-') throw new Error('Invalid PDF header (expected %PDF- signature).');
    }
    return ext;
  }

  function findDuplicateImport(parsed, existingBooks = []) {
    const normTitle = String(parsed.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const normAuthor = String(parsed.author || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    return existingBooks.find((b) => {
      if (parsed.fileFingerprint && b.fileFingerprint === parsed.fileFingerprint) return true;
      const bt = String(b.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      const ba = String(b.author || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      return Boolean(normTitle && bt === normTitle && ba === normAuthor);
    }) || null;
  }

  async function importFile(file) {
    const name = file.name || 'Imported Book';
    const ext = await validateImportFile(file);
    const baseTitle = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const fingerprint = `${name.toLowerCase()}::${file.size}`;

    let result = null;
    if (ext === 'epub') result = await parseEpubFile(file);
    else if (ext === 'pdf') result = await parsePdfFile(file);
    else if (ext === 'html' || ext === 'htm') {
      const text = await file.text();
      const parsed = await parseHtmlEbook(text, baseTitle);
      result = {
        title: parsed.title || baseTitle,
        author: 'Personal Import',
        topic: 'Fiction',
        format: 'html',
        chapters: parsed.chapters
      };
    } else if (ext === 'md' || ext === 'markdown') {
      const text = await file.text();
      result = {
        title: baseTitle,
        author: 'Personal Import',
        topic: 'Education',
        format: 'markdown',
        chapters: parseMarkdownText(text, baseTitle)
      };
    } else if (ext === 'txt' || ext === 'text' || ext === 'log') {
      const text = await file.text();
      result = {
        title: baseTitle,
        author: 'Personal Import',
        topic: 'Fiction',
        format: 'txt',
        chapters: global.HelixAPI.parseChaptersFromPlainText(text, baseTitle)
      };
    }

    if (result) {
      result.fileFingerprint = fingerprint;
      return result;
    }

    throw new Error(`Unsupported file format ".${ext}". Please import .epub, .pdf, .html, .txt, or .md files.`);
  }

  function buildImportedBookObject({ title, author, language, topic, format, numPages, coverDataUrl, epubCss, chapters, rawBuffer, fileFingerprint }) {
    const id = `custom-${Date.now()}`;
    const totalWords = chapters.reduce(
      (acc, ch) => acc + (ch.wordCount || (ch.paragraphs || []).join(' ').split(/\s+/).filter(Boolean).length),
      0
    );
    const firstPara = (chapters[0] && chapters[0].paragraphs[0]) || '';
    const fmtUpper = (format || 'TXT').toUpperCase();
    if (global.HelixTelemetry) {
      global.HelixTelemetry.emit('SUCCESS', 'Importer', 'BOOK_IMPORT', `Parsed ${fmtUpper} personal import (${numPages || chapters.length} sections)`, {
        meta: { format: fmtUpper, chapterCount: chapters.length, totalWords }
      });
    }

    return {
      id,
      title: title || 'Imported Book',
      author: author || 'Personal Import',
      genre: topic || 'Fiction',
      topic: topic || 'Fiction',
      continent: 'Personal',
      reading_level: 'General',
      year: new Date().getFullYear(),
      language: language || 'English',
      pages: numPages || Math.max(1, Math.round(totalWords / 250)),
      availableFormats: ['In-App Reader', fmtUpper],
      availabilityStatus: 'full_text',
      fullTextAvailable: true,
      public_domain: true,
      isCustom: true,
      importFormat: format || 'txt',
      fileFingerprint: fileFingerprint || '',
      hasBinaryFile: Boolean(rawBuffer),
      epubCss: epubCss || '',
      coverUrl: coverDataUrl || '',
      cover_url: coverDataUrl || '',
      coverSource: coverDataUrl ? 'Embedded EPUB Cover' : 'Typography Fallback',
      coverAttribution: coverDataUrl ? 'Extracted from local EPUB package' : '',
      description: `Personal imported ${fmtUpper} edition (${numPages ? numPages + ' pages' : chapters.length + ' chapters'}, ~${totalWords.toLocaleString()} words).`,
      summary: `Personal imported ${fmtUpper} edition (${numPages ? numPages + ' pages' : chapters.length + ' chapters'}, ~${totalWords.toLocaleString()} words).`,
      excerpt: firstPara.slice(0, 320) + (firstPara.length > 320 ? '...' : ''),
      chapters,
      keywords: ['imported', (format || 'ebook').toLowerCase()],
      dictionary: {},
      source: `Personal ${fmtUpper} Library`,
      contentSource: `Personal ${fmtUpper} Library`,
      copyrightStatus: 'Personal Copy',
      licenceInfo: 'Personal Imported Document (Stored Privately in IndexedDB)',
      readingProgress: 0,
      _rawBuffer: rawBuffer || null
    };
  }

  global.HelixImporter = {
    ensurePdfJsLoaded,
    validateImportFile,
    findDuplicateImport,
    importFile,
    buildImportedBookObject
  };
})(window);
