import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';
import { pickGame } from './fixtures/games-menu';

/**
 * 🕘 A history per game (docs/VIDEO_CALLS.md "🕘 Game history"). He plays 🧾 Paying the bill with his tutor in a call
 * (English in round 1 → the round loses a ⭐; his mic "heard" through the stand-in `window.__gameEnglishSay`); the
 * after-the-call job writes the feedback. Then, in the games menu (here from 🤝 Games in person, the same menu):
 * "Game feedback to go over (2)", the dot on 吃饭 and on the game's 🕘 History; the history shows the play (date, "📞 Call
 * with 王老师", ★ with −1 ⭐ for English) and its items; "✓ Got it" (and Undo) — the second one OFFLINE, sent when back
 * online; the cached history opens offline. The tutor sees it read-only on the student page.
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
  const email = `gh-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

async function say(page: Page, text: string) {
  await page.waitForFunction(() => typeof (window as unknown as { __gameEnglishSay?: unknown }).__gameEnglishSay === 'function', null, { timeout: 15000 });
  await page.evaluate((t) => (window as unknown as { __gameEnglishSay: (x: string) => void }).__gameEnglishSay(t), text);
}

async function endRound(tp: Page) {
  const ids = await tp.getByTestId('bill-tick').evaluateAll((els) => els.map((e) => e.getAttribute('data-id') ?? ''));
  for (const id of ids) {
    const t = tp.locator(`[data-testid="bill-tick"][data-id="${id}"]`);
    await t.click();
    await expect(t).toHaveAttribute('aria-pressed', 'true', { timeout: 10000 });
  }
  await tp.getByTestId('bill-end-a').click();
}

async function openMenu(page: Page) {
  await page.goto('/in-person');
  await page.getByTestId('in-person-pick').click();
  await expect(page.getByTestId('activity-picker')).toBeVisible({ timeout: 15000 });
}

test('game history: each play with its feedback, Got it (offline too), the dots, the tutor’s read-only view', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const tutor = await seed(request, 'tutor', '王老师');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token, { width: 412, height: 915 });
  await joinCall(tp, call.id);
  await joinCall(sp, call.id);

  await sp.getByLabel('More').click();
  await sp.getByTestId('menu-activities').click();
  await pickGame(sp, 'bill-dinner');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'bill', { timeout: 15000 });
  await say(sp, '我们一起去吧');
  await say(sp, 'how do you say my treat');
  await endRound(tp);
  await expect(sp.getByTestId('game-round-verdict')).toHaveAttribute('data-verdict', 'later', { timeout: 15000 });
  await sp.getByTestId('activity-next').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('bill-view')).toHaveAttribute('data-round', '1', { timeout: 10000 });
  await say(sp, '这次我请客');
  await endRound(tp);
  await expect(sp.getByTestId('game-round-verdict')).toHaveAttribute('data-verdict', 'good', { timeout: 15000 });
  await api(request, '/api/test/game-feedback', { method: 'POST', data: { call_id: call.id } });
  await tp.goto('/');

  // The menu: "to go over (2)", the dot on 吃饭.
  await openMenu(sp);
  const picker = sp.getByTestId('activity-picker');
  await expect(picker.getByTestId('games-go-over-count')).toHaveText('2', { timeout: 20000 });
  await expect(picker.locator('[data-testid="games-cat"][data-category="food"]').getByTestId('games-cat-go-over')).toHaveText('2');

  // The list of everything to go over: Got it on the English one → 1 left (it stays, with Undo).
  await picker.getByTestId('games-go-over').click();
  const list = picker.getByTestId('games-go-over-list');
  await expect(list.getByTestId('game-feedback-item')).toHaveCount(2);
  const english = list.locator('[data-testid="game-feedback-item"][data-kind="english"]');
  await expect(english).toContainText('这个用中文怎么说？');
  await english.getByTestId('game-feedback-got-it').click();
  await expect(english).toHaveAttribute('data-resolved', '1');
  await expect(list).toContainText('1 left');
  await expect.poll(async () => (await api<{ feedback: { kind: string; resolved: boolean }[] }>(request, '/api/me/game-history', { token: student.token })).feedback.find((i) => i.kind === 'english')?.resolved, { timeout: 15000 }).toBe(true);

  // The game's history from its row: the play, ★ with −1 ⭐ for English, its items.
  await picker.getByTestId('games-back').click();
  await picker.locator('[data-testid="games-cat"][data-category="food"]').click();
  const row = picker.locator('[data-testid="game-row"][data-activity="bill-dinner"]');
  await expect(row.getByTestId('game-to-go-over')).toHaveText('1');
  await row.getByTestId('game-history-open').click();
  const hist = picker.getByTestId('game-history');
  const play = hist.getByTestId('game-play');
  await expect(play).toHaveCount(1);
  await expect(play).toHaveAttribute('data-source', 'call');
  await expect(play).toContainText('📞 Call with 王老师');
  await expect(play.getByTestId('game-play-stars')).toContainText('−1 ⭐ for English');
  await expect(play).toContainText('1 round said naturally');
  const speech = play.locator('[data-testid="game-feedback-item"][data-kind="speech"]');
  await expect(speech).toContainText('我们一起去吃饭吧。');

  // Offline: Got it is kept on the device; the history opens from the cache; back online it is sent.
  await sp.context().setOffline(true);
  await speech.getByTestId('game-feedback-got-it').click();
  await expect(speech).toHaveAttribute('data-resolved', '1');
  await picker.getByTestId('games-back').click();
  await picker.getByTestId('games-back').click();
  await expect(picker.getByTestId('games-go-over')).toHaveCount(0);
  await sp.getByLabel('Close').first().click();
  await sp.getByTestId('in-person-pick').click();
  await picker.locator('[data-testid="games-cat"][data-category="food"]').click();
  await picker.locator('[data-testid="game-row"][data-activity="bill-dinner"]').getByTestId('game-history-open').click();
  await expect(picker.getByTestId('game-play')).toContainText('📞 Call with 王老师');
  expect((await api<{ feedback: { kind: string; resolved: boolean }[] }>(request, '/api/me/game-history', { token: student.token })).feedback.find((i) => i.kind === 'speech' && !i.resolved)).toBeTruthy();
  await sp.context().setOffline(false);
  await expect
    .poll(async () => (await api<{ feedback: { kind: string; status: string; natural: boolean | null; resolved: boolean }[] }>(request, '/api/me/game-history', { token: student.token })).feedback.filter((i) => i.status === 'done' && !i.resolved && !(i.kind === 'speech' && i.natural)).length, { timeout: 30000 })
    .toBe(0);

  // The tutor's student page: read-only.
  await tp.goto(`/connections/${rel.data.id}`);
  const section = tp.getByTestId('tutor-game-history');
  await expect(section).toBeVisible({ timeout: 20000 });
  await section.getByTestId('tutor-game').first().locator('summary').click();
  await expect(section.getByTestId('tutor-game-play')).toContainText('📞 Call with 王老师');
  await expect(section.getByTestId('game-feedback-item')).toHaveCount(2);
  await expect(section).toContainText('✓ Gone over');
  await expect(section.getByTestId('game-feedback-got-it')).toHaveCount(0);
});
