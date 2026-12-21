/* ==========================================================================
   Helix Reader — Phase 13 Subpath-Scoped Offline PWA Service Worker
   Strictly scoped to its own registration base (./) so it NEVER controls
   the upstream repository path (/helix-reader/) on the same GitHub Pages origin.
   Never caches auth tokens, Firebase/RTDB responses, monitor telemetry, or PII.
   Never deletes personal IndexedDB databases during updates.
   ========================================================================== */
'use strict';

const CACHE_NAME = 'helix-reader-clone-shell-v36';
const RUNTIME_MEDIA_CACHE = 'helix-reader-clone-media-v1';

const CORE_ASSETS = [
  './',
  './index.html',
  './404.html',
  './manifest.webmanifest',
  './books.json',
  './data/world_land_paths.json',
  './data/books/manifest.json',
  './src/css/themes.css',
  './src/css/styles.css',
  './src/assets/icons/icon.svg',
  './src/assets/icons/icon-maskable.svg',
  './src/assets/icons/icon-96.png',
  './src/assets/icons/icon-192.png',
  './src/assets/icons/icon-512.png',
  './src/assets/icons/icon-maskable-192.png',
  './src/assets/icons/icon-maskable-512.png',
  './src/assets/icons/apple-touch-icon-180.png',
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
  './src/js/pwa_offline.js',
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
  './src/js/search_worker.js'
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

function isSensitiveOrUncacheable(reqUrl, req) {
  if (req.headers && (req.headers.get('Authorization') || req.headers.get('X-Firebase-Auth'))) {
    return true;
  }
  const p = reqUrl.pathname.toLowerCase();
  if (p.endsWith('/monitor.html') || p.includes('/__/auth/') || p.includes('/data/books/res-')) {
    return true;
  }
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
  );
  // Only skipWaiting automatically on initial install when no active worker controls clients
  if (!self.registration.active) {
    self.skipWaiting();
  }
});

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'HELIX_SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  const keep = new Set([CACHE_NAME, RUNTIME_MEDIA_CACHE]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('helix-reader-clone-') && !keep.has(k))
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
  if (isSensitiveOrUncacheable(reqUrl, req)) return;

  // Network-first for HTML navigations; fall back to cached shell when offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('./index.html', clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Runtime cache-first for same-origin visual/3D/environment media assets
  const isRuntimeMedia = /\/src\/assets\/(images|models|textures|icons)\//i.test(reqUrl.pathname);
  if (isRuntimeMedia) {
    event.respondWith(
      caches.open(RUNTIME_MEDIA_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && res.ok && res.type === 'basic') {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          });
        })
      )
    );
    return;
  }

  // App shell & bundled code: cache-first with network fallback
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      });
    })
  );
});
