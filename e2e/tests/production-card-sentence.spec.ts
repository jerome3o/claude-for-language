import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * "Or say a sentence" on the English → 汉字 card (docs/STUDY_SESSION.md "Say the answer" → "Or say a sentence";
 * shared/study/productionSentence.ts). Jerome, Nov 2026: "show some of the example sentences in English and let me
 * record THAT instead … if it includes the word, it's okay. If it's unnatural, give me a pointer to why / what's
 * better." The question lists the note's examples in English only; a picked one is what the 🎤 records; a spoken answer
 * holding the word in a sentence is right ("✓ Used in a sentence"), with the example to compare and Jev's instant read
 * — the worker's hermetic stand-in (services/instant-feedback.ts `fakeInstantSignals`) — and, when flagged, the better
 * version made automatically (the sentence-fix stand-in): the grey line under the pill, tap to expand. A take without
 * the word is judged as before.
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
const shot = async (page: Page, name: string, wait = 1800) => {
  if (!SHOTS) return;
  await page.waitForTimeout(wait); // past the "right" moment's confetti
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const API = process.env.E2E_API_URL || 'http://localhost:8787';
const EXAMPLE_EN = 'I’m going to the bank to get money.';
const EXAMPLE_ZH = '我去银行取钱。';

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

/** The generated set the `set` option serves (hanzi, pinyin, English). */
const SET_ROWS: Array<[string, string, string]> = [
  ['银行几点开门？', 'Yínháng jǐ diǎn kāimén?', 'What time does the bank open?'],
  ['我姐姐在银行工作。', 'Wǒ jiějie zài yínháng gōngzuò.', 'My older sister works at a bank.'],
  ['这附近有银行吗？', 'Zhè fùjìn yǒu yínháng ma?', 'Is there a bank near here?'],
  ['周末银行也开门吗？', 'Zhōumò yínháng yě kāimén ma?', 'Is the bank open at the weekend too?'],
];

/** A new account with the one word 银行 (its card sentence in English), only its meaning → hanzi card in the queue; takes are heard as `heard`. */
const BANK = {
  hanzi: '银行', pinyin: 'yínháng', english: 'bank',
  sentence_clue: EXAMPLE_ZH, sentence_clue_pinyin: 'Wǒ qù yínháng qǔ qián.', sentence_clue_translation: EXAMPLE_EN,
};

async function setUp(page: Page, request: APIRequestContext, heard: string, word: Record<string, string> = BANK, opts: { set?: boolean } = {}) {
  await skipFirstCardExplainer(page.context());
  if (opts.set) {
    // A generated set row besides the card's own sentence (the queue's stand-in makes none in time).
    await page.route(/\/api\/notes\/[^/]+\/sentences$/, (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const noteId = route.request().url().split('/notes/')[1].split('/')[0];
      const row = (id: string, position: number, hanzi: string, pinyin: string, translation: string, is_card = false) => ({
        id, note_id: noteId, position, hanzi, pinyin, translation, audio_url: null, focus: null, focus_note: null, explanation: null,
        is_card, created_at: '2026-11-29T00:00:00Z', updated_at: '2026-11-29T00:00:00Z',
      });
      // The card's own sentence + four set rows → five English examples (Jerome: "about four, maybe more").
      return route.fulfill({ json: { sentences: [
        row(`${noteId}-card`, -1, EXAMPLE_ZH, 'Wǒ qù yínháng qǔ qián.', EXAMPLE_EN, true),
        ...SET_ROWS.map(([hanzi, pinyin, english], i) => row(`${noteId}-s${i + 1}`, i, hanzi, pinyin, english)),
      ] } });
    });
  }
  // The take goes the upload way (no live stream here) and is heard as `heard`.
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: heard, language: 'zh', provider: 'e2e' } }));
  await page.route('**/api/notes/*/ensure-audio', (route) => route.abort());
  const topUps: Array<Record<string, unknown>> = [];
  await page.route('**/api/sentences/top-up', (route) => {
    topUps.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' });
  });
  const instant: Array<Record<string, unknown>> = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/instant-feedback') && r.method() === 'POST') instant.push(r.postDataJSON()); });
  const email = `production-sentence-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Production sentence' } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Everyday words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes?check=none`, {
    method: 'POST', token, data: word,
  });
  await api(request, '/api/me/card-holds', { method: 'POST', token, data: { note_ids: [note.id], card_types: ['hanzi_to_meaning', 'audio_to_hanzi'], kind: 'suspend' } });
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Everyday words').first()).toBeVisible({ timeout: 30000 });
  const mic = page.getByTestId('spoken-mic');
  await expect(async () => {
    await page.goto(`/study?deck=${deck.id}&autostart=true`);
    await expect(mic).toBeVisible({ timeout: 10000 });
  }).toPass({ timeout: 90000 });
  return { mic, instant, topUps };
}

