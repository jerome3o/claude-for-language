import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pickGame } from './fixtures/games-menu';
import { pressJoin } from './fixtures/calls';

/**
 * 💰 Haggling at a market (讨价还价) — docs/VIDEO_CALLS.md "In-call activities → Haggling".
 * Two people in one call: the student buys with an English card (aim, walk-away price, tactic; EN / 中文 switch for the
 * Chinese), the tutor sells from a Chinese console (opening price, secret lowest price). Both see one live price
 * board; a deal ends the round with a score and the answer key on both screens; a walk-away ends the next; the
 * lesson keeps the summary. A solo test call shows both sides.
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

async function startActivity(page: Page, id: string) {
  await page.getByLabel('More').click();
  await page.getByTestId('menu-activities').click();
  await pickGame(page, id);
}

async function seed(request: APIRequestContext, tag: string, name: string) {
  const email = `hg-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

async function offer(page: Page, price: number) {
  await page.getByTestId('haggle-input').fill(String(price));
  await page.getByTestId('haggle-offer').click();
}

test('haggling: a live price board for both, a deal scored with the answer key, a walk-away; close keeps the summary', async ({ browser, request }) => {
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

  await startActivity(sp, 'haggle-night-market');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'haggle', { timeout: 15000 });
  await expect(sp.getByTestId('haggle-view')).toHaveAttribute('data-view', 'buyer');
  await expect(tp.getByTestId('haggle-view')).toHaveAttribute('data-view', 'vendor');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You’re buying');
  await expect(tp.getByTestId('activity-role-badge')).toContainText('You’re selling');
  // Asymmetric: the buyer has the English card, never the console's secret lowest price; the vendor has the console.
  await expect(sp.getByTestId('haggle-card')).toHaveAttribute('data-lang', 'en');
  await expect(sp.getByTestId('haggle-card-aim')).toContainText('¥60');
  await expect(sp.getByTestId('haggle-card-tactic')).toContainText('Act shocked at the price');
  await expect(sp.getByTestId('haggle-console')).toHaveCount(0);
  await expect(sp.getByTestId('haggle-card').locator('[lang="zh"], .bk-py')).toHaveCount(0);
  await sp.getByTestId('haggle-lang-zh').click();
  await expect(sp.getByTestId('haggle-card')).toContainText('太贵了！');
  await sp.getByTestId('haggle-lang-en').click();
  await expect(sp.getByTestId('haggle-card').locator('[lang="zh"]')).toHaveCount(0);
  await expect(tp.getByTestId('haggle-card')).toHaveCount(0);
  await expect(tp.getByTestId('haggle-floor')).toContainText('¥50');

  // The vendor opens at the list price; offers go back and forth on the board both see.
  await tp.getByTestId('haggle-open').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('haggle-board-b')).toHaveAttribute('data-price', '120', { timeout: 10000 });
  await expect(sp.getByTestId('haggle-board-b')).toContainText('一百二十块');
  // The vendor can't accept their own price; the buyer can.
  await expect(tp.getByTestId('haggle-deal')).toHaveCount(0);
  await expect(sp.getByTestId('haggle-deal')).toContainText('¥120');
  await offer(sp, 40);
  await expect(tp.getByTestId('haggle-board-a')).toHaveAttribute('data-price', '40', { timeout: 10000 });
  await offer(tp, 70);
  await offer(sp, 55);
  await offer(tp, 60);
  await expect(sp.getByTestId('haggle-trail').locator('li')).toHaveCount(5, { timeout: 10000 });
  await sp.getByTestId('haggle-deal').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('haggle-result')).toHaveAttribute('data-price', '60', { timeout: 10000 });
    await expect(p.getByTestId('haggle-result')).toContainText('★★★');
    await expect(p.getByTestId('haggle-result-sub')).toContainText('86%');
    await expect(p.getByTestId('haggle-key')).toContainText('便宜点儿吧。');
  }
  await expect(sp.getByTestId('activity-score')).toHaveText('✓ 1/1');
  // 🎲 Haggling's ★★★ are the round's stars.
  await expect(sp.getByTestId('activity-stars')).toHaveAttribute('data-stars', '3');
  await expect(sp.getByTestId('activity-new-best')).toBeVisible();
  // After the deal the buyer's card shows both languages — the answer key.
  await expect(sp.getByTestId('haggle-card')).toHaveAttribute('data-lang', 'both');

  // Next thing: the fans. The buyer walks away.
  await tp.getByTestId('activity-next').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('haggle-view')).toHaveAttribute('data-round', '1', { timeout: 10000 });
  await expect(sp.getByTestId('haggle-board-b')).toHaveAttribute('data-price', '');
  await expect(tp.getByTestId('haggle-walk')).toHaveCount(0);
  await offer(tp, 70);
  await sp.getByTestId('haggle-walk').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('haggle-result')).toHaveAttribute('data-outcome', 'walk', { timeout: 10000 });
  await expect(sp.getByTestId('haggle-result-sub')).toContainText('¥40');

  // Close: the tile goes for both; the lesson keeps the summary.
  await tp.getByTestId('activity-close').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveCount(0, { timeout: 10000 });
  const detail = await api<{ activities: { kind: string; summary: { haggle?: Record<string, unknown> } }[] }>(request, `/api/calls/${call.id}`, { token: tutor.token });
  expect(detail.activities).toHaveLength(1);
  expect(detail.activities[0].kind).toBe('haggle');
  expect(detail.activities[0].summary.haggle).toMatchObject({ market: '夜市', rounds: 2, deals: 1, on_target: 1, walked: 1, avg_pct: 86 });
});

test('haggling alone: a solo test call shows the card and the console, and plays both sides', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const me = await seed(request, 'solo', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token);
  await joinCall(page, call.id);
  await startActivity(page, 'haggle-antiques');
  await expect(page.getByTestId('haggle-view')).toHaveAttribute('data-view', 'solo', { timeout: 15000 });
  await expect(page.getByTestId('haggle-solo-buyer')).toBeVisible();
  await expect(page.getByTestId('haggle-solo-vendor')).toBeVisible();
  await expect(page.getByTestId('activity-role')).toHaveText('Both sides');
  // Alone, the offer row takes turns: the vendor opens, then the buyer offers.
  await expect(page.getByTestId('haggle-offer-row')).toHaveAttribute('data-side', 'b');
  await page.getByTestId('haggle-open').click();
  await expect(page.getByTestId('haggle-offer-row')).toHaveAttribute('data-side', 'a', { timeout: 10000 });
  await offer(page, 110);
  await expect(page.getByTestId('haggle-board-a')).toHaveAttribute('data-price', '110', { timeout: 10000 });
  await page.getByTestId('haggle-deal').click();
  await expect(page.getByTestId('haggle-result')).toHaveAttribute('data-price', '110', { timeout: 10000 });
});
