/* ==========================================================================
   Helix Reader V3 — Helix3D Spatial Engine (Three.js + Real GLB Models)
   Powers the 3D Hero Hardcover Tome, Book Detail Edition Inspector,
   Interactive 3D Celestial Reading Passport Globe, and Universe Nebula.
   Offline-capable via vendored src/vendor/three/*. Never touches backend/auth.
   ========================================================================== */
import * as THREE from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/GLTFLoader.js';

const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
texLoader.setCrossOrigin('anonymous');

const REDUCED_MOTION = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

const modelCache = new Map();
const textureCache = new Map();

function loadGlb(url) {
  if (!modelCache.has(url)) {
    modelCache.set(url, new Promise((resolve, reject) => {
      loader.load(url, (gltf) => resolve(gltf.scene), undefined, reject);
    }));
  }
  return modelCache.get(url).then((scene) => scene.clone(true));
}

function loadLocalTexture(url, srgb = true) {
  if (!textureCache.has(url)) {
    textureCache.set(url, new Promise((resolve) => {
      texLoader.load(
        url,
        (tex) => {
          if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    }));
  }
  return textureCache.get(url);
}

function makeEngravedCoverTexture(title, author, accentHex = '#c6a464') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 768;
  const ctx = c.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, 512, 768);
  g.addColorStop(0, '#183f31');
  g.addColorStop(0.55, '#102b21');
  g.addColorStop(1, '#091a14');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 768);

  // Double gold fillet frame
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, 456, 712);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(40, 40, 432, 688);

  // Corner ornaments
  [[44, 44], [468, 44], [44, 724], [468, 724]].forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = accentHex;
    ctx.fill();
  });

  // Eyebrow emblem
  ctx.fillStyle = accentHex;
  ctx.font = '600 18px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('HELIX COLLECTOR EDITION', 256, 118);

  ctx.strokeStyle = 'rgba(198,164,100,0.45)';
  ctx.beginPath();
  ctx.moveTo(116, 146);
  ctx.lineTo(396, 146);
  ctx.stroke();

  // Wrapped Title
  ctx.fillStyle = '#f6efe0';
  ctx.font = '700 42px Georgia, serif';
  const words = String(title || 'Classic Volume').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > 370 && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  lines.slice(0, 5).forEach((l, i) => {
    ctx.fillText(l, 256, 260 + i * 54);
  });

  // Central gold medallion diamond
  ctx.save();
  ctx.translate(256, 540);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(-26, -26, 52, 52);
  ctx.restore();

  // Author
  ctx.fillStyle = '#d9c496';
  ctx.font = 'italic 26px Georgia, serif';
  ctx.fillText(String(author || 'Helix Archive').slice(0, 34), 256, 650);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const coverBitmapCache = new Map();

async function tryLoadCoverTexture(coverUrl, title, author) {
  const fallback = makeEngravedCoverTexture(title, author);
  if (!coverUrl || String(coverUrl).startsWith('data:image/svg')) {
    return fallback;
  }
  // Open Library cover URLs redirect to archive.org/download/ which omits CORS headers
  if (/^https?:\/\/(covers\.openlibrary\.org|archive\.org\/download\/)/i.test(String(coverUrl))) {
    return fallback;
  }
  if (coverBitmapCache.has(coverUrl)) {
    return coverBitmapCache.get(coverUrl);
  }
  const loadViaImg = () => new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 768;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 512, 768);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        coverBitmapCache.set(coverUrl, tex);
        resolve(tex);
      } catch (_) {
        resolve(fallback);
      }
    };
    img.onerror = () => resolve(fallback);
    img.src = coverUrl;
  });

  try {
    // Bypass any non-CORS HTTP image cache entries poisoned by card <img> tags
    const res = await fetch(coverUrl, { mode: 'cors', cache: 'no-store' });
    if (res.ok) {
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const tex = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            const c = document.createElement('canvas');
            c.width = 512;
            c.height = 768;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0, 512, 768);
            const t = new THREE.CanvasTexture(c);
            t.colorSpace = THREE.SRGBColorSpace;
            URL.revokeObjectURL(objUrl);
            coverBitmapCache.set(coverUrl, t);
            resolve(t);
          } catch (_) {
            URL.revokeObjectURL(objUrl);
            resolve(fallback);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(objUrl);
          resolve(fallback);
        };
        img.src = objUrl;
      });
      return tex;
    }
  } catch (_) {}
  return loadViaImg();
}