/** 🎤 → ⏹ → the review → ✓ Submit → the answer side. */
async function sayIt(page: Page, mic: ReturnType<Page['getByTestId']>) {
  await mic.click();
  await page.waitForTimeout(1200);
  await page.getByTestId('spoken-mic').click();
  await page.getByTestId('spoken-review-submit').click({ timeout: 15000 });
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 15000 });
}

test('pick an English example, say it in other words: ✓ 银行 + ✓ Good sentence, the example to compare (marked) with 🎤 Say it', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { mic, instant } = await setUp(page, request, '我要去银行拿钱。', BANK, { set: true });
  // The question: the English example only — never its Chinese or pinyin before the answer.
  const list = page.getByTestId('production-sentences');
  await expect(list).toBeVisible({ timeout: 15000 });
  await expect(list).toContainText('Or say a sentence:');
  const first = page.getByTestId('production-sentence-0');
  await expect(first).toHaveText(EXAMPLE_EN);
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  // Five to choose from: the card's sentence, then the set in its order.
  for (const [i, [, , english]] of SET_ROWS.entries()) await expect(page.getByTestId(`production-sentence-${i + 1}`)).toHaveText(english);
  await expect(page.getByTestId('production-sentence-5')).toHaveCount(0);
  await expect(page.getByText(EXAMPLE_ZH)).toHaveCount(0);
  await expect(page.getByText('Wǒ qù yínháng')).toHaveCount(0);
  const [box] = [await first.boundingBox()];
  expect(box!.height).toBeGreaterThanOrEqual(44);
  // All five fit on a phone, above the 🎤 / Type / Show answer row (never under it).
  const last = (await page.getByTestId('production-sentence-4').boundingBox())!;
  const micBox = (await mic.boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(micBox.y);
  await shot(page, 'production-01-question', 400);

  // Picked: highlighted, "Say this in Chinese:"; a second tap would clear it.
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(list).toContainText('Say this in Chinese:');
  await shot(page, 'production-02-picked', 400);

  await sayIt(page, mic);
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-state', 'sentence');
  await expect(said.getByTestId('you-said-coach')).toHaveCount(0);
  await expect(page.getByTestId('spoken-answer')).toHaveAttribute('data-verdict', 'contains');
  // The example is the row's target (Jerome, Dec 2026: "I want to see it diffed against that"): his take marked against
  // the SENTENCE, the sentence under it with its word picked out, its pinyin in words and ▶ — once (no second copy
  // under the row) — and 🎤 Say it to practise it.
  const target = said.getByTestId('spoken-result-target');
  await expect(target).toHaveAttribute('data-kind', 'example');
  await expect(target.getByTestId('spoken-result-target-hanzi')).toHaveText(EXAMPLE_ZH);
  await expect(target.getByTestId('spoken-result-target-word')).toHaveText('银行');
  await expect(target.getByTestId('spoken-result-target-pinyin')).toContainText('yínháng');
  await expect(target.getByTestId('spoken-result-target-play')).toBeVisible();
  await expect(said.locator('[data-mark="wrong"], [data-mark="extra"], [data-mark="missing"]').first()).toBeVisible();
  await expect(said.locator('[data-word="true"]')).toHaveText(['银', '行']);
  await expect(page.getByTestId('production-example-hanzi')).toHaveCount(0);
  await expect(page.getByTestId('production-example-practise')).toBeVisible();
  // The instant read: the translate surface (the English, the example as the model answer) — ONE request for the
  // row's tone and the line under it.
  const line = page.getByTestId('instant-feedback');
  await expect(line).toHaveAttribute('data-route', 'clean', { timeout: 15000 });
  await expect(page.getByTestId('production-result')).toHaveAttribute('data-surface', 'translate');
  expect(instant).toHaveLength(1);
  expect(instant[0]).toMatchObject({ surface: 'translate', input: 'spoken', prompt_en: EXAMPLE_EN, model_answer: EXAMPLE_ZH, words: ['银行'], focus: '银行 (bank)' });
  // Nothing wrong found: the green row alone — the word pill + ✓ Good sentence, no chip, no buttons.
  await expect(said).toHaveAttribute('data-sentence-tone', 'right');
  await expect(said.getByTestId('you-said-word')).toHaveText('✓ 银行');
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Good sentence');
  await expect(page.locator('[data-testid^="instant-chip"]')).toHaveCount(0);
  await expect(page.getByTestId('instant-say-better')).toHaveCount(0);
  await expect(page.getByTestId('instant-coach')).toHaveCount(0);
  // Practice only: the ratings are there, nothing blocks them.
  await expect(page.getByRole('button', { name: /Good/ }).first()).toBeVisible();
  await shot(page, 'production-03-answer-clean');

  // 🎤 Say it under the example: the Coach's practise row on the example itself (practice only). Heard 我去银行拿钱。
  await page.unroute(/\/api\/transcribe$/);
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: '我去银行拿钱。', language: 'zh', provider: 'e2e' } }));
  await page.getByTestId('production-example-practise-mic').click();
  await page.waitForTimeout(1200);
  await page.getByTestId('production-example-practise-mic').click();
  const practised = page.getByTestId('production-example-practise-result');
  await expect(practised).toHaveAttribute('data-state', 'wrong', { timeout: 20000 });
  await page.getByTestId('production-example').scrollIntoViewIfNeeded();
  await shot(page, 'production-03c-example-practised');
});

