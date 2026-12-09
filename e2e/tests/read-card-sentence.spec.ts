import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * A read card's word used in a sentence (docs/INSTANT_FEEDBACK.md, docs/STUDY_SESSION.md "Use the word in a
 * sentence"). Jerome, Nov 2026: "when I see a Chinese word I want to be able to use it in a SENTENCE instead of just
 * saying the word, and get immediate feedback". The take that contains the word plus ≥ 2 more characters is a sentence
 * attempt: "✓ Used in a sentence" (the reading counts), then Jev's instant read — the worker's E2E stand-in
 * (services/instant-feedback.ts `fakeInstantSignals`, hermetic) — and, when flagged, the better version made
 * automatically (the sentence-making fix path's stand-in, `fast: true`): a spinner on the small pill, then ✨ and the
 * grey line; a tap expands it (▶ + 🎤 Say it, "Open in Coach ›"). No big buttons (Dec 2026).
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
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  // Past the "right" moment's confetti.
  await page.waitForTimeout(1800);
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

/** A new account with the one word 银行, only its read card in the queue; the take is heard as `heard`. */
async function setUp(page: Page, request: APIRequestContext, heard: string, clue?: string) {
  await skipFirstCardExplainer(page.context());
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: heard, language: 'zh', provider: 'e2e' } }));
  await page.route('**/api/notes/*/ensure-audio', (route) => route.abort());
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
  const instant: Array<Record<string, unknown>> = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/instant-feedback') && r.method() === 'POST') instant.push(r.postDataJSON()); });
  const email = `read-sentence-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Read sentence' } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Everyday words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes?check=none`, {
    method: 'POST', token, data: { hanzi: '银行', pinyin: 'yínháng', english: 'bank', ...(clue ? { sentence_clue: clue } : {}) },
  });
  await api(request, '/api/me/card-holds', { method: 'POST', token, data: { note_ids: [note.id], card_types: ['meaning_to_hanzi', 'audio_to_hanzi'], kind: 'suspend' } });
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Everyday words').first()).toBeVisible({ timeout: 30000 });
  const record = page.getByRole('button', { name: 'Record Your Pronunciation' });
  await expect(async () => {
    await page.goto(`/study?deck=${deck.id}&autostart=true`);
    await expect(record).toBeVisible({ timeout: 10000 });
  }).toPass({ timeout: 90000 });
  return { record, instant };
}

async function sayIt(page: Page, record: ReturnType<Page['getByRole']>) {
  await record.click();
  const stop = page.getByRole('button', { name: 'Stop Recording' });
  await expect(stop).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await stop.click();
  await page.getByRole('button', { name: 'Check Answer' }).click();
  await expect(page.getByTestId('study-card-back')).toBeVisible();
}

test('the word alone: ✓ Match, no instant read; no tip on the question', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { record, instant } = await setUp(page, request, '银行。');
  // Jerome, Nov 2026: the "Tip: say the word in a sentence for feedback" line is gone ("it's going to get old really quick").
  await expect(page.getByText('say the word in a sentence for feedback')).toHaveCount(0);
  await shot(page, 'read-sentence-01-question');
  await sayIt(page, record);
  await expect(page.getByTestId('you-said')).toHaveAttribute('data-state', 'match', { timeout: 15000 });
  await expect(page.getByTestId('instant-feedback')).toHaveCount(0);
  await shot(page, 'read-sentence-02-word-only');
  expect(instant).toHaveLength(0);
});

test('a natural sentence: the green box alone — ✓ 银行 + ✓ Good sentence, no chip, no buttons, no Coach', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { record, instant } = await setUp(page, request, '我今天下午要去银行取钱。');
  await sayIt(page, record);
  const box = page.getByTestId('you-said');
  await expect(box).toHaveAttribute('data-state', 'sentence', { timeout: 15000 });
  // Jerome (Nov 2026): "absence of other things means that I said the thing well" — quiet when clear.
  const line = page.getByTestId('instant-feedback');
  await expect(line).toHaveAttribute('data-route', 'clean', { timeout: 15000 });
  await expect(line).toHaveAttribute('data-quiet', 'true');
  await expect(line).toBeHidden();
  await expect(box).toHaveAttribute('data-sentence-tone', 'right');
  await expect(page.getByTestId('you-said-word')).toHaveText('✓ 银行');
  await expect(page.getByTestId('you-said-verdict')).toHaveText('Good sentence');
  await expect(page.locator('[data-testid^="instant-chip"]')).toHaveCount(0);
  await expect(page.getByTestId('instant-say-better')).toHaveCount(0);
  await expect(page.getByTestId('instant-coach')).toHaveCount(0);
  expect(instant).toHaveLength(1);
  expect(instant[0]).toMatchObject({ surface: 'read_sentence', input: 'spoken', words: ['银行'], task: 'Use 银行 (bank) in a sentence of your own.' });
  // The rating isn't blocked: the ratings are there.
  await expect(page.getByRole('button', { name: /Good/ }).first()).toBeVisible();
  await shot(page, 'read-sentence-03-clean');
});