function createRenderer(container) {
  const w = Math.max(220, container.clientWidth || 320);
  const h = Math.max(200, container.clientHeight || 320);
  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (_) {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  return renderer;
}

const activeHandles = new Map();

function disposeExisting(key) {
  const h = activeHandles.get(key);
  if (h && typeof h.dispose === 'function') h.dispose();
  activeHandles.delete(key);
}

/* ── 1 & 2. Interactive 3D Hardcover Tome (Home & Book Details) ── */
async function mountBookShowcase(containerEl, opts = {}) {
  if (!containerEl) return null;
  const key = opts.key || containerEl.id || 'tome';
  disposeExisting(key);

  const renderer = createRenderer(containerEl);
  if (!renderer) return null;

  containerEl.innerHTML = '';
  renderer.domElement.className = 'helix-3d-canvas';
  renderer.domElement.setAttribute('aria-label', `Interactive 3D hardcover model of ${opts.title || 'featured book'}`);
  containerEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, (containerEl.clientWidth || 300) / (containerEl.clientHeight || 300), 0.1, 40);
  camera.position.set(0, opts.hero ? 0.08 : 0.15, opts.hero ? 4.82 : 5.0);

  scene.add(new THREE.AmbientLight(0xd9eee3, 1.05));
  const keyLight = new THREE.DirectionalLight(0xffe1a6, 2.55);
  keyLight.position.set(3.2, 4.2, 4.8);
  scene.add(keyLight);

  const rimLight = new THREE.PointLight(0x45b887, 8.5, 14);
  rimLight.position.set(-3.2, 1.5, -2.5);
  scene.add(rimLight);

  const goldUnder = new THREE.PointLight(0xc6a464, 5.5, 10);
  goldUnder.position.set(1.2, -2.5, 2.2);
  scene.add(goldUnder);

  // Subtle gold dust motes around tome
  const dustCount = 55;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 4.5;
    dustPos[i * 3 + 1] = (Math.random() - 0.5) * 3.6;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 2.5 - 0.5;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustPts = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xe6c886, size: 0.032, transparent: true, opacity: 0.58 }));
  scene.add(dustPts);

  let tomeRoot = null;
  let coverMesh = null;
  const fallbackArtTex = makeEngravedCoverTexture(opts.title, opts.author);
  try {
    tomeRoot = await loadGlb('src/assets/models/helix_tome.glb');
    const [leatherTex, pageTex] = await Promise.all([
      loadLocalTexture('src/assets/textures/emerald-morocco.png', true),
      loadLocalTexture('src/assets/textures/vellum-grain.png', true)
    ]);
    if (pageTex) {
      pageTex.wrapS = THREE.RepeatWrapping;
      pageTex.wrapT = THREE.RepeatWrapping;
      pageTex.repeat.set(3, 5);
    }

    tomeRoot.traverse((child) => {
      if (!child.isMesh) return;
      if (child.name === 'FrontCoverArt') {
        coverMesh = child;
        child.material = new THREE.MeshStandardMaterial({
          map: fallbackArtTex,
          roughness: 0.4,
          metalness: 0.08
        });
      } else if (child.name === 'PageBlock') {
        child.material = new THREE.MeshStandardMaterial({
          color: 0xf4ebd8,
          map: pageTex || null,
          roughness: 0.85,
          metalness: 0.02
        });
      } else if (child.name === 'FrontBoard' || child.name === 'SpineMesh') {
        if (leatherTex && child.material) {
          child.material = child.material.clone();
          child.material.map = leatherTex;
          child.material.needsUpdate = true;
        }
      }
    });
    const initRotY = opts.hero ? -0.46 : -0.34;
    tomeRoot.rotation.set(0.08, initRotY, 0.03);
    scene.add(tomeRoot);
    renderer.render(scene, camera);
    renderer.domElement.dataset.ready = '1';

    // Upgrade to genuine cover artwork asynchronously without blocking first WebGL frame
    tryLoadCoverTexture(opts.coverUrl, opts.title, opts.author).then((realTex) => {
      if (!stopped && coverMesh && coverMesh.material && realTex && realTex !== fallbackArtTex) {
        coverMesh.material.map = realTex;
        coverMesh.material.needsUpdate = true;
        renderer.render(scene, camera);
      }
      if (!stopped) renderer.domElement.dataset.coverLoaded = '1';
    }).catch(() => {
      if (!stopped) renderer.domElement.dataset.coverLoaded = '1';
    });
  } catch (_) {
    renderer.dispose();
    return null;
  }

  let targetRotY = opts.hero ? -0.46 : -0.34;
  let targetRotX = 0.08;
  let dragging = false;
  let prevX = 0;
  let prevY = 0;

  const onDown = (e) => {
    dragging = true;
    prevX = e.clientX;
    prevY = e.clientY;
    containerEl.style.cursor = 'grabbing';
  };
  const onMove = (e) => {
    if (dragging) {
      targetRotY += (e.clientX - prevX) * 0.012;
      targetRotX = Math.max(-0.55, Math.min(0.55, targetRotX + (e.clientY - prevY) * 0.008));
      prevX = e.clientX;
      prevY = e.clientY;
    } else {
      const r = containerEl.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / Math.max(1, r.width)) - 0.5;
      const ny = ((e.clientY - r.top) / Math.max(1, r.height)) - 0.5;
      targetRotY = -0.32 + nx * 0.55;
      targetRotX = 0.08 + ny * 0.28;
    }
  };
  const onUp = () => {
    dragging = false;
    containerEl.style.cursor = 'grab';
  };

  containerEl.style.cursor = 'grab';
  containerEl.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);

  const ro = new ResizeObserver(() => {
    const nw = Math.max(220, containerEl.clientWidth || 300);
    const nh = Math.max(200, containerEl.clientHeight || 300);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    renderer.setSize(nw, nh);
  });
  ro.observe(containerEl);

  let raf = 0;
  let stopped = false;
  const clock = new THREE.Clock();

  function tick() {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    if (document.hidden || containerEl.offsetParent === null) return;
    const t = clock.getElapsedTime();
    if (tomeRoot) {
      const floatY = REDUCED_MOTION() ? 0 : Math.sin(t * 1.35) * 0.06;
      const autoDrift = (!dragging && !REDUCED_MOTION()) ? Math.sin(t * 0.55) * 0.08 : 0;
      tomeRoot.position.y = floatY;
      tomeRoot.rotation.y += ((targetRotY + autoDrift) - tomeRoot.rotation.y) * 0.09;
      tomeRoot.rotation.x += (targetRotX - tomeRoot.rotation.x) * 0.09;
    }
    if (!REDUCED_MOTION()) {
      dustPts.rotation.y = t * 0.04;
    }
    renderer.render(scene, camera);
  }
  tick();

  const handle = {
    setAngle: (ry, rx = 0.08) => {
      targetRotY = Number(ry);
      targetRotX = Number(rx);
    },
    updateBook: async (newUrl, newTitle, newAuthor) => {
      if (!coverMesh) return;
      const nextTex = await tryLoadCoverTexture(newUrl, newTitle, newAuthor);
      if (coverMesh.material) {
        coverMesh.material.map = nextTex;
        coverMesh.material.needsUpdate = true;
      }
    },
    dispose: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      containerEl.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      renderer.dispose();
    }
  };
  activeHandles.set(key, handle);
  return handle;
}

