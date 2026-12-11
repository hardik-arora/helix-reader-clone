import fs from 'node:fs';
import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60 && window.HelixVault));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Signature Feature 2: Private Knowledge Vault', () => {
  test('Unify Highlights, Notes, Bookmarks, Vocab, Insights, Manual Links, Visual Graph, Export & Privacy', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // 1. Populate real reading artifacts cleanly into state (including a public-domain book & a restricted book for export redaction check)
    await page.evaluate(() => {
      const st = window.HelixApp.state;
      st.highlights = [
        {
          bookId: 'RES-FIC-0021',
          book: 'Frankenstein',
          chapterIdx: 3,
          blockIdx: 0,
          text: 'Learn from me how dangerous is the acquirement of knowledge.',
          color: 'yellow',
          tags: ['ethics', 'ambition'],
          createdAt: new Date().toISOString()
        },
        {
          bookId: 'restricted-demo-book',
          book: 'Protected Modern Anthology',
          chapterIdx: 0,
          blockIdx: 0,
          text: 'Sensitive copyrighted passage that must redact on export',
          color: 'green',
          tags: ['copyright'],
          createdAt: new Date().toISOString()
        }
      ];
      st.notes = [
        {
          bookId: 'RES-PHI-0013',
          book: 'Meditations',
          chapterIdx: 1,
          quote: 'Retire into thyself and examine rational duty.',
          note: 'Private Stoic reflection note alpha',
          tags: ['stoicism', 'ethics'],
          createdAt: new Date().toISOString()
        }
      ];
      st.bookmarks = {
        'RES-FIC-0020': [
          { chapterIdx: 0, blockIdx: 0, pageIdx: 0, chapterTitle: 'Ch. 1 Opening Ball', quote: 'It is a truth universally acknowledged.', createdAt: new Date().toISOString() }
        ]
      };
      st.vocab = [
        { word: 'Hubris', def: 'Excessive pride leading to downfall', book: 'Frankenstein', tags: ['ethics'] }
      ];
      window.HelixApp.masterBooks.push({
        id: 'restricted-demo-book',
        title: 'Protected Modern Anthology',
        author: 'Modern Estate',
        genre: 'Fiction',
        topic: 'Fiction',
        public_domain: false,
        availabilityStatus: 'preview_only'
      });
      window.HelixApp.saveCurrentState();
    });

    // 2. Open Knowledge Vault from sidebar
    await page.locator('#sb-vault').click();
    await expect(page.locator('#vault-page')).toHaveClass(/active/);
    await expect(page.locator('#vault-page')).toContainText('Knowledge Vault');
    await expect(page.locator('#vault-page')).toContainText('Frankenstein');
    await expect(page.locator('#vault-page')).toContainText('Hubris');

    // 3. Create a Private Reading Insight
    const secretInsight = 'Private thesis contrasting duty in Meditations vs ambition in Frankenstein';
    await page.locator('#vault-insight-title').fill('Duty vs Scientific Ambition');
    await page.locator('#vault-insight-tags').fill('ethics, stoicism');
    await page.locator('#vault-insight-body').fill(secretInsight);
    await page.locator('#vault-save-insight-btn').click();
    await expect(page.locator('#vault-page')).toContainText('Duty vs Scientific Ambition');

    // 4. Create Manual Cross-Book Connection between Highlight and Insight
    await page.evaluate(() => {
      const s = document.getElementById('vault-link-source');
      const t = document.getElementById('vault-link-target');
      if (s && t && t.options.length > 1) {
        s.selectedIndex = 0;
        t.selectedIndex = 1;
      }
    });
    const linkLabel = 'Contrasts stoic restraint cleanly';
    await page.locator('#vault-link-label').fill(linkLabel);
    await page.locator('#vault-create-link-btn').click();
    await expect(page.locator('#vault-page')).toContainText(linkLabel);

    // 5. Filter by Search & Tag, and check Organized By Book view
    await page.locator('#vault-search-input').fill('Meditations');
    await expect(page.locator('#vault-page')).toContainText('Private Stoic reflection note alpha');
    await page.locator('#vault-search-input').fill('');

    await page.locator('[data-vtag="stoicism"]').click();
    await expect(page.locator('#vault-page')).toContainText('Private Stoic reflection note alpha');
    await page.locator('#vault-page button:has-text("All Tags")').click();

    await page.locator('#vault-view-books-btn').click();
    await expect(page.locator('#vault-page')).toContainText('Frankenstein');

    // 6. Switch to Visual Vault Graph and verify Canvas + Inspector + Desktop Screenshot
    await page.locator('#vault-view-graph-btn').click();
    const graphSnap = await page.evaluate(() => {
      const c = document.getElementById('vault-graph-canvas');
      return {
        ...window.HelixVault.getSnapshot(),
        canvasW: c ? c.width : 0,
        canvasH: c ? c.height : 0
      };
    });
    expect(graphSnap.viewMode).toBe('graph');
    expect(graphSnap.manualLinks).toBe(1);
    expect(graphSnap.canvasW).toBeGreaterThan(200);
    expect(graphSnap.graphNodes).toBeGreaterThanOrEqual(5);
    await page.screenshot({ path: 'docs/screenshots/v3_vault_desktop_graph.png' });

    // 7. Test Markdown & JSON Export (and verify copyright redaction + full cross-book link inclusion)
    const [mdDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#vault-export-md-btn').click()
    ]);
    const mdPath = await mdDownload.path();
    const mdContent = fs.readFileSync(mdPath, 'utf8');
    expect(mdContent).toContain('Duty vs Scientific Ambition');
    expect(mdContent).toContain(linkLabel);
    expect(mdContent).toContain('[Highlighted excerpt omitted under publisher copyright licence]');
    expect(mdContent).not.toContain('Sensitive copyrighted passage that must redact on export');

    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#vault-export-json-btn').click()
    ]);
    const jsonParsed = JSON.parse(fs.readFileSync(await jsonDownload.path(), 'utf8'));
    expect(Array.isArray(jsonParsed.items)).toBe(true);
    expect(Array.isArray(jsonParsed.links)).toBe(true);

    // 8. Verify Developer Telemetry Privacy (ZERO leak of notes, insights, quotes, links)
    const telDump = await page.evaluate(() => JSON.stringify(window.HelixTelemetry?.getEvents?.() || []));
    expect(telDump).not.toContain('Duty vs Scientific Ambition');
    expect(telDump).not.toContain('Private Stoic reflection note alpha');
    expect(telDump).not.toContain(linkLabel);

    // 9. Mobile Viewport (375px) zero overflow + screenshot
    await page.locator('#vault-view-stream-btn').click();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true);
    await page.screenshot({ path: 'docs/screenshots/v3_vault_mobile.png' });

    expect(errors).toEqual([]);
  });
});
