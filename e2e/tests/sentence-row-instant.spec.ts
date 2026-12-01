import { test, expect, APIRequestContext, Page, Route } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * A card's sentence rows, English-first 🎤 "Say it in Chinese": the instant read first (docs/STUDY_SESSION.md
 * "Practise a sentence aloud" → "Instant read first"; shared/study/sentencePractise.ts `sentenceRowStep`). Jerome said
 * 今天我请客 for "Today I'm treating everyone to a meal" and the result only came after Claude's check.
 *
 * - A take that isn't the sentence asks Jev (the E2E stand-in `fakeInstantSignals`) and Claude's answer check AT ONCE;
 *   the check carries `skip_if_quiet`, so a quiet server read answers alone (Claude never asked).
 * - A quiet read → green "✓ Natural" at once, the row right; a Claude verdict that lands later is ignored; "Explain
 *   more ›" asks Claude on demand.
 * - Anything else → the instant line at once (≈ Could be better / ✗ Hard to follow + the issue pills) while Claude
 *   checks; Claude's verdict replaces it.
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
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const CLUE = { sentence_clue: '今天我请客吃饭。', sentence_clue_pinyin: 'Jīntiān wǒ qǐngkè chīfàn.', sentence_clue_translation: 'Today I’m treating everyone to a meal.' };
const SET = [
  { hanzi: '谁请客？', pinyin: 'Shéi qǐngkè?', translation: 'Who is paying?' },
  { hanzi: '这次我请客，下次你请。', pinyin: 'Zhè cì wǒ qǐngkè, xià cì nǐ qǐng.', translation: 'This time it’s on me; next time it’s on you.' },
  { hanzi: '他很喜欢请客。', pinyin: 'Tā hěn xǐhuan qǐngkè.', translation: 'He loves treating people.' },
];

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

/** What the (faked) recogniser hears next: every take uploads (no live key) and is transcribed as `heard.text`. */
const heard = { text: '' };
async function routeTakes(page: Page) {
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: heard.text, language: 'zh', provider: 'e2e' } }));
  await page.route('**/api/notes/*/ensure-audio', (route) => route.abort());
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
}

/** The note's set, as the server would hand it out. */
async function stubSet(page: Page, noteId: string) {
  await page.route(`**/api/notes/${noteId}/sentences`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const now = new Date().toISOString();
    const sentences = SET.map((x, i) => ({
      id: `e2e-s${i}`, note_id: noteId, position: i, ...x, audio_url: null, focus: 'core', focus_note: null,
      explanation: null, created_at: now, updated_at: now,
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sentences }) });
  });
}

/** A learner with 请客 (only its reading card due), on the card's answer side. */
async function openAnswerSide(page: Page, request: APIRequestContext, tag: string) {
  const email = `row-instant-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Eating out' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes?check=none`, {
    method: 'POST', token, data: { hanzi: '请客', pinyin: 'qǐngkè', english: 'to treat (someone to a meal)', ...CLUE },
  });
  await api(request, '/api/me/card-holds', { method: 'POST', token, data: { note_ids: [note.id], card_types: ['meaning_to_hanzi', 'audio_to_hanzi'], kind: 'suspend' } });
  await stubSet(page, note.id);
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Eating out').first()).toBeVisible({ timeout: 30000 });
  const record = page.getByRole('button', { name: 'Record Your Pronunciation' });
  await expect(async () => {
    await page.goto(`/study?deck=${deck.id}&autostart=true`);
    await expect(record).toBeVisible({ timeout: 10000 });
  }).toPass({ timeout: 90000 });
  heard.text = '请客';
  await record.click();
  const stop = page.getByRole('button', { name: 'Stop Recording' });
  await expect(stop).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(1000);
  await stop.click();
  await page.getByRole('button', { name: 'Check Answer' }).click();
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.sentence-set-row')).toHaveCount(1 + SET.length, { timeout: 15000 });
}

/** Row `index` in English-first mode (the Chinese hidden), then a "Say it in Chinese" take of `words`. */
async function sayInChinese(page: Page, index: number, words: string) {
  const row = page.locator('.sentence-set-row').nth(index);
  await row.locator('.sentence-set-en').click();
  await expect(row.locator('.sentence-set-hanzi')).toHaveCount(0);
  const mic = row.getByTestId('sentence-practise-mic');
  await expect(mic).toHaveAttribute('data-mode', 'translate');
  heard.text = words;
  await mic.click();
  await expect(page.getByTestId('sentence-stop-bar')).toHaveAttribute('data-state', 'stop', { timeout: 10000 });
  await page.waitForTimeout(900);
  await row.getByTestId('sentence-practise-mic').click();
  return row;
}

/** Holds every answer check until `release()`; `replyWith` replaces the server's reply (else it goes through). */
function holdChecks(page: Page, replyWith?: unknown) {
  const held: Route[] = [];
  const bodies: Record<string, unknown>[] = [];
  let open = false;
  const pass = (route: Route) => (replyWith ? route.fulfill({ json: replyWith }) : route.continue());
  void page.route('**/api/lessons/answer-check', (route) => {
    bodies.push(JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>);
    if (open) return pass(route);
    held.push(route);
  });
  return {
    bodies,
    release: async () => { open = true; for (const r of held.splice(0)) await pass(r); },
  };
}

test.beforeEach(async ({ context, page }) => {
  await skipFirstCardExplainer(context);
  // The plain card: no Hard mode, no sentence gate.
  await page.addInitScript(() => {
    try { localStorage.setItem('sentence-gate-v1', 'off'); } catch { /* ignore */ }
  });
  await routeTakes(page);
});

