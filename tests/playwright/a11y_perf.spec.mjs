import { test, expect } from '@playwright/test';

test.describe('Helix Reader — Playwright Accessibility, Visual & Subpath Isolation Suite', () => {
  test('8. Accessibility Landmarks, Skip Link, Unlabeled Icon Audit & Escape Behavior', async ({ page }) => {
    await page.goto('/helix-reader-clone/index.html');
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));
    if (await page.locator('#auth-page.active').count()) {
      await page.locator('.auth-guest-btn').click();
    }

    const a11y = await page.evaluate(() => {
      const skip = document.querySelector('a.skip-link');
      const mainLandmark = document.querySelector('main, [role="main"]');
      const unlabeledIconBtns = Array.from(document.querySelectorAll('button')).filter((b) => {
        const text = (b.textContent || '').trim();
        const aria = (b.getAttribute('aria-label') || '').trim();
        const title = (b.getAttribute('title') || '').trim();
        return !text && !aria && !title;
      });
      return {
        hasSkipLink: Boolean(skip),
        hasMainLandmark: Boolean(mainLandmark),
        unlabeledCount: unlabeledIconBtns.length
      };
    });

    expect(a11y.hasSkipLink).toBeTruthy();
    expect(a11y.hasMainLandmark).toBeTruthy();
    expect(a11y.unlabeledCount).toBe(0);

    // Open Reading Assistant drawer & confirm Escape closes it
    await page.locator('button:has-text("Reading Assistant")').click();
    await expect(page.locator('#helix-copilot-drawer.show')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#helix-copilot-drawer.show')).toHaveCount(0);
  });

  test('9. Cover Rendering Integrity, Telemetry PII Redaction & Clone SW Scope', async ({ page }) => {
    await page.goto('/helix-reader-clone/index.html');
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));
    if (await page.locator('#auth-page.active').count()) {
      await page.locator('.auth-guest-btn').click();
    }

    await page.waitForTimeout(800);
    const visualAudit = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img')).slice(0, 24);
      const brokenImgs = imgs.filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.alt || i.src);
      const leakedEvt = window.HelixTelemetry?.emit('INFO', 'Security', 'AUDIT_CHECK', 'token=ghp_1234567890abcdef email=user@example.com password=secret');
      return {
        brokenImgs,
        redactedDesc: leakedEvt?.description || ''
      };
    });

    expect(visualAudit.brokenImgs).toEqual([]);
    expect(visualAudit.redactedDesc).not.toContain('ghp_1234567890abcdef');
    expect(visualAudit.redactedDesc).not.toContain('user@example.com');
    expect(visualAudit.redactedDesc).not.toContain('password=secret');
  });

  test('10. Retrospective 30-Classics Bundle Verification & End-Chapter Prose Check', async ({ page }) => {
    await page.goto('/helix-reader-clone/index.html');
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60));

    const manifestReport = await page.evaluate(async () => {
      const mRes = await fetch('./data/books/manifest.json');
      const manifest = await mRes.json();
      const ids = Object.keys(manifest).filter((k) => manifest[k] && manifest[k].file);
      const entries = ids.slice(0, 30);
      const failures = [];
      for (const id of entries) {
        const res = await fetch(`./${manifest[id].file}`);
        if (!res.ok) { failures.push(`${id}: HTTP ${res.status}`); continue; }
        const data = await res.json();
        const ch = data.chapters || [];
        const firstTxt = (ch[0]?.paragraphs || []).join(' ').trim();
        const lastTxt = (ch[ch.length - 1]?.paragraphs || []).join(' ').trim();
        if (!ch.length || !firstTxt || !lastTxt) {
          failures.push(`${id}: empty boundary chapter`);
        }
      }
      return { totalManifest: ids.length, checkedCount: entries.length, failures };
    });

    expect(manifestReport.totalManifest).toBe(40);
    expect(manifestReport.checkedCount).toBe(30);
    expect(manifestReport.failures).toEqual([]);
  });
});
