import { test, expect } from './fixtures/auth';

/**
 * "The app has moved to zh.jeromelanguage.com" (docs/ARCHITECTURE.md "Addresses"): shown only on the
 * OLD web address — the dev server stands in for it through `moved_banner_test_host` — and its
 * button opens the new address only once nothing on this device is waiting to upload.
 */

// A pre-installed Chromium (e.g. remote dev containers); CI uses Playwright's own.
test.use({ launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}, viewport: { width: 412, height: 915 } });

/** Adds (or clears) a pending "Up next" change in the app's IndexedDB outbox. */
async function setPendingUpNextOp(page: import('@playwright/test').Page, pending: boolean) {
  await page.evaluate(async (add) => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('ChineseLearningDB');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('upNextOps', 'readwrite');
        const store = tx.objectStore('upNextOps');
        if (add) store.add({ kind: 'remove', body: { note_id: 'e2e-moved-banner' }, created_at: new Date().toISOString() });
        else store.clear();
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, pending);
}

test('the old address offers the new one only when everything has uploaded', async ({ authenticatedPage: page }) => {
  // The pending change can't upload while this test holds it back.
  await page.route('**/api/me/up-next**', (route) => route.abort());

  // Not on the old address (the dev server's own host): no banner.
  await expect(page.locator('.home-study-card')).toBeVisible();
  await expect(page.getByTestId('moved-banner')).toHaveCount(0);

  await page.evaluate(() => localStorage.setItem('moved_banner_test_host', 'chinese-learning-2x9.pages.dev'));
  await setPendingUpNextOp(page, true);
  await page.gotoAuthenticated('/');

  const banner = page.getByTestId('moved-banner');
  await expect(banner).toBeVisible({ timeout: 20000 });
  await expect(banner).toContainText('The app has moved to zh.jeromelanguage.com');
  const open = page.getByTestId('moved-banner-open');
  await expect(page.getByTestId('moved-banner-detail')).toContainText('Waiting for 1 other change to upload', { timeout: 15000 });
  await expect(open).toBeDisabled();

  // Uploaded (the outbox is empty): the button comes alive within a recount.
  await setPendingUpNextOp(page, false);
  await expect(open).toBeEnabled({ timeout: 15000 });
  await expect(page.getByTestId('moved-banner-detail')).toContainText('Everything has uploaded');

  // It opens the new address in a new tab — never redirects this one.
  await page.context().route('https://zh.jeromelanguage.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>new</p>' }));
  const popup = page.context().waitForEvent('page');
  await open.click();
  const tab = await popup;
  await tab.waitForURL('https://zh.jeromelanguage.com/');
  await tab.close();
  expect(new URL(page.url()).host).not.toBe('zh.jeromelanguage.com');

  // Dismissed: gone, and stays gone.
  await page.getByTestId('moved-banner-dismiss').click();
  await expect(banner).toHaveCount(0);
  await page.gotoAuthenticated('/');
  await expect(page.locator('.home-study-card')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('moved-banner')).toHaveCount(0);
});
