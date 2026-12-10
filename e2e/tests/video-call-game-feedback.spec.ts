import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';
import { pickGame } from './fixtures/games-menu';

/**
 * 🎲 Game feedback (docs/VIDEO_CALLS.md "Game feedback: a quick ✓ now, the details after the call"). Two people play
 * 🧾 Paying the bill; the student's page feeds what his mic "heard" through the stand-in (`window.__gameEnglishSay`).
 * Each round's end shows the student a ✓ "Good — move on" (the instant read is clean) or ● "Feedback after the call"
 * (unsure / English) — never on the tutor's screen. The after-the-call job (run at once through /api/test/game-feedback,
 * the stand-in answers) writes the feedback; the call review page shows it to both: "heard as", a more natural way, the
 * English with how to say it in Chinese, the fine rounds folded.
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
  const email = `gf-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

async function say(page: Page, text: string) {
  await page.waitForFunction(() => typeof (window as unknown as { __gameEnglishSay?: unknown }).__gameEnglishSay === 'function', null, { timeout: 15000 });
  await page.evaluate((t) => (window as unknown as { __gameEnglishSay: (x: string) => void }).__gameEnglishSay(t), text);
}

/** The friend ticks every strategy of the round and says the guest paid. */
async function endRound(tp: Page) {
  const ids = await tp.getByTestId('bill-tick').evaluateAll((els) => els.map((e) => e.getAttribute('data-id') ?? ''));
  for (const id of ids) {
    const t = tp.locator(`[data-testid="bill-tick"][data-id="${id}"]`);
    await t.click();
    await expect(t).toHaveAttribute('aria-pressed', 'true', { timeout: 10000 });
  }
  await tp.getByTestId('bill-end-a').click();
}

test('game feedback: a quick ✓ / ● at each round’s end for the student, the details after, on the lesson page for both', async ({ browser, request }) => {
  test.setTimeout(200_000);
  const tutor = await seed(request, 'tutor', '王老师');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token);
  await joinCall(tp, call.id);
  await joinCall(sp, call.id);

  await sp.getByLabel('More').click();
  await sp.getByTestId('menu-activities').click();
  await pickGame(sp, 'bill-dinner');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'bill', { timeout: 15000 });

  // Round 1: something the instant read isn't sure about + English → ● on his screen only.
  await say(sp, '我们一起去吧');
  await say(sp, 'how do you say my treat');
  await endRound(tp);
  await expect(sp.getByTestId('game-round-verdict')).toHaveAttribute('data-verdict', 'later', { timeout: 15000 });
  await expect(sp.getByTestId('game-round-verdict')).toContainText('Feedback after the call');
  await expect(tp.getByTestId('game-round-verdict')).toHaveCount(0);

  // Round 2: clean Chinese → ✓ Good — move on.
  await sp.getByTestId('activity-next').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('bill-view')).toHaveAttribute('data-round', '1', { timeout: 10000 });
  await say(sp, '这次我请客');
  await endRound(tp);
  await expect(sp.getByTestId('game-round-verdict')).toHaveAttribute('data-verdict', 'good', { timeout: 15000 });
  await expect(sp.getByTestId('game-round-verdict')).toContainText('Good — move on');

  // The lesson page: being written…, then (the job, run now) the feedback — for him and for her.
  // (Leaving the call ends the game, which queues the job too — the test route just doesn't wait for the queue.)
  const before = await api<{ game_feedback: { status: string }[] }>(request, `/api/calls/${call.id}`, { token: student.token });
  expect(before.game_feedback.map((g) => g.status).sort()).toEqual(['clean', 'pending', 'pending']);
  await sp.goto(`/calls/${call.id}/review`);
  await api(request, '/api/test/game-feedback', { method: 'POST', data: { call_id: call.id } });
  for (const p of [sp, tp]) {
    if (p === tp) await tp.goto(`/calls/${call.id}/review`);
    else await sp.reload();
    await expect(p.getByTestId('game-feedback-headline')).toContainText('Game feedback ready · 2 to look at', { timeout: 20000 });
    const speech = p.locator('[data-testid="game-feedback-item"][data-kind="speech"]');
    await expect(speech).toContainText('我们一起去吧');
    await expect(speech.getByTestId('game-feedback-better')).toContainText('我们一起去吃饭吧。');
    await expect(speech.getByTestId('game-feedback-better')).toContainText('Wǒmen yìqǐ qù chīfàn ba.');
    const english = p.locator('[data-testid="game-feedback-item"][data-kind="english"]');
    await expect(english).toContainText('how do you say my treat');
    await expect(english.getByTestId('game-feedback-better')).toContainText('这个用中文怎么说？');
    await expect(p.getByTestId('game-feedback-fine')).toContainText('1 said naturally');
  }
});
