/**
 * Helix Reader — Phase 6: Universal Language Reader
 * Production-grade multilingual translation system with:
 * - Unicode script + Latin-stopword automatic source language detection
 * - Dynamic language pair capability inspection (Chrome Built-in Translator API,
 *   optional Reading Companion Gemini BYOK, and authorized free MyMemory API)
 * - Word, sentence, paragraph, chapter, full-book, recap, and companion translation
 * - IndexedDB translation caching, rate-limit backoff, bounded retries, and cancellation
 * - RTL support (Arabic, Urdu, Persian) and explicit privacy consent for private imports
 * - Never fabricates translations or overwrites original book contents
 */
(function (global) {
  'use strict';

  const SUPPORTED_LANGUAGES = [
    { code: 'en', name: 'English', nativeName: 'English', rtl: false, myMemory: true },
    { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', rtl: false, myMemory: true },
    { code: 'ur', name: 'Urdu', nativeName: 'اردو', rtl: true, myMemory: true },
    { code: 'es', name: 'Spanish', nativeName: 'Español', rtl: false, myMemory: true },
    { code: 'fr', name: 'French', nativeName: 'Français', rtl: false, myMemory: true },
    { code: 'de', name: 'German', nativeName: 'Deutsch', rtl: false, myMemory: true },
    { code: 'pt', name: 'Portuguese', nativeName: 'Português', rtl: false, myMemory: true },
    { code: 'ar', name: 'Arabic', nativeName: 'العربية', rtl: true, myMemory: true },
    { code: 'zh', name: 'Chinese (Simplified)', nativeName: '简体中文', rtl: false, myMemory: true },
    { code: 'ja', name: 'Japanese', nativeName: '日本語', rtl: false, myMemory: true },
    { code: 'ko', name: 'Korean', nativeName: '한국어', rtl: false, myMemory: true },
    { code: 'it', name: 'Italian', nativeName: 'Italiano', rtl: false, myMemory: true },
    { code: 'ru', name: 'Russian', nativeName: 'Русский', rtl: false, myMemory: true },
    { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', rtl: false, myMemory: true },
    { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', rtl: false, myMemory: true },
    { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', rtl: false, myMemory: true },
    { code: 'tr', name: 'Turkish', nativeName: 'Türkçe', rtl: false, myMemory: true },
    { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia', rtl: false, myMemory: true },
    { code: 'fa', name: 'Persian', nativeName: 'فارسی', rtl: true, myMemory: true },
    { code: 'nl', name: 'Dutch', nativeName: 'Nederlands', rtl: false, myMemory: true },
    { code: 'pl', name: 'Polish', nativeName: 'Polski', rtl: false, myMemory: true },
    { code: 'uk', name: 'Ukrainian', nativeName: 'Українська', rtl: false, myMemory: true },
    { code: 'el', name: 'Greek', nativeName: 'Ελληνικά', rtl: false, myMemory: true }
  ];

  const RTL_CODES = new Set(SUPPORTED_LANGUAGES.filter((l) => l.rtl).map((l) => l.code));
  const LANG_BY_CODE = new Map(SUPPORTED_LANGUAGES.map((l) => [l.code, l]));

  const NAME_TO_CODE = new Map([
    ['english', 'en'], ['hindi', 'hi'], ['urdu', 'ur'], ['spanish', 'es'],
    ['french', 'fr'], ['german', 'de'], ['portuguese', 'pt'], ['arabic', 'ar'],
    ['chinese', 'zh'], ['japanese', 'ja'], ['korean', 'ko'], ['italian', 'it'],
    ['russian', 'ru'], ['bengali', 'bn'], ['tamil', 'ta'], ['telugu', 'te'],
    ['turkish', 'tr'], ['indonesian', 'id'], ['persian', 'fa'], ['farsi', 'fa'],
    ['dutch', 'nl'], ['polish', 'pl'], ['ukrainian', 'uk'], ['greek', 'el']
  ]);

  const PREF_LANG_KEY = 'helix_v3_preferred_target_lang';
  const PREF_CONSENT_KEY = 'helix_v3_external_translation_consent';

  const LATIN_STOPWORDS = {
    en: /\b(the|and|that|have|for|with|this|from|they|would|there|their|what|about|which)\b/gi,
    es: /\b(el|la|los|las|que|por|para|con|una|como|pero|más|este|esta|entre)\b/gi,
    fr: /\b(le|la|les|des|est|que|pour|dans|avec|une|sur|pas|plus|nous|vous)\b/gi,
    de: /\b(der|die|das|und|ist|ein|eine|nicht|mit|auf|für|von|den|dem|sich)\b/gi,
    pt: /\b(que|não|uma|para|com|por|mais|como|dos|das|isso|esta|seu|sua)\b/gi,
    it: /\b(che|non|per|una|con|sono|alla|della|questo|questa|come|più|anche)\b/gi,
    tr: /\b(ve|bir|bu|için|ile|olan|gibi|daha|çok|ama|ancak|olarak)\b/gi,
    id: /\b(yang|dan|di|dari|untuk|dengan|pada|tidak|ini|itu|adalah|akan)\b/gi,
    nl: /\b(de|het|een|van|en|in|op|met|voor|niet|dat|zijn|maar|ook)\b/gi,
    pl: /\b(nie|jest|się|na|do|że|jak|ale|dla|czy|przez|tym|jako)\b/gi
  };

  const sessionMemo = new Map();
  let activeAbortController = null;
  let lastRateLimitUntil = 0;

  const uiState = {
    mode: 'original', // 'original' | 'side-by-side' | 'translated'
    targetLang: loadPreferredTargetLang(),
    translating: false,
    progressText: '',
    progressPct: 0,
    lastStatusMsg: '',
    lastEngine: ''
  };

  function H() {
    if (global.HelixReadingCompanion && global.HelixReadingCompanion.helpers) {
      return global.HelixReadingCompanion.helpers;
    }
    return {
      escapeHtml: (s) => String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]))
    };
  }

  function normalizeLangCode(raw, fallback = 'en') {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return fallback;
    const base = s.split(/[-_]/)[0];
    if (LANG_BY_CODE.has(base)) return base;
    if (NAME_TO_CODE.has(s)) return NAME_TO_CODE.get(s);
    if (NAME_TO_CODE.has(base)) return NAME_TO_CODE.get(base);
    return fallback;
  }

  function getLanguageInfo(code) {
    const c = normalizeLangCode(code, '');
    return LANG_BY_CODE.get(c) || null;
  }

  function isRtlLanguage(code) {
    return RTL_CODES.has(normalizeLangCode(code, ''));
  }

  function loadPreferredTargetLang() {
    try {
      const saved = global.HelixStorage?.safeStore?.getItem(PREF_LANG_KEY);
      if (saved && LANG_BY_CODE.has(saved)) return saved;
    } catch (_) {}
    return 'es';
  }

  function setPreferredTargetLang(code) {
    const norm = normalizeLangCode(code, 'es');
    uiState.targetLang = norm;
    try {
      global.HelixStorage?.safeStore?.setItem(PREF_LANG_KEY, norm);
    } catch (_) {}
    return norm;
  }

  function hasExternalConsent() {
    try {
      return global.HelixStorage?.safeStore?.getItem(PREF_CONSENT_KEY) === 'true';
    } catch (_) {
      return false;
    }
  }

  function setExternalConsent(allowed) {
    try {
      global.HelixStorage?.safeStore?.setItem(PREF_CONSENT_KEY, allowed ? 'true' : 'false');
    } catch (_) {}
  }

  function detectLanguage(text, hintLanguage = '') {
    const sample = String(text || '').slice(0, 1500).trim();
    if (!sample) {
      const hinted = normalizeLangCode(hintLanguage, 'en');
      return { code: hinted, confidence: 'metadata', info: getLanguageInfo(hinted) };
    }

    // Script-based high-confidence detection (exclude shared danda U+0964/U+0965 from Devanagari so Bengali isn't misclassified)
    if (/[\u0980-\u09FF]/.test(sample)) return { code: 'bn', confidence: 'script', info: getLanguageInfo('bn') };
    if (/[\u0900-\u0963\u0966-\u097F]/.test(sample)) return { code: 'hi', confidence: 'script', info: getLanguageInfo('hi') };
    if (/[\u0B80-\u0BFF]/.test(sample)) return { code: 'ta', confidence: 'script', info: getLanguageInfo('ta') };
    if (/[\u0C00-\u0C7F]/.test(sample)) return { code: 'te', confidence: 'script', info: getLanguageInfo('te') };
    if (/[\u3040-\u309F\u30A0-\u30FF]/.test(sample)) return { code: 'ja', confidence: 'script', info: getLanguageInfo('ja') };
    if (/[\uAC00-\uD7AF]/.test(sample)) return { code: 'ko', confidence: 'script', info: getLanguageInfo('ko') };
    if (/[\u4E00-\u9FFF]/.test(sample)) return { code: 'zh', confidence: 'script', info: getLanguageInfo('zh') };
    if (/[\u0370-\u03FF]/.test(sample)) return { code: 'el', confidence: 'script', info: getLanguageInfo('el') };
    if (/[\u0400-\u04FF]/.test(sample)) {
      if (/[іїєґІЇЄҐ]/.test(sample)) return { code: 'uk', confidence: 'script', info: getLanguageInfo('uk') };
      return { code: 'ru', confidence: 'script', info: getLanguageInfo('ru') };
    }
    if (/[\u0600-\u06FF]/.test(sample)) {
      // Distinguish Urdu, Persian, and Arabic via script characters
      if (/[ٹڈڑںےھ]/.test(sample)) return { code: 'ur', confidence: 'script', info: getLanguageInfo('ur') };
      if (/[پچژگک]/.test(sample) && !/[ٹڈڑںے]/.test(sample)) return { code: 'fa', confidence: 'script', info: getLanguageInfo('fa') };
      return { code: 'ar', confidence: 'script', info: getLanguageInfo('ar') };
    }

    // Latin-script stopword scoring
    let bestCode = '';
    let bestScore = 0;
    for (const [code, re] of Object.entries(LATIN_STOPWORDS)) {
      const m = sample.match(re);
      const count = m ? m.length : 0;
      if (count > bestScore) {
        bestScore = count;
        bestCode = code;
      }
    }
    if (bestScore >= 2 && bestCode) {
      return { code: bestCode, confidence: 'lexical', info: getLanguageInfo(bestCode) };
    }
    // Turkish/German/French/Spanish diacritic hints for short snippets
    if (/[ğüşİı]/i.test(sample)) return { code: 'tr', confidence: 'diacritic', info: getLanguageInfo('tr') };
    if (/[łłąęśźćżń]/i.test(sample)) return { code: 'pl', confidence: 'diacritic', info: getLanguageInfo('pl') };
    if (/[äöüß]/i.test(sample)) return { code: 'de', confidence: 'diacritic', info: getLanguageInfo('de') };
    if (/[ñ¿¡]/i.test(sample)) return { code: 'es', confidence: 'diacritic', info: getLanguageInfo('es') };
    if (/[ãõ]/i.test(sample)) return { code: 'pt', confidence: 'diacritic', info: getLanguageInfo('pt') };

    const hinted = normalizeLangCode(hintLanguage, 'en');
    return { code: hinted, confidence: 'fallback', info: getLanguageInfo(hinted) };
  }

  const nativeAvailabilityCache = new Map();
  let lastTranslatorRef = null;

  async function detectChromeTranslatorAvailability(sourceLang, targetLang) {
    const TranslatorApi = global.Translator || (global.translation && global.translation.createTranslator ? global.translation : null);
    if (TranslatorApi !== lastTranslatorRef) {
      nativeAvailabilityCache.clear();
      lastTranslatorRef = TranslatorApi;
    }
    const pairKey = `${sourceLang}|${targetLang}`;
    if (nativeAvailabilityCache.has(pairKey)) return nativeAvailabilityCache.get(pairKey);
    let out = { available: false, status: 'unavailable' };
    try {
      if (TranslatorApi && typeof TranslatorApi.availability === 'function') {
        const st = await Promise.race([
          TranslatorApi.availability({ sourceLanguage: sourceLang, targetLanguage: targetLang }),
          new Promise((r) => setTimeout(() => r('unavailable'), 250))
        ]);
        out = { available: st === 'available' || st === 'readily', downloadable: st === 'downloadable' || st === 'after-download', status: st };
      } else if (TranslatorApi && typeof TranslatorApi.canTranslate === 'function') {
        const st = await Promise.race([
          TranslatorApi.canTranslate({ sourceLanguage: sourceLang, targetLanguage: targetLang }),
          new Promise((r) => setTimeout(() => r('unavailable'), 250))
        ]);
        out = { available: st === 'readily', downloadable: st === 'after-download', status: st };
      }
    } catch (_) {}
    nativeAvailabilityCache.set(pairKey, out);
    return out;
  }

  async function getEngineCapabilities(sourceLang = 'en', targetLang = uiState.targetLang) {
    const src = normalizeLangCode(sourceLang, 'en');
    const tgt = normalizeLangCode(targetLang, 'es');
    const native = await detectChromeTranslatorAvailability(src, tgt);
    const companionKey = Boolean(global.HelixReadingCompanion && typeof global.HelixReadingCompanion.hasByokKey === 'function' && global.HelixReadingCompanion.hasByokKey());
    const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    const supportedPair = Boolean(LANG_BY_CODE.get(src)?.myMemory && LANG_BY_CODE.get(tgt)?.myMemory);

    return {
      sourceLang: src,
      targetLang: tgt,
      supportedPair,
      browserNative: native,
      companionByok: companionKey,
      externalFreeApi: online && supportedPair,
      offline: !online
    };
  }

  function hashSnippet(str) {
    let h = 5381;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h = ((h << 5) + h) ^ s.charCodeAt(i);
    }
    return (h >>> 0).toString(36);
  }

  function makeCacheKey(opts) {
    if (opts && opts.bookId && Number.isFinite(opts.chapterIdx) && Number.isFinite(opts.paraIdx)) {
      return `${opts.bookId}|${opts.chapterIdx}|${opts.paraIdx}|${opts.sourceLang}|${opts.targetLang}`;
    }
    return `snip|${hashSnippet(opts.text)}|${opts.sourceLang}|${opts.targetLang}`;
  }

  async function tryBrowserNativeTranslate(text, sourceLang, targetLang, signal) {
    try {
      const TranslatorApi = global.Translator;
      if (TranslatorApi && typeof TranslatorApi.create === 'function') {
        const av = await detectChromeTranslatorAvailability(sourceLang, targetLang);
        if (!av.available) return null;
        const translator = await Promise.race([
          TranslatorApi.create({ sourceLanguage: sourceLang, targetLanguage: targetLang, signal }),
          new Promise((r) => setTimeout(() => r(null), 2500))
        ]);
        if (translator && typeof translator.translate === 'function') {
          const out = await Promise.race([
            translator.translate(text),
            new Promise((r) => setTimeout(() => r(''), 3000))
          ]);
          if (out && out.trim() && out.trim() !== text.trim()) {
            return { text: out.trim(), engine: 'Chrome On-Device Translator (Local)' };
          }
        }
      }
    } catch (_) {}
    return null;
  }

  async function tryMyMemoryTranslate(text, sourceLang, targetLang, signal) {
    if (Date.now() < lastRateLimitUntil) {
      throw new Error('Rate-limited; please wait a moment and retry.');
    }
    const clean = String(text || '').trim();
    if (!clean) return null;
    // MyMemory caps single query around 500 chars; split long paragraphs into sentences cleanly
    const chunks = [];
    if (clean.length <= 450) {
      chunks.push(clean);
    } else {
      const sentences = clean.split(/(?<=[.!?।۔])\s+/);
      let cur = '';
      for (const s of sentences) {
        if ((cur + ' ' + s).trim().length > 440) {
          if (cur) chunks.push(cur.trim());
          cur = s.length > 440 ? s.slice(0, 440) : s;
        } else {
          cur = (cur ? cur + ' ' : '') + s;
        }
      }
      if (cur.trim()) chunks.push(cur.trim());
    }

    const translatedParts = [];
    for (const chunk of chunks) {
      if (signal && signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      let resultPart = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=${encodeURIComponent(sourceLang)}|${encodeURIComponent(targetLang)}`;
        const combinedSignal = signal
          ? (AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(7000)]) : signal)
          : AbortSignal.timeout(7000);
        const res = await fetch(url, { signal: combinedSignal });
        if (res.status === 429 || res.status === 503) {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 1100));
            continue;
          }
          lastRateLimitUntil = Date.now() + 8000;
          throw new Error('Translation API rate limit reached.');
        }
        if (!res.ok) throw new Error(`Translation HTTP ${res.status}`);
        const data = await res.json();
        const txt = data && data.responseData && data.responseData.translatedText;
        const status = Number(data && data.responseStatus);
        if (status === 429 || /MYMEMORY WARNING/i.test(String(txt || ''))) {
          lastRateLimitUntil = Date.now() + 10000;
          throw new Error('External free translation quota reached.');
        }
        if (txt && txt.trim()) {
          resultPart = txt.trim();
          break;
        }
      }
      if (!resultPart) throw new Error('Translation service returned an empty response.');
      translatedParts.push(resultPart);
    }

    const joined = translatedParts.join(' ').trim();
    if (!joined || (joined.toLowerCase() === clean.toLowerCase() && clean.length > 18)) {
      throw new Error('Engine returned unchanged source text rather than a translation.');
    }
    return { text: joined, engine: 'MyMemory Free Translation API' };
  }

  async function translateText(text, opts = {}) {
    const clean = String(text || '').trim();
    if (!clean) {
      return { ok: false, reason: 'empty', message: 'No text selected to translate.' };
    }

    const detected = opts.sourceLang
      ? { code: normalizeLangCode(opts.sourceLang, 'en'), confidence: 'explicit' }
      : detectLanguage(clean, opts.hintLanguage);
    const sourceLang = detected.code;
    const targetLang = opts.targetLang
      ? normalizeLangCode(opts.targetLang, '')
      : normalizeLangCode(uiState.targetLang, 'es');
    const targetInfo = getLanguageInfo(targetLang);

    if (!targetInfo) {
      return { ok: false, reason: 'unsupported_language', message: `Unsupported target language "${opts.targetLang}".` };
    }

    if (sourceLang === targetLang) {
      return {
        ok: false,
        reason: 'same_language',
        sourceLang,
        targetLang,
        message: `Source text is already in ${targetInfo.name}. Choose a different target language.`
      };
    }

    const cacheKey = makeCacheKey({
      bookId: opts.bookId,
      chapterIdx: opts.chapterIdx,
      paraIdx: opts.paraIdx,
      sourceLang,
      targetLang,
      text: clean
    });

    // 1. In-memory session cache
    if (sessionMemo.has(cacheKey)) {
      return { ...sessionMemo.get(cacheKey), cached: true };
    }

    // 2. Persistent IndexedDB cache
    if (global.HelixStorage && typeof global.HelixStorage.getTranslationCache === 'function') {
      const idbHit = await global.HelixStorage.getTranslationCache(cacheKey);
      if (idbHit && idbHit.translatedText) {
        const res = {
          ok: true,
          sourceLang,
          targetLang,
          rtl: isRtlLanguage(targetLang),
          translatedText: idbHit.translatedText,
          engine: `${idbHit.engine || 'Cached'} (IndexedDB)`,
          cached: true
        };
        sessionMemo.set(cacheKey, res);
        return res;
      }
    }

    // 3. Privacy-preserving Browser-Native Translator API
    const nativeRes = await tryBrowserNativeTranslate(clean, sourceLang, targetLang, opts.signal);
    if (nativeRes) {
      const payload = {
        ok: true,
        sourceLang,
        targetLang,
        rtl: isRtlLanguage(targetLang),
        translatedText: nativeRes.text,
        engine: nativeRes.engine,
        cached: false
      };
      sessionMemo.set(cacheKey, payload);
      if (global.HelixStorage && typeof global.HelixStorage.saveTranslationCache === 'function') {
        await global.HelixStorage.saveTranslationCache({
          key: cacheKey,
          bookId: opts.bookId || '',
          chapterIdx: opts.chapterIdx,
          paraIdx: opts.paraIdx,
          sourceLang,
          targetLang,
          rtl: payload.rtl,
          translatedText: payload.translatedText,
          engine: payload.engine
        });
      }
      return payload;
    }

    // 4. Privacy Consent Check for private user-imported books before external API call
    if (opts.isPrivateBook && !opts.allowExternal && !hasExternalConsent()) {
      return {
        ok: false,
        reason: 'consent_required',
        sourceLang,
        targetLang,
        message: 'Private imported book: grant external translation consent before sending passages to an online translation service.'
      };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        ok: false,
        reason: 'offline',
        sourceLang,
        targetLang,
        message: 'Offline: no cached translation or on-device browser model is available for this language pair.'
      };
    }

    // 5. Authorized Free External API (MyMemory)
    try {
      const extRes = await tryMyMemoryTranslate(clean, sourceLang, targetLang, opts.signal);
      if (extRes && extRes.text) {
        const payload = {
          ok: true,
          sourceLang,
          targetLang,
          rtl: isRtlLanguage(targetLang),
          translatedText: extRes.text,
          engine: extRes.engine,
          cached: false
        };
        sessionMemo.set(cacheKey, payload);
        if (global.HelixStorage && typeof global.HelixStorage.saveTranslationCache === 'function') {
          await global.HelixStorage.saveTranslationCache({
            key: cacheKey,
            bookId: opts.bookId || '',
            chapterIdx: opts.chapterIdx,
            paraIdx: opts.paraIdx,
            sourceLang,
            targetLang,
            rtl: payload.rtl,
            translatedText: payload.translatedText,
            engine: payload.engine
          });
        }
        return payload;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, reason: 'cancelled', sourceLang, targetLang, message: 'Translation cancelled.' };
      }
      return {
        ok: false,
        reason: 'engine_error',
        sourceLang,
        targetLang,
        message: (err && err.message) || 'Translation service unavailable.'
      };
    }

    return { ok: false, reason: 'unavailable', sourceLang, targetLang, message: 'Translation unavailable.' };
  }

  async function translateChapter(book, chapterIdx, chapterObj, targetLang, opts = {}) {
    if (!book || !chapterObj || !Array.isArray(chapterObj.paragraphs)) {
      return { ok: false, reason: 'empty', translatedCount: 0 };
    }
    const tgt = normalizeLangCode(targetLang || uiState.targetLang, 'es');
    const paras = chapterObj.paragraphs;
    const isPrivate = Boolean(book.isUserImport || book.isCustom);
    const signal = opts.signal;

    // Detect source language from first substantial paragraphs
    const sample = paras.slice(0, 4).join(' ');
    const detected = detectLanguage(sample, book.language);
    const sourceLang = detected.code;

    if (sourceLang === tgt) {
      return { ok: false, reason: 'same_language', message: `Chapter is already in ${getLanguageInfo(tgt)?.name || tgt}.`, translatedCount: 0 };
    }

    let translatedCount = 0;
    const results = {};
    for (let i = 0; i < paras.length; i++) {
      if (signal && signal.aborted) {
        return { ok: false, reason: 'cancelled', translatedCount, results, message: 'Chapter translation cancelled.' };
      }
      const pText = String(paras[i] || '').trim();
      if (!pText || /^\[Illustration/i.test(pText)) continue;

      const res = await translateText(pText, {
        bookId: book.id,
        chapterIdx,
        paraIdx: i,
        sourceLang,
        targetLang: tgt,
        isPrivateBook: isPrivate,
        allowExternal: opts.allowExternal,
        signal
      });

      if (!res.ok) {
        if (res.reason === 'consent_required' || res.reason === 'offline' || res.reason === 'cancelled') {
          return { ok: false, reason: res.reason, translatedCount, results, message: res.message };
        }
        // Keep partial progress if rate-limited mid-chapter
        if (translatedCount > 0 && /rate limit|quota/i.test(res.message || '')) {
          return { ok: true, partial: true, translatedCount, results, engine: uiState.lastEngine, message: `${translatedCount}/${paras.length} paragraphs translated before external rate limit.` };
        }
        return { ok: false, reason: res.reason, translatedCount, results, message: res.message };
      }

      results[i] = res;
      translatedCount += 1;
      uiState.lastEngine = res.engine;
      if (typeof opts.onProgress === 'function') {
        opts.onProgress({
          completed: i + 1,
          total: paras.length,
          percent: Math.round(((i + 1) / Math.max(1, paras.length)) * 100),
          paraIdx: i,
          engine: res.engine
        });
      }
      // Yield briefly to keep reader UI responsive
      if (i % 3 === 2) await new Promise((r) => setTimeout(r, 15));
    }

    return { ok: true, translatedCount, results, sourceLang, targetLang: tgt, engine: uiState.lastEngine };
  }

  async function translateBook(book, chapters, targetLang, opts = {}) {
    if (!book || !Array.isArray(chapters) || !chapters.length) {
      return { ok: false, reason: 'empty', chaptersTranslated: 0 };
    }
    const tgt = normalizeLangCode(targetLang || uiState.targetLang, 'es');
    const signal = opts.signal;
    let chaptersTranslated = 0;

    for (let c = 0; c < chapters.length; c++) {
      if (signal && signal.aborted) {
        return { ok: false, reason: 'cancelled', chaptersTranslated, message: 'Full book translation cancelled.' };
      }
      const ch = chapters[c];
      if (!ch || !Array.isArray(ch.paragraphs) || !ch.paragraphs.length) continue;
      const chRes = await translateChapter(book, c, ch, tgt, {
        allowExternal: opts.allowExternal,
        signal,
        onProgress: (p) => {
          if (typeof opts.onProgress === 'function') {
            opts.onProgress({
              chapterIdx: c,
              totalChapters: chapters.length,
              chapterPercent: p.percent,
              overallPercent: Math.round(((c + p.percent / 100) / chapters.length) * 100),
              engine: p.engine
            });
          }
        }
      });
      if (!chRes.ok) {
        return { ok: chaptersTranslated > 0, partial: chaptersTranslated > 0, reason: chRes.reason, chaptersTranslated, message: chRes.message };
      }
      chaptersTranslated += 1;
      if (chRes.partial) {
        return { ok: true, partial: true, chaptersTranslated, message: chRes.message };
      }
    }

    return { ok: true, chaptersTranslated, targetLang: tgt };
  }

  function cancelActiveTranslation() {
    if (activeAbortController) {
      try { activeAbortController.abort(); } catch (_) {}
      activeAbortController = null;
    }
    uiState.translating = false;
    uiState.progressText = 'Translation cancelled.';
  }

  function getCachedChapterSync(bookId, chapterIdx, targetLang) {
    const map = {};
    const prefix = `${bookId}|${chapterIdx}|`;
    const suffix = `|${normalizeLangCode(targetLang, 'es')}`;
    for (const [k, v] of sessionMemo.entries()) {
      if (k.startsWith(prefix) && k.endsWith(suffix)) {
        const parts = k.split('|');
        map[Number(parts[2])] = v;
      }
    }
    return map;
  }

  async function hydrateChapterTranslations(bookId, chapterIdx, targetLang) {
    const tgt = normalizeLangCode(targetLang || uiState.targetLang, 'es');
    if (global.HelixStorage && typeof global.HelixStorage.getChapterTranslationMap === 'function') {
      const idbMap = await global.HelixStorage.getChapterTranslationMap(bookId, chapterIdx, tgt);
      for (const [pIdx, rec] of Object.entries(idbMap || {})) {
        const key = `${bookId}|${chapterIdx}|${pIdx}|${rec.sourceLang}|${tgt}`;
        sessionMemo.set(key, {
          ok: true,
          sourceLang: rec.sourceLang,
          targetLang: tgt,
          rtl: Boolean(rec.rtl),
          translatedText: rec.translatedText,
          engine: `${rec.engine || 'Cached'} (IndexedDB)`,
          cached: true
        });
      }
      return idbMap || {};
    }
    return {};
  }

  function getTranslationForParagraphSync(bookId, chapterIdx, paraIdx, targetLang) {
    const tgt = normalizeLangCode(targetLang || uiState.targetLang, 'es');
    const prefix = `${bookId}|${chapterIdx}|${paraIdx}|`;
    const suffix = `|${tgt}`;
    for (const [k, v] of sessionMemo.entries()) {
      if (k.startsWith(prefix) && k.endsWith(suffix) && v && v.translatedText) {
        return v;
      }
    }
    return null;
  }

  async function renderDrawerPanel(container, ctx) {
    if (!container) return;
    const h = H();
    if (!container.querySelector('#ut-drawer-panel')) {
      container.innerHTML = `<div class="ut-panel" id="ut-drawer-loading"><div class="ut-eyebrow">Universal Language Reader</div><p style="font-size:0.82rem; color:var(--text3); margin:0.4rem 0 0;">Checking available translation engines…</p></div>`;
    }
    const book = ctx && ctx.book;
    const chapters = (ctx && ctx.rawChapters) || [];
    const chIdx = Number(ctx && ctx.chapterIdx) || 0;
    const curCh = chapters[chIdx] || { title: book?.title || 'Chapter', paragraphs: [] };
    const sample = (curCh.paragraphs || []).slice(0, 4).join(' ');
    const detected = detectLanguage(sample, book?.language);
    const caps = await getEngineCapabilities(detected.code, uiState.targetLang);
    const stats = global.HelixStorage && global.HelixStorage.getTranslationCacheStats
      ? await global.HelixStorage.getTranslationCacheStats()
      : { entries: 0, approxBytes: 0 };
    const isPrivate = Boolean(book && (book.isUserImport || book.isCustom));

    container.innerHTML = `
      <div class="ut-panel" id="ut-drawer-panel">
        <div class="ut-head">
          <div>
            <div class="ut-eyebrow">Universal Language Reader</div>
            <h4 style="margin:0.15rem 0 0; font-size:0.95rem;">Source: ${h.escapeHtml(detected.info?.name || detected.code)} (${h.escapeHtml(detected.confidence)})</h4>
          </div>
          <span class="ut-cache-pill">${stats.entries} cached</span>
        </div>

        <div class="ut-control-row">
          <label for="ut-target-lang-select" style="font-size:0.74rem; font-weight:700;">Target Language</label>
          <select id="ut-target-lang-select" class="editorial-select" style="width:100%; font-size:0.8rem;">
            ${SUPPORTED_LANGUAGES.map((l) => `<option value="${l.code}" ${uiState.targetLang === l.code ? 'selected' : ''}>${h.escapeHtml(l.name)} — ${h.escapeHtml(l.nativeName)}${l.rtl ? ' (RTL)' : ''}</option>`).join('')}
          </select>
        </div>

        <div class="ut-mode-group" role="group" aria-label="Translation reading mode">
          <button type="button" class="ut-mode-btn ${uiState.mode === 'original' ? 'active' : ''}" data-ut-mode="original">Original</button>
          <button type="button" class="ut-mode-btn ${uiState.mode === 'side-by-side' ? 'active' : ''}" data-ut-mode="side-by-side">Side-by-Side</button>
          <button type="button" class="ut-mode-btn ${uiState.mode === 'translated' ? 'active' : ''}" data-ut-mode="translated">Translated</button>
        </div>

        <div class="ut-engine-box">
          <div><strong>Available Engines:</strong></div>
          <div>• Chrome On-Device AI: ${caps.browserNative.available ? h.escapeHtml(caps.browserNative.status) : 'Unavailable in this browser'}</div>
          <div>• Free External API (MyMemory): ${caps.externalFreeApi ? 'Ready (Online)' : (caps.offline ? 'Offline' : 'Unavailable')}</div>
        </div>

        ${isPrivate ? `
          <label class="ut-consent-row">
            <input type="checkbox" id="ut-external-consent-chk" ${hasExternalConsent() ? 'checked' : ''} />
            <span>Allow sending passages from this private imported book to external translation services (when local browser AI is unavailable).</span>
          </label>
        ` : ''}

        <div class="ut-action-grid">
          <button type="button" class="btn-primary btn-sm" id="ut-translate-ch-btn" ${uiState.translating ? 'disabled' : ''}>Translate Chapter ${chIdx + 1}</button>
          <button type="button" class="btn-secondary btn-sm" id="ut-translate-book-btn" ${uiState.translating ? 'disabled' : ''}>Translate Book</button>
          ${uiState.translating ? `<button type="button" class="btn-secondary btn-sm" id="ut-cancel-btn" style="color:var(--coral);">Cancel</button>` : ''}
        </div>

        ${uiState.translating || uiState.progressText ? `
          <div class="ut-progress-box" id="ut-progress-box">
            <div class="ut-progress-bar"><span style="width:${uiState.progressPct}%"></span></div>
            <div style="font-size:0.74rem; margin-top:0.25rem;">${h.escapeHtml(uiState.progressText || uiState.lastStatusMsg)}</div>
          </div>
        ` : (uiState.lastStatusMsg ? `<div class="ut-status-msg" id="ut-status-msg">${h.escapeHtml(uiState.lastStatusMsg)}</div>` : '')}

        <div class="ut-footer-row">
          <button type="button" class="btn-secondary btn-sm" id="ut-clear-cache-btn" style="font-size:0.72rem;">Clear Book Cache</button>
          <span style="font-size:0.7rem; opacity:0.72;">Original edition preserved</span>
        </div>
      </div>
    `;

    const langSel = document.getElementById('ut-target-lang-select');
    if (langSel) {
      langSel.addEventListener('change', async () => {
        setPreferredTargetLang(langSel.value);
        if (book) await hydrateChapterTranslations(book.id, chIdx, uiState.targetLang);
        if (global.HelixReader && typeof global.HelixReader.refreshTranslationView === 'function') {
          await global.HelixReader.refreshTranslationView();
        }
        renderDrawerPanel(container, ctx);
      });
    }

    container.querySelectorAll('[data-ut-mode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        uiState.mode = btn.dataset.utMode || 'original';
        if (book && uiState.mode !== 'original') {
          await hydrateChapterTranslations(book.id, chIdx, uiState.targetLang);
        }
        if (global.HelixReader && typeof global.HelixReader.refreshTranslationView === 'function') {
          await global.HelixReader.refreshTranslationView();
        }
        renderDrawerPanel(container, ctx);
      });
    });

    const consentChk = document.getElementById('ut-external-consent-chk');
    if (consentChk) {
      consentChk.addEventListener('change', () => {
        setExternalConsent(consentChk.checked);
      });
    }

    const chBtn = document.getElementById('ut-translate-ch-btn');
    if (chBtn) {
      chBtn.addEventListener('click', async () => {
        cancelActiveTranslation();
        activeAbortController = new AbortController();
        uiState.translating = true;
        uiState.progressPct = 5;
        uiState.progressText = `Translating Chapter ${chIdx + 1}...`;
        renderDrawerPanel(container, ctx);

        const res = await translateChapter(book, chIdx, curCh, uiState.targetLang, {
          signal: activeAbortController.signal,
          onProgress: (p) => {
            uiState.progressPct = p.percent;
            uiState.progressText = `Translating Chapter ${chIdx + 1}: ${p.completed}/${p.total} (${p.percent}%)`;
            const box = document.getElementById('ut-progress-box');
            if (box) {
              const bar = box.querySelector('span');
              if (bar) bar.style.width = `${p.percent}%`;
              const txt = box.lastElementChild;
              if (txt) txt.textContent = uiState.progressText;
            }
          }
        });

        uiState.translating = false;
        activeAbortController = null;
        if (res.ok) {
          if (uiState.mode === 'original') uiState.mode = 'side-by-side';
          uiState.progressPct = 100;
          uiState.progressText = '';
          uiState.lastStatusMsg = `Translated ${res.translatedCount} passage(s) via ${res.engine || 'Translation Engine'}.`;
          if (global.HelixReader && typeof global.HelixReader.refreshTranslationView === 'function') {
            await global.HelixReader.refreshTranslationView();
          }
        } else {
          uiState.progressText = '';
          uiState.lastStatusMsg = res.message || 'Translation failed.';
        }
        renderDrawerPanel(container, ctx);
      });
    }

    const bookBtn = document.getElementById('ut-translate-book-btn');
    if (bookBtn) {
      bookBtn.addEventListener('click', async () => {
        cancelActiveTranslation();
        activeAbortController = new AbortController();
        uiState.translating = true;
        uiState.progressPct = 2;
        uiState.progressText = 'Translating book chapters...';
        renderDrawerPanel(container, ctx);

        const res = await translateBook(book, chapters, uiState.targetLang, {
          signal: activeAbortController.signal,
          onProgress: (p) => {
            uiState.progressPct = p.overallPercent;
            uiState.progressText = `Chapter ${p.chapterIdx + 1}/${p.totalChapters} (${p.overallPercent}%)`;
            const box = document.getElementById('ut-progress-box');
            if (box) {
              const bar = box.querySelector('span');
              if (bar) bar.style.width = `${p.overallPercent}%`;
              const txt = box.lastElementChild;
              if (txt) txt.textContent = uiState.progressText;
            }
          }
        });

        uiState.translating = false;
        activeAbortController = null;
        uiState.progressText = '';
        if (res.ok) {
          if (uiState.mode === 'original') uiState.mode = 'side-by-side';
          uiState.lastStatusMsg = `Translated ${res.chaptersTranslated} chapter(s)${res.partial ? ' (partial — rate limit reached)' : ''}.`;
          if (global.HelixReader && typeof global.HelixReader.refreshTranslationView === 'function') {
            await global.HelixReader.refreshTranslationView();
          }
        } else {
          uiState.lastStatusMsg = res.message || 'Book translation unavailable.';
        }
        renderDrawerPanel(container, ctx);
      });
    }

    const cancelBtn = document.getElementById('ut-cancel-btn');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        cancelActiveTranslation();
        uiState.lastStatusMsg = 'Translation cancelled by user.';
        renderDrawerPanel(container, ctx);
      });
    }

    const clearBtn = document.getElementById('ut-clear-cache-btn');
    if (clearBtn && book) {
      clearBtn.addEventListener('click', async () => {
        if (global.HelixStorage && typeof global.HelixStorage.clearTranslationCache === 'function') {
          await global.HelixStorage.clearTranslationCache(book.id);
        }
        for (const k of Array.from(sessionMemo.keys())) {
          if (k.startsWith(`${book.id}|`)) sessionMemo.delete(k);
        }
        uiState.mode = 'original';
        uiState.lastStatusMsg = 'Cleared cached translations for this book.';
        if (global.HelixReader && typeof global.HelixReader.refreshTranslationView === 'function') {
          await global.HelixReader.refreshTranslationView();
        }
        renderDrawerPanel(container, ctx);
      });
    }
  }

  global.HelixTranslator = {
    SUPPORTED_LANGUAGES,
    RTL_CODES,
    getUiState: () => ({ ...uiState }),
    setMode: (mode) => {
      if (['original', 'side-by-side', 'translated'].includes(mode)) uiState.mode = mode;
    },
    getPreferredTargetLang: () => uiState.targetLang,
    setPreferredTargetLang,
    hasExternalConsent,
    setExternalConsent,
    normalizeLangCode,
    getLanguageInfo,
    isRtlLanguage,
    detectLanguage,
    getEngineCapabilities,
    translateText,
    translateChapter,
    translateBook,
    cancelActiveTranslation,
    hydrateChapterTranslations,
    getCachedChapterSync,
    getTranslationForParagraphSync,
    renderDrawerPanel
  };
})(window);
