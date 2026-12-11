import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';
import { pickGame } from './fixtures/games-menu';

/**
 * 👉 Show me (指一指) — docs/VIDEO_CALLS.md "In-call activities → Show me". Two people in one call: the student starts
 * the game; the tutor is the caller (the level's card, EN / 中文), starts the clock and marks each prompt ✓ / ✗; the
 * student only ever sees the big 👂 Listen screen (no prompt text) with the clock and the marks; at the end of the
 * level both see every prompt in Chinese, the ★ and the score; the next level starts ready again; the summary keeps it.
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
  const email = `sm-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

test('show me: the caller reads and marks against the clock, the doer only sees Listen; the answer key and ★ for both', async ({ browser, request }) => {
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

  // The student starts it from the games menu (练习 / search); the tutor calls, he does.
  await sp.getByLabel('More').click();
  await sp.getByTestId('menu-activities').click();
  await pickGame(sp, 'showme-beginner');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'showme', { timeout: 15000 });
  await expect(tp.getByTestId('showme-view')).toHaveAttribute('data-view', 'caller');
  await expect(sp.getByTestId('showme-view')).toHaveAttribute('data-view', 'doer');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You listen and do it');
  await expect(tp.getByTestId('activity-role-badge')).toContainText('You read it out');

  // Ready: only the caller can start the clock; the doer gets ready to listen.
  await expect(sp.getByTestId('showme-listen')).toHaveAttribute('data-ready', '1');
  await expect(sp.getByTestId('showme-go')).toHaveCount(0);
  await tp.getByTestId('showme-go').click();

  // Playing: the caller sees the prompt in Chinese (EN shows English only); the doer sees no prompt text at all.
  await expect(tp.getByTestId('showme-prompt')).toContainText('找一个红色的东西。', { timeout: 10000 });
  await expect(tp.getByTestId('showme-clock')).toContainText(/[12]:\d\d/);
  await tp.getByTestId('showme-lang-en').click();
  await expect(tp.getByTestId('showme-prompt')).toHaveText('Find something red.');
  await tp.getByTestId('showme-lang-zh').click();
  await expect(sp.getByTestId('showme-listen')).toContainText('Listen');
  await expect(sp.getByTestId('showme-view')).not.toContainText('红色');
  await expect(sp.getByTestId('showme-view')).not.toContainText('Find something');
  await expect(sp.getByTestId('showme-ok')).toHaveCount(0);

  // Mark them: 6 ✓, one ✗ — the doer's dots follow live.
  for (let i = 0; i < 7; i++) {
    await expect(sp.getByTestId('showme-doer-step')).toContainText(`Number ${i + 1} of 7`, { timeout: 10000 });
    await tp.getByTestId(i === 2 ? 'showme-no' : 'showme-ok').click();
  }

  // The level's end on both screens: the score, ★★ (6/7), every prompt in Chinese with its mark.
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('showme-result-head')).toHaveText('6 / 7 done', { timeout: 10000 });
    await expect(p.getByTestId('activity-stars')).toHaveAttribute('data-stars', '2');
    await expect(p.getByTestId('showme-key').locator('li')).toHaveCount(7);
    await expect(p.getByTestId('showme-key')).toContainText('拿一个圆的东西。');
    await expect(p.getByTestId('showme-key').locator('li[data-mark="no"]')).toHaveCount(1);
  }

  // Next level: ready again; the student stops it early from the Listen screen.
  await sp.getByTestId('activity-next').click();
  await expect(tp.getByTestId('showme-go')).toBeVisible({ timeout: 10000 });
  await tp.getByTestId('showme-go').click();
  await tp.getByTestId('showme-ok').click();
  await sp.getByTestId('showme-doer-stop').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('showme-result-head')).toHaveText('1 / 7 done', { timeout: 10000 });

  // End: the summary for both; kept with the lesson.
  await tp.getByLabel('Activity controls').click();
  await tp.getByTestId('activity-finish').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-done-score')).toContainText('7 / 14 done right over 2 levels', { timeout: 10000 });
});
