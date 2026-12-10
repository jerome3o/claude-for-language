import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';

/**
 * 🧾 Fighting to pay the bill (抢着买单) — docs/VIDEO_CALLS.md "In-call activities → Paying the bill".
 * Two people in one call: the student has 3–4 strategies / gestures in English (EN / 中文 switch: English only by default),
 * the tutor plays the friend from a Chinese console, ticks what he pulls off in Chinese (it lights up on his
 * card) and says who paid; both see the result and the answer key; the summary shows the key for the game.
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
  const email = `bl-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

const strat = (page: Page, id: string) => page.locator(`[data-testid="bill-strategy"][data-id="${id}"]`);
const tick = (page: Page, id: string) => page.locator(`[data-testid="bill-tick"][data-id="${id}"]`);

test('paying the bill: strategies in English (EN / 中文), the friend ticks and ends, the answer key; started from 📋 This lesson', async ({ browser, request }) => {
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

  // 📋 This lesson lists the game as an extra ("If there’s time"); it never counts in the 0/3.
  await expect(tp.getByTestId('lesson-plan-chip')).toContainText('0/3', { timeout: 15000 });
  await tp.getByTestId('lesson-plan-chip').click();
  await expect(tp.getByTestId('lesson-plan-extras')).toContainText('Fight to pay the bill');
  await tp.getByTestId('lesson-plan-start-bill').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'bill', { timeout: 15000 });
  await expect(sp.getByTestId('bill-view')).toHaveAttribute('data-view', 'guest');
  await expect(tp.getByTestId('bill-view')).toHaveAttribute('data-view', 'friend');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You try to pay');

  // The guest: 4 strategies, EN by default — English only (no 💡 peeks any more); 中文 shows them in Chinese; no console.
  await expect(sp.getByTestId('bill-strategy')).toHaveCount(4);
  await expect(sp.getByTestId('bill-goal')).toContainText('Make sure YOU pay');
  await expect(sp.getByTestId('bill-card').locator('[lang="zh"], .bk-py')).toHaveCount(0);
  await expect(sp.getByTestId('bill-peek')).toHaveCount(0);
  await expect(sp.getByTestId('bill-console')).toHaveCount(0);
  await sp.getByTestId('bill-lang-zh').click();
  await expect(strat(sp, 'insist')).toContainText('这次我请！');
  await expect(strat(sp, 'insist').locator('.bk-card-en')).toHaveCount(0);
  await sp.getByTestId('bill-lang-en').click();
  await expect(strat(sp, 'grab').locator('.bk-hz')).toHaveCount(0);
  // The friend: the stance and the tick list in Chinese; the guest can't tick or end.
  await expect(tp.getByTestId('bill-stance')).toContainText('你是小李');
  await expect(tp.getByTestId('bill-tick')).toHaveCount(4);
  await expect(sp.getByTestId('bill-tick')).toHaveCount(0);
  await expect(sp.getByTestId('bill-end-row')).toHaveCount(0);

  // She ticks what he pulls off: it lights up on his card at once.
  await tick(tp, 'insist').click();
  await tick(tp, 'thanks').click();
  await expect(strat(sp, 'insist')).toHaveAttribute('data-used', '1', { timeout: 10000 });
  await expect(strat(sp, 'thanks')).toHaveAttribute('data-used', '1');
  await tick(tp, 'thanks').click();
  await expect(strat(sp, 'thanks')).toHaveAttribute('data-used', '0', { timeout: 10000 });
  await tick(tp, 'grab').click();
  await tp.getByTestId('bill-end-a').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('bill-result')).toHaveAttribute('data-payer', 'a', { timeout: 10000 });
    await expect(p.getByTestId('bill-result')).toHaveAttribute('data-goal', '1');
    await expect(p.getByTestId('bill-result-sub')).toContainText('2 / 4');
    await expect(p.getByTestId('bill-key')).toContainText('我已经买好单了。');
  }
  await expect(sp.getByTestId('bill-result')).toContainText('You paid');
  await expect(tp.getByTestId('bill-result')).toContainText('They paid');
  // The extra ticked itself; still 0/3.
  await expect(tp.getByTestId('lesson-plan-chip')).toContainText('0/3');

  // Next situation: the friend's parents — he should let them pay. She ends it with "I paid".
  await sp.getByTestId('activity-next').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('bill-view')).toHaveAttribute('data-round', '1', { timeout: 10000 });
  await expect(sp.getByTestId('bill-goal')).toContainText('accept graciously');
  await tick(tp, 'accept').click();
  await tp.getByTestId('bill-end-b').click();
  await expect(sp.getByTestId('bill-result')).toHaveAttribute('data-goal', '1', { timeout: 10000 });

  // End: the summary for both, with the Chinese of every strategy (the answer key).
  await tp.getByTestId('activity-menu').click();
  await tp.getByTestId('activity-finish').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('activity-done-score')).toContainText('2 / 2 ended your way', { timeout: 10000 });
    await expect(p.getByTestId('bill-key-all')).toContainText('我们AA吧。');
    await expect(p.getByTestId('bill-key-all')).toContainText('上次是你请的，这次该我了。');
  }
  await tp.getByTestId('activity-done-close').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveCount(0, { timeout: 10000 });
  const detail = await api<{ activities: { kind: string; summary: { bill?: Record<string, unknown> } }[]; lesson_plan?: { items: { id: string; done: unknown }[] } }>(request, `/api/calls/${call.id}`, { token: tutor.token });
  expect(detail.activities).toHaveLength(1);
  expect(detail.activities[0].summary.bill).toMatchObject({ rounds: 2, won: 2, used: 3, total: 8 });
});
