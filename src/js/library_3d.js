/**
 * Helix Reader — Phase 9: My 3D Library
 * Lazy-loaded Three.js interactive personalized virtual library.
 * Populated exclusively from genuine user collections (Saved, Favorites,
 * Reading, Completed, Downloaded, Personal Imports, Wishlist & Collections).
 */
import * as THREE from '../vendor/three/three.module.js';

const PREFS_KEY = 'helix_v3_library3d_prefs';
const MAX_INTERACTIVE_BOOKS = 60;

export const ENVIRONMENTS = [
  {
    id: 'dark-academia',
    name: 'Luxury Dark Academia',
    imagePath: './src/assets/images/environments/dark-academia.webp',
    defaultMaterial: 'walnut',
    defaultLight: 'warm-amber',
    bgHex: 0x0b1c15,
    floorHex: 0x1b140f
  },
  {
    id: 'modern-minimalist',
    name: 'Modern Minimalist',
    imagePath: './src/assets/images/environments/classical-library.webp',
    defaultMaterial: 'birch',
    defaultLight: 'studio-white',
    bgHex: 0x26312d,
    floorHex: 0x8f8a80
  },
  {
    id: 'victorian-mansion',
    name: 'Victorian Mansion',
    imagePath: './src/assets/images/environments/victorian-london.webp',
    defaultMaterial: 'walnut',
    defaultLight: 'warm-amber',
    bgHex: 0x121822,
    floorHex: 0x241914
  },
  {
    id: 'futuristic-space',
    name: 'Futuristic Space Library',
    imagePath: './src/assets/images/environments/space-observatory.webp',
    defaultMaterial: 'brushed-steel',
    defaultLight: 'moonlight-blue',
    bgHex: 0x070d1a,
    floorHex: 0x131a29
  },
  {
    id: 'cozy-cabin',
    name: 'Cozy Wooden Cabin',
    imagePath: './src/assets/images/environments/snowy-cabin.webp',
    defaultMaterial: 'oak',
    defaultLight: 'warm-amber',
    bgHex: 0x1e130c,
    floorHex: 0x3b2618
  },
  {
    id: 'medieval-grand',
    name: 'Medieval Grand Library',
    imagePath: './src/assets/images/environments/medieval-castle.webp',
    defaultMaterial: 'ebony',
    defaultLight: 'emerald-study',
    bgHex: 0x101613,
    floorHex: 0x242622
  }
];

export const MATERIALS = {
  walnut: { label: 'Rich Walnut', color: 0x4b2e1b, roughness: 0.62, metalness: 0.08, grain: '#2c180c' },
  oak: { label: 'Warm Oak', color: 0x7b5230, roughness: 0.68, metalness: 0.05, grain: '#56361b' },
  ebony: { label: 'Aged Ebony', color: 0x221e1d, roughness: 0.55, metalness: 0.12, grain: '#110f0e' },
  marble: { label: 'Ivory Marble', color: 0xd8d3c8, roughness: 0.35, metalness: 0.1, grain: '#b8b0a2' },
  'brushed-steel': { label: 'Brushed Steel', color: 0x5c6875, roughness: 0.32, metalness: 0.72, grain: '#3f4a56' },
  birch: { label: 'Pale Birch', color: 0xc2a882, roughness: 0.66, metalness: 0.04, grain: '#a0845d' }
};

export const LIGHT_PRESETS = {
  'warm-amber': { label: 'Warm Amber', color: 0xffd79a, accent: 0xd6a55b },
  'emerald-study': { label: 'Emerald Study', color: 0xc4f0dc, accent: 0x36a574 },
  'moonlight-blue': { label: 'Moonlight Blue', color: 0xb7d4ff, accent: 0x5f8ee6 },
  'studio-white': { label: 'Natural Daylight', color: 0xfaf7f0, accent: 0xdcd6c8 }
};

const state = {
  open: false,
  environment: 'dark-academia',
  material: 'walnut',
  lightPreset: 'warm-amber',
  lightIntensity: 1.0,
  atmosphere: 'night', // 'day' | 'night'
  arrangement: 'classic-alcove', // 'classic-alcove' | 'grand-rotunda' | 'minimalist-wall'
  organizeBy: 'status', // 'status' | 'genre' | 'author' | 'title' | 'collections'
  shelfFilter: 'all', // 'all' | 'reading' | 'favorites' | 'want' | 'completed' | 'downloaded' | 'custom'
  cameraMode: 'overview', // 'overview' | 'first-person'
  fov: 48,
  lowPerfMode: false,
  fallback2D: false,
  webglAvailable: true,
  fullscreen: false,
  ambientSound: 'none',
  customOrder: [], // persisted book ID order for manual rearrangement
  selectedBookId: null,
  fps: 60,
  lastLoadMs: 0,
  totalBooksCount: 0,
  renderedInteractiveCount: 0,
  instancedOverflowCount: 0,
  returnNoticePending: false
};

let runtime = null;
const keysPressed = new Set();