/* ── 3. Interactive 3D World Literature Globe (Reading Passport) ── */
async function mountPassportGlobe(containerEl, pins = [], opts = {}) {
  if (!containerEl) return null;
  const key = 'passport-globe';
  disposeExisting(key);

  const renderer = createRenderer(containerEl);
  if (!renderer) return null;

  containerEl.innerHTML = '';
  renderer.domElement.className = 'helix-3d-canvas passport-globe-canvas';
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D World Literature Globe');
  containerEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, (containerEl.clientWidth || 500) / (containerEl.clientHeight || 360), 0.1, 40);
  camera.position.set(0, 0.16, 4.55);

  scene.add(new THREE.AmbientLight(0x88bfa8, 1.05));
  const sun = new THREE.DirectionalLight(0xffdfb0, 2.2);
  sun.position.set(3.5, 2.8, 3.8);
  scene.add(sun);
  const backRim = new THREE.PointLight(0x2ca070, 9, 14);
  backRim.position.set(-3.0, -1.5, -2.2);
  scene.add(backRim);

  let globeRoot = null;
  let earthSphere = null;
  const beaconMeshes = [];

  try {
    globeRoot = await loadGlb('src/assets/models/celestial_globe.glb');
    const earthTex = await loadLocalTexture('src/assets/textures/earth-emerald-atlas.png', true);

    globeRoot.traverse((child) => {
      if (!child.isMesh) return;
      if (child.name === 'EarthSphere') {
        earthSphere = child;
        child.material = new THREE.MeshStandardMaterial({
          map: earthTex || null,
          color: earthTex ? 0xffffff : 0x164434,
          roughness: 0.44,
          metalness: 0.16
        });
      }
    });

    globeRoot.position.y = 0.04;
    globeRoot.scale.setScalar(0.92);
    scene.add(globeRoot);
    renderer.render(scene, camera);
    renderer.domElement.dataset.ready = '1';
  } catch (_) {
    renderer.dispose();
    return null;
  }

  // Project lat/lon pins cleanly onto EarthSphere surface
  const radius = 1.028;
  pins.forEach((pin) => {
    const lat = Number(pin.lat || 0);
    const lon = Number(pin.lon || 0);
    const phi = (90 - lat) * (Math.PI / 180);
    const theta = (lon + 180) * (Math.PI / 180);
    const x = -radius * Math.sin(phi) * Math.cos(theta);
    const y = radius * Math.cos(phi);
    const z = radius * Math.sin(phi) * Math.sin(theta);

    const isSelected = opts.selectedCountry === pin.code;
    const isStamped = Boolean(pin.stamped);
    const color = isSelected ? 0xff7b5c : (isStamped ? 0xf2c977 : 0x62c49c);

    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(isSelected ? 0.052 : (isStamped ? 0.04 : 0.028), 16, 12),
      new THREE.MeshBasicMaterial({ color })
    );
    marker.position.set(x, y, z);
    marker.userData = { pinCode: pin.code, pinName: pin.name };
    earthSphere.add(marker);
    beaconMeshes.push(marker);
  });

  // Start facing Europe / Atlantic / selected pin
  let rotY = -0.35;
  let rotX = 0.25;
  const activePin = pins.find((p) => p.code === opts.selectedCountry);
  if (activePin) {
    rotY = -((activePin.lon || 0) * Math.PI / 180) - Math.PI * 0.5;
  }
  if (earthSphere) earthSphere.rotation.y = rotY;

  let dragging = false;
  let movedDist = 0;
  let prevX = 0;
  let prevY = 0;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  const onDown = (e) => {
    dragging = true;
    movedDist = 0;
    prevX = e.clientX;
    prevY = e.clientY;
    containerEl.style.cursor = 'grabbing';
  };
  const onMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - prevX;
    const dy = e.clientY - prevY;
    movedDist += Math.abs(dx) + Math.abs(dy);
    rotY += dx * 0.01;
    rotX = Math.max(-0.55, Math.min(0.65, rotX + dy * 0.008));
    prevX = e.clientX;
    prevY = e.clientY;
  };
  const onUp = (e) => {
    const wasClick = dragging && movedDist < 6;
    dragging = false;
    containerEl.style.cursor = 'grab';
    if (wasClick && typeof opts.onSelectPin === 'function') {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(beaconMeshes, false);
      if (hits.length && hits[0].object.userData.pinCode) {
        opts.onSelectPin(hits[0].object.userData.pinCode);
      }
    }
  };

  containerEl.style.cursor = 'grab';
  containerEl.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);

  const ro = new ResizeObserver(() => {
    const nw = Math.max(260, containerEl.clientWidth || 400);
    const nh = Math.max(240, containerEl.clientHeight || 340);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    renderer.setSize(nw, nh);
  });
  ro.observe(containerEl);

  let raf = 0;
  let stopped = false;
  function tick() {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    if (document.hidden || containerEl.offsetParent === null) return;
    if (!dragging && !REDUCED_MOTION() && !activePin) {
      rotY += 0.0022;
    }
    if (earthSphere) {
      earthSphere.rotation.y += (rotY - earthSphere.rotation.y) * 0.14;
    }
    if (globeRoot) {
      globeRoot.rotation.x += (rotX - globeRoot.rotation.x) * 0.12;
    }
    renderer.render(scene, camera);
  }
  tick();

  const handle = {
    focusCountry: (lon) => {
      rotY = -((Number(lon) || 0) * Math.PI / 180) - Math.PI * 0.5;
    },
    dispose: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      containerEl.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      renderer.dispose();
    }
  };
  activeHandles.set(key, handle);
  return handle;
}

