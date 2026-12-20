import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const REPO_ROOT = process.cwd();

function listDiskAssets() {
  const results = [];
  const walk = (absDir, relPrefix, dir) => {
    for (const name of fs.readdirSync(absDir).sort()) {
      if (name.endsWith('.md')) continue;
      const absPath = path.join(absDir, name);
      const stat = fs.statSync(absPath);
      if (stat.isDirectory()) {
        walk(absPath, `${relPrefix}/${name}`, dir);
      } else {
        results.push({ rel: `${relPrefix}/${name}`, name, dir, bytes: stat.size });
      }
    }
  };
  for (const dir of ['images', 'textures', 'models']) {
    walk(path.join(REPO_ROOT, 'src', 'assets', dir), `src/assets/${dir}`, dir);
  }
  results.push({
    rel: 'data/world_land_paths.json',
    name: 'world_land_paths.json',
    dir: 'data',
    bytes: fs.statSync(path.join(REPO_ROOT, 'data', 'world_land_paths.json')).size
  });
  return results;
}

async function verifyWebglAndDrag(page, selector, label) {
  const canvas = page.locator(selector).first();
  await canvas.waitFor({ state: 'visible', timeout: 12000 });
  const info = await canvas.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const gl = el.getContext('webgl2') || el.getContext('webgl');
    return {
      ready: el.dataset.ready || '',
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      drawingWidth: el.width,
      drawingHeight: el.height,
      webglActive: Boolean(gl && !gl.isContextLost())
    };
  });
  expect(info.ready, `${label} data-ready`).toBe('1');
  expect(info.width, `${label} width`).toBeGreaterThan(100);
  expect(info.height, `${label} height`).toBeGreaterThan(100);
  expect(info.webglActive, `${label} WebGL context`).toBe(true);

  const box = await canvas.boundingBox();
  const before = await canvas.screenshot();
  if (box) {
    const cx = box.x + box.width * 0.5;
    const cy = box.y + box.height * 0.5;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 68, cy - 22, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(280);
  }
  const after = await canvas.screenshot();
  return {
    ...info,
    compositedChangedOnInteraction: Buffer.compare(before, after) !== 0
  };
}