function escapeHtml(s) {
  if (window.HelixSecurity && typeof window.HelixSecurity.escapeHtml === 'function') {
    return window.HelixSecurity.escapeHtml(s);
  }
  return String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function isReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function loadPrefs() {
  try {
    const raw = window.HelixStorage?.safeStore?.getItem(PREFS_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (ENVIRONMENTS.some((e) => e.id === p.environment)) state.environment = p.environment;
    if (MATERIALS[p.material]) state.material = p.material;
    if (LIGHT_PRESETS[p.lightPreset]) state.lightPreset = p.lightPreset;
    if (typeof p.lightIntensity === 'number') state.lightIntensity = Math.max(0.4, Math.min(1.8, p.lightIntensity));
    if (p.atmosphere === 'day' || p.atmosphere === 'night') state.atmosphere = p.atmosphere;
    if (['classic-alcove', 'grand-rotunda', 'minimalist-wall'].includes(p.arrangement)) state.arrangement = p.arrangement;
    if (['status', 'genre', 'author', 'title', 'collections'].includes(p.organizeBy)) state.organizeBy = p.organizeBy;
    if (['overview', 'first-person'].includes(p.cameraMode)) state.cameraMode = p.cameraMode;
    if (typeof p.fov === 'number') state.fov = Math.max(36, Math.min(68, p.fov));
    if (typeof p.lowPerfMode === 'boolean') state.lowPerfMode = p.lowPerfMode;
    if (Array.isArray(p.customOrder)) state.customOrder = p.customOrder.map(String);
  } catch (_) {}
}

function savePrefs() {
  try {
    window.HelixStorage?.safeStore?.setItem(PREFS_KEY, JSON.stringify({
      environment: state.environment,
      material: state.material,
      lightPreset: state.lightPreset,
      lightIntensity: state.lightIntensity,
      atmosphere: state.atmosphere,
      arrangement: state.arrangement,
      organizeBy: state.organizeBy,
      cameraMode: state.cameraMode,
      fov: state.fov,
      lowPerfMode: state.lowPerfMode,
      customOrder: state.customOrder.slice(0, 300)
    }));
  } catch (_) {}
}

export async function collectUserLibraryBooks() {
  const app = window.HelixApp;
  if (!app) return [];
  const st = app.state || {};
  let downloadedIds = [];
  try {
    if (window.HelixStorage && typeof window.HelixStorage.getOfflineBookIds === 'function') {
      downloadedIds = await window.HelixStorage.getOfflineBookIds();
    }
  } catch (_) {}

  const readingSet = new Set(st.reading || []);
  const favSet = new Set(st.favorites || []);
  const wantSet = new Set(st.wantToRead || []);
  const compSet = new Set(st.completed || []);
  const dlSet = new Set(downloadedIds || []);
  const customSet = new Set((app.customBooks || []).map((b) => b.id));
  const colMap = new Map();
  for (const col of (st.collections || [])) {
    for (const bid of (col.bookIds || [])) {
      if (!colMap.has(bid)) colMap.set(bid, []);
      colMap.get(bid).push(col.name);
    }
  }

  const allIds = Array.from(new Set([
    ...(st.reading || []),
    ...(st.favorites || []),
    ...(st.wantToRead || []),
    ...(st.completed || []),
    ...(st.libraryBooks || []),
    ...downloadedIds,
    ...((app.customBooks || []).map((b) => b.id)),
    ...((st.collections || []).flatMap((c) => c.bookIds || []))
  ]));

  const items = [];
  for (const id of allIds) {
    const book = app.findBookById(id);
    if (!book) continue;
    const progressPct = (st.progress && Number(st.progress[id])) || 0;
    const statusTags = [];
    if (readingSet.has(id)) statusTags.push('reading');
    if (favSet.has(id)) statusTags.push('favorites');
    if (wantSet.has(id)) statusTags.push('want');
    if (compSet.has(id) || progressPct >= 100) statusTags.push('completed');
    if (dlSet.has(id)) statusTags.push('downloaded');
    if (customSet.has(id) || book.isCustom) statusTags.push('custom');
    if (!statusTags.length) statusTags.push('saved');

    items.push({
      book,
      id: book.id,
      progressPct,
      statusTags,
      collections: colMap.get(id) || [],
      isReadable: Boolean(book.fullTextAvailable || book.isCustom || dlSet.has(id) || book.availabilityStatus !== 'preview_only')
    });
  }

  // Filter by selected shelf filter
  const filtered = state.shelfFilter === 'all'
    ? items
    : items.filter((it) => it.statusTags.includes(state.shelfFilter));

  // Sort according to organizeBy + customOrder
  const orderIndex = new Map(state.customOrder.map((id, i) => [id, i]));
  filtered.sort((a, b) => {
    const oa = orderIndex.has(a.id) ? orderIndex.get(a.id) : 1e6;
    const ob = orderIndex.has(b.id) ? orderIndex.get(b.id) : 1e6;
    if (state.organizeBy === 'title') return String(a.book.title || '').localeCompare(String(b.book.title || ''));
    if (state.organizeBy === 'author') return String(a.book.author || '').localeCompare(String(b.book.author || ''));
    if (state.organizeBy === 'genre') return String(a.book.genre || a.book.topic || '').localeCompare(String(b.book.genre || b.book.topic || ''));
    if (state.organizeBy === 'collections') {
      const ca = a.collections[0] || 'zzz';
      const cb = b.collections[0] || 'zzz';
      if (ca !== cb) return ca.localeCompare(cb);
    }
    if (oa !== ob) return oa - ob;
    const prio = (it) => (it.statusTags.includes('reading') ? 0 : it.statusTags.includes('favorites') ? 1 : it.statusTags.includes('want') ? 2 : 3);
    return prio(a) - prio(b);
  });

  return filtered;
}

function makeWoodTexture(matCfg) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = `#${matCfg.color.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = matCfg.grain;
  ctx.globalAlpha = 0.28;
  for (let y = 0; y < 256; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(80, y + ((y % 12) - 6) * 0.4, 170, y - ((y % 10) - 5) * 0.4, 256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSpineTexture(book) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const ctx = c.getContext('2d');
  const palette = ['#173d2f', '#3d2224', '#1f2c42', '#47361d', '#2d233a', '#1d3a40'];
  const hash = Array.from(String(book.id || book.title || '')).reduce((a, ch) => a + ch.charCodeAt(0), 0);
  ctx.fillStyle = palette[hash % palette.length];
  ctx.fillRect(0, 0, 128, 512);
  ctx.fillStyle = '#d6b16a';
  ctx.fillRect(8, 28, 112, 6);
  ctx.fillRect(8, 42, 112, 3);
  ctx.fillRect(8, 468, 112, 3);
  ctx.fillRect(8, 480, 112, 6);

  ctx.save();
  ctx.translate(64, 256);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#f5ecd9';
  ctx.font = '700 22px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(book.title || 'Volume').slice(0, 22), 0, -6);
  ctx.fillStyle = '#d6b16a';
  ctx.font = 'italic 15px Georgia, serif';
  ctx.fillText(String(book.author || '').slice(0, 20), 0, 18);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFallbackCoverTexture(book) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 384;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 256, 384);
  grad.addColorStop(0, '#102d22');
  grad.addColorStop(1, '#081711');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 384);
  ctx.strokeStyle = '#d6b16a';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, 228, 356);
  ctx.fillStyle = '#f5ecd9';
  ctx.font = '700 22px Georgia, serif';
  ctx.textAlign = 'center';
  const words = String(book.title || 'Untitled').split(/\s+/).slice(0, 6);
  let y = 120;
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).length > 16) {
      ctx.fillText(line.trim(), 128, y);
      y += 28;
      line = w;
    } else {
      line += ' ' + w;
    }
  }
  if (line.trim()) ctx.fillText(line.trim(), 128, y);
  ctx.fillStyle = '#d6b16a';
  ctx.font = 'italic 16px Georgia, serif';
  ctx.fillText(String(book.author || '').slice(0, 24), 128, 300);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeRuntime() {
  if (!runtime) return;
  runtime.stopped = true;
  if (runtime.raf) cancelAnimationFrame(runtime.raf);
  if (runtime.ro) runtime.ro.disconnect();
  window.removeEventListener('pointermove', runtime.onPointerMove);
  window.removeEventListener('pointerup', runtime.onPointerUp);
  if (runtime.renderer) {
    runtime.renderer.dispose();
  }
  runtime = null;
}

function buildOverlayShell() {
  let overlay = document.getElementById('library-3d-overlay');
  if (overlay) return overlay;
  overlay = document.createElement('div');
  overlay.id = 'library-3d-overlay';
  overlay.className = 'l3d-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'My 3D Library');
  document.body.appendChild(overlay);
  return overlay;
}

async function mountScene(stageEl, items) {
  disposeRuntime();
  const t0 = performance.now();

  if (state.fallback2D) {
    render2DFallback(stageEl, items);
    return;
  }

  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !state.lowPerfMode,
      alpha: false,
      powerPreference: state.lowPerfMode ? 'low-power' : 'high-performance'
    });
  } catch (_) {
    state.webglAvailable = false;
    state.fallback2D = true;
    render2DFallback(stageEl, items);
    return;
  }

  const w = Math.max(300, stageEl.clientWidth || 960);
  const h = Math.max(280, stageEl.clientHeight || 560);
  renderer.setPixelRatio(state.lowPerfMode ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = !state.lowPerfMode;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.className = 'l3d-canvas';
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D Personal Library Room');

  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    state.webglAvailable = false;
    state.fallback2D = true;
    render2DFallback(stageEl, items);
  });

  stageEl.innerHTML = '';
  stageEl.appendChild(renderer.domElement);

  const envCfg = ENVIRONMENTS.find((e) => e.id === state.environment) || ENVIRONMENTS[0];
  const matCfg = MATERIALS[state.material] || MATERIALS.walnut;
  const lightCfg = LIGHT_PRESETS[state.lightPreset] || LIGHT_PRESETS['warm-amber'];

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(envCfg.bgHex);
  scene.fog = new THREE.FogExp2(envCfg.bgHex, state.atmosphere === 'day' ? 0.025 : 0.042);

  const camera = new THREE.PerspectiveCamera(state.fov, w / h, 0.1, 80);
  if (state.cameraMode === 'first-person') {
    camera.position.set(0, 1.65, 5.2);
  } else {
    camera.position.set(0, 2.4, 8.2);
  }

  // Lighting
  const ambIntensity = (state.atmosphere === 'day' ? 1.15 : 0.65) * state.lightIntensity;
  const amb = new THREE.AmbientLight(lightCfg.color, ambIntensity);
  scene.add(amb);

  const keyLight = new THREE.DirectionalLight(lightCfg.color, (state.atmosphere === 'day' ? 2.1 : 1.55) * state.lightIntensity);
  keyLight.position.set(4.5, 7.5, 6.5);
  if (!state.lowPerfMode) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
  }
  scene.add(keyLight);

  const accentLight = new THREE.PointLight(lightCfg.accent, 6.0 * state.lightIntensity, 18);
  accentLight.position.set(-4.0, 3.8, 3.5);
  scene.add(accentLight);

  // Room backdrop image plane (actual asset in src/assets/images/environments/)
  const texLoader = new THREE.TextureLoader();
  texLoader.load(envCfg.imagePath, (bgTex) => {
    bgTex.colorSpace = THREE.SRGBColorSpace;
    const bgPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 13.5),
      new THREE.MeshBasicMaterial({ map: bgTex, transparent: true, opacity: state.atmosphere === 'day' ? 0.68 : 0.52 })
    );
    bgPlane.position.set(0, 3.2, -7.2);
    scene.add(bgPlane);
  });

  // Floor
  const floorTex = makeWoodTexture(matCfg);
  floorTex.repeat.set(4, 4);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 28),
    new THREE.MeshStandardMaterial({ color: envCfg.floorHex, roughness: 0.78, metalness: 0.08 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = !state.lowPerfMode;
  scene.add(floor);

  // Bookshelf structure
  const woodTex = makeWoodTexture(matCfg);
  const shelfMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: matCfg.roughness,
    metalness: matCfg.metalness
  });

  const roomGroup = new THREE.Group();
  scene.add(roomGroup);

  const wingConfigs = state.arrangement === 'minimalist-wall'
    ? [{ x: 0, z: -2.4, rotY: 0 }]
    : state.arrangement === 'grand-rotunda'
      ? [
          { x: 0, z: -2.8, rotY: 0 },
          { x: -4.2, z: -1.3, rotY: 0.45 },
          { x: 4.2, z: -1.3, rotY: -0.45 }
        ]
      : [
          { x: 0, z: -2.6, rotY: 0 },
          { x: -4.0, z: -0.6, rotY: Math.PI / 3.2 },
          { x: 4.0, z: -0.6, rotY: -Math.PI / 3.2 }
        ];

  const shelfLevels = [0.65, 1.55, 2.45, 3.35];
  const shelfSlots = [];

  for (const wing of wingConfigs) {
    const wg = new THREE.Group();
    wg.position.set(wing.x, 0, wing.z);
    wg.rotation.y = wing.rotY;

    // Back panel + side uprights
    const back = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.1, 0.12), shelfMat);
    back.position.set(0, 2.05, -0.26);
    wg.add(back);
    for (const sx of [-2.16, 2.16]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.1, 0.56), shelfMat);
      side.position.set(sx, 2.05, 0);
      side.castShadow = !state.lowPerfMode;
      wg.add(side);
    }

    for (const sy of shelfLevels) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(4.24, 0.09, 0.52), shelfMat);
      plank.position.set(0, sy, 0);
      plank.receiveShadow = !state.lowPerfMode;
      plank.castShadow = !state.lowPerfMode;
      wg.add(plank);
      for (let slot = 0; slot < 10; slot++) {
        shelfSlots.push({ parent: wg, x: -1.8 + slot * 0.4, y: sy + 0.045, z: 0.03 });
      }
    }
    roomGroup.add(wg);
  }

  // Interactive 3D Books (bounded to MAX_INTERACTIVE_BOOKS) + InstancedMesh for overflow
  const interactiveItems = items.slice(0, MAX_INTERACTIVE_BOOKS);
  const overflowCount = Math.max(0, items.length - MAX_INTERACTIVE_BOOKS);
  state.totalBooksCount = items.length;
  state.renderedInteractiveCount = interactiveItems.length;
  state.instancedOverflowCount = overflowCount;

  const bookMeshes = [];
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xf4ead2, roughness: 0.85 });

  interactiveItems.forEach((item, idx) => {
    const slot = shelfSlots[idx % shelfSlots.length];
    const pages = Number(item.book.pages) || 260;
    const thickness = Math.max(0.065, Math.min(0.14, 0.055 + pages / 4200));
    const height = 0.58 + (idx % 3) * 0.04;
    const depth = 0.38;

    const spineTex = makeSpineTexture(item.book);
    const coverFallback = makeFallbackCoverTexture(item.book);
    const coverMat = new THREE.MeshStandardMaterial({ map: coverFallback, roughness: 0.5 });
    const spineMat = new THREE.MeshStandardMaterial({ map: spineTex, roughness: 0.48 });

    const geo = new THREE.BoxGeometry(thickness, height, depth);
    const mats = [
      coverMat, // +X right
      coverMat, // -X left
      paperMat, // +Y top
      paperMat, // -Y bottom
      spineMat, // +Z front (facing room)
      paperMat  // -Z back
    ];
    const mesh = new THREE.Mesh(geo, mats);
    mesh.position.set(slot.x, slot.y + height / 2, slot.z);
    mesh.castShadow = !state.lowPerfMode;
    mesh.userData = {
      bookId: item.id,
      item,
      basePos: mesh.position.clone(),
      baseRotY: 0,
      pickedUp: false
    };
    slot.parent.add(mesh);
    bookMeshes.push(mesh);

    // Lazy-load real cover image onto book face (skip hosts known to redirect without CORS)
    const coverUrl = window.HelixAPI ? window.HelixAPI.resolveCoverUrl(item.book, 'M') : '';
    if (coverUrl && !coverUrl.startsWith('data:image/svg') && !/^https?:\/\/(covers\.openlibrary\.org|archive\.org\/download\/)/i.test(coverUrl)) {
      texLoader.load(
        coverUrl,
        (realTex) => {
          realTex.colorSpace = THREE.SRGBColorSpace;
          coverMat.map = realTex;
          coverMat.needsUpdate = true;
        },
        undefined,
        () => {}
      );
    }
  });

  // InstancedMesh for large personal libraries (>60 books)
  if (overflowCount > 0 && shelfSlots.length > interactiveItems.length) {
    const instMax = Math.min(overflowCount, shelfSlots.length - interactiveItems.length);
    const instGeo = new THREE.BoxGeometry(0.085, 0.58, 0.36);
    const instMat = new THREE.MeshStandardMaterial({ color: 0x264c3b, roughness: 0.6 });
    const inst = new THREE.InstancedMesh(instGeo, instMat, instMax);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < instMax; i++) {
      const slot = shelfSlots[(interactiveItems.length + i) % shelfSlots.length];
      const worldPos = new THREE.Vector3(slot.x, slot.y + 0.29, slot.z);
      slot.parent.localToWorld(worldPos);
      dummy.position.copy(worldPos);
      dummy.rotation.y = slot.parent.rotation.y;
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    scene.add(inst);
  }

  // Ambient dust particles (disabled in lowPerfMode / reduced motion)
  let dust = null;
  if (!state.lowPerfMode && !isReducedMotion()) {
    const cnt = 120;
    const pos = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 12;
      pos[i * 3 + 1] = Math.random() * 4.5 + 0.3;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 8;
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: lightCfg.accent, size: 0.035, transparent: true, opacity: 0.45 }));
    scene.add(dust);
  }

  // Camera & pointer interaction
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let dragging = false;
  let movedDist = 0;
  let lastX = 0;
  let lastY = 0;
  let yaw = 0;
  let pitch = state.cameraMode === 'first-person' ? 0 : -0.14;
  let camRadius = 8.2;

  const onPointerDown = (e) => {
    dragging = true;
    movedDist = 0;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onPointerMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    movedDist += Math.hypot(dx, dy);
    lastX = e.clientX;
    lastY = e.clientY;
    yaw -= dx * 0.005;
    pitch = Math.max(-0.7, Math.min(0.45, pitch - dy * 0.004));
  };
  const onPointerUp = (e) => {
    if (!dragging) return;
    dragging = false;
    if (movedDist < 6) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(bookMeshes, false);
      if (hits.length) {
        selectBook(hits[0].object.userData.bookId);
      }
    }
  };
  const onWheel = (e) => {
    e.preventDefault();
    camRadius = Math.max(3.2, Math.min(13.5, camRadius + e.deltaY * 0.006));
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

  const ro = new ResizeObserver(() => {
    const nw = Math.max(300, stageEl.clientWidth || 960);
    const nh = Math.max(280, stageEl.clientHeight || 560);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    renderer.setSize(nw, nh);
  });
  ro.observe(stageEl);

  let frameCount = 0;
  let fpsTimer = performance.now();

  runtime = {
    stopped: false,
    raf: 0,
    ro,
    renderer,
    scene,
    camera,
    bookMeshes,
    onPointerMove,
    onPointerUp,
    zoom: (delta) => {
      camRadius = Math.max(3.2, Math.min(13.5, camRadius + delta));
    },
    nudgeCamera: (dx, dz) => {
      if (state.cameraMode === 'first-person') {
        camera.position.x = Math.max(-4.5, Math.min(4.5, camera.position.x + dx));
        camera.position.z = Math.max(-0.5, Math.min(7.5, camera.position.z + dz));
      } else {
        yaw += dx * 0.4;
        camRadius = Math.max(3.2, Math.min(13.5, camRadius + dz));
      }
    }
  };

  function tick() {
    if (!runtime || runtime.stopped) return;
    runtime.raf = requestAnimationFrame(tick);
    if (document.hidden || !state.open) return;

    // First-person WASD / Arrow movement
    if (state.cameraMode === 'first-person') {
      const spd = 0.08;
      if (keysPressed.has('w') || keysPressed.has('arrowup')) camera.position.z = Math.max(-0.5, camera.position.z - spd);
      if (keysPressed.has('s') || keysPressed.has('arrowdown')) camera.position.z = Math.min(7.5, camera.position.z + spd);
      if (keysPressed.has('a') || keysPressed.has('arrowleft')) camera.position.x = Math.max(-4.5, camera.position.x - spd);
      if (keysPressed.has('d') || keysPressed.has('arrowright')) camera.position.x = Math.min(4.5, camera.position.x + spd);
      camera.rotation.order = 'YXZ';
      camera.rotation.y = yaw;
      camera.rotation.x = pitch;
    } else {
      const targetX = Math.sin(yaw) * camRadius * 0.65;
      const targetZ = Math.cos(yaw) * camRadius;
      const targetY = 2.1 - pitch * 2.2;
      camera.position.x += (targetX - camera.position.x) * 0.1;
      camera.position.y += (targetY - camera.position.y) * 0.1;
      camera.position.z += (targetZ - camera.position.z) * 0.1;
      camera.lookAt(0, 1.85, -1.6);
    }

    // Smooth book pickup animation
    for (const m of bookMeshes) {
      const isSel = m.userData.bookId === state.selectedBookId;
      const targetZ = isSel ? m.userData.basePos.z + 0.45 : m.userData.basePos.z;
      const targetRotY = isSel ? 0.55 : 0;
      const step = isReducedMotion() ? 1 : 0.14;
      m.position.z += (targetZ - m.position.z) * step;
      m.rotation.y += (targetRotY - m.rotation.y) * step;
    }

    if (dust && !isReducedMotion()) {
      dust.rotation.y += 0.0004;
    }

    renderer.render(scene, camera);

    frameCount += 1;
    const now = performance.now();
    if (now - fpsTimer >= 1000) {
      state.fps = Math.round((frameCount * 1000) / (now - fpsTimer));
      frameCount = 0;
      fpsTimer = now;
    }
  }

  renderer.render(scene, camera);
  state.lastLoadMs = Math.round(performance.now() - t0);
  tick();
}

function render2DFallback(stageEl, items) {
  state.totalBooksCount = items.length;
  if (!items.length) {
    stageEl.innerHTML = renderEmptyStateHtml();
    return;
  }
  stageEl.innerHTML = `
    <div id="l3d-2d-fallback" class="l3d-2d-fallback" role="region" aria-label="Accessible 2D Library Fallback">
      <div class="l3d-2d-notice" style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
        <span>Accessible 2D Bookshelf View (${items.length} book${items.length === 1 ? '' : 's'})</span>
        <button type="button" class="btn-secondary btn-sm" id="l3d-return-library-btn">← Return to Conventional Library</button>
      </div>
      <div class="l3d-2d-grid">
        ${items.map((it) => {
          const safeId = escapeHtml(it.id);
          const safeTitle = escapeHtml(it.book.title || 'Untitled');
          const safeAuthor = escapeHtml(it.book.author || 'Unknown');
          const cover = window.HelixAPI ? window.HelixAPI.resolveCoverUrl(it.book, 'M') : '';
          return `
            <button type="button" class="l3d-2d-card ${state.selectedBookId === it.id ? 'active' : ''}" data-l3d-pick="${safeId}">
              <img src="${escapeHtml(cover || './src/assets/images/empty-library-alcove.jpg')}" alt="${safeTitle}" loading="lazy" onerror="this.src='./src/assets/images/empty-library-alcove.jpg';this.onerror=null;" />
              <div class="l3d-2d-title">${safeTitle}</div>
              <div class="l3d-2d-author">${safeAuthor} · ${it.progressPct}%</div>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;
  stageEl.querySelectorAll('[data-l3d-pick]').forEach((btn) => {
    btn.addEventListener('click', () => selectBook(btn.dataset.l3dPick));
  });
  document.getElementById('l3d-return-library-btn')?.addEventListener('click', () => {
    close();
    window.HelixApp?.navigate?.('library');
  });
}

function renderEmptyStateHtml() {
  return `
    <div class="l3d-empty-state" id="l3d-empty-state">
      <img src="./src/assets/images/empty-library-alcove.jpg" alt="Quiet library reading alcove" class="l3d-empty-img" />
      <h3>Your 3D Library Awaits Its First Volumes</h3>
      <p>Save editions from Discover or Browse, or import personal EPUB/PDF books, to fill these shelves with your real reading collection.</p>
      <div style="display:flex; gap:0.6rem; justify-content:center; flex-wrap:wrap;">
        <button type="button" class="btn-primary btn-sm" id="l3d-go-discover-btn">Explore Discover</button>
        <button type="button" class="btn-secondary btn-sm" id="l3d-go-browse-btn">Browse Catalogue</button>
      </div>
    </div>
  `;
}

function renderInspector(items) {
  const insp = document.getElementById('l3d-inspector');
  if (!insp) return;
  const item = items.find((it) => it.id === state.selectedBookId);
  if (!item) {
    insp.innerHTML = `
      <div class="l3d-insp-empty">
        <strong>Select any 3D volume</strong>
        <p>Click a book on the shelves to pull it forward, inspect reading progress, rearrange shelf order, or open it in Studio Reader.</p>
      </div>
    `;
    return;
  }
  const b = item.book;
  const cover = window.HelixAPI ? window.HelixAPI.resolveCoverUrl(b, 'M') : '';
  insp.innerHTML = `
    <div class="l3d-insp-card" id="l3d-insp-card">
      <img class="l3d-insp-cover" src="${escapeHtml(cover || './src/assets/images/empty-library-alcove.jpg')}" alt="${escapeHtml(b.title)}" onerror="this.src='./src/assets/images/empty-library-alcove.jpg';this.onerror=null;" />
      <div class="l3d-insp-meta">
        <div class="l3d-insp-badge">${escapeHtml(b.availabilityLabel || (item.isReadable ? 'Full Book Available' : 'Preview Only'))}</div>
        <h4>${escapeHtml(b.title)}</h4>
        <div class="l3d-insp-author">${escapeHtml(b.author || 'Unknown Author')}</div>
        <div class="l3d-insp-prog">Reading Progress: <strong>${item.progressPct}%</strong> · ${escapeHtml(b.genre || b.topic || 'Literature')}</div>
        <div class="l3d-insp-actions">
          ${item.isReadable
            ? `<button type="button" class="btn-primary btn-sm" id="l3d-read-btn">Read</button>
               <button type="button" class="btn-secondary btn-sm" id="l3d-listen-btn">🎧 Listen</button>`
            : `<span class="l3d-unavail-note">Preview/metadata edition — full-text reading unavailable.</span>`}
          <button type="button" class="btn-secondary btn-sm" id="l3d-details-btn">Book Details</button>
        </div>
        <div class="l3d-rearrange-row">
          <button type="button" class="btn-secondary btn-sm" id="l3d-move-left-btn" title="Move earlier on shelf">← Move Left</button>
          <button type="button" class="btn-secondary btn-sm" id="l3d-move-right-btn" title="Move later on shelf">Move Right →</button>
          <select id="l3d-move-shelf-sel" class="l3d-select" aria-label="Move book to shelf">
            <option value="">Move Shelf ▾</option>
            <option value="reading">Currently Reading</option>
            <option value="favorites">Favorites</option>
            <option value="want">Want to Read</option>
            <option value="completed">Completed</option>
          </select>
        </div>
      </div>
    </div>
  `;

  document.getElementById('l3d-read-btn')?.addEventListener('click', async () => {
    state.returnNoticePending = true;
    close();
    if (window.HelixReader) await window.HelixReader.openBook(item.id);
  });
  document.getElementById('l3d-listen-btn')?.addEventListener('click', async () => {
    state.returnNoticePending = true;
    close();
    if (window.HelixReader) await window.HelixReader.openBook(item.id);
    if (window.HelixAudiobook) window.HelixAudiobook.openModal();
  });
  document.getElementById('l3d-details-btn')?.addEventListener('click', () => {
    close();
    if (window.HelixApp) window.HelixApp.openBookDetails(item.id);
  });
  document.getElementById('l3d-move-left-btn')?.addEventListener('click', () => rearrangeBook(item.id, -1));
  document.getElementById('l3d-move-right-btn')?.addEventListener('click', () => rearrangeBook(item.id, 1));
  document.getElementById('l3d-move-shelf-sel')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val && window.HelixBookshelf) {
      window.HelixBookshelf.moveBookToShelf(item.id, val);
      refresh();
    }
  });
}

async function rearrangeBook(bookId, delta) {
  const items = await collectUserLibraryBooks();
  const ids = items.map((it) => it.id);
  const idx = ids.indexOf(bookId);
  if (idx < 0) return;
  const next = Math.max(0, Math.min(ids.length - 1, idx + delta));
  if (next === idx) return;
  const [moved] = ids.splice(idx, 1);
  ids.splice(next, 0, moved);
  state.customOrder = ids;
  state.organizeBy = 'status';
  savePrefs();
  await refresh();
}

export async function selectBook(bookId) {
  state.selectedBookId = bookId;
  const items = await collectUserLibraryBooks();
  renderInspector(items);
  if (state.fallback2D) {
    const stage = document.getElementById('l3d-stage');
    if (stage) render2DFallback(stage, items);
  }
}

let renderSeq = 0;
let lastCollectedItems = [];

export async function render() {
  const seq = ++renderSeq;
  const overlay = buildOverlayShell();
  const items = await collectUserLibraryBooks();
  if (seq !== renderSeq) return;
  lastCollectedItems = items;

  overlay.innerHTML = `
    <div class="l3d-shell ${state.fullscreen ? 'is-fullscreen' : ''}" id="l3d-shell">
      <header class="l3d-topbar">
        <div class="l3d-brand">
          <span class="l3d-eyebrow">PERSONAL VIRTUAL SANCTUARY</span>
          <h2>My 3D Library <small id="l3d-count-badge">(${items.length} volume${items.length === 1 ? '' : 's'})</small></h2>
        </div>
        <div class="l3d-top-actions">
          <button type="button" class="btn-secondary btn-sm" id="l3d-cam-mode-btn">${state.cameraMode === 'overview' ? '👁 Overview' : '🚶 First-Person'}</button>
          <button type="button" class="btn-secondary btn-sm" id="l3d-fallback-btn">${state.fallback2D ? '🏛️ 3D Room' : '▤ 2D Fallback'}</button>
          <button type="button" class="btn-secondary btn-sm" id="l3d-fullscreen-btn">${state.fullscreen ? 'Exit Fullscreen' : '⛶ Fullscreen'}</button>
          <button type="button" class="btn-secondary btn-sm" id="l3d-close-btn">✕ Exit</button>
        </div>
      </header>

      <div class="l3d-main">
        <aside class="l3d-controls" aria-label="3D Library Customization">
          <label>Room Environment
            <select id="l3d-env-sel" class="l3d-select">
              ${ENVIRONMENTS.map((e) => `<option value="${e.id}" ${state.environment === e.id ? 'selected' : ''}>${escapeHtml(e.name)}</option>`).join('')}
            </select>
          </label>
          <label>Shelf Material
            <select id="l3d-mat-sel" class="l3d-select">
              ${Object.entries(MATERIALS).map(([k, v]) => `<option value="${k}" ${state.material === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}
            </select>
          </label>
          <label>Lighting Tone
            <select id="l3d-light-sel" class="l3d-select">
              ${Object.entries(LIGHT_PRESETS).map(([k, v]) => `<option value="${k}" ${state.lightPreset === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}
            </select>
          </label>
          <label>Light Intensity
            <input type="range" id="l3d-light-range" min="0.4" max="1.8" step="0.1" value="${state.lightIntensity}" />
          </label>
          <label>Atmosphere
            <select id="l3d-atmo-sel" class="l3d-select">
              <option value="night" ${state.atmosphere === 'night' ? 'selected' : ''}>Night Sanctuary</option>
              <option value="day" ${state.atmosphere === 'day' ? 'selected' : ''}>Daylight Reading</option>
            </select>
          </label>
          <label>Furniture Layout
            <select id="l3d-arr-sel" class="l3d-select">
              <option value="classic-alcove" ${state.arrangement === 'classic-alcove' ? 'selected' : ''}>Classic Alcove</option>
              <option value="grand-rotunda" ${state.arrangement === 'grand-rotunda' ? 'selected' : ''}>Grand Rotunda</option>
              <option value="minimalist-wall" ${state.arrangement === 'minimalist-wall' ? 'selected' : ''}>Minimalist Wall</option>
            </select>
          </label>
          <label>Organize Shelves By
            <select id="l3d-org-sel" class="l3d-select">
              <option value="status" ${state.organizeBy === 'status' ? 'selected' : ''}>Reading Status</option>
              <option value="genre" ${state.organizeBy === 'genre' ? 'selected' : ''}>Genre</option>
              <option value="author" ${state.organizeBy === 'author' ? 'selected' : ''}>Author</option>
              <option value="title" ${state.organizeBy === 'title' ? 'selected' : ''}>Title</option>
              <option value="collections" ${state.organizeBy === 'collections' ? 'selected' : ''}>Collections</option>
            </select>
          </label>
          <label>Collection Filter
            <select id="l3d-filter-sel" class="l3d-select">
              <option value="all" ${state.shelfFilter === 'all' ? 'selected' : ''}>All Library Books</option>
              <option value="reading" ${state.shelfFilter === 'reading' ? 'selected' : ''}>Currently Reading</option>
              <option value="favorites" ${state.shelfFilter === 'favorites' ? 'selected' : ''}>Favorites</option>
              <option value="want" ${state.shelfFilter === 'want' ? 'selected' : ''}>Reading Wishlist</option>
              <option value="completed" ${state.shelfFilter === 'completed' ? 'selected' : ''}>Completed</option>
              <option value="downloaded" ${state.shelfFilter === 'downloaded' ? 'selected' : ''}>Downloaded Offline</option>
              <option value="custom" ${state.shelfFilter === 'custom' ? 'selected' : ''}>Personal Imports</option>
            </select>
          </label>
          <label>Ambient Sound
            <select id="l3d-sound-sel" class="l3d-select">
              <option value="none">Silent</option>
              <option value="library">Quiet Library</option>
              <option value="rain">Rainfall</option>
              <option value="fireplace">Fireplace</option>
              <option value="space">Space Ambience</option>
            </select>
          </label>
          <label class="l3d-check">
            <input type="checkbox" id="l3d-lowperf-chk" ${state.lowPerfMode ? 'checked' : ''} /> Low-Performance Mode
          </label>
          <div class="l3d-nav-pad" aria-label="Camera navigation pad">
            <button type="button" class="btn-secondary btn-sm" id="l3d-nav-in">+</button>
            <button type="button" class="btn-secondary btn-sm" id="l3d-nav-left">◀</button>
            <button type="button" class="btn-secondary btn-sm" id="l3d-nav-right">▶</button>
            <button type="button" class="btn-secondary btn-sm" id="l3d-nav-out">−</button>
          </div>
        </aside>

        <section class="l3d-stage-wrap">
          <div id="l3d-stage" class="l3d-stage"></div>
          <div id="l3d-inspector" class="l3d-inspector"></div>
        </section>
      </div>
    </div>
  `;

  wireEvents();
  const stageEl = document.getElementById('l3d-stage');
  if (state.fallback2D) {
    disposeRuntime();
    render2DFallback(stageEl, items);
  } else {
    await mountScene(stageEl, items);
    if (!items.length && !state.fallback2D) {
      const emptyBanner = document.createElement('div');
      emptyBanner.className = 'l3d-empty-overlay';
      emptyBanner.innerHTML = renderEmptyStateHtml();
      stageEl.appendChild(emptyBanner);
      document.getElementById('l3d-go-discover-btn')?.addEventListener('click', () => { close(); window.HelixApp?.navigate?.('discover'); });
      document.getElementById('l3d-go-browse-btn')?.addEventListener('click', () => { close(); window.HelixApp?.navigate?.('browse'); });
    }
  }
  renderInspector(items);
}

function wireEvents() {
  const bind = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);

  bind('l3d-close-btn', 'click', close);
  bind('l3d-fullscreen-btn', 'click', () => {
    state.fullscreen = !state.fullscreen;
    const sh = document.getElementById('l3d-shell');
    const btn = document.getElementById('l3d-fullscreen-btn');
    if (sh) sh.classList.toggle('is-fullscreen', state.fullscreen);
    if (btn) btn.textContent = state.fullscreen ? 'Exit Fullscreen' : '⛶ Fullscreen';
  });
  bind('l3d-cam-mode-btn', 'click', () => {
    state.cameraMode = state.cameraMode === 'overview' ? 'first-person' : 'overview';
    savePrefs();
    const btn = document.getElementById('l3d-cam-mode-btn');
    if (btn) btn.textContent = state.cameraMode === 'overview' ? '👁 Overview' : '🚶 First-Person';
    if (runtime && runtime.camera) {
      if (state.cameraMode === 'first-person') {
        runtime.camera.position.set(0, 1.65, 5.2);
      } else {
        runtime.camera.position.set(0, 2.4, 8.2);
      }
      return;
    }
    render();
  });
  bind('l3d-fallback-btn', 'click', async () => {
    renderSeq++;
    state.fallback2D = !state.fallback2D;
    const btn = document.getElementById('l3d-fallback-btn');
    if (btn) btn.textContent = state.fallback2D ? '🏛️ 3D Room' : '▤ 2D Fallback';
    const stageEl = document.getElementById('l3d-stage');
    if (stageEl) {
      if (state.fallback2D) {
        disposeRuntime();
        render2DFallback(stageEl, lastCollectedItems);
      } else {
        await mountScene(stageEl, lastCollectedItems);
      }
      renderInspector(lastCollectedItems);
      return;
    }
    render();
  });
  bind('l3d-env-sel', 'change', (e) => {
    const env = ENVIRONMENTS.find((x) => x.id === e.target.value);
    if (env) {
      state.environment = env.id;
      state.material = env.defaultMaterial;
      state.lightPreset = env.defaultLight;
      savePrefs();
      render();
    }
  });
  bind('l3d-mat-sel', 'change', (e) => { state.material = e.target.value; savePrefs(); render(); });
  bind('l3d-light-sel', 'change', (e) => { state.lightPreset = e.target.value; savePrefs(); render(); });
  bind('l3d-light-range', 'input', (e) => { state.lightIntensity = Number(e.target.value) || 1; savePrefs(); render(); });
  bind('l3d-atmo-sel', 'change', (e) => { state.atmosphere = e.target.value; savePrefs(); render(); });
  bind('l3d-arr-sel', 'change', (e) => { state.arrangement = e.target.value; savePrefs(); render(); });
  bind('l3d-org-sel', 'change', (e) => { state.organizeBy = e.target.value; savePrefs(); render(); });
  bind('l3d-filter-sel', 'change', (e) => { state.shelfFilter = e.target.value; render(); });
  bind('l3d-lowperf-chk', 'change', (e) => { state.lowPerfMode = e.target.checked; savePrefs(); render(); });
  bind('l3d-sound-sel', 'change', (e) => {
    state.ambientSound = e.target.value;
    if (window.HelixImmersive) {
      if (state.ambientSound === 'none') {
        window.HelixImmersive.cleanupOnReaderClose();
      } else {
        const st = window.HelixImmersive.getState();
        if (!st.audioPlaying) window.HelixImmersive.toggleAudio();
      }
    }
  });
  bind('l3d-nav-in', 'click', () => runtime?.zoom(-0.9));
  bind('l3d-nav-out', 'click', () => runtime?.zoom(0.9));
  bind('l3d-nav-left', 'click', () => runtime?.nudgeCamera(-0.6, 0));
  bind('l3d-nav-right', 'click', () => runtime?.nudgeCamera(0.6, 0));
  bind('l3d-go-discover-btn', 'click', () => { close(); window.HelixApp?.navigateTo('discover'); });
  bind('l3d-go-browse-btn', 'click', () => { close(); window.HelixApp?.navigateTo('browse'); });
}

export async function refresh() {
  if (state.open) await render();
}

export async function open() {
  loadPrefs();
  state.open = true;
  const overlay = buildOverlayShell();
  overlay.style.display = 'flex';
  await render();
}

export function close() {
  state.open = false;
  disposeRuntime();
  const overlay = document.getElementById('library-3d-overlay');
  if (overlay) overlay.style.display = 'none';
}

window.addEventListener('keydown', (e) => {
  if (!state.open) return;
  keysPressed.add(e.key.toLowerCase());
  if (e.key === 'Escape') close();
});
window.addEventListener('keyup', (e) => {
  keysPressed.delete(e.key.toLowerCase());
});

const api = {
  ENVIRONMENTS,
  MATERIALS,
  LIGHT_PRESETS,
  open,
  close,
  refresh,
  selectBook,
  collectUserLibraryBooks,
  getState: () => ({ ...state })
};

window.HelixLibrary3D = api;
export default api;
