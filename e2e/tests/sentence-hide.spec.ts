import { test, expect, APIRequestContext } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * "Stop showing this sentence" on the answer side (docs/STUDY_SESSION.md "Sentence practice history"): 🙈 Hide in an
 * open row's tools → the sheet → a reason hides the row (the event reaches the server); ⋯ → Show hidden (1) →
 * Show again brings it back.
 */
test.use({ viewport: { width: 412, height: 915 }, launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined } });
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));

const API = process.env.E2E_API_URL || 'http://localhost:8787';

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

const SET = [
  { hanzi: '银行几点开门？', pinyin: 'Yínháng jǐ diǎn kāimén?', translation: 'What time does the bank open?' },
  { hanzi: '他在银行工作。', pinyin: 'Tā zài yínháng gōngzuò.', translation: 'He works at a bank.' },
];

test('hide a sentence with a reason, then Show hidden → Show again', async ({ page, request }) => {
  test.setTimeout(120_000);
  const email = `sentence-hide-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Sentence hide' } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Bank words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes?check=none`, {
    method: 'POST', token,
    data: {
      hanzi: '银行', pinyin: 'yínháng', english: 'bank',
      sentence_clue: '我去银行取钱。', sentence_clue_pinyin: 'Wǒ qù yínháng qǔ qián.', sentence_clue_translation: 'I go to the bank to get money.',
    },
  });
  await page.route(`**/api/notes/${note.id}/sentences`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const now = new Date().toISOString();
    await route.fulfill({
      json: { sentences: SET.map((x, i) => ({ id: `hide-s${i}`, note_id: note.id, position: i, ...x, audio_url: null, focus: 'core', focus_note: null, explanation: null, created_at: now, updated_at: now })) },
    });
  });
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ json: { queued: 0, note_ids: [] } }));

  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Bank words').first()).toBeVisible({ timeout: 30000 });
  await expect(async () => {
    await page.goto(`/study?deck=${deck.id}&autostart=true`);
    await expect(page.getByRole('button', { name: 'Record Your Pronunciation' })).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 60000 });
  await page.getByRole('button', { name: /Skip recording/i }).first().click();

  const rows = page.getByTestId('study-sentences').locator('.sentence-set-row');
  await expect(rows).toHaveCount(3, { timeout: 15000 });
  const row = rows.last();
  await row.locator('.sentence-set-hidden, .sentence-set-reveal').first().click();
  // The tools come with the row's last step (pinyin, then English).
  const hide = row.getByTestId('sentence-set-hide');
  await expect(async () => {
    if (!(await hide.isVisible())) await row.locator('.sentence-set-hanzi').click();
    await expect(hide).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await hide.click();
  await expect(page.getByTestId('sentence-hide-sheet')).toBeVisible();
  await page.getByTestId('sentence-hide-too_rare').click();
  await expect(rows).toHaveCount(2);

  // The hide reached the server.
  await expect.poll(async () => {
    const res = await api<{ events: Array<{ kind: string; reason: string | null }> }>(request, '/api/me/sentence-practice', { token });
    return res.events.map((e) => `${e.kind}:${e.reason}`);
  }, { timeout: 15000 }).toContain('hide:too_rare');

  await page.getByRole('button', { name: 'Sentence options' }).click();
  await page.getByTestId('sentence-set-show-hidden').click();
  await expect(page.getByTestId('sentence-set-hidden-row')).toHaveCount(1);
  await page.getByTestId('sentence-set-unhide').click();
  await expect(page.getByTestId('sentence-set-hidden-row')).toHaveCount(0);
  await expect(rows).toHaveCount(3);
});
