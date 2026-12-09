import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * 🎤 Say it in a sentence on the listening card's answer side (docs/STUDY_SESSION.md "Say it in a sentence (the listening
 * card)"; shared/study/saySentence.ts). Jerome, Dec 2026: "a button that allows me to record a sentence and then gives me
 * like a natural-or-not, Jev-style rating without actually finishing the card … I still want to have to click on the
 * characters." Then: "say a sentence on this page, or record the word and get feedback if I said it correctly and if it's
 * natural". The question is unchanged (pick the characters); on the answer side, before rating, the word on its own gets
 * "You said" with its pronunciation against the card, and a take with the word in a sentence gets Jev's instant read (the worker's hermetic stand-in, `fakeInstantSignals`), as often as
 * he likes — no review event until he rates.
 */
test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1,
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
  },
});

const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string, wait = 800) => {
  if (!SHOTS) return;
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const API = process.env.E2E_API_URL || 'http://localhost:8787';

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

/** Review events on this device (straight from IndexedDB). */
async function reviewCount(page: Page): Promise<number> {
  return page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('ChineseLearningDB');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = open.result.transaction('reviewEvents', 'readonly').objectStore('reviewEvents').count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  }));
}

const OPTIONS = [
  { correct: '银', options: ['很', '银', '跟', '根'] },
  { correct: '行', options: ['行', '街', '衔', '往'] },
];

