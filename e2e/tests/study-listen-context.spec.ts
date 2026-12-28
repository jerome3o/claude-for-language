import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what this test is about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
// The Pixel Fold, folded (screenshots with SHOT_DIR).
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/**
 * "Listen in context" — a listening card's question side (docs/STUDY_SESSION.md): a few of the
 * note's sentences, picked fresh for each showing and shuffled (never heard in context first), as
 * audio-only rows (no Chinese on screen; EN shows just the English; a dot on never-heard ones),
 * "▶ The word" at the bottom asking "Try the sentences first?" until a sentence was heard, and a
 * showing that leaves fewer than four unheard sentences asks for a background top-up. The set comes from the server (GET /api/notes/:id/sentences, stubbed:
 * the local worker writes no sets without a model) and the top-up is stubbed too.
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

const CLUE = '你周末打算做什么？';
const SET = [
  { hanzi: '我打算学中文。', pinyin: 'Wǒ dǎsuàn xué Zhōngwén.', translation: 'I plan to study Chinese.' },
  { hanzi: '你打算什么时候回家？', pinyin: 'Nǐ dǎsuàn shénme shíhou huí jiā?', translation: 'When do you plan to go home?' },
  { hanzi: '他算了算钱，打算买那辆车。', pinyin: 'Tā suànle suàn qián, dǎsuàn mǎi nà liàng chē.', translation: 'He counted his money and decided to buy that car.' },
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
    // (dispatchEvent: the feedback button floats over the rating row at phone width)
    await page.getByRole('button', { name: /^Easy/ }).first().dispatchEvent('click');
    await page.waitForTimeout(400);
  }
  await expect(listen).toBeVisible();
}

test('a listening card: the sentences first, the word last — "Try the sentences first?"', async ({ page, request }) => {
  test.setTimeout(120_000);
  const email = `listen-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Plans' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, {
    method: 'POST', token, data: {
      hanzi: '打算', pinyin: 'dǎsuàn', english: 'to plan; to intend',
      sentence_clue: CLUE, sentence_clue_pinyin: 'Nǐ zhōumò dǎsuàn zuò shénme?', sentence_clue_translation: 'What are you planning to do this weekend?',
    },
  });

  // The note's set, as the server would hand it out.
  await page.route(`**/api/notes/${note.id}/sentences`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const now = new Date().toISOString();
    const sentences = SET.map((s, i) => ({
      id: `e2e-s${i}`, note_id: note.id, position: i, ...s, audio_url: null, focus: 'core', focus_note: null,
      explanation: null, created_at: now, updated_at: now,
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sentences }) });
  });
  const toppedUp: string[][] = [];
  await page.route('**/api/sentences/top-up', async (route) => {
    toppedUp.push((JSON.parse(route.request().postData() || '{}') as { note_ids: string[] }).note_ids);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queued: 1, note_ids: [note.id] }) });
  });

  await page.goto(`/decks?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await expect(page.getByText('Plans')).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);

  // The card sentence + the set (four: all of them), audio only: none of their Chinese or English on screen.
  const rows = page.getByTestId('listen-row');
  await expect(rows).toHaveCount(4);
  await expect(page.getByTestId('listen-context')).not.toContainText('打算');
  await expect(page.getByTestId('listen-context')).not.toContainText('weekend');
  // The showing leaves no unheard sentence: a background top-up was asked for.
  await expect.poll(() => toppedUp.flat()).toContain(note.id);

  // The word before any sentence: the ask (the auto-played first sentence counts as heard,
  // so start from a card where nothing was played: un-tick by reloading the card's state).
  const heard = await page.getByTestId('listen-row-play').first().getAttribute('aria-label');
  if (heard?.includes('played')) {
    // Auto-play heard sentence 1: the word plays at once.
    await page.getByTestId('listen-word').click();
    await expect(page.getByTestId('listen-word-prompt')).toHaveCount(0);
  } else {
    await page.getByTestId('listen-word').click();
    await expect(page.getByTestId('listen-word-prompt')).toContainText('Try the sentences first?');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-02-try-sentences-first.png` });
    await page.getByTestId('listen-word-sentence').click();
    await expect(page.getByTestId('listen-word-prompt')).toHaveCount(0);
    await expect(page.getByTestId('listen-row-play').first()).toHaveAttribute('aria-label', 'Sentence 1, played');
  }

  // EN on a set row shows only its English (rows are shuffled: find it by its key).
  await page.locator('[data-testid="listen-row"][data-key="e2e-s0"]').getByTestId('listen-row-en').click();
  await expect(page.getByTestId('listen-row-translation')).toHaveText('I plan to study Chinese.');
  await expect(page.getByTestId('listen-context')).not.toContainText('我打算学中文');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-03-after-a-sentence.png` });

  // A sentence was heard: the word plays straight away.
  await page.getByTestId('listen-word').click();
  await expect(page.getByTestId('listen-word-prompt')).toHaveCount(0);
});

