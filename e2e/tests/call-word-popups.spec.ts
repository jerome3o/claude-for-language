import { test, expect, type APIRequestContext } from '@playwright/test';
import { pressJoin } from './fixtures/calls';

/**
 * 🔔 Word pop-ups in a video call (docs/CONVERSATION_HELPER.md "In a video call"): ⋯ → Word pop-ups
 * (per device, off by default). Hermetic: the page sets `window.__callPopupsTest` — no streams, no real
 * Soniox — and feeds finished utterances through `window.__callPopupsHear(role, text)` (the stand-in of
 * hooks/useCallWordPopups.ts; in a real call the other person's audio track is "them", my mic "me").
 * Their unknown word pops up as a card with the ding (call sounds on); mine never; asking twice pops
 * the word I'm missing (the worker's E2E stand-in); the review page lists the call's words.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

test.use({
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  },
});

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

test('word pop-ups in a call: off by default, their unknown words pop up, the review lists them', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const email = `popups-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const call = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token, data: {} });

  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 412, height: 915 } });
  await ctx.addInitScript(() => {
    const w = window as unknown as { __callChimes: string[]; __callPopupsTest?: boolean };
    w.__callChimes = [];
    w.__callPopupsTest = true;
  });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await page.goto(`/calls/${call.call.id}`);
  await expect(page.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
  await page.getByTestId('record-toggle').uncheck();
  await pressJoin(page);

  // Off by default: nothing is listening.
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByTestId('menu-word-popups')).toHaveText('🔕 Word pop-ups: off');
  expect(await page.evaluate(() => typeof (window as unknown as { __callPopupsHear?: unknown }).__callPopupsHear)).toBe('undefined');
  await page.getByTestId('menu-word-popups').click();
  const hear = (role: 'me' | 'them', text: string) =>
    page.evaluate(([r, t]) => (window as unknown as { __callPopupsHear: (r: string, t: string) => void }).__callPopupsHear(r, t), [role, text] as const);
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __callPopupsHear?: unknown }).__callPopupsHear), { timeout: 15_000 }).toBe('function');

  // Their word → a card with the ding.
  await hear('them', '这个可以报销。');
  const card = page.getByTestId('call-word-popup');
  await expect(card).toHaveAttribute('data-hanzi', '报销', { timeout: 5000 });
  await expect(card).toContainText('New word');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __callChimes: string[] }).__callChimes)).toContain('conversation_ding');
  await card.click();

  // Asking twice → the word I'm missing, at once.
  await hear('me', 'receipt 怎么说？');
  await hear('them', '你说什么？');
  await hear('me', 'receipt 中文怎么说？');
  await expect(page.getByTestId('call-word-popup')).toHaveAttribute('data-hanzi', '发票', { timeout: 5000 });

  // The switch is remembered on this device.
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByTestId('menu-word-popups')).toHaveText('🔔 Word pop-ups: on');
  await page.keyboard.press('Escape');

  // The review page: the call's words.
  await page.goto(`/calls/${call.call.id}/review`);
  const section = page.getByTestId('review-popup-words');
  await expect(section).toBeVisible({ timeout: 20_000 });
  await expect(section.getByTestId('conversation-word')).toHaveCount(2);
  await expect(section.getByTestId('conversation-word').first()).toHaveAttribute('data-hanzi', '报销');
  await expect
    .poll(async () => (await api<{ words: Array<{ hanzi: string }> }>(request, `/api/conversation-sessions/call-words?call_id=${call.call.id}`, { token })).words.map((w) => w.hanzi), { timeout: 15_000 })
    .toEqual(['报销', '发票']);
});
