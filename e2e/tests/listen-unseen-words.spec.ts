import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what this test is about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
// The Pixel Fold, folded (screenshots with SHOT_DIR).
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/**
 * "A word you haven't studied" (docs/STUDY_SESSION.md; shared/study/unseenWords.ts): on a listening card's question,
 * a "Listen in context" row whose sentence holds a word with a character no reviewed note has carries a tiny "!"
 * ("!2" for two) — how many, never which (no Chinese on screen); on the answer side those words are dotted and a tap
 * opens the explorer. A fresh account whose only note is 结婚 (so only 结 婚 are seen once its first card is rated):
 * 他们的婚礼很热闹 → 婚礼 + 热闹 ("!2"), 他们明年春天结婚 → 春天 ("!"), 我们结婚了 / 你们什么时候结婚 → nothing
 * (function words, HSK 1 / common words, the card's own word). The set is stubbed (made-up sentences).
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOT_DIR;

async function api<T = unknown>(
  request: APIRequestContext,
  path: string,
  opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {},
): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

const SET = [
  { hanzi: '他们的婚礼很热闹。', pinyin: 'Tāmen de hūnlǐ hěn rènao.', translation: 'Their wedding was very lively.' },
  { hanzi: '你们什么时候结婚？', pinyin: 'Nǐmen shénme shíhou jiéhūn?', translation: 'When are you getting married?' },
  { hanzi: '他们明年春天结婚。', pinyin: 'Tāmen míngnián chūntiān jiéhūn.', translation: 'They are getting married next spring.' },
];

/** Answer whatever card is up (reveal, then Easy) until the listening card shows. */
async function untilListeningCard(page: Page) {
  const listen = page.getByTestId('listen-context');
  for (let i = 0; i < 10; i++) {
    if (await listen.isVisible().catch(() => false)) return;
    const reveal = page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first();
    await reveal.waitFor({ timeout: 30000 });
    if (await listen.isVisible().catch(() => false)) return;
    await reveal.click();
    await page.getByRole('button', { name: /^Easy/ }).first().dispatchEvent('click');
    await page.waitForTimeout(400);
  }
  await expect(listen).toBeVisible();
}

test('a listening card flags the rows with a word he has never studied — how many, never which', async ({ page, request }) => {
  test.setTimeout(150_000);
  const email = `unseen-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Weddings' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, {
    method: 'POST', token, data: {
      hanzi: '结婚', pinyin: 'jiéhūn', english: 'to get married',
      sentence_clue: '我们结婚了。', sentence_clue_pinyin: 'Wǒmen jiéhūn le.', sentence_clue_translation: 'We got married.',
    },
  });
  await page.route(`**/api/notes/${note.id}/sentences`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const now = new Date().toISOString();
    const sentences = SET.map((s, i) => ({
      id: `uw-s${i}`, note_id: note.id, position: i, ...s, audio_url: null, focus: 'core', focus_note: null,
      explanation: null, created_at: now, updated_at: now,
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sentences }) });
  });
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
  await page.route('**/api/sentences/*/ensure-audio', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"failed","audio_url":null}' }));

  await page.goto(`/decks?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await expect(page.getByText('Weddings')).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);

  const row = (key: string) => page.locator(`[data-testid="listen-row"][data-key="${key}"]`);
  await expect(page.getByTestId('listen-row')).toHaveCount(4);
  // 婚礼 + 热闹 → "!2"; 春天 → "!"; the other two → none.
  await expect(row('uw-s0').getByTestId('listen-row-unseen')).toHaveText('!2');
  await expect(row('uw-s0').getByTestId('listen-row-unseen')).toHaveAttribute('aria-label', "Has 2 words you haven't studied");
  await expect(row('uw-s2').getByTestId('listen-row-unseen')).toHaveText('!');
  await expect(row('uw-s1').getByTestId('listen-row-unseen')).toHaveCount(0);
  await expect(page.getByTestId('listen-row-unseen')).toHaveCount(2);
  // Never which word: no Chinese on the question.
  await expect(page.getByTestId('listen-context')).not.toContainText('婚礼');
  await expect(page.getByTestId('listen-context')).not.toContainText('春天');
  await page.waitForTimeout(600);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-unseen-01-question.png` });

  // The answer side: the words themselves, dotted; a tap opens the explorer at that word.
  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
  const list = page.getByTestId('study-sentences');
  await list.getByRole('button', { name: 'Show all' }).click();
  const dotted = list.locator('.sentence-set-hanzi .unseen-word');
  await expect(dotted).toHaveCount(3);
  expect((await dotted.allTextContents()).sort()).toEqual(['婚礼', '春天', '热闹'].sort());
  // Only those words are tap targets: the rest of each line still reveals / hides the row.
  await expect(list.locator('.sentence-set-hanzi [role="button"]')).toHaveCount(3);
  const wedding = list.locator('.sentence-set-hanzi .unseen-word', { hasText: '婚礼' });
  await wedding.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-unseen-02-answer-dotted.png` });
  await wedding.click();
  await expect(page.getByRole('dialog', { name: 'The word 婚礼' })).toBeVisible({ timeout: 10000 });
  if (SHOTS) {
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOTS}/web-unseen-03-explorer.png` });
  }
});