/* ── 4. Celestial Nebula Backdrop (Helix Universe) ── */
async function mountUniverseBackdrop(containerEl) {
  if (!containerEl) return null;
  const key = 'universe-backdrop';
  disposeExisting(key);

  const renderer = createRenderer(containerEl);
  if (!renderer) return null;

  containerEl.innerHTML = '';
  renderer.domElement.className = 'helix-3d-canvas universe-nebula-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  containerEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, (containerEl.clientWidth || 700) / (containerEl.clientHeight || 500), 0.1, 60);
  camera.position.set(0, 0, 10);

  // Subtle brass celestial rings + starfield
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xc6a464, transparent: true, opacity: 0.14, wireframe: true });
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.015, 8, 96), ringMat);
  const r2 = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.012, 8, 96), ringMat);
  r1.rotation.set(0.7, 0.4, 0.2);
  r2.rotation.set(-0.5, 0.9, -0.3);
  scene.add(r1, r2);

  const starCount = 360;
  const positions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 20;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 14;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 10 - 2;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xebd196, size: 0.055, transparent: true, opacity: 0.45 }));
  scene.add(stars);
  renderer.render(scene, camera);
  renderer.domElement.dataset.ready = '1';

  const ro = new ResizeObserver(() => {
    const nw = Math.max(200, containerEl.clientWidth || 700);
    const nh = Math.max(200, containerEl.clientHeight || 500);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    renderer.setSize(nw, nh);
  });
  ro.observe(containerEl);

  let raf = 0;
  let stopped = false;
  function tick() {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    if (document.hidden || containerEl.offsetParent === null) return;
    if (!REDUCED_MOTION()) {
      stars.rotation.y += 0.0005;
      r1.rotation.z += 0.0008;
      r2.rotation.x -= 0.0006;
    }
    renderer.render(scene, camera);
  }
  tick();

  const handle = {
    dispose: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
    }
  };
  activeHandles.set(key, handle);
  return handle;
}

