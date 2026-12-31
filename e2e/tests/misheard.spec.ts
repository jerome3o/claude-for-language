import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * 👂 Things you misheard (docs/TONES.md): on the study card's back, long-press a sentence → "I heard something else" →
 * the sentence is there to change → Compare → both are asked for in one voice → "Which one is it?" (a miss, then right
 * answers) → the pair and the answers are on the server; Tone ear lists it, practises it, and removes it with Undo.
 * SHOTS_DIR=<dir> saves the PR screenshots along the way.
 */
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true });

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

function silentWav(seconds: number, rate = 8000): Buffer {
  const samples = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples * 2, 40);
  return buf;
}

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

const SAID = '没有咖啡了，他只好喝茶。';
const HEARD = '没有咖啡了，他最好喝茶。';
type Kept = { pairs: Array<{ said: string; heard: string; heard_english: string | null; deleted: boolean }>; answers: Array<{ played: string; picked: string; where: string }> };

async function longPress(page: Page, row: ReturnType<Page['locator']>) {
  const box = (await row.boundingBox())!;
  const at = { pointerType: 'touch', isPrimary: true, clientX: box.x + 40, clientY: box.y + box.height / 2, bubbles: true };
  await row.dispatchEvent('pointerdown', at);
  await page.waitForTimeout(800);
  await row.dispatchEvent('pointerup', at);
}

/** Answers the whole round; the questions in `miss` get the other sentence. */
async function answerRound(page: Page, total: number, miss: number[], onMiss?: () => Promise<void>, onAsked?: () => Promise<void>) {
  const quiz = page.getByTestId('misheard-quiz');
  for (let i = 0; i < total; i++) {
    await expect(quiz).toHaveAttribute('data-index', String(i));
    await expect(quiz).toHaveAttribute('data-waiting', 'false');
    await expect(quiz).toContainText('A new recording every time');
    if (i === 0) await onAsked?.();
    const played = await quiz.getAttribute('data-played');
    const wrong = miss.includes(i);
    await page.getByTestId(`misheard-choice-${(played === 'said') !== wrong ? 'said' : 'heard'}`).click();
    if (wrong) {
      await onMiss?.();
      await page.getByTestId('misheard-next').click();
    }
  }
}

test('long-press a sentence → what he heard → hear both → which one is it → kept in Tone ear', async ({ page, request }) => {
  test.setTimeout(180_000);
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email: `misheard-${Date.now()}@test.e2e`, name: 'Ear' } });
  const token = auth.session_token;
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Coffee words' } });
  await api(request, `/api/decks/${deck.id}/notes?check=none`, {
    method: 'POST', token,
    data: { hanzi: '只好', pinyin: 'zhǐhǎo', english: 'to have no choice but to', sentence_clue: SAID, sentence_clue_pinyin: 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.', sentence_clue_translation: 'There was no coffee left, so he had to drink tea.' },
  });
  const spoken: Array<{ text: string; voice_id?: string; speed?: number }> = [];
  await page.route('**/api/practice/tts', async (route) => {
    spoken.push(route.request().postDataJSON());
    await route.fulfill({ json: { audio_base64: silentWav(0.4).toString('base64'), content_type: 'audio/wav' } });
  });
  // Every question's own recording (the worker's E2E stand-in makes them).
  const takes: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/me/misheard/take')) takes.push((r.postDataJSON() as { text: string }).text); });
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));

  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Coffee words').first()).toBeVisible({ timeout: 30000 });
  const skip = page.getByRole('button', { name: /Skip recording/i }).first();
  await expect(async () => {
    await page.goto(`/study?deck=${deck.id}&autostart=true`);
    await expect(skip).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 60000 });
  await skip.click();
  const row = page.getByTestId('study-sentences').locator('.sentence-set-row').first();
  await row.locator('.sentence-set-hidden, .sentence-set-reveal').first().click();
  await expect(row.locator('.sentence-set-hanzi')).toHaveText(SAID);

  await longPress(page, row);
  await expect(page.getByTestId('sentence-misheard')).toBeVisible();
  await shot(page, '01-menu');
  await page.getByTestId('sentence-misheard').click();
  const input = page.getByTestId('misheard-input');
  await expect(input).toHaveValue(SAID);
  await expect(page.getByTestId('misheard-compare')).toBeDisabled();
  await input.fill(HEARD);
  await shot(page, '02-what-did-you-hear');
  await page.getByTestId('misheard-compare').click();

  await expect(page.getByTestId('misheard-row-heard')).toContainText(HEARD);
  await expect(page.getByTestId('misheard-row-heard').locator('mark')).toHaveText('最');
  await expect(page.getByTestId('misheard-row-heard')).toContainText('(what you heard)');
  await expect(page.getByTestId('misheard-test')).toBeEnabled();
  const mine = spoken.filter((s) => s.text === SAID || s.text === HEARD);
  expect(new Set(mine.map((s) => s.text)).size).toBe(2);
  expect(new Set(mine.map((s) => `${s.voice_id}|${s.speed}`)).size).toBe(1);
  await shot(page, '03-hear-both');

  await page.getByTestId('misheard-test').click();
  await answerRound(page, 6, [1], () => shot(page, '04-which-one'), () => shot(page, '04-asked'));
  await expect(page.getByTestId('misheard-score')).toContainText('5 of 6');
  expect(takes.length).toBeGreaterThanOrEqual(6);
  expect(new Set(takes)).toEqual(new Set([SAID, HEARD]));
  await page.getByTestId('misheard-done').click();
  await expect(page.getByTestId('misheard-sheet')).toHaveCount(0);

  await expect.poll(async () => (await api<Kept>(request, '/api/me/misheard', { token })).answers.length).toBe(6);
  const kept = await api<Kept>(request, '/api/me/misheard', { token });
  expect(kept.pairs).toMatchObject([{ said: SAID, heard: HEARD, heard_english: `(what you heard) ${HEARD}`, deleted: false }]);
  expect(kept.answers.filter((a) => a.played === a.picked && a.where === 'compare')).toHaveLength(5);

  await page.goto('/practice/tones');
  await expect(page.getByTestId('tone-ear-misheard')).toContainText('Things you misheard · 1');
  await shot(page, '05-tone-ear');
  await page.getByTestId('tone-ear-misheard').click();
  await expect(page.getByTestId('misheard-item')).toHaveCount(1);
  await expect(page.getByTestId('misheard-item')).toContainText('5 of 6 right');
  await shot(page, '06-list');
  await page.getByTestId('misheard-practise').click();
  await answerRound(page, 10, []);
  await expect(page.getByTestId('misheard-round-done')).toContainText('10');
  await page.getByRole('button', { name: 'Back to the list' }).click();
  await expect(page.getByTestId('misheard-item')).toContainText('You can tell them apart');

  await page.getByTestId('misheard-remove').click();
  await expect(page.getByTestId('misheard-item')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('misheard-item')).toHaveCount(1);
  await page.getByTestId('misheard-remove').click();
  await page.getByRole('button', { name: 'Back to Tone ear' }).click();
  await expect.poll(async () => (await api<Kept>(request, '/api/me/misheard', { token })).pairs[0].deleted).toBe(true);
});
