import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * "Find a card" + bump it (docs/STUDY_SESSION.md "Find a card", docs/ADD_TAB.md "The whole phrase as one card").
 * Jerome: "I remembered that I have this card, 走一步看一步, and I search for it … it immediately asks me to edit it.
 * I want a search bar on the front page … instead of the edit card ability, the pop-up menu where I can say study it
 * today, and which version of the card." And on ＋ Add: "I typed 走一步看一步 and it split it into words and wouldn't
 * let me add that as a card itself or look at the card itself."
 *
 * Home's 🔍 bar → /find → 走一步 → 走一步看一步 first → its actions sheet (not the editor) → English → 中文 only →
 * ⚡ saved as a card-level bump → today's session starts with that English → 中文 card. The Decks search opens the same
 * sheet (✏️ still edits). ＋ Add: 走一步看一步 → "You already have this card" → the sheet; 三天打鱼两天晒网 → "Add it as one
 * card" → the explorer's Word view of the whole phrase.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOTS_DIR;

test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined } });
test.beforeEach(async ({ context }) => {
  await skipFirstCardExplainer(context);
});

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: string; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(400); // buttons fade between states (transition 0.2s)
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** A learner with a spent budget (nothing new comes today unless ⚡ puts it there) and three cards. */
async function seed(request: APIRequestContext, tag: string) {
  const email = `findcard-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = r.session_token;
  await api(request, '/api/profile/study-budget', { method: 'PUT', token, data: { new_cards_per_day: 0, secondary_cards_per_day: 0 } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Lesson 12 Dec' } });
  const notes = [
    { hanzi: '往后走', pinyin: 'wǎng hòu zǒu', english: 'to walk backwards', sentence_clue: '请往后走一步。' },
    { hanzi: '走一步看一步', pinyin: 'zǒu yí bù kàn yí bù', english: 'to take it one step at a time' },
    { hanzi: '银行', pinyin: 'yínháng', english: 'bank' },
  ];
  for (const n of notes) await api(request, `/api/decks/${deck.id}/notes?check=none`, { method: 'POST', token, data: n });
  return { token, deckId: deck.id };
}

async function signIn(page: Page, token: string) {
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Lesson 12 Dec').first()).toBeVisible({ timeout: 60_000 });
}

test('Home → Find a card → 走一步看一步 → choose English → 中文 → it opens today\'s study', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { token } = await seed(request, 'home');
  await signIn(page, token);
  await page.goto('/');
  const bar = page.getByTestId('home-find-card');
  await bar.scrollIntoViewIfNeeded();
  await expect(bar).toBeVisible({ timeout: 30_000 });
  await shot(page, '01-home-find-bar');
  await bar.click();
  await expect(page).toHaveURL(/\/find$/);
  await expect(page.getByTestId('find-card-empty')).toBeVisible();
  await expect(page.getByTestId('find-card-input')).toBeFocused();

  await page.getByTestId('find-card-input').fill('走一步');
  const results = page.getByTestId('search-result');
  // The card he means first (its hanzi starts with 走一步), then the one whose sentence has it.
  await expect(results).toHaveCount(2, { timeout: 15_000 });
  await expect(results.first().locator('.search-result-hanzi')).toHaveText('走一步看一步');
  await expect(results.nth(1).locator('.search-result-hanzi')).toHaveText('往后走');
  await expect(page).toHaveURL(/\/find\?q=/);
  await shot(page, '02-find-results');

  // Pinyin without tones or spaces finds it too.
  await page.getByTestId('find-card-input').fill('zouyibu');
  await expect(results).toHaveCount(1);
  await expect(results.first().locator('.search-result-hanzi')).toHaveText('走一步看一步');

  // Tap → the actions sheet, never the editor.
  await results.first().click();
  const sheet = page.getByTestId('card-actions');
  await expect(sheet).toBeVisible();
  await expect(page.locator('.card-edit-modal')).toHaveCount(0);
  await expect(sheet.getByTestId('card-actions-head')).toContainText('走一步看一步');
  await expect(sheet.getByTestId('card-actions-head')).toContainText('in Lesson 12 Dec');
  await expect(sheet.locator('.bump-picker-name')).toHaveText(['English → 中文', 'Audio → 中文', '汉字 → meaning']);
  await expect(sheet.getByTestId('bump-picker-meaning_to_hanzi')).toContainText('Not started');
  await expect(sheet.getByTestId('card-actions-edit')).toBeVisible();
  await expect(sheet.getByTestId('card-actions-explore')).toBeVisible();
  // Choose exactly English → 中文.
  for (const t of ['hanzi_to_meaning', 'audio_to_hanzi', 'meaning_to_hanzi'] as const) {
    const row = sheet.getByTestId(`bump-picker-${t}`);
    if ((await row.getAttribute('data-checked')) === 'true' && (await row.locator('input').isEnabled())) await row.click();
  }
  await sheet.getByTestId('bump-picker-meaning_to_hanzi').click();
  await expect(sheet.getByTestId('bump-picker-save')).toHaveText('⚡ Study English → 中文 today');
  await shot(page, '03-card-actions-sheet');
  await sheet.getByTestId('bump-picker-save').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.app-toast')).toContainText('走一步看一步');
  await expect(results.first().locator('.search-result-today')).toHaveText('⚡ Today');
  await shot(page, '04-find-bumped');
  await expect
    .poll(async () => (await api<{ bumps: Array<{ hanzi: string; source: string; card_types: string[] | null }> }>(request, '/api/me/bumps', { token })).bumps
      .map((b) => [b.hanzi, b.source, b.card_types]), { timeout: 15_000 })
    .toEqual([['走一步看一步', 'card_search', ['meaning_to_hanzi']]]);

  // Today's study: that English → 中文 card (the English prompt), ⚡ badge.
  await page.goto('/study?autostart=true');
  await expect(page.getByTestId('study-bump-badge')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.study-fullscreen')).toContainText('to take it one step at a time');
});

test('the Decks search opens the same sheet; ✏️ still edits straight away', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { token } = await seed(request, 'decks');
  await signIn(page, token);
  await page.getByTestId('decks-search').fill('yinhang');
  const results = page.getByTestId('search-result');
  await expect(results).toHaveCount(1, { timeout: 15_000 });
  await results.first().click();
  const sheet = page.getByTestId('card-actions');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId('card-actions-head')).toContainText('银行');
  // ✏️ Edit card inside the sheet → the editor.
  await sheet.getByTestId('card-actions-edit').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.card-edit-modal')).toBeVisible();
  await expect(page.locator('.card-edit-modal .modal-title')).toHaveText('Edit Card');
  await page.locator('.card-edit-modal .modal-close').click();
  await expect(page.locator('.card-edit-modal')).toHaveCount(0);
  // Closing the editor goes back to the sheet it came from.
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toHaveCount(0);
  // The row's ✏️ edits straight away (no sheet).
  await results.first().getByTestId('search-result-edit').click();
  await expect(page.locator('.card-edit-modal')).toBeVisible();
  await expect(page.getByTestId('card-actions')).toHaveCount(0);
});

test('＋ Add: 走一步看一步 → "You already have this card"; 三天打鱼两天晒网 → add it as one card', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { token } = await seed(request, 'add');
  await signIn(page, token);
  await page.goto('/progress');
  await expect(async () => {
    await page.locator('.tab-bar [data-tab="add"]').click();
    await expect(page).toHaveURL(/\/add$/, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByTestId('add-page')).toBeVisible({ timeout: 30_000 });

  await page.getByTestId('add-method-type').click();
  const box = page.getByTestId('add-word-input-text');
  await box.fill('走一步看一步');
  await page.getByTestId('add-word-input-submit').click();
  const have = page.getByTestId('add-phrase-have');
  await expect(have).toBeVisible({ timeout: 15_000 });
  await expect(have).toContainText('You already have this card');
  await expect(have).toContainText('to take it one step at a time');
  // The word chips are still there below.
  await expect(page.getByTestId('add-typed-line').getByTestId('add-word-chip').first()).toBeVisible();
  await shot(page, '05-add-already-have');
  await have.click();
  const sheet = page.getByTestId('card-actions');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId('card-actions-head')).toContainText('走一步看一步');
  await shot(page, '06-add-card-actions');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toHaveCount(0);

  // A saying he doesn't have: one card for the whole phrase → the explorer's Word view (+ Add as card).
  await page.getByTestId('add-method-type').click();
  await page.getByTestId('add-word-input-text').fill('三天打鱼两天晒网。');
  await page.getByTestId('add-word-input-submit').click();
  const whole = page.getByTestId('add-phrase-whole');
  await expect(whole).toBeVisible({ timeout: 15_000 });
  await expect(whole).toContainText('三天打鱼两天晒网');
  await shot(page, '07-add-as-one-card');
  await whole.click();
  const word = page.getByRole('dialog', { name: 'The word 三天打鱼两天晒网' });
  await expect(word).toBeVisible();
  await expect(word.getByTestId('explorer-add-card')).toBeVisible({ timeout: 15_000 });
  await shot(page, '08-add-whole-explorer');
});