test('listening card: pick the characters, reveal, 🎤 say the word or a sentence — word, clean, flagged, no word — still unrated, then rate', async ({ page, request }) => {
  test.setTimeout(180_000);
  await skipFirstCardExplainer(page.context());
  // What each take is heard as (the upload way; no live stream here).
  let heard = '';
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: heard, language: 'zh', provider: 'e2e' } }));
  await page.route('**/api/notes/*/ensure-audio', (route) => route.abort());
  const instant: Array<Record<string, unknown>> = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/instant-feedback') && r.method() === 'POST') instant.push(r.postDataJSON()); });

  const email = `listen-say-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Listen say' } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Everyday words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes?check=none`, {
    method: 'POST', token,
    data: { hanzi: '银行', pinyin: 'yínháng', english: 'bank', sentence_clue: '我去银行取钱。', sentence_clue_pinyin: 'Wǒ qù yínháng qǔ qián.', sentence_clue_translation: 'I’m going to the bank to get money.' },
  });
  // Only the listening card in the queue.
  await api(request, '/api/me/card-holds', { method: 'POST', token, data: { note_ids: [note.id], card_types: ['hanzi_to_meaning', 'meaning_to_hanzi'], kind: 'suspend' } });
  await page.route('**/api/notes/*/generate-multiple-choice', async (route) => {
    const fresh = await api<Record<string, unknown>>(request, `/api/notes/${note.id}`, { token });
    await route.fulfill({ json: { ...fresh, multiple_choice_options: JSON.stringify(OPTIONS) } });
  });

  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Everyday words').first()).toBeVisible({ timeout: 30000 });
  const showOptions = page.getByRole('button', { name: 'Show Options' });
  await expect(async () => {
    await page.goto(`/study?deck=${deck.id}&autostart=true`);
    await expect(showOptions).toBeVisible({ timeout: 10000 });
  }).toPass({ timeout: 90000 });

  // The question is as it was: no 🎤 sentence there (a live transcript would spell the characters out).
  await expect(page.getByTestId('say-sentence')).toHaveCount(0);
  await showOptions.click();
  await expect(page.getByTestId('mc-grid')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('say-sentence')).toHaveCount(0);
  await page.getByRole('button', { name: '银', exact: true }).click();
  await page.getByRole('button', { name: '行', exact: true }).click();
  await page.getByTestId('mc-submit').click();
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 15000 });

  // The answer side: a small practice pill right under Play — on screen without scrolling — and only that one 🎤
  // (no separate "🎤 Say it" practice pill on this card).
  const block = page.getByTestId('say-sentence');
  const mic = page.getByTestId('say-sentence-mic');
  await expect(mic).toBeVisible();
  await expect(mic).toContainText('Say it — the word or a sentence');
  await expect(page.getByTestId('say-sentence-note')).toHaveText('Practice — the card isn’t rated.');
  await expect(mic).toBeInViewport();
  const micBox = (await mic.boundingBox())!;
  expect(micBox.height).toBeGreaterThanOrEqual(36);
  expect(micBox.y + micBox.height).toBeLessThanOrEqual(915);
  await expect(page.getByTestId('spoken-say-practice')).toHaveCount(0);
  await shot(page, '01-answer-side');

  const take = async (text: string) => {
    heard = text;
    await mic.click();
    await expect(page.getByTestId('say-sentence-live')).toBeVisible();
    await page.waitForTimeout(1200);
    await mic.click();
  };

  // 0. The word on its own: its pronunciation against the card ("You said" + the diff), no instant read.
  await take('银行');
  await expect(block).toHaveAttribute('data-outcome', 'word_right', { timeout: 20000 });
  await expect(page.getByTestId('say-sentence-result')).toHaveAttribute('data-state', 'match');
  await take('音航');
  await expect(block).toHaveAttribute('data-kind', 'word', { timeout: 20000 });
  await expect(block).toHaveAttribute('data-outcome', /word_(close|wrong)/);
  await expect(page.getByTestId('say-sentence-result')).not.toHaveAttribute('data-state', 'match');
  expect(instant).toHaveLength(0);
  await expect(mic).toContainText('Say it again');
  expect(await reviewCount(page)).toBe(0);
  await shot(page, '02-word-off');

  // 1. A sentence of his own, nothing wrong: ✓ 银行 + ✓ Good sentence, quiet.
  await take('我每天都去银行。');
  await expect(block).toHaveAttribute('data-outcome', 'clean', { timeout: 20000 });
  const said = page.getByTestId('say-sentence-result');
  await expect(said).toHaveAttribute('data-sentence-tone', 'right');
  await expect(said.getByTestId('you-said-word')).toHaveText('✓ 银行');
  expect(instant).toHaveLength(1);
  expect(instant[0]).toMatchObject({ surface: 'read_sentence', input: 'spoken', words: ['银行'], answer: '我每天都去银行' });
  expect(await reviewCount(page)).toBe(0);
  await block.scrollIntoViewIfNeeded();
  await shot(page, '03-sentence-clean');

  // 2. Again, flagged: the instant line says what's off (a router, never a grade) — the card still unrated.
  await take('银行我去了明天。');
  await expect(block).toHaveAttribute('data-outcome', 'flagged', { timeout: 20000 });
  await expect(page.getByTestId('instant-feedback')).toHaveAttribute('data-route', 'flagged');
  await expect(page.getByTestId('say-sentence-result')).toHaveAttribute('data-sentence-tone', 'close');
  // The better version, made automatically: one grey line (the sentence-fix stand-in), no big buttons.
  await expect(page.getByTestId('instant-better-line')).toHaveText('我明天去银行。', { timeout: 20000 });
  await expect(page.getByTestId('instant-say-better')).toHaveCount(0);
  expect(await reviewCount(page)).toBe(0);
  await block.scrollIntoViewIfNeeded();
  await shot(page, '04-sentence-flagged');

  // 3. Without the word: a quiet line, no read.
  const reads = instant.length;
  await take('我去商店买东西。');
  await expect(page.getByTestId('say-sentence-hint')).toHaveText('Doesn’t use 银行 yet', { timeout: 20000 });
  await expect(block).toHaveAttribute('data-outcome', 'no_word');
  await page.waitForTimeout(800);
  expect(instant).toHaveLength(reads);
  await block.scrollIntoViewIfNeeded();
  await shot(page, '05-no-word');

  // Still the answer side, unrated: no review event. Rating it is the only thing that finishes the card.
  expect(await reviewCount(page)).toBe(0);
  await expect(page.getByTestId('study-card-back')).toBeVisible();
  await page.getByRole('button', { name: /^Good/ }).first().click();
  await expect.poll(() => reviewCount(page), { timeout: 15000 }).toBe(1);
  await expect(page.getByTestId('say-sentence')).toHaveCount(0);
});
