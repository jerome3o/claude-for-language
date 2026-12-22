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
  // None of them is in his cards (his only note is 结婚): the label says so.
  await expect(row('uw-s0').getByTestId('listen-row-unseen')).toHaveAttribute('aria-label', "Has 2 words that aren't in your cards");
  await expect(row('uw-s2').getByTestId('listen-row-unseen')).toHaveText('!');
  await expect(row('uw-s1').getByTestId('listen-row-unseen')).toHaveCount(0);
  await expect(page.getByTestId('listen-row-unseen')).toHaveCount(2);
  // Never which word: no Chinese on the question.
  await expect(page.getByTestId('listen-context')).not.toContainText('婚礼');
  await expect(page.getByTestId('listen-context')).not.toContainText('春天');
  await page.waitForTimeout(600);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-unseen-01-question.png` });

  // The answer side: the words themselves, underlined (dashed: not in his cards); a tap opens the explorer at that word.
  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
  const list = page.getByTestId('study-sentences');
  await list.getByRole('button', { name: 'Show all' }).click();
  const dotted = list.locator('.sentence-set-hanzi .unseen-word');
  await expect(dotted).toHaveCount(3);
  expect((await dotted.allTextContents()).sort()).toEqual(['婚礼', '春天', '热闹'].sort());
  await expect(list.locator('.sentence-set-hanzi .unseen-word--not-added')).toHaveCount(3);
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

/**
 * The word rule (Dec 2026: "I also want it to be there for words that I literally don't have even added"): 校友 is
 * made of characters he has studied (学校, 朋友 — reviewed in another deck) but is on none of his cards → "!"; 婚礼 is
 * a note he has but hasn't started (another deck) → flagged as "not started" (dotted), 热闹 is in none of his notes
 * (dashed). A one-deck session, so the other deck's new cards stay out of it.
 */
const SET2 = [
  { hanzi: '他们是大学校友。', pinyin: 'Tāmen shì dàxué xiàoyǒu.', translation: 'They went to the same university.' },
  { hanzi: '你们什么时候结婚？', pinyin: 'Nǐmen shénme shíhou jiéhūn?', translation: 'When are you getting married?' },
  { hanzi: '他们的婚礼很热闹。', pinyin: 'Tāmen de hūnlǐ hěn rènao.', translation: 'Their wedding was very lively.' },
];

test('a word that isn\'t in his cards at all is flagged too — dashed on the answer, dotted when he has it unstarted', async ({ page, request }) => {
  test.setTimeout(180_000);
  const DAY = 86_400_000;
  const email = `unseen-added-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  const older = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Older words' } });
  for (const [hanzi, pinyin, english] of [['学校', 'xuéxiào', 'school'], ['朋友', 'péngyou', 'friend'], ['大学', 'dàxué', 'university']]) {
    const n = await api<{ id: string }>(request, `/api/decks/${older.id}/notes`, { method: 'POST', token, data: { hanzi, pinyin, english } });
    const { cards } = await api<{ cards: Array<{ id: string }> }>(request, `/api/notes/${n.id}`, { token });
    const events = cards.flatMap((c) => [200, 150, 40].map((daysAgo, i) => ({
      id: `e2e-${c.id}-${i}`, card_id: c.id, rating: 3, reviewed_at: new Date(Date.now() - daysAgo * DAY).toISOString(),
    })));
    await api(request, '/api/reviews', { method: 'POST', token, data: { events } });
  }
  // A note he has but hasn't started.
  await api(request, `/api/decks/${older.id}/notes`, { method: 'POST', token, data: { hanzi: '婚礼', pinyin: 'hūnlǐ', english: 'wedding' } });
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
    const sentences = SET2.map((s, i) => ({
      id: `na-s${i}`, note_id: note.id, position: i, ...s, audio_url: null, focus: 'core', focus_note: null,
      explanation: null, created_at: now, updated_at: now,
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sentences }) });
  });
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
  await page.route('**/api/sentences/*/ensure-audio', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"failed","audio_url":null}' }));

  await page.goto(`/decks?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await expect(page.getByText('Weddings')).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('Older words')).toBeVisible({ timeout: 30000 });

  const row = (key: string) => page.locator(`[data-testid="listen-row"][data-key="${key}"]`);
  // Once the device has the older words' reviews (their characters are "seen"), 校友 is flagged by the word rule alone.
  await expect(async () => {
    await page.goto(`/study?deck=${deck.id}&autostart=true`);
    await untilListeningCard(page);
    await expect(row('na-s0').getByTestId('listen-row-unseen')).toHaveText('!', { timeout: 5000 });
  }).toPass({ timeout: 90000 });
  await expect(row('na-s0').getByTestId('listen-row-unseen')).toHaveAttribute('aria-label', "Has a word that isn't in your cards");
  await expect(row('na-s2').getByTestId('listen-row-unseen')).toHaveText('!2');
  await expect(row('na-s2').getByTestId('listen-row-unseen')).toHaveAttribute('aria-label', "Has 2 words you haven't studied, 1 not in your cards");
  await expect(row('na-s1').getByTestId('listen-row-unseen')).toHaveCount(0);
  await expect(page.getByTestId('listen-context')).not.toContainText('校友');
  await page.waitForTimeout(600);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-01-question-not-in-cards.png` });

  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
  const list = page.getByTestId('study-sentences');
  await list.getByRole('button', { name: 'Show all' }).click();
  const notAdded = list.locator('.sentence-set-hanzi .unseen-word--not-added');
  const notStarted = list.locator('.sentence-set-hanzi .unseen-word--not-started');
  expect((await notAdded.allTextContents()).sort()).toEqual(['校友', '热闹'].sort());
  await expect(notStarted).toHaveText(['婚礼']);
  await expect(notAdded.filter({ hasText: '校友' })).toHaveAttribute('aria-label', '校友: not in your cards');
  await expect(notStarted).toHaveAttribute('aria-label', '婚礼: in your cards, not studied yet');
  await notStarted.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-02-answer-dotted-dashed.png` });
  const schoolmate = notAdded.filter({ hasText: '校友' });
  await schoolmate.click();
  await expect(page.getByRole('dialog', { name: 'The word 校友' })).toBeVisible({ timeout: 10000 });
  if (SHOTS) {
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOTS}/web-03-explorer-add.png` });
  }
});
