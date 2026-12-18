import { test, expect } from '@playwright/test';

test.describe('Helix Reader V3 — Developer Studio, Real Auth UI & Live Observability Platform', () => {
  test('1. Auth Page Preserves OAuth, Email/Pass, Reset & Guest; Guest/Tamper Blocked from Dev Studio', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/helix-reader-clone/index.html');
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixDevTools && window.HelixTelemetry && window.HelixFirebase));

    // Navigate explicitly to Auth page & verify preserved login architecture
    await page.evaluate(() => window.HelixApp.navigate('auth'));
    await expect(page.locator('#auth-page')).toHaveClass(/active/);
    await expect(page.locator('#auth-page button[aria-label="Continue with Google"]')).toBeVisible();
    await expect(page.locator('#auth-page button[aria-label="Continue with GitHub"]')).toBeVisible();
    await expect(page.locator('#auth-login-form #login-username')).toBeVisible();
    await expect(page.locator('#auth-login-form #login-password')).toBeVisible();
    await page.locator('.auth-forgot-link').click();
    await expect(page.locator('#auth-recovery-box')).toBeVisible();
    await page.locator('#auth-tab-register').click();
    await expect(page.locator('#auth-register-form')).toBeVisible();

    // Verify telemetry PII stripping omits forbidden keys cleanly (satisfies database.rules.json)
    const sanitized = await page.evaluate(() => {
      return window.HelixTelemetry.sanitizeMeta({
        email: 'user@example.com',
        password: 'MySecretPassword',
        rawQuery: 'private search query',
        token: 'ghp_1234567890abcdef',
        provider: 'Open Library',
        durationMs: 142,
        cacheHit: true
      });
    });
    expect('email' in sanitized).toBe(false);
    expect('password' in sanitized).toBe(false);
    expect('rawQuery' in sanitized).toBe(false);
    expect('token' in sanitized).toBe(false);
    expect(sanitized.provider).toBe('Open Library');
    expect(sanitized.durationMs).toBe(142);
    expect(sanitized.redactedSensitiveFields).toBe(4);

    // Enter as Guest & verify Developer tamper is blocked cleanly
    await page.locator('.auth-guest-btn').click();
    await page.evaluate(() => {
      localStorage.setItem('helix_v2_dev_mode', 'true');
      localStorage.setItem('h_dev_mode', 'true');
      window.HelixDevTools.syncDevNavVisibility();
    });
    expect(await page.evaluate(() => window.HelixDevTools.isDevMode())).toBe(false);

    await page.locator('#sb-settings').click();
    await expect(page.locator('#settings-enter-dev-btn')).toBeVisible();
    await page.locator('#settings-enter-dev-btn').click();
    await expect(page.locator('#dev-auth-modal')).toHaveClass(/show/);

    // Incorrect password / fake account must fail clearly
    await page.locator('#dev-fb-email').fill('unauthorized@example.invalid');
    await page.locator('#dev-fb-password').fill('WrongPassword99');
    await page.locator('#dev-auth-submit-btn').click();
    await expect(page.locator('#dev-auth-error')).not.toHaveText('', { timeout: 10000 });
    expect(await page.evaluate(() => window.HelixDevTools.isDevMode())).toBe(false);
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
  });

  test('2. Developer Control Centre: Version, Git Commit, Storage/Cache Inspector, Health Checks & Flags', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/helix-reader-clone/index.html');
    await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixDevTools && window.HelixFirebase));
    if (await page.locator('#auth-page.active').count()) {
      await page.locator('.auth-guest-btn').click();
    }

    // Seed real telemetry events & authorize Developer UI session in-memory (no backend claim bypass since Firebase reads remain blocked server-side)
    await page.evaluate(() => {
      window.HelixTelemetry.recordApiCall('Open Library', { ok: true, latencyMs: 145, cacheHit: false });
      window.HelixTelemetry.recordApiCall('Google Books', { ok: true, latencyMs: 192, cacheHit: false });
      window.HelixTelemetry.recordApiCall('Open Library', { ok: true, latencyMs: 0, cacheHit: true });
      window.HelixTelemetry.recordSearchExecution(2, 18, 2, 195);
      window.HelixTelemetry.recordReaderInit({ engine: 'Reflowable', format: 'epub', chapterCount: 12, totalPages: 48, loadDurationMs: 22 });

      window.HelixFirebase.isDeveloperAuthorized = () => true;
      window.HelixFirebase.getDeveloperSessionRemainingMs = () => 1800000;
      window.HelixDevTools.syncDevNavVisibility();
      window.HelixApp.navigate('developer');
    });

    await expect(page.locator('#developer-page')).toHaveClass(/active/);
    await expect(page.locator('#developer-page')).toContainText('3.0.0');
    await expect(page.locator('#developer-page')).toContainText('helix-v3-premium (v3.0.0-rc1)');
    await expect(page.locator('#dev-storage-inspector-details')).toBeVisible();
    await expect(page.locator('#dev-cache-inspector-details')).toBeVisible();

    // Open Storage Inspector & verify sensitive keys redact cleanly
    await page.locator('#dev-storage-inspector-details summary').click();
    await expect(page.locator('#dev-storage-inspector-details')).toContainText('[REDACTED');

    // Run non-destructive Health Check
    await page.locator('#developer-page button:has-text("Run Health Check")').click();
    await expect(page.locator('#dev-health-output')).toContainText('PASS · HTML Sanitizer');
    await expect(page.locator('#dev-health-output')).toContainText('PASS · CSP Policy Active');
    await expect(page.locator('#dev-health-output')).toContainText('PASS · Service Worker Isolation');

    // Verify Diagnostic JSON export click produces valid file
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#developer-page button:has-text("Export Diagnostics (.json)")').click()
    ]);
    expect(dl.suggestedFilename()).toMatch(/^helix-diagnostics-.*\.json$/);

    await page.screenshot({ path: 'docs/screenshots/v3_devtools_desktop.png' });

    // Mobile responsive check
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)).toBe(false);
    await page.screenshot({ path: 'docs/screenshots/v3_devtools_mobile.png' });

    expect(errors).toEqual([]);
  });

  test('3. Live Observability Console (monitor.html): Gate Security, Obsidian Observatory, Charts, Live Cross-Tab Stream, Provider Panel, Filters & Mobile', async ({ page, context }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/helix-reader-clone/monitor.html');
    await page.waitForFunction(() => Boolean(window.HelixMonitor && window.HelixTelemetry && window.HelixFirebase));

    // Initially locked behind #mon-auth-gate
    await expect(page.locator('#mon-auth-gate')).toBeVisible();
    await expect(page.locator('#mon-protected-workspace')).toBeHidden();

    // Verify wrong creds rejected cleanly
    await page.locator('#mon-gate-email').fill('invalid@example.invalid');
    await page.locator('#mon-gate-pw').fill('BadPassword123');
    await page.locator('#mon-auth-gate button[type="submit"]').click();
    await expect(page.locator('#mon-gate-error')).not.toHaveText('', { timeout: 10000 });

    // Seed real telemetry events and unlock Monitor UI
    await page.evaluate(() => {
      window.HelixTelemetry.recordApiCall('Open Library', { ok: true, latencyMs: 120, cacheHit: false });
      window.HelixTelemetry.recordApiCall('Google Books', { ok: true, latencyMs: 260, cacheHit: false });
      window.HelixTelemetry.recordApiCall('Gutendex', { ok: false, latencyMs: 410, error: 'timeout' });
      window.HelixTelemetry.recordSearchExecution(3, 24, 1, 270);
      window.HelixTelemetry.recordReaderInit({ engine: 'Reflowable', format: 'pdf', chapterCount: 8, totalPages: 32, loadDurationMs: 19 });

      window.HelixFirebase.isDeveloperAuthorized = () => true;
      window.HelixFirebase.getDeveloperSessionRemainingMs = () => 1800000;
      window.HelixMonitor.render();
    });

    await expect(page.locator('#mon-protected-workspace')).toBeVisible();
    await expect(page.locator('#mon-build-strip')).toContainText('v3.0.0');
    await expect(page.locator('#mon-kpi-grid .mon-kpi-card')).toHaveCount(8);
    await expect(page.locator('#mon-charts-grid .mon-chart-card')).toHaveCount(6);
    await expect(page.locator('#mon-kpi-grid')).toContainText('Latency (p50 / p95)');
    await expect(page.locator('#mon-provider-panel')).toContainText('Open Library');
    await expect(page.locator('#mon-provider-panel')).toContainText('Gutendex');

    // Desktop Observatory Screenshot
    await page.screenshot({ path: 'docs/screenshots/v3_monitor_desktop.png' });

    // Severity Filter + Search Filter + Pause/Resume + Event Detail Modal
    await page.locator('#mon-sev-filter').selectOption('WARNING');
    await expect(page.locator('#mon-log-stream')).toContainText('Gutendex');
    await page.locator('#mon-sev-filter').selectOption('ALL');

    await page.locator('#mon-search-input').fill('Reader');
    await expect(page.locator('#mon-log-stream')).toContainText('READER_INIT');
    await page.locator('#mon-search-input').fill('');

    await page.locator('#mon-pause-btn').click();
    await expect(page.locator('#mon-pause-btn')).toHaveText('Resume Feed');
    await page.locator('#mon-pause-btn').click();
    await expect(page.locator('#mon-pause-btn')).toHaveText('Pause Feed');

    await page.locator('#mon-log-stream button:has-text("Details")').first().click();
    await expect(page.locator('#mon-event-detail-modal')).toHaveClass(/show/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#mon-event-detail-modal')).not.toHaveClass(/show/);

    // Export CSV works cleanly
    const [csvDl] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('button:has-text("Export CSV")').click()
    ]);
    expect(csvDl.suggestedFilename()).toMatch(/^helix-telemetry-.*\.csv$/);

    // Live cross-session / cross-tab telemetry appears automatically without refresh
    const page2 = await context.newPage();
    await page2.goto('/helix-reader-clone/index.html');
    await page2.waitForFunction(() => Boolean(window.HelixTelemetry));
    await page2.evaluate(() => {
      window.HelixTelemetry.recordApiCall('Wikisource', { ok: true, latencyMs: 88, cacheHit: false });
    });
    await expect(page.locator('#mon-log-stream')).toContainText('Wikisource', { timeout: 6000 });
    await page2.close();

    // Mobile 375px zero-overflow check + screenshot
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)).toBe(false);
    await page.screenshot({ path: 'docs/screenshots/v3_monitor_mobile.png' });

    // Exit Developer Mode revokes workspace & returns to gate
    await page.evaluate(() => {
      const origExit = window.HelixFirebase.exitDeveloperSession;
      window.HelixFirebase.exitDeveloperSession = async (...args) => {
        window.HelixFirebase.isDeveloperAuthorized = () => false;
        if (typeof origExit === 'function') return origExit.apply(window.HelixFirebase, args);
      };
    });
    await page.locator('#mon-lock-btn').click();
    await expect(page.locator('#mon-auth-gate')).toBeVisible();
    await expect(page.locator('#mon-protected-workspace')).toBeHidden();

    expect(errors).toEqual([]);
  });
});
