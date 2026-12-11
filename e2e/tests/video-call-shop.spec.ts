import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';
import { pickGame } from './fixtures/games-menu';

/**
 * 🛒 Shopkeeper (卖东西) — docs/VIDEO_CALLS.md "In-call activities → Shopkeeper". Two people in one call: the tutor sells —
 * types names in Chinese and prices on the shared price board; the student buys from his list (EN card): counters, the
 * seller sells at his price, a new price, he buys; each bought thing goes against a line of his list; ✓ Done shopping
 * scores it on both screens (★★ for 13% off with an aim of 20%); the summary keeps it.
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

async function openAs(browser: Browser, token: string): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1280, height: 860 } });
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

async function seed(request: APIRequestContext, tag: string, name: string) {
  const email = `sp-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

test('shopkeeper: names and prices on the board, counter offers, a deal, the list, done shopping scored for both', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const tutor = await seed(request, 'tutor', '王老师');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token);
  await joinCall(tp, call.id);
  await joinCall(sp, call.id);

  await tp.getByLabel('More').click();
  await tp.getByTestId('menu-activities').click();
  await pickGame(tp, 'shop-little-shop');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'shop', { timeout: 15000 });
  await expect(tp.getByTestId('shop-view')).toHaveAttribute('data-view', 'seller');
  await expect(sp.getByTestId('shop-view')).toHaveAttribute('data-view', 'buyer');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You’re shopping');
  // His list is English only by default; the seller's console is not on his screen.
  await expect(sp.getByTestId('shop-want')).toHaveCount(2);
  await expect(sp.getByTestId('shop-card').locator('[lang="zh"]')).toHaveCount(0);
  await expect(sp.getByTestId('shop-console')).toHaveCount(0);
  await expect(sp.getByTestId('shop-board-empty')).toBeVisible();

  // The seller puts two things up, names in Chinese.
  await tp.getByTestId('shop-name').fill('water');
  await expect(tp.getByTestId('shop-put')).toBeDisabled();
  await tp.getByTestId('shop-name').fill('矿泉水');
  await tp.getByTestId('shop-price').fill('5');
  await tp.getByTestId('shop-put').click();
  await tp.getByTestId('shop-name').fill('饼干');
  await tp.getByTestId('shop-price').fill('10');
  await tp.getByTestId('shop-put').click();
  await expect(sp.getByTestId('shop-item')).toHaveCount(2, { timeout: 10000 });
  const water = (p: Page) => p.locator('[data-testid="shop-item"][data-name="矿泉水"]');
  const cookie = (p: Page) => p.locator('[data-testid="shop-item"][data-name="饼干"]');

  // Water: he counters 4, she sells at 4.
  await water(sp).getByTestId('shop-counter').fill('4');
  await water(sp).getByTestId('shop-offer').click();
  await expect(water(tp).getByTestId('shop-deal')).toHaveText('🤝 Sell at ¥4', { timeout: 10000 });
  await water(tp).getByTestId('shop-deal').click();
  await expect(water(sp)).toHaveAttribute('data-sold', '4', { timeout: 10000 });
  // Cookies: he counters 8, she says 9, he buys at 9.
  await cookie(sp).getByTestId('shop-counter').fill('8');
  await cookie(sp).getByTestId('shop-offer').click();
  await expect(cookie(tp).getByTestId('shop-trail')).toContainText('¥8', { timeout: 10000 });
  await cookie(tp).getByTestId('shop-counter').fill('9');
  await cookie(tp).getByTestId('shop-offer').click();
  await expect(cookie(sp).getByTestId('shop-deal')).toHaveText('🤝 Buy at ¥9', { timeout: 10000 });
  await cookie(sp).getByTestId('shop-deal').click();
  await expect(cookie(sp)).toHaveAttribute('data-sold', '9', { timeout: 10000 });

  // Each bought thing goes against a line of his list (only he can).
  await expect(water(tp).getByTestId('shop-assign')).toHaveCount(0);
  await water(sp).locator('[data-testid="shop-assign"][data-want="0"]').click();
  await cookie(sp).locator('[data-testid="shop-assign"][data-want="1"]').click();
  await expect(sp.locator('[data-testid="shop-want"][data-got="1"]')).toHaveCount(2, { timeout: 10000 });
  await expect(sp.getByTestId('shop-money')).toContainText('Spent ¥13');

  // Done shopping: scored on both screens.
  await sp.getByTestId('shop-done').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('shop-result-head')).toHaveText('Everything bought for ¥13 — 13% off', { timeout: 10000 });
    await expect(p.getByTestId('activity-stars')).toHaveAttribute('data-stars', '2');
    await expect(p.getByTestId('shop-key')).toContainText('便宜一点儿吧。');
  }
  await tp.getByLabel('Activity controls').click();
  await tp.getByTestId('activity-finish').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-done-score')).toContainText('1 / 1 trip with everything within budget · 13% off on average', { timeout: 10000 });
});