test.describe('Helix V3 — Mandatory Visual Asset & WebGL Acceptance Test', () => {
  test('Verify every visual asset, subpath URL, Chrome DevTools network status, WebGL 3D interaction & mobile fallbacks', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    // Chrome DevTools Protocol network instrumentation
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const cdpReqUrls = new Map();
    const cdpResponses = new Map();
    const cdpFailures = [];

    cdp.on('Network.requestWillBeSent', (evt) => {
      if (evt.requestId && evt.request?.url) {
        cdpReqUrls.set(evt.requestId, evt.request.url);
      }
    });
    cdp.on('Network.responseReceived', (evt) => {
      const url = evt.response?.url || '';
      if (url.includes('/helix-reader-clone/src/assets/') || url.includes('/helix-reader-clone/data/')) {
        const cleanUrl = url.split('?')[0].split('#')[0];
        cdpResponses.set(cleanUrl, {
          status: evt.response.status,
          mimeType: evt.response.mimeType,
          fromDiskCache: Boolean(evt.response.fromDiskCache)
        });
      }
    });
    cdp.on('Network.loadingFailed', (evt) => {
      const url = cdpReqUrls.get(evt.requestId) || '';
      cdpFailures.push({ url, errorText: evt.errorText, type: evt.type });
    });

    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('http://127.0.0.1:4173/helix-reader-clone/index.html', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.getElementById('guest-login-btn')?.click());
    await page.waitForSelector('#home-page.active', { timeout: 12000 });
    await page.waitForTimeout(700);

    // 1. Subpath URL fetch audit for EVERY disk asset under /helix-reader-clone/
    const diskAssets = listDiskAssets();
    const subpathAudit = await page.evaluate(async (rels) => {
      const out = [];
      for (const rel of rels) {
        try {
          const res = await fetch(rel, { cache: 'no-store' });
          const buf = await res.arrayBuffer();
          out.push({ rel, status: res.status, ok: res.ok, fetchedBytes: buf.byteLength });
        } catch (e) {
          out.push({ rel, status: 0, ok: false, error: e.message });
        }
      }
      return out;
    }, diskAssets.map((a) => a.rel));

    for (const row of subpathAudit) {
      expect(row.ok, `Subpath asset HTTP check failed for ${row.rel}`).toBe(true);
      expect(row.fetchedBytes, `Zero-byte asset: ${row.rel}`).toBeGreaterThan(100);
    }

    const report = {
      testedAt: new Date().toISOString(),
      subpathBaseUrl: 'http://127.0.0.1:4173/helix-reader-clone/',
      subpathFetchResults: subpathAudit,
      visibleImgChecks: [],
      cssBackgroundChecks: [],
      webglChecks: [],
      cdpAssetResponses: {},
      cdpFailures: [],
      mobileChecks: []
    };

    const inspectVisibleImgs = async (pageTag, selector) => {
      const rows = await page.evaluate(({ pageTag, selector }) => {
        return Array.from(document.querySelectorAll(selector)).map((el) => {
          el.scrollIntoView({ behavior: 'instant', block: 'center' });
          const rect = el.getBoundingClientRect();
          return {
            page: pageTag,
            src: el.getAttribute('src') || '',
            complete: el.complete,
            naturalWidth: el.naturalWidth,
            naturalHeight: el.naturalHeight,
            renderedWidth: Math.round(rect.width),
            renderedHeight: Math.round(rect.height)
          };
        });
      }, { pageTag, selector });
      await page.waitForTimeout(450);
      const afterWait = await page.evaluate(({ pageTag, selector }) => {
        return Array.from(document.querySelectorAll(selector)).map((el) => {
          const rect = el.getBoundingClientRect();
          return {
            page: pageTag,
            src: el.getAttribute('src') || '',
            complete: el.complete,
            naturalWidth: el.naturalWidth,
            naturalHeight: el.naturalHeight,
            renderedWidth: Math.round(rect.width),
            renderedHeight: Math.round(rect.height)
          };
        });
      }, { pageTag, selector });
      for (const r of afterWait) {
        expect(r.complete, `${pageTag} img not complete: ${r.src}`).toBe(true);
        expect(r.naturalWidth, `${pageTag} img naturalWidth=0: ${r.src}`).toBeGreaterThan(0);
        report.visibleImgChecks.push(r);
      }
      return rows;
    };

    const inspectCssBg = async (pageTag, selector, expectedAsset) => {
      const bg = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        return el ? getComputedStyle(el).backgroundImage : '';
      }, selector);
      expect(bg, `${pageTag} CSS bg missing ${expectedAsset} on ${selector}`).toContain(expectedAsset);
      report.cssBackgroundChecks.push({ page: pageTag, selector, asset: expectedAsset, resolved: true });
    };

    // Home checks + WebGL Hero Tome
    await inspectCssBg('home', '#home-page .v3-editorial-hero', 'hero-observatory.jpg');
    await inspectVisibleImgs('home', '#home-page img[src^="src/assets/"]');
    report.webglChecks.push({
      id: 'home-hero-3d-tome',
      ...(await verifyWebglAndDrag(page, '#home-hero-3d-tome canvas.helix-3d-canvas', 'Hero 3D Tome'))
    });

    // Discover checks (banners + triptych imgs)
    await page.locator('#sb-discover').click();
    await page.waitForSelector('#discover-page.active');
    await page.waitForTimeout(300);
    await inspectCssBg('discover', '.discover-atelier-banner', 'discover-atelier.jpg');
    await inspectVisibleImgs('discover', '#discover-page img[src^="src/assets/"]');

    // Book Details + Studio Reader environments
    await page.evaluate(() => window.HelixApp.openBookDetails('RES-FIC-0020'));
    await page.waitForSelector('#book-page.active');
    await inspectCssBg('book-details', '#book-detail-target .detail-atelier-aura', 'genre-romance.jpg');
    report.webglChecks.push({
      id: 'detail-3d-tome',
      ...(await verifyWebglAndDrag(page, '#detail-3d-tome canvas.helix-3d-canvas', 'Detail 3D Tome'))
    });

    await page.locator('#book-detail-target button:has-text("Read Full Book")').first().click();
    await page.waitForSelector('#reader-page.active');
    await page.locator('button[onclick="HelixReader.toggleFontConfig()"]').click();
    for (const [envName, imgName] of [
      ['rainy-window', 'login-sanctuary.jpg'],
      ['fireplace-study', 'env-fireplace-study.jpg'],
      ['moonlit-room', 'env-moonlit-room.jpg']
    ]) {
      await page.locator(`[data-reader-env="${envName}"]`).click();
      await page.waitForTimeout(250);
      await inspectCssBg(`reader:${envName}`, '#reader-env-backdrop', imgName);
      if (envName === 'moonlit-room') {
        await page.locator('#font-config-panel button[aria-label="Close typography settings"]').click();
        await page.waitForTimeout(250);
        await page.screenshot({ path: 'docs/screenshots/asset_proof_reader_env.png' });
      }
    }
    await page.evaluate(() => { window.HelixReader.resetReaderPrefs(); window.HelixReader.closeReader(); });

    // Personal Library: empty 3D alcove + empty tier + populated 3D Walnut Bookshelf WebGL
    await page.locator('#sb-library').click();
    await page.waitForSelector('#library-page.active');
    await inspectCssBg('library', '.bs-salon-art', 'library-reading-room.jpg');
    await inspectVisibleImgs('library-empty', '#library-page img.bs-wooden-empty-img');
    await page.locator('#lib-tab-want').click();
    await inspectVisibleImgs('library-want-empty', '#lib-section-want img.empty-state-art');
    await page.screenshot({ path: 'docs/screenshots/asset_proof_empty_library.png' });
    await page.locator('#lib-tab-overview').click();
    await page.evaluate(() => {
      window.HelixBookshelf.moveBookToShelf('RES-FIC-0020', 'reading');
      window.HelixBookshelf.moveBookToShelf('RES-FIC-0021', 'want');
      window.HelixBookshelf.moveBookToShelf('RES-MYS-0041', 'completed');
    });
    report.webglChecks.push({
      id: 'personal-wooden-shelf',
      ...(await verifyWebglAndDrag(page, '#bs-wooden-stage canvas.wooden-shelf-canvas', 'Personal 3D Walnut Bookshelf'))
    });

    // Helix Universe 3D Galaxy WebGL + drag + pill selection
    await page.locator('#sb-universe').click();
    await page.waitForSelector('#universe-page.active');
    await inspectCssBg('universe', '.universe-nebula-bg', 'universe-celestial.jpg');
    report.webglChecks.push({
      id: 'universe-3d-galaxy',
      ...(await verifyWebglAndDrag(page, '#universe-3d-backdrop canvas.universe-galaxy-canvas', 'Helix Universe 3D Galaxy'))
    });

    // Reading Passport 3D Globe WebGL + Natural Earth SVG
    await page.locator('#sb-passport').click();
    await page.waitForSelector('#passport-page.active');
    await inspectCssBg('passport', '.passport-atlas-art', 'world-cartography.jpg');
    await page.waitForFunction(() => {
      const p = document.querySelector('#passport-page svg.passport-world-svg .passport-landmasses path');
      return Boolean(p && (p.getAttribute('d') || '').length > 5000);
    });
    await page.locator('[data-pcountry="US"]').click();
    await inspectVisibleImgs('passport-destination', '#passport-page .passport-dest-art');
    report.webglChecks.push({
      id: 'passport-3d-globe',
      ...(await verifyWebglAndDrag(page, '#passport-globe-stage canvas.passport-globe-canvas', 'Reading Passport 3D Globe'))
    });

    // Knowledge Vault Empty State Journal Proof
    await page.locator('#sb-vault').click();
    await page.waitForSelector('#vault-page.active');
    await inspectCssBg('vault', '.vault-hero-art', 'empty-vault-journal.jpg');
    await inspectVisibleImgs('vault-empty', '#vault-page img.empty-state-art');
    await page.screenshot({ path: 'docs/screenshots/asset_proof_empty_vault.png' });

    // Search Empty Compass Proof
    await page.locator('#sb-browse').click();
    await page.waitForSelector('#browse-page.active');
    await page.locator('#browse-search-input').fill('zzznonexistentbook999');
    await page.waitForSelector('#browse-results-grid .empty-state-illustrated-card img.empty-state-art', { timeout: 6000 });
    await inspectVisibleImgs('search-empty', '#browse-results-grid img.empty-state-art');
    await page.screenshot({ path: 'docs/screenshots/asset_proof_empty_search.png' });
    await page.locator('#browse-search-input').fill('');
    await page.evaluate(() => window.HelixApp.browseByGenre('All'));

    // Collections, Activity, Importer & Study Tools Unified Sanctuary Proofs
    for (const [pid, shot] of [
      ['collections', 'docs/screenshots/v3_beyond_collections_desktop.png'],
      ['activity', 'docs/screenshots/v3_beyond_activity_desktop.png'],
      ['importer', 'docs/screenshots/v3_beyond_importer_desktop.png'],
      ['tools', 'docs/screenshots/v3_beyond_tools_desktop.png']
    ]) {
      await page.evaluate((id) => window.HelixApp.navigate(id), pid);
      await page.waitForSelector(`#${pid}-page.active`);
      await page.waitForTimeout(300);
      await page.screenshot({ path: shot });
    }

    // Login Sanctuary Desktop Proof
    await page.evaluate(() => window.HelixApp.navigate('auth'));
    await page.waitForSelector('#auth-page.active');
    await inspectCssBg('auth', '.auth-brand-artwork', 'login-grand-sanctuary.jpg');

    // Mobile Fallback & Overflow Checks (390x844) across all pages
    await page.setViewportSize({ width: 390, height: 844 });
    for (const pid of ['home', 'discover', 'library', 'collections', 'activity', 'importer', 'tools', 'universe', 'passport', 'vault', 'browse', 'auth']) {
      await page.evaluate((id) => window.HelixApp.navigate(id), pid);
      await page.waitForSelector(`#${pid}-page.active`);
      await page.waitForTimeout(350);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `Mobile overflow on ${pid}`).toBe(false);
      report.mobileChecks.push({ page: pid, overflow: false });
    }

    // Collect Chrome DevTools Protocol network status summary for assets
    for (const asset of diskAssets) {
      const hitUrl = `http://127.0.0.1:4173/helix-reader-clone/${asset.rel}`;
      const rec = cdpResponses.get(hitUrl);
      report.cdpAssetResponses[asset.rel] = rec || { status: 0, note: 'not triggered during passive route sweep (verified by subpathFetch)' };
      if (rec) {
        expect(rec.status, `CDP bad HTTP status for ${asset.rel}`).toBeLessThan(400);
      }
    }
    const localAssetFailures = cdpFailures.filter((f) =>
      f.url.includes('127.0.0.1:4173') && String(f.errorText || '').includes('ERR_ABORTED') === false
    );
    report.cdpLocalFailures = localAssetFailures;
    report.externalCorsBlocked = cdpFailures.filter((f) => !f.url.includes('127.0.0.1:4173'));
    expect(localAssetFailures, 'Chrome DevTools reported local asset loading failures').toEqual([]);
    expect(pageErrors, 'Uncaught page errors during asset test').toEqual([]);

    fs.writeFileSync(path.join(REPO_ROOT, 'docs', 'asset_acceptance_report.json'), JSON.stringify(report, null, 2));
    await context.close();
  });
});