test('Jerome\'s case — "to ask for time off", no example tapped, he says 你需要请假: ✓ Used in a sentence (right) + the read of his own sentence', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { mic, instant, topUps } = await setUp(page, request, '你需要请假。', {
    hanzi: '请假', pinyin: 'qǐngjià', english: 'to ask for time off',
    sentence_clue: '我明天想请假。', sentence_clue_pinyin: 'Wǒ míngtiān xiǎng qǐngjià.', sentence_clue_translation: 'I want to ask for time off tomorrow.',
  });
  await expect(page.getByTestId('production-sentences')).toBeVisible({ timeout: 15000 });
  // One example only → more are asked for in the background (reason production; shared/study/productionSentence.ts).
  await expect.poll(() => topUps.filter((b) => b.reason === 'production').length, { timeout: 15000 }).toBeGreaterThan(0);
  const ask = topUps.find((b) => b.reason === 'production')!;
  expect(ask.note_ids).toHaveLength(1);
  expect(Object.values(ask.counts as Record<string, number>)[0]).toBeGreaterThanOrEqual(3);
  await sayIt(page, mic);
  const said = page.getByTestId('spoken-result');
  // Was the yellow "≈ Contains the answer" with no sentence feedback.
  await expect(said).toHaveAttribute('data-state', 'sentence');
  await expect(page.getByTestId('spoken-answer')).toHaveClass(/spoken-answer-hanzi--right/);
  await expect(page.getByTestId('production-example')).toHaveCount(0);
  await expect(page.getByTestId('production-result')).toHaveAttribute('data-surface', 'read_sentence');
  await expect(page.getByTestId('instant-feedback')).toHaveAttribute('data-route', 'clean', { timeout: 15000 });
  expect(instant[0]).toMatchObject({ surface: 'read_sentence', input: 'spoken', words: ['请假'], task: 'Use 请假 (to ask for time off) in a sentence of your own.' });
  // Quiet when clear: ✓ 请假 + ✓ Good sentence, nothing under it.
  await expect(said).toHaveAttribute('data-sentence-tone', 'right');
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Good sentence');
  await expect(page.getByTestId('instant-say-better')).toHaveCount(0);
  await shot(page, 'production-03b-free-sentence');
});

