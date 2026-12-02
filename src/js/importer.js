/* ==========================================================================
   Helix Reader v2 — Personal Ebook & Document Importer
   Supports drag-and-drop / file picker for .epub, .txt, .md, .html + paste.
   Uses native browser DecompressionStream for zero-dependency EPUB parsing.
   ========================================================================== */
(function (global) {
  'use strict';

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser does not support DecompressionStream for compressed EPUB archives.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(out);
  }

  async function readZipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    // Locate End of Central Directory (0x06054b50) scanning backwards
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
    let cdOffset = view.getUint32(eocdOffset + 16, true);
    const entries = new Map();
    const dec = new TextDecoder('utf-8');

    for (let idx = 0; idx < totalEntries; idx++) {
      if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
      const compressionMethod = view.getUint16(cdOffset + 10, true);
      const compressedSize = view.getUint32(cdOffset + 20, true);
      const nameLen = view.getUint16(cdOffset + 28, true);
      const extraLen = view.getUint16(cdOffset + 30, true);
      const commentLen = view.getUint16(cdOffset + 32, true);
      const localHeaderOffset = view.getUint32(cdOffset + 42, true);

      const fileName = dec.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
      cdOffset += 46 + nameLen + extraLen + commentLen;

      if (fileName.endsWith('/')) continue;

      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compressedSize);

      entries.set(fileName, {
        method: compressionMethod,
        slice,
        async getText() {
          const raw = this.method === 0 ? this.slice : (this.method === 8 ? await inflateRaw(this.slice) : null);
          if (!raw) throw new Error(`Unsupported ZIP compression method ${this.method}`);
          return new TextDecoder('utf-8').decode(raw);
        }
      });
    }
    return entries;
  }

  function resolveZipPath(baseFile, relPath) {
    const cleanRel = relPath.split('#')[0];
    if (!baseFile.includes('/')) return cleanRel;
    const baseParts = baseFile.split('/');
    baseParts.pop();
    for (const part of cleanRel.split('/')) {
      if (part === '..') baseParts.pop();
      else if (part !== '.' && part !== '') baseParts.push(part);
    }
    return baseParts.join('/');
  }

  function htmlToChapter(htmlStr, fallbackTitle) {
    const doc = new DOMParser().parseFromString(htmlStr, 'text/html');
    doc.querySelectorAll('script, style, nav').forEach((el) => el.remove());
    const heading = doc.querySelector('h1, h2, h3, title');
    const title = heading ? heading.textContent.replace(/\s+/g, ' ').trim() : fallbackTitle;
    const paragraphs = [];
    doc.querySelectorAll('p, blockquote, li, h1, h2, h3, h4, div').forEach((el) => {
      if (el.tagName === 'DIV' && el.querySelector('p, div, h1, h2, h3')) return;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length > 0 && t !== title) paragraphs.push(t);
    });
    if (paragraphs.length === 0) {
      const text = (doc.body ? doc.body.textContent : '').replace(/\s+/g, ' ').trim();
      if (text) paragraphs.push(text);
    }
    return paragraphs.length > 0 ? { title: title || fallbackTitle, paragraphs } : null;
  }

  async function parseEpubFile(file) {
    const buf = await file.arrayBuffer();
    const entries = await readZipEntries(buf);

    const containerEntry = entries.get('META-INF/container.xml');
    if (!containerEntry) throw new Error('Missing META-INF/container.xml in EPUB.');
    const containerXml = await containerEntry.getText();
    const containerDoc = new DOMParser().parseFromString(containerXml, 'application/xml');
    const rootfileEl = containerDoc.querySelector('rootfile');
    const opfPath = rootfileEl ? rootfileEl.getAttribute('full-path') : '';
    const opfEntry = entries.get(opfPath);
    if (!opfEntry) throw new Error('Cannot locate OPF package inside EPUB.');

    const opfXml = await opfEntry.getText();
    const opfDoc = new DOMParser().parseFromString(opfXml, 'application/xml');

    const titleEl = opfDoc.querySelector('metadata title, dc\\:title');
    const creatorEl = opfDoc.querySelector('metadata creator, dc\\:creator');
    const title = (titleEl && titleEl.textContent.trim()) || file.name.replace(/\.epub$/i, '');
    const author = (creatorEl && creatorEl.textContent.trim()) || 'Imported Author';

    const manifest = new Map();
    opfDoc.querySelectorAll('manifest > item').forEach((item) => {
      const id = item.getAttribute('id');
      const href = item.getAttribute('href');
      if (id && href) manifest.set(id, decodeURIComponent(resolveZipPath(opfPath, href)));
    });

    const spineRefs = Array.from(opfDoc.querySelectorAll('spine > itemref'))
      .map((ref) => ref.getAttribute('idref'))
      .filter(Boolean);

    const chapters = [];
    for (let i = 0; i < spineRefs.length; i++) {
      const path = manifest.get(spineRefs[i]);
      if (!path) continue;
      const entry = entries.get(path);
      if (!entry) continue;
      const html = await entry.getText();
      const ch = htmlToChapter(html, `Section ${chapters.length + 1}`);
      if (ch && ch.paragraphs.length > 0) chapters.push(ch);
    }

    if (chapters.length === 0) throw new Error('No readable chapters extracted from EPUB.');
    return { title, author, topic: 'Imported EPUB', chapters };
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
      if (paras.length > 0) chapters.push({ title: currentTitle, paragraphs: paras });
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

  async function importFile(file) {
    const name = file.name || 'Imported Book';
    const ext = name.split('.').pop().toLowerCase();
    const baseTitle = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

    if (ext === 'epub') {
      return await parseEpubFile(file);
    }
    if (ext === 'html' || ext === 'htm') {
      const text = await file.text();
      const ch = htmlToChapter(text, baseTitle);
      return {
        title: ch ? ch.title : baseTitle,
        author: 'Personal Import',
        topic: 'Imported HTML',
        chapters: ch ? [ch] : []
      };
    }
    if (ext === 'md' || ext === 'markdown') {
      const text = await file.text();
      return {
        title: baseTitle,
        author: 'Personal Import',
        topic: 'Markdown Notes',
        chapters: parseMarkdownText(text, baseTitle)
      };
    }
    if (ext === 'txt' || ext === 'text' || ext === 'log') {
      const text = await file.text();
      return {
        title: baseTitle,
        author: 'Personal Import',
        topic: 'Personal Document',
        chapters: global.HelixAPI.parseChaptersFromPlainText(text, baseTitle)
      };
    }

    throw new Error(`Unsupported file format ".${ext}". Please import .epub, .txt, .md, or .html files.`);
  }

  function buildImportedBookObject({ title, author, topic, chapters }) {
    const totalWords = chapters.reduce(
      (acc, ch) => acc + ch.paragraphs.join(' ').split(/\s+/).filter(Boolean).length,
      0
    );
    const firstPara = (chapters[0] && chapters[0].paragraphs[0]) || '';

    return {
      id: `custom-${Date.now()}`,
      title: title || 'Imported Book',
      author: author || 'Personal Import',
      topic: topic || 'Custom',
      continent: 'Personal',
      reading_level: 'General',
      year: new Date().getFullYear(),
      language: 'English',
      pages: Math.max(1, Math.round(totalWords / 250)),
      rating: 5.0,
      public_domain: true,
      isCustom: true,
      cover_url: '',
      summary: `Personal imported book (${chapters.length} chapter${chapters.length > 1 ? 's' : ''}, ~${totalWords.toLocaleString()} words).`,
      excerpt: firstPara.slice(0, 320) + (firstPara.length > 320 ? '...' : ''),
      chapters,
      keywords: ['imported', (topic || 'custom').toLowerCase()],
      dictionary: {},
      source: 'Personal Imported Library'
    };
  }

  global.HelixImporter = {
    importFile,
    buildImportedBookObject
  };
})(window);
