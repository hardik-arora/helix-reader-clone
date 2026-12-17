import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const geo = JSON.parse(fs.readFileSync('/tmp/ne_110m_land.geojson', 'utf8'));
const rings = [];

for (const feat of geo.features || []) {
  const geom = feat.geometry;
  if (!geom) continue;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
  for (const poly of polys) {
    if (!poly || !poly[0] || poly[0].length < 4) continue;
    // Skip tiny islets under 4 pts for crisp lightweight SVG, keep all on texture
    rings.push(poly[0]);
  }
}

// Build compact simplified SVG path string in viewBox 960 x 440
const pathParts = [];
for (const ring of rings) {
  let d = '';
  let kept = 0;
  for (let i = 0; i < ring.length; i++) {
    // Subsample dense vertices cleanly (every 2nd point except endpoints)
    if (i > 0 && i < ring.length - 1 && ring.length > 18 && i % 2 === 1) continue;
    const [lon, lat] = ring[i];
    const x = ((lon + 180) / 360 * 960).toFixed(1);
    const y = ((90 - lat) / 180 * 440).toFixed(1);
    d += (kept === 0 ? `M${x},${y}` : `L${x},${y}`);
    kept++;
  }
  if (kept >= 4) pathParts.push(`${d}Z`);
}

fs.writeFileSync('data/world_land_paths.json', JSON.stringify({ d: pathParts.join('') }));
console.log('Wrote data/world_land_paths.json polygons:', pathParts.length, 'bytes:', fs.statSync('data/world_land_paths.json').size);

// Render 2048x1024 engraved emerald & brass Earth texture using Chromium 2D Canvas
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2048, height: 1024 } });
const b64 = await page.evaluate((allRings) => {
  const W = 2048;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // Deep ocean gradient (midnight forest -> emerald abyss)
  const og = ctx.createLinearGradient(0, 0, 0, H);
  og.addColorStop(0, '#071c14');
  og.addColorStop(0.5, '#092319');
  og.addColorStop(1, '#05150f');
  ctx.fillStyle = og;
  ctx.fillRect(0, 0, W, H);

  // Subtle lat/lon cartographic graticule every 15 degrees
  ctx.strokeStyle = 'rgba(214, 177, 106, 0.14)';
  ctx.lineWidth = 1;
  for (let lon = -165; lon <= 165; lon += 15) {
    const x = ((lon + 180) / 360) * W;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const y = ((90 - lat) / 180) * H;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Equator gold rule
  ctx.strokeStyle = 'rgba(214, 177, 106, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, H / 2);
  ctx.lineTo(W, H / 2);
  ctx.stroke();

  // Warm parchment-gold Natural Earth landmasses with carved coastlines
  const lg = ctx.createLinearGradient(0, 0, W, H);
  lg.addColorStop(0, '#9e814d');
  lg.addColorStop(0.5, '#8a6f42');
  lg.addColorStop(1, '#a98952');

  ctx.fillStyle = lg;
  ctx.strokeStyle = '#e5c989';
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';

  for (const ring of allRings) {
    ctx.beginPath();
    ring.forEach(([lon, lat], idx) => {
      const x = ((lon + 180) / 360) * W;
      const y = ((90 - lat) / 180) * H;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  return c.toDataURL('image/png').split(',')[1];
}, rings);

await browser.close();
fs.writeFileSync('src/assets/textures/earth-emerald-atlas.png', Buffer.from(b64, 'base64'));
console.log('Saved src/assets/textures/earth-emerald-atlas.png bytes:', fs.statSync('src/assets/textures/earth-emerald-atlas.png').size);
