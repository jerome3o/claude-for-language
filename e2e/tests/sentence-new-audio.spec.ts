import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * 🔁 New audio in an example sentence's long-press menu (docs/AUDIO.md "New audio on one sentence"): on the study
 * card's back, long-press a sentence → the sheet has 🔁 New audio next to Hide → "Making new audio…" → the sheet
 * closes, the NEW clip is fetched and played, and the server's row points at a fresh key (E2E_TEST_MODE: the
 * stand-in maker, a silent MP3 stored through the real ensureClip swap). Offline the button is off with "Needs a
 * connection".
 */
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
// The phone (Pixel Fold, folded) — also the PR screenshots' size.
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true });

const API = process.env.E2E_API_URL || 'http://localhost:8787';
/** SHOTS_DIR=… saves the PR screenshots along the way. */
const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function api<T = unknown>(
  request: APIRequestContext,
  path: string,
  opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {},
): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

type Row = { id: string; hanzi: string; audio_url: string | null };

const CLUE = { hanzi: '没有咖啡了，他只好喝茶。', pinyin: 'Méiyǒu kāfēi le, tā zhǐhǎo hē chá.', translation: 'There was no coffee left, so he had to drink tea.' };

async function seed(request: APIRequestContext) {
  const email = `new-audio-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'New audio' } });
  const token = auth.session_token;
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Coffee words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes?check=none`, {
    method: 'POST',
    token,
    data: { hanzi: '只好', pinyin: 'zhǐhǎo', english: 'to have no choice but to', sentence_clue: CLUE.hanzi, sentence_clue_pinyin: CLUE.pinyin, sentence_clue_translation: CLUE.translation },
  });
  return { token, deck, note };
}

async function openCard(page: Page, token: string, deckId: string) {
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Coffee words').first()).toBeVisible({ timeout: 30000 });
  const record = page.getByRole('button', { name: 'Record Your Pronunciation' });
  await expect(async () => {
    await page.goto(`/study?deck=${deckId}&autostart=true`);
    await expect(record).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 60000 });
}

/** A finger held on the row (the long-press menu, 500 ms). */
async function longPress(page: Page, row: ReturnType<Page['locator']>) {
  const box = (await row.boundingBox())!;
  const at = { pointerType: 'touch', isPrimary: true, clientX: box.x + 40, clientY: box.y + box.height / 2, bubbles: true };
  await row.dispatchEvent('pointerdown', at);
  await page.waitForTimeout(800);
  await row.dispatchEvent('pointerup', at);
}

test('long-press a sentence → 🔁 New audio → the clip is replaced and the new one plays', async ({ page, request, context }) => {
  test.setTimeout(150_000);
  const { token, deck, note } = await seed(request);
  const rowId = `${note.id}-card`;
  const before = (await api<{ sentences: Row[] }>(request, `/api/notes/${note.id}/sentences`, { token })).sentences.find((r) => r.id === rowId)!;
  expect(before.hanzi).toBe(CLUE.hanzi);

  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
  // The remake answers after a beat, so the "making" state can be seen.
  let remakes = 0;
  await page.route('**/api/sentences/*/regenerate-audio', async (route) => {
    remakes++;
    await new Promise((r) => setTimeout(r, 1500));
    const res = await route.fetch();
    await route.fulfill({ response: res });
  });
  const clipFetches: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/audio/generated/')) clipFetches.push(req.url());
  });

  await openCard(page, token, deck.id);
  await page.getByRole('button', { name: /Skip recording/i }).first().click();
  const list = page.getByTestId('study-sentences');
  await expect(list).toBeVisible({ timeout: 15000 });
  const first = list.locator('.sentence-set-row').first();
  await first.locator('.sentence-set-hidden, .sentence-set-reveal').first().click();
  await expect(first.locator('.sentence-set-hanzi')).toHaveText(CLUE.hanzi);

  // Long-press → the menu: the sentence, 🔁 New audio, then the hide reasons.
  await longPress(page, first);
  const sheet = page.getByTestId('sentence-hide-sheet');
  await expect(sheet).toBeVisible();
  const button = page.getByTestId('sentence-new-audio');
  await expect(button).toHaveText('🔁 New audio');
  await expect(page.getByTestId('sentence-hide-weird')).toBeVisible();
  await shot(page, '01-menu');

  await button.click();
  await expect(button).toContainText('Making new audio…');
  await expect(button).toBeDisabled();
  await shot(page, '02-making');

  // Made: the sheet closes, the new clip is fetched (played), the server's row points at a fresh key.
  await expect(sheet).toBeHidden({ timeout: 20000 });
  expect(remakes).toBe(1);
  let after: Row | undefined;
  await expect(async () => {
    after = (await api<{ sentences: Row[] }>(request, `/api/notes/${note.id}/sentences`, { token })).sentences.find((r) => r.id === rowId);
    expect(after?.audio_url).toMatch(/^generated\/.+-sentence_[0-9a-f]+\.mp3$/);
    expect(after?.audio_url).not.toBe(before.audio_url);
  }).toPass({ timeout: 10000 });
  await expect.poll(() => clipFetches.some((u) => u.includes(after!.audio_url!)), { timeout: 10000 }).toBe(true);
  await shot(page, '03-after');

  // Offline: the button is off and says why.
  await context.setOffline(true);
  await longPress(page, first);
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId('sentence-new-audio-note')).toHaveText('Needs a connection');
  await expect(button).toBeDisabled();
  await shot(page, '04-offline');
  await context.setOffline(false);
});
