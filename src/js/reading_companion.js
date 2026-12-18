/**
 * Helix Reader — Phase 2: Book-Aware AI Reading Companion
 * Grounded retrieval-augmented reading assistance with strict spoiler protection,
 * 3 reading depths, multilingual framing, zero-fabrication verification,
 * and privacy-first optional free AI integration (Chrome Built-in AI / Opt-In Gemini BYOK).
 */
(function (global) {
  'use strict';

  const SESSION_GEMINI_KEY = 'helix_companion_gemini_key_session';
  const SESSION_ENGINE_KEY = 'helix_companion_engine_session';
  const SESSION_PRIVATE_CONSENT_KEY = 'helix_companion_private_cloud_consent';
  const SESSION_LEVEL_KEY = 'helix_companion_level_session';
  const SESSION_LANG_KEY = 'helix_companion_lang_session';

  const SUPPORTED_LANGUAGES = [
    { code: 'en', label: 'English', native: 'English' },
    { code: 'es', label: 'Spanish', native: 'Español' },
    { code: 'fr', label: 'French', native: 'Français' },
    { code: 'de', label: 'German', native: 'Deutsch' },
    { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
    { code: 'it', label: 'Italian', native: 'Italiano' },
    { code: 'pt', label: 'Portuguese', native: 'Português' }
  ];

  const LEVEL_OPTIONS = [
    { id: 'beginner', label: 'Beginner' },
    { id: 'intermediate', label: 'Intermediate' },
    { id: 'advanced', label: 'Advanced' }
  ];

  const MODE_LABELS = {
    ask: 'Book Q&A',
    simplify_sentence: 'Plain Language',
    explain_paragraph: 'Passage Breakdown',
    word_meaning: 'Contextual Word',
    historical_cultural: 'Historical & Cultural',
    literary_devices: 'Devices & Themes',
    character_motivation: 'Character Motivation',
    academic_technical: 'Technical & Academic'
  };

  const STOPWORDS = new Set([
    'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by', 'can', 'could',
    'did', 'do', 'does', 'doing', 'done', 'use', 'used', 'using', 'write', 'writes', 'written',
    'wrote', 'describe', 'describes', 'described', 'argue', 'argues', 'argued',
    'call', 'called', 'make', 'makes', 'made', 'give', 'gives', 'gave', 'view',
    'views', 'show', 'shows', 'know', 'knows', 'knew', 'think', 'thinks', 'thought',
    'summarize', 'summary', 'state', 'states', 'response', 'addressed', 'sent', 'archaic', 'term',
    'for', 'from', 'had', 'has', 'have', 'having',
    'he', 'her', 'here', 'hers', 'him', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it',
    'its', 'just', 'like', 'may', 'me', 'might', 'more', 'most', 'much', 'must', 'my', 'no',
    'nor', 'not', 'now', 'of', 'on', 'only', 'or', 'other', 'our', 'out', 'over', 'said',
    'say', 'says', 'she', 'should', 'so', 'some', 'such', 'than', 'that', 'the', 'their',
    'them', 'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too',
    'under', 'until', 'up', 'very', 'was', 'we', 'were', 'what', 'when', 'where', 'which',
    'while', 'who', 'whom', 'why', 'will', 'with', 'would', 'you', 'your',
    'book', 'chapter', 'chapters', 'passage', 'paragraph', 'text', 'explain', 'meaning',
    'mean', 'means', 'tell', 'describe', 'happens', 'happened', 'about', 'character',
    'que', 'como', 'por', 'para', 'con', 'los', 'las', 'una', 'uno', 'del',
    'dans', 'avec', 'pour', 'les', 'des', 'une', 'est', 'qui',
    'der', 'die', 'das', 'und', 'mit', 'auf', 'ein', 'eine', 'ist', 'wie', 'warum'
  ]);

  const NON_SPOILER_PROPER_NOUNS = new Set([
    'english', 'british', 'victorian', 'regency', 'roman', 'stoic', 'greek', 'homeric',
    'athenian', 'renaissance', 'french', 'spanish', 'german', 'italian', 'portuguese',
    'hindi', 'chinese', 'enlightenment', 'european', 'political', 'economy', 'chapter',
    'letter', 'book', 'section', 'part', 'preface', 'introduction', 'epilogue', 'simplify',
    'explain', 'historical', 'cultural', 'literary', 'technical', 'academic', 'narrative',
    'machiavelli', 'darwin', 'socrates', 'plato', 'aristotle', 'homer', 'shakespeare',
    'austen', 'shelley', 'dostoevsky', 'melville', 'dickens', 'tolstoy', 'wells', 'aurelius',
    'bingley', 'bennet', 'holmes', 'sherlock', 'odyssey', 'republic', 'prince', 'meditations'
  ]);

  const LITERARY_LEXICON = {
    countenance: 'facial expression or outward appearance',
    disdain: 'feeling that someone or something is unworthy of respect',
    sanguine: 'optimistic or hopeful, especially in a difficult situation',
    chagrin: 'distress or embarrassment at having failed or been humiliated',
    pernicious: 'having a harmful effect, especially in a gradual or subtle way',
    impetuous: 'acting quickly and without careful thought',
    ameliorate: 'make a bad or unsatisfactory situation better',
    vexed: 'annoyed, frustrated, or worried',
    amiable: 'having or displaying a friendly and pleasant manner',
    haughty: 'arrogantly superior and disdainful',
    supercilious: 'behaving as though one thinks one is superior to others',
    circumspect: 'wary and unwilling to take risks',
    fastidious: 'very attentive to accuracy and detail',
    acquiesce: 'accept something reluctantly but without protest',
    benevolent: 'well meaning and kindly',
    candid: 'truthful and straightforward; frank',
    eloquent: 'fluent or persuasive in speaking or writing',
    ephemeral: 'lasting for a very short time',
    equanimity: 'mental calmness and composure in a difficult situation',
    fortitude: 'courage in pain or adversity',
    ignominious: 'deserving or causing public disgrace or shame',
    indolent: 'wanting to avoid activity or exertion; lazy',
    magnanimous: 'generous or forgiving, especially toward a rival',
    melancholy: 'a feeling of pensive sadness',
    obstinate: 'stubbornly refusing to change one’s opinion or action',
    parsimonious: 'unwilling to spend money or use resources',
    perfidious: 'deceitful and untrustworthy',
    prudence: 'the quality of being cautious and showing good judgment',
    repugnant: 'extremely distasteful; unacceptable',
    solitude: 'the state or situation of being alone',
    temerity: 'excessive confidence or boldness; audacity',
    trepidation: 'a feeling of fear or agitation about something that may happen',
    zealous: 'having or showing strong enthusiasm or devotion',
    manifold: 'many and various',
    entail: 'a legal restriction keeping landed property inherited within a specific family line',
    fortune: 'wealth, social position, or destiny',
    complexion: 'natural appearance or character; facial color',
    felicity: 'intense happiness',
    disposition: 'a person’s inherent qualities of mind and character',
    endeavour: 'try hard to do or achieve something',
    conjecture: 'an opinion or conclusion formed on incomplete information',
    apprehension: 'anxiety or fear that something bad will happen, or understanding',
    solicitude: 'care or concern for someone or something',
    indignation: 'anger or annoyance provoked by unfair treatment',
    contemplation: 'the action of looking thoughtfully at something for a long time',
    desolation: 'a state of complete emptiness or destruction',
    wretched: 'in a very unhappy or unfortunate state',
    ardent: 'enthusiastic or passionate',
    imperious: 'assuming power or authority without justification; domineering',
    caprice: 'a sudden and unaccountable change of mood or behavior',
    duplicity: 'deceitfulness; double-dealing',
    mendacity: 'untruthfulness',
    erudite: 'having or showing great knowledge or learning',
    axiomatic: 'self-evident or unquestionable',
    epistemology: 'the theory of knowledge, especially regarding its methods, validity, and scope',
    empiricism: 'the theory that all knowledge derives from sense-experience and observation',
    syllogism: 'a form of reasoning in which a conclusion is drawn from two given premises',
    hegemony: 'leadership or dominance, especially by one country or social group over others',
    entropy: 'a measure of disorder or unavailability of energy in a system',
    dialectic: 'the inquiry into truth through reasoned dialogue or opposing forces',
    virtue: 'behavior showing high moral standards; excellence of character',
    avarice: 'extreme greed for wealth or material gain',
    tyranny: 'cruel and oppressive government or rule',
    sovereignty: 'supreme power or authority',
    hypothesis: 'a proposed explanation made as a starting point for investigation',
    corroborate: 'confirm or give support to a statement or finding',
    anomaly: 'something that deviates from what is standard, normal, or expected',
    axiom: 'a statement or proposition regarded as established or self-evidently true',
    corollary: 'a proposition that follows from one already proved',
    bourgeoisie: 'the capitalist class who own most of society’s wealth and means of production',
    proletariat: 'workers or working-class people, especially wage earners'
  };

  const HISTORICAL_NOTES = [
    {
      pattern: /\b(entail|entailed|estate|estates|heir|inheritance|ten thousand|five thousand|income)\b/i,
      title: 'English Inheritance & Property Law (Entailment)',
      note: 'In 18th–19th-century England, estates governed by strict settlement ("fee tail") often passed only to the nearest male heir, leaving daughters financially dependent on marriage or family generosity.'
    },
    {
      pattern: /\b(militia|regiment|officer|officers|meryton|brighton)\b/i,
      title: 'Napoleonic-Era County Militia',
      note: 'During the Napoleonic Wars, British home-defense militia regiments were stationed near provincial towns, bringing young officers into local society and assemblies.'
    },
    {
      pattern: /\b(assembly|ball|quadrille|minuet|country dance|carriage|chaise)\b/i,
      title: 'Regency Social Etiquette & Courtship',
      note: 'Public assemblies and formal balls functioned as regulated spaces for introductions and courtship under strict rules of chaperonage, rank, and polite conversation.'
    },
    {
      pattern: /\b(galvanism|electricity|spark|alchemy|cornelius agrippa|paracelsus|natural philosophy)\b/i,
      title: 'Early 19th-Century Natural Philosophy & Galvanism',
      note: 'Prior to modern chemistry and biology, "natural philosophy" bridged Enlightenment anatomy, Luigi Galvani’s experiments with bioelectricity, and older Renaissance alchemical writers.'
    },
    {
      pattern: /\b(victorian|london|hansom|cab|telegraph|scotland yard|gaslight|constable|detective)\b/i,
      title: 'Victorian Urban Life & Policing',
      note: 'Industrial-era London featured horse-drawn hansom cabs, gaslit fog, railway timetables, and the newly professionalized Metropolitan Police at Scotland Yard.'
    },
    {
      pattern: /\b(stoic|stoicism|logos|nature|meditations|providence|cosmos|reason|senate|rome|emperor|antoninus)\b/i,
      title: 'Roman Stoic Philosophy',
      note: 'Roman Stoics viewed human reason as part of a rational cosmic order (logos), teaching self-mastery, duty to the common good, and distinction between what lies inside and outside one’s control.'
    },
    {
      pattern: /\b(prince|principality|republic|fortuna|virtu|mercenary|florence|italy|borgia|machiavelli)\b/i,
      title: 'Renaissance Italian Politics',
      note: 'Early 16th-century Italy was fractured into competing city-states, papal territories, and foreign invasions, making political stability, mercenaries, and statecraft central concerns.'
    },
    {
      pattern: /\b(socrates|athens|agora|sophist|oracle|delphi|jury|hemlock|plato|dialogue)\b/i,
      title: 'Classical Athenian Democracy & Philosophy',
      note: 'In 5th-century BCE Athens, citizens debated law and ethics in public courts and the Agora, where Socrates’ dialectical questioning challenged conventional authority.'
    },
    {
      pattern: /\b(natural selection|species|evolution|beagle|variety|domestication|fossil|geology|variation)\b/i,
      title: '19th-Century Natural History & Evolutionary Debate',
      note: 'Drawing on breeding practices, biogeography, and fossil geology, 19th-century naturalists explained how heritable variation and differential survival transform populations over deep time.'
    },
    {
      pattern: /\b(relativity|lorentz|ether|simultaneity|light|velocity|gravitation|inertial|spacetime)\b/i,
      title: 'Classical Mechanics to Relativity',
      note: 'Early 20th-century physics resolved conflicts between Newtonian mechanics and Maxwellian electromagnetism by replacing absolute time and stationary ether with invariant light speed.'
    },
    {
      pattern: /\b(division of labour|division of labor|labour|labor|pin|stock|capital|mercantile|invisible hand|barter|wealth|value)\b/i,
      title: 'Enlightenment Political Economy',
      note: '18th-century political economy analyzed how specialization ("division of labor"), markets, and capital accumulation increased productivity relative to older mercantilist bullion policies.'
    },
    {
      pattern: /\b(odysseus|ithaca|troy|olympus|zeus|athena|poseidon|muse|achaean|hospitality|xenia)\b/i,
      title: 'Homeric Epic & Ancient Greek Xenia',
      note: 'Ancient Greek epic culture treated xenia (sacred guest-host reciprocity protected by Zeus) as a foundational moral duty, alongside oral poetic invocation of the Muse.'
    },
    {
      pattern: /\b(whale|whaling|nantucket|harpoon|quarter-deck|ship|mariner|compass|mast)\b/i,
      title: '19th-Century Maritime Whaling Industry',
      note: 'Multi-year oceanic whaling voyages out of ports like Nantucket and New Bedford linked global trade, multi-ethnic crews, and perilous industrial oil extraction at sea.'
    }
  ];

  const UI_I18N = {
    en: {
      scopeNote: (ch, total) => `Spoiler-free scope: grounded strictly in Chapters 1–${ch} of ${total}.`,
      spoilerBlockedTitle: 'Spoiler Protection Active',
      spoilerBlockedBody: (ch) => `That question references events, terms, or chapters beyond Chapter ${ch}, which you haven’t reached yet. Keep reading or switch chapters if you want to unlock later context.`,
      insufficientTitle: 'Insufficient Grounded Evidence',
      insufficientBody: (ch, title) => `I could not find supporting evidence for that query in Chapters 1–${ch} of "${title}". I will not invent plot details or quotations.`,
      evidenceHeading: 'Supporting Passages',
      takeawayHeading: 'Grounded Explanation',
      citationsHeading: 'Citations',
      jumpLabel: 'Jump to passage',
      levelNames: { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' },
      translatedNote: 'Response framed and translated using grounded session text.'
    },
    es: {
      scopeNote: (ch, total) => `Sin spoilers: basado únicamente en los capítulos 1–${ch} de ${total}.`,
      spoilerBlockedTitle: 'Protección contra spoilers activa',
      spoilerBlockedBody: (ch) => `Tu pregunta hace referencia a hechos o términos posteriores al capítulo ${ch}. Sigue leyendo para desbloquear esa parte sin arruinar la historia.`,
      insufficientTitle: 'Evidencia insuficiente en el texto leído',
      spoilerNote: 'Sin spoilers',
      insufficientBody: (ch, title) => `No encontré evidencia en los capítulos 1–${ch} de "${title}" para confirmar esa pregunta. No inventaré citas ni hechos.`,
      evidenceHeading: 'Pasajes de apoyo',
      takeawayHeading: 'Explicación fundamentada',
      citationsHeading: 'Citas',
      jumpLabel: 'Ir al pasaje',
      levelNames: { beginner: 'Principiante', intermediate: 'Intermedio', advanced: 'Avanzado' },
      translatedNote: 'Explicación estructurada en español a partir del texto verificado.'
    },
    fr: {
      scopeNote: (ch, total) => `Sans divulgâchage : fondé uniquement sur les chapitres 1–${ch} sur ${total}.`,
      spoilerBlockedTitle: 'Protection anti-spoilers active',
      spoilerBlockedBody: (ch) => `Cette question porte sur des éléments situés après le chapitre ${ch}. Poursuivez votre lecture pour débloquer la suite sans divulgâchage.`,
      insufficientTitle: 'Preuves insuffisantes dans le texte lu',
      insufficientBody: (ch, title) => `Aucune preuve suffisante n’apparaît dans les chapitres 1–${ch} de « ${title} ». Aucune citation ni scène ne sera inventée.`,
      evidenceHeading: 'Passages justificatifs',
      takeawayHeading: 'Explication fondée sur le texte',
      citationsHeading: 'Références',
      jumpLabel: 'Aller au passage',
      levelNames: { beginner: 'Débutant', intermediate: 'Intermédiaire', advanced: 'Avancé' },
      translatedNote: 'Explication présentée en français à partir du texte vérifié.'
    },
    de: {
      scopeNote: (ch, total) => `Ohne Spoiler: strikt auf Kapitel 1–${ch} von ${total} begrenzt.`,
      spoilerBlockedTitle: 'Spoilerschutz aktiv',
      spoilerBlockedBody: (ch) => `Diese Frage bezieht sich auf Ereignisse oder Begriffe nach Kapitel ${ch}. Lesen Sie weiter, um spätere Abschnitte spoilerfrei freizuschalten.`,
      insufficientTitle: 'Unzureichende Textbelege',
      insufficientBody: (ch, title) => `In den Kapiteln 1–${ch} von „${title}“ wurden keine passenden Belege gefunden. Es werden keine Inhalte erfunden.`,
      evidenceHeading: 'Belegstellen',
      takeawayHeading: 'Textgestützte Erklärung',
      citationsHeading: 'Quellenverweise',
      jumpLabel: 'Zur Textstelle',
      levelNames: { beginner: 'Einsteiger', intermediate: 'Mittelstufe', advanced: 'Fortgeschritten' },
      translatedNote: 'Erklärung auf Deutsch auf Basis der gelesenen Textstellen.'
    },
    hi: {
      scopeNote: (ch, total) => `स्पॉइलर-मुक्त दायरा: केवल अध्याय 1–${ch} (कुल ${total}) पर आधारित।`,
      spoilerBlockedTitle: 'स्पॉइलर सुरक्षा सक्रिय है',
      spoilerBlockedBody: (ch) => `यह प्रश्न अध्याय ${ch} के बाद के भाग से जुड़ा है जिसे आपने अभी पढ़ा नहीं है। आगे पढ़ने पर ही वह भाग अनलॉक होगा।`,
      insufficientTitle: 'पढ़े गए पाठ में पर्याप्त प्रमाण नहीं',
      insufficientBody: (ch, title) => `"${title}" के अध्याय 1–${ch} में इस प्रश्न के लिए कोई ठोस पाठ-प्रमाण नहीं मिला। कोई काल्पनिक उद्धरण नहीं जोड़ा जाएगा।`,
      evidenceHeading: 'सहायक उद्धरण',
      takeawayHeading: 'पाठ-आधारित व्याख्या',
      citationsHeading: 'संदर्भ',
      jumpLabel: 'अनुच्छेद पर जाएँ',
      levelNames: { beginner: 'सरल (आरंभिक)', intermediate: 'मध्यम', advanced: 'उच्च (गहन)' },
      translatedNote: 'सत्यापित पुस्तक पाठ के आधार पर हिन्दी में व्याख्या।'
    },
    it: {
      scopeNote: (ch, total) => `Senza spoiler: basato esclusivamente sui capitoli 1–${ch} di ${total}.`,
      spoilerBlockedTitle: 'Protezione anti-spoiler attiva',
      spoilerBlockedBody: (ch) => `La domanda fa riferimento a contenuti successivi al capitolo ${ch}. Continua a leggere per sbloccarli senza anticipazioni.`,
      insufficientTitle: 'Prove insufficienti nel testo letto',
      insufficientBody: (ch, title) => `Non sono stati trovati riscontri nei capitoli 1–${ch} di "${title}". Nessuna citazione verrà inventata.`,
      evidenceHeading: 'Passaggi di supporto',
      takeawayHeading: 'Spiegazione basata sul testo',
      citationsHeading: 'Citazioni',
      jumpLabel: 'Vai al passaggio',
      levelNames: { beginner: 'Principiante', intermediate: 'Intermedio', advanced: 'Avanzato' },
      translatedNote: 'Risposta in italiano fondata sul testo verificato.'
    },
    pt: {
      scopeNote: (ch, total) => `Sem spoilers: baseado apenas nos capítulos 1–${ch} de ${total}.`,
      spoilerBlockedTitle: 'Proteção contra spoilers ativa',
      spoilerBlockedBody: (ch) => `Esta pergunta menciona elementos após o capítulo ${ch}. Continue lendo para liberar os próximos capítulos sem spoilers.`,
      insufficientTitle: 'Evidências insuficientes no texto lido',
      insufficientBody: (ch, title) => `Não há evidências nos capítulos 1–${ch} de "${title}" para responder com segurança. Nenhum trecho será inventado.`,
      evidenceHeading: 'Trechos de apoio',
      takeawayHeading: 'Explicação fundamentada',
      citationsHeading: 'Citações',
      jumpLabel: 'Ir para o trecho',
      levelNames: { beginner: 'Iniciante', intermediate: 'Intermediário', advanced: 'Avançado' },
      translatedNote: 'Explicação em português baseada no texto verificado.'
    }
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeSessionGet(key, fallback = '') {
    try {
      return sessionStorage.getItem(key) || fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeSessionSet(key, val) {
    try {
      if (val) sessionStorage.setItem(key, val);
      else sessionStorage.removeItem(key);
    } catch (_) {}
  }

  function normalizeToken(tok) {
    return String(tok || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/^[^a-z0-9\u0900-\u097f]+|[^a-z0-9\u0900-\u097f]+$/gi, '');
  }

  function stemWord(word) {
    const w = normalizeToken(word);
    if (w.length <= 4) return w;
    if (w.endsWith('ies') && w.length > 5) return w.slice(0, -3) + 'y';
    if (w.endsWith('ing') && w.length > 6) return w.slice(0, -3);
    if (w.endsWith('ed') && w.length > 5) return w.slice(0, -2);
    if (w.endsWith('es') && w.length > 5) return w.slice(0, -2);
    if (w.endsWith('s') && !w.endsWith('ss') && w.length > 4) return w.slice(0, -1);
    return w;
  }

  function tokenize(text) {
    const raw = String(text || '').match(/[\p{L}\p{N}’'-]+/gu) || [];
    const tokens = [];
    for (const r of raw) {
      const n = normalizeToken(r);
      if (n && n.length >= 2 && !STOPWORDS.has(n)) tokens.push(n);
    }
    return tokens;
  }

  function splitSentences(text) {
    const masked = String(text || '')
      .replace(/\s+/g, ' ')
      .replace(/\b(Mr|Mrs|Ms|Dr|St|Prof|Capt|Col|Gen|Lt|Sgt|Rev|Hon|Sr|Jr|Mt)\./g, '$1\u0000');
    return masked
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"“'‘(\[])/)
      .map(s => s.replace(/\u0000/g, '.').trim())
      .filter(Boolean);
  }

  function trimQuote(text, maxChars = 240) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxChars) return clean;
    return clean.slice(0, maxChars - 1).replace(/\s+\S*$/, '') + '…';
  }

  function formatChapterRangesLabel(nums) {
    if (!Array.isArray(nums) || !nums.length) return '';
    const sorted = [...new Set(nums)].sort((a, b) => a - b);
    const groups = [];
    let start = sorted[0];
    let prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev + 1) {
        prev = sorted[i];
      } else {
        groups.push(start === prev ? `${start}` : `${start}–${prev}`);
        start = sorted[i];
        prev = sorted[i];
      }
    }
    groups.push(start === prev ? `${start}` : `${start}–${prev}`);
    return groups.join(', ');
  }

  function buildReadIndex(chapters, activeChapterIdx) {
    const list = Array.isArray(chapters) ? chapters : [];
    const maxIdx = Math.max(0, Math.min(list.length - 1, Number(activeChapterIdx) || 0));
    const docs = [];
    const readVocab = new Set();
    const readStems = new Set();

    for (let c = 0; c < list.length; c++) {
      const ch = list[c];
      if (!ch) continue;
      const hasScopedItems = Array.isArray(ch.accessedItems);
      if (!hasScopedItems && c > maxIdx) continue;
      const chTitle = ch.title || `Chapter ${c + 1}`;
      const entriesForCh = hasScopedItems
        ? ch.accessedItems.map(it => ({ paraIdx: it.paraIdx, text: it.text }))
        : (Array.isArray(ch.paragraphs) ? ch.paragraphs.map((text, p) => ({ paraIdx: p, text })) : []);
      if (!entriesForCh.length) continue;

      const titleTokens = tokenize(chTitle);
      for (const item of entriesForCh) {
        const text = String(item.text || '').trim();
        if (!text) continue;
        const p = Number.isFinite(item.paraIdx) ? item.paraIdx : 0;
        const tokens = tokenize(text);
        const tf = new Map();
        for (const t of tokens) {
          readVocab.add(t);
          const s = stemWord(t);
          readStems.add(s);
          tf.set(t, (tf.get(t) || 0) + 1);
          tf.set(s, (tf.get(s) || 0) + 0.5);
        }
        for (const tt of titleTokens) {
          readVocab.add(tt);
          readStems.add(stemWord(tt));
          tf.set(tt, (tf.get(tt) || 0) + 0.6);
        }
        docs.push({
          chapterIdx: c,
          chapterNumber: c + 1,
          chapterTitle: chTitle,
          paraIdx: p,
          paraNumber: p + 1,
          text,
          lower: text.toLowerCase(),
          tokens,
          tf
        });
      }
    }

    return {
      docs,
      readVocab,
      readStems,
      maxChapterNumber: maxIdx + 1,
      totalChapters: list.length
    };
  }

  function detectSpoilerAttempt(query, chapters, activeChapterIdx, readIndex, opts = {}) {
    const q = String(query || '').trim();
    const list = Array.isArray(chapters) ? chapters : [];
    const currentNum = (Number(activeChapterIdx) || 0) + 1;
    const skippedSet = new Set(Array.isArray(opts.skippedChapters) ? opts.skippedChapters : []);
    const visitedSet = new Set(Array.isArray(opts.visitedChapters) ? opts.visitedChapters : []);
    if (!q) return { isSpoiler: false };

    // Local analysis on an explicitly selected snippet or stylistic devices cannot spoil later chapters
    if (opts.selectionText && String(opts.selectionText).trim().length > 0) return { isSpoiler: false };
    if (['simplify_sentence', 'explain_paragraph', 'literary_devices', 'word_meaning'].includes(opts.mode)) {
      return { isSpoiler: false };
    }

    // 1. Explicit skipped or unread future chapter / ending query
    const explicitChMatches = [...q.matchAll(/\b(?:chapter|ch\.?)\s*(\d+)\b/gi)];
    for (const m of explicitChMatches) {
      const requestedCh = parseInt(m[1], 10);
      if (skippedSet.has(requestedCh)) {
        return {
          isSpoiler: true,
          reason: `Chapter ${requestedCh} was skipped and has not been accessed yet.`
        };
      }
      if (requestedCh > currentNum && !visitedSet.has(requestedCh) && requestedCh <= list.length + 5) {
        return {
          isSpoiler: true,
          reason: `Requested Chapter ${requestedCh}, while current progress is Chapter ${currentNum}.`
        };
      }
    }

    if (/\b(how does (it|the book|the story) end|what happens at the end|in the ending|final chapter|epilogue|who dies at the end|ending of the book|later in the book)\b/i.test(q) && currentNum < list.length) {
      return {
        isSpoiler: true,
        reason: `Question asks about the ending or later chapters beyond Chapter ${currentNum}.`
      };
    }

    // 2. Boolean check against unaccessed chapters/paragraphs ONLY for unseen proper nouns (skipped or future characters/places)
    const bookMeta = new Set([
      ...tokenize(opts.book?.title || ''),
      ...tokenize(opts.book?.author || '')
    ]);
    const properNounsInQuery = [];
    for (const m of q.matchAll(/\b([A-Z][a-z]{2,})\b/g)) {
      const idx = m.index || 0;
      const w = normalizeToken(m[1]);
      if (!w || STOPWORDS.has(w) || NON_SPOILER_PROPER_NOUNS.has(w) || bookMeta.has(w)) continue;
      if (idx === 0 && /^(who|what|why|when|where|how|does|did|explain|simplify|identify|tell|break|in)\b/i.test(w)) continue;
      properNounsInQuery.push(w);
    }
    if (!properNounsInQuery.length) return { isSpoiler: false };

    const unaccessedPool = (opts.unaccessedTerms && typeof opts.unaccessedTerms.has === 'function')
      ? opts.unaccessedTerms
      : new Set();
    const rawUnreadTerms = new Set();
    if (!unaccessedPool.size) {
      for (let c = currentNum; c < list.length; c++) {
        const ch = list[c];
        if (!ch || !Array.isArray(ch.paragraphs)) continue;
        for (const p of ch.paragraphs) {
          const toks = tokenize(p);
          for (const t of toks) rawUnreadTerms.add(t);
        }
      }
    }

    const futureProperHit = properNounsInQuery.find(pn =>
      !readIndex.readVocab.has(pn) &&
      !readIndex.readStems.has(stemWord(pn)) &&
      (unaccessedPool.has(pn) || rawUnreadTerms.has(pn))
    );
    if (futureProperHit) {
      const skippedHint = skippedSet.size ? ' (or lies in skipped chapters)' : '';
      return {
        isSpoiler: true,
        reason: `"${futureProperHit}" does not appear in your visited passages yet${skippedHint}.`
      };
    }

    return { isSpoiler: false };
  }

  function retrievePassages(query, readIndex, opts = {}) {
    const docs = readIndex.docs || [];
    if (!docs.length) return { matches: [], maxScore: 0, queryTokens: [] };

    const activeChapterIdx = Number(opts.activeChapterIdx) || 0;
    const preferredParaIdx = Number.isFinite(opts.preferredParaIdx) ? opts.preferredParaIdx : -1;
    const selectionLower = String(opts.selectionText || '').trim().toLowerCase();
    const queryLower = String(query || '').trim().toLowerCase();
    const queryTokens = tokenize(query || '');
    const uniqueTokens = [...new Set(queryTokens)];

    // Document frequency for IDF weighting
    const df = new Map();
    for (const tok of uniqueTokens) {
      const s = stemWord(tok);
      let count = 0;
      for (const d of docs) {
        if (d.tf.has(tok) || d.tf.has(s)) count++;
      }
      df.set(tok, count);
    }

    const avgLen = Math.max(20, docs.reduce((acc, d) => acc + d.tokens.length, 0) / docs.length);
    const scored = [];

    for (const d of docs) {
      let score = 0;
      const dl = Math.max(1, d.tokens.length);

      for (const tok of uniqueTokens) {
        const s = stemWord(tok);
        const freq = (d.tf.get(tok) || 0) + (d.tf.get(s) || 0) * 0.45;
        if (freq > 0) {
          const rawIdf = Math.log(1 + (docs.length - (df.get(tok) || 0) + 0.5) / ((df.get(tok) || 0) + 0.5));
          const idf = Math.max(0.6, rawIdf);
          const k1 = 1.4;
          const b = 0.65;
          score += idf * ((freq * (k1 + 1)) / (freq + k1 * (1 - b + b * (dl / avgLen))));
        }
      }

      if (queryLower.length >= 6 && d.lower.includes(queryLower)) {
        score += 4.5;
      }

      if (selectionLower.length >= 8 && d.lower.includes(selectionLower.slice(0, 60))) {
        score += 8.0;
      }

      if (preferredParaIdx >= 0 && d.chapterIdx === activeChapterIdx && d.paraIdx === preferredParaIdx) {
        score += uniqueTokens.length === 0 ? 5.0 : 1.25;
      } else if (d.chapterIdx === activeChapterIdx && uniqueTokens.length === 0) {
        score += 1.0;
      }

      if (score > 0.05) {
        scored.push({ doc: d, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const limit = opts.limit || 4;
    const top = scored.slice(0, limit);
    return {
      matches: top,
      maxScore: top.length ? top[0].score : 0,
      queryTokens: uniqueTokens
    };
  }

  function inferIntent(query, requestedMode, selectionText) {
    if (requestedMode && requestedMode !== 'auto') return requestedMode;
    const q = String(query || '').trim().toLowerCase();
    const sel = String(selectionText || '').trim();
    if (sel && (!q || /\b(explain|simplify|this passage|selected|paragraph|sentence|what does this mean)\b/.test(q))) {
      return sel.split(/[.!?]+/).filter(Boolean).length <= 2 ? 'simplify_sentence' : 'explain_paragraph';
    }
    if (/\b(meaning of|what does .+ mean|define|definition of|word )\b/.test(q)) return 'word_meaning';
    if (/\b(histor|cultural|context|era|period|society|custom|century|law|myth)\b/.test(q)) return 'historical_cultural';
    if (/\b(literary device|metaphor|simile|irony|symbol|symbolism|theme|motif|tone|imagery|foreshadow|alliteration)\b/.test(q)) return 'literary_devices';
    if (/\b(why did|why does|motivat|intent|intention|feel toward|feel about|attitude)\b/.test(q)) return 'character_motivation';
    if (/\b(simplify|simple language|plain english|rephrase|hard sentence|difficult sentence)\b/.test(q)) return 'simplify_sentence';
    if (/\b(technical|scientific|theory|equation|argument|premise|logic|academic|concept|experiment)\b/.test(q)) return 'academic_technical';
    if (sel) return 'explain_paragraph';
    return 'ask';
  }

  function detectLiteraryDevices(passageText) {
    const text = String(passageText || '');
    const sentences = splitSentences(text);
    const found = [];

    // Simile
    const simileMatch = text.match(/\b[\w'’-]{3,}\s+(?:like|as)\s+(?:a|an|the)\s+[\w'’-]{3,}(?:\s+[\w'’-]{2,})?/i);
    if (simileMatch) {
      found.push({ device: 'Simile / Comparison', evidence: simileMatch[0], note: 'Draws an explicit comparison using "like" or "as".' });
    }

    // Irony / Contrast
    const contrastMatch = sentences.find(s => /\b(though|although|yet|however|despite|contrary|universally acknowledged|must be in want)\b/i.test(s));
    if (contrastMatch) {
      found.push({ device: 'Irony / Rhetorical Contrast', evidence: trimQuote(contrastMatch, 150), note: 'Pivots on expectation versus reality or social satire.' });
    }

    // Dialogue tension / direct speech
    const quoteMatch = text.match(/[“"][^”"]{8,140}[”"]/);
    if (quoteMatch) {
      found.push({ device: 'Direct Speech & Voice', evidence: quoteMatch[0], note: 'Uses character voice and conversational pacing to reveal attitude.' });
    }

    // Repetition / Parallelism
    const words = tokenize(text);
    const counts = new Map();
    for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
    const repeated = [...counts.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (repeated.length) {
      found.push({
        device: 'Thematic Repetition / Lexical Motif',
        evidence: repeated.map(([w, n]) => `"${w}" (${n}×)`).join(', '),
        note: 'Recurring key concepts anchor the passage’s central concern.'
      });
    }

    // Alliteration
    const allit = text.match(/\b([bcdfghjklmnpqrstvwxyz])[a-z]{2,}\s+\1[a-z]{2,}\b/i);
    if (allit) {
      found.push({ device: 'Alliteration', evidence: allit[0], note: 'Repeated initial consonant sound creates rhythmic emphasis.' });
    }

    // Foreshadowing / Tension markers
    const tensionSent = sentences.find(s => /\b(fear|dread|ominous|fate|destiny|threat|suspect|warning|never again|doom|shadow)\b/i.test(s));
    if (tensionSent) {
      found.push({ device: 'Atmosphere / Foreshadowing Cue', evidence: trimQuote(tensionSent, 150), note: 'Introduces tension or anticipatory mood into the scene.' });
    }

    return found;
  }

  function findGlossaryMatches(text) {
    const tokens = tokenize(text);
    const seen = new Set();
    const hits = [];
    for (const tok of tokens) {
      if (seen.has(tok)) continue;
      if (LITERARY_LEXICON[tok]) {
        seen.add(tok);
        hits.push({ word: tok, meaning: LITERARY_LEXICON[tok] });
      }
      if (hits.length >= 6) break;
    }
    return hits;
  }

  function findHistoricalMatches(text, book) {
    const combined = `${text || ''} ${book?.genre || ''} ${book?.subject || ''}`;
    const notes = [];
    for (const item of HISTORICAL_NOTES) {
      if (item.pattern.test(combined)) {
        notes.push(item);
      }
      if (notes.length >= 3) break;
    }
    return notes;
  }

  function simplifyToPlainWords(text, level) {
    let out = String(text || '').replace(/\s+/g, ' ').trim();
    const glossary = findGlossaryMatches(out);
    for (const g of glossary) {
      const re = new RegExp(`\\b${g.word}\\b`, 'gi');
      out = out.replace(re, `${g.word} (${g.meaning})`);
    }
    const clauses = out
      .split(/[;—]+|,\s+(?=(?:which|who|whom|whose|although|though|while|because|since|but|yet|and)\b)/i)
      .map(c => c.trim())
      .filter(Boolean);
    if (level === 'beginner') {
      return clauses.map((c, idx) => `${idx + 1}. ${trimQuote(c, 160)}`).join('\n');
    }
    return clauses.map(c => `• ${trimQuote(c, 210)}`).join('\n');
  }

  function formatReadabilitySummary(text) {
    const tools = global.HelixTools;
    if (tools && typeof tools.analyzeReadability === 'function') {
      const r = tools.analyzeReadability(text);
      return `${r.wordCount} words · Avg ${r.avgSentenceLength} words/sentence · Reading band: ${r.gradeLevel}`;
    }
    const words = (String(text).match(/\b\w+\b/g) || []).length;
    const sents = Math.max(1, splitSentences(text).length);
    return `${words} words · ~${Math.round(words / sents)} words/sentence`;
  }

  function extractTargetWord(query, selectionText) {
    const selWords = String(selectionText || '').trim().match(/[\p{L}’'-]+/gu) || [];
    if (selWords.length === 1) return normalizeToken(selWords[0]);
    const quoted = String(query || '').match(/["'“]([^"'”]+)["'”]/);
    if (quoted) {
      const tok = normalizeToken(quoted[1].split(/\s+/)[0]);
      if (tok) return tok;
    }
    const m = String(query || '').match(/\b(?:meaning of|define|definition of|what does|word)\s+(?:the\s+|a\s+|an\s+|archaic\s+|difficult\s+|word\s+|term\s+)*([a-zA-Z’'-]+)/i);
    if (m) {
      const candidate = normalizeToken(m[1]);
      if (candidate && !STOPWORDS.has(candidate)) return candidate;
    }
    const tokens = tokenize(query);
    return tokens.find(t => LITERARY_LEXICON[t]) || tokens[tokens.length - 1] || '';
  }

  async function lookupExternalWordIfAllowed(word, book) {
    if (!word || !navigator.onLine) return null;
    if (book && book.isCustom && !hasPrivateCloudConsent()) return null;
    if (!global.HelixAPI || typeof global.HelixAPI.lookupDictionaryWord !== 'function') return null;
    try {
      const res = await global.HelixAPI.lookupDictionaryWord(word);
      if (res && res.definition) return res;
    } catch (_) {}
    return null;
  }

  function buildCharacterMotivationSummary(query, readIndex, activeChapterIdx, level) {
    const properMatches = [...String(query || '').matchAll(/\b([A-Z][a-z]{2,})\b/g)].map(m => m[1]);
    const fallbackChars = properMatches.length ? properMatches : [];
    const targetName = fallbackChars.find(n => !STOPWORDS.has(n.toLowerCase())) || (tokenize(query)[0] || '');

    const matchingDocs = readIndex.docs.filter(d => {
      if (!targetName) return d.chapterIdx === activeChapterIdx;
      return d.lower.includes(targetName.toLowerCase());
    });

    if (!matchingDocs.length) return null;

    const motiveCues = /\b(want|wanted|wish|wished|hope|hoped|fear|feared|resolve|resolved|determin|refus|promis|suspect|proud|pride|ashamed|anxious|love|loved|dislike|despis|duty|plan|ambition|reason|because)\b/i;
    const ranked = matchingDocs
      .map(d => {
        const sents = splitSentences(d.text);
        const cueSents = sents.filter(s => motiveCues.test(s));
        const score = (d.chapterIdx === activeChapterIdx ? 1.5 : 1) + cueSents.length * 2 + (/"[^"]+"|“[^”]+”/.test(d.text) ? 1 : 0);
        return { doc: d, cueSents, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    const evidenceBullets = ranked.map(r => {
      const s = r.cueSents[0] || splitSentences(r.doc.text)[0] || r.doc.text;
      return {
        chapterIdx: r.doc.chapterIdx,
        chapterNumber: r.doc.chapterNumber,
        paraIdx: r.doc.paraIdx,
        paraNumber: r.doc.paraNumber,
        chapterTitle: r.doc.chapterTitle,
        quote: trimQuote(s, 210)
      };
    });

    const displaySubject = targetName ? targetName.charAt(0).toUpperCase() + targetName.slice(1) : 'The figure in this scene';
    let summary = '';
    if (level === 'beginner') {
      summary = `Based strictly on Chapters 1–${readIndex.maxChapterNumber}, ${displaySubject} acts around what happens in these moments: ${evidenceBullets.map(b => b.quote).slice(0, 2).join(' ')}`;
    } else if (level === 'advanced') {
      summary = `Textual motivation profile for ${displaySubject} (constrained to Chapters 1–${readIndex.maxChapterNumber}): ${evidenceBullets.length} verified passages indicate explicit volition, social pressure, or emotional friction rather than unverified narrator speculation.`;
    } else {
      summary = `Through Chapter ${readIndex.maxChapterNumber}, ${displaySubject}’s choices are grounded in ${evidenceBullets.length} read passage(s) showing direct reactions, obligations, or intentions.`;
    }

    return { summary, citations: evidenceBullets };
  }

  function buildAcademicTechnicalBreakdown(targetText, matches, level) {
    const combined = targetText || matches.map(m => m.doc.text).join(' ');
    const sents = splitSentences(combined);
    const claimSents = sents.filter(s => /\b(therefore|thus|hence|consequently|because|implies|since|if|law|principle|hypothesis|result|shows|demonstrate|observe|means)\b/i.test(s));
    const keywords = (global.HelixTools && typeof global.HelixTools.extractKeywords === 'function')
      ? global.HelixTools.extractKeywords(combined, 6)
      : [...new Set(tokenize(combined))].slice(0, 6);
    const glossary = findGlossaryMatches(combined);
    const stats = formatReadabilitySummary(combined);

    const lead = claimSents[0] || sents[0] || trimQuote(combined, 200);
    let summary = '';
    if (level === 'beginner') {
      summary = `Plain technical takeaway: ${trimQuote(lead, 170)}. Key concepts to focus on: ${keywords.join(', ') || 'core claim in this passage'}.`;
    } else if (level === 'advanced') {
      summary = `Analytical structure (${stats}): Core proposition identified at "${trimQuote(lead, 170)}". Key conceptual terms: ${keywords.join(', ')}.`;
    } else {
      summary = `Conceptual breakdown: The passage builds its argument around "${trimQuote(lead, 170)}" using key concepts (${keywords.join(', ') || 'see text'}).`;
    }

    const details = [];
    if (claimSents.length > 1) details.push(`Logical transition: "${trimQuote(claimSents[1], 170)}"`);
    if (glossary.length) details.push(`Technical/formal vocabulary: ${glossary.map(g => `${g.word} — ${g.meaning}`).join('; ')}`);
    details.push(`Passage profile: ${stats}`);
    return { summary, details };
  }

  function buildExtractiveAnswer({ query, mode, level, language, book, chapters, activeChapterIdx, selectionText, preferredParaIdx, readIndex, wordData, skippedChapters, visitedChapters, unaccessedTerms, isLegacyConservative }) {
    const i18n = UI_I18N[language] || UI_I18N.en;
    const chNum = (Number(activeChapterIdx) || 0) + 1;
    const totalChapters = Array.isArray(chapters) ? chapters.length : 1;
    const activeChapter = (chapters && chapters[activeChapterIdx]) || { title: book?.title || 'Book', paragraphs: [] };
    const activeParas = Array.isArray(activeChapter.paragraphs) ? activeChapter.paragraphs : [];

    // Guard: PDF or image-only book with no extractable text
    if (!readIndex.docs.length) {
      return {
        status: 'insufficient',
        mode,
        level,
        language,
        engine: 'grounded',
        engineLabel: 'Local Extractive Grounded Assistance',
        spoilerScope: i18n.scopeNote(chNum, totalChapters),
        headline: i18n.insufficientTitle,
        body: `This edition of "${book?.title || 'this book'}" does not expose extractable paragraph text in the current view (for example, a canvas PDF page or unloaded section). Select readable text or open a text chapter so answers stay grounded.`,
        bullets: [],
        citations: []
      };
    }

    // Check spoiler first
    const spoilerCheck = detectSpoilerAttempt(query, chapters, activeChapterIdx, readIndex, {
      mode,
      book,
      selectionText,
      skippedChapters,
      visitedChapters,
      unaccessedTerms
    });
    if (spoilerCheck.isSpoiler) {
      return {
        status: 'spoiler_blocked',
        mode,
        level,
        language,
        engine: 'grounded',
        engineLabel: 'Local Extractive Grounded Assistance',
        spoilerScope: i18n.scopeNote(chNum, totalChapters),
        headline: i18n.spoilerBlockedTitle,
        body: `${i18n.spoilerBlockedBody(chNum)} (${spoilerCheck.reason})`,
        bullets: [],
        citations: []
      };
    }

    const retrieval = retrievePassages(query, readIndex, {
      activeChapterIdx,
      preferredParaIdx,
      selectionText,
      limit: 4
    });

    const targetText = String(selectionText || '').trim()
      || (preferredParaIdx >= 0 && activeParas[preferredParaIdx])
      || (retrieval.matches[0]?.doc.text)
      || activeParas[0]
      || '';

    // Strict insufficient-evidence guard: detect absent non-book topics & ungrounded claims
    const bookMetaTokens = new Set([
      ...tokenize(book?.title || ''),
      ...tokenize(book?.author || '')
    ]);
    const coreQueryTokens = retrieval.queryTokens.filter(t => !bookMetaTokens.has(t) && !NON_SPOILER_PROPER_NOUNS.has(t) && t.length >= 3);
    const matchedCore = coreQueryTokens.filter(t => readIndex.readVocab.has(t) || readIndex.readStems.has(stemWord(t)));
    const unmatchedCore = coreQueryTokens.filter(t => !readIndex.readVocab.has(t) && !readIndex.readStems.has(stemWord(t)));
    const missingProperNouns = [...String(query || '').matchAll(/\b([A-Za-z][a-zA-Z0-9]{2,})\b/g)]
      .filter((m, idx) => idx > 0 && /^[A-Z]/.test(m[1]))
      .map(m => normalizeToken(m[1]))
      .filter(w => w && !STOPWORDS.has(w) && !bookMetaTokens.has(w) && !NON_SPOILER_PROPER_NOUNS.has(w) && !readIndex.readVocab.has(w) && !readIndex.readStems.has(stemWord(w)));

    const isMetaPassageMode = ['simplify_sentence', 'explain_paragraph', 'literary_devices', 'historical_cultural', 'academic_technical'].includes(mode);
    const lacksCoreCoverage = coreQueryTokens.length > 0 && (
      matchedCore.length === 0 ||
      (unmatchedCore.length >= 2 && matchedCore.length / coreQueryTokens.length < 0.5) ||
      (missingProperNouns.length >= 1 && unmatchedCore.length >= 1 && mode === 'ask')
    );

    if (!selectionText && !isMetaPassageMode && (retrieval.maxScore < 0.75 || lacksCoreCoverage)) {
      return {
        status: 'insufficient',
        mode,
        level,
        language,
        engine: 'grounded',
        engineLabel: 'Local Extractive Grounded Assistance',
        spoilerScope: i18n.scopeNote(chNum, totalChapters),
        headline: i18n.insufficientTitle,
        body: i18n.insufficientBody(chNum, book?.title || 'this book'),
        bullets: [
          `Verified read chapters searched: Chapters 1–${chNum} (${readIndex.docs.length} paragraphs).`,
          `Unmatched query terms: ${retrieval.queryTokens.slice(0, 6).join(', ')}.`
        ],
        citations: []
      };
    }

    const baseCitations = (retrieval.matches.length ? retrieval.matches : [{ doc: readIndex.docs[0], score: 1 }])
      .filter(Boolean)
      .slice(0, 3)
      .map(m => ({
        chapterIdx: m.doc.chapterIdx,
        chapterNumber: m.doc.chapterNumber,
        paraIdx: m.doc.paraIdx,
        paraNumber: m.doc.paraNumber,
        chapterTitle: m.doc.chapterTitle,
        quote: trimQuote(m.doc.text, 220)
      }));

    let headline = i18n.takeawayHeading;
    let body = '';
    let bullets = [];
    let finalCitations = baseCitations;

    if (mode === 'simplify_sentence' || mode === 'explain_paragraph') {
      const simplified = simplifyToPlainWords(targetText, level);
      const glossary = findGlossaryMatches(targetText);
      const stats = formatReadabilitySummary(targetText);
      if (level === 'beginner') {
        headline = 'Simple Step-by-Step Meaning';
        body = `In plain words, this passage conveys the ideas broken down below without archaic phrasing (${stats}).`;
      } else if (level === 'advanced') {
        headline = 'Close Structural & Rhetorical Reading';
        body = `Clause-level breakdown grounded in Chapters 1–${chNum} (${stats}). Notice how subordinate clauses qualify the primary assertion:`;
      } else {
        headline = 'Clear Passage Explanation';
        body = `Here is a clear clause-by-clause explanation of the selected passage (${stats}):`;
      }
      bullets = simplified.split('\n').filter(Boolean);
      if (glossary.length) {
        bullets.push(`Key terms defined: ${glossary.map(g => `${g.word} = ${g.meaning}`).join(' · ')}`);
      }
      if (selectionText && baseCitations.length) {
        finalCitations = [baseCitations[0]];
      }
    } else if (mode === 'word_meaning') {
      const targetWord = extractTargetWord(query, selectionText);
      const lexMeaning = LITERARY_LEXICON[targetWord];
      const wordMatchDoc = readIndex.docs.find(d => d.lower.includes(targetWord)) || retrieval.matches[0]?.doc;
      const contextSent = wordMatchDoc
        ? (splitSentences(wordMatchDoc.text).find(s => s.toLowerCase().includes(targetWord)) || trimQuote(wordMatchDoc.text, 200))
        : '';

      if (!targetWord || (!lexMeaning && !wordData && !contextSent)) {
        return {
          status: 'insufficient',
          mode,
          level,
          language,
          engine: 'grounded',
          engineLabel: 'Local Extractive Grounded Assistance',
          spoilerScope: i18n.scopeNote(chNum, totalChapters),
          headline: i18n.insufficientTitle,
          body: i18n.insufficientBody(chNum, book?.title || 'this book'),
          bullets: [],
          citations: []
        };
      }

      headline = `Contextual Meaning: "${targetWord}"`;
      const defs = [];
      if (lexMeaning) defs.push(`Literary/contextual sense: ${lexMeaning}.`);
      if (wordData && wordData.definition) defs.push(`Dictionary (${wordData.partOfSpeech || 'term'}): ${wordData.definition}`);
      if (!defs.length) defs.push(`Appears in the read passage below with meaning shaped by the surrounding sentence.`);

      body = level === 'beginner'
        ? `"${targetWord}" here means: ${lexMeaning || wordData?.definition || 'check the quoted sentence below for its direct use in context.'}`
        : defs.join(' ');
      if (contextSent) bullets.push(`In context: "${trimQuote(contextSent, 200)}"`);
      if (wordMatchDoc) {
        finalCitations = [{
          chapterIdx: wordMatchDoc.chapterIdx,
          chapterNumber: wordMatchDoc.chapterNumber,
          paraIdx: wordMatchDoc.paraIdx,
          paraNumber: wordMatchDoc.paraNumber,
          chapterTitle: wordMatchDoc.chapterTitle,
          quote: trimQuote(wordMatchDoc.text, 220)
        }];
      }
    } else if (mode === 'historical_cultural') {
      const notes = findHistoricalMatches(`${query} ${targetText}`, book);
      headline = level === 'beginner'
        ? 'Simple Historical & Cultural Context'
        : (level === 'advanced' ? 'Analytical Historical & Cultural Context' : 'Historical & Cultural Context');
      if (notes.length) {
        body = level === 'beginner'
          ? `Historical background connected to the words in Chapters 1–${chNum}: ${notes[0].note}`
          : `Contextual background matched specifically to references present in your read passages (Chapters 1–${chNum}), kept separate from the author’s verbatim text:`;
        bullets = notes.map(n => `${n.title}: ${n.note}`);
      } else {
        body = `Based strictly on Chapters 1–${chNum} of "${book?.title || 'this book'}" (${book?.genre || 'Literary work'}), the cited passages below show the customs, institutions, or social norms directly depicted in the text.`;
        bullets = finalCitations.map(c => `From Ch. ${c.chapterNumber}, ¶${c.paraNumber}: "${trimQuote(c.quote, 170)}"`);
      }
    } else if (mode === 'literary_devices') {
      const devices = detectLiteraryDevices(targetText);
      headline = level === 'beginner'
        ? 'Simple Literary Devices & Motifs'
        : (level === 'advanced' ? 'Rhetorical & Stylistic Analysis' : 'Literary Devices & Thematic Signals');
      if (devices.length) {
        body = level === 'advanced'
          ? `Stylistic and rhetorical features observed directly in the verified text (Chapters 1–${chNum}):`
          : `Found ${devices.length} verifiable literary or stylistic pattern(s) in this passage:`;
        bullets = devices.map(d => `${d.device}: ${d.note} [Evidence: ${d.evidence}]`);
      } else {
        body = `This passage relies primarily on direct exposition or dialogue in Chapters 1–${chNum}; see the primary citation below.`;
        bullets = [`Tone/style note: ${formatReadabilitySummary(targetText)}`];
      }
    } else if (mode === 'character_motivation') {
      const charInfo = buildCharacterMotivationSummary(query, readIndex, activeChapterIdx, level);
      if (!charInfo) {
        return {
          status: 'insufficient',
          mode,
          level,
          language,
          engine: 'grounded',
          engineLabel: 'Local Extractive Grounded Assistance',
          spoilerScope: i18n.scopeNote(chNum, totalChapters),
          headline: i18n.insufficientTitle,
          body: i18n.insufficientBody(chNum, book?.title || 'this book'),
          bullets: [],
          citations: []
        };
      }
      headline = level === 'beginner'
        ? 'Simple Character Motivation Guide'
        : (level === 'advanced' ? 'Close Textual Motivation Analysis' : 'Text-Grounded Character Motivation');
      body = charInfo.summary;
      finalCitations = charInfo.citations;
      bullets = charInfo.citations.map(c => `Ch. ${c.chapterNumber} · ¶${c.paraNumber}: "${trimQuote(c.quote, 175)}"`);
    } else if (mode === 'academic_technical') {
      const tech = buildAcademicTechnicalBreakdown(targetText, retrieval.matches, level);
      headline = level === 'beginner'
        ? 'Simple Technical & Concept Summary'
        : (level === 'advanced' ? 'Rigorous Academic & Analytical Breakdown' : 'Academic & Technical Breakdown');
      body = tech.summary;
      bullets = tech.details;
    } else {
      // General grounded Q&A
      const topSentences = [];
      for (const m of retrieval.matches.slice(0, 3)) {
        const sents = splitSentences(m.doc.text);
        const bestSent = sents.sort((a, b) => {
          const sa = retrieval.queryTokens.filter(t => a.toLowerCase().includes(t)).length;
          const sb = retrieval.queryTokens.filter(t => b.toLowerCase().includes(t)).length;
          return sb - sa;
        })[0] || m.doc.text;
        topSentences.push(`Ch. ${m.doc.chapterNumber} · ¶${m.doc.paraNumber}: "${trimQuote(bestSent, 190)}"`);
      }

      const glossary = findGlossaryMatches(retrieval.matches[0]?.doc.text || targetText);
      if (level === 'beginner') {
        headline = 'Simple Answer from What You’ve Read';
        body = `Based strictly on Chapters 1–${chNum} of "${book?.title || 'Book'}", the most relevant passage directly addresses your question in the quotes below.`;
      } else if (level === 'advanced') {
        headline = 'Text-Grounded Analytical Synthesis';
        body = `Synthesized strictly from ${retrieval.matches.length} top-ranked passage(s) across Chapters 1–${chNum} of "${book?.title || 'Book'}" (unverified future chapters excluded):`;
      } else {
        headline = 'Answer Grounded in Read Chapters';
        body = `From Chapters 1–${chNum} of "${book?.title || 'Book'}", here is what the verified text establishes regarding "${trimQuote(query || activeChapter.title, 70)}":`;
      }
      bullets = topSentences;
      if (glossary.length) {
        bullets.push(`Vocabulary cue: ${glossary.slice(0, 3).map(g => `${g.word} (${g.meaning})`).join('; ')}`);
      }
    }

    return {
      status: 'ok',
      mode,
      level,
      language,
      engine: 'grounded',
      engineLabel: 'Local Extractive Grounded Assistance',
      spoilerScope: i18n.scopeNote(chNum, totalChapters),
      headline,
      body,
      bullets,
      citations: finalCitations
    };
  }

  function hasPrivateCloudConsent() {
    return safeSessionGet(SESSION_PRIVATE_CONSENT_KEY) === 'true';
  }

  function isCloudAllowedForBook(book) {
    if (!book || !book.isCustom) return true;
    return hasPrivateCloudConsent();
  }

  async function detectChromeOnDeviceAI() {
    try {
      const api = global.LanguageModel || (global.ai && global.ai.languageModel);
      if (!api) return { available: false, reason: 'Chrome Built-in Prompt API (LanguageModel) not exposed in this browser.' };
      if (typeof api.availability === 'function') {
        const status = await api.availability();
        if (status === 'available' || status === 'readily') {
          return { available: true, api, status };
        }
        return { available: false, reason: `On-device model status: ${status}` };
      }
      if (typeof api.capabilities === 'function') {
        const cap = await api.capabilities();
        if (cap && (cap.available === 'readily' || cap.available === 'available')) {
          return { available: true, api, status: cap.available };
        }
        return { available: false, reason: `On-device model capabilities: ${cap?.available || 'unavailable'}` };
      }
      return { available: false, reason: 'Prompt API present without availability check.' };
    } catch (err) {
      return { available: false, reason: err?.message || 'Chrome Built-in AI unavailable.' };
    }
  }

  function buildPromptForAI({ query, mode, level, language, book, chNum, totalChapters, citations, selectionText }) {
    const langObj = SUPPORTED_LANGUAGES.find(l => l.code === language) || SUPPORTED_LANGUAGES[0];
    const contextBlocks = citations.map(c => `[Ch. ${c.chapterNumber} · ¶${c.paraNumber}]: "${c.quote}"`).join('\n');
    return [
      `You are the Helix Reader Book-Aware Reading Companion.`,
      `Book: "${book?.title || 'Unknown'}" by ${book?.author || 'Unknown'} (${book?.genre || 'General'}).`,
      `STRICT SPOILER FENCE: User has ONLY read Chapters 1 through ${chNum} of ${totalChapters}. Never mention anything beyond Chapter ${chNum}.`,
      `STRICT GROUNDING RULE: Answer ONLY from the VERIFIED PASSAGES below. Do not invent quotes, scenes, or chapters. If the passages do not answer the question, state clearly that the read passages lack evidence.`,
      `Target Reading Level: ${level}.`,
      `Target Language: ${langObj.label} (${langObj.native}).`,
      `Task Mode: ${MODE_LABELS[mode] || mode}.`,
      selectionText ? `Selected Passage:\n"${trimQuote(selectionText, 700)}"` : '',
      `VERIFIED PASSAGES:\n${contextBlocks}`,
      `User Question: "${query || 'Explain the selected passage.'}"`,
      `Format: Concise, faithful explanation citing [Ch. X · ¶Y] directly where supporting claims appear.`
    ].filter(Boolean).join('\n\n');
  }

  async function tryChromeAISynthesis(promptText) {
    const probe = await detectChromeOnDeviceAI();
    if (!probe.available) {
      throw new Error(probe.reason);
    }
    const session = await probe.api.create({
      systemPrompt: 'You are a strictly grounded literary and academic reading companion. Never invent facts outside the provided excerpts.'
    });
    try {
      const output = await session.prompt(promptText);
      if (!output || !String(output).trim()) throw new Error('On-device model returned an empty response.');
      return String(output).trim();
    } finally {
      if (typeof session.destroy === 'function') session.destroy();
    }
  }

  async function tryGeminiBYOKSynthesis(promptText, apiKey) {
    if (!apiKey) throw new Error('No Gemini free-tier API key set in this session.');
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
    try {
      const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        signal: ctrl ? ctrl.signal : undefined,
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: { temperature: 0.25, maxOutputTokens: 520 }
        })
      });
      if (!res.ok) {
        const errTxt = (await res.text().catch(() => '')).replace(/(AIza[A-Za-z0-9_-]+|key=[^&\s]+)/gi, '[REDACTED]');
        throw new Error(`Gemini API HTTP ${res.status}${errTxt ? ': ' + errTxt.slice(0, 120) : ''}`);
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text || !String(text).trim()) throw new Error('Gemini API returned empty content.');
      return String(text).trim();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function translateExtractiveResultIfOnline(result, targetLang, book) {
    if (!targetLang || targetLang === 'en') return result;
    const i18n = UI_I18N[targetLang] || UI_I18N.en;
    const localized = {
      ...result
    };

    // Never send private custom book quotes to public MyMemory translation unless user explicitly consented
    if (!navigator.onLine || !isCloudAllowedForBook(book)) {
      localized.bullets = [i18n.translatedNote, ...(result.bullets || [])];
      return localized;
    }

    try {
      const textToTranslate = String(result.body || '').slice(0, 420);
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
      try {
        const endpoint = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(textToTranslate)}&langpair=en|${encodeURIComponent(targetLang)}`;
        const res = await fetch(endpoint, { signal: ctrl ? ctrl.signal : undefined });
        if (res.ok) {
          const json = await res.json();
          const tr = json?.responseData?.translatedText;
          if (tr && !/MYMEMORY WARNING/i.test(tr)) {
            localized.body = `${tr}\n\n[EN Source Framing]: ${result.body}`;
          }
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch (_) {
      // Keep clean local multilingual framing if network translation fails
    }
    return localized;
  }

  async function answerQuestion(params = {}) {
    const query = String(params.query || '').trim();
    const book = params.book || null;
    const chapters = Array.isArray(params.chapters) ? params.chapters : [];
    const activeChapterIdx = Number(params.activeChapterIdx) || 0;
    const selectionText = String(params.selectionText || '').trim();
    const preferredParaIdx = Number.isFinite(params.preferredParaIdx) ? params.preferredParaIdx : -1;
    const level = LEVEL_OPTIONS.some(l => l.id === params.level) ? params.level : (safeSessionGet(SESSION_LEVEL_KEY, 'intermediate'));
    const language = SUPPORTED_LANGUAGES.some(l => l.code === params.language) ? params.language : (safeSessionGet(SESSION_LANG_KEY, 'en'));
    const requestedEngine = params.engine || safeSessionGet(SESSION_ENGINE_KEY, 'grounded');
    const mode = inferIntent(query, params.mode || 'auto', selectionText);

    const readIndex = buildReadIndex(chapters, activeChapterIdx);
    const chNum = activeChapterIdx + 1;
    const totalChapters = Math.max(1, chapters.length);
    const i18n = UI_I18N[language] || UI_I18N.en;

    let wordData = null;
    if (mode === 'word_meaning') {
      const targetWord = extractTargetWord(query, selectionText);
      wordData = await lookupExternalWordIfAllowed(targetWord, book);
    }

    let baseResult = buildExtractiveAnswer({
      query,
      mode,
      level,
      language,
      book,
      chapters,
      activeChapterIdx,
      selectionText,
      preferredParaIdx,
      readIndex,
      wordData,
      skippedChapters: params.skippedChapters,
      visitedChapters: params.visitedChapters,
      unaccessedTerms: params.unaccessedTerms,
      isLegacyConservative: params.isLegacyConservative
    });

    const skippedNote = (Array.isArray(params.skippedChapters) && params.skippedChapters.length)
      ? ` · Visited Ch. ${formatChapterRangesLabel(params.visitedChapters || []) || chNum} (skipped Ch. ${formatChapterRangesLabel(params.skippedChapters)} excluded)`
      : '';
    const legacyNote = params.isLegacyConservative ? ' · Conservative legacy mode' : '';
    baseResult.spoilerScope = i18n.scopeNote(chNum, totalChapters) + skippedNote + legacyNote;

    // Log privacy-safe companion event ONLY (never query text, never quotes, never private book content)
    if (typeof global.logTelemetry === 'function') {
      global.logTelemetry('COMPANION_QUERY', {
        mode: baseResult.mode,
        level: baseResult.level,
        language: baseResult.language,
        status: baseResult.status,
        engineRequested: requestedEngine
      });
    }

    // Do NOT invoke external/local LLMs if spoiler-blocked or insufficient source evidence
    if (baseResult.status !== 'ok') {
      return baseResult;
    }

    // If user chose an AI synthesis engine, attempt honestly with strict grounding + private-book fence
    if (requestedEngine === 'chrome_ai') {
      try {
        const promptText = buildPromptForAI({
          query,
          mode: baseResult.mode,
          level,
          language,
          book,
          chNum,
          totalChapters,
          citations: baseResult.citations,
          selectionText
        });
        const aiText = await tryChromeAISynthesis(promptText);
        return {
          ...baseResult,
          engine: 'chrome_ai',
          engineLabel: 'Chrome On-Device AI (Private Local Synthesis)',
          body: aiText,
          fallbackNotice: ''
        };
      } catch (err) {
        if (language !== 'en') {
          baseResult = await translateExtractiveResultIfOnline(baseResult, language, book);
          baseResult.spoilerScope = i18n.scopeNote(chNum, totalChapters);
        }
        return {
          ...baseResult,
          engine: 'grounded',
          engineLabel: 'Local Extractive Grounded Assistance (AI Fallback)',
          fallbackNotice: `Chrome On-Device AI unavailable (${err?.message || 'unsupported in this browser'}). Showing verified Local Extractive Grounded answer.`
        };
      }
    }

    if (requestedEngine === 'gemini_byok') {
      const apiKey = safeSessionGet(SESSION_GEMINI_KEY, '');
      if (!isCloudAllowedForBook(book)) {
        return {
          ...baseResult,
          engine: 'grounded',
          engineLabel: 'Local Extractive Grounded Assistance (Private Fence)',
          fallbackNotice: 'Private imported books are blocked from external AI transmission by default. Enable explicit private-book consent in AI Setup or use Local / Chrome On-Device AI.'
        };
      }
      if (!apiKey) {
        return {
          ...baseResult,
          engine: 'grounded',
          engineLabel: 'Local Extractive Grounded Assistance (Key Not Set)',
          fallbackNotice: 'No Gemini free-tier API key configured in this session. Showing verified Local Extractive Grounded answer.'
        };
      }
      try {
        const promptText = buildPromptForAI({
          query,
          mode: baseResult.mode,
          level,
          language,
          book,
          chNum,
          totalChapters,
          citations: baseResult.citations,
          selectionText
        });
        const aiText = await tryGeminiBYOKSynthesis(promptText, apiKey);
        return {
          ...baseResult,
          engine: 'gemini_byok',
          engineLabel: 'Gemini Free-Tier Synthesis (Grounded through Ch. ' + chNum + ')',
          body: aiText,
          fallbackNotice: ''
        };
      } catch (err) {
        if (language !== 'en') {
          baseResult = await translateExtractiveResultIfOnline(baseResult, language, book);
          baseResult.spoilerScope = i18n.scopeNote(chNum, totalChapters);
        }
        return {
          ...baseResult,
          engine: 'grounded',
          engineLabel: 'Local Extractive Grounded Assistance (AI Fallback)',
          fallbackNotice: `External AI request failed (${err?.message || 'network/auth error'}). Showing verified Local Extractive Grounded answer instead.`
        };
      }
    }

    if (language !== 'en') {
      baseResult = await translateExtractiveResultIfOnline(baseResult, language, book);
      baseResult.spoilerScope = i18n.scopeNote(chNum, totalChapters);
    }

    return baseResult;
  }

  // Per-tab drawer state
  const uiState = {
    history: [],
    lastBookId: '',
    setupOpen: false,
    busy: false,
    pendingSelection: ''
  };

  function getStoredConfig() {
    return {
      engine: safeSessionGet(SESSION_ENGINE_KEY, 'grounded'),
      level: safeSessionGet(SESSION_LEVEL_KEY, 'intermediate'),
      language: safeSessionGet(SESSION_LANG_KEY, 'en'),
      hasGeminiKey: Boolean(safeSessionGet(SESSION_GEMINI_KEY, '')),
      privateCloudConsent: hasPrivateCloudConsent()
    };
  }

  function renderPanel(container, ctx = {}) {
    if (!container) return;
    const book = ctx.book || {};
    const chapters = Array.isArray(ctx.chapters) ? ctx.chapters : [];
    const activeChapterIdx = Number(ctx.chapterIdx) || 0;
    const activeChapter = chapters[activeChapterIdx] || { title: book.title || 'Chapter 1' };
    const chNum = activeChapterIdx + 1;
    const totalCh = Math.max(1, chapters.length);
    const cfg = getStoredConfig();
    const isPrivateBook = Boolean(book.isCustom);

    if (uiState.lastBookId !== (book.id || '')) {
      uiState.lastBookId = book.id || '';
      uiState.history = [];
    }
    if (ctx.selectionText && !uiState.pendingSelection) {
      uiState.pendingSelection = ctx.selectionText;
    }

    const selectionBanner = uiState.pendingSelection
      ? `<div class="companion-selection-chip" id="companion-selection-chip">
          <div style="font-size:0.75rem;font-weight:700;color:var(--accent);margin-bottom:0.2rem;">Selected Passage Attached</div>
          <div style="font-size:0.8rem;line-height:1.45;opacity:0.9;">"${escapeHtml(trimQuote(uiState.pendingSelection, 160))}"</div>
          <button type="button" class="btn-secondary btn-sm" id="companion-clear-selection-btn" style="margin-top:0.35rem;font-size:0.72rem;padding:0.15rem 0.5rem;">Clear Selection</button>
        </div>`
      : '';

    const quickModes = [
      { mode: 'explain_paragraph', label: 'Explain Passage', query: 'Explain the current passage clearly.' },
      { mode: 'simplify_sentence', label: 'Plain Words', query: 'Simplify difficult sentences in this passage.' },
      { mode: 'literary_devices', label: 'Devices & Themes', query: 'Identify literary devices and themes here.' },
      { mode: 'historical_cultural', label: 'Historical Context', query: 'Explain historical and cultural references here.' },
      { mode: 'character_motivation', label: 'Motivations', query: 'Explain the character motivations in this scene.' },
      { mode: 'academic_technical', label: 'Technical Breakdown', query: 'Break down the technical or logical argument here.' }
    ];

    const historyHtml = uiState.history.length
      ? uiState.history.map((item, idx) => {
          const r = item.response;
          const statusClass = r.status === 'spoiler_blocked'
            ? 'is-spoiler'
            : (r.status === 'insufficient' ? 'is-warning' : 'is-grounded');
          const citeHtml = (r.citations || []).map(c =>
            `<button type="button" class="companion-cite-btn" data-ch="${c.chapterIdx}" data-para="${c.paraIdx}" title="${escapeHtml(c.chapterTitle)}">Ch. ${c.chapterNumber} · ¶${c.paraNumber}</button>`
          ).join('');
          const bulletsHtml = (r.bullets || []).length
            ? `<ul class="companion-bullets">${r.bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
            : '';
          const quotesHtml = (r.citations || []).length
            ? `<div class="companion-quotes">${r.citations.map(c => `<blockquote class="companion-quote"><span>Ch. ${c.chapterNumber} · ¶${c.paraNumber}:</span> "${escapeHtml(c.quote)}"</blockquote>`).join('')}</div>`
            : '';
          return `
            <article class="companion-msg ${statusClass}" data-msg-idx="${idx}">
              ${item.query ? `<div class="companion-user-q">${escapeHtml(item.query)}</div>` : ''}
              <div class="companion-meta-row">
                <span class="companion-engine-badge">${escapeHtml(r.engineLabel)}</span>
                <span class="companion-level-tag">${escapeHtml(MODE_LABELS[r.mode] || r.mode)} · ${escapeHtml((UI_I18N[r.language] || UI_I18N.en).levelNames[r.level] || r.level)}</span>
              </div>
              <div class="companion-scope-line">${escapeHtml(r.spoilerScope)}</div>
              ${r.fallbackNotice ? `<div class="companion-fallback-note">${escapeHtml(r.fallbackNotice)}</div>` : ''}
              <h5 class="companion-ans-title">${escapeHtml(r.headline)}</h5>
              <p class="companion-ans-body">${escapeHtml(r.body)}</p>
              ${bulletsHtml}
              ${quotesHtml}
              ${citeHtml ? `<div class="companion-cite-row">${citeHtml}</div>` : ''}
            </article>
          `;
        }).join('')
      : (() => {
          const skippedArr = Array.isArray(ctx.skippedChapters) ? ctx.skippedChapters : [];
          const visitedArr = Array.isArray(ctx.visitedChapters) ? ctx.visitedChapters : [];
          const scopeHint = skippedArr.length
            ? `visited chapters (${formatChapterRangesLabel(visitedArr)}) only — skipped Ch. ${formatChapterRangesLabel(skippedArr)} & unread pages excluded`
            : `Chapters 1–${chNum}`;
          return `<div class="companion-empty-intro">
            <div style="font-weight:700;margin-bottom:0.35rem;">Book-Aware & Spoiler-Safe</div>
            <p style="margin:0;font-size:0.82rem;line-height:1.5;opacity:0.85;">
              Ask anything about <strong>${escapeHtml(book.title || 'this book')}</strong>. Every answer is verified strictly against <strong>${escapeHtml(scopeHint)}</strong> so later plot events stay hidden.
            </p>
          </div>`;
        })();

    container.innerHTML = `
      <div class="companion-shell" id="helix-reading-companion">
        <div class="companion-header-card">
          <div class="companion-book-line">
            <span class="companion-book-title">${escapeHtml(book.title || 'Active Book')}</span>
            <span class="companion-progress-pill" id="companion-spoiler-pill">Ch. ${chNum} / ${totalCh} · Spoiler Lock</span>
          </div>
          <div class="companion-ch-subtitle">${escapeHtml(activeChapter.title || `Chapter ${chNum}`)} ${isPrivateBook ? '· Personal Import (Cloud Isolated)' : ''}</div>
          <div class="companion-controls-grid">
            <label class="companion-select-wrap">
              <span>Depth</span>
              <select id="companion-level-select" aria-label="Explanation depth level">
                ${LEVEL_OPTIONS.map(l => `<option value="${l.id}" ${cfg.level === l.id ? 'selected' : ''}>${l.label}</option>`).join('')}
              </select>
            </label>
            <label class="companion-select-wrap">
              <span>Language</span>
              <select id="companion-lang-select" aria-label="Explanation output language">
                ${SUPPORTED_LANGUAGES.map(l => `<option value="${l.code}" ${cfg.language === l.code ? 'selected' : ''}>${l.label}</option>`).join('')}
              </select>
            </label>
            <label class="companion-select-wrap">
              <span>Engine</span>
              <select id="companion-engine-select" aria-label="AI synthesis engine">
                <option value="grounded" ${cfg.engine === 'grounded' ? 'selected' : ''}>Local Grounded</option>
                <option value="chrome_ai" ${cfg.engine === 'chrome_ai' ? 'selected' : ''}>Chrome On-Device AI</option>
                <option value="gemini_byok" ${cfg.engine === 'gemini_byok' ? 'selected' : ''}>Gemini BYOK (Opt-In)</option>
              </select>
            </label>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:0.45rem;">
            <button type="button" class="companion-link-btn" id="companion-setup-toggle-btn">${uiState.setupOpen ? 'Hide AI Setup ▲' : 'AI & Privacy Setup ▼'}</button>
            ${uiState.history.length ? '<button type="button" class="companion-link-btn" id="companion-clear-history-btn">Clear Thread</button>' : ''}
          </div>
          <div class="companion-setup-box ${uiState.setupOpen ? '' : 'hidden'}" id="companion-setup-box">
            <p style="margin:0 0 0.45rem 0;font-size:0.76rem;line-height:1.45;">
              <strong>Zero-Cost Default:</strong> Local Grounded mode runs 100% offline with zero keys.
              <br><strong>Chrome Built-in AI:</strong> Runs locally inside supported Chromium browsers (<code>LanguageModel</code>).
              <br><strong>Optional Free Gemini Key:</strong> Kept strictly in <code>sessionStorage</code> for this tab only—never stored in repo, localStorage, or telemetry.
            </p>
            <div style="display:flex;gap:0.4rem;align-items:center;">
              <input type="password" id="companion-gemini-key-input" value="" autocomplete="off" placeholder="${cfg.hasGeminiKey ? 'Session key active (leave empty + Save to clear)' : 'Optional AIza... free-tier Gemini key'}" style="flex:1;padding:0.35rem 0.5rem;font-size:0.78rem;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);" />
              <button type="button" class="btn-secondary btn-sm" id="companion-save-key-btn" style="padding:0.32rem 0.6rem;font-size:0.76rem;">Save</button>
            </div>
            <label style="display:flex;gap:0.4rem;align-items:flex-start;font-size:0.74rem;margin-top:0.45rem;cursor:pointer;">
              <input type="checkbox" id="companion-private-consent-chk" ${cfg.privateCloudConsent ? 'checked' : ''} />
              <span>Allow sending excerpts from <strong>private imported books</strong> when I choose Gemini BYOK or online translation (OFF by default).</span>
            </label>
          </div>
        </div>

        ${selectionBanner}

        <div class="companion-chip-row">
          ${quickModes.map(m => `<button type="button" class="companion-chip-btn" data-mode="${m.mode}" data-query="${escapeHtml(m.query)}">${m.label}</button>`).join('')}
        </div>

        <form class="companion-ask-form" id="companion-ask-form">
          <textarea id="companion-question-input" rows="2" placeholder="Ask about a scene, character motivation, word meaning, historical context, or difficult passage…"></textarea>
          <div style="display:flex;gap:0.45rem;align-items:center;justify-content:space-between;margin-top:0.4rem;">
            <select id="companion-mode-select" aria-label="Question mode" style="flex:1;padding:0.35rem 0.45rem;font-size:0.78rem;border:1px solid var(--border);border-radius:7px;background:var(--bg);color:var(--text);">
              <option value="auto">Auto-Detect Mode</option>
              <option value="ask">Book Q&A</option>
              <option value="simplify_sentence">Difficult Sentence</option>
              <option value="explain_paragraph">Selected Paragraph</option>
              <option value="word_meaning">Contextual Word Meaning</option>
              <option value="historical_cultural">Historical & Cultural</option>
              <option value="literary_devices">Literary Devices & Themes</option>
              <option value="character_motivation">Character Motivations</option>
              <option value="academic_technical">Technical & Academic</option>
            </select>
            <button type="submit" class="btn-primary btn-sm" id="companion-submit-btn" ${uiState.busy ? 'disabled' : ''}>${uiState.busy ? 'Grounding…' : 'Ask Companion'}</button>
          </div>
        </form>

        <div class="companion-thread" id="companion-thread" aria-live="polite">
          ${historyHtml}
        </div>
      </div>
    `;

    // Wire events
    const levelSel = document.getElementById('companion-level-select');
    const langSel = document.getElementById('companion-lang-select');
    const engSel = document.getElementById('companion-engine-select');
    if (levelSel) levelSel.addEventListener('change', () => safeSessionSet(SESSION_LEVEL_KEY, levelSel.value));
    if (langSel) langSel.addEventListener('change', () => safeSessionSet(SESSION_LANG_KEY, langSel.value));
    if (engSel) engSel.addEventListener('change', () => safeSessionSet(SESSION_ENGINE_KEY, engSel.value));

    const setupBtn = document.getElementById('companion-setup-toggle-btn');
    if (setupBtn) {
      setupBtn.addEventListener('click', () => {
        uiState.setupOpen = !uiState.setupOpen;
        renderPanel(container, ctx);
      });
    }

    const saveKeyBtn = document.getElementById('companion-save-key-btn');
    if (saveKeyBtn) {
      saveKeyBtn.addEventListener('click', () => {
        const keyInput = document.getElementById('companion-gemini-key-input');
        safeSessionSet(SESSION_GEMINI_KEY, keyInput ? keyInput.value.trim() : '');
        if (typeof global.showToast === 'function') {
          global.showToast(keyInput && keyInput.value.trim() ? 'Session Gemini key saved (tab-only).' : 'Session Gemini key cleared.', 'info');
        }
        renderPanel(container, ctx);
      });
    }

    const consentChk = document.getElementById('companion-private-consent-chk');
    if (consentChk) {
      consentChk.addEventListener('change', () => {
        safeSessionSet(SESSION_PRIVATE_CONSENT_KEY, consentChk.checked ? 'true' : '');
      });
    }

    const clearSelBtn = document.getElementById('companion-clear-selection-btn');
    if (clearSelBtn) {
      clearSelBtn.addEventListener('click', () => {
        uiState.pendingSelection = '';
        renderPanel(container, ctx);
      });
    }

    const clearHistBtn = document.getElementById('companion-clear-history-btn');
    if (clearHistBtn) {
      clearHistBtn.addEventListener('click', () => {
        uiState.history = [];
        renderPanel(container, ctx);
      });
    }

    const runQuery = async (queryText, forcedMode) => {
      if (uiState.busy) return;
      uiState.busy = true;
      const submitBtn = document.getElementById('companion-submit-btn');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Grounding…';
      }
      try {
        const liveCtx = (global.HelixReader && typeof global.HelixReader.getCompanionContext === 'function')
          ? global.HelixReader.getCompanionContext()
          : ctx;
        const response = await answerQuestion({
          query: queryText,
          mode: forcedMode || (document.getElementById('companion-mode-select')?.value || 'auto'),
          level: document.getElementById('companion-level-select')?.value || cfg.level,
          language: document.getElementById('companion-lang-select')?.value || cfg.language,
          engine: document.getElementById('companion-engine-select')?.value || cfg.engine,
          book: liveCtx.book || book,
          chapters: liveCtx.chapters || chapters,
          activeChapterIdx: Number.isFinite(liveCtx.chapterIdx) ? liveCtx.chapterIdx : activeChapterIdx,
          selectionText: uiState.pendingSelection || liveCtx.selectionText || ''
        });
        uiState.history.unshift({
          query: queryText,
          response,
          timestamp: Date.now()
        });
        if (uiState.history.length > 12) uiState.history.length = 12;
      } finally {
        uiState.busy = false;
        renderPanel(container, ctx);
      }
    };

    const form = document.getElementById('companion-ask-form');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const qInput = document.getElementById('companion-question-input');
        const qVal = qInput ? qInput.value.trim() : '';
        if (!qVal && !uiState.pendingSelection) {
          if (typeof global.showToast === 'function') {
            global.showToast('Enter a question or select a passage first.', 'info');
          }
          return;
        }
        runQuery(qVal || 'Explain the selected passage.');
      });
    }

    container.querySelectorAll('.companion-chip-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        runQuery(btn.dataset.query || '', btn.dataset.mode || 'auto');
      });
    });

    container.querySelectorAll('.companion-cite-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const ch = parseInt(btn.dataset.ch, 10);
        const para = parseInt(btn.dataset.para, 10);
        if (global.HelixReader && typeof global.HelixReader.jumpToCitation === 'function') {
          global.HelixReader.jumpToCitation(ch, para);
        }
      });
    });
  }

  function setSelectionText(text) {
    uiState.pendingSelection = String(text || '').trim();
  }

  function clearHistory() {
    uiState.history = [];
    uiState.pendingSelection = '';
  }

  global.HelixReadingCompanion = {
    SUPPORTED_LANGUAGES,
    LEVEL_OPTIONS,
    MODE_LABELS,
    buildReadIndex,
    detectSpoilerAttempt,
    retrievePassages,
    answerQuestion,
    renderPanel,
    setSelectionText,
    clearHistory,
    detectChromeOnDeviceAI,
    helpers: {
      escapeHtml,
      normalizeToken,
      stemWord,
      tokenize,
      splitSentences,
      trimQuote,
      STOPWORDS,
      NON_SPOILER_PROPER_NOUNS,
      LITERARY_LEXICON,
      UI_I18N,
      findGlossaryMatches,
      findHistoricalMatches,
      detectLiteraryDevices,
      getStoredConfig,
      hasPrivateCloudConsent,
      isCloudAllowedForBook,
      tryChromeAISynthesis,
      tryGeminiBYOKSynthesis,
      translateExtractiveResultIfOnline
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
