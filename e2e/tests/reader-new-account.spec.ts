import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * A brand-new account — no decks, no cards, nothing studied — on the ＋ Add tab (docs/READERS.md "Known words or the
 * level's words"). Their first graded reader said "deck_ids is required and must be a non-empty array". Here the real
 * endpoint and the real queue make the story (E2E_TEST_MODE's stand-in text, services/graded-reader-fake.ts), it opens,
 * and every other tile starts too.
 *
 * READER_NEW_SHOTS=<dir> also saves screenshots there (PR screenshots).
 */
const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.READER_NEW_SHOTS;

async function newAccount(request: APIRequestContext, tag: string): Promise<string> {
  const email = `reader-new-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'New learner' } });
  expect(res.ok()).toBeTruthy();
  const token = ((await res.json()) as { session_token: string }).session_token;
  const decks = await request.get(`${API}/api/decks`, { headers: { Authorization: `Bearer ${token}` } });
  expect(await decks.json(), 'a new account has no decks').toEqual([]);
  return token;
}

async function signIn(page: Page, token: string, path: string) {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30_000 });
  await page.goto(path);
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** Open a tile's box and type into it. */
async function ask(page: Page, kind: string, text: string) {
  await page.getByTestId(`add-tile-${kind}`).click();
  const sheet = page.getByTestId('add-content-sheet');
  await expect(sheet).toBeVisible();
  const type = sheet.getByTestId('add-content-input-type');
  if (await type.isVisible().catch(() => false)) await type.click();
  await sheet.getByTestId('add-content-input-text').fill(text);
  return sheet;
}

test('＋ Add → 📖 Graded reader on a new account: the story is made and opens', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await newAccount(request, 'add');
  await signIn(page, token, '/add');
  await expect(page.getByTestId('add-page')).toBeVisible({ timeout: 30_000 });
  const wish = 'Anything, but the vocab should support my first day at work';
  const sheet = await ask(page, 'reader', wish);
  await sheet.getByRole('button', { name: 'Elementary' }).click();
  await shot(page, '01-add-reader');
  await sheet.getByTestId('add-content-input-submit').click();
  const result = page.getByTestId('add-result').first();
  await expect(result).toContainText('Making your reader', { timeout: 30_000 });
  await expect(page.getByText(/deck_ids|Not enough learned/)).toHaveCount(0);
  // A long request never pushes the button off the screen.
  await expect(result.getByTestId('add-result-open')).toBeInViewport({ ratio: 1 });
  await shot(page, '02-making');
  await result.getByTestId('add-result-open').click();
  await expect(page).toHaveURL(/\/readers\/[\w-]+$/);
  await expect(page.getByText('小美第一天上班').first()).toBeVisible({ timeout: 60_000 });
  await page.getByText('Tap to reveal Chinese').click();
  await expect(page.getByText('上班', { exact: true })).toBeVisible();
  await shot(page, '03-story');

  // Its glossary is the words of the story, not "0 vocabulary items".
  const id = page.url().split('/').pop();
  await expect(async () => {
    const res = await request.get(`${API}/api/readers/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    const reader = (await res.json()) as { status: string; topic: string; difficulty_level: string; vocabulary_used: Array<{ hanzi: string }> };
    expect(reader).toMatchObject({ status: 'ready', topic: wish, difficulty_level: 'elementary' });
    expect(reader.vocabulary_used.map((v) => v.hanzi)).toContain('上班');
  }).toPass({ timeout: 30_000 });
});

test('Generate Graded Reader works with no decks', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await newAccount(request, 'generate');
  await signIn(page, token, '/readers/generate');
  await expect(page.getByTestId('gen-no-decks')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Create a deck first')).toHaveCount(0);
  await shot(page, '04-generate-no-decks');
  await page.getByRole('button', { name: 'Generate Story' }).click();
  await expect(page).toHaveURL(/\/readers$/);
  await expect(page.getByText('小美第一天上班').first()).toBeVisible({ timeout: 60_000 });
  await shot(page, '05-readers-list');
});

test('every other tile starts on a new account', async ({ page, request }) => {
  test.setTimeout(180_000);
  const token = await newAccount(request, 'tiles');
  await signIn(page, token, '/add');
  await expect(page.getByTestId('add-page')).toBeVisible({ timeout: 30_000 });
  let made = 0;
  for (const kind of ['lesson', 'audio', 'clips', 'picture_hunt', 'deck']) {
    const sheet = await ask(page, kind, 'ordering food');
    await sheet.getByTestId('add-content-input-submit').click();
    await expect(page.locator(`[data-testid="add-result"][data-kind="${kind}"]`), kind).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('add-result')).toHaveCount(++made);
    await expect(page.getByTestId('add-content-sheet')).toHaveCount(0);
  }
  const sheet = await ask(page, 'ask', 'How do I order food?');
  await sheet.getByTestId('add-content-input-submit').click();
  await expect(page).toHaveURL(/\/chats\/claude\//, { timeout: 30_000 });
});
