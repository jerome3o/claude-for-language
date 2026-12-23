import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * 🔁 New audio → pick a voice + speed (docs/AUDIO.md "Pick the voice and speed") and "Listening speed" (docs/AUDIO.md
 * "Listening speed"), through the real worker (E2E_TEST_MODE: the preview stand-in, a silent MP3 stored like a take):
 * - on the study card's back, long-press a sentence → 🔁 New audio → the picker: a voice chip, the speed slider,
 *   ▶ Preview (a take is fetched and played; the server's row is unchanged), ↻ Try again (another take), ✓ Use this →
 *   the sheet closes, the server's row points at that take (`-r70`) and it plays. Offline the button is off.
 * - Settings → Listening & voices → Listening speed: the slider saves 75 % of natural speech (and "Speed up slowly"); a stored clip
 *   made at 0.7 then plays at 0.75 / 0.7 = 1.07×, pitch kept.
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


/** Every media element's play(): its src, playbackRate and preservesPitch (the app's players are not in the DOM). */
async function recordPlays(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __plays: Array<{ src: string; rate: number; pitch: boolean | undefined }> };
    w.__plays = [];
    const orig = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement & { preservesPitch?: boolean }) {
      w.__plays.push({ src: this.currentSrc || this.src, rate: this.playbackRate, pitch: this.preservesPitch });
      return orig.call(this).catch(() => undefined) as Promise<void>;
    };
  });
}
const plays = (page: Page) => page.evaluate(() => (window as unknown as { __plays: Array<{ src: string; rate: number; pitch?: boolean }> }).__plays);

async function revealFirstRow(page: Page) {
  await page.getByRole('button', { name: /Skip recording/i }).first().click();
  const list = page.getByTestId('study-sentences');
  await expect(list).toBeVisible({ timeout: 15000 });
  const first = list.locator('.sentence-set-row').first();
  await first.locator('.sentence-set-hidden, .sentence-set-reveal').first().click();
  await expect(first.locator('.sentence-set-hanzi')).toHaveText(CLUE.hanzi);
  return first;
}

test('long-press a sentence → 🔁 New audio → voice + speed → Preview → Try again → Use this: the sentence plays the new clip', async ({ page, request, context }) => {
  test.setTimeout(180_000);
  const { token, deck, note } = await seed(request);
  const rowId = `${note.id}-card`;
  const sentences = async () => (await api<{ sentences: Row[] }>(request, `/api/notes/${note.id}/sentences`, { token })).sentences;
  const before = (await sentences()).find((r) => r.id === rowId)!;
  expect(before.hanzi).toBe(CLUE.hanzi);

  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
  // The preview answers after a beat, so "Making a take…" can be seen.
  const previews: Array<{ voice: string; speed: number; discard?: string | null }> = [];
  await page.route('**/api/sentences/*/audio-preview', async (route) => {
    previews.push(JSON.parse(route.request().postData() ?? '{}'));
    await new Promise((r) => setTimeout(r, 1200));
    await route.fulfill({ response: await route.fetch() });
  });
  const clipFetches: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/audio/generated/')) clipFetches.push(req.url());
  });

  await openCard(page, token, deck.id);
  const first = await revealFirstRow(page);

  // Long-press → the menu: the sentence, 🔁 New audio, then the hide reasons.
  await longPress(page, first);
  const sheet = page.getByTestId('sentence-hide-sheet');
  await expect(sheet).toBeVisible();
  const button = page.getByTestId('sentence-new-audio');
  await expect(button).toHaveText('🔁 New audio');
  await expect(page.getByTestId('sentence-hide-weird')).toBeVisible();
  await shot(page, '04-menu');

  // The picker, in the same sheet.
  await button.click();
  const picker = page.getByTestId('sentence-audio-picker');
  await expect(picker).toBeVisible();
  await expect(page.getByTestId('sentence-pick-voice-1')).toBeVisible({ timeout: 15000 });
  // The voices removed by ear (Dec 2026) are no chip.
  await expect(picker.getByText('News Anchor')).toHaveCount(0);
  await expect(picker.getByText('Mature Woman')).toHaveCount(0);
  await expect(picker.getByText('Kind-hearted Auntie')).toBeVisible();
  await expect(page.getByTestId('sentence-pick-speed-label')).toHaveText('80% · A little slow');
  await expect(page.getByTestId('sentence-pick-use')).toBeDisabled();
  await page.getByTestId('sentence-pick-voice-1').click();
  await expect(page.getByTestId('sentence-pick-voice-1')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('sentence-pick-speed').fill('0.7');
  await expect(page.getByTestId('sentence-pick-speed-label')).toHaveText('70% · A little slow');
  await shot(page, '05-picker');

  // ▶ Preview: a take is made and played; the sentence's clip is untouched.
  await page.getByTestId('sentence-pick-preview').click();
  await expect(page.getByTestId('sentence-pick-status')).toHaveText('Making a take…');
  await expect(page.getByTestId('sentence-pick-retry')).toBeVisible({ timeout: 20000 });
  expect(previews[0]).toMatchObject({ voice: 'Chinese (Mandarin)_Male_Announcer', speed: 0.7, discard: null });
  await expect.poll(() => clipFetches.some((u) => /-sentence_[0-9a-f]+-r70\.mp3/.test(u)), { timeout: 10000 }).toBe(true);
  expect((await sentences()).find((r) => r.id === rowId)!.audio_url).toBe(before.audio_url);
  await expect(page.getByTestId('sentence-pick-use')).toBeEnabled();
  await shot(page, '06-take');

  // ↻ Try again: another take (the first one discarded).
  const fetchedBefore = clipFetches.length;
  await page.getByTestId('sentence-pick-retry').click();
  await expect.poll(() => previews.length, { timeout: 20000 }).toBe(2);
  expect(previews[1].discard).toMatch(/-r70\.mp3$/);
  await expect(page.getByTestId('sentence-pick-retry')).toBeEnabled({ timeout: 20000 });
  await expect.poll(() => clipFetches.length, { timeout: 10000 }).toBeGreaterThan(fetchedBefore);

  // ✓ Use this: the sheet closes, the server's row points at the take, and it plays.
  await page.getByTestId('sentence-pick-use').click();
  await expect(sheet).toBeHidden({ timeout: 20000 });
  let after: Row | undefined;
  await expect(async () => {
    after = (await sentences()).find((r) => r.id === rowId);
    expect(after?.audio_url).toMatch(/^generated\/.+-sentence_[0-9a-f]+-r70\.mp3$/);
    expect(after?.audio_url).not.toBe(before.audio_url);
  }).toPass({ timeout: 10000 });
  expect(previews[1].discard).not.toContain(after!.audio_url!.split('/').pop()!);
  await expect.poll(() => clipFetches.filter((u) => u.includes(after!.audio_url!)).length, { timeout: 10000 }).toBeGreaterThan(0);
  await shot(page, '07-after');

  // Offline: the button is off and says why.
  await context.setOffline(true);
  await longPress(page, first);
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId('sentence-new-audio-note')).toHaveText('Needs a connection');
  await expect(button).toBeDisabled();
  await context.setOffline(false);
});

