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

window.Helix3D = {
  mountBookShowcase,
  mountPassportGlobe,
  mountUniverseBackdrop,
  dispose: disposeExisting
};
window.dispatchEvent(new CustomEvent('helix-3d-ready'));
