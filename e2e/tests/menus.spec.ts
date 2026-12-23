import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * More and Settings (docs/ROUTES.md "More and Settings"): one screen, groups with their own pages, a search over
 * every feature and setting, shortcuts that learn, and Settings by category. The list itself is unit-tested
 * (shared/nav/menu.test.ts).
 */
const API = process.env.E2E_API_URL || 'http://localhost:8787';

async function seed(request: APIRequestContext, tag: string): Promise<string> {
  const res = await request.post(`${API}/api/test/auth`, { data: { email: `menus-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`, name: 'Alex Chen' } });
  return ((await res.json()) as { session_token: string }).session_token;
}

async function open(page: Page, token: string, path: string) {
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
}

test.use({ viewport: { width: 412, height: 915 } });

test('More fits one phone screen; a group opens its own page and back returns to it', async ({ page, request }) => {
  await open(page, await seed(request, 'one-screen'), '/more');
  const groups = page.getByTestId('menu-groups');
  await expect(groups.getByRole('link')).toHaveText([/Lessons & homework/, /Decks & words/, /Watch & listen/, /Games & practice/, /Claude & tools/, /Settings/]);
  // Everything, the feedback row too, ends above the tab bar without scrolling, and nothing runs sideways.
  const feedback = await page.getByRole('button', { name: '💬 Send feedback' }).boundingBox();
  const bar = await page.getByTestId('tab-bar').boundingBox();
  expect(feedback!.y + feedback!.height).toBeLessThanOrEqual(bar!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
  for (const link of await page.locator('.menu-page a, .menu-page button').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await groups.getByRole('link', { name: /Games & practice/ }).click();
  await expect(page).toHaveURL(/\/more\/games$/);
  await expect(page.getByRole('heading', { name: 'Experiments' })).toBeVisible();
  await page.getByRole('link', { name: /China map/ }).click();
  await expect(page).toHaveURL(/\/practice\/geography$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/more\/games$/);
  await page.getByRole('link', { name: '‹ More' }).click();
  await expect(page).toHaveURL(/\/more$/);
  // What was just used is a shortcut now, in the place of the last one never used.
  await expect(page.getByTestId('menu-shortcuts').getByRole('link')).toHaveText([/Homework/, /Video calls/, /Mini lessons/, /China map/]);
  // An unknown group goes back to More.
  await page.goto('/more/nope');
  await expect(page).toHaveURL(/\/more$/);
});

test('the search finds features and settings, by another name or in Chinese, and goes to the setting itself', async ({ page, request }) => {
  await open(page, await seed(request, 'search'), '/more');
  const search = page.getByTestId('menu-search');
  const results = page.getByTestId('menu-results');
  await search.fill('麻将');
  await expect(results.getByRole('link').first()).toContainText('Mahjong');
  await search.fill('budget');
  await expect(results.getByRole('link').first()).toContainText('New cards a day');
  await search.fill('speed');
  await results.getByRole('link', { name: /Listening speed/ }).click();
  await expect(page).toHaveURL(/\/settings\/listening\?focus=listening-speed$/);
  await expect(page.locator('[data-setting="listening-speed"]')).toBeInViewport();
  // ‹ comes back to the results.
  await page.getByRole('link', { name: '‹ Settings' }).click();
  await expect(search).toHaveValue('speed');
  // Nothing by that name: the cards can be searched instead.
  await search.fill('你好');
  await expect(results).toContainText('Nothing in the menus is called that');
  await results.getByRole('link', { name: /Search your cards for “你好”/ }).click();
  await expect(page).toHaveURL(/\/find\?q=/);
});

test('Settings: categories with their current values; old links still arrive', async ({ page, request }) => {
  const token = await seed(request, 'settings');
  await open(page, token, '/more');
  await page.getByTestId('menu-groups').getByRole('link', { name: /Settings/ }).click();
  const rows = page.getByTestId('settings-categories').getByRole('link');
  await expect(rows).toHaveCount(9);
  await expect(rows.nth(0)).toContainText('3 new + 6 extra cards a day');
  await expect(page.getByTestId('settings-categories')).toContainText('Learner · opens on Study');
  // Each category has something in it and nothing throws.
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const c of ['study', 'cards', 'lessons', 'listening', 'chat', 'notifications', 'app', 'account', 'advanced']) {
    await page.goto(`/settings/${c}`);
    await expect(page.locator('[data-setting]').first()).toBeVisible({ timeout: 20000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), c).toBeLessThanOrEqual(412);
  }
  expect(errors).toEqual([]);
  await page.goto('/settings#podcast-feed');
  await expect(page).toHaveURL(/\/settings\/listening\?focus=podcast-feed$/);
  await page.goto('/settings/voices');
  await expect(page.getByRole('heading', { name: 'Conversation voices' })).toBeVisible();
  await page.goto('/settings/nope');
  await expect(page).toHaveURL(/\/settings$/);
});