test('Listening speed: the slider saves a share of natural speech; a stored clip then plays at target / its own rate, pitch kept', async ({ page, request }) => {
  test.setTimeout(180_000);
  const { token, deck, note } = await seed(request);
  const rowId = `${note.id}-card`;
  // A clip made at 0.7 for the card's sentence (the picker's API, as the first test drives it through the UI).
  const take = await api<{ preview_key: string }>(request, `/api/sentences/${rowId}/audio-preview`, { method: 'POST', token, data: { voice: 'Chinese (Mandarin)_Kind-hearted_Antie', speed: 0.7 } });
  await api(request, `/api/sentences/${rowId}/audio-preview/use`, { method: 'POST', token, data: { preview_key: take.preview_key } });

  await recordPlays(page);
  await page.goto(`/settings/listening?session_token=${token}`);
  const setting = page.getByTestId('listening-speed');
  await expect(setting).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('listening-speed-value')).toContainText('As made');
  await setting.scrollIntoViewIfNeeded();
  await shot(page, '01-settings-as-made');
  await page.getByTestId('listening-speed-slider').fill('0.75');
  await expect(page.getByTestId('listening-speed-value')).toContainText('75%');
  const me = async () => (await api<{ listening_speed: { target: number | null; ramp: boolean } }>(request, '/api/auth/me', { token })).listening_speed;
  await expect.poll(async () => (await me()).target, { timeout: 15000 }).toBe(0.75);
  await page.getByTestId('listening-speed-ramp').check();
  await expect.poll(async () => (await me()).ramp, { timeout: 15000 }).toBe(true);
  await expect(setting).toContainText('Next: 78% in 14 days');
  await shot(page, '02-settings-speed-up');

  // Study: ▶ on the card's sentence plays its 0.7 clip at 0.75 / 0.7 = 1.07×, pitch kept.
  await openCard(page, token, deck.id);
  const first = await revealFirstRow(page);
  await page.evaluate(() => { (window as unknown as { __plays: unknown[] }).__plays.length = 0; });
  await first.locator('.sentence-set-play').first().click();
  await expect.poll(async () => (await plays(page)).length, { timeout: 15000 }).toBeGreaterThan(0);
  const played = (await plays(page)).at(-1)!;
  expect(played.rate).toBeCloseTo(1.07, 2);
  expect(played.pitch).toBe(true);
});