test('a flagged sentence: the small ≈ pill, the better version made automatically (spinner → ✨ + the grey line), a tap expands it — no big buttons', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { record } = await setUp(page, request, '银行我去了明天。');
  // Hold the automatic rewrite until the spinner has been seen.
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  const fixes: Array<Record<string, unknown>> = [];
  await page.route('**/api/lessons/sentence-fix', async (route) => {
    fixes.push(route.request().postDataJSON());
    await held;
    await route.fallback();
  });
  await sayIt(page, record);
  await expect(page.getByTestId('you-said')).toHaveAttribute('data-state', 'sentence', { timeout: 15000 });
  const line = page.getByTestId('instant-feedback');
  await expect(line).toHaveAttribute('data-route', 'flagged', { timeout: 15000 });
  await expect(page.getByTestId('instant-chip-more_natural')).toContainText('Could be more natural');
  // The word ✓, the sentence ≈: the box takes the sentence's colour.
  await expect(page.getByTestId('you-said')).toHaveAttribute('data-sentence-tone', 'close');
  await expect(page.getByTestId('you-said-word')).toHaveText('✓ 银行');
  await expect(page.getByTestId('you-said-verdict')).toHaveText('Sentence could be better');
  // No tap: the small model is already rewriting it — a tiny spinner on the pill. The two big buttons are gone.
  await expect(line).toHaveAttribute('data-better', 'loading');
  await expect(page.getByTestId('instant-better-spinner')).toBeVisible();
  await expect(page.getByTestId('instant-say-better')).toHaveCount(0);
  await expect(page.getByTestId('instant-coach')).toHaveCount(0);
  expect(fixes[0]).toMatchObject({ fast: true, words: ['银行'], input: 'spoken', task: 'Use 银行 (bank) in a sentence of your own.' });
  await shot(page, 'read-sentence-04-flagged');
  release();
  // Ready: ✨ on the pill, the better hanzi alone as one grey line.
  await expect(line).toHaveAttribute('data-better', 'ready', { timeout: 15000 });
  await expect(page.getByTestId('instant-better-spinner')).toHaveCount(0);
  await expect(page.getByTestId('instant-chip-more_natural')).toHaveText('✨Could be more natural');
  await expect(page.getByTestId('instant-better-line')).toHaveText('我明天去银行。');
  await expect(page.getByTestId('instant-fix')).toHaveCount(0);
  await shot(page, 'read-sentence-04b-better-ready');
  // Tap → the compact detail: why, ▶ + 🎤 Say it, a small "Open in Coach ›" link.
  await page.getByTestId('instant-better-line').click();
  await expect(line).toHaveAttribute('data-open', 'true');
  await expect(page.getByTestId('instant-fix-hanzi')).toHaveText('我明天去银行。');
  await expect(page.getByTestId('instant-fix-why')).toContainText('Time (明天) goes before the verb');
  await expect(page.getByTestId('instant-fix-practise')).toBeVisible();
  await expect(page.getByTestId('instant-coach')).toHaveText('Open in Coach ›');
  await page.getByTestId('instant-fix').scrollIntoViewIfNeeded();
  await shot(page, 'read-sentence-05-say-it-better');
  // Tap the pill again: collapsed to the grey line.
  await page.getByTestId('instant-pill').click();
  await expect(page.getByTestId('instant-fix')).toHaveCount(0);
  await expect(page.getByTestId('instant-better-line')).toBeVisible();
  expect(fixes).toHaveLength(1);
});

test('the card\'s own sentence said: green, "Matches the example", no instant read at all', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { record, instant } = await setUp(page, request, '我去银行取钱。', '我去银行取钱。');
  await sayIt(page, record);
  const box = page.getByTestId('you-said');
  await expect(box).toHaveAttribute('data-state', 'sentence', { timeout: 15000 });
  await expect(box).toHaveAttribute('data-sentence-tone', 'right', { timeout: 15000 });
  await expect(page.getByTestId('you-said-verdict')).toHaveText('Matches the example');
  await expect(page.getByTestId('instant-feedback')).toHaveCount(0);
  await expect(page.getByTestId('instant-say-better')).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(instant).toHaveLength(0);
  await shot(page, 'read-sentence-06-example');
});

test('a sentence that makes no sense: ✓ 银行 but the box ✗ red, "Sentence unclear", with the flags and the better version', async ({ page, request }) => {
  test.setTimeout(120_000);
  // 乱 → the stand-in's "Hard to follow" + "Something's off".
  const { record } = await setUp(page, request, '我乱去银行了。');
  await sayIt(page, record);
  const box = page.getByTestId('you-said');
  await expect(box).toHaveAttribute('data-state', 'sentence', { timeout: 15000 });
  await expect(box).toHaveAttribute('data-sentence-tone', 'wrong', { timeout: 15000 });
  await expect(page.getByTestId('you-said-word')).toHaveText('✓ 银行');
  await expect(page.getByTestId('you-said-verdict')).toHaveText('Sentence unclear');
  await expect(page.getByTestId('instant-chip-hard_to_follow')).toBeVisible();
  await expect(page.getByTestId('instant-better-line')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('instant-say-better')).toHaveCount(0);
  await shot(page, 'read-sentence-07-unclear');
});

test('a transcription slip: the card word put back (银航 → 银行), marked "heard as", read as said — no flag', async ({ page, request }) => {
  // Jerome, Nov 2026: he said 煸 biān, the recogniser wrote 编 (the same syllable and tone) and the feedback "corrected"
  // a mistake he never made (docs/INSTANT_FEEDBACK.md "Transcription slips").
  test.setTimeout(120_000);
  const { record, instant } = await setUp(page, request, '我去银航取钱。');
  await sayIt(page, record);
  await expect(page.getByTestId('you-said')).toHaveAttribute('data-state', 'sentence', { timeout: 15000 });
  await expect(page.getByTestId('you-said-hanzi')).toHaveText('我去银行取钱');
  await expect(page.getByTestId('you-said-restored')).toHaveText('银行');
  await expect(page.getByTestId('you-said-restored-hint')).toHaveText('银行 — heard as 银航');
  await expect(page.getByTestId('instant-feedback')).toHaveAttribute('data-route', 'clean', { timeout: 15000 });
  expect(instant).toHaveLength(1);
  expect(instant[0]).toMatchObject({ surface: 'read_sentence', answer: '我去银行取钱', words: ['银行'] });
  await shot(page, 'read-sentence-06-transcription-slip');
});