/* ── 5. Full-Width Interactive 3D Literary Galaxy (Helix Universe) ── */
function hashString(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

async function mountUniverseGalaxy(containerEl, graphNodes = [], graphEdges = [], opts = {}) {
  if (!containerEl) return null;
  const key = 'universe-galaxy';
  disposeExisting(key);

  const renderer = createRenderer(containerEl);
  if (!renderer) return null;

  containerEl.innerHTML = '';
  renderer.domElement.className = 'helix-3d-canvas universe-galaxy-canvas';
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D Literary Galaxy visualization');
  containerEl.appendChild(renderer.domElement);

  const labelOverlay = document.createElement('div');
  labelOverlay.className = 'universe-3d-labels';
  containerEl.appendChild(labelOverlay);

  const scene = new THREE.Scene();
  const w0 = containerEl.clientWidth || 1100;
  const h0 = containerEl.clientHeight || 660;
  const camera = new THREE.PerspectiveCamera(46, w0 / h0, 0.1, 120);
  camera.position.set(0, 1.4, 14.5);

  scene.add(new THREE.AmbientLight(0xd8eee4, 0.85));
  const keyLight = new THREE.PointLight(0xffdfb0, 18, 45);
  keyLight.position.set(6, 7, 10);
  scene.add(keyLight);
  const emeraldRim = new THREE.PointLight(0x3ab885, 16, 42);
  emeraldRim.position.set(-8, -5, -6);
  scene.add(emeraldRim);

  // Subtle spatial nebula starfield + celestial brass rings
  const dustCount = 520;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 34;
    dustPos[i * 3 + 1] = (Math.random() - 0.5) * 24;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 26 - 3;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xefd59a, size: 0.065, transparent: true, opacity: 0.52 }));
  scene.add(stars);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0xc6a464, transparent: true, opacity: 0.13, wireframe: true });
  const rOuter = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.014, 8, 110), ringMat);
  rOuter.rotation.set(1.18, 0.22, 0.1);
  scene.add(rOuter);

  const galaxyGroup = new THREE.Group();
  scene.add(galaxyGroup);

  const nodeColorHex = {
    book: 0xe6c174,
    author: 0x67d4a5,
    genre: 0xc89a56,
    subject: 0x7eb8d6,
    period: 0xb7a6e0,
    tradition: 0xe59c7e
  };

  // Place nodes deterministically on celestial orbital shells around focalId
  const nodePosMap = new Map();
  const nodeMeshList = [];
  const labelEntries = [];
  const typeGroups = graphNodes.reduce((acc, n) => {
    const t = n.type || 'subject';
    acc[t] = acc[t] || [];
    acc[t].push(n);
    return acc;
  }, {});

  graphNodes.forEach((n, idx) => {
    const isFocal = n.id === opts.focalId;
    const isSelected = n.id === opts.selectedNodeId;
    let x = 0;
    let y = 0;
    let z = 0;
    if (!isFocal) {
      const siblingList = typeGroups[n.type || 'subject'] || [n];
      const sIdx = Math.max(0, siblingList.indexOf(n));
      const frac = siblingList.length > 0 ? sIdx / siblingList.length : hashString(n.id);
      const baseAngle = frac * Math.PI * 2 + hashString(`${n.id}-a`) * 0.48;
      const radius = n.type === 'book' ? 3.4 + hashString(`${n.id}-r`) * 2.2
        : n.type === 'author' ? 2.4 + hashString(`${n.id}-r`) * 1.8
        : 4.5 + hashString(`${n.id}-r`) * 2.6;
      const tiltY = (hashString(`${n.id}-y`) - 0.5) * 4.4;
      x = Math.cos(baseAngle) * radius;
      y = tiltY;
      z = Math.sin(baseAngle) * radius;
    }
    const vec = new THREE.Vector3(x, y, z);
    nodePosMap.set(n.id, vec);

    const baseR = isFocal ? 0.34 : (n.type === 'book' ? 0.22 : (n.type === 'author' ? 0.19 : 0.14));
    const col = nodeColorHex[n.type] || 0x9fc2b2;
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(baseR, 20, 16),
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: isFocal || isSelected ? 0.72 : 0.36,
        roughness: 0.28,
        metalness: 0.35
      })
    );
    orb.position.copy(vec);
    orb.userData = { nodeId: n.id, nodeType: n.type, label: n.label };
    galaxyGroup.add(orb);
    nodeMeshList.push(orb);

    if (isFocal || isSelected) {
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(baseR * 1.65, 0.018, 10, 48),
        new THREE.MeshBasicMaterial({ color: isSelected ? 0xfff0c2 : 0xd6b16a, transparent: true, opacity: 0.92 })
      );
      halo.position.copy(vec);
      halo.rotation.x = Math.PI * 0.42;
      galaxyGroup.add(halo);
    }

    // Populate clean floating label pill for key stars
    if (isFocal || isSelected || idx < 22) {
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = `universe-3d-pill type-${n.type || 'book'}${isFocal ? ' is-focal' : ''}${isSelected ? ' is-selected' : ''}`;
      badge.textContent = String(n.label || '').slice(0, 26);
      badge.setAttribute('aria-label', `Select ${n.type}: ${n.label}`);
      badge.onclick = (e) => {
        e.stopPropagation();
        if (typeof opts.onSelectNode === 'function') opts.onSelectNode(n.id);
      };
      labelOverlay.appendChild(badge);
      labelEntries.push({ el: badge, vec, orb });
    }
  });

  // Render constellation filaments separated strictly by verified vs inferred vs personal
  const edgeColors = { factual: 0xd6b16a, inferred: 0x62c49c, user: 0xff9e7d };
  ['factual', 'inferred', 'user'].forEach((cls) => {
    const sub = graphEdges.filter((e) => (e.relationClass || 'factual') === cls);
    if (!sub.length) return;
    const pts = [];
    sub.forEach((e) => {
      const p1 = nodePosMap.get(e.source);
      const p2 = nodePosMap.get(e.target);
      if (p1 && p2) {
        pts.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
      }
    });
    if (!pts.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ color: edgeColors[cls] || 0xd6b16a, transparent: true, opacity: cls === 'inferred' ? 0.34 : 0.62 })
    );
    galaxyGroup.add(lines);
  });

  let rotY = 0.25;
  let rotX = 0.16;
  let camZ = 14.5;
  let panX = 0;
  let panY = 0;
  let dragging = false;
  let panning = false;
  let movedDist = 0;
  let prevX = 0;
  let prevY = 0;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const tmpV = new THREE.Vector3();

  const onDown = (e) => {
    dragging = true;
    panning = e.shiftKey || e.button === 2;
    movedDist = 0;
    prevX = e.clientX;
    prevY = e.clientY;
    containerEl.style.cursor = 'grabbing';
  };
  const onMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - prevX;
    const dy = e.clientY - prevY;
    movedDist += Math.abs(dx) + Math.abs(dy);
    if (panning) {
      panX += dx * 0.015;
      panY -= dy * 0.015;
    } else {
      rotY += dx * 0.008;
      rotX = Math.max(-0.85, Math.min(0.85, rotX + dy * 0.006));
    }
    prevX = e.clientX;
    prevY = e.clientY;
  };
  const onUp = (e) => {
    const wasClick = dragging && movedDist < 6;
    dragging = false;
    panning = false;
    containerEl.style.cursor = 'grab';
    if (wasClick && typeof opts.onSelectNode === 'function') {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(nodeMeshList, false);
      if (hits.length && hits[0].object.userData.nodeId) {
        opts.onSelectNode(hits[0].object.userData.nodeId);
      }
    }
  };
  const onWheel = (e) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.09 : 0.91;
    camZ = Math.max(6.2, Math.min(26, camZ * factor));
  };

  let hovered = false;
  const onEnter = () => { hovered = true; };
  const onLeave = () => { hovered = false; };
  containerEl.style.cursor = 'grab';
  containerEl.addEventListener('pointerenter', onEnter);
  containerEl.addEventListener('pointerleave', onLeave);
  containerEl.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  containerEl.addEventListener('wheel', onWheel, { passive: false });

  const ro = new ResizeObserver(() => {
    const nw = Math.max(260, containerEl.clientWidth || 900);
    const nh = Math.max(300, containerEl.clientHeight || 580);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    renderer.setSize(nw, nh);
  });
  ro.observe(containerEl);

  let raf = 0;
  let stopped = false;

  function syncLabels() {
    const cw = containerEl.clientWidth || 900;
    const ch = containerEl.clientHeight || 580;
    labelEntries.forEach((entry) => {
      const { el, orb } = entry;
      orb.getWorldPosition(tmpV);
      tmpV.project(camera);
      if (tmpV.z > 1 || tmpV.z < -1) {
        if (entry.vis !== false) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          entry.vis = false;
        }
        return;
      }
      const px = Math.round((tmpV.x * 0.5 + 0.5) * cw);
      const py = Math.round((-tmpV.y * 0.5 + 0.5) * ch);
      const inBounds = px > 32 && px < cw - 32 && py > 20 && py < ch - 24;
      if (entry.vis !== inBounds) {
        el.style.opacity = inBounds ? '1' : '0';
        el.style.pointerEvents = inBounds ? 'auto' : 'none';
        entry.vis = inBounds;
      }
      if (inBounds && (entry.lx !== px || entry.ly !== py)) {
        entry.lx = px;
        entry.ly = py;
        el.style.transform = `translate3d(${px}px, ${py - 16}px, 0) translate(-50%, -100%)`;
      }
    });
  }

  function tick() {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    if (document.hidden || containerEl.offsetParent === null) return;
    if (!dragging && !hovered && !REDUCED_MOTION()) {
      rotY += 0.0009;
      stars.rotation.y += 0.0003;
      rOuter.rotation.z += 0.0005;
    } else if (hovered && !dragging) {
      rotY = galaxyGroup.rotation.y;
      rotX = galaxyGroup.rotation.x;
    }
    galaxyGroup.rotation.y += (rotY - galaxyGroup.rotation.y) * 0.12;
    galaxyGroup.rotation.x += (rotX - galaxyGroup.rotation.x) * 0.12;
    galaxyGroup.position.x += (panX - galaxyGroup.position.x) * 0.12;
    galaxyGroup.position.y += (panY - galaxyGroup.position.y) * 0.12;
    camera.position.z += (camZ - camera.position.z) * 0.14;
    renderer.render(scene, camera);
    syncLabels();
  }

  galaxyGroup.rotation.set(rotX, rotY, 0);
  renderer.render(scene, camera);
  syncLabels();
  renderer.domElement.dataset.ready = '1';
  tick();

  const handle = {
    zoom: (factor) => {
      camZ = Math.max(6.2, Math.min(26, camZ / (Number(factor) || 1)));
    },
    resetView: () => {
      rotY = 0.25;
      rotX = 0.16;
      camZ = 14.5;
      panX = 0;
      panY = 0;
    },
    dispose: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      containerEl.removeEventListener('pointerenter', onEnter);
      containerEl.removeEventListener('pointerleave', onLeave);
      containerEl.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      containerEl.removeEventListener('wheel', onWheel);
      renderer.dispose();
    }
  };
  activeHandles.set(key, handle);
  return handle;
}

