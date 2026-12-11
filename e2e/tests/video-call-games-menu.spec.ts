import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';

/**
 * 🎲 The games menu & stars (docs/VIDEO_CALLS.md "In-call activities → The games menu & stars"): the picker is a
 * grid of categories (生活 / 旅游 / 练习) with game counts and ★ earned; a category lists its games with his best ★
 * and how often he played each; search finds a game by its English or Chinese title; Back returns. Playing a game
 * shows its stars and "New best!" at the end, the room keeps the STUDENT's best (GET /api/calls/:id/game-bests),
 * and the menu then shows it — "Recently played", the category's ★ and the game's row — to him and to his tutor.
 * The 🎯 structures-to-use chip and menu item are gone.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'], ...LAUNCH },
  permissions: ['camera', 'microphone'],
});

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()}`);
  return (await res.json()) as T;
}

async function openAs(browser: Browser, token: string, viewport = { width: 1280, height: 860 }): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

async function joinCall(page: Page, callId: string) {
  await page.goto(`/calls/${callId}`);
  await expect(page.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
  await page.getByTestId('record-toggle').uncheck();
  await pressJoin(page);
}

async function openMenu(page: Page) {
  await page.getByLabel('More').click();
  await expect(page.getByTestId('menu-goals')).toHaveCount(0); // 🎯 structures to use: removed
  await page.getByTestId('menu-activities').click();
  await expect(page.getByTestId('activity-picker')).toBeVisible({ timeout: 10000 });
}

const cat = (page: Page, id: string) => page.locator(`[data-testid="games-cat"][data-category="${id}"]`);
const row = (page: Page, id: string) => page.locator(`[data-testid="activity-picker-row"][data-activity="${id}"]`);

test('games menu: categories → games, search, back; a game’s stars and New best!; the best shows in the menu for both', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const seed = async (tag: string, name: string) => {
    const email = `gm-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
    const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
    return { email, token: r.session_token };
  };
  const tutor = await seed('tutor', '王老师');
  const student = await seed('student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token, { width: 412, height: 915 });
  await joinCall(tp, call.id);
  await joinCall(sp, call.id);
  // No 🎯 chip in the top bar any more.
  await expect(sp.getByTestId('call-goals-chip')).toHaveCount(0);

  // ---- The menu on his phone: categories, nothing played yet.
  await openMenu(sp);
  await expect(sp.getByTestId('games-recent')).toHaveCount(0);
  // Every category has games now (the 🎬 scenario games fill the life and travel ones).
  for (const id of ['social', 'food', 'shopping', 'transport', 'home', 'health', 'services', 'school_work', 'seasons', 'travel', 'drills']) await expect(cat(sp, id)).toBeVisible();
  await expect(cat(sp, 'food')).toContainText('吃饭');
  await expect(cat(sp, 'food').getByTestId('games-cat-stars')).toHaveText(/★ 0\/\d+/);
  // Rows live in the sub-menus, not on the top level.
  await expect(row(sp, 'bill-dinner')).toHaveCount(0);

  // 吃饭: its games, each "new"; Back returns.
  await cat(sp, 'food').click();
  await expect(sp.getByTestId('games-category')).toHaveAttribute('data-category', 'food');
  for (const id of ['booking-restaurant', 'bill-dinner', 'roleplay-restaurant-1']) await expect(row(sp, id)).toBeVisible();
  await expect(row(sp, 'bill-dinner').getByTestId('game-best')).toHaveAttribute('data-plays', '0');
  await sp.getByTestId('games-back').click();
  await expect(cat(sp, 'food')).toBeVisible();
  // 旅游: by step — the hotel games sit at step 6.
  await cat(sp, 'travel').click();
  await expect(row(sp, 'errand-hotel')).toContainText('Step 6');
  await sp.getByTestId('games-back').click();

  // Search: by Chinese title, then English.
  await sp.getByTestId('games-search').fill('滴滴');
  await expect(sp.getByTestId('games-search-results').getByTestId('activity-picker-row')).toHaveCount(1);
  await expect(row(sp, 'errand-didi')).toBeVisible();
  await sp.getByTestId('games-search').fill('haggl');
  await expect(row(sp, 'haggle-night-market')).toBeVisible();
  await sp.getByTestId('games-search').fill('');

  // ---- Play a drill: 练习 → Describe & guess (food). He describes, the tutor guesses.
  await cat(sp, 'drills').click();
  await row(sp, 'describe-food-1').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'describe', { timeout: 15000 });
  await tp.getByTestId('describe-option').filter({ hasText: '苹果' }).click();
  // A one-question kind: no stars per round…
  await expect(sp.getByTestId('activity-verdict')).toBeVisible({ timeout: 10000 });
  await expect(sp.getByTestId('activity-stars')).toHaveCount(0);
  // …the whole game's on the results: 1/1 = ★★★, a new best on both screens.
  await sp.getByTestId('activity-menu').click();
  await sp.getByTestId('activity-finish').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('activity-done')).toBeVisible({ timeout: 10000 });
    await expect(p.getByTestId('activity-stars')).toHaveAttribute('data-stars', '3');
    await expect(p.getByTestId('activity-new-best')).toBeVisible();
  }

  // ---- Kept for the STUDENT (server-side), read by him and by his tutor.
  const mine = await api<{ student_id: string; bests: { activity_id: string; best_stars: number; plays: number }[] }>(request, `/api/calls/${call.id}/game-bests`, { token: student.token });
  const hers = await api<typeof mine>(request, `/api/calls/${call.id}/game-bests`, { token: tutor.token });
  expect(hers).toEqual(mine);
  expect(mine.bests).toEqual([expect.objectContaining({ activity_id: 'describe-food-1', best_stars: 3, plays: 1 })]);

  await sp.getByTestId('activity-done-close').click();
  await openMenu(sp);
  await expect(sp.getByTestId('games-recent-game')).toHaveCount(1, { timeout: 10000 });
  await expect(sp.getByTestId('games-recent-game')).toContainText('★★★');
  await expect(cat(sp, 'drills').getByTestId('games-cat-stars')).toHaveText(/★ 3\/\d+/);
  await cat(sp, 'drills').click();
  await expect(row(sp, 'describe-food-1').getByTestId('game-best')).toHaveAttribute('data-stars', '3');
  await expect(row(sp, 'describe-food-1')).toContainText('played ×1');
  // The tutor's menu shows his best too.
  await openMenu(tp);
  await expect(tp.getByTestId('games-recent-game')).toContainText('★★★', { timeout: 10000 });
});