test('screenshots: the question and the ask', async ({ page, request }) => {
  test.skip(!SHOTS, 'screenshots only');
  test.setTimeout(120_000);
  const email = `listen-shot-${Date.now()}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Plans' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, {
    method: 'POST', token, data: { hanzi: '打算', pinyin: 'dǎsuàn', english: 'to plan; to intend', sentence_clue: CLUE, sentence_clue_translation: 'What are you planning to do this weekend?' },
  });
  await page.route(`**/api/notes/${note.id}/sentences`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const now = new Date().toISOString();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sentences: SET.map((s, i) => ({ id: `shot-s${i}`, note_id: note.id, position: i, ...s, audio_url: null, focus: 'core', focus_note: null, explanation: null, created_at: now, updated_at: now })) }) });
  });
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
  await page.goto(`/decks?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);
  await expect(page.getByTestId('listen-row')).toHaveCount(4);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/web-01-question.png` });
  await page.getByTestId('listen-word').click();
  await page.waitForTimeout(400);
  if (await page.getByTestId('listen-word-prompt').isVisible()) await page.screenshot({ path: `${SHOTS}/web-02-try-sentences-first.png` });
});

const MANY = ['我打算学中文。', '你打算什么时候回家？', '我们打算去北京。', '他打算买车。', '你打算做什么？', '我不打算去。', '她打算明天走。'];

test('a listening card shown twice: fresh sentences, a new set and order the second time', async ({ page, request }) => {
  test.setTimeout(180_000);
  const email = `listen-twice-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Plans' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, {
    method: 'POST', token, data: {
      hanzi: '打算', pinyin: 'dǎsuàn', english: 'to plan; to intend',
      sentence_clue: CLUE, sentence_clue_pinyin: 'Nǐ zhōumò dǎsuàn zuò shénme?', sentence_clue_translation: 'What are you planning to do this weekend?',
    },
  });
  // Eight sentences (the card's own + seven in the set) — two showings' worth (unless the E2E worker's own
  // stand-in set reaches the device first: seven then).
  await page.route(`**/api/notes/${note.id}/sentences`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const now = new Date().toISOString();
    const sentences = MANY.map((hanzi, i) => ({
      id: `tw-s${i}`, note_id: note.id, position: i, hanzi, pinyin: null, translation: `Sentence ${i}`, audio_url: null,
      focus: 'core', focus_note: null, explanation: null, created_at: now, updated_at: now,
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sentences }) });
  });
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
  await page.route('**/api/sentences/*/ensure-audio', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"failed","audio_url":null}' }));

  await page.goto(`/decks?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await expect(page.getByText('Plans')).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);

  const keysNow = () => page.getByTestId('listen-row').evaluateAll((els) => els.map((el) => el.getAttribute('data-key') ?? ''));
  const rows = page.getByTestId('listen-row');
  await expect(rows).toHaveCount(4);
  const first = await keysNow();
  // Never heard before: every row carries the "new" dot.
  await expect(page.getByTestId('listen-row-new')).toHaveCount(4);
  // Hear every sentence of this showing (each is recorded once as heard in context).
  for (let i = 0; i < 4; i++) {
    const play = page.getByTestId('listen-row-play').nth(i);
    if (!((await play.getAttribute('aria-label')) ?? '').includes('played')) await play.click();
    await expect(play).toHaveAttribute('aria-label', /played/);
  }
  await expect(page.getByTestId('listen-row-new')).toHaveCount(0);
  // The four "heard" events are on the device (IndexedDB sentence-practice) before the card comes back.
  await expect.poll(() => page.evaluate(() => new Promise<number>((resolve) => {
    const open = indexedDB.open('sentence-practice');
    open.onerror = () => resolve(-1);
    open.onsuccess = () => {
      const req = open.result.transaction('events', 'readonly').objectStore('events').getAll();
      req.onsuccess = () => {
        resolve((req.result as Array<{ kind: string }>).filter((e) => e.kind === 'heard').length);
        open.result.close();
      };
      req.onerror = () => resolve(-1);
    };
  })), { timeout: 10000 }).toBe(4);

  // Rate it Again, then ↺: the very same sentences in the very same order — on the question and on the answer
  // side — though all four were heard meanwhile (a new showing would pick others).
  const reveal = page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first();
  await reveal.click();
  await page.getByRole('button', { name: /^Again/ }).first().dispatchEvent('click');
  await expect(page.getByTestId('study-undo')).toBeEnabled({ timeout: 15000 });
  await page.getByTestId('study-undo').click();
  await expect(page.getByTestId('study-undo')).toBeDisabled();
  await expect(rows).toHaveCount(4);
  await expect.poll(keysNow).toEqual(first);
  const shown = await page.getByTestId('listen-context').elementHandle();
  await reveal.click();
  const answerRows = page.locator('[data-testid="study-sentences"] .sentence-set-row');
  await expect.poll(async () => (await answerRows.evaluateAll((els) => els.map((el) => el.getAttribute('data-key') ?? ''))).slice(0, 4), { timeout: 15000 }).toEqual(first);

  // Answer it Again for good: the card comes straight back (after anything else due).
  await page.getByRole('button', { name: /^Again/ }).first().dispatchEvent('click');
  await page.waitForFunction((el) => !el || !el.isConnected, shown, { timeout: 15000 });
  await untilListeningCard(page);

  // The second showing: the sentences not heard yet first — a different set, a dot on each new one. (The
  // E2E worker may also have written the note's own set by now — at least seven sentences either way — so at
  // most one of the four heard ones comes back, last in line.)
  await expect(rows).toHaveCount(4);
  const second = await keysNow();
  const fresh = second.filter((k) => !first.includes(k));
  expect(fresh.length).toBeGreaterThanOrEqual(3);
  await expect(page.getByTestId('listen-row-new')).toHaveCount(fresh.length);
  for (const key of fresh) await expect(page.locator(`[data-testid="listen-row"][data-key="${key}"]`)).toHaveAttribute('data-fresh', 'true');
});

// Jerome, Nov 2026: "always have one or two simple sentences to listen to … sometimes it's too hard."
const LEVELLED = [
  { hanzi: '虽然我们打算去北京，但是下雨了，所以没去成。', translation: 'We planned to go to Beijing, but it rained, so we didn’t make it.' },
  { hanzi: '我们公司明年打算在上海开一家新的分店。', translation: 'Our company plans to open a new branch in Shanghai next year.' },
  { hanzi: '他算了算钱，打算买那辆车。', translation: 'He counted his money and decided to buy that car.' },
  { hanzi: '你知道他们这个周末打算和朋友一起去哪儿玩吗？', translation: 'Do you know where they plan to go with friends this weekend?' },
  { hanzi: '我打算学中文。', translation: 'I plan to study Chinese.' },
];

test('levels: every row has a level pill, two simple sentences first, then the harder ones', async ({ page, request }) => {
  test.setTimeout(120_000);
  const email = `listen-levels-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Plans' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, {
    method: 'POST', token, data: {
      hanzi: '打算', pinyin: 'dǎsuàn', english: 'to plan; to intend',
      sentence_clue: CLUE, sentence_clue_pinyin: 'Nǐ zhōumò dǎsuàn zuò shénme?', sentence_clue_translation: 'What are you planning to do this weekend?',
    },
  });
  await page.route(`**/api/notes/${note.id}/sentences`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const now = new Date().toISOString();
    const sentences = LEVELLED.map((s, i) => ({
      id: `lv-s${i}`, note_id: note.id, position: i, ...s, pinyin: null, audio_url: null, focus: i === 0 ? 'complex' : 'core',
      focus_note: null, explanation: null, created_at: now, updated_at: now,
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sentences }) });
  });
  const topUps: Array<{ note_ids?: string[]; want?: string }> = [];
  await page.route('**/api/sentences/top-up', async (route) => {
    topUps.push(JSON.parse(route.request().postData() || '{}'));
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' });
  });
  await page.route('**/api/sentences/*/ensure-audio', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"failed","audio_url":null}' }));

  await page.goto(`/decks?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await expect(page.getByText('Plans')).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);

  const rows = page.getByTestId('listen-row');
  await expect(rows).toHaveCount(4);
  // Six sentences, two simple (the card's own + 我打算学中文): both are on, first, then medium, then complex.
  const levels = await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-level') ?? ''));
  expect(levels.slice(0, 2)).toEqual(['simple', 'simple']);
  const rank = (l: string) => ['simple', 'medium', 'complex'].indexOf(l);
  expect([...levels].sort((a, b) => rank(a) - rank(b))).toEqual(levels);
  await expect(page.getByTestId('listen-row-level')).toHaveText(levels.map((l) => l[0].toUpperCase() + l.slice(1)));
  // The pill says nothing about the content.
  await expect(page.getByTestId('listen-context')).not.toContainText('打算');
  // Enough simple ones: no simple top-up asked for.
  expect(topUps.filter((b) => b.want === 'simple')).toEqual([]);
  await page.waitForTimeout(600);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/01-question-levels.png` });

  // The answer side: an open row shows the same level.
  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
  const showAll = page.getByRole('button', { name: 'Show all' });
  await showAll.waitFor({ timeout: 15000 });
  await showAll.click();
  await expect(page.getByTestId('sentence-set-level').first()).toBeVisible();
  const answerLevels = await page.getByTestId('sentence-set-level').allTextContents();
  expect(answerLevels.slice(0, 4)).toEqual(levels.map((l) => l[0].toUpperCase() + l.slice(1)));
  if (SHOTS) {
    await page.getByTestId('study-sentences').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/02-answer-levels.png` });
  }
});
