import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"). Jerome, Dec 2026, on the green box after a spoken
 * sentence: he wants to tap and see the ENGLISH of what he actually said, "so I know I got across the meaning I thought I
 * was getting across". A sentence take gets a small EN chip; the translation is asked for in the background as soon as
 * the take is shown (POST /api/you-said/english — the worker's E2E stand-in, hermetic), so the tap shows it at once,
 * with "Could also mean …" only when the stand-in gives one. The choice is remembered on the device. No connection →
 * "Translation needs a connection"; the rating buttons are never blocked. A word of the sentence opens the explorer.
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
  await page.waitForTimeout(1800); // past the "right" moment's confetti
  await page.getByTestId('you-said').or(page.getByTestId('spoken-result')).first().scrollIntoViewIfNeeded();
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

type Word = { hanzi: string; pinyin: string; english: string };
const IDENTITY: Word = { hanzi: '身份', pinyin: 'shēnfèn', english: 'identity' };
const BANK: Word = { hanzi: '银行', pinyin: 'yínháng', english: 'bank' };

/** A new account with one word; only the card `keep` in the queue; every take is heard as `heard`. */
async function setUp(page: Page, request: APIRequestContext, heard: string, word: Word, keep: 'hanzi_to_meaning' | 'meaning_to_hanzi') {
  await skipFirstCardExplainer(page.context());
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: heard, language: 'zh', provider: 'e2e' } }));
  await page.route('**/api/notes/*/ensure-audio', (route) => route.abort());
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/you-said/english') && r.method() === 'POST') asked.push((r.postDataJSON() as { text: string }).text); });
  const email = `you-said-en-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'You said EN' } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Everyday words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes?check=none`, { method: 'POST', token, data: word });
  const others = ['hanzi_to_meaning', 'meaning_to_hanzi', 'audio_to_hanzi'].filter((t) => t !== keep);
  await api(request, '/api/me/card-holds', { method: 'POST', token, data: { note_ids: [note.id], card_types: others, kind: 'suspend' } });
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Everyday words').first()).toBeVisible({ timeout: 30000 });
  const start = keep === 'hanzi_to_meaning' ? page.getByRole('button', { name: 'Record Your Pronunciation' }) : page.getByTestId('spoken-mic');
  await expect(async () => {
    await page.goto(`/study?deck=${deck.id}&autostart=true`);
    await expect(start).toBeVisible({ timeout: 10000 });
  }).toPass({ timeout: 90000 });
  return { start, asked };
}

/** The read card: record → stop → Check Answer. */
async function readIt(page: Page, record: ReturnType<Page['getByRole']>) {
  await record.click();
  const stop = page.getByRole('button', { name: 'Stop Recording' });
  await expect(stop).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await stop.click();
  await page.getByRole('button', { name: 'Check Answer' }).click();
  await expect(page.getByTestId('study-card-back')).toBeVisible();
}

/** The English → 汉字 card: 🎤 → ⏹ → ✓ Submit. */
async function sayIt(page: Page, mic: ReturnType<Page['getByTestId']>) {
  await mic.click();
  await page.waitForTimeout(1200);
  await page.getByTestId('spoken-mic').click();
  await page.getByTestId('spoken-review-submit').click({ timeout: 15000 });
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 15000 });
}

test('read card, a spoken sentence: EN → the English of what he said (+ "Could also mean"), remembered; hidden again on a second tap', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { start, asked } = await setUp(page, request, '这是我的身份。', IDENTITY, 'hanzi_to_meaning');
  await readIt(page, start);
  const box = page.getByTestId('you-said');
  await expect(box).toHaveAttribute('data-state', 'sentence', { timeout: 15000 });
  const en = box.getByTestId('you-said-en');
  await expect(en).toHaveText('EN');
  await expect(en).toHaveAttribute('aria-pressed', 'false');
  // Asked for in the background before any tap — exactly what was heard.
  await expect.poll(() => asked).toEqual(['这是我的身份']); // the take as shown (its final 。 tidied away)
  await expect(box.getByTestId('you-said-en-line')).toHaveCount(0);
  // The ratings never wait on it.
  await expect(page.getByRole('button', { name: /Good/ }).first()).toBeVisible();
  await shot(page, 'you-said-en-01-hidden');

  await en.click();
  await expect(en).toHaveAttribute('aria-pressed', 'true');
  await expect(box.getByTestId('you-said-en-text')).toHaveText('“This is my identity.”');
  await expect(box.getByTestId('you-said-en-also')).toHaveText('Could also mean: This is my status.');
  expect(await page.evaluate(() => localStorage.getItem('you_said_english'))).toBe('1');
  await shot(page, 'you-said-en-02-shown');

  // A word of the sentence opens the explorer (the device's words, no model).
  await box.getByTestId('you-said-hanzi').getByText('身份').click();
  await expect(page.getByRole('dialog', { name: 'The word 身份' })).toBeVisible({ timeout: 10000 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'The word 身份' })).toHaveCount(0);

  await en.click();
  await expect(box.getByTestId('you-said-en-line')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('you_said_english'))).toBe('0');
  expect(asked).toHaveLength(1);
});

test('no connection for the translation: "Translation needs a connection", study carries on', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { start } = await setUp(page, request, '这是我的身份。', IDENTITY, 'hanzi_to_meaning');
  // The train: the translation request never reaches the server.
  await page.route('**/api/you-said/english', (route) => route.abort('internetdisconnected'));
  await page.evaluate(() => localStorage.setItem('you_said_english', '1'));
  await readIt(page, start);
  const box = page.getByTestId('you-said');
  await expect(box).toHaveAttribute('data-state', 'sentence', { timeout: 15000 });
  const line = box.getByTestId('you-said-en-line');
  await expect(line).toHaveAttribute('data-state', 'offline', { timeout: 15000 });
  await expect(line).toHaveText('Translation needs a connection');
  await expect(page.getByRole('button', { name: /Good/ }).first()).toBeEnabled();
  await shot(page, 'you-said-en-03-offline');
});

test('English → 汉字 card, said in a sentence: the row\'s EN chip shows the English; the word alone gets none', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { start, asked } = await setUp(page, request, '我每天都去银行。', BANK, 'meaning_to_hanzi');
  await page.evaluate(() => localStorage.setItem('you_said_english', '1'));
  await sayIt(page, start);
  const row = page.getByTestId('spoken-result');
  await expect(row).toBeVisible({ timeout: 15000 });
  await expect(row.getByTestId('you-said-en')).toHaveAttribute('aria-pressed', 'true');
  await expect(row.getByTestId('you-said-en-text')).toHaveText('“I go to the bank every day.”', { timeout: 15000 });
  await expect(row.getByTestId('you-said-en-also')).toHaveCount(0);
  expect(asked).toEqual(['我每天都去银行']);
  await shot(page, 'you-said-en-04-spoken-row');
});
