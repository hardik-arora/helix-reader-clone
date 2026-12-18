/* ==========================================================================
   Helix Reader — Hybrid Semantic Smart Search Engine
   Zero-key, offline-capable hybrid engine combining:
     - Natural-language intent & multilingual concept extraction
     - Plot, character, theme, description & keyword semantic clusters
     - Incremental BM25 lexical index over curated + federated catalog pool
     - Damerau-Levenshtein & character-trigram typo recovery
     - Deterministic ISBN / exact-title / author priority preservation
     - Contextual cross-book recommendations & provider query expansion
   ========================================================================== */
(function (global) {
  'use strict';

  const STOP_WORDS = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'of', 'in', 'on', 'at', 'to', 'for', 'with',
    'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'about',
    'into', 'through', 'during', 'before', 'after', 'above', 'below', 'between',
    'book', 'books', 'novel', 'novels', 'story', 'stories', 'read', 'reading', 'tale',
    'tales', 'work', 'works', 'find', 'search', 'show', 'give', 'me', 'some', 'any',
    'good', 'best', 'top', 'great', 'please', 'looking', 'want', 'need', 'recommend',
    'recommended', 'recommendation', 'suggest', 'something', 'similar', 'like',
    'who', 'whose', 'whom', 'which', 'what', 'that', 'this', 'these', 'those', 'where',
    'when', 'how', 'why', 'very', 'more', 'most', 'really', 'gets', 'get', 'goes', 'go',
    'falls', 'fall', 'trying', 'try', 'developing', 'develop', 'learn', 'learning',
    'friendly', 'intro', 'introduction', 'guide', 'basics', 'basic', 'understanding',
    // French / Spanish / German / Italian / Portuguese common fillers
    'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'et', 'sur', 'dans', 'pour', 'avec', 'par', 'qui',
    'el', 'los', 'las', 'una', 'unos', 'unas', 'sobre', 'con', 'por', 'para', 'que', 'como', 'libro', 'libros', 'novela', 'historia',
    'der', 'die', 'das', 'ein', 'eine', 'einen', 'einem', 'und', 'mit', 'über', 'uber', 'von', 'für', 'fur', 'buch', 'bücher', 'buecher', 'geschichte', 'roman',
    'il', 'lo', 'gli', 'uno', 'di', 'con', 'su', 'per', 'storia', 'romanzo', 'libro', 'libri', 'livres', 'livre', 'histoire'
  ]);

  const MULTILINGUAL_LEXICON = {
    // Spanish / French / German / Italian / Portuguese / Latin / Transliterated
    'isla': ['island', 'shipwreck', 'castaway', 'survival'],
    'ile': ['island', 'shipwreck', 'castaway', 'survival'],
    'insel': ['island', 'shipwreck', 'castaway', 'survival'],
    'isola': ['island', 'shipwreck', 'castaway', 'survival'],
    'naufrago': ['castaway', 'shipwreck', 'island', 'robinson'],
    'naufrage': ['shipwreck', 'castaway', 'island'],
    'sobrevivir': ['survival', 'island'],
    'asesinato': ['murder', 'detective', 'mystery', 'crime'],
    'meurtre': ['murder', 'detective', 'mystery', 'crime'],
    'mord': ['murder', 'detective', 'mystery', 'crime'],
    'omicidio': ['murder', 'detective', 'mystery', 'crime'],
    'misterio': ['mystery', 'detective', 'clue'],
    'mystere': ['mystery', 'detective', 'clue'],
    'krimi': ['mystery', 'detective', 'crime'],
    'detective': ['detective', 'mystery', 'sherlock', 'crime'],
    'detektiv': ['detective', 'mystery', 'crime'],
    'policier': ['detective', 'mystery', 'crime'],
    'magia': ['magic', 'magical', 'fantasy', 'wonderland'],
    'magie': ['magic', 'magical', 'fantasy', 'wonderland'],
    'zauber': ['magic', 'magical', 'fantasy', 'wonderland'],
    'fantasia': ['fantasy', 'magic', 'wonderland'],
    'fantastique': ['fantasy', 'magic', 'horror'],
    'inteligencia': ['intelligence', 'artificial intelligence', 'mind'],
    'artificielle': ['artificial', 'artificial intelligence', 'computing'],
    'kunstliche': ['artificial', 'artificial intelligence'],
    'kuenstliche': ['artificial', 'artificial intelligence'],
    'intelligenz': ['intelligence', 'artificial intelligence'],
    'autodisciplina': ['discipline', 'self-discipline', 'habits', 'stoicism'],
    'selbstdisziplin': ['discipline', 'self-discipline', 'habits', 'stoicism'],
    'disciplina': ['discipline', 'habits', 'self-control', 'stoicism'],
    'habitos': ['habits', 'atomic', 'discipline', 'psychology'],
    'habitudes': ['habits', 'atomic', 'discipline', 'psychology'],
    'gewohnheiten': ['habits', 'discipline', 'psychology'],
    'filosofia': ['philosophy', 'stoicism', 'wisdom', 'meditations'],
    'philosophie': ['philosophy', 'stoicism', 'wisdom', 'meditations'],
    'filosofie': ['philosophy', 'stoicism'],
    'estoicismo': ['stoicism', 'meditations', 'aurelius', 'seneca'],
    'stoicisme': ['stoicism', 'meditations', 'aurelius', 'seneca'],
    'ciencia': ['science', 'physics', 'biology', 'cosmos'],
    'wissenschaft': ['science', 'physics', 'biology'],
    'evolucion': ['evolution', 'darwin', 'biology'],
    'evolution': ['evolution', 'darwin', 'biology'],
    'universo': ['universe', 'cosmos', 'astronomy', 'time'],
    'suenos': ['dreams', 'unconscious', 'freud', 'psychology'],
    'sueno': ['dreams', 'psychology'],
    'reves': ['dreams', 'unconscious', 'freud', 'psychology'],
    'traume': ['dreams', 'unconscious', 'freud', 'psychology'],
    'amor': ['romance', 'love', 'marriage', 'passion'],
    'amour': ['romance', 'love', 'marriage', 'passion'],
    'liebe': ['romance', 'love', 'marriage'],
    'guerra': ['war', 'strategy', 'battle', 'history'],
    'guerre': ['war', 'strategy', 'battle', 'history'],
    'krieg': ['war', 'strategy', 'battle', 'history'],
    'terror': ['horror', 'vampire', 'gothic', 'monster'],
    'horreur': ['horror', 'gothic', 'monster'],
    'vampiro': ['dracula', 'vampire', 'horror'],
    'monstruo': ['frankenstein', 'monster', 'horror'],
    'aventura': ['adventure', 'voyage', 'treasure', 'sea'],
    'aventure': ['adventure', 'voyage', 'treasure', 'sea'],
    'abenteuer': ['adventure', 'voyage', 'treasure'],
    'libertad': ['freedom', 'slavery', 'biography', 'justice'],
    'liberte': ['freedom', 'slavery', 'liberty'],
    'freiheit': ['freedom', 'liberty', 'philosophy'],
    'economia': ['economics', 'capitalism', 'wealth', 'markets'],
    'economie': ['economics', 'capitalism', 'wealth'],
    'poesia': ['poetry', 'poem', 'verse'],
    'poesie': ['poetry', 'poem', 'verse'],
    'gedichte': ['poetry', 'poem', 'verse'],
    'orgullo': ['pride', 'prejudice', 'austen'],
    'orgueil': ['pride', 'prejudice', 'austen'],
    'crimen': ['crime', 'punishment', 'dostoevsky'],
    'verbrechen': ['crime', 'punishment', 'dostoevsky'],
    'nina': ['girl', 'alice', 'wonderland'],
    'fille': ['girl', 'alice', 'wonderland'],
    'madchen': ['girl', 'alice', 'wonderland'],
    // Cyrillic & transliterated / Hindi-Sanskrit concepts
    'преступление': ['crime', 'punishment', 'dostoevsky'],
    'война': ['war', 'peace', 'tolstoy'],
    'мир': ['peace', 'war', 'world'],
    'философия': ['philosophy', 'wisdom'],
    'остров': ['island', 'shipwreck'],
    'darshan': ['philosophy', 'spiritual', 'india'],
    'gita': ['philosophy', 'spiritual', 'poetry', 'tagore'],
    'vigyan': ['science', 'physics', 'biology'],
    'itihas': ['history', 'world']
  };

  // Semantic Concept Clusters: plot patterns, themes, characters, genres & domains
  const CONCEPT_CLUSTERS = [
    {
      id: 'island_castaway',
      label: 'Castaway & Island Survival',
      triggers: ['island', 'stranded', 'castaway', 'shipwreck', 'marooned', 'desert island', 'sailor', 'raft', 'crusoe', 'pirate', 'treasure', 'sea voyage', 'voyage'],
      expansions: ['robinson crusoe', 'treasure island', 'island', 'shipwreck', 'castaway', 'adventure', 'sea'],
      providerQueries: ['robinson crusoe island shipwreck', 'island survival adventure'],
      preferredGenres: ['Adventure', 'Fiction']
    },
    {
      id: 'self_discipline',
      label: 'Self-Discipline, Habits & Stoicism',
      triggers: ['self-discipline', 'self discipline', 'discipline', 'habit', 'habits', 'willpower', 'focus', 'stoic', 'stoicism', 'mindset', 'productivity', 'procrastination', 'character building', 'self control', 'self-control', 'self improvement', 'self-improvement', 'resilience', 'calm'],
      expansions: ['atomic habits', 'meditations', 'marcus aurelius', 'walden', 'habits', 'discipline', 'stoicism', 'self-improvement', 'psychology'],
      providerQueries: ['self discipline habits stoicism', 'atomic habits meditations marcus aurelius'],
      preferredGenres: ['Philosophy', 'Psychology']
    },
    {
      id: 'detective_mystery',
      label: 'Detective Investigation & Mystery',
      triggers: ['detective', 'investigate', 'investigating', 'murder', 'clue', 'clues', 'crime', 'sleuth', 'mystery', 'mysterious', 'whodunit', 'suspect', 'inspector', 'theft', 'stolen', 'diamond', 'jewel', 'baker street'],
      expansions: ['sherlock holmes', 'arthur conan doyle', 'moonstone', 'wilkie collins', 'detective', 'murder mystery', 'crime', 'investigation'],
      providerQueries: ['sherlock holmes detective mystery', 'detective murder investigation mystery'],
      preferredGenres: ['Mystery', 'Fiction']
    },
    {
      id: 'artificial_intelligence',
      label: 'Artificial Intelligence & Computing',
      triggers: ['artificial intelligence', 'ai', 'machine learning', 'neural', 'deep learning', 'algorithm', 'algorithms', 'robotics', 'robot', 'computer science', 'computing', 'programming', 'software', 'coding', 'python', 'javascript', 'c++', 'data science', 'automation', 'turing'],
      expansions: ['artificial intelligence', 'machine learning', 'computer science', 'algorithms', 'technology', 'data science', 'robotics'],
      providerQueries: ['artificial intelligence introduction machine learning', 'computer science algorithms'],
      preferredGenres: ['Technology', 'Science', 'Education']
    },
    {
      id: 'magical_portal_girl',
      label: 'Portal Fantasy & Magical Worlds',
      triggers: ['magical world', 'magic world', 'wonderland', 'rabbit', 'rabbit hole', 'curious', 'enchanted', 'portal', 'magic', 'magical', 'fairy', 'witch', 'wizard', 'fantasy', 'talking animals', 'oz', 'looking glass', 'girl falls'],
      expansions: ['alice in wonderland', 'lewis carroll', 'wonderland', 'wizard of oz', 'magic', 'fantasy', 'fairy tale', 'adventure'],
      providerQueries: ['alice adventures wonderland lewis carroll', 'girl magical world fantasy'],
      preferredGenres: ["Children's Literature", 'Adventure', 'Fiction']
    },
    {
      id: 'gothic_horror',
      label: 'Gothic Horror & Supernatural',
      triggers: ['monster', 'creature', 'scientist creates life', 'laboratory', 'corpse', 'vampire', 'transylvania', 'blood', 'dracula', 'immortal', 'portrait', 'painting ages', 'haunted', 'ghost', 'governess', 'horror', 'macabre', 'supernatural'],
      expansions: ['frankenstein', 'dracula', 'dorian gray', 'turn of the screw', 'gothic', 'horror', 'monster', 'vampire'],
      providerQueries: ['frankenstein dracula gothic horror', 'victorian ghost horror'],
      preferredGenres: ['Horror', 'Fiction']
    },
    {
      id: 'regency_victorian_romance',
      label: 'Romance, Social Manners & Classics',
      triggers: ['first impressions', 'ballroom', 'marriage', 'estate', 'sisters', 'governess', 'orphan', 'moors', 'wuthering', 'darcy', 'bennet', 'elizabeth', 'rochester', 'heathcliff', 'regency', 'love story', 'romance', 'class divide', 'prejudice', 'pride'],
      expansions: ['pride and prejudice', 'jane austen', 'jane eyre', 'wuthering heights', 'little women', 'great expectations', 'romance', 'victorian'],
      providerQueries: ['jane austen pride prejudice romance', 'bronte victorian love story'],
      preferredGenres: ['Romance', 'Fiction']
    },
    {
      id: 'space_evolution_science',
      label: 'Cosmos, Relativity & Evolution',
      triggers: ['black hole', 'big bang', 'cosmos', 'universe', 'galaxy', 'space', 'time travel', 'future', 'alien', 'martian', 'invasion', 'relativity', 'gravity', 'physics', 'quantum', 'evolution', 'natural selection', 'species', 'darwin', 'genetics', 'dna', 'selfish gene'],
      expansions: ['brief history of time', 'cosmos', 'carl sagan', 'stephen hawking', 'origin of species', 'charles darwin', 'time machine', 'war of the worlds', 'relativity', 'einstein'],
      providerQueries: ['cosmos astronomy physics evolution', 'darwin hawking sagan science'],
      preferredGenres: ['Science']
    },
    {
      id: 'dreams_mind_psychology',
      label: 'Psychology, Dreams & Inner Mind',
      triggers: ['dream', 'dreams', 'unconscious', 'subconscious', 'psychoanalysis', 'mental', 'mind', 'hallucination', 'confinement', 'wallpaper', 'madness', 'behavior', 'emotion', 'perception', 'guilt', 'conscience', 'psychological'],
      expansions: ['interpretation of dreams', 'freud', 'yellow wallpaper', 'principles of psychology', 'william james', 'crime and punishment', 'psychology'],
      providerQueries: ['psychology unconscious dreams mind', 'freud james psychological classic'],
      preferredGenres: ['Psychology', 'Science', 'Fiction']
    },
    {
      id: 'power_strategy_economics',
      label: 'Politics, Strategy & Economics',
      triggers: ['war strategy', 'military', 'tactics', 'battlefield', 'leadership', 'ruler', 'power', 'political', 'statecraft', 'utopia', 'justice', 'capitalism', 'free market', 'invisible hand', 'wealth', 'labor', 'commodity', 'socialism', 'economy', 'economics', 'trade'],
      expansions: ['art of war', 'sun tzu', 'the prince', 'machiavelli', 'the republic', 'plato', 'wealth of nations', 'adam smith', 'das kapital', 'karl marx'],
      providerQueries: ['economics politics strategy philosophy', 'adam smith machiavelli sun tzu'],
      preferredGenres: ['Philosophy', 'Economics', 'History']
    },
    {
      id: 'epic_odyssey_revenge',
      label: 'Epics, Revenge & Redemption',
      triggers: ['revenge', 'betrayal', 'imprisoned', 'escape', 'prison', 'monte cristo', 'windmill', 'chivalry', 'knight', 'homecoming', 'greek', 'trojan', 'whale', 'obsession', 'captain', 'sea monster', 'mission', 'quest', 'epics'],
      expansions: ['count of monte cristo', 'don quixote', 'the odyssey', 'moby dick', 'dumas', 'cervantes', 'homer', 'melville'],
      providerQueries: ['count monte cristo odyssey adventure', 'quixote moby dick epic'],
      preferredGenres: ['Adventure', 'World Literature', 'Fiction']
    },
    {
      id: 'freedom_biography_history',
      label: 'Freedom, Biography & Civil Rights',
      triggers: ['slavery', 'abolition', 'civil rights', 'apartheid', 'freedom', 'memoir', 'autobiography', 'biography', 'racism', 'equality', 'founding fathers', 'revolution', 'constitution', 'holocaust', 'diary'],
      expansions: ['frederick douglass', 'malcolm x', 'nelson mandela', 'long walk to freedom', 'alexander hamilton', 'anne frank', 'history', 'biography'],
      providerQueries: ['freedom biography civil rights memoir', 'douglass mandela hamilton'],
      preferredGenres: ['Biography', 'History']
    },
    {
      id: 'simple_living_nature',
      label: 'Nature, Poetry & Quiet Solitude',
      triggers: ['cabin', 'woods', 'pond', 'solitude', 'nature', 'wilderness', 'transcendental', 'simple living', 'poetry', 'verse', 'devotion', 'spiritual', 'soul', 'mysticism', 'leaves'],
      expansions: ['walden', 'thoreau', 'leaves of grass', 'whitman', 'gitanjali', 'tagore', 'poetry', 'nature', 'solitude'],
      providerQueries: ['walden thoreau poetry nature solitude', 'whitman tagore verse'],
      preferredGenres: ['Philosophy', 'Poetry']
    }
  ];

  // Supplemental non-displayed motif associations for curated classics & famous canonical works
  const BOOK_MOTIF_INDEX = {
    'pride and prejudice': 'elizabeth bennet darcy regency manners ball love pride marriage class first impressions romance',
    'frankenstein': 'victor frankenstein monster creature scientist laboratory ambition tragedy horror gothic life creation',
    'the adventures of sherlock holmes': 'sherlock holmes watson detective murder mystery clue baker street investigation crime solver',
    'alices adventures in wonderland': 'alice girl rabbit hole magical world wonderland mad hatter queen hearts fantasy portal',
    'meditations': 'marcus aurelius stoicism self-discipline willpower mindset resilience emperor philosophy calm',
    'the art of war': 'sun tzu strategy battle military leadership tactics victory wisdom war',
    'the prince': 'machiavelli ruler statecraft power politics leadership renaissance',
    'the republic': 'plato socrates justice philosopher king cave ideal state ethics wisdom',
    'the origin of species': 'charles darwin evolution natural selection survival species biology adaptation',
    'walden': 'henry david thoreau cabin pond solitude nature simple living self-reliance',
    'moby dick': 'captain ahab white whale ship sea obsession revenge ocean voyage',
    'the odyssey': 'odysseus greek hero journey home trojan cyclops sirens sea voyage epic',
    'dracula': 'count dracula vampire transylvania castle london horror blood gothic',
    'the picture of dorian gray': 'dorian gray portrait painting youth vanity moral decay aestheticism horror',
    'jane eyre': 'jane eyre thornfield mr rochester orphan governess gothic love independence',
    'the yellow wallpaper': 'confinement room madness mental health psychology woman journal',
    'democracy and education': 'john dewey learning school democracy society pedagogy philosophy education',
    'the jungle book': 'mowgli wolves bagheera baloo shere khan indian jungle animals boy',
    'treasure island': 'jim hawkins long john silver pirate island map treasure ship adventure',
    'the turn of the screw': 'governess bly manor ghosts children eerie haunted house horror',
    'the moonstone': 'rachel verinder diamond theft sergeant cuff detective mystery crime investigation',
    'don quixote': 'alonso quixano sancho panza windmills chivalry spain knight quest comedy',
    'the tale of genji': 'murasaki shikibu heian japan court romance classic',
    'leaves of grass': 'walt whitman american democracy nature soul verse poetry',
    'the wealth of nations': 'adam smith capitalism division of labor invisible hand economics free markets',
    'the interpretation of dreams': 'sigmund freud unconscious dreams psychoanalysis psychology mind wish',
    'crime and punishment': 'rodion raskolnikov st petersburg murder guilt redemption psychology philosophy detective',
    'the brothers karamazov': 'dostoevsky faith doubt family murder trial morality philosophy',
    'great expectations': 'pip miss havisham estella magwitch london victorian orphan inheritance',
    'wuthering heights': 'heathcliff catherine earnshaw moors obsession revenge romance tragedy',
    'the war of the worlds': 'hg wells martians aliens invasion london science fiction survival',
    'the count of monte cristo': 'edmond dantes chateau if prison escape treasure revenge betrayal adventure',
    'the adventures of tom sawyer': 'mark twain mississippi river huckleberry finn boyhood cave adventure',
    'little women': 'march sisters jo beth amy meg family growing up civil war classics',
    'atomic habits': 'james clear habit formation self-discipline routine productivity willpower behavior change',
    'a brief history of time': 'stephen hawking black holes big bang cosmology universe space time physics',
    'cosmos': 'carl sagan stars universe galaxies astronomy science evolution space',
    'the selfish gene': 'richard dawkins genetics dna evolution meme biology',
    'narrative of the life of frederick douglass': 'slavery abolition freedom civil rights memoir justice america',
    'hamlet': 'prince denmark ghost father revenge to be or not to be ophelia tragedy',
    'gitanjali': 'rabindranath tagore india spiritual songs devotion poetry nature',
    'robinson crusoe': 'daniel defoe man stranded deserted island shipwreck castaway friday survival adventure'
  };

  // High-frequency literary vocabulary for typo correction even before massive cache arrives
  const BASE_VOCAB = [
    'shakespeare', 'austen', 'prejudice', 'frankenstein', 'shelley', 'tolstoy', 'dostoevsky',
    'karamazov', 'punishment', 'sherlock', 'holmes', 'doyle', 'dickens', 'expectations',
    'melville', 'dracula', 'stoker', 'bronte', 'wuthering', 'heights', 'wonderland',
    'carroll', 'philosophy', 'psychology', 'discipline', 'artificial', 'intelligence',
    'machine', 'learning', 'algorithm', 'algorithms', 'programming', 'robinson', 'crusoe',
    'island', 'detective', 'mystery', 'murder', 'adventure', 'treasure', 'stevenson',
    'hawking', 'darwin', 'evolution', 'einstein', 'relativity', 'sagan', 'cosmos',
    'machiavelli', 'plato', 'aristotle', 'aurelius', 'meditations', 'stoicism', 'walden',
    'thoreau', 'whitman', 'tagore', 'cervantes', 'quixote', 'dumas', 'twain', 'alcott',
    'freud', 'dreams', 'marx', 'kapital', 'smith', 'economics', 'douglass', 'mandela',
    'malcolm', 'hamilton', 'feynman', 'orwell', 'huxley', 'kafka', 'hemingway', 'fitzgerald'
  ];

  let cachedPoolSignature = '';
  let cachedDocFreq = new Map();
  let cachedDocTokens = new Map();
  let cachedAvgDocLen = 28;
  let cachedVocab = new Set(BASE_VOCAB);

  function foldAccents(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function cleanStem(token) {
    let t = foldAccents(token).replace(/[^a-z0-9\u0400-\u04ff\u0900-\u097f\u4e00-\u9fff+]/g, '');
    if (t.length <= 3 || /[^a-z]/.test(t)) return t;
    if (t.endsWith('ies') && t.length > 4) return t.slice(0, -3) + 'y';
    if (t.endsWith('ing') && t.length > 5) return t.slice(0, -3);
    if (t.endsWith('ed') && t.length > 4) return t.slice(0, -2);
    if (t.endsWith('es') && t.length > 4) return t.slice(0, -2);
    if (t.endsWith('s') && !t.endsWith('ss') && t.length > 4) return t.slice(0, -1);
    return t;
  }

  function tokenizeText(str, includeAll = false) {
    const folded = foldAccents(str);
    const raw = folded.split(/[\s.,;:!?'"()[\]{}/\\|—–-]+/).filter(Boolean);
    const out = [];
    for (const part of raw) {
      if (!part) continue;
      if (!includeAll && (part.length < 2 || STOP_WORDS.has(part))) continue;
      out.push(part);
    }
    return out;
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

  function normalizeTitleKey(title) {
    return foldAccents(title).replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
  }

  function getBookMotifs(book) {
    if (!book) return '';
    const normTitle = normalizeTitleKey(book.title);
    if (BOOK_MOTIF_INDEX[normTitle]) return BOOK_MOTIF_INDEX[normTitle];
    for (const [k, v] of Object.entries(BOOK_MOTIF_INDEX)) {
      if (normTitle.includes(k) || k.includes(normTitle)) return v;
    }
    return '';
  }

  function buildBookSearchText(book) {
    const kws = Array.isArray(book.keywords) ? book.keywords.join(' ') : '';
    const subs = Array.isArray(book.subjects) ? book.subjects.join(' ') : '';
    const motifs = getBookMotifs(book);
    return [
      book.title || '',
      book.title || '',
      book.author || '',
      book.author || '',
      book.genre || book.topic || '',
      book.language || '',
      book.originCountry || '',
      book.publisher || '',
      kws,
      subs,
      book.description || book.summary || '',
      book.excerpt || '',
      motifs
    ].join(' ');
  }

  function ensureIndex(pool) {
    if (!Array.isArray(pool) || pool.length === 0) return;
    const firstId = pool[0]?.id || '';
    const lastId = pool[pool.length - 1]?.id || '';
    const sig = `${pool.length}:${firstId}:${lastId}`;
    if (sig === cachedPoolSignature) return;

    const df = new Map();
    const docTokens = new Map();
    const vocab = new Set(BASE_VOCAB);
    let totalLen = 0;

    for (const book of pool) {
      if (!book || !book.id) continue;
      const text = buildBookSearchText(book);
      const tokens = tokenizeText(text);
      const stems = tokens.map(cleanStem);
      const tf = new Map();
      const uniq = new Set();
      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const stem = stems[i];
        tf.set(tok, (tf.get(tok) || 0) + 1);
        if (stem && stem !== tok) tf.set(stem, (tf.get(stem) || 0) + 0.85);
        uniq.add(tok);
        if (tok.length >= 4 && /^[a-z]+$/.test(tok)) vocab.add(tok);
      }
      totalLen += tokens.length;
      docTokens.set(book.id, { tf, len: Math.max(1, tokens.length), rawFolded: foldAccents(text) });
      for (const u of uniq) df.set(u, (df.get(u) || 0) + 1);
    }

    cachedPoolSignature = sig;
    cachedDocFreq = df;
    cachedDocTokens = docTokens;
    cachedAvgDocLen = Math.max(12, totalLen / Math.max(1, docTokens.size));
    cachedVocab = vocab;
  }

  function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function phraseMatchesTrigger(phraseTokens, foldedPhrase, trigger) {
    const tf = foldAccents(trigger);
    if (!tf) return false;
    if (!tf.includes(' ')) {
      const tfStem = cleanStem(tf);
      return phraseTokens.includes(tf) || phraseTokens.some((pt) => {
        const pStem = cleanStem(pt);
        return pStem === tf || (tfStem && pStem === tfStem);
      });
    }
    const rx = new RegExp(`(?:^|[^a-z0-9\\u0400-\\u04ff])${escapeRegExp(tf)}(?:$|[^a-z0-9\\u0400-\\u04ff])`);
    return rx.test(foldedPhrase);
  }

  function findTypoCandidate(word) {
    const fw = foldAccents(word).replace(/[^a-z]/g, '');
    if (fw.length < 4 || STOP_WORDS.has(fw) || MULTILINGUAL_LEXICON[fw]) return '';
    const fwStem = cleanStem(fw);
    if (cachedVocab.has(fw) || (fwStem && cachedVocab.has(fwStem)) || cachedDocFreq.has(fw)) return '';
    let best = '';
    let bestDist = 3;
    for (const candidate of cachedVocab) {
      if (Math.abs(candidate.length - fw.length) > 2) continue;
      if (candidate[0] !== fw[0] && editDistanceBounded(candidate.slice(0, 2), fw.slice(0, 2), 1) > 1) continue;
      if (cleanStem(candidate) === fwStem) continue;
      const d = editDistanceBounded(fw, candidate, 2);
      if (d > 0 && d < bestDist) {
        bestDist = d;
        best = candidate;
        if (d === 1) break;
      }
    }
    return best;
  }

  function normalizeIsbn(raw) {
    const stripped = String(raw || '').replace(/[-\s]/g, '');
    return /^(\d{9}[\dXx]|\d{13})$/.test(stripped) ? stripped.toUpperCase() : '';
  }

  function analyzeQuery(rawQuery, explicitField = 'all', pool = null) {
    const raw = String(rawQuery || '').trim();
    const fieldOpt = String(explicitField || 'all').toLowerCase();
    const prefixMatch = raw.match(/^(title|author|subject|genre|isbn|publisher)\s*:\s*(.+)$/i);
    let field = fieldOpt;
    let cleanTerm = raw;
    if (prefixMatch) {
      field = prefixMatch[1].toLowerCase() === 'genre' ? 'subject' : prefixMatch[1].toLowerCase();
      cleanTerm = prefixMatch[2].trim();
    }
    const isbn = normalizeIsbn(cleanTerm);
    if (isbn) field = 'isbn';

    if (Array.isArray(pool) && pool.length > 0) ensureIndex(pool);

    const folded = foldAccents(cleanTerm);
    const allWords = cleanTerm
      .split(/[\s.,;:!?'"()[\]{}/\\|—–-]+/)
      .filter(Boolean);
    const meaningfulTokens = tokenizeText(cleanTerm);
    const stems = meaningfulTokens.map(cleanStem);

    // Multilingual token normalization
    const translatedTerms = [];
    const multilingualHits = [];
    for (const tok of meaningfulTokens) {
      if (MULTILINGUAL_LEXICON[tok]) {
        multilingualHits.push(tok);
        for (const mapped of MULTILINGUAL_LEXICON[tok]) {
          if (!translatedTerms.includes(mapped)) translatedTerms.push(mapped);
        }
      }
    }

    // Typo correction per token against indexed vocabulary (single pass shared across queries & display)
    const typoMap = new Map();
    const correctedWords = [];
    if (!isbn && field !== 'isbn') {
      const longSentence = allWords.length >= 5;
      for (const tok of meaningfulTokens) {
        if (longSentence && tok.length < 7) continue;
        const best = findTypoCandidate(tok);
        if (best) {
          typoMap.set(tok, best);
          correctedWords.push(best);
        }
      }
    }
    const hasTypoCorrection = correctedWords.length > 0;

    const searchPhraseWithTranslations = [folded, ...translatedTerms, ...correctedWords].join(' ');
    const triggerTokens = tokenizeText(searchPhraseWithTranslations, true);
    const matchedConcepts = [];
    const expansionTerms = new Set([...translatedTerms, ...correctedWords]);
    const preferredGenres = new Set();

    for (const c of CONCEPT_CLUSTERS) {
      let hitStrength = 0;
      for (const trig of c.triggers) {
        if (phraseMatchesTrigger(triggerTokens, searchPhraseWithTranslations, trig)) {
          hitStrength += trig.includes(' ') ? 3 : 2;
        }
      }
      if (hitStrength > 0) {
        matchedConcepts.push({ id: c.id, label: c.label, strength: hitStrength, providerQueries: c.providerQueries });
        c.expansions.forEach((e) => expansionTerms.add(e));
        c.preferredGenres.forEach((g) => preferredGenres.add(g));
      }
    }
    matchedConcepts.sort((a, b) => b.strength - a.strength);

    const isNaturalLanguage = Boolean(
      !isbn &&
      (allWords.length >= 4 ||
        /\b(about|novel|story|stories|character|who|where|into|developing|beginner|looking for|recommend)\b/i.test(folded) ||
        matchedConcepts.length > 0 ||
        multilingualHits.length > 0)
    );

    const repairedPhrase = hasTypoCorrection
      ? cleanTerm.split(/\s+/).map((w) => typoMap.get(foldAccents(w).replace(/[^a-z]/g, '')) || w).join(' ')
      : '';

    // Build provider-safe expansion queries for upstream federated registries
    const providerQueries = [];
    if (isbn) {
      providerQueries.push(cleanTerm);
    } else if (field !== 'all') {
      providerQueries.push(cleanTerm);
    } else {
      if (repairedPhrase && meaningfulTokens.length <= 5 && foldAccents(repairedPhrase) !== folded) {
        providerQueries.push(repairedPhrase);
      }
      if (!isNaturalLanguage) {
        providerQueries.push(cleanTerm);
      } else {
        if (matchedConcepts.length > 0) {
          for (const mc of matchedConcepts.slice(0, 2)) {
            for (const pq of mc.providerQueries.slice(0, 2)) {
              if (!providerQueries.includes(pq)) providerQueries.push(pq);
            }
          }
        }
        const conciseKeywords = Array.from(new Set([
          ...meaningfulTokens.filter((t) => !MULTILINGUAL_LEXICON[t]).slice(0, 4),
          ...translatedTerms.slice(0, 3)
        ])).join(' ').trim();
        if (conciseKeywords && conciseKeywords.length >= 3 && !providerQueries.includes(conciseKeywords)) {
          providerQueries.push(conciseKeywords);
        }
        if (providerQueries.length === 0) providerQueries.push(cleanTerm);
      }
    }

    const correctedDisplay = (repairedPhrase && foldAccents(repairedPhrase) !== folded) ? repairedPhrase : '';

    return {
      raw,
      cleanTerm,
      folded,
      field,
      isbn,
      meaningfulTokens,
      stems,
      translatedTerms,
      multilingualHits,
      correctedWords,
      correctedDisplay,
      matchedConcepts,
      expansionTerms: Array.from(expansionTerms),
      preferredGenres: Array.from(preferredGenres),
      isNaturalLanguage,
      providerQueries: providerQueries.slice(0, 3)
    };
  }

  function scoreBook(book, analyzedOrQuery, pool = null) {
    if (!book) return { score: 0, reasons: [] };
    const analyzed = (analyzedOrQuery && typeof analyzedOrQuery === 'object' && 'cleanTerm' in analyzedOrQuery)
      ? analyzedOrQuery
      : analyzeQuery(analyzedOrQuery || '', 'all', pool);

    if (!analyzed.cleanTerm) return { score: 0, reasons: [] };
    if (Array.isArray(pool) && pool.length > 0) ensureIndex(pool);

    const q = analyzed.folded;
    const title = foldAccents(book.title || '');
    const author = foldAccents(book.author || '');
    const publisher = foldAccents(book.publisher || '');
    const genre = foldAccents(book.genre || book.topic || '');
    const isbnClean = String(book.isbn || '').toLowerCase().replace(/[^0-9x]/g, '');
    const qIsbnClean = analyzed.isbn ? analyzed.isbn.toLowerCase() : q.replace(/[^0-9x]/g, '');
    const reasons = [];

    let exactScore = 0;
    let fuzzyScore = 0;
    let lexicalScore = 0;
    let semanticScore = 0;

    // 1. Deterministic ISBN & Exact Field Priority
    if (isbnClean && qIsbnClean.length >= 9 && (isbnClean === qIsbnClean || isbnClean.includes(qIsbnClean))) {
      exactScore += isbnClean === qIsbnClean ? 260 : 175;
      reasons.push('Exact ISBN Match');
    }

    if (analyzed.field === 'isbn') {
      return { score: exactScore, reasons };
    }
    if (analyzed.field === 'title') {
      if (title === q) exactScore += 180;
      else if (title.startsWith(q)) exactScore += 130;
      else if (title.includes(q)) exactScore += 95;
      else {
        const hitToks = analyzed.meaningfulTokens.filter((t) => title.includes(t) || editDistanceBounded(t, title.split(' ')[0] || '', 2) <= 2);
        fuzzyScore += hitToks.length * 24;
      }
      return { score: exactScore + fuzzyScore, reasons: exactScore + fuzzyScore > 0 ? ['Title Match'] : [] };
    }
    if (analyzed.field === 'author') {
      if (author === q) exactScore += 180;
      else if (author.includes(q)) exactScore += 120;
      else {
        for (const qt of analyzed.meaningfulTokens) {
          if (author.includes(qt)) fuzzyScore += 36;
          else if (qt.length >= 4) {
            const aWords = author.split(/[^a-z]+/).filter(Boolean);
            if (aWords.some((aw) => editDistanceBounded(qt, aw, 2) <= 2)) fuzzyScore += 28;
          }
        }
      }
      return { score: exactScore + fuzzyScore, reasons: exactScore + fuzzyScore > 0 ? ['Author Match'] : [] };
    }

    if (title === q) {
      exactScore += 170;
      reasons.push('Exact Title');
    } else if (title.startsWith(q)) {
      exactScore += 120;
      reasons.push('Title Prefix');
    } else if (title.includes(q)) {
      exactScore += 88;
      reasons.push('Title Match');
    }

    if (author === q) {
      exactScore += 140;
      reasons.push('Exact Author');
    } else if (author.includes(q)) {
      exactScore += 82;
      reasons.push('Author Match');
    }

    if (publisher && publisher.includes(q)) exactScore += 32;

    // 2. BM25 + Token & Typo Fuzzy Match
    const docEntry = cachedDocTokens.get(book.id);
    const corpusText = docEntry ? docEntry.rawFolded : foldAccents(buildBookSearchText(book));
    const corpusWords = corpusText.split(/[^a-z0-9\u0400-\u04ff\u0900-\u097f\u4e00-\u9fff]+/).filter(Boolean);
    const totalDocs = Math.max(10, cachedDocTokens.size || 67);
    const dl = docEntry ? docEntry.len : Math.max(8, corpusWords.length);
    const k1 = 1.4;
    const bParam = 0.65;

    const activeTerms = Array.from(new Set([...analyzed.meaningfulTokens, ...analyzed.correctedWords]));
    let tokenMatches = 0;
    for (const qt of activeTerms) {
      const stem = cleanStem(qt);
      if (title.includes(qt)) {
        lexicalScore += 26;
        tokenMatches++;
      } else if (author.includes(qt)) {
        lexicalScore += 22;
        tokenMatches++;
      } else if (genre.includes(qt)) {
        lexicalScore += 16;
        tokenMatches++;
      } else if (corpusText.includes(qt) || (stem.length >= 4 && corpusText.includes(stem))) {
        const df = Math.max(1, cachedDocFreq.get(qt) || cachedDocFreq.get(stem) || 1);
        const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
        const tf = docEntry ? (docEntry.tf.get(qt) || docEntry.tf.get(stem) || 1) : 1;
        const bm25 = idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - bParam + bParam * (dl / cachedAvgDocLen))));
        lexicalScore += Math.min(22, Math.max(8, bm25 * 5.2));
        tokenMatches++;
      } else if (qt.length >= 4 && /^[a-z]+$/.test(qt)) {
        const titleAuthorWords = `${title} ${author}`.split(/[^a-z]+/).filter((w) => w.length >= 4);
        let fuzzyDelta = 0;
        if (titleAuthorWords.some((hw) => editDistanceBounded(qt, hw, 2) <= 2)) {
          fuzzyDelta = 17;
          tokenMatches++;
        } else if (corpusWords.some((cw) => cw.length >= 4 && Math.abs(cw.length - qt.length) <= 2 && editDistanceBounded(qt, cw, 2) <= 2)) {
          fuzzyDelta = 11;
          tokenMatches++;
        }
        fuzzyScore += fuzzyDelta;
      }
    }
    if (fuzzyScore > 0 && exactScore === 0) reasons.push('Spelling Recovery');
    if (tokenMatches >= 2 && exactScore === 0) lexicalScore += Math.min(24, tokenMatches * 5);

    // 3. Semantic Plot, Theme, Multilingual & Character Resonance
    if (analyzed.expansionTerms.length > 0) {
      let semHits = 0;
      let strongSemHits = 0;
      for (const exp of analyzed.expansionTerms) {
        const expFold = foldAccents(exp);
        if (!expFold) continue;
        if (title.includes(expFold)) {
          semanticScore += expFold.includes(' ') ? 36 : 22;
          strongSemHits++;
        } else if (author.includes(expFold)) {
          semanticScore += 22;
          strongSemHits++;
        } else if (corpusText.includes(expFold)) {
          semanticScore += expFold.includes(' ') ? 20 : 11;
          semHits++;
        }
      }
      if (analyzed.preferredGenres.some((g) => genre === g.toLowerCase())) {
        semanticScore += (strongSemHits > 0 || semHits > 0) ? 14 : 6;
      }
      if ((strongSemHits > 0 || semHits >= 2) && analyzed.matchedConcepts[0]) {
        reasons.push(analyzed.matchedConcepts[0].label);
      } else if (analyzed.translatedTerms.length > 0 && (semHits > 0 || strongSemHits > 0)) {
        reasons.push('Multilingual Match');
      }
    }

    const relevanceTotal = exactScore + fuzzyScore + lexicalScore + semanticScore;
    if (relevanceTotal <= 0) return { score: 0, reasons: [] };

    // 4. Quality tie-breakers (applied ONLY when relevance > 0)
    let bonus = 0;
    if (book.availabilityStatus === 'full_text' || book.verifiedComplete) bonus += 4;
    else if (book.availabilityStatus === 'open_access') bonus += 2;
    if (book.coverUrl) bonus += 1.5;

    return {
      score: Math.round((relevanceTotal + bonus) * 10) / 10,
      reasons: Array.from(new Set(reasons)).slice(0, 2)
    };
  }

  function rankPool(rawQuery, pool, options = {}) {
    const analyzed = analyzeQuery(rawQuery, options.field || 'all', pool);
    const minScore = Number(options.minScore ?? 12);
    const scored = [];
    for (const b of (pool || [])) {
      const res = scoreBook(b, analyzed, pool);
      if (res.score >= minScore) {
        scored.push({ book: b, score: res.score, reasons: res.reasons });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    const limit = Number(options.limit || scored.length);
    return {
      analyzed,
      items: scored.slice(0, limit)
    };
  }

  function getContextualRecommendations(rawQuery, pool, primaryBooks = [], limit = 5) {
    const analyzed = typeof rawQuery === 'object' && rawQuery && 'cleanTerm' in rawQuery
      ? rawQuery
      : analyzeQuery(rawQuery || '', 'all', pool);
    const excludeIds = new Set((primaryBooks || []).slice(0, 6).map((b) => b.id));
    const seedGenres = new Set([
      ...analyzed.preferredGenres,
      ...(primaryBooks || []).slice(0, 4).map((b) => b.genre || b.topic).filter(Boolean)
    ]);
    const candidates = [];
    for (const b of (pool || [])) {
      if (!b || !b.id || excludeIds.has(b.id)) continue;
      let sim = 0;
      const bg = b.genre || b.topic || '';
      if (seedGenres.has(bg)) sim += 12;
      const baseRes = scoreBook(b, analyzed, pool);
      sim += baseRes.score * 0.6;
      if (analyzed.expansionTerms.some((t) => buildBookSearchText(b).toLowerCase().includes(t))) {
        sim += 10;
      }
      if (sim >= 16) candidates.push({ book: b, score: sim });
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates.slice(0, limit).map((c) => c.book);
  }

  function suggestSpellCorrection(rawQuery, pool) {
    const analyzed = analyzeQuery(rawQuery, 'all', pool);
    if (analyzed.correctedDisplay) return analyzed.correctedDisplay;
    if (analyzed.meaningfulTokens.length === 0) return '';
    ensureIndex(pool);
    const qWords = String(rawQuery || '').trim().split(/\s+/);
    let changed = false;
    const repaired = qWords.map((w) => {
      const fw = foldAccents(w).replace(/[^a-z]/g, '');
      if (fw.length < 4 || cachedVocab.has(fw) || STOP_WORDS.has(fw)) return w;
      let best = w;
      let bestDist = 3;
      for (const cand of cachedVocab) {
        if (Math.abs(cand.length - fw.length) > 2) continue;
        const d = editDistanceBounded(fw, cand, 2);
        if (d > 0 && d < bestDist) {
          bestDist = d;
          best = cand;
        }
      }
      if (best !== w) changed = true;
      return best;
    });
    return changed ? repaired.join(' ') : '';
  }

  global.HelixSemanticSearch = {
    analyzeQuery,
    ensureIndex,
    scoreBook,
    rankPool,
    getContextualRecommendations,
    suggestSpellCorrection,
    foldAccents,
    editDistanceBounded
  };
})(window);