test('a sentence of his own, flagged: the small ≈ pill, the better version made automatically (the grey line), a tap expands it — no big buttons', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { mic, instant } = await setUp(page, request, '银行我去了明天。');
  const fixes: Array<Record<string, unknown>> = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/lessons/sentence-fix') && r.method() === 'POST') fixes.push(r.postDataJSON()); });
  await expect(page.getByTestId('production-sentences')).toBeVisible({ timeout: 15000 });
  await sayIt(page, mic);
  await expect(page.getByTestId('spoken-result')).toHaveAttribute('data-state', 'sentence');
  // No example picked: nothing to compare, the read card's surface.
  await expect(page.getByTestId('production-example')).toHaveCount(0);
  await expect(page.getByTestId('production-result')).toHaveAttribute('data-surface', 'read_sentence');
  const line = page.getByTestId('instant-feedback');
  await expect(line).toHaveAttribute('data-route', 'flagged', { timeout: 15000 });
  expect(instant[0]).toMatchObject({ surface: 'read_sentence', words: ['银行'], task: 'Use 银行 (bank) in a sentence of your own.' });
  await expect(page.getByTestId('instant-chip-more_natural')).toContainText('Could be more natural');
  // The word ✓, the sentence ≈.
  await expect(page.getByTestId('spoken-result')).toHaveAttribute('data-sentence-tone', 'close');
  await expect(page.getByTestId('spoken-result').getByTestId('spoken-result-chip')).toHaveText('Sentence could be better');
  // No tap: the better version arrives by itself — ✨ on the pill, its hanzi as one grey line. No big buttons.
  await expect(line).toHaveAttribute('data-better', 'ready', { timeout: 15000 });
  await expect(page.getByTestId('instant-better-line')).toHaveText('我明天去银行。');
  await expect(page.getByTestId('instant-chip-more_natural')).toHaveText('✨Could be more natural');
  await expect(page.getByTestId('instant-say-better')).toHaveCount(0);
  await expect(page.getByTestId('instant-coach')).toHaveCount(0);
  expect(fixes[0]).toMatchObject({ fast: true, words: ['银行'], input: 'spoken' });
  await shot(page, 'production-04-answer-flagged');
  await page.getByTestId('instant-better-line').click();
  await expect(page.getByTestId('instant-fix-hanzi')).toHaveText('我明天去银行。');
  await expect(page.getByTestId('instant-fix-why')).toBeVisible();
  await expect(page.getByTestId('instant-fix-practise')).toBeVisible();
  await expect(page.getByTestId('instant-coach')).toHaveText('Open in Coach ›');
  // One why only: the rewrite's — no chip reason box beside it.
  await expect(page.getByTestId('instant-pill-reason')).toHaveCount(0);
  await page.getByTestId('instant-fix').scrollIntoViewIfNeeded();
  await shot(page, 'production-05-say-it-better');
  expect(fixes).toHaveLength(1);
});

test('a take without the word is judged as before: not right, no instant read — and says which word took its place', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { mic, instant } = await setUp(page, request, '我去商店买东西。');
  await expect(page.getByTestId('production-sentences')).toBeVisible({ timeout: 15000 });
  await page.getByTestId('production-sentence-0').click();
  await sayIt(page, mic);
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-state', 'wrong');
  await expect(page.getByTestId('spoken-answer')).toHaveAttribute('data-verdict', 'wrong');
  // About the word in the sentence he was saying — never "Quite different from the answer".
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Used 商店 instead of 银行');
  await expect(said.getByTestId('spoken-result-target-hanzi')).toHaveText(EXAMPLE_ZH);
  await expect(page.getByTestId('production-result')).toHaveCount(0);
  await expect(page.getByTestId('instant-feedback')).toHaveCount(0);
  expect(instant).toHaveLength(0);
});

/** Jerome's card (Dec 2026), with a made-up example: 困惑, "This maths problem confuses me." */
const KUNHUO = {
  hanzi: '困惑', pinyin: 'kùnhuò', english: 'confused; puzzled',
  sentence_clue: '这道数学题让我很困惑。', sentence_clue_pinyin: 'Zhè dào shùxuétí ràng wǒ hěn kùnhuò.', sentence_clue_translation: 'This maths problem confuses me.',
};

