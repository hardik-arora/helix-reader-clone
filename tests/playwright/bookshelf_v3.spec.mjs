import { test, expect } from '@playwright/test';

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(window.HelixApp && window.HelixApp.masterBooks?.length >= 60 && window.HelixBookshelf));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Signature Feature 5: Smart Bookshelf', () => {
  test('Visual Bookshelves, Drag-and-Drop, Move Menu, Custom Collections, Downloaded & Imported Shelves, Sync & Mobile', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // 1. Open My Library -> Visual Bookshelves Overview
    await page.locator('#sb-library').click();
    await expect(page.locator('#library-page')).toHaveClass(/active/);
    await expect(page.locator('#lib-tab-overview')).toHaveClass(/active/);
    await expect(page.locator('#bs-sync-status')).toBeVisible();

    for (const tierId of ['#bs-tier-reading', '#bs-tier-want', '#bs-tier-completed', '#bs-tier-favorites', '#bs-tier-downloaded', '#bs-tier-custom', '#bs-tier-collections']) {
      await expect(page.locator(tierId)).toBeVisible();
    }

    // 2. Seed an offline downloaded book & custom imported book alongside catalog books
    await page.evaluate(async () => {
      const app = window.HelixApp;
      const b1 = app.masterBooks[0]; // e.g., Pride & Prejudice
      const b2 = app.masterBooks[1];
      app.state.libraryBooks = [b1.id];
      app.state.reading = [b1.id];
      app.state.progress[b1.id] = 35;

      // Save local offline copy
      if (window.HelixStorage?.saveBookText) {
        await window.HelixStorage.saveBookText(b2.id, {
          title: b2.title,
          author: b2.author,
          sourceLabel: 'Public Domain Offline Archive',
          chapters: [{ title: 'Chapter 1', text: 'Offline verification chapter.' }]
        });
      }

      // Add local imported book
      const imp = {
        id: 'custom-bs-test',
        title: 'Local Private Draft',
        author: 'Guest Author',
        pages: 4,
        isCustom: true,
        genre: 'Personal Import',
        chapters: [{ title: 'Note 1', paragraphs: ['Private imported text paragraph.'] }]
      };
      app.customBooks.push(imp);
      app.renderLibraryPage();
    });

    await expect(page.locator('#bs-tier-reading .bs-book-tile')).toHaveCount(1);
    await expect(page.locator('#bs-tier-custom')).toContainText('Local Private Draft');
    await expect(page.locator('#bs-tier-downloaded .bs-book-tile')).toHaveCount(1);

    // Quick-place a second catalog book onto Currently Reading
    const quickBookId = await page.evaluate(() => window.HelixApp.masterBooks[2].id);
    const quickBookTitle = await page.evaluate(() => window.HelixApp.masterBooks[2].title);
    await page.locator('#bs-quick-add-select').selectOption(quickBookId);
    await expect(page.locator('#bs-tier-reading .bs-book-tile')).toHaveCount(2);

    // 3. Create Custom Collection & Rename Inline
    await page.locator('#bs-new-col-name').fill('Sunday Classics');
    await page.locator('#bs-create-col-btn').click();
    await expect(page.locator('#bs-tier-collections')).toContainText('Sunday Classics');

    await page.locator('#bs-tier-collections button:has-text("Rename")').first().click();
    const renameInput = page.locator('#bs-tier-collections input[id^="bs-rename-input-"]');
    await renameInput.fill('Weekend Classics');
    await page.locator('#bs-tier-collections button:has-text("Save")').click();
    await expect(page.locator('#bs-tier-collections')).toContainText('Weekend Classics');

    // 4. Drag-and-Drop Book Tile from Currently Reading onto Want to Read Dropzone
    const draggedTile = page.locator(`#bs-tier-reading .bs-book-tile[data-book-id="${quickBookId}"]`);
    const wantDropzone = page.locator('.bs-dropzone-tile[data-drop-shelf="want"]');
    await draggedTile.dragTo(wantDropzone);
    await expect(page.locator(`#bs-tier-want .bs-book-tile[data-book-id="${quickBookId}"]`)).toBeVisible();
    await expect(page.locator(`#bs-tier-reading .bs-book-tile[data-book-id="${quickBookId}"]`)).toHaveCount(0);

    // 5. Drag-and-Drop onto Completed Dropzone -> verifies 100% progress & stamp
    const wantTile = page.locator(`#bs-tier-want .bs-book-tile[data-book-id="${quickBookId}"]`);
    const completedDropzone = page.locator('.bs-dropzone-tile[data-drop-shelf="completed"]');
    await wantTile.dragTo(completedDropzone);
    await expect(page.locator(`#bs-tier-completed .bs-book-tile[data-book-id="${quickBookId}"]`)).toBeVisible();

    const snapAfterDrop = await page.evaluate(() => window.HelixBookshelf.getSnapshot());
    expect(snapAfterDrop.completed).toContain(quickBookId);

    // 6. Drag-and-Drop onto Custom Collection Card
    const readingFirstTile = page.locator('#bs-tier-reading .bs-book-tile').first();
    const firstColCard = page.locator('.bs-collection-card').first();
    await readingFirstTile.dragTo(firstColCard);
    await expect(firstColCard.locator('.bs-book-tile')).toHaveCount(1);

    // 7. Accessible Move dropdown -> Favorites
    const moveSelect = page.locator(`#bs-tier-completed .bs-book-tile[data-book-id="${quickBookId}"] select.bs-move-select`);
    await moveSelect.selectOption('shelf:favorites');
    await expect(page.locator(`#bs-tier-favorites .bs-book-tile[data-book-id="${quickBookId}"]`)).toBeVisible();

    // 8. Filter input filters books across shelves cleanly
    await page.locator('#bs-filter-input').fill(quickBookTitle.slice(0, 6));
    await expect(page.locator('#bs-tier-completed .bs-book-tile')).toHaveCount(1);
    await page.locator('#bs-filter-input').fill('');

    // Desktop Screenshot (scroll top to show banner + dropzone matrix + shelf tiers)
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    await page.screenshot({ path: 'docs/screenshots/v3_bookshelf_desktop.png' });

    // 9. Verify individual shelf tabs stay functional
    await page.locator('#lib-tab-favorites').click();
    await expect(page.locator('#lib-section-favorites')).toBeVisible();
    await page.locator('#lib-tab-overview').click();
    await expect(page.locator('#lib-section-overview')).toBeVisible();

    // 10. Tablet (768px) & Mobile (375px) zero-overflow check + screenshot
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)).toBe(false);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)).toBe(false);
    await page.screenshot({ path: 'docs/screenshots/v3_bookshelf_mobile.png' });

    expect(errors).toEqual([]);
  });
});
