import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';
import { pickGame } from './fixtures/games-menu';

/**
 * 🇨🇳 Chinese only: the game English check (docs/VIDEO_CALLS.md "🇨🇳 Chinese only: the English check").
 * Two people in a call play 🧾 Paying the bill with the games menu's switch ON (the default). Hermetic: the pages set
 * `window.__gameEnglishTest` — no mic stream; `window.__gameEnglishSay(text)` feeds a sentence as Soniox tokens
 * (Han = zh, Latin = en) through the shared rule. "OK" alone is not counted; "how do you say" is → both screens show
 * 🇬🇧 English used ×1, the round's stars lose one (−1 ⭐ for English), the best keeps the reduced stars; "That wasn't
 * English" (the tutor) gives the star back on both screens and in the best. A game started with the switch OFF
 * ignores English.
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
  await ctx.addInitScript(() => {
    (window as unknown as { __gameEnglishTest?: boolean }).__gameEnglishTest = true;
  });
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
  const email = `ge-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

async function openMenu(page: Page) {
  await page.getByLabel('More').click();
  await page.getByTestId('menu-activities').click();
  await expect(page.getByTestId('activity-picker')).toBeVisible({ timeout: 10000 });
}

/** Say something on this page's "mic" (the stand-in feed). Waits for the check to be listening. */
async function say(page: Page, text: string) {
  await page.waitForFunction(() => typeof (window as unknown as { __gameEnglishSay?: unknown }).__gameEnglishSay === 'function', null, { timeout: 15000 });
  await page.evaluate((t) => (window as unknown as { __gameEnglishSay: (x: string) => void }).__gameEnglishSay(t), text);
}

const tick = (page: Page, id: string) => page.locator(`[data-testid="bill-tick"][data-id="${id}"]`);

test('Chinese only: English in a round is flagged on both screens and costs a star; “That wasn’t English” gives it back', async ({ browser, request }) => {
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

  // The games menu: 🇨🇳 Chinese only is ON by default.
  await openMenu(sp);
  await expect(sp.getByTestId('games-chinese-only')).toContainText('Chinese only');
  await expect(sp.getByTestId('games-chinese-only-switch')).toBeChecked();
  await pickGame(sp, 'bill-dinner');
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'bill', { timeout: 15000 });
    await expect(p.getByTestId('activity-chinese-only')).toBeVisible();
  }

  // A filler alone is not counted; an English question is — on both screens.
  await say(sp, 'OK 好的');
  await say(sp, '这个 how do you say 杯子');
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('game-english')).toHaveAttribute('data-count', '1', { timeout: 10000 });
    await expect(p.getByTestId('game-english-flag')).toContainText('English used ×1');
    await expect(p.getByTestId('game-english-line')).toContainText('how do you say');
  }
  await expect(sp.getByTestId('game-english-line')).toContainText('you');
  await expect(tp.getByTestId('game-english-line')).toContainText('Jerome');

  // She ticks all four strategies (★★★) and ends: the round shows ★★ and −1 ⭐ for English.
  const ids = await tp.getByTestId('bill-tick').evaluateAll((els) => els.map((e) => e.getAttribute('data-id') ?? ''));
  expect(ids).toHaveLength(4);
  for (const id of ids) {
    await tick(tp, id).click();
    await expect(tick(tp, id)).toHaveAttribute('aria-pressed', 'true', { timeout: 10000 });
  }
  await tp.getByTestId('bill-end-a').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('activity-stars')).toHaveAttribute('data-stars', '2', { timeout: 10000 });
    await expect(p.getByTestId('activity-english-penalty')).toContainText('−1 ⭐ for English');
  }
  // After the check, English no longer counts (the round is over).
  await say(sp, 'well played everyone');
  await expect(sp.getByTestId('game-english')).toHaveAttribute('data-count', '1');
  let bests = await api<{ bests: { activity_id: string; best_stars: number }[] }>(request, `/api/calls/${call.id}/game-bests`, { token: student.token });
  expect(bests.bests).toEqual([expect.objectContaining({ activity_id: 'bill-dinner', best_stars: 2 })]);

  // “That wasn't English” (the tutor): the star comes back on both screens and in the best.
  await tp.getByTestId('game-english-dismiss').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('game-english-line')).toHaveAttribute('data-dismissed', '1', { timeout: 10000 });
    await expect(p.getByTestId('activity-stars')).toHaveAttribute('data-stars', '3');
    await expect(p.getByTestId('activity-english-penalty')).toHaveCount(0);
  }
  bests = await api<{ bests: { activity_id: string; best_stars: number }[] }>(request, `/api/calls/${call.id}/game-bests`, { token: student.token });
  expect(bests.bests).toEqual([expect.objectContaining({ activity_id: 'bill-dinner', best_stars: 3 })]);

  // Switch OFF, start again: English is not checked.
  await openMenu(sp);
  await sp.getByTestId('games-chinese-only-switch').uncheck();
  await pickGame(sp, 'bill-dinner');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-chinese-only')).toHaveCount(0, { timeout: 15000 });
  // (The student's mic still listens — 🎲 game feedback — but English is no longer flagged.)
  await say(sp, '这个 how do you say 杯子');
  await sp.waitForTimeout(1500);
  for (const p of [tp, sp]) await expect(p.getByTestId('game-english')).toHaveCount(0);
});