test('Jerome\'s 困惑 — the example picked, the word missed: "✗ Used 混乱 instead of 困惑", his take diffed against the sentence', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { mic } = await setUp(page, request, '这道数学题让我很混乱。', KUNHUO);
  await expect(page.getByTestId('production-sentences')).toBeVisible({ timeout: 15000 });
  await page.getByTestId('production-sentence-0').click();
  await sayIt(page, mic);
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-state', 'wrong');
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Used 混乱 instead of 困惑');
  await expect(said.getByTestId('spoken-result-chip')).toHaveAttribute('data-icon', 'close');
  // What he said, marked against the sentence: the word's place picked out.
  await expect(said.getByTestId('spoken-result-hanzi')).toHaveText('这道数学题让我很混乱。');
  await expect(said.locator('[data-word="true"]')).toHaveText(['混', '乱']);
  await expect(said.locator('[data-word="true"][data-mark="wrong"]')).toHaveCount(2);
  // The second line is the sentence he was saying (hanzi + pinyin in words), never his transcript's pinyin.
  await expect(said.getByTestId('spoken-result-target')).toHaveAttribute('data-kind', 'example');
  await expect(said.getByTestId('spoken-result-target-hanzi')).toHaveText('这道数学题让我很困惑。');
  await expect(said.getByTestId('spoken-result-target-word')).toHaveText('困惑');
  await expect(said.getByTestId('spoken-result-target-pinyin')).toContainText('kùnhuò');
  await expect(said.getByTestId('spoken-result-pinyin')).toHaveCount(0);
  await expect(said.getByTestId('spoken-result-label')).toContainText('Used 混乱 instead of 困惑. Wrong: 混乱. The example: 这道数学题让我很困惑。');
  // ✎ and 🎤 Say it again stay.
  await expect(said.getByTestId('you-said-coach')).toBeVisible();
  await expect(page.getByTestId('spoken-say-again')).toBeVisible();
  await shot(page, 'production-06-example-missed');
  // His own pinyin waits behind a tap on what he said — in words, never run together.
  await said.getByTestId('spoken-result-hanzi').click();
  await expect(said.getByTestId('spoken-result-pinyin')).toContainText('hùnluàn');
  await said.getByTestId('spoken-result-hanzi').click();
  await expect(said.getByTestId('spoken-result-pinyin')).toHaveCount(0);
});

test('Jerome\'s 困惑 — no example picked, said wrong: the answer is the row\'s second line', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { mic } = await setUp(page, request, '这道数学题让我很混乱。', KUNHUO);
  await expect(page.getByTestId('production-sentences')).toBeVisible({ timeout: 15000 });
  await sayIt(page, mic);
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-state', 'wrong');
  await expect(said.getByTestId('spoken-result-target')).toHaveAttribute('data-kind', 'word');
  await expect(said.getByTestId('spoken-result-target-hanzi')).toHaveText('困惑');
  await expect(said.getByTestId('spoken-result-target-pinyin')).toHaveText('kùnhuò');
  await expect(said.getByTestId('spoken-result-target-word')).toHaveCount(0);
  await expect(said.getByTestId('spoken-result-pinyin')).toHaveCount(0);
  await shot(page, 'production-07-word-wrong');
});

test('the picked example said as it is: ✓ Matches the example, no instant read, nothing marked', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { mic, instant } = await setUp(page, request, '我去银行取钱。', BANK, { set: true });
  await expect(page.getByTestId('production-sentences')).toBeVisible({ timeout: 15000 });
  await page.getByTestId('production-sentence-0').click();
  await sayIt(page, mic);
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-sentence-tone', 'right', { timeout: 15000 });
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Matches the example');
  await expect(page.getByTestId('production-result')).toHaveAttribute('data-example-match', 'true');
  // Nothing marked against the example: every character of his take as the sentence has it.
  await expect(said.getByTestId('spoken-result-target')).toHaveAttribute('data-kind', 'example');
  await expect(said.locator('[data-mark="wrong"], [data-mark="extra"], [data-mark="missing"], [data-mark="tone"]')).toHaveCount(0);
  await expect(page.getByTestId('instant-feedback')).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(instant).toHaveLength(0);
});
