/* ==========================================================================
   Helix Reader v2 — Subpath-Scoped Offline Service Worker
   Strictly scoped to its own registration base (./) so it NEVER controls
   the upstream repository path (/helix-reader/) on the same GitHub Pages origin.
   ========================================================================== */
'use strict';

const CACHE_NAME = 'helix-reader-clone-shell-v35';

const CORE_ASSETS = [
  './',
  './index.html',
  './monitor.html',
  './404.html',
  './data/world_land_paths.json',
  './src/css/themes.css',
  './src/css/styles.css',
  './src/assets/images/hero-observatory.jpg',
  './src/assets/images/login-sanctuary.jpg',
  './src/assets/images/login-grand-sanctuary.jpg',
  './src/assets/images/empty-library-alcove.jpg',
  './src/assets/images/empty-vault-journal.jpg',
  './src/assets/images/empty-search-compass.svg',
  './src/assets/images/world-cartography.jpg',
  './src/assets/images/library-reading-room.jpg',
  './src/assets/images/discover-atelier.jpg',
  './src/assets/images/library-cathedral.jpg',
  './src/assets/images/universe-celestial.jpg',
  './src/assets/images/env-fireplace-study.jpg',
  './src/assets/images/env-moonlit-room.jpg',
  './src/assets/images/genre-fantasy.jpg',
  './src/assets/images/genre-mystery.jpg',
  './src/assets/images/genre-romance.jpg',
  './src/assets/images/genre-scifi.jpg',
  './src/assets/images/genre-history.jpg',
  './src/assets/images/genre-horror.jpg',
  './src/assets/images/genre-philosophy.jpg',
  './src/assets/images/genre-adventure.jpg',
  './src/assets/models/helix_tome.glb',
  './src/assets/models/celestial_globe.glb',
  './src/assets/textures/earth-emerald-atlas.png',
  './src/assets/textures/emerald-morocco.png',
  './src/assets/textures/vellum-grain.png',
  './src/vendor/three/three.module.js',
  './src/vendor/three/three.core.js',
  './src/vendor/three/GLTFLoader.js',
  './src/vendor/utils/BufferGeometryUtils.js',
  './src/vendor/utils/SkeletonUtils.js',
  './src/js/three_stage.js',
  './src/js/library_3d.js',
  './src/js/security.js',
  './src/js/telemetry.js',
  './src/js/firebase-config.js',
  './src/js/firebase.js',
  './src/js/storage.js',
  './src/js/catalog.js',
  './src/js/cover_resolver.js',
  './src/js/semantic_search.js',
  './src/js/api.js',
  './src/js/importer.js',
  './src/js/reading_companion.js',
  './src/js/reading_recap.js',
  './src/js/character_universe.js',
  './src/js/story_timeline.js',
  './src/js/universal_translator.js',
  './src/js/immersive_environments.js',
  './src/js/audiobook_player.js',
  './src/js/study_studio.js',
  './src/js/reading_rooms.js',
  './src/js/intelligent_discovery.js',
  './src/js/reader.js',
  './src/js/ai_tools.js',
  './src/js/copilot.js',
  './src/js/auth.js',
  './src/js/devtools.js',
  './src/js/universe.js',
  './src/js/vault.js',
  './src/js/passport.js',
  './src/js/wrapped.js',
  './src/js/bookshelf.js',
  './src/js/app.js',
  './src/js/search_worker.js',
  './data/books/manifest.json'
];

function isOwnScopeRequest(reqUrl) {
  const scopeUrl = new URL(self.registration.scope);
  if (reqUrl.origin !== scopeUrl.origin) return false;
  // Never intercept sibling upstream repository path /helix-reader/
  if (reqUrl.pathname === '/helix-reader' || reqUrl.pathname.startsWith('/helix-reader/')) {
    return false;
  }
  return reqUrl.pathname.startsWith(scopeUrl.pathname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('helix-reader-clone-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let reqUrl;
  try {
    reqUrl = new URL(req.url);
  } catch (_) {
    return;
  }
  if (!isOwnScopeRequest(reqUrl)) return;

  // Network-first for HTML & dynamic catalogs; fall back to cached shell when offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic' && !reqUrl.pathname.includes('/data/books/RES-')) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      });
    })
  );
});
