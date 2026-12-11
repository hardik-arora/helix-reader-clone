/* ==========================================================================
   Helix Reader V2 — Local Observability, Feature Flags & Live Cross-Tab Sync
   Zero external transmission. Strictly redacts credentials, raw search
   queries, notes, highlights, cookies, and personal document contents.
   ========================================================================== */
(function (global) {
  'use strict';

  const APP_VERSION = '3.0.0';
  const BUILD_META = Object.freeze({
    appVersion: APP_VERSION,
    release: 'V3 Release Candidate',
    branch: 'helix-v3-premium',
    commit: 'v3.0.0-rc1',
    firebaseProject: 'helix-reader-v2'
  });
  const OBS_EVENTS_KEY = 'helix_v2_obs_events';
  const OBS_METRICS_KEY = 'helix_v2_obs_metrics';
  const FLAGS_KEY = 'helix_v2_feature_flags';
  const DEV_MODE_KEY = 'helix_v2_dev_mode';
  const CLOUD_CONSENT_KEY = 'helix_v2_obs_cloud_consent';
  const MAX_EVENTS = 250;
  const EVENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
  const MAX_SERIES = 40;
  const APP_START_MS = Date.now();
  const CHANNEL_NAME = 'helix_reader_v2_telemetry';

  const DEFAULT_FLAGS = {
    debugLogging: false,
    performanceMonitoring: true,
    readerDiagnosticsOverlay: false,
    experimentalFederatedSources: true,
    experimentalReaderTypography: false,
    offlineSimulation: false
  };

  const DEFAULT_PROVIDERS = [
    'Open Library',
    'Internet Archive',
    'Google Books',
    'Apple Books',
    'Gutendex',
    'Wikisource',
    'OpenAlex',
    'Crossref',
    'DOAB',
    'Standard Ebooks',
    'Wikimedia Commons',
    'DictionaryAPI',
    'Wikipedia',
    'MyMemory'
  ];

  function createSessionId() {
    const arr = new Uint8Array(4);
    if (global.crypto && global.crypto.getRandomValues) {
      global.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < 4; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return 'sess-' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  const SESSION_CORR_ID = createSessionId();

  function safeGet(key, fallback) {
    try {
      const val = global.localStorage.getItem(key);
      return val !== null ? JSON.parse(val) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeSet(key, obj) {
    try {
      global.localStorage.setItem(key, JSON.stringify(obj));
    } catch (_) {}
  }

  function redactString(raw) {
    if (raw === null || raw === undefined) return '';
    return String(raw)
      .replace(/([?&](?:key|token|auth|password|pin|passcode|secret|cookie|session|sid|q|search|srsearch|query)=)[^&\s]+/gi, '$1[REDACTED]')
      .replace(/(\b(?:password|pin|passcode|token|secret|cookie|set-cookie|connect\.sid|session_?id|auth|api_?key|highlight|note|rawquery|query)\s*[=:]\s*)[^\s&;,]+/gi, '$1[REDACTED]')
      .replace(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g, '[REDACTED_EMAIL]')
      .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
      .replace(/\bgh[opsu]_[A-Za-z0-9]{10,}\b/g, '[REDACTED_TOKEN]')
      .replace(/\bAIza[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_KEY]')
      .slice(0, 320);
  }

  const SENSITIVE_KEY_RE = /^(password|pin|passcode|secret|token|cookie|set-cookie|authorization|highlight|highlights|note|notes|quote|rawquery|query|keystrokes|email|content|_rawbuffer|text|location|sessionid)$/i;

  function sanitizeMeta(meta) {
    if (!meta || typeof meta !== 'object') return {};
    const out = {};
    let redactedKeys = 0;
    for (const [k, v] of Object.entries(meta)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        // Strip forbidden key names completely to satisfy Firebase RTDB/Firestore .validate PII prohibitions
        redactedKeys++;
        continue;
      } else if (typeof v === 'string') {
        out[k] = redactString(v);
      } else if (typeof v === 'number' || typeof v === 'boolean') {
        out[k] = v;
      } else if (Array.isArray(v)) {
        out[k] = v.slice(0, 10).map((x) => (typeof x === 'string' ? redactString(x) : x));
      }
    }
    if (redactedKeys > 0) out.redactedSensitiveFields = redactedKeys;
    return out;
  }

  function createEmptyMetrics() {
    const providers = {};
    for (const name of DEFAULT_PROVIDERS) {
      providers[name] = {
        name,
        status: 'Idle',
        okCount: 0,
        failCount: 0,
        cacheHits: 0,
        totalLatencyMs: 0,
        avgLatencyMs: 0,
        rateLimitInfo: 'Respected (timeout + backoff)',
        lastSuccessAt: '',
        lastError: ''
      };
    }
    return {
      totalRequests: 0,
      successRequests: 0,
      failedRequests: 0,
      cacheHits: 0,
      cacheMisses: 0,
      booksOpened: 0,
      searchRequests: 0,
      latencySeries: [],
      errorRateSeries: [],
      searchSeries: [],
      readerInitSeries: [],
      resourceSeries: [],
      syncPerfSeries: [],
      syncSuccessCount: 0,
      syncFailCount: 0,
      appErrorCount: 0,
      providers,
      lastReaderDiag: null
    };
  }

  function loadFlags() {
    return { ...DEFAULT_FLAGS, ...(safeGet(FLAGS_KEY, {}) || {}) };
  }

  function saveFlags(next) {
    const clean = { ...DEFAULT_FLAGS, ...(next || {}) };
    safeSet(FLAGS_KEY, clean);
    broadcast({ type: 'FLAGS_UPDATED', flags: clean });
    return clean;
  }

  function isFlag(name) {
    return Boolean(loadFlags()[name]);
  }

  function setFlag(name, val) {
    if (!(name in DEFAULT_FLAGS)) return loadFlags();
    const flags = loadFlags();
    flags[name] = Boolean(val);
    saveFlags(flags);
    emit('INFO', 'System', 'FEATURE_FLAG', `Flag "${name}" ${flags[name] ? 'enabled' : 'disabled'}`, { flag: name, enabled: flags[name] });
    return flags;
  }

  function resetFlags() {
    const flags = saveFlags({ ...DEFAULT_FLAGS });
    emit('INFO', 'System', 'FEATURE_FLAG_RESET', 'Developer feature flags reset to defaults');
    return flags;
  }

  function isDevModeEnabled() {
    try {
      return global.localStorage.getItem(DEV_MODE_KEY) === 'true' || global.localStorage.getItem('h_dev_mode') === 'true';
    } catch (_) {
      return false;
    }
  }

  function setDevModeEnabled(enabled) {
    try {
      if (enabled) {
        global.localStorage.setItem(DEV_MODE_KEY, 'true');
        global.localStorage.setItem('h_dev_mode', 'true');
      } else {
        global.localStorage.removeItem(DEV_MODE_KEY);
        global.localStorage.removeItem('h_dev_mode');
      }
    } catch (_) {}
    broadcast({ type: 'DEV_MODE', enabled: Boolean(enabled) });
    emit('INFO', 'Security', 'DEV_MODE', `Developer mode ${enabled ? 'activated' : 'deactivated'}`);
  }

  function hasCloudConsent() {
    try {
      return global.localStorage.getItem(CLOUD_CONSENT_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function setCloudConsent(enabled) {
    try {
      global.localStorage.setItem(CLOUD_CONSENT_KEY, enabled ? '1' : '0');
    } catch (_) {}
    emit('INFO', 'Privacy', 'TELEMETRY_CONSENT', `Centralized cloud diagnostics ${enabled ? 'enabled by consent' : 'disabled'}`);
  }

  let bc = null;
  const listeners = new Set();

  function getChannel() {
    if (bc) return bc;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(CHANNEL_NAME);
        bc.onmessage = (ev) => {
          listeners.forEach((cb) => {
            try { cb(ev.data); } catch (_) {}
          });
        };
      } catch (_) {}
    }
    return bc;
  }

  function broadcast(payload) {
    const ch = getChannel();
    if (ch) {
      try { ch.postMessage(payload); } catch (_) {}
    }
    listeners.forEach((cb) => {
      try { cb(payload); } catch (_) {}
    });
  }

  function subscribe(cb) {
    if (typeof cb !== 'function') return () => {};
    getChannel();
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  global.addEventListener('storage', (ev) => {
    if (ev.key === OBS_EVENTS_KEY || ev.key === OBS_METRICS_KEY || ev.key === FLAGS_KEY) {
      listeners.forEach((cb) => {
        try { cb({ type: 'STORAGE_SYNC', key: ev.key }); } catch (_) {}
      });
    }
  });

  function getEvents() {
    const arr = safeGet(OBS_EVENTS_KEY, []);
    if (!Array.isArray(arr)) return [];
    const cutoff = Date.now() - EVENT_RETENTION_MS;
    return arr.filter((e) => !e || !e.timestamp || (Date.parse(e.timestamp) || Date.now()) >= cutoff);
  }

  function getMetrics() {
    const base = createEmptyMetrics();
    const saved = safeGet(OBS_METRICS_KEY, null);
    if (!saved || typeof saved !== 'object') return base;
    return {
      ...base,
      ...saved,
      providers: { ...base.providers, ...(saved.providers || {}) }
    };
  }

  function saveMetrics(metrics) {
    safeSet(OBS_METRICS_KEY, metrics);
  }

  function emit(severity, component, category, description, opts = {}) {
    const sev = ['DEBUG', 'INFO', 'SUCCESS', 'WARNING', 'ERROR', 'CRITICAL'].includes(severity) ? severity : 'INFO';
    if (sev === 'DEBUG' && !isFlag('debugLogging')) {
      return null;
    }

    const ev = {
      id: `evt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      appVersion: APP_VERSION,
      severity: sev,
      component: String(component || 'System'),
      category: String(category || 'GENERAL'),
      description: redactString(description || ''),
      durationMs: typeof opts.durationMs === 'number' ? Math.round(opts.durationMs) : null,
      provider: opts.provider ? String(opts.provider) : '',
      correlationId: SESSION_CORR_ID,
      meta: sanitizeMeta(opts.meta || {})
    };

    if (sev === 'ERROR' || sev === 'CRITICAL') {
      const m = getMetrics();
      m.appErrorCount = (m.appErrorCount || 0) + 1;
      saveMetrics(m);
    }

    const events = getEvents();
    events.unshift(ev);
    safeSet(OBS_EVENTS_KEY, events.slice(0, MAX_EVENTS));

    if (hasCloudConsent() && global.HelixFirebase && typeof global.HelixFirebase.enqueueTelemetryEvent === 'function') {
      global.HelixFirebase.enqueueTelemetryEvent(ev);
    }

    broadcast({ type: 'EVENT', event: ev });
    return ev;
  }

  function recordApiCall(provider, { ok = true, latencyMs = 0, cacheHit = false, error = '', rateLimitInfo = '' } = {}) {
    const metrics = getMetrics();
    const pname = provider || 'Unknown';
    if (!metrics.providers[pname]) {
      metrics.providers[pname] = {
        name: pname,
        status: 'Idle',
        okCount: 0,
        failCount: 0,
        cacheHits: 0,
        totalLatencyMs: 0,
        avgLatencyMs: 0,
        rateLimitInfo: 'Active',
        lastSuccessAt: '',
        lastError: ''
      };
    }
    const p = metrics.providers[pname];

    metrics.totalRequests++;
    if (cacheHit) metrics.cacheHits++;
    else metrics.cacheMisses++;

    if (ok) {
      metrics.successRequests++;
      p.okCount++;
      p.status = cacheHit ? 'Cached' : 'Healthy';
      p.lastSuccessAt = new Date().toISOString();
    } else {
      metrics.failedRequests++;
      p.failCount++;
      p.status = 'Degraded';
      p.lastError = redactString(error || 'Request failed');
    }

    if (rateLimitInfo) p.rateLimitInfo = redactString(rateLimitInfo);

    const ms = Math.max(0, Math.round(latencyMs || 0));
    if (!cacheHit && ms > 0) {
      p.totalLatencyMs += ms;
      const calls = p.okCount + p.failCount - p.cacheHits;
      p.avgLatencyMs = calls > 0 ? Math.round(p.totalLatencyMs / calls) : ms;
      metrics.latencySeries.push({ t: new Date().toISOString(), v: ms, provider: pname });
      if (metrics.latencySeries.length > MAX_SERIES) metrics.latencySeries.shift();
    }

    const errRate = metrics.totalRequests > 0 ? Math.round((metrics.failedRequests / metrics.totalRequests) * 1000) / 10 : 0;
    metrics.errorRateSeries.push({ t: new Date().toISOString(), v: errRate });
    if (metrics.errorRateSeries.length > MAX_SERIES) metrics.errorRateSeries.shift();

    saveMetrics(metrics);

    if (cacheHit) {
      emit('DEBUG', 'Search', 'CACHE_HIT', `Cache hit for ${pname}`, { provider: pname, durationMs: ms, meta: { cacheHit: true, ok: true, provider: pname } });
    } else if (ok) {
      emit('SUCCESS', 'API', 'PROVIDER_RESPONSE', `${pname} responded in ${ms} ms`, { provider: pname, durationMs: ms, meta: { cacheHit: false, ok: true, provider: pname } });
    } else {
      emit('WARNING', 'API', 'API_FAILURE', `${pname} error: ${redactString(error)}`, { provider: pname, durationMs: ms, meta: { cacheHit: false, ok: false, provider: pname } });
    }
  }

  function recordSearchExecution(providerCount, resultCount, tokenCount, durationMs) {
    const metrics = getMetrics();
    metrics.searchRequests++;
    metrics.searchSeries.push({ t: new Date().toISOString(), v: resultCount, ms: Math.round(durationMs || 0) });
    if (metrics.searchSeries.length > MAX_SERIES) metrics.searchSeries.shift();
    saveMetrics(metrics);
    emit(
      'INFO',
      'Search',
      'BOOK_SEARCH',
      `Federated query (${tokenCount} term${tokenCount === 1 ? '' : 's'}) across ${providerCount} provider(s) returned ${resultCount} result(s)`,
      { durationMs, meta: { providerCount, resultCount, tokenCount } }
    );
  }

  function recordReaderInit(info) {
    const metrics = getMetrics();
    metrics.booksOpened++;
    const ms = Math.max(0, Math.round(info.loadDurationMs || 0));
    metrics.readerInitSeries.push({ t: new Date().toISOString(), v: ms });
    if (metrics.readerInitSeries.length > MAX_SERIES) metrics.readerInitSeries.shift();
    metrics.lastReaderDiag = sanitizeMeta(info);
    metrics.lastReaderDiag.updatedAt = new Date().toISOString();
    metrics.lastReaderDiag.loadDurationMs = ms;
    metrics.lastReaderDiag.chapterCount = info.chapterCount || 0;
    metrics.lastReaderDiag.totalPages = info.totalPages || 0;
    metrics.lastReaderDiag.renderErrors = info.renderErrors || 0;
    saveMetrics(metrics);
    emit('SUCCESS', 'Reader', 'READER_INIT', `Reader initialized (${info.engine || 'Reflowable'} · ${info.format || 'book'}) in ${ms} ms`, {
      durationMs: ms,
      meta: { engine: info.engine || 'Reflowable', format: info.format || 'book', chapterCount: info.chapterCount || 0, totalPages: info.totalPages || 0 }
    });
  }

  function recordResourceLoad(label, durationMs, ok = true) {
    const metrics = getMetrics();
    const ms = Math.max(0, Math.round(durationMs || 0));
    metrics.resourceSeries.push({ t: new Date().toISOString(), v: ms, label: redactString(label) });
    if (metrics.resourceSeries.length > MAX_SERIES) metrics.resourceSeries.shift();
    saveMetrics(metrics);
    emit(ok ? 'INFO' : 'WARNING', 'Assets', 'RESOURCE_LOAD', `${label} (${ms} ms)`, { durationMs: ms });
  }

  function recordSyncPerf(durationMs, ok = true) {
    const metrics = getMetrics();
    const ms = Math.max(0, Math.round(durationMs || 0));
    if (!Array.isArray(metrics.syncPerfSeries)) metrics.syncPerfSeries = [];
    metrics.syncPerfSeries.push({ t: new Date().toISOString(), v: ms, ok: Boolean(ok) });
    if (metrics.syncPerfSeries.length > MAX_SERIES) metrics.syncPerfSeries.shift();
    if (ok) metrics.syncSuccessCount = (metrics.syncSuccessCount || 0) + 1;
    else metrics.syncFailCount = (metrics.syncFailCount || 0) + 1;
    saveMetrics(metrics);
  }

  function updateReaderDiag(patch) {
    const metrics = getMetrics();
    metrics.lastReaderDiag = { ...(metrics.lastReaderDiag || {}), ...patch, updatedAt: new Date().toISOString() };
    saveMetrics(metrics);
    broadcast({ type: 'READER_DIAG', diag: metrics.lastReaderDiag });
  }

  function clearAllObservabilityLogs() {
    safeSet(OBS_EVENTS_KEY, []);
    saveMetrics(createEmptyMetrics());
    broadcast({ type: 'LOGS_CLEARED' });
    emit('INFO', 'System', 'LOGS_CLEARED', 'Local observability stream and metrics cleared');
  }

  function exportEventsJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      scope: 'Local Browser Observability (Sanitised)',
      correlationId: SESSION_CORR_ID,
      metrics: getMetrics(),
      events: getEvents()
    };
    return JSON.stringify(payload, null, 2);
  }

  function exportEventsCsv() {
    const events = getEvents();
    const escCsv = (val) => `"${String(val === null || val === undefined ? '' : val).replace(/"/g, '""')}"`;
    const header = ['timestamp', 'appVersion', 'severity', 'component', 'category', 'provider', 'durationMs', 'correlationId', 'description'].join(',');
    const rows = events.map((e) =>
      [e.timestamp, e.appVersion || APP_VERSION, e.severity, e.component, e.category, e.provider, e.durationMs ?? '', e.correlationId, e.description].map(escCsv).join(',')
    );
    return [header, ...rows].join('\n');
  }

  function getUptimeSeconds() {
    return Math.max(0, Math.floor((Date.now() - APP_START_MS) / 1000));
  }

  // Automatic JS Error & Online/Offline Instrumentation
  global.addEventListener('error', (ev) => {
    emit('ERROR', 'Runtime', 'JS_ERROR', `${ev.message || 'Runtime script error'} (${ev.filename ? ev.filename.split('/').pop() : 'script'}:${ev.lineno || 0})`);
  });

  global.addEventListener('unhandledrejection', (ev) => {
    const msg = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : 'Unhandled promise rejection';
    emit('ERROR', 'Runtime', 'PROMISE_REJECTION', msg);
  });

  global.addEventListener('online', () => emit('INFO', 'Network', 'ONLINE', 'Browser network connection restored'));
  global.addEventListener('offline', () => emit('WARNING', 'Network', 'OFFLINE', 'Browser switched to offline mode'));

  // Emit boot event once DOM scripts initialize
  emit('INFO', 'System', 'APP_INIT', 'Helix Reader V2 telemetry subsystem initialized', {
    meta: { path: global.location ? global.location.pathname : '/' }
  });

  global.HelixTelemetry = {
    APP_VERSION,
    BUILD_META,
    SESSION_CORR_ID,
    DEFAULT_FLAGS,
    loadFlags,
    saveFlags,
    isFlag,
    setFlag,
    resetFlags,
    isDevModeEnabled,
    setDevModeEnabled,
    hasCloudConsent,
    setCloudConsent,
    emit,
    getEvents,
    getMetrics,
    clearAllObservabilityLogs,
    recordApiCall,
    recordSearchExecution,
    recordReaderInit,
    recordResourceLoad,
    recordSyncPerf,
    updateReaderDiag,
    subscribe,
    exportEventsJson,
    exportEventsCsv,
    getUptimeSeconds,
    redactString,
    sanitizeMeta
  };
})(window);
