#!/usr/bin/env node
/* ==========================================================================
   Helix Reader — 3D GLB & Editorial Visual Asset Generator
   Generates genuine glTF 2.0 (.glb) 3D models, PBR textures, and atmospheric
   scene illustrations directly into src/assets/ using headless Chromium + Three.js.
   ========================================================================== */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg'
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      if (urlPath === '/asset-builder.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><body><script type="module">window.__READY = true;</script></body></html>');
        return;
      }
      if (urlPath === '/three/three.module.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        fs.createReadStream(path.join(REPO_ROOT, 'src/vendor/three/three.module.js')).pipe(res);
        return;
      }
      if (urlPath === '/three/three.core.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        fs.createReadStream(path.join(REPO_ROOT, 'src/vendor/three/three.core.js')).pipe(res);
        return;
      }
      if (urlPath === '/three/GLTFExporter.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        const patched = fs.readFileSync(path.join(REPO_ROOT, 'node_modules/three/examples/jsm/exporters/GLTFExporter.js'), 'utf8')
          .replace(/from 'three'/g, "from './three.module.js'");
        res.end(patched);
        return;
      }
      const fp = path.join(REPO_ROOT, urlPath.replace(/^\/+/, ''));
      if (fp.startsWith(REPO_ROOT) && fs.existsSync(fp) && !fs.statSync(fp).isDirectory()) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
        fs.createReadStream(fp).pipe(res);
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function run() {
  const { server, port } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/asset-builder.html`, { waitUntil: 'load' });

    const out = await page.evaluate(async () => {
      const THREE = await import('/three/three.module.js');
      const { GLTFExporter } = await import('/three/GLTFExporter.js');

      function makeEarthTexture() {
        const c = document.createElement('canvas');
        c.width = 1024;
        c.height = 512;
        const ctx = c.getContext('2d');

        // Deep nocturnal emerald ocean
        const bg = ctx.createLinearGradient(0, 0, 0, 512);
        bg.addColorStop(0, '#091c16');
        bg.addColorStop(0.5, '#0d261e');
        bg.addColorStop(1, '#081813');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 1024, 512);

        // Latitude / longitude antique brass graticule
        ctx.strokeStyle = 'rgba(198, 164, 100, 0.22)';
        ctx.lineWidth = 1;
        for (let x = 0; x <= 1024; x += 64) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
        }
        for (let y = 0; y <= 512; y += 64) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1024, y); ctx.stroke();
        }
        // Equator + Tropics
        ctx.strokeStyle = 'rgba(218, 185, 118, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(0, 256); ctx.lineTo(1024, 256); ctx.stroke();

        // Stylized antique parchment continent polygons (lon/lat -> equirectangular)
        const lonX = (lon) => ((lon + 180) / 360) * 1024;
        const latY = (lat) => ((90 - lat) / 180) * 512;
        const landmasses = [
          // North America
          [[-168, 66], [-135, 70], [-95, 72], [-75, 62], [-56, 52], [-66, 44], [-80, 30], [-82, 24], [-97, 25], [-92, 17], [-83, 10], [-78, 8], [-86, 13], [-105, 20], [-115, 32], [-125, 48], [-150, 60]],
          // Greenland
          [[-55, 60], [-42, 60], [-18, 72], [-22, 82], [-52, 82], [-68, 76]],
          // South America
          [[-80, 10], [-62, 11], [-48, 0], [-35, -6], [-39, -18], [-52, -33], [-66, -48], [-71, -55], [-75, -44], [-72, -28], [-77, -12], [-81, -4]],
          // Europe
          [[-10, 36], [-9, 43], [-4, 48], [2, 51], [8, 56], [5, 61], [18, 70], [32, 70], [50, 68], [58, 52], [44, 43], [30, 41], [23, 37], [15, 38], [8, 44], [2, 42]],
          // UK & Ireland
          [[-10, 52], [-6, 55], [-5, 58], [1, 53], [-5, 50]],
          // Africa
          [[-17, 15], [-12, 28], [-5, 36], [10, 37], [25, 32], [33, 31], [43, 12], [51, 12], [41, -2], [40, -16], [33, -27], [20, -35], [15, -26], [12, -12], [9, 4], [2, 6], [-8, 4]],
          // Madagascar
          [[44, -25], [49, -12], [50, -18], [47, -25]],
          // Asia
          [[35, 36], [48, 30], [58, 25], [68, 23], [77, 8], [86, 21], [96, 16], [104, 2], [110, 18], [121, 24], [122, 37], [129, 41], [142, 54], [160, 62], [178, 66], [140, 73], [105, 76], [70, 72], [58, 60], [50, 44], [38, 40]],
          // Japan
          [[130, 32], [136, 35], [141, 41], [145, 44], [139, 36], [133, 33]],
          // Australia
          [[114, -22], [128, -14], [142, -11], [153, -26], [149, -37], [136, -35], [122, -34], [114, -28]],
          // NZ
          [[167, -46], [174, -41], [178, -37], [172, -43]]
        ];

        ctx.fillStyle = '#c8aa70';
        ctx.strokeStyle = '#f0d79c';
        ctx.lineWidth = 1.6;
        for (const poly of landmasses) {
          ctx.beginPath();
          poly.forEach(([lon, lat], idx) => {
            const x = lonX(lon), y = latY(lat);
            if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          });
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        return c.toDataURL('image/png');
      }

      function makeMoroccoTexture() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#123328';
        ctx.fillRect(0, 0, 512, 512);
        // Subtle leather grain + gold tooling border
        for (let i = 0; i < 4500; i++) {
          const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
          const y = (Math.sin(i * 78.233) * 19341.123) % 1;
          ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.07)';
          ctx.fillRect(Math.abs(x) * 512, Math.abs(y) * 512, 2, 2);
        }
        ctx.strokeStyle = '#c9a664';
        ctx.lineWidth = 5;
        ctx.strokeRect(22, 22, 468, 468);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(34, 34, 444, 444);
        return c.toDataURL('image/png');
      }

      function makeVellumTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#f6efe0';
        ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 2000; i++) {
          const x = Math.abs(Math.sin(i * 45.164)) * 256;
          const y = Math.abs(Math.cos(i * 91.7)) * 256;
          ctx.fillStyle = i % 2 ? 'rgba(130, 108, 72, 0.035)' : 'rgba(255, 255, 255, 0.04)';
          ctx.fillRect(x, y, 2, 1);
        }
        return c.toDataURL('image/png');
      }

      function makeSceneArtwork(kind) {
        const c = document.createElement('canvas');
        c.width = 1600;
        c.height = 800;
        const ctx = c.getContext('2d');
        if (kind === 'library') {
          const bg = ctx.createRadialGradient(800, 120, 60, 800, 420, 980);
          bg.addColorStop(0, '#1e4234');
          bg.addColorStop(0.45, '#0f251d');
          bg.addColorStop(1, '#07110d');
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, 1600, 800);

          const shelfCols = 6;
          const colW = 1600 / shelfCols;
          for (let col = 0; col < shelfCols; col++) {
            const x0 = col * colW;
            ctx.fillStyle = '#0c1c16';
            ctx.fillRect(x0 + 18, 40, colW - 36, 720);
            ctx.strokeStyle = 'rgba(198, 164, 100, 0.22)';
            ctx.lineWidth = 2;
            ctx.strokeRect(x0 + 18, 40, colW - 36, 720);

            const cone = ctx.createRadialGradient(x0 + colW / 2, 55, 10, x0 + colW / 2, 260, 260);
            cone.addColorStop(0, 'rgba(232, 192, 114, 0.28)');
            cone.addColorStop(1, 'rgba(232, 192, 114, 0)');
            ctx.fillStyle = cone;
            ctx.fillRect(x0, 30, colW, 440);

            for (let row = 0; row < 5; row++) {
              const yBase = 175 + row * 124;
              let bx = x0 + 28;
              let idx = 0;
              while (bx < x0 + colW - 44) {
                const bw = 12 + ((col * 7 + row * 11 + idx * 5) % 14);
                const bh = 74 + ((col * 3 + row * 5 + idx * 9) % 28);
                const palette = ['#173d30', '#4f1e1e', '#1c2b3d', '#3e331f', '#214536', '#2c221b'];
                ctx.fillStyle = palette[(col + row + idx) % palette.length];
                ctx.fillRect(bx, yBase - bh, bw, bh);
                ctx.fillStyle = 'rgba(198, 164, 100, 0.42)';
                ctx.fillRect(bx + 2, yBase - bh + 12, bw - 4, 2);
                ctx.fillRect(bx + 2, yBase - 16, bw - 4, 1.5);
                bx += bw + 2;
                idx++;
              }
              ctx.fillStyle = '#241a14';
              ctx.fillRect(x0 + 18, yBase, colW - 36, 8);
              ctx.fillStyle = 'rgba(198, 164, 100, 0.32)';
              ctx.fillRect(x0 + 18, yBase, colW - 36, 1.5);
            }
          }
          const vig = ctx.createLinearGradient(0, 0, 0, 800);
          vig.addColorStop(0, 'rgba(7, 17, 13, 0.35)');
          vig.addColorStop(0.5, 'rgba(7, 17, 13, 0.12)');
          vig.addColorStop(1, 'rgba(7, 17, 13, 0.85)');
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, 1600, 800);
          return c.toDataURL('image/jpeg', 0.88);
        }

        // True WebGL 3D Lit Exhibition Scene for discover-atelier.jpg
        const w = 1600, h = 800;
        const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
        renderer.setSize(w, h);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;

        const sc = new THREE.Scene();
        sc.background = new THREE.Color(0x071510);
        sc.fog = new THREE.FogExp2(0x071510, 0.085);

        const cam = new THREE.PerspectiveCamera(42, w / h, 0.1, 80);
        cam.position.set(0, 1.8, 8.2);
        cam.lookAt(0, 0.5, 0);

        sc.add(new THREE.AmbientLight(0x1f4939, 1.1));
        const keySpot = new THREE.SpotLight(0xffcf86, 48, 25, 0.55, 0.7, 1.3);
        keySpot.position.set(2.5, 6.5, 4.5);
        sc.add(keySpot);
        const rimLight = new THREE.PointLight(0x3a8c6c, 18, 18);
        rimLight.position.set(-4.5, 3.2, -2);
        sc.add(rimLight);
        const warmGlow = new THREE.PointLight(0xd9a857, 14, 12);
        warmGlow.position.set(0, 1.8, 1.5);
        sc.add(warmGlow);

        const floor = new THREE.Mesh(
          new THREE.PlaneGeometry(36, 26),
          new THREE.MeshStandardMaterial({ color: 0x091a14, roughness: 0.35, metalness: 0.25 })
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = -1.6;
        sc.add(floor);

        const pedMat = new THREE.MeshStandardMaterial({ color: 0x0f271e, roughness: 0.48, metalness: 0.15 });
        const goldMat = new THREE.MeshStandardMaterial({ color: 0xd0ac68, roughness: 0.24, metalness: 0.88 });
        const clothMat = new THREE.MeshStandardMaterial({ color: 0x1a4736, roughness: 0.6, metalness: 0.08 });
        const parchmentMat = new THREE.MeshStandardMaterial({ color: 0xf0e5ce, roughness: 0.88 });

        [-3.1, 0, 3.1].forEach((px, idx) => {
          const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.84, 2.2, 28), pedMat);
          ped.position.set(px, -0.5, idx === 1 ? 0.6 : -0.6);
          sc.add(ped);
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.06, 28), goldMat);
          cap.position.set(px, 0.62, idx === 1 ? 0.6 : -0.6);
          sc.add(cap);

          const book = new THREE.Group();
          const bCover = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.24, 0.16), clothMat);
          const bPages = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.18, 0.12), parchmentMat);
          book.add(bCover, bPages);
          book.position.set(px, idx === 1 ? 1.55 : 1.28, idx === 1 ? 0.6 : -0.6);
          book.rotation.set(-0.32, (idx - 1) * 0.45, (idx - 1) * 0.12);
          sc.add(book);
        });

        [1.9, 2.45, 3.1].forEach((r, idx) => {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 16, 96), goldMat);
          ring.position.set(0, 1.35, -0.4);
          ring.rotation.set(0.45 + idx * 0.35, idx * 0.52, -0.25);
          sc.add(ring);
        });

        renderer.render(sc, cam);
        const url = renderer.domElement.toDataURL('image/jpeg', 0.9);
        renderer.dispose();
        return url;
      }

      async function exportBinary(scene) {
        const exp = new GLTFExporter();
        return new Promise((resolve, reject) => {
          exp.parse(
            scene,
            (buf) => {
              const bytes = new Uint8Array(buf);
              let bin = '';
              for (let i = 0; i < bytes.length; i += 8192) {
                bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
              }
              resolve(btoa(bin));
            },
            reject,
            { binary: true }
          );
        });
      }

      // 1. Build helix_tome.glb (Hardcover bound volume)
      const tomeGroup = new THREE.Group();
      tomeGroup.name = 'HelixTomeRoot';
      const coverMat = new THREE.MeshStandardMaterial({ color: 0x153a2d, roughness: 0.58, metalness: 0.12 });
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a664, roughness: 0.26, metalness: 0.86 });
      const paperMat = new THREE.MeshStandardMaterial({ color: 0xf1e6cf, roughness: 0.9, metalness: 0.0 });
      const ribbonMat = new THREE.MeshStandardMaterial({ color: 0x8d2b2b, roughness: 0.75, metalness: 0.05 });

      const backCover = new THREE.Mesh(new THREE.BoxGeometry(1.52, 2.24, 0.045), coverMat);
      backCover.position.set(0, 0, -0.175);
      tomeGroup.add(backCover);

      const frontCover = new THREE.Mesh(new THREE.BoxGeometry(1.52, 2.24, 0.045), coverMat);
      frontCover.name = 'FrontBoard';
      frontCover.position.set(0, 0, 0.175);
      tomeGroup.add(frontCover);

      const artworkPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(1.32, 2.02),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.08 })
      );
      artworkPlane.name = 'FrontCoverArt';
      artworkPlane.position.set(0.02, 0, 0.201);
      tomeGroup.add(artworkPlane);

      const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.198, 0.198, 2.24, 24, 1, false, Math.PI, Math.PI), coverMat);
      spine.name = 'SpineMesh';
      spine.rotation.y = Math.PI * 0.5;
      spine.position.set(-0.75, 0, 0);
      tomeGroup.add(spine);

      // Raised gold spine bands
      [-0.86, -0.44, 0, 0.44, 0.86].forEach((y) => {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.206, 0.206, 0.036, 20, 1, false, Math.PI, Math.PI), brassMat);
        band.rotation.y = Math.PI * 0.5;
        band.position.set(-0.75, y, 0);
        tomeGroup.add(band);
      });

      const pageBlock = new THREE.Mesh(new THREE.BoxGeometry(1.44, 2.15, 0.305), paperMat);
      pageBlock.name = 'PageBlock';
      pageBlock.position.set(0.02, 0, 0);
      tomeGroup.add(pageBlock);

      // Brass corner guards on front edges
      for (const ySign of [-1, 1]) {
        const corner = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.056), brassMat);
        corner.position.set(0.69, ySign * 1.05, 0.175);
        tomeGroup.add(corner);
      }

      const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.42, 0.012), ribbonMat);
      ribbon.position.set(0.18, -1.24, 0.02);
      ribbon.rotation.z = 0.08;
      tomeGroup.add(ribbon);

      const tomeGlbBase64 = await exportBinary(tomeGroup);

      // 2. Build celestial_globe.glb (3D Earth + Brass Armillary Rings + Walnut Base)
      const globeGroup = new THREE.Group();
      globeGroup.name = 'HelixGlobeRoot';
      const darkEarthMat = new THREE.MeshStandardMaterial({ color: 0x164434, roughness: 0.48, metalness: 0.15 });
      const walnutMat = new THREE.MeshStandardMaterial({ color: 0x261a12, roughness: 0.55, metalness: 0.08 });

      const sphere = new THREE.Mesh(new THREE.SphereGeometry(1.0, 48, 32), darkEarthMat);
      sphere.name = 'EarthSphere';
      sphere.rotation.z = 0.22;
      globeGroup.add(sphere);

      const meridianRing = new THREE.Mesh(new THREE.TorusGeometry(1.13, 0.024, 16, 72), brassMat);
      meridianRing.name = 'MeridianRing';
      globeGroup.add(meridianRing);

      const eqRing = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.016, 12, 72), brassMat);
      eqRing.name = 'EquatorialRing';
      eqRing.rotation.x = Math.PI * 0.42;
      eqRing.rotation.y = 0.28;
      globeGroup.add(eqRing);

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.52, 20), brassMat);
      stem.position.set(0, -1.28, 0);
      globeGroup.add(stem);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.64, 0.16, 32), walnutMat);
      base.position.set(0, -1.56, 0);
      globeGroup.add(base);

      const globeGlbBase64 = await exportBinary(globeGroup);

      return {
        tomeGlbBase64,
        globeGlbBase64,
        earthTexUrl: makeEarthTexture(),
        moroccoTexUrl: makeMoroccoTexture(),
        vellumTexUrl: makeVellumTexture(),
        librarySceneUrl: makeSceneArtwork('library'),
        discoverSceneUrl: makeSceneArtwork('discover')
      };
    });

    fs.writeFileSync(path.join(REPO_ROOT, 'src/assets/models/helix_tome.glb'), Buffer.from(out.tomeGlbBase64, 'base64'));
    fs.writeFileSync(path.join(REPO_ROOT, 'src/assets/models/celestial_globe.glb'), Buffer.from(out.globeGlbBase64, 'base64'));

    const writeDataUrl = (url, rel) => {
      const b64 = url.split(',')[1];
      fs.writeFileSync(path.join(REPO_ROOT, rel), Buffer.from(b64, 'base64'));
    };
    writeDataUrl(out.earthTexUrl, 'src/assets/textures/earth-emerald-atlas.png');
    writeDataUrl(out.moroccoTexUrl, 'src/assets/textures/emerald-morocco.png');
    writeDataUrl(out.vellumTexUrl, 'src/assets/textures/vellum-grain.png');
    writeDataUrl(out.librarySceneUrl, 'src/assets/images/library-reading-room.jpg');
    writeDataUrl(out.discoverSceneUrl, 'src/assets/images/discover-atelier.jpg');

    console.log(JSON.stringify({
      tomeBytes: fs.statSync(path.join(REPO_ROOT, 'src/assets/models/helix_tome.glb')).size,
      globeBytes: fs.statSync(path.join(REPO_ROOT, 'src/assets/models/celestial_globe.glb')).size,
      assetsCreated: 7
    }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
