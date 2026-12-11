/* ==========================================================================
   Helix Reader V3 — Feature 3: Reading Passport (World Literature Map)
   Strict factual separation of:
     1) Author Nationality / Heritage
     2) Original Publication Origin
     3) Narrative / Fictional Setting (or Non-Fiction Subject Context)
   Tracks ONLY genuinely completed books (App.state.completed) — zero fabricated
   geography or completed stamps.
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml, sanitizeUrl } = global.HelixSecurity;

  // Map country pins on Equirectangular-proportioned SVG viewBox (960 x 440)
  const WORLD_LOCATIONS = [
    { id: 'US', label: 'United States', continent: 'North America', x: 185, y: 156, languages: ['English'] },
    { id: 'CA', label: 'Canada', continent: 'North America', x: 188, y: 105, languages: ['English', 'French'] },
    { id: 'LATAM', label: 'Latin America', continent: 'South America', x: 268, y: 298, languages: ['Spanish', 'Portuguese'] },
    { id: 'UK', label: 'United Kingdom', continent: 'Europe', x: 452, y: 108, languages: ['English'] },
    { id: 'IE', label: 'Ireland', continent: 'Europe', x: 432, y: 112, languages: ['English'] },
    { id: 'FR', label: 'France', continent: 'Europe', x: 468, y: 132, languages: ['French'] },
    { id: 'ES', label: 'Spain', continent: 'Europe', x: 446, y: 152, languages: ['Spanish'] },
    { id: 'DK', label: 'Denmark', continent: 'Europe', x: 492, y: 96, languages: ['Danish', 'English'] },
    { id: 'CH', label: 'Switzerland', continent: 'Europe', x: 486, y: 134, languages: ['German', 'French'] },
    { id: 'DE', label: 'Germany & Austria', continent: 'Europe', x: 504, y: 116, languages: ['German'] },
    { id: 'NL', label: 'Netherlands', continent: 'Europe', x: 480, y: 112, languages: ['Dutch'] },
    { id: 'IT', label: 'Italy / Rome', continent: 'Europe', x: 506, y: 154, languages: ['Italian', 'Latin'] },
    { id: 'RO', label: 'Romania', continent: 'Europe', x: 540, y: 138, languages: ['Romanian', 'English'] },
    { id: 'GR', label: 'Greece', continent: 'Europe', x: 536, y: 165, languages: ['Greek'] },
    { id: 'RU', label: 'Russia', continent: 'Europe', x: 615, y: 96, languages: ['Russian'] },
    { id: 'EG', label: 'Egypt', continent: 'Africa', x: 554, y: 196, languages: ['Greek', 'Arabic'] },
    { id: 'ZA', label: 'South Africa', continent: 'Africa', x: 542, y: 344, languages: ['English'] },
    { id: 'IL', label: 'Israel', continent: 'Asia', x: 576, y: 184, languages: ['Hebrew', 'English'] },
    { id: 'IN', label: 'India', continent: 'Asia', x: 690, y: 204, languages: ['Bengali', 'Hindi', 'English'] },
    { id: 'CN', label: 'China', continent: 'Asia', x: 758, y: 168, languages: ['Chinese'] },
    { id: 'JP', label: 'Japan', continent: 'Asia', x: 838, y: 158, languages: ['Japanese'] },
    { id: 'AU', label: 'Oceania', continent: 'Oceania', x: 822, y: 342, languages: ['English'] }
  ];

  const LOC_BY_ID = new Map(WORLD_LOCATIONS.map((l) => [l.id, l]));

  // Strictly curated factual literary geography per canonical catalog ID
  const BOOK_GEO_REGISTRY = {
    'RES-FIC-0020': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1813)', settingCountries: ['UK'], settingLabel: 'Hertfordshire & Derbyshire, England', origLang: 'English' },
    'RES-FIC-0021': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1818)', settingCountries: ['CH', 'DE', 'UK'], settingLabel: 'Geneva (Switzerland), Ingolstadt (Germany), Scotland & Arctic', origLang: 'English' },
    'RES-MYS-0041': { authorCountry: 'UK', authorLabel: 'United Kingdom (Scotland)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1892)', settingCountries: ['UK'], settingLabel: 'London & English countryside', origLang: 'English' },
    'RES-CHD-0042': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1865)', settingCountries: ['UK'], settingLabel: 'Oxford / Fictional Wonderland (Fantasy)', origLang: 'English' },
    'RES-PHI-0013': { authorCountry: 'IT', authorLabel: 'Roman Empire (Italy / Carnuntum)', pubCountry: 'IT', pubLabel: 'Roman Empire (2nd c. CE; first printed Zurich 1559)', settingCountries: [], settingLabel: 'Non-fiction philosophical journal (Danube frontier / Rome)', origLang: 'Greek' },
    'RES-PHI-0037': { authorCountry: 'CN', authorLabel: 'Ancient China', pubCountry: 'CN', pubLabel: 'Ancient China (Spring & Autumn / Warring States period)', settingCountries: [], settingLabel: 'Non-fiction military treatise (Ancient China context)', origLang: 'Chinese' },
    'RES-POE-0034': { authorCountry: 'IN', authorLabel: 'India (Bengal)', pubCountry: 'UK', pubLabel: 'London (India Society 1912; Bengali original Kolkata 1910)', settingCountries: [], settingLabel: 'Lyric devotional poetry (Bengal tradition)', origLang: 'Bengali' },
    'RES-FIC-0034': { authorCountry: 'IN', authorLabel: 'India (Bengal)', pubCountry: 'UK', pubLabel: 'London (India Society 1912; Bengali original Kolkata 1910)', settingCountries: [], settingLabel: 'Lyric devotional poetry (Bengal tradition)', origLang: 'Bengali' },
    'RES-PHI-0016': { authorCountry: 'IT', authorLabel: 'Italy (Republic of Florence)', pubCountry: 'IT', pubLabel: 'Rome / Florence, Italy (1532)', settingCountries: [], settingLabel: 'Non-fiction political treatise (Renaissance Italy context)', origLang: 'Italian' },
    'RES-PHI-0012': { authorCountry: 'GR', authorLabel: 'Classical Greece (Athens)', pubCountry: 'GR', pubLabel: 'Athens, Classical Greece (c. 380 BCE)', settingCountries: ['GR'], settingLabel: 'Piraeus, Classical Athens (Philosophical Dialogue)', origLang: 'Greek' },
    'RES-SCI-0002': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1859)', settingCountries: [], settingLabel: 'Non-fiction scientific treatise', origLang: 'English' },
    'RES-PHI-0039': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'Boston, United States (1854)', settingCountries: ['US'], settingLabel: 'Walden Pond, Massachusetts (Non-fiction memoir)', origLang: 'English' },
    'RES-FIC-0022': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'UK', pubLabel: 'London & New York (1851)', settingCountries: ['US'], settingLabel: 'Nantucket, New Bedford & Pacific Ocean', origLang: 'English' },
    'RES-FIC-0035': { authorCountry: 'GR', authorLabel: 'Ancient Greece (Ionia tradition)', pubCountry: 'GR', pubLabel: 'Ancient Greece (oral epic; c. 8th c. BCE)', settingCountries: ['GR', 'IT'], settingLabel: 'Ithaca & Mediterranean Sea (Mythic Greece)', origLang: 'Greek' },
    'RES-HOR-0043': { authorCountry: 'IE', authorLabel: 'Ireland (Bram Stoker)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1897)', settingCountries: ['RO', 'UK'], settingLabel: 'Transylvania (Romania), Whitby & London (UK)', origLang: 'English' },
    'RES-FIC-0044': { authorCountry: 'IE', authorLabel: 'Ireland (Oscar Wilde)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1890)', settingCountries: ['UK'], settingLabel: 'Victorian London, England', origLang: 'English' },
    'RES-ROM-0045': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1847)', settingCountries: ['UK'], settingLabel: 'Northern England (Lowood & Thornfield)', origLang: 'English' },
    'RES-PSY-0046': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'Boston, United States (1892)', settingCountries: ['US'], settingLabel: 'Colonial estate, New England (USA)', origLang: 'English' },
    'RES-EDU-0047': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, United States (1916)', settingCountries: [], settingLabel: 'Non-fiction educational philosophy', origLang: 'English' },
    'RES-CHD-0048': { authorCountry: 'UK', authorLabel: 'United Kingdom (born in Bombay, India)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1894)', settingCountries: ['IN'], settingLabel: 'Seoni, Madhya Pradesh, India', origLang: 'English' },
    'RES-ADV-0049': { authorCountry: 'UK', authorLabel: 'United Kingdom (Scotland)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1883)', settingCountries: ['UK'], settingLabel: 'Bristol, England & Fictional Treasure Island', origLang: 'English' },
    'RES-HOR-0050': { authorCountry: 'US', authorLabel: 'United States / United Kingdom', pubCountry: 'UK', pubLabel: 'New York & London (1898)', settingCountries: ['UK'], settingLabel: 'Bly country house, Essex, England', origLang: 'English' },
    'RES-MYS-0051': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1868)', settingCountries: ['UK', 'IN'], settingLabel: 'Yorkshire, London & historical Indian prologue', origLang: 'English' },
    'RES-PSY-0052': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, United States (1890)', settingCountries: [], settingLabel: 'Non-fiction psychology textbook', origLang: 'English' },
    'RES-WLD-0053': { authorCountry: 'ES', authorLabel: 'Spain', pubCountry: 'ES', pubLabel: 'Madrid, Spain (1605)', settingCountries: ['ES'], settingLabel: 'La Mancha, Aragon & Catalonia, Spain', origLang: 'Spanish' },
    'RES-WLD-0054': { authorCountry: 'JP', authorLabel: 'Japan (Heian Court)', pubCountry: 'JP', pubLabel: 'Heian-kyō (Kyoto), Japan (c. 1008)', settingCountries: ['JP'], settingLabel: 'Heian Imperial Court (Kyoto), Japan', origLang: 'Japanese' },
    'RES-POE-0055': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'Brooklyn, New York (1855)', settingCountries: ['US'], settingLabel: 'American landscapes & New York (Poetry)', origLang: 'English' },
    'RES-PHI-0031': { authorCountry: 'UK', authorLabel: 'United Kingdom (Scotland)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1776)', settingCountries: [], settingLabel: 'Non-fiction economics treatise', origLang: 'English' },
    'RES-SCI-0033': { authorCountry: 'DE', authorLabel: 'Austria (Moravia / Vienna)', pubCountry: 'DE', pubLabel: 'Leipzig & Vienna (1899)', settingCountries: [], settingLabel: 'Non-fiction psychoanalytic treatise', origLang: 'German' },
    'RES-SCI-0056': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1895)', settingCountries: ['UK'], settingLabel: 'Richmond, England & Far-Future Earth', origLang: 'English' },
    'RES-SCI-0057': { authorCountry: 'DE', authorLabel: 'Germany / Switzerland / United States', pubCountry: 'DE', pubLabel: 'Braunschweig, Germany (1916)', settingCountries: [], settingLabel: 'Non-fiction physics exposition', origLang: 'German' },
    'RES-BIO-0058': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'Boston, United States (1845)', settingCountries: ['US'], settingLabel: 'Maryland & Massachusetts, USA (Memoir)', origLang: 'English' },
    'RES-DRA-0010': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (c. 1600)', settingCountries: ['DK'], settingLabel: 'Elsinore (Helsingør), Denmark', origLang: 'English' },
    'RES-FIC-0059': { authorCountry: 'RU', authorLabel: 'Russia', pubCountry: 'RU', pubLabel: 'Saint Petersburg, Russia (1866)', settingCountries: ['RU'], settingLabel: 'Saint Petersburg, Russia', origLang: 'Russian' },
    'RES-FIC-0060': { authorCountry: 'RU', authorLabel: 'Russia', pubCountry: 'RU', pubLabel: 'Saint Petersburg / Moscow, Russia (1880)', settingCountries: ['RU'], settingLabel: 'Skotoprigonyevsk (Provincial Russia)', origLang: 'Russian' },
    'RES-FIC-0061': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1861)', settingCountries: ['UK'], settingLabel: 'Kent marshes & London, England', origLang: 'English' },
    'RES-ROM-0062': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1847)', settingCountries: ['UK'], settingLabel: 'Yorkshire moors, England', origLang: 'English' },
    'RES-SCI-0063': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1898)', settingCountries: ['UK'], settingLabel: 'Surrey & London, England', origLang: 'English' },
    'RES-ADV-0064': { authorCountry: 'FR', authorLabel: 'France', pubCountry: 'FR', pubLabel: 'Paris, France (1844)', settingCountries: ['FR', 'IT'], settingLabel: 'Marseille, Château d’If, Rome & Paris', origLang: 'French' },
    'RES-ADV-0065': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'UK', pubLabel: 'London & Hartford (1876)', settingCountries: ['US'], settingLabel: 'St. Petersburg, Missouri (Mississippi River, USA)', origLang: 'English' },
    'RES-CHD-0066': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'Boston, United States (1868)', settingCountries: ['US'], settingLabel: 'Concord, Massachusetts, USA', origLang: 'English' },
    'RES-SCI-0001': { authorCountry: 'UK', authorLabel: 'United Kingdom (England)', pubCountry: 'US', pubLabel: 'New York & London (1988)', settingCountries: [], settingLabel: 'Non-fiction cosmology', origLang: 'English' },
    'RES-SCI-0003': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, USA (1980)', settingCountries: [], settingLabel: 'Non-fiction astronomy & planetary science', origLang: 'English' },
    'RES-SCI-0004': { authorCountry: 'UK', authorLabel: 'United Kingdom (born in Kenya)', pubCountry: 'UK', pubLabel: 'Oxford, United Kingdom (1976)', settingCountries: [], settingLabel: 'Non-fiction evolutionary biology', origLang: 'English' },
    'RES-SCI-0005': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, USA (1968)', settingCountries: ['UK'], settingLabel: 'Cavendish Laboratory, Cambridge (Scientific memoir)', origLang: 'English' },
    'RES-SCI-0006': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'Boston, USA (1962)', settingCountries: [], settingLabel: 'Non-fiction environmental science', origLang: 'English' },
    'RES-HIS-0007': { authorCountry: 'IL', authorLabel: 'Israel', pubCountry: 'IL', pubLabel: 'Israel (Hebrew 2011; English 2014)', settingCountries: [], settingLabel: 'Non-fiction macrohistory', origLang: 'Hebrew' },
    'RES-HIS-0008': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, USA (1997)', settingCountries: [], settingLabel: 'Non-fiction world history', origLang: 'English' },
    'RES-HIS-0009': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, USA (1980)', settingCountries: ['US'], settingLabel: 'United States history (Non-fiction)', origLang: 'English' },
    'RES-HIS-0010': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, USA (1960)', settingCountries: ['DE'], settingLabel: 'Historical account of Germany (Non-fiction)', origLang: 'English' },
    'RES-HIS-0011': { authorCountry: 'NL', authorLabel: 'Germany / Netherlands', pubCountry: 'NL', pubLabel: 'Amsterdam, Netherlands (1947)', settingCountries: ['NL'], settingLabel: 'Secret Annex, Amsterdam, Netherlands (Diary)', origLang: 'Dutch' },
    'RES-PHI-0014': { authorCountry: 'DE', authorLabel: 'Germany', pubCountry: 'DE', pubLabel: 'Leipzig, Germany (1886)', settingCountries: [], settingLabel: 'Non-fiction philosophy', origLang: 'German' },
    'RES-PHI-0015': { authorCountry: 'DE', authorLabel: 'Germany (Königsberg, Prussia)', pubCountry: 'DE', pubLabel: 'Riga / Prussia (1781)', settingCountries: [], settingLabel: 'Non-fiction epistemology treatise', origLang: 'German' },
    'RES-FIC-0017': { authorCountry: 'UK', authorLabel: 'United Kingdom (born in India)', pubCountry: 'UK', pubLabel: 'London, United Kingdom (1949)', settingCountries: ['UK'], settingLabel: 'Airstrip One (Fictional London, Oceania)', origLang: 'English' },
    'RES-FIC-0018': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'Philadelphia, USA (1960)', settingCountries: ['US'], settingLabel: 'Maycomb, Alabama, USA', origLang: 'English' },
    'RES-FIC-0019': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, USA (1925)', settingCountries: ['US'], settingLabel: 'Long Island & New York City, USA', origLang: 'English' },
    'RES-BIO-0028': { authorCountry: 'ZA', authorLabel: 'South Africa', pubCountry: 'US', pubLabel: 'South Africa / Boston (1994)', settingCountries: ['ZA'], settingLabel: 'Transkei, Johannesburg & Robben Island, South Africa (Memoir)', origLang: 'English' },
    'RES-BIO-0029': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, USA (1965)', settingCountries: ['US'], settingLabel: 'United States (Autobiography)', origLang: 'English' },
    'RES-BIO-0030': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, USA (2004)', settingCountries: ['US'], settingLabel: 'United States (Biography)', origLang: 'English' },
    'RES-PHI-0032': { authorCountry: 'DE', authorLabel: 'Germany', pubCountry: 'DE', pubLabel: 'Hamburg, Germany (1867)', settingCountries: [], settingLabel: 'Non-fiction political economy', origLang: 'German' },
    'RES-SCI-0038': { authorCountry: 'GR', authorLabel: 'Ancient Greece (Hellenistic Alexandria)', pubCountry: 'EG', pubLabel: 'Alexandria, Ptolemaic Egypt (c. 300 BCE)', settingCountries: [], settingLabel: 'Non-fiction geometry treatise', origLang: 'Greek' },
    'RES-TEC-0040': { authorCountry: 'CA', authorLabel: 'Canada', pubCountry: 'CA', pubLabel: 'Toronto / New York (1964)', settingCountries: [], settingLabel: 'Non-fiction media theory', origLang: 'English' },
    'RES-TEC-0023': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'United States (1975)', settingCountries: [], settingLabel: 'Non-fiction software engineering', origLang: 'English' },
    'RES-TEC-0024': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'United States (2008)', settingCountries: [], settingLabel: 'Non-fiction software engineering', origLang: 'English' },
    'RES-TEC-0025': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'Cambridge, Massachusetts (1990)', settingCountries: [], settingLabel: 'Non-fiction computer science', origLang: 'English' },
    'RES-TEC-0026': { authorCountry: 'US', authorLabel: 'United States / Switzerland (Gang of Four)', pubCountry: 'US', pubLabel: 'United States (1994)', settingCountries: [], settingLabel: 'Non-fiction computer science', origLang: 'English' },
    'RES-BIO-0027': { authorCountry: 'US', authorLabel: 'United States', pubCountry: 'US', pubLabel: 'New York, USA (2011)', settingCountries: ['US'], settingLabel: 'California, USA (Biography)', origLang: 'English' }
  };

  const UI = {
    selectedCountryId: 'All',
    originLens: 'all', // 'all' | 'author' | 'publication' | 'setting'
    languageFilter: 'All',
    liveCountryResults: [],
    isLoadingLive: false
  };

  function getApp() {
    return global.HelixApp;
  }

  function getBookGeo(book) {
    if (!book) return null;
    const reg = BOOK_GEO_REGISTRY[book.id];
    if (reg) {
      return {
        verified: true,
        authorCountry: reg.authorCountry,
        authorLabel: reg.authorLabel,
        pubCountry: reg.pubCountry,
        pubLabel: reg.pubLabel,
        settingCountries: reg.settingCountries || [],
        settingLabel: reg.settingLabel,
        origLang: reg.origLang || book.language || 'English',
        continent: LOC_BY_ID.get(reg.authorCountry)?.continent || book.continent || 'Global'
      };
    }
    return {
      verified: false,
      authorCountry: '',
      authorLabel: 'Author Nationality Not Verified',
      pubCountry: '',
      pubLabel: book.publisher ? `${book.publisher} (Publication Country Unverified)` : 'Publication Origin Not Verified',
      settingCountries: [],
      settingLabel: 'Narrative Setting Not Verified',
      origLang: book.language || 'Unspecified',
      continent: book.continent && book.continent !== 'Global' ? book.continent : 'Unspecified'
    };
  }

  function bookMatchesCountryAndLens(book, countryId, lens) {
    const g = getBookGeo(book);
    if (!g || !g.verified) return false;
    if (countryId === 'All') return true;
    if (lens === 'author') return g.authorCountry === countryId;
    if (lens === 'publication') return g.pubCountry === countryId;
    if (lens === 'setting') return g.settingCountries.includes(countryId);
    return g.authorCountry === countryId || g.pubCountry === countryId || g.settingCountries.includes(countryId);
  }

  function calculatePassportStats(allBooks, st) {
    const completedIds = Array.isArray(st.completed) ? st.completed : [];
    const completedBooks = completedIds.map((id) => allBooks.find((b) => b.id === id)).filter(Boolean);

    const stampedCountries = new Map();
    const stampedContinents = new Set();
    const stampedLanguages = new Set();

    completedBooks.forEach((b) => {
      const g = getBookGeo(b);
      if (g && g.verified) {
        if (g.authorCountry) {
          if (!stampedCountries.has(g.authorCountry)) stampedCountries.set(g.authorCountry, []);
          stampedCountries.get(g.authorCountry).push({ book: b, role: 'Author Origin', geo: g });
        }
        if (g.pubCountry && g.pubCountry !== g.authorCountry) {
          if (!stampedCountries.has(g.pubCountry)) stampedCountries.set(g.pubCountry, []);
          stampedCountries.get(g.pubCountry).push({ book: b, role: 'Publication Origin', geo: g });
        }
        (g.settingCountries || []).forEach((sc) => {
          if (sc !== g.authorCountry && sc !== g.pubCountry) {
            if (!stampedCountries.has(sc)) stampedCountries.set(sc, []);
            stampedCountries.get(sc).push({ book: b, role: 'Setting', geo: g });
          }
        });
        if (g.continent && g.continent !== 'Unspecified' && g.continent !== 'Global') {
          stampedContinents.add(g.continent);
        }
        stampedLanguages.add(g.origLang || b.language || 'English');
      } else if (b.language) {
        stampedLanguages.add(b.language);
      }
    });

    const goals = st.goals || {};
    const continentTarget = Number(goals.passportContinentsTarget || 4);
    const countryTarget = Number(goals.passportCountriesTarget || 6);
    const languageTarget = Number(goals.passportLanguagesTarget || 3);

    return {
      completedBooks,
      stampedCountries,
      stampedContinents,
      stampedLanguages,
      continentTarget,
      countryTarget,
      languageTarget
    };
  }

  function renderWorldMapSvg(allBooks, stats) {
    const countForCountry = (cid) => allBooks.filter((b) => bookMatchesCountryAndLens(b, cid, UI.originLens)).length;

    const pinsHtml = WORLD_LOCATIONS.map((loc) => {
      const total = countForCountry(loc.id);
      const stamped = stats.stampedCountries.has(loc.id);
      const isSelected = UI.selectedCountryId === loc.id;
      const r = isSelected ? 10 : (stamped ? 8.5 : (total > 0 ? 7 : 5.5));
      const fill = stamped ? '#c6a464' : (total > 0 ? '#163c30' : '#7b7468');
      const stroke = isSelected ? '#e9cf96' : '#fcf8ef';
      return `
        <g class="passport-pin ${isSelected ? 'is-selected' : ''} ${stamped ? 'is-stamped' : ''}"
           role="button" tabindex="0"
           aria-label="${escapeHtml(loc.label)}: ${total} verified catalog titles, ${stamped ? 'Stamped Completed' : 'Not yet stamped'}"
           data-country="${escapeHtml(loc.id)}"
           onclick="HelixPassport.selectCountry('${escapeHtml(loc.id)}')"
           onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();HelixPassport.selectCountry('${escapeHtml(loc.id)}');}">
          ${isSelected ? `<circle cx="${loc.x}" cy="${loc.y}" r="${r + 6}" fill="rgba(198,164,100,0.28)" />` : ''}
          <title>${escapeHtml(loc.label)} (${total} curated · ${stamped ? 'Stamped' : 'Explore'})</title>
          <circle cx="${loc.x}" cy="${loc.y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${isSelected ? 2.5 : 1.5}" />
          ${stamped ? `<text x="${loc.x}" y="${loc.y + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="#121512">✓</text>` : ''}
          ${(loc.continent !== 'Europe' || isSelected || ['UK', 'FR', 'ES', 'RU'].includes(loc.id))
            ? `<text x="${loc.x}" y="${loc.y + r + 11}" text-anchor="middle" class="passport-pin-lbl">${escapeHtml(isSelected ? loc.label : (loc.id === 'UK' ? 'UK' : loc.label))}</text>`
            : ''}
        </g>
      `;
    }).join('');

    return `
      <svg class="passport-world-svg" viewBox="0 0 960 430" role="img" aria-label="Interactive World Literature Map">
        <rect width="960" height="430" rx="12" class="passport-ocean-bg" />
        <g class="passport-grid-lines" opacity="0.16" stroke="currentColor" stroke-width="0.7" stroke-dasharray="3,4">
          <line x1="0" y1="215" x2="960" y2="215" />
          <line x1="0" y1="115" x2="960" y2="115" />
          <line x1="0" y1="325" x2="960" y2="325" />
          <line x1="480" y1="0" x2="480" y2="430" />
        </g>
        <!-- Stylized Clean Continental Silhouettes -->
        <g class="passport-landmasses">
          <!-- North America -->
          <path d="M72,58 L255,44 L298,86 L264,148 L224,205 L182,216 L154,188 L118,155 L74,104 Z" onclick="HelixPassport.selectCountry('US')" />
          <!-- South America -->
          <path d="M212,232 L286,238 L334,296 L300,382 L252,404 L232,340 L204,274 Z" onclick="HelixPassport.selectCountry('LATAM')" />
          <!-- Europe -->
          <path d="M412,72 L530,58 L645,66 L662,135 L580,174 L486,166 L432,158 L412,118 Z" onclick="HelixPassport.selectCountry('UK')" />
          <!-- Africa -->
          <path d="M438,184 L568,182 L606,246 L574,344 L530,374 L486,312 L442,248 Z" onclick="HelixPassport.selectCountry('ZA')" />
          <!-- Asia & Middle East -->
          <path d="M568,68 L835,72 L878,144 L832,226 L752,242 L680,248 L602,210 L568,176 Z" onclick="HelixPassport.selectCountry('IN')" />
          <!-- Japan Arc -->
          <path d="M824,132 L858,128 L866,178 L834,186 Z" onclick="HelixPassport.selectCountry('JP')" />
          <!-- Oceania -->
          <path d="M750,302 L862,296 L888,364 L818,386 L746,356 Z" onclick="HelixPassport.selectCountry('AU')" />
        </g>
        ${pinsHtml}
      </svg>
    `;
  }

  function render(hostEl) {
    const host = hostEl || document.getElementById('passport-page-body');
    if (!host) return;
    const app = getApp();
    const st = (app && app.state) || {};
    const allBooks = [...((app && app.masterBooks) || []), ...((app && app.customBooks) || [])];
    const stats = calculatePassportStats(allBooks, st);

    const langPool = Array.from(new Set(allBooks.map((b) => getBookGeo(b)?.origLang || b.language || 'English'))).sort();
    const matchingBooks = allBooks.filter((b) => {
      if (!bookMatchesCountryAndLens(b, UI.selectedCountryId, UI.originLens)) return false;
      const g = getBookGeo(b);
      if (UI.languageFilter !== 'All' && (g?.origLang || b.language || '').toLowerCase() !== UI.languageFilter.toLowerCase()) return false;
      return true;
    });

    const selectedLoc = LOC_BY_ID.get(UI.selectedCountryId);
    const lensTitle = UI.originLens === 'author' ? 'Author Nationality' : (UI.originLens === 'publication' ? 'Publication Origin' : (UI.originLens === 'setting' ? 'Fictional Setting' : 'All Verified Dimensions'));

    const contPct = Math.min(100, Math.round((stats.stampedContinents.size / Math.max(1, stats.continentTarget)) * 100));
    const countryPct = Math.min(100, Math.round((stats.stampedCountries.size / Math.max(1, stats.countryTarget)) * 100));
    const langPct = Math.min(100, Math.round((stats.stampedLanguages.size / Math.max(1, stats.languageTarget)) * 100));

    const stampsHtml = stats.completedBooks.length
      ? Array.from(stats.stampedCountries.entries()).map(([cid, entries]) => {
          const loc = LOC_BY_ID.get(cid);
          return `
            <div class="passport-stamp-card">
              <div class="passport-stamp-seal">${escapeHtml(cid)}</div>
              <div>
                <strong>${escapeHtml(loc ? loc.label : cid)}</strong>
                <div style="font-size:0.75rem; color:var(--text3);">${entries.length} completed link${entries.length === 1 ? '' : 's'} (${entries.map((e) => `${e.book.title} [${e.role}]`).slice(0, 2).join(', ')})</div>
              </div>
            </div>
          `;
        }).join('')
      : '<p style="font-size:0.86rem; color:var(--text3);">No completed books yet. Mark any finished edition as Completed (or reach the end in Studio Reader) to earn authentic country stamps.</p>';

    const liveHitsHtml = UI.liveCountryResults.length
      ? `
        <div class="editorial-card" style="margin-top:1.15rem;">
          <div class="section-header" style="margin-bottom:0.75rem;">
            <div>
              <div class="welcome-eyebrow">Live Open Library Regional Discovery</div>
              <h3 class="section-heading">Worldwide Results for ${escapeHtml(selectedLoc ? selectedLoc.label : 'World')} (${UI.liveCountryResults.length})</h3>
            </div>
          </div>
          <div class="books-grid">${UI.liveCountryResults.map((b) => app.renderBookCard(b, { showSave: true })).join('')}</div>
        </div>
      `
      : '';

    host.innerHTML = `
      <div class="universe-stage-banner passport-atlas-banner">
        <div class="passport-atlas-art" aria-hidden="true"></div>
        <div style="position:relative; z-index:2; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-end; gap:1rem;">
          <div>
            <div class="featured-eyebrow">Reading Passport · Verified Literary Geography</div>
            <h1 class="section-heading-lg" style="color:var(--stage-text);">World Literature Map &amp; Passport</h1>
            <p class="welcome-sub" style="margin-top:0.35rem;">
              ${stats.completedBooks.length} completed book${stats.completedBooks.length === 1 ? '' : 's'} · ${stats.stampedCountries.size} verified countries stamped · Strictly distinguishes Author Nationality, Publication Origin &amp; Narrative Setting.
            </p>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:0.45rem;">
            <select id="passport-lang-select" class="editorial-select" aria-label="Filter world literature by language" onchange="HelixPassport.setLanguage(this.value)">
              <option value="All">All Original Languages (${langPool.length})</option>
              ${langPool.map((ln) => `<option value="${escapeHtml(ln)}" ${UI.languageFilter === ln ? 'selected' : ''}>${escapeHtml(ln)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="filters-row" style="margin-top:0.9rem;">
          <span style="font-size:0.72rem; opacity:0.8; align-self:center; margin-right:0.25rem;">MAP LENS:</span>
          <button type="button" class="filter-chip ${UI.originLens === 'all' ? 'active' : ''}" data-lens="all" onclick="HelixPassport.setLens('all')">All Geography</button>
          <button type="button" class="filter-chip ${UI.originLens === 'author' ? 'active' : ''}" data-lens="author" onclick="HelixPassport.setLens('author')">Author Nationality</button>
          <button type="button" class="filter-chip ${UI.originLens === 'publication' ? 'active' : ''}" data-lens="publication" onclick="HelixPassport.setLens('publication')">Publication Origin</button>
          <button type="button" class="filter-chip ${UI.originLens === 'setting' ? 'active' : ''}" data-lens="setting" onclick="HelixPassport.setLens('setting')">Fictional Setting</button>
          ${UI.selectedCountryId !== 'All' ? `<button type="button" class="filter-chip" onclick="HelixPassport.selectCountry('All')">✕ Show All Countries</button>` : ''}
        </div>
      </div>

      <div class="universe-studio-grid">
        <div class="universe-canvas-card passport-atlas-card" style="padding:1rem;">
          <div class="passport-visual-dual">
            <div class="passport-globe-col">
              <div class="passport-globe-head">
                <span class="welcome-eyebrow" style="margin:0;">3D Celestial Atlas · Drag &amp; Click Pins</span>
              </div>
              <div id="passport-globe-stage" class="passport-globe-stage" aria-label="Interactive 3D Earth Atlas"></div>
            </div>
            <div class="passport-svg-col">
              ${renderWorldMapSvg(allBooks, stats)}
            </div>
          </div>
          <div class="filters-row" style="margin-top:0.75rem;">
            ${WORLD_LOCATIONS.filter((l) => allBooks.some((b) => bookMatchesCountryAndLens(b, l.id, 'all')) || ['LATAM', 'AU'].includes(l.id)).map((loc) => `
              <button type="button" class="filter-chip ${UI.selectedCountryId === loc.id ? 'active' : ''}" data-pcountry="${escapeHtml(loc.id)}" onclick="HelixPassport.selectCountry('${escapeHtml(loc.id)}')">
                ${stats.stampedCountries.has(loc.id) ? '✓ ' : ''}${escapeHtml(loc.label)}
              </button>
            `).join('')}
          </div>
        </div>

        <aside class="universe-inspector-col" id="passport-challenge-panel" aria-label="Passport Challenges and Progress">
          <div class="universe-inspector-card">
            <div>
              <div class="universe-sub-label">Global Reading Challenges (Actual Activity Only)</div>
              <h2 class="section-heading" style="margin-top:0.25rem;">Personal Milestones</h2>
            </div>

            <div class="passport-challenge-row">
              <div style="display:flex; justify-content:space-between; font-size:0.82rem; font-weight:700;">
                <span>Continents Completed</span>
                <span>${stats.stampedContinents.size} / ${stats.continentTarget}</span>
              </div>
              <div class="bar-bg" style="margin-top:0.35rem;"><div class="bar-fill" style="width:${contPct}%;"></div></div>
            </div>

            <div class="passport-challenge-row">
              <div style="display:flex; justify-content:space-between; font-size:0.82rem; font-weight:700;">
                <span>Countries Stamped</span>
                <span>${stats.stampedCountries.size} / ${stats.countryTarget}</span>
              </div>
              <div class="bar-bg" style="margin-top:0.35rem;"><div class="bar-fill" style="width:${countryPct}%;"></div></div>
            </div>

            <div class="passport-challenge-row">
              <div style="display:flex; justify-content:space-between; font-size:0.82rem; font-weight:700;">
                <span>Original Languages Read</span>
                <span>${stats.stampedLanguages.size} / ${stats.languageTarget}</span>
              </div>
              <div class="bar-bg" style="margin-top:0.35rem;"><div class="bar-fill" style="width:${langPct}%;"></div></div>
            </div>

            <div class="universe-edge-group">
              <div class="universe-sub-label">Customize Passport Goals</div>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.5rem;">
                <label style="font-size:0.74rem; color:var(--text3);">Countries Goal
                  <input type="number" id="passport-countries-goal" min="1" max="50" value="${stats.countryTarget}" style="width:100%; padding:0.35rem 0.5rem; border:1px solid var(--border); border-radius:6px; background:var(--bg2); margin-top:0.2rem;" onchange="HelixPassport.updateGoal('passportCountriesTarget', this.value)" />
                </label>
                <label style="font-size:0.74rem; color:var(--text3);">Continents Goal
                  <input type="number" id="passport-continents-goal" min="1" max="7" value="${stats.continentTarget}" style="width:100%; padding:0.35rem 0.5rem; border:1px solid var(--border); border-radius:6px; background:var(--bg2); margin-top:0.2rem;" onchange="HelixPassport.updateGoal('passportContinentsTarget', this.value)" />
                </label>
              </div>
            </div>

            <div class="universe-edge-group">
              <div class="universe-sub-label">Selected Region Discovery</div>
              <strong style="font-size:1.05rem;">${escapeHtml(selectedLoc ? selectedLoc.label : 'All Verified Regions')}</strong>
              <p style="font-size:0.78rem; color:var(--text3);">${matchingBooks.length} verified catalog title${matchingBooks.length === 1 ? '' : 's'} under <em>${escapeHtml(lensTitle)}</em></p>
              ${selectedLoc ? `<button type="button" class="btn-primary btn-sm" id="passport-live-discover-btn" onclick="HelixPassport.discoverLiveForCountry('${escapeHtml(selectedLoc.id)}')" ${UI.isLoadingLive ? 'disabled' : ''}>${UI.isLoadingLive ? 'Searching Worldwide...' : `🌐 Discover Worldwide ${selectedLoc.label} Books`}</button>` : ''}
            </div>
          </div>
        </aside>
      </div>

      <section class="editorial-card" style="margin-top:1.35rem;">
        <div class="section-header" style="margin-bottom:0.85rem;">
          <div>
            <div class="welcome-eyebrow">Verified Stamp Collection (${stats.stampedCountries.size})</div>
            <h2 class="section-heading">Earned Country Passport Stamps</h2>
          </div>
        </div>
        <div class="passport-stamps-grid" id="passport-stamps-list">${stampsHtml}</div>
      </section>

      <section class="shelf-section" style="margin-top:1.65rem;">
        <div class="section-header">
          <div>
            <div class="welcome-eyebrow">${escapeHtml(lensTitle)} · ${escapeHtml(UI.languageFilter)}</div>
            <h2 class="section-heading">${escapeHtml(selectedLoc ? `${selectedLoc.label} Literary Works` : 'Global Catalog Origins & Settings')} (${matchingBooks.length})</h2>
          </div>
        </div>
        <div class="passport-books-geo-grid">
          ${matchingBooks.slice(0, 18).map((b) => {
            const g = getBookGeo(b);
            const covDesc = (global.HelixCoverResolver && global.HelixCoverResolver.getImmediateCoverDescriptor(b, 'M')) || { url: '' };
            const fbSvg = global.HelixSecurity.getFallbackCoverSvg(b.title, b.author, b.genre || b.topic);
            const isComp = Array.isArray(st.completed) && st.completed.includes(b.id);
            return `
              <article class="passport-book-card">
                <div class="passport-book-top">
                  <div class="passport-book-cover" style="background-image:url('${fbSvg}');">
                    <img src="${sanitizeUrl(covDesc.url) || fbSvg}" alt="Cover of ${escapeHtml(b.title)}" onerror="this.src='${fbSvg}'" />
                  </div>
                  <div style="min-width:0; flex:1;">
                    <div style="display:flex; justify-content:space-between; gap:0.4rem; align-items:flex-start;">
                      <h3 style="font-family:var(--heading-font); font-size:1.08rem; line-height:1.2;">${escapeHtml(b.title)}</h3>
                      ${isComp ? '<span class="status-tag">Stamped</span>' : ''}
                    </div>
                    <div style="font-size:0.78rem; color:var(--text2); margin-top:0.15rem;">${escapeHtml(b.author)} · ${escapeHtml(g.origLang)}</div>
                    <div class="passport-geo-meta">
                      <div><strong>Author Origin:</strong> ${escapeHtml(g.authorLabel)}</div>
                      <div><strong>Published:</strong> ${escapeHtml(g.pubLabel)}</div>
                      <div><strong>Setting / Context:</strong> ${escapeHtml(g.settingLabel)}</div>
                    </div>
                  </div>
                </div>
                <div style="display:flex; gap:0.4rem; margin-top:0.65rem;">
                  <button type="button" class="btn-primary btn-sm" onclick="HelixApp.openBookDetails('${escapeHtml(b.id)}')">Open Details</button>
                  <button type="button" class="btn-secondary btn-sm" onclick="HelixApp.toggleCompleted('${escapeHtml(b.id)}'); HelixPassport.render();">${isComp ? '✓ Completed' : 'Mark Completed'}</button>
                </div>
              </article>
            `;
          }).join('') || '<div class="editorial-card">No verified local titles match this specific combination yet. Click "Discover Worldwide" above to search live registries.</div>'}
        </div>
      </section>

      ${liveHitsHtml}
    `;

    const mountGlobe = () => {
      const globeEl = document.getElementById('passport-globe-stage');
      if (!globeEl || !global.Helix3D) return;
      const pinData = WORLD_LOCATIONS.map((loc) => ({
        code: loc.id,
        name: loc.label,
        lon: (loc.x / 960) * 360 - 180,
        lat: 90 - (loc.y / 440) * 180,
        stamped: stats.stampedCountries.has(loc.id)
      }));
      global.Helix3D.mountPassportGlobe(globeEl, pinData, {
        selectedCountry: UI.selectedCountryId,
        lens: UI.originLens,
        onSelectPin: (code) => selectCountry(code)
      });
    };
    if (global.Helix3D) mountGlobe();
    else window.addEventListener('helix-3d-ready', mountGlobe, { once: true });
  }

  function selectCountry(cid) {
    UI.selectedCountryId = cid || 'All';
    UI.liveCountryResults = [];
    render();
  }

  function setLens(lens) {
    UI.originLens = ['all', 'author', 'publication', 'setting'].includes(lens) ? lens : 'all';
    render();
  }

  function setLanguage(lang) {
    UI.languageFilter = lang || 'All';
    render();
  }

  function updateGoal(key, rawVal) {
    const app = getApp();
    if (!app || !app.state) return;
    if (!app.state.goals) app.state.goals = {};
    const val = Math.max(1, Math.min(50, Number(rawVal) || 4));
    app.state.goals[key] = val;
    app.saveCurrentState();
    render();
  }

  async function discoverLiveForCountry(countryId) {
    const app = getApp();
    const loc = LOC_BY_ID.get(countryId);
    if (!loc || !global.HelixAPI || typeof global.HelixAPI.searchGlobalCatalog !== 'function') return;
    UI.isLoadingLive = true;
    render();
    try {
      const q = `${loc.label} literature`;
      const hits = await global.HelixAPI.searchGlobalCatalog(q, null, null, { page: 1, provider: 'open library' });
      UI.liveCountryResults = hits.slice(0, 8);
      if (app && Array.isArray(app.dynamicSearchCache)) {
        hits.forEach((h) => {
          if (!app.dynamicSearchCache.some((x) => x.id === h.id)) app.dynamicSearchCache.push(h);
        });
      }
      if (app) app.showNotification(`Discovered ${UI.liveCountryResults.length} Open Library titles linked to ${loc.label}.`);
    } catch (_) {
      if (app) app.showNotification('Worldwide discovery unavailable offline.');
    } finally {
      UI.isLoadingLive = false;
      render();
    }
  }

  global.HelixPassport = {
    render,
    selectCountry,
    setLens,
    setLanguage,
    updateGoal,
    discoverLiveForCountry,
    getBookGeo,
    getSnapshot: () => {
      const app = getApp();
      const st = (app && app.state) || {};
      const allBooks = [...((app && app.masterBooks) || []), ...((app && app.customBooks) || [])];
      const stats = calculatePassportStats(allBooks, st);
      return {
        selectedCountryId: UI.selectedCountryId,
        originLens: UI.originLens,
        languageFilter: UI.languageFilter,
        completedBooks: stats.completedBooks.length,
        stampedCountries: Array.from(stats.stampedCountries.keys()),
        stampedContinents: Array.from(stats.stampedContinents),
        stampedLanguages: Array.from(stats.stampedLanguages),
        liveCount: UI.liveCountryResults.length
      };
    }
  };
})(window);