/* ── 6. Interactive 3D Walnut Reading-Room Bookshelf (Personal Library) ── */
function makeSpineCanvasTexture(title, author, hueHex) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hueHex || '#163c30';
  ctx.fillRect(0, 0, 128, 512);

  // Gold raised bands near crown & tail
  ctx.fillStyle = '#d6b16a';
  ctx.fillRect(8, 28, 112, 6);
  ctx.fillRect(8, 44, 112, 4);
  ctx.fillRect(8, 464, 112, 4);
  ctx.fillRect(8, 478, 112, 6);

  ctx.save();
  ctx.translate(64, 256);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#f5ecd9';
  ctx.font = '700 22px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(title || 'Edition').slice(0, 24), 0, -4);
  ctx.fillStyle = '#d6b16a';
  ctx.font = 'italic 15px Georgia, serif';
  ctx.fillText(String(author || '').slice(0, 22), 0, 20);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

async function mountWoodenBookshelf(containerEl, books = [], opts = {}) {
  if (!containerEl) return null;
  const key = 'personal-wooden-shelf';
  disposeExisting(key);

  const renderer = createRenderer(containerEl);
  if (!renderer) return null;

  containerEl.innerHTML = '';
  renderer.domElement.className = 'helix-3d-canvas wooden-shelf-canvas';
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D wooden bookshelf with your saved editions');
  containerEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const w0 = containerEl.clientWidth || 900;
  const h0 = containerEl.clientHeight || 390;
  const camera = new THREE.PerspectiveCamera(36, w0 / h0, 0.1, 45);
  camera.position.set(0, 0.25, 7.6);

  scene.add(new THREE.AmbientLight(0xd9e8df, 1.0));
  const lampLight = new THREE.DirectionalLight(0xffdfb0, 2.35);
  lampLight.position.set(2.5, 4.5, 5.2);
  scene.add(lampLight);
  const sideEmerald = new THREE.PointLight(0x3ba87a, 9, 18);
  sideEmerald.position.set(-4.5, 1.5, 3.2);
  scene.add(sideEmerald);

  const shelfGroup = new THREE.Group();
  scene.add(shelfGroup);

  const walnutMat = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.62, metalness: 0.08 });
  const walnutDarkMat = new THREE.MeshStandardMaterial({ color: 0x22140c, roughness: 0.78, metalness: 0.05 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd6b16a, roughness: 0.28, metalness: 0.85 });

  // Back wall & walnut bookcase plank
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(8.6, 3.6, 0.18), walnutDarkMat);
  backPanel.position.set(0, 0.1, -0.75);
  shelfGroup.add(backPanel);

  const shelfPlank = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.18, 1.55), walnutMat);
  shelfPlank.position.set(0, -1.05, 0);
  shelfGroup.add(shelfPlank);

  const brassStrip = new THREE.Mesh(new THREE.BoxGeometry(8.62, 0.035, 0.04), brassMat);
  brassStrip.position.set(0, -1.02, 0.77);
  shelfGroup.add(brassStrip);

  const topArch = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.2, 1.45), walnutMat);
  topArch.position.set(0, 1.65, -0.05);
  shelfGroup.add(topArch);

  const leftStile = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.4, 1.55), walnutMat);
  leftStile.position.set(-4.2, 0.25, 0);
  const rightStile = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.4, 1.55), walnutMat);
  rightStile.position.set(4.2, 0.25, 0);
  shelfGroup.add(leftStile, rightStile);

  const clothHues = ['#163c30', '#5b1e24', '#1d3247', '#3a2b1c', '#254a36', '#4a2335', '#2a3842'];
  const displayed = books.slice(0, 12);
  const bookMeshes = [];
  const bookRecords = [];
  let selectedId = opts.selectedBookId || '';

  const startX = -((Math.max(1, displayed.length) - 1) * 0.56) / 2;
  const pageMat = new THREE.MeshStandardMaterial({ color: 0xf4ebd8, roughness: 0.85, metalness: 0.02 });

  displayed.forEach((b, idx) => {
    const h = 1.72 + ((idx * 37) % 15) * 0.018;
    const thickness = 0.26 + ((idx * 19) % 7) * 0.022;
    const depth = 1.18;
    const x = startX + idx * 0.56;
    const cloth = clothHues[idx % clothHues.length];
    const spineTex = makeSpineCanvasTexture(b.title, b.author, cloth);
    const engravedTex = makeEngravedCoverTexture(b.title, b.author, '#d6b16a');
    const spineMat = new THREE.MeshStandardMaterial({ map: spineTex, roughness: 0.45, metalness: 0.08 });
    const coverMat = new THREE.MeshStandardMaterial({ map: engravedTex, color: 0xffffff, roughness: 0.42, metalness: 0.1 });

    const bGroup = new THREE.Group();
    const volGeo = new THREE.BoxGeometry(thickness, h, depth);
    // Box faces: +X right cover, -X left cover, +Y top pages, -Y bottom, +Z spine facing outward, -Z fore-edge pages
    const volMesh = new THREE.Mesh(volGeo, [coverMat, coverMat, pageMat, coverMat, spineMat, pageMat]);
    volMesh.userData = { bookId: b.id };
    bGroup.add(volMesh);
    bookMeshes.push(volMesh);

    const baseY = -0.95 + h / 2;
    bGroup.position.set(x, baseY, -0.05);
    bGroup.userData = {
      bookId: b.id,
      baseX: x,
      baseY,
      baseZ: -0.05,
      volMesh,
      coverMat
    };
    shelfGroup.add(bGroup);
    bookRecords.push(bGroup);

    // Load genuine cover artwork asynchronously onto front cover (+X / -X faces)
    if (b.coverUrl) {
      tryLoadCoverTexture(b.coverUrl, b.title, b.author).then((tex) => {
        if (tex && coverMat) {
          coverMat.color.setHex(0xffffff);
          coverMat.map = tex;
          coverMat.needsUpdate = true;
        }
      }).catch(() => {});
    }
  });

  let dragX = 0;
  let dragging = false;
  let movedDist = 0;
  let prevX = 0;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  const onDown = (e) => {
    dragging = true;
    movedDist = 0;
    prevX = e.clientX;
    containerEl.style.cursor = 'grabbing';
  };
  const onMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - prevX;
    movedDist += Math.abs(dx);
    dragX = Math.max(-0.28, Math.min(0.28, dragX + dx * 0.003));
    prevX = e.clientX;
  };
  const onUp = (e) => {
    const wasClick = dragging && movedDist < 6;
    dragging = false;
    containerEl.style.cursor = 'pointer';
    if (wasClick) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(bookMeshes, false);
      if (hits.length && hits[0].object.userData.bookId) {
        const picked = hits[0].object.userData.bookId;
        selectedId = selectedId === picked ? '' : picked;
        if (typeof opts.onSelectBook === 'function') opts.onSelectBook(selectedId);
      }
    }
  };

  containerEl.style.cursor = 'pointer';
  containerEl.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);

  const ro = new ResizeObserver(() => {
    const nw = Math.max(260, containerEl.clientWidth || 900);
    const nh = Math.max(260, containerEl.clientHeight || 390);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    renderer.setSize(nw, nh);
  });
  ro.observe(containerEl);

  let raf = 0;
  let stopped = false;
  function tick() {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    if (document.hidden || containerEl.offsetParent === null) return;
    shelfGroup.rotation.y += (dragX - shelfGroup.rotation.y) * 0.1;

    bookRecords.forEach((bg) => {
      const isSel = bg.userData.bookId === selectedId;
      const targetZ = isSel ? 0.78 : bg.userData.baseZ;
      const targetY = isSel ? bg.userData.baseY + 0.12 : bg.userData.baseY;
      const targetRotY = isSel ? -0.95 : 0;
      bg.position.z += (targetZ - bg.position.z) * 0.14;
      bg.position.y += (targetY - bg.position.y) * 0.14;
      bg.rotation.y += (targetRotY - bg.rotation.y) * 0.14;
    });
    renderer.render(scene, camera);
  }

  renderer.render(scene, camera);
  renderer.domElement.dataset.ready = '1';
  tick();

  const handle = {
    selectBook: (id) => {
      selectedId = id || '';
    },
    dispose: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      containerEl.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      renderer.dispose();
    }
  };
  activeHandles.set(key, handle);
  return handle;
}

window.Helix3D = {
  mountBookShowcase,
  mountPassportGlobe,
  mountUniverseBackdrop,
  mountUniverseGalaxy,
  mountWoodenBookshelf,
  dispose: disposeExisting
};
window.dispatchEvent(new CustomEvent('helix-3d-ready'));
