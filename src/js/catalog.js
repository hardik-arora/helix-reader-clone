/* ==========================================================================
   Helix Reader v2 — Curated Catalog & Author Directory
   ========================================================================== */
(function (global) {
  'use strict';

  const CONTINENT_AUTHORS = {
    Africa: ['Chinua Achebe', 'Wole Soyinka', 'Naguib Mahfouz', 'Chimamanda Ngozi Adichie', 'Ngũgĩ wa Thiong\'o'],
    Asia: ['Rabindranath Tagore', 'Sun Tzu', 'Kalidasa', 'R. K. Narayan', 'Lao Tzu', 'Murasaki Shikibu', 'Haruki Murakami'],
    Europe: ['Jane Austen', 'Leo Tolstoy', 'Fyodor Dostoevsky', 'Mary Shelley', 'Charles Darwin', 'Marcus Aurelius', 'Plato', 'William Shakespeare', 'Arthur Conan Doyle', 'Lewis Carroll', 'Niccolò Machiavelli', 'Bram Stoker', 'Oscar Wilde', 'Charlotte Brontë', 'Homer', 'Friedrich Nietzsche', 'Immanuel Kant', 'George Orwell', 'Franz Kafka', 'Stephen Hawking', 'Adam Smith', 'Karl Marx', 'Sigmund Freud', 'Euclid', 'Richard Dawkins'],
    'North America': ['Herman Melville', 'Henry David Thoreau', 'Charlotte Perkins Gilman', 'Mark Twain', 'Harper Lee', 'F. Scott Fitzgerald', 'Carl Sagan', 'Rachel Carson', 'Walter Isaacson', 'James D. Watson', 'Howard Zinn', 'Jared Diamond', 'Ron Chernow', 'Malcolm X', 'Marshall McLuhan'],
    'South America': ['Gabriel García Márquez', 'Jorge Luis Borges', 'Pablo Neruda', 'Isabel Allende'],
    Oceania: ['Katherine Mansfield', 'Patrick White', 'Peter Carey']
  };

  const FAMOUS_AUTHORS = [
    {
      name: 'Jane Austen',
      initials: 'JA',
      era: '1775–1817 · England',
      bio: 'Master of Regency social realism whose witty, sharply observed novels redefined English fiction.',
      color: '#831843',
      image: 'https://covers.openlibrary.org/a/olid/OL21594A-M.jpg'
    },
    {
      name: 'Leo Tolstoy',
      initials: 'LT',
      era: '1828–1910 · Russia',
      bio: 'Russian novelist and moral philosopher renowned for sweeping historical epics like War and Peace and Anna Karenina.',
      color: '#1e3a8a',
      image: 'https://covers.openlibrary.org/a/olid/OL26783A-M.jpg'
    },
    {
      name: 'Mary Shelley',
      initials: 'MS',
      era: '1797–1851 · England',
      bio: 'Pioneering author of Frankenstein, blending Gothic atmosphere with enduring questions on science and humanity.',
      color: '#312e81',
      image: 'https://covers.openlibrary.org/a/olid/OL25342A-M.jpg'
    },
    {
      name: 'Marcus Aurelius',
      initials: 'MA',
      era: '121–180 AD · Rome',
      bio: 'Roman emperor and Stoic philosopher whose private Meditations offer timeless guidance on resilience and duty.',
      color: '#14532d',
      image: 'https://covers.openlibrary.org/a/olid/OL133986A-M.jpg'
    },
    {
      name: 'Rabindranath Tagore',
      initials: 'RT',
      era: '1861–1941 · India',
      bio: 'Nobel laureate poet, playwright, and philosopher whose lyrical Gitanjali bridges Indian spiritual heritage and world literature.',
      color: '#7c2d12',
      image: 'https://covers.openlibrary.org/a/olid/OL118345A-M.jpg'
    },
    {
      name: 'Charles Darwin',
      initials: 'CD',
      era: '1809–1882 · England',
      bio: 'Naturalist and biologist whose On the Origin of Species transformed modern understanding of life on Earth.',
      color: '#064e3b',
      image: 'https://covers.openlibrary.org/a/olid/OL18182A-M.jpg'
    },
    {
      name: 'Arthur Conan Doyle',
      initials: 'AD',
      era: '1859–1930 · Scotland',
      bio: 'Physician and writer who created Sherlock Holmes, setting the gold standard for detective fiction.',
      color: '#1e293b',
      image: 'https://covers.openlibrary.org/a/olid/OL27248A-M.jpg'
    },
    {
      name: 'Carl Sagan',
      initials: 'CS',
      era: '1934–1996 · United States',
      bio: 'Astronomer and science communicator whose Cosmos inspired millions to explore the universe.',
      color: '#4c1d95',
      image: 'https://covers.openlibrary.org/a/olid/OL450295A-M.jpg'
    }
  ];

  function inferContinent(author) {
    const a = (author || '').toLowerCase();
    for (const [continent, list] of Object.entries(CONTINENT_AUTHORS)) {
      if (list.some((name) => a.includes(name.toLowerCase()))) return continent;
    }
    return 'Global';
  }

  function parseCsvFallback(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (c === '"' && next === '"') {
          field += '"';
          i++;
        } else if (c === '"') {
          inQuotes = false;
        } else {
          field += c;
        }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === ',') {
        row.push(field);
        field = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && next === '\n') i++;
        row.push(field);
        if (row.some((v) => v.trim() !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += c;
      }
    }
    if (field || row.length) {
      row.push(field);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
    }
    if (rows.length < 2) return [];
    const headers = rows[0].map((h) => h.trim());
    return rows.slice(1).map((cols) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] !== undefined ? cols[idx] : '';
      });
      return obj;
    });
  }

  function normalizeBook(raw, index = 0) {
    const title = String(raw.title || 'Untitled').trim();
    const author = String(raw.author || 'Unknown Author').trim();
    const topic = String(raw.topic || raw.category || 'General').trim();
    let dict = raw.dictionary || {};
    if (typeof dict === 'string') {
      try { dict = JSON.parse(dict); } catch (_) { dict = {}; }
    }
    let keywords = raw.keywords || [];
    if (typeof keywords === 'string') {
      keywords = keywords.split(',').map((k) => k.trim()).filter(Boolean);
    }
    const yearNum = parseInt(raw.published_year || raw.year, 10);
    const pagesNum = parseInt(raw.pages || raw.page_count, 10);
    const ratingNum = parseFloat(raw.rating);

    const isPublicDomain = Boolean(raw.public_domain || raw.gutenberg_id || raw.wikisource_title || (!isNaN(yearNum) && yearNum < 1928));
    const formats = Array.isArray(raw.availableFormats) ? [...raw.availableFormats] : ['In-App Reader'];
    if (raw.format && !formats.includes(raw.format)) formats.push(raw.format);
    if (raw.gutenberg_id && !formats.includes('EPUB')) formats.push('EPUB', 'Plain Text');

    return {
      id: raw.id || raw.resource_id || `cat-${index + 1}`,
      title,
      author,
      topic,
      continent: raw.continent || inferContinent(author),
      reading_level: raw.reading_level || raw.level || 'High School',
      year: !isNaN(yearNum) ? yearNum : 1900,
      language: raw.language || raw.lang || 'English',
      pages: !isNaN(pagesNum) && pagesNum > 0 ? pagesNum : 240,
      isbn: String(raw.isbn || '').trim(),
      olid: String(raw.olid || '').trim(),
      gutenberg_id: raw.gutenberg_id || null,
      wikisource_title: raw.wikisource_title || '',
      archive_id: raw.archive_id || '',
      public_domain: isPublicDomain,
      availableFormats: formats,
      copyright: isPublicDomain ? 'Public Domain' : 'Copyrighted (Preview / Borrow Only)',
      cover_url: raw.cover_url || raw.cover || '',
      summary: String(raw.summary || raw.description || '').trim(),
      excerpt: String(raw.excerpt || '').trim(),
      keywords,
      dictionary: dict,
      source: raw.source || (raw.wikisource_title ? 'Wikisource' : (raw.gutenberg_id ? 'Project Gutenberg' : 'Curated Catalog')),
      addedOrder: index
    };
  }

  async function loadCatalog() {
    const byTitle = new Map();

    const mergeRecord = (item, idx) => {
      const norm = normalizeBook(item, idx);
      const key = norm.title.toLowerCase().replace(/[^a-z0-9]+/g, '');
      const existing = byTitle.get(key);
      if (!existing) {
        byTitle.set(key, norm);
      } else {
        byTitle.set(key, {
          ...existing,
          ...norm,
          id: existing.id,
          gutenberg_id: existing.gutenberg_id || norm.gutenberg_id,
          wikisource_title: existing.wikisource_title || norm.wikisource_title,
          archive_id: existing.archive_id || norm.archive_id,
          public_domain: existing.public_domain || norm.public_domain,
          excerpt: norm.excerpt || existing.excerpt,
          summary: norm.summary.length > existing.summary.length ? norm.summary : existing.summary,
          dictionary: Object.keys(existing.dictionary || {}).length >= Object.keys(norm.dictionary || {}).length ? existing.dictionary : norm.dictionary,
          cover_url: existing.cover_url || norm.cover_url
        });
      }
    };

    try {
      const pdRes = await fetch('data/public_domain_catalog.json');
      if (pdRes.ok) {
        const pdData = await pdRes.json();
        pdData.forEach((b, i) => mergeRecord(b, i));
      }
    } catch (e) {
      console.warn('Public domain catalog load warning:', e);
    }

    try {
      const jsonRes = await fetch('books.json');
      if (jsonRes.ok) {
        const jsonData = await jsonRes.json();
        jsonData.forEach((b, i) => mergeRecord(b, i + 100));
      }
    } catch (e) {
      console.warn('books.json load warning:', e);
    }

    try {
      const csvRes = await fetch('digital_library_starter.csv');
      if (csvRes.ok) {
        const csvText = await csvRes.text();
        let rows = [];
        if (global.Papa && typeof global.Papa.parse === 'function') {
          rows = global.Papa.parse(csvText, { header: true, skipEmptyLines: true }).data || [];
        } else {
          rows = parseCsvFallback(csvText);
        }
        rows.filter((r) => r.title && r.title.trim()).forEach((r, i) => mergeRecord(r, i + 200));
      }
    } catch (e) {
      console.warn('CSV load warning:', e);
    }

    return Array.from(byTitle.values());
  }

  global.HelixCatalog = {
    FAMOUS_AUTHORS,
    loadCatalog,
    normalizeBook,
    inferContinent
  };
})(window);
