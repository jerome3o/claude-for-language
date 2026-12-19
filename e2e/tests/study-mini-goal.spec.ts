import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what this test is about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));

/**
 * 🎯 Mini goals in the study session (docs/STUDY_SESSION.md "Mini goals"; shared/study/miniGoal.ts). With the setting at
 * every 10 cards: the top bar's thin bar fills 1 … 9 / 10, the 10th rating shows the milestone's card ("🎯 10 done ·
 * 1 chunk today · N left today") in place of the next card, Keep going brings the card back and the bar starts over.
 * Everything is on the device (no request during the session is needed for it).
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

async function api<T = unknown>(
  request: APIRequestContext,
  path: string,
  opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {},
): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

const WORDS: Array<[string, string, string]> = [
  ['打算', 'dǎsuàn', 'to plan'],
  ['周末', 'zhōumò', 'weekend'],
  ['电影', 'diànyǐng', 'film'],
  ['公园', 'gōngyuán', 'park'],
  ['爬山', 'páshān', 'to go hiking'],
  ['朋友', 'péngyou', 'friend'],
  ['餐厅', 'cāntīng', 'restaurant'],
  ['咖啡', 'kāfēi', 'coffee'],
  ['天气', 'tiānqì', 'weather'],
  ['下雨', 'xià yǔ', 'to rain'],
  ['休息', 'xiūxi', 'to rest'],
  ['散步', 'sànbù', 'to take a walk'],
];

/** Reveal whatever card is up and rate it Easy (a new card goes straight to review: it leaves today's queue). */
async function rateEasy(page: Page) {
  const reveal = page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first();
  await expect(reveal).toBeVisible({ timeout: 30000 });
  await reveal.click();
  const easy = page.getByRole('button', { name: /^Easy/ }).first();
  await expect(easy).toBeVisible({ timeout: 10000 });
  // The ratings can ignore a tap that comes right as the back appears: tap again until the card has gone.
  await expect(async () => {
    if (await easy.isVisible()) await easy.dispatchEvent('click');
    await expect(easy).toBeHidden({ timeout: 1500 });
  }).toPass({ timeout: 15000 });
}

test('every 10 cards: the bar fills, the 10th rating shows the milestone card, Keep going continues', async ({ page, request }) => {
  const email = `mini-goal-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Mini goal learner' } });
  const token = auth.session_token;
  // The setting (per account): every 10 cards.
  expect(await api(request, '/api/profile/mini-goal', { method: 'PUT', token, data: { mini_goal: 10 } })).toEqual({ mini_goal: 10 });
  await api(request, '/api/profile/study-budget', { method: 'PUT', token, data: { new_cards_per_day: WORDS.length, secondary_cards_per_day: 0 } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: '周末计划' } });
  await api(request, `/api/decks/${deck.id}/settings`, { method: 'PUT', token, data: { new_cards_per_day: WORDS.length, secondary_cards_per_day: 0 } });
  for (const [hanzi, pinyin, english] of WORDS) {
    await api(request, `/api/decks/${deck.id}/notes`, { method: 'POST', token, data: { hanzi, pinyin, english } });
  }

  await page.goto(`/?session_token=${token}`);
  await expect(page.getByText(/^12 cards due/)).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: "Study today's cards" }).click();

  const bar = page.getByTestId('mini-goal-bar');
  await expect(bar).toHaveAttribute('data-done', '0', { timeout: 30000 });
  await expect(bar).toHaveAttribute('data-of', '10');
  await expect(bar).toHaveAccessibleName('Mini goal: 0 of 10 cards');

  for (let i = 1; i <= 9; i++) {
    await rateEasy(page);
    await expect(bar).toHaveAttribute('data-done', String(i), { timeout: 15000 });
  }
  await expect(page.getByTestId('mini-goal-break')).toHaveCount(0);
  // A tap on the bar says how far.
  await bar.click();
  await expect(page.getByTestId('mini-goal-tip')).toHaveText('Mini goal · 9 / 10');

  // The 10th review of the day: the milestone's card in place of the next card.
  await rateEasy(page);
  const card = page.getByTestId('mini-goal-break');
  await expect(card).toBeVisible({ timeout: 15000 });
  await expect(card.getByRole('heading', { name: '🎯 10 done' })).toBeVisible();
  await expect(page.getByTestId('mini-goal-line')).toHaveText('1 chunk today · 2 left today');
  await expect(page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i })).toHaveCount(0);

  await page.getByTestId('mini-goal-keep-going').click();
  await expect(card).toHaveCount(0);
  // The next card, and the bar starts over toward 20.
  await expect(page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first()).toBeVisible({ timeout: 15000 });
  await expect(bar).toHaveAttribute('data-done', '0');

  // Leave and come back: the count carries on (11 today → 1 / 10), never from zero.
  await rateEasy(page);
  await expect(bar).toHaveAttribute('data-done', '1', { timeout: 15000 });
  await page.getByTestId('study-close').click();
  await expect(page).not.toHaveURL(/\/study/);
  await page.getByRole('button', { name: "Study today's cards" }).click();
  await expect(page.getByTestId('mini-goal-bar')).toHaveAttribute('data-done', '1', { timeout: 30000 });
});