test('a quiet read: green "✓ Natural" at once — Claude skipped by the server, a late verdict ignored, Explain more on demand', async ({ page, request }) => {
  test.setTimeout(180_000);
  await openAnswerSide(page, request, 'green');

  // 1. Jerome's take: shorter than the sentence, natural. The server's own read is quiet → it answers without Claude.
  const skipped = page.waitForResponse((r) => r.url().includes('/api/lessons/answer-check') && r.request().method() === 'POST');
  const first = await sayInChinese(page, 0, '今天我请客');
  const result = first.getByTestId('sentence-practise-result');
  await expect(result).toHaveAttribute('data-result', 'right', { timeout: 5000 });
  await expect(result).toHaveAttribute('data-decided', 'instant');
  const natural = first.getByTestId('sentence-row-natural');
  await expect(natural.getByTestId('answer-diff-line')).toContainText('Natural');
  // What he left out (吃饭) stays greyed in his take against the sentence.
  await expect(natural.locator('[data-kind="missing"]').first()).toBeVisible();
  const reply = await (await skipped).json() as { skipped?: string; check: unknown };
  expect(reply.skipped).toBe('quiet');
  expect(reply.check).toBeNull();
  await expect(first.getByTestId('sentence-practise-verdict')).toHaveCount(0);
  await first.scrollIntoViewIfNeeded();
  await shot(page, '01-instant-green');

  // Explain more ›: Claude on demand (the fake check), shown in place.
  await first.getByTestId('answer-why-more').click();
  await expect(first.getByTestId('answer-why-detail')).toBeVisible({ timeout: 15000 });
  await expect(result).toHaveAttribute('data-result', 'right');
  await shot(page, '02-instant-green-explain-more');

  // 2. A server that did ask Claude (an older one, a read that differed): its "almost" lands 2.5 s later — ignored.
  const checks = holdChecks(page, { check: { verdict: 'almost', headline: 'Close — 吃饭 says it is a meal.', corrected: '', corrected_pinyin: '', tips: [], suggested: 'missed_it' }, cached: false, ms: 5 });
  const second = await sayInChinese(page, 1, '谁来请客');
  const second_ = second.getByTestId('sentence-practise-result');
  await expect(second_).toHaveAttribute('data-decided', 'instant', { timeout: 5000 });
  expect(checks.bodies.at(-1)).toMatchObject({ instant: true, skip_if_quiet: true, focus: '请客', exercise_type: 'translate', input: 'spoken' });
  await checks.release();
  await expect(second_).toHaveAttribute('data-claude', 'ignored', { timeout: 10000 });
  await expect(second_).toHaveAttribute('data-result', 'right');
  await expect(second.getByTestId('sentence-row-natural')).toBeVisible();
  await expect(second.getByTestId('sentence-practise-verdict')).toHaveCount(0);
});

test('not quiet: the instant line at once while Claude checks, then Claude\'s verdict replaces it', async ({ page, request }) => {
  test.setTimeout(180_000);
  await openAnswerSide(page, request, 'yellow');

  // ≈ Could be better (the stand-in: 吗吗 → could be more natural) while Claude's check is held.
  const checks = holdChecks(page);
  const row = await sayInChinese(page, 0, '今天我请客吗吗');
  const line = row.getByTestId('sentence-row-instant');
  await expect(line).toHaveAttribute('data-tone', 'close', { timeout: 5000 });
  await expect(line.getByTestId('sentence-row-instant-main')).toHaveText('≈ Could be better');
  await expect(line.getByTestId('sentence-row-issue-more_natural')).toHaveText('Could be more natural');
  await expect(row.getByTestId('sentence-practise-checking')).toBeVisible();
  await expect(row.getByTestId('sentence-practise-result')).toHaveAttribute('data-result', 'checking');
  expect(checks.bodies[0]).toMatchObject({ instant: true, skip_if_quiet: true });
  await row.scrollIntoViewIfNeeded();
  await shot(page, '03-instant-yellow-while-checking');

  // Claude's verdict lands: it replaces the instant line (never a chip beside it).
  await checks.release();
  await expect(row.getByTestId('sentence-practise-verdict')).toBeVisible({ timeout: 15000 });
  await expect(row.getByTestId('sentence-row-instant')).toHaveCount(0);
  await expect(row.getByTestId('sentence-practise-checking')).toHaveCount(0);
  await expect(row.getByTestId('sentence-practise-result')).toHaveAttribute('data-decided', 'claude');
  await shot(page, '04-after-claude');

  // ✗ Hard to follow (the stand-in: 乱) at once, with its other flag as a pill — Claude held again.
  const again = holdChecks(page);
  const red = await sayInChinese(page, 1, '谁乱请客');
  const redLine = red.getByTestId('sentence-row-instant');
  await expect(redLine).toHaveAttribute('data-tone', 'wrong', { timeout: 5000 });
  await expect(redLine.getByTestId('sentence-row-instant-main')).toHaveText('✗ Hard to follow');
  await expect(redLine.getByTestId('sentence-row-issue-something_off')).toBeVisible();
  await red.scrollIntoViewIfNeeded();
  await shot(page, '05-instant-red-while-checking');
  await again.release();
  await expect(red.getByTestId('sentence-practise-verdict')).toBeVisible({ timeout: 15000 });
  await expect(red.getByTestId('sentence-row-instant')).toHaveCount(0);
});
