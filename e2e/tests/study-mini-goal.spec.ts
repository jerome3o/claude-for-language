import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what this test is about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));

/**
 * 🎯 Mini goals in the study session (docs/STUDY_SESSION.md "Mini goals"; shared/study/miniGoal.ts). With the setting at
 * every 10 cards: the top bar's thin bar counts the cards FINISHED today (Again on a new card comes back today, so it
 * doesn't count; Easy sends a new card to review in days, so it does). At 10 finished the next card is already up and
 * usable — a banner "🎯 10 done · N left today" rides over the top bar, never blocking: its card can be revealed and
 * rated at once, and rating hides the banner. At 20 the banner fades by itself. Leaving and coming back carries on.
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
  ['准备', 'zhǔnbèi', 'to prepare'],
  ['旅行', 'lǚxíng', 'to travel'],
  ['火车', 'huǒchē', 'train'],
  ['机场', 'jīchǎng', 'airport'],
  ['护照', 'hùzhào', 'passport'],
  ['行李', 'xíngli', 'luggage'],
  ['酒店', 'jiǔdiàn', 'hotel'],
  ['地图', 'dìtú', 'map'],
  ['门票', 'ménpiào', 'admission ticket'],
  ['拍照', 'pāizhào', 'to take photos'],
];

const REVEAL = /Skip recording|Show answer|Check Answer/i;

/** Reveal whatever card is up and rate it (Easy: a new card goes straight to review and leaves today's queue). */
async function rate(page: Page, name: RegExp = /^Easy/) {
  const reveal = page.getByRole('button', { name: REVEAL }).first();
  await expect(reveal).toBeVisible({ timeout: 30000 });
  await reveal.click();
  const button = page.getByRole('button', { name }).first();
  await expect(button).toBeVisible({ timeout: 10000 });
  // The ratings can ignore a tap that comes right as the back appears: tap again until the card has gone.
  await expect(async () => {
    if (await button.isVisible()) await button.dispatchEvent('click');
    await expect(button).toBeHidden({ timeout: 1500 });
  }).toPass({ timeout: 15000 });
}

/** Rate Easy until the bar shows [done] finished in this chunk. */
async function rateUntil(page: Page, done: number) {
  const bar = page.getByTestId('mini-goal-bar');
  for (let i = 0; i < 40 && (await bar.getAttribute('data-done')) !== String(done); i++) await rate(page);
  await expect(bar).toHaveAttribute('data-done', String(done), { timeout: 15000 });
}

test('every 10 finished cards: a banner over the next card, which is usable at once; rating hides it, it fades by itself', async ({ page, request }) => {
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
  await expect(page.getByText(new RegExp(`^${WORDS.length} cards due`))).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: "Study today's cards" }).click();

  const bar = page.getByTestId('mini-goal-bar');
  await expect(bar).toHaveAttribute('data-done', '0', { timeout: 30000 });
  await expect(bar).toHaveAttribute('data-of', '10');
  await expect(bar).toHaveAccessibleName('Mini goal: 0 of 10 cards');

  // Again on a new card: it comes back in a minute, so it isn't finished for the day — the count stays.
  await rate(page, /^Again/);
  await expect(page.getByRole('button', { name: REVEAL }).first()).toBeVisible({ timeout: 15000 });
  await expect(bar).toHaveAttribute('data-done', '0');
  // Easy: finished. Then on to 9 (the card rated Again comes back and is finished on the way).
  await rate(page);
  await expect(bar).toHaveAttribute('data-done', '1', { timeout: 15000 });
  await rateUntil(page, 9);
  await expect(page.getByTestId('mini-goal-banner')).toHaveCount(0);
  // A tap on the bar says how far.
  await bar.click();
  await expect(page.getByTestId('mini-goal-tip')).toHaveText('Mini goal · 9 / 10');

  // The 10th card finished: the banner, and the next card is already up — nothing to tap through.
  await rate(page);
  const banner = page.getByTestId('mini-goal-banner');
  await expect(banner).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('mini-goal-banner-text')).toHaveText(`🎯 10 done · ${WORDS.length - 10} left today`);
  await expect(page.getByTestId('mini-goal-break')).toHaveCount(0);
  await expect(page.getByTestId('mini-goal-keep-going')).toHaveCount(0);
  await expect(bar).toHaveAttribute('data-done', '0');
  // Its controls take taps at once (a trial click fails if anything covers them), while the banner is still up.
  const reveal = page.getByRole('button', { name: REVEAL }).first();
  await expect(reveal).toBeVisible();
  await reveal.click({ trial: true, timeout: 2000 });
  await reveal.click();
  await expect(banner).toBeVisible();
  const easy = page.getByRole('button', { name: /^Easy/ }).first();
  await expect(easy).toBeVisible({ timeout: 10000 });
  await easy.click({ trial: true, timeout: 2000 });
  // Rating it hides the banner and counts.
  await easy.click();
  await expect(banner).toHaveCount(0, { timeout: 2000 });
  await expect(bar).toHaveAttribute('data-done', '1', { timeout: 15000 });

  // 20 finished: left alone, the banner fades by itself (~3.5 s) and the card stays.
  await rateUntil(page, 9);
  await rate(page);
  await expect(banner).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('mini-goal-banner-text')).toHaveText(`🎯 20 done · ${WORDS.length - 20} left today`);
  await expect(banner).toHaveCount(0, { timeout: 6000 });
  await expect(page.getByRole('button', { name: REVEAL }).first()).toBeVisible();

  // Leave and come back: the count carries on (21 finished today → 1 / 10), rebuilt from the day's reviews.
  await rate(page);
  await expect(bar).toHaveAttribute('data-done', '1', { timeout: 15000 });
  await page.getByTestId('study-close').click();
  await expect(page).not.toHaveURL(/\/study/);
  await page.getByRole('button', { name: "Study today's cards" }).click();
  await expect(page.getByTestId('mini-goal-bar')).toHaveAttribute('data-done', '1', { timeout: 30000 });
});
