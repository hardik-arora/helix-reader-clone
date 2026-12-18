/* ==========================================================================
   Helix Reader — Canonical Book Data Model, 16-Category Taxonomy & Catalog
   ========================================================================== */
(function (global) {
  'use strict';

  const SUPPORTED_GENRES = [
    'Fiction',
    'Philosophy',
    'Psychology',
    'History',
    'Science',
    'Technology',
    'Poetry',
    'Mystery',
    'Adventure',
    'Romance',
    'Horror',
    'Biography',
    'Economics',
    'Education',
    'Children\'s Literature',
    'World Literature'
  ];

  const CONTINENT_AUTHORS = {
    Africa: ['Chinua Achebe', 'Wole Soyinka', 'Naguib Mahfouz', 'Chimamanda Ngozi Adichie', 'Ngũgĩ wa Thiong\'o', 'Nelson Mandela'],
    Asia: ['Rabindranath Tagore', 'Sun Tzu', 'Kalidasa', 'R. K. Narayan', 'Lao Tzu', 'Murasaki Shikibu', 'Haruki Murakami', 'Rudyard Kipling'],
    Europe: ['Jane Austen', 'Leo Tolstoy', 'Fyodor Dostoevsky', 'Mary Shelley', 'Charles Darwin', 'Marcus Aurelius', 'Plato', 'William Shakespeare', 'Arthur Conan Doyle', 'Lewis Carroll', 'Niccolò Machiavelli', 'Bram Stoker', 'Oscar Wilde', 'Charlotte Brontë', 'Homer', 'Friedrich Nietzsche', 'Immanuel Kant', 'George Orwell', 'Franz Kafka', 'Stephen Hawking', 'Adam Smith', 'Karl Marx', 'Sigmund Freud', 'Euclid', 'Richard Dawkins', 'Robert Louis Stevenson', 'Wilkie Collins', 'H. G. Wells', 'Albert Einstein', 'Miguel de Cervantes', 'Henry James'],
    'North America': ['Herman Melville', 'Henry David Thoreau', 'Charlotte Perkins Gilman', 'Mark Twain', 'Harper Lee', 'F. Scott Fitzgerald', 'Carl Sagan', 'Rachel Carson', 'Walter Isaacson', 'James D. Watson', 'Howard Zinn', 'Jared Diamond', 'Ron Chernow', 'Malcolm X', 'Marshall McLuhan', 'John Dewey', 'William James', 'Walt Whitman', 'Frederick Douglass'],
    'South America': ['Gabriel García Márquez', 'Jorge Luis Borges', 'Pablo Neruda', 'Isabel Allende'],
    Oceania: ['Katherine Mansfield', 'Patrick White', 'Peter Carey']
  };

  const FAMOUS_AUTHORS = [
    { name: 'Jane Austen', initials: 'JA', era: '1775–1817 · England', bio: 'Master of Regency social realism whose witty, sharply observed novels redefined English fiction.', color: '#6b2c3e', image: 'https://covers.openlibrary.org/a/olid/OL21594A-M.jpg' },
    { name: 'Mary Shelley', initials: 'MS', era: '1797–1851 · England', bio: 'Pioneering author of Frankenstein, blending Gothic atmosphere with enduring questions on science and humanity.', color: '#2b3a4a', image: 'https://covers.openlibrary.org/a/olid/OL25342A-M.jpg' },
    { name: 'Marcus Aurelius', initials: 'MA', era: '121–180 AD · Rome', bio: 'Roman emperor and Stoic philosopher whose private Meditations offer timeless guidance on resilience and duty.', color: '#1b4d3e', image: 'https://covers.openlibrary.org/a/olid/OL133986A-M.jpg' },
    { name: 'Rabindranath Tagore', initials: 'RT', era: '1861–1941 · India', bio: 'Nobel laureate poet, playwright, and philosopher whose lyrical Gitanjali bridges Indian heritage and world literature.', color: '#7c3f23', image: 'https://covers.openlibrary.org/a/olid/OL118345A-M.jpg' },
    { name: 'Charles Darwin', initials: 'CD', era: '1809–1882 · England', bio: 'Naturalist and biologist whose On the Origin of Species transformed modern understanding of life on Earth.', color: '#224a38', image: 'https://covers.openlibrary.org/a/olid/OL18182A-M.jpg' },
    { name: 'Arthur Conan Doyle', initials: 'AD', era: '1859–1930 · Scotland', bio: 'Physician and writer who created Sherlock Holmes, setting the gold standard for detective fiction.', color: '#2e3440', image: 'https://covers.openlibrary.org/a/olid/OL27248A-M.jpg' },
    { name: 'Frederick Douglass', initials: 'FD', era: '1818–1895 · United States', bio: 'Orator, writer, and statesman whose autobiography remains a landmark of American literature and abolition.', color: '#3e2c23', image: '' },
    { name: 'Murasaki Shikibu', initials: 'MS', era: 'c. 973–1014 · Japan', bio: 'Heian-era Japanese author of The Tale of Genji, celebrated as one of the world\'s earliest great novels.', color: '#4a2e4b', image: '' }
  ];

  function inferContinent(author) {
    const a = (author || '').toLowerCase();
    for (const [continent, list] of Object.entries(CONTINENT_AUTHORS)) {
      if (list.some((name) => a.includes(name.toLowerCase()))) return continent;
    }
    return 'Global';
  }

  const COUNTRY_SIGNALS = {
    'United Kingdom': ['united kingdom', 'england', 'london', 'britain', 'british', 'scotland', 'victorian', 'regency', 'austen', 'dickens', 'shelley', 'shakespeare', 'doyle', 'bronte', 'brontë', 'wells', 'orwell', 'darwin', 'stevenson', 'wilde', 'collins', 'adam smith', 'hawking'],
    'United States': ['united states', 'america', 'american', 'new york', 'boston', 'california', 'melville', 'thoreau', 'twain', 'whitman', 'douglass', 'fitzgerald', 'harper lee', 'sagan', 'carson', 'isaacson', 'dewey', 'william james', 'gilman'],
    France: ['france', 'french', 'paris', 'verne', 'hugo', 'dumas', 'flaubert', 'balzac', 'voltaire', 'rousseau', 'zola', 'proust', 'baudelaire', 'descartes', 'montaigne'],
    Germany: ['germany', 'german', 'berlin', 'prussia', 'goethe', 'kafka', 'nietzsche', 'kant', 'hegel', 'schopenhauer', 'freud', 'einstein', 'grimm', 'hesse', 'mann'],
    Russia: ['russia', 'russian', 'moscow', 'petersburg', 'tolstoy', 'dostoevsky', 'dostoyevsky', 'chekhov', 'gogol', 'turgenev', 'pushkin', 'nabokov', 'bulgakov'],
    Japan: ['japan', 'japanese', 'tokyo', 'kyoto', 'heian', 'murasaki', 'shikibu', 'murakami', 'natsume', 'soseki', 'akutagawa', 'dazai', 'mishima', 'nitobe'],
    India: ['india', 'indian', 'bengal', 'sanskrit', 'hindi', 'tagore', 'kalidasa', 'gandhi', 'nehru', 'narayan', 'upani', 'bhagavad', 'vedas'],
    Italy: ['italy', 'italian', 'florence', 'venice', 'rome', 'machiavelli', 'dante', 'boccaccio', 'petrarch', 'pirandello', 'galileo'],
    Spain: ['spain', 'spanish', 'madrid', 'cervantes', 'quixote', 'lorca', 'unamuno', 'calderón'],
    'Greece & Rome': ['greece', 'greek', 'roman', 'rome', 'athens', 'plato', 'aristotle', 'homer', 'marcus aurelius', 'seneca', 'epictetus', 'euclid', 'sophocles', 'euripides', 'thucydides', 'herodotus', 'cicero', 'virgil', 'ovid'],
    Ireland: ['ireland', 'irish', 'dublin', 'joyce', 'yeats', 'swift', 'bram stoker', 'oscar wilde', 'shaw'],
    China: ['china', 'chinese', 'peking', 'beijing', 'sun tzu', 'lao tzu', 'confucius', 'zhuangzi', 'lu xun', 'cao xueqin'],
    Africa: ['africa', 'african', 'egypt', 'nigeria', 'kenya', 'south africa', 'achebe', 'soyinka', 'mahfouz', 'adichie', 'mandela', 'ngũgĩ', 'ngugi'],
    'Latin America': ['latin america', 'argentina', 'colombia', 'chile', 'mexico', 'brazil', 'marquez', 'márquez', 'borges', 'neruda', 'allende', 'machado de assis']
  };

  function inferOriginCountry(bookOrAuthor, fallbackLang = '', extraText = '') {
    if (bookOrAuthor && typeof bookOrAuthor === 'object' && bookOrAuthor.originCountry) {
      return bookOrAuthor.originCountry;
    }
    const hay = typeof bookOrAuthor === 'object'
      ? `${bookOrAuthor.author || ''} ${bookOrAuthor.publisher || ''} ${(bookOrAuthor.keywords || []).join(' ')} ${(bookOrAuthor.subjects || []).join(' ')} ${bookOrAuthor.description || ''} ${bookOrAuthor.title || ''}`.toLowerCase()
      : `${bookOrAuthor || ''} ${extraText || ''}`.toLowerCase();
    for (const [country, signals] of Object.entries(COUNTRY_SIGNALS)) {
      if (signals.some((sig) => hay.includes(sig))) return country;
    }
    const langLower = String(typeof bookOrAuthor === 'object' ? (bookOrAuthor.language || '') : fallbackLang).toLowerCase();
    if (langLower === 'french') return 'France';
    if (langLower === 'german') return 'Germany';
    if (langLower === 'russian') return 'Russia';
    if (langLower === 'japanese') return 'Japan';
    if (langLower === 'hindi') return 'India';
    if (langLower === 'italian') return 'Italy';
    if (langLower === 'spanish') return 'Spain';
    if (langLower === 'latin' || langLower === 'greek') return 'Greece & Rome';
    if (langLower === 'chinese') return 'China';
    return '';
  }

  function mapToCanonicalGenre(rawTopic, title = '') {
    const t = String(rawTopic || '').trim();
    const tLower = t.toLowerCase();
    const titleLower = String(title || '').toLowerCase();

    if (SUPPORTED_GENRES.includes(t)) return t;
    if (titleLower.includes('wealth of nations') || titleLower.includes('kapital')) return 'Economics';
    if (titleLower.includes('interpretation of dreams')) return 'Psychology';
    if (/psycholog|dream|mind|cognitive/i.test(tLower)) return 'Psychology';
    if (/econom|wealth|market|finance/i.test(tLower)) return 'Economics';
    if (/educat|pedagog|school|learning/i.test(tLower)) return 'Education';
    if (/child|juvenile|fairy|wonderland|jungle book/i.test(tLower)) return 'Children\'s Literature';
    if (/horror|ghost|vampire|gothic/i.test(tLower)) return 'Horror';
    if (/mystery|detective|crime/i.test(tLower)) return 'Mystery';
    if (/adventure|voyage|pirate|expedition/i.test(tLower)) return 'Adventure';
    if (/romance|love story/i.test(tLower)) return 'Romance';
    if (/poet|verse|lyric|sonnet/i.test(tLower)) return 'Poetry';
    if (/world|epic|translated|japanese|spanish|chinese/i.test(tLower)) return 'World Literature';
    if (/philosoph|ethic|stoic|politic|metaphys/i.test(tLower)) return 'Philosophy';
    if (/histor|civiliz|war|empire/i.test(tLower)) return 'History';
    if (/biograph|memoir|autobiograph/i.test(tLower)) return 'Biography';
    if (/tech|comput|algorithm|software|media/i.test(tLower)) return 'Technology';
    if (/scien|biolog|physic|astron|math|relativity/i.test(tLower)) return 'Science';
    return 'Fiction';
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
        if (c === '"' && next === '"') { field += '"'; i++; }
        else if (c === '"') inQuotes = false;
        else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && next === '\n') i++;
        row.push(field);
        if (row.some((v) => v.trim() !== '')) rows.push(row);
        row = []; field = '';
      } else field += c;
    }
    if (field || row.length) {
      row.push(field);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
    }
    if (rows.length < 2) return [];
    const headers = rows[0].map((h) => h.trim());
    return rows.slice(1).map((cols) => {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = cols[idx] !== undefined ? cols[idx] : ''; });
      return obj;
    });
  }

  const LANGUAGE_MAP = {
    en: 'English', eng: 'English', english: 'English',
    fr: 'French', fre: 'French', fra: 'French', french: 'French',
    es: 'Spanish', spa: 'Spanish', spanish: 'Spanish',
    de: 'German', ger: 'German', deu: 'German', german: 'German',
    it: 'Italian', ita: 'Italian', italian: 'Italian',
    pt: 'Portuguese', por: 'Portuguese', portuguese: 'Portuguese',
    ru: 'Russian', rus: 'Russian', russian: 'Russian',
    ar: 'Arabic', ara: 'Arabic', arabic: 'Arabic',
    la: 'Latin', lat: 'Latin', latin: 'Latin',
    el: 'Greek', gre: 'Greek', grc: 'Greek', ell: 'Greek', greek: 'Greek',
    zh: 'Chinese', chi: 'Chinese', zho: 'Chinese', chinese: 'Chinese',
    ja: 'Japanese', jpn: 'Japanese', japanese: 'Japanese',
    hi: 'Hindi', hin: 'Hindi', hindi: 'Hindi',
    ko: 'Korean', kor: 'Korean', korean: 'Korean',
    nl: 'Dutch', dut: 'Dutch', nld: 'Dutch', dutch: 'Dutch',
    pl: 'Polish', pol: 'Polish', polish: 'Polish',
    sv: 'Swedish', swe: 'Swedish', swedish: 'Swedish'
  };

  const LANG_TO_ISO = {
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
    hindi: { ol: 'hin', bcp: 'hi' },
    korean: { ol: 'kor', bcp: 'ko' },
    dutch: { ol: 'dut', bcp: 'nl' },
    polish: { ol: 'pol', bcp: 'pl' },
    swedish: { ol: 'swe', bcp: 'sv' }
  };

  function getLanguageIso(raw) {
    const norm = normalizeLanguageCode(raw).toLowerCase();
    return LANG_TO_ISO[norm] || null;
  }

  function normalizeLanguageCode(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean) return 'English';
    return LANGUAGE_MAP[clean] || (clean.charAt(0).toUpperCase() + clean.slice(1));
  }

  function validateAvailabilitySource(book, proposedStatus) {
    if (!book) return 'unavailable';
    if (book.isCustom || (Array.isArray(book.chapters) && book.chapters.length > 0)) return 'full_text';
    if (proposedStatus === 'full_text') {
      const hasValidContentSource = Boolean(
        book.verifiedComplete ||
        (book.bundledChapters && book.bundledChapters > 0) ||
        book.gutenbergId ||
        book.gutenberg_id ||
        book.wikisourceTitle ||
        book.wikisource_title ||
        book.remotePdfUrl ||
        book.standardEbooksRepo ||
        (book.public_domain && (book.archiveId || book.archive_id))
      );
      if (!hasValidContentSource) {
        if (book.openAccessUrl) return 'open_access';
        if (book.archiveId || book.archive_id) return 'externally_borrowable';
        if (book.purchaseUrl) return 'purchase_available';
        if (book.googleInfoUrl || book.previewLink || book.excerpt) return 'preview_only';
        return 'unavailable';
      }
    }
    if (proposedStatus === 'open_access') {
      const hasOa = Boolean(book.openAccessUrl || book.ol_work_url || book.doiUrl || book.public_domain);
      if (!hasOa) return 'unavailable';
    }
    return proposedStatus;
  }

  function determineAvailability(raw, yearNum) {
    if (raw.isCustom) return 'full_text';
    const isPd = Boolean(raw.public_domain || raw.gutenberg_id || raw.wikisource_title || (!isNaN(yearNum) && yearNum < 1928));
    if (raw.availabilityStatus) {
      return validateAvailabilitySource(raw, raw.availabilityStatus);
    }
    if (isPd && (raw.wikisource_title || raw.gutenberg_id || raw.archive_id)) {
      return 'full_text';
    }
    if (raw.openAccessUrl) {
      return 'open_access';
    }
    if (raw.archive_id) {
      return 'externally_borrowable';
    }
    if (raw.purchaseUrl) {
      return 'purchase_available';
    }
    if (raw.googleInfoUrl || raw.previewLink || raw.excerpt) {
      return 'preview_only';
    }
    return 'unavailable';
  }

  /**
   * Maps a normalized book record into the 8-state clarity taxonomy required
   * across Browse, Search, and Book Detail views while keeping internal filters compatible.
   */
  function getAvailabilityLabel(book) {
    if (!book) return 'Metadata Only';
    if (book.isCustom || book.availabilityStatus === 'imported') return 'Personal Import';
    if (book.availabilityStatus === 'full_text') {
      return (book.public_domain && !book.verifiedComplete && !book.bundledChapters && !book.verifiedRemoteContent)
        ? 'Public Domain'
        : 'Full Book Available';
    }
    if (book.availabilityStatus === 'open_access' || ((book.contentSource || '').includes('DOAB') && book.availabilityStatus !== 'unavailable')) {
      return 'Open Access';
    }
    if (book.public_domain && (book.gutenbergId || book.wikisourceTitle || book.archiveId)) return 'Public Domain';
    if (book.availabilityStatus === 'externally_borrowable' || book.archiveId) return 'Borrow Available';
    if (book.availabilityStatus === 'purchase_available') return 'Purchase Available';
    if (book.availabilityStatus === 'preview_only' || book.availabilityStatus === 'preview') return 'Preview Available';
    if (book.availabilityStatus === 'unavailable') return 'Metadata Only';
    if (book.purchaseUrl) return 'Purchase Available';
    if (book.googleInfoUrl || book.previewLink || book.excerpt) return 'Preview Available';
    return 'Metadata Only';
  }

  function normalizeBook(raw, index = 0) {
    const title = String(raw.title || 'Untitled').trim();
    const author = String(raw.author || 'Unknown Author').trim();
    const genre = mapToCanonicalGenre(raw.genre || raw.topic || raw.category, title);
    let dict = raw.dictionary || {};
    if (typeof dict === 'string') {
      try { dict = JSON.parse(dict); } catch (_) { dict = {}; }
    }
    let keywords = raw.keywords || [];
    if (typeof keywords === 'string') {
      keywords = keywords.split(',').map((k) => k.trim()).filter(Boolean);
    }

    const yearNum = parseInt(raw.publicationYear || raw.published_year || raw.year, 10);
    const pubYear = !isNaN(yearNum) ? yearNum : 1900;
    const pagesNum = parseInt(raw.pages || raw.page_count, 10);
    const availabilityStatus = validateAvailabilitySource(raw, raw.availabilityStatus || determineAvailability(raw, pubYear));
    const fullTextAvailable = availabilityStatus === 'full_text';
    const isPublicDomain = raw.public_domain === false
      ? false
      : Boolean(raw.public_domain || raw.gutenberg_id || raw.wikisource_title || (!isNaN(yearNum) && yearNum < 1928));

    const formats = Array.isArray(raw.availableFormats) ? [...raw.availableFormats] : [];
    if (fullTextAvailable && !formats.includes('In-App Reader')) formats.push('In-App Reader');
    if (raw.format && !formats.includes(raw.format)) formats.push(raw.format);
    if (raw.gutenberg_id) {
      if (!formats.includes('EPUB')) formats.push('EPUB');
      if (!formats.includes('Plain Text')) formats.push('Plain Text');
    }
    if (formats.length === 0) formats.push(availabilityStatus === 'externally_borrowable' ? 'Open Library Borrow' : 'Web Preview');

    const copyrightStatus = raw.copyrightStatus || (raw.isCustom
      ? 'Personal'
      : (isPublicDomain ? 'Public Domain' : 'Copyrighted'));
    const copyrightScope = raw.copyrightScope || (isPublicDomain
      ? (pubYear < 1900 ? 'Public Domain Worldwide' : 'Public Domain in US (pre-1928); verify local copyright term')
      : 'In Copyright');
    const licenceInfo = raw.licenceInfo || (
      raw.isCustom
        ? 'Personal Imported Copy (Local Browser Storage)'
        : (isPublicDomain
            ? `${copyrightScope} · Open Access Edition`
            : 'In Copyright — Preview or Library Borrow Only')
    );

    const contentSource = raw.contentSource || raw.source || (
      raw.isCustom
        ? 'Personal Imported Library'
        : (raw.wikisource_title ? 'Wikisource' : (raw.gutenberg_id ? 'Project Gutenberg' : (raw.archive_id ? 'Internet Archive' : 'Open Library')))
    );

    const coverId = raw.coverId || raw.cover_id || null;
    const olid = String(raw.olid || '').trim();
    const editionId = String(raw.editionId || olid || (raw.gutenberg_id ? `PG-${raw.gutenberg_id}` : '') || '').trim();
    const coverUrl = raw.coverUrl || raw.cover_url || raw.cover || (coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg?default=false` : '');
    const coverSource = raw.coverSource || raw.cover_source || (coverUrl.includes('books.google.com') ? 'Google Books' : (coverUrl.includes('gutenberg.org') ? 'Project Gutenberg' : (coverUrl ? 'Open Library' : 'Typography Fallback')));
    const description = String(raw.description || raw.summary || '').trim();

    return {
      id: raw.id || raw.resource_id || `cat-${index + 1}`,
      title,
      author,
      translator: String(raw.translator || '').trim(),
      publisher: String(raw.publisher || '').trim(),
      description,
      summary: description,
      coverUrl,
      cover_url: coverUrl,
      coverSource,
      coverAttribution: raw.coverAttribution || (coverSource === 'Open Library' ? 'Cover via Open Library Covers API' : `Cover via ${coverSource}`),
      coverId,
      editionId,
      isbn: String(raw.isbn || '').trim(),
      olid,
      gutenbergId: raw.gutenbergId || raw.gutenberg_id || null,
      gutenberg_id: raw.gutenbergId || raw.gutenberg_id || null,
      wikisourceTitle: raw.wikisourceTitle || raw.wikisource_title || '',
      wikisource_title: raw.wikisourceTitle || raw.wikisource_title || '',
      archiveId: raw.archiveId || raw.archive_id || '',
      archive_id: raw.archiveId || raw.archive_id || '',
      publicationYear: pubYear,
      year: pubYear,
      language: normalizeLanguageCode(raw.language || raw.lang || 'English'),
      genre,
      topic: genre,
      continent: raw.continent || inferContinent(author),
      originCountry: raw.originCountry || inferOriginCountry({ title, author, publisher: raw.publisher || '', keywords, subjects: raw.subjects || [], description, language: normalizeLanguageCode(raw.language || raw.lang || 'English') }),
      verifiedRemoteContent: Boolean(raw.verifiedRemoteContent),
      reading_level: raw.reading_level || raw.level || 'High School',
      pages: !isNaN(pagesNum) && pagesNum > 0 ? pagesNum : 240,
      availableFormats: formats,
      availabilityStatus,
      fullTextAvailable,
      availabilityLabel: getAvailabilityLabel({
        isCustom: Boolean(raw.isCustom),
        availabilityStatus,
        contentSource,
        public_domain: isPublicDomain,
        verifiedComplete: Boolean(raw.verifiedComplete),
        bundledChapters: raw.bundledChapters || 0,
        verifiedRemoteContent: Boolean(raw.verifiedRemoteContent),
        gutenbergId: raw.gutenbergId || raw.gutenberg_id || null,
        wikisourceTitle: raw.wikisourceTitle || raw.wikisource_title || '',
        archiveId: raw.archiveId || raw.archive_id || '',
        openAccessUrl: raw.openAccessUrl || '',
        doiUrl: raw.doiUrl || '',
        purchaseUrl: raw.purchaseUrl || '',
        googleInfoUrl: raw.googleInfoUrl || '',
        previewLink: raw.previewLink || '',
        excerpt: raw.excerpt || ''
      }),
      public_domain: isPublicDomain,
      verifiedComplete: Boolean(raw.verifiedComplete),
      bundledChapters: Number(raw.bundledChapters || 0),
      contentSource,
      source: contentSource,
      remotePdfUrl: String(raw.remotePdfUrl || '').trim(),
      standardEbooksRepo: String(raw.standardEbooksRepo || '').trim(),
      copyrightStatus,
      copyrightScope,
      licenceInfo,
      fullTextBundle: raw.fullTextBundle || (isPublicDomain && raw.id ? `data/books/${raw.id}.json` : ''),
      readingProgress: 0,
      excerpt: String(raw.excerpt || '').trim(),
      purchaseUrl: String(raw.purchaseUrl || '').trim(),
      priceLabel: String(raw.priceLabel || '').trim(),
      openAccessUrl: String(raw.openAccessUrl || '').trim(),
      doiUrl: String(raw.doiUrl || '').trim(),
      googleInfoUrl: String(raw.googleInfoUrl || '').trim(),
      ol_work_url: String(raw.ol_work_url || '').trim(),
      previewLink: String(raw.previewLink || '').trim(),
      keywords,
      dictionary: dict,
      isCustom: Boolean(raw.isCustom),
      addedOrder: index
    };
  }

  async function loadCatalog() {
    const byKey = new Map();
    const seenIsbns = new Map();

    const mergeRecord = (item, idx) => {
      const norm = normalizeBook(item, idx);
      const titleAuthorKey = `${norm.title.toLowerCase().replace(/[^a-z0-9]+/g, '')}::${norm.author.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
      const titleOnlyKey = norm.title.toLowerCase().replace(/[^a-z0-9]+/g, '');
      const existing = byKey.get(titleAuthorKey) || byKey.get(titleOnlyKey) || (norm.isbn ? seenIsbns.get(norm.isbn) : null);

      if (!existing) {
        byKey.set(titleAuthorKey, norm);
        byKey.set(titleOnlyKey, norm);
        if (norm.isbn) seenIsbns.set(norm.isbn, norm);
      } else {
        const merged = {
          ...existing,
          ...norm,
          id: existing.id,
          genre: existing.public_domain ? existing.genre : (norm.genre || existing.genre),
          topic: existing.public_domain ? existing.topic : (norm.topic || existing.topic),
          olid: existing.olid || norm.olid,
          editionId: existing.editionId || norm.editionId,
          coverId: existing.coverId || norm.coverId,
          coverUrl: existing.coverUrl || norm.coverUrl,
          cover_url: existing.coverUrl || norm.coverUrl,
          coverSource: existing.coverUrl ? existing.coverSource : norm.coverSource,
          coverAttribution: existing.coverUrl ? existing.coverAttribution : norm.coverAttribution,
          gutenbergId: existing.gutenbergId || norm.gutenbergId,
          gutenberg_id: existing.gutenbergId || norm.gutenbergId,
          wikisourceTitle: existing.wikisourceTitle || norm.wikisourceTitle,
          wikisource_title: existing.wikisourceTitle || norm.wikisourceTitle,
          archiveId: existing.archiveId || norm.archiveId,
          archive_id: existing.archiveId || norm.archiveId,
          public_domain: existing.public_domain || norm.public_domain,
          fullTextAvailable: existing.fullTextAvailable || norm.fullTextAvailable,
          availabilityStatus: existing.fullTextAvailable ? 'full_text' : norm.availabilityStatus,
          contentSource: existing.public_domain ? existing.contentSource : (norm.contentSource || existing.contentSource),
          source: existing.public_domain ? existing.source : (norm.source || existing.source),
          copyrightStatus: existing.public_domain ? existing.copyrightStatus : norm.copyrightStatus,
          copyrightScope: existing.public_domain ? existing.copyrightScope : norm.copyrightScope,
          licenceInfo: existing.public_domain ? existing.licenceInfo : norm.licenceInfo,
          translator: existing.translator || norm.translator,
          fullTextBundle: existing.fullTextBundle || norm.fullTextBundle,
          availableFormats: existing.public_domain ? existing.availableFormats : norm.availableFormats,
          excerpt: norm.excerpt || existing.excerpt,
          description: norm.description.length > existing.description.length ? norm.description : existing.description,
          summary: norm.description.length > existing.description.length ? norm.description : existing.description,
          dictionary: Object.keys(existing.dictionary || {}).length >= Object.keys(norm.dictionary || {}).length ? existing.dictionary : norm.dictionary
        };
        byKey.set(titleAuthorKey, merged);
        byKey.set(titleOnlyKey, merged);
        if (merged.isbn) seenIsbns.set(merged.isbn, merged);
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
        const rows = (global.Papa && typeof global.Papa.parse === 'function')
          ? (global.Papa.parse(csvText, { header: true, skipEmptyLines: true }).data || [])
          : parseCsvFallback(csvText);
        rows.filter((r) => r.title && r.title.trim()).forEach((r, i) => mergeRecord(r, i + 200));
      }
    } catch (e) {
      console.warn('CSV load warning:', e);
    }

    let manifest = {};
    try {
      const manRes = await fetch('data/books/manifest.json');
      if (manRes.ok) manifest = await manRes.json();
    } catch (_) {}

    const catalogList = Array.from(new Set(byKey.values()));
    for (const book of catalogList) {
      const m = manifest[book.id];
      if (m && m.verifiedComplete) {
        book.fullTextBundle = m.file;
        book.verifiedComplete = true;
        book.bundledWordCount = m.wordCount || 0;
        book.bundledChapters = m.chapterCount || 0;
        book.fullTextAvailable = true;
        book.availabilityStatus = 'full_text';
        if (m.copyrightScope) {
          book.copyrightScope = m.copyrightScope;
        }
      } else if (book.public_domain && !book.wikisourceTitle && !book.archiveId) {
        book.fullTextBundle = '';
        if (!book.gutenbergId) {
          book.fullTextAvailable = false;
          book.availabilityStatus = 'externally_borrowable';
        }
      }
      book.availabilityLabel = getAvailabilityLabel(book);
    }
    return catalogList;
  }

  global.HelixCatalog = {
    SUPPORTED_GENRES,
    FAMOUS_AUTHORS,
    loadCatalog,
    normalizeBook,
    getAvailabilityLabel,
    normalizeLanguageCode,
    getLanguageIso,
    validateAvailabilitySource,
    mapToCanonicalGenre,
    inferContinent,
    inferOriginCountry
  };
})(window);
