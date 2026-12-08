import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';

/**
 * 🔢 Numbers (听数字) — docs/VIDEO_CALLS.md "In-call activities → Numbers".
 * Two people in one call: the tutor reads (she sees the number and how to say it), the student types
 * (he sees only the input). Right → +1 and the next number; wrong → she sees what he typed; Skip is a
 * miss; the room's clock ends the round with a summary on both screens; closing keeps the summary.
 * A solo test call shows both sides. The round is shortened through `window.__numbersSeconds`.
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

async function startActivity(page: Page, id: string) {
  await page.getByLabel('More').click();
  await page.getByTestId('menu-activities').click();
  await page.locator(`[data-testid="activity-picker-row"][data-activity="${id}"]`).click();
}

async function seed(request: APIRequestContext, tag: string, name: string) {
  const email = `num-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

/** Type into the number field and press Enter (as the phone's number pad would). */
async function typeAnswer(page: Page, value: string) {
  const input = page.getByTestId('numbers-input');
  await input.fill(value);
  await input.press('Enter');
}

test('numbers: the tutor reads, the student types; right advances, wrong shows on her screen, skip, time up → summary for both', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const tutor = await seed(request, 'tutor', '王老师');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token, { width: 412, height: 915 });
  await joinCall(tp, call.id);
  await joinCall(sp, call.id);

  // The catalogue id other features start it by.
  await startActivity(sp, 'numbers');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'numbers', { timeout: 15000 });
  await expect(tp.getByTestId('activity-role-badge')).toContainText('You read out');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You type');
  for (const p of [tp, sp]) await expect(p.getByTestId('numbers-ready')).toBeVisible();

  // Either picks the level; the student starts a short round.
  await tp.getByTestId('numbers-level-small').click();
  await expect(sp.getByTestId('numbers-level-small')).toHaveAttribute('aria-checked', 'true', { timeout: 10000 });
  await sp.evaluate(() => { (window as unknown as { __numbersSeconds: number }).__numbersSeconds = 20; });
  await sp.getByTestId('numbers-start').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('numbers-play')).toBeVisible({ timeout: 10000 });

  // Asymmetric: she sees the number and its Chinese, never an input; he sees only the input.
  await expect(tp.getByTestId('numbers-shown')).toBeVisible();
  await expect(tp.getByTestId('numbers-hanzi')).not.toBeEmpty();
  await expect(tp.getByTestId('numbers-input')).toHaveCount(0);
  await expect(sp.getByTestId('numbers-shown')).toHaveCount(0);
  await expect(sp.getByTestId('numbers-hanzi')).toHaveCount(0);
  await expect(sp.getByTestId('numbers-input')).toHaveAttribute('inputmode', 'numeric');
  for (const p of [tp, sp]) await expect(p.getByTestId('numbers-clock')).toContainText('⏱ 0:');

  // He types what she reads: right → +1 on both screens and the next number.
  const first = (await tp.getByTestId('numbers-shown').textContent())!.trim();
  await typeAnswer(sp, first);
  for (const p of [tp, sp]) await expect(p.getByTestId('numbers-right')).toHaveText('✓ 1', { timeout: 10000 });
  await expect(sp.getByTestId('numbers-input')).toHaveValue('');

  // Wrong → she sees what he typed; he may try again. She skips it (a miss).
  const second = (await tp.getByTestId('numbers-shown').textContent())!.trim();
  const wrong = second === '100' ? '101' : '100';
  await typeAnswer(sp, wrong);
  await expect(tp.getByTestId('numbers-typed')).toContainText(`typed ${wrong} ✗`, { timeout: 10000 });
  await expect(sp.getByTestId('numbers-feedback')).toContainText('try again');
  await expect(sp.getByTestId('numbers-skip')).toHaveCount(0);
  await tp.getByTestId('numbers-skip').click();
  await expect(tp.getByTestId('numbers-typed')).toHaveCount(0, { timeout: 10000 });

  // The room's clock runs out: a summary on both screens.
  for (const p of [tp, sp]) await expect(p.getByTestId('numbers-summary')).toBeVisible({ timeout: 40000 });
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('numbers-result')).toHaveText('1 / 2 right');
    await expect(p.getByTestId('numbers-line')).toHaveCount(2);
    await expect(p.getByTestId('numbers-line').nth(1)).toContainText(`typed ${wrong} ✗`);
  }
  await expect(sp.getByTestId('activity-score')).toHaveText('✓ 1/2');

  // Play again keeps the level; "Next round at another level" (right on the summary) changes it.
  await expect(sp.getByTestId('numbers-again')).toBeVisible();
  await expect(tp.getByTestId('numbers-next-level-small')).toHaveCount(0); // the level they just played
  await tp.getByTestId('numbers-next-level-hundreds').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('numbers-ready')).toBeVisible({ timeout: 10000 });
  for (const p of [tp, sp]) await expect(p.getByTestId('numbers-level-hundreds')).toHaveAttribute('aria-checked', 'true', { timeout: 10000 });

  // Close: the lesson keeps the summary.
  await tp.getByTestId('activity-close').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveCount(0, { timeout: 10000 });
  const detail = await api<{ activities: { kind: string; summary: { numbers?: { level: string; rounds: number; tried: number; right: number; missed: string[] } } }[] }>(request, `/api/calls/${call.id}`, { token: tutor.token });
  expect(detail.activities).toHaveLength(1);
  expect(detail.activities[0].kind).toBe('numbers');
  expect(detail.activities[0].summary.numbers).toMatchObject({ level: 'small', rounds: 1, tried: 2, right: 1 });
  expect(detail.activities[0].summary.numbers?.missed).toHaveLength(1);
});

test('numbers alone: a solo test call shows the reader and the typer together', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const me = await seed(request, 'solo', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token);
  await joinCall(page, call.id);
  await startActivity(page, 'numbers');
  await expect(page.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'numbers', { timeout: 15000 });
  await expect(page.getByTestId('activity-role')).toHaveText('Both sides');
  await page.getByTestId('numbers-level-price').click();
  await expect(page.getByTestId('numbers-level-price')).toHaveAttribute('aria-checked', 'true', { timeout: 10000 });
  await page.getByTestId('numbers-start').click();
  await expect(page.getByTestId('numbers-reader')).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId('numbers-typer')).toBeVisible();
  const shown = (await page.getByTestId('numbers-shown').textContent())!.trim();
  expect(shown.startsWith('¥')).toBe(true);
  await typeAnswer(page, shown);
  await expect(page.getByTestId('numbers-right')).toHaveText('✓ 1', { timeout: 10000 });
});
