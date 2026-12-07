import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/**
 * ✨ Make flashcards from a recording (docs/REAL_VOICES.md "Flashcards from a recording"): a seeded ready
 * 📺 Watch video and 🎧 My audio file (made-up lines, silent audio — `POST /api/test/real-voices`), the
 * button on each, the suggestions sheet (the E2E stand-in: a card per new word + a phrase, each with its
 * line; words he already has left unticked), the deck picked (a new one named after the series, or one
 * of his), the notes linked back to the recording, and the card saying where it came from. The Watch
 * player is the dev-build stand-in (never a real video).
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOT_DIR;
const LINES = ['周末我们去公园散步吧。', '公园里的樱花开得特别漂亮。', '你别着急，慢慢来。', '这家火锅店的服务员特别热情。', '我们边吃边聊，好不好？'];

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function seed(request: APIRequestContext, tag: string) {
  const email = `rec-cards-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  await api(request, '/api/profile/real-voices', { method: 'PUT', token: auth.session_token, data: { real_voices: true } });
  const seeded = await api<{ video_id: string; upload_id: string; upload: { status: string } }>(request, '/api/test/real-voices', {
    method: 'POST',
    data: { user_id: auth.user.id, lines: LINES, video: true, upload: true },
  });
  expect(seeded.upload.status).toBe('indexed');
  return { token: auth.session_token, userId: auth.user.id, videoId: seeded.video_id, uploadId: seeded.upload_id };
}

async function standIn(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __watchStandIn: number }).__watchStandIn = 30;
  });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqPtfDwAEPgHfJPpN2QAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: png }));
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

type Note = { id: string; hanzi: string; recording_ref?: string | null; recording_at_ms?: number | null; recording_title?: string | null };

test('📺 Watch: make flashcards from the whole video → a new deck named after the channel → the card says where it came from', async ({ page, request }) => {
  test.setTimeout(150_000);
  const a = await seed(request, 'watch');
  // He already has 樱花 — it is suggested unticked ("Already in your decks").
  const old = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: a.token, data: { name: 'Old words' } });
  await api(request, `/api/decks/${old.id}/notes`, { method: 'POST', token: a.token, data: { hanzi: '樱花', pinyin: 'yīnghuā', english: 'cherry blossom' } });
  await standIn(page);

  await page.goto(`/watch/${a.videoId}?session_token=${a.token}`);
  const open = page.getByTestId('recording-cards-open');
  await expect(open).toBeVisible({ timeout: 30_000 });
  await expect(open).toHaveText('✨ Make flashcards');
  await shot(page, '01-watch-button');
  await open.click();

  const sheet = page.getByTestId('recording-cards-sheet');
  await expect(sheet).toBeVisible();
  const items = sheet.getByTestId('recording-cards-item');
  await expect(items.first()).toBeVisible({ timeout: 30_000 });
  await expect(sheet).toContainText('New words');
  await expect(sheet).toContainText('Phrases & expressions');
  const park = items.filter({ hasText: '公园' }).first();
  await expect(park).toContainText('“周末我们去公园散步吧。” · 0:00');
  await expect(park).toContainText('said 2×');
  await expect(park.getByRole('checkbox')).toBeChecked();
  // Not suggested: words he has (樱花) are never new words.
  await expect(sheet.locator('[data-kind="word"]').filter({ hasText: /^樱花/ })).toHaveCount(0);
  // The default deck: a new one named after the series (the channel).
  await expect(sheet.getByTestId('recording-cards-deck')).toHaveValue('__new__');
  await expect(sheet.getByTestId('recording-cards-deck-name')).toHaveValue('Made-up Channel');
  await shot(page, '02-watch-sheet');

  // Untick one, add the rest.
  const total = await items.count();
  const hotpot = items.filter({ hasText: '火锅' }).first();
  await hotpot.getByRole('checkbox').uncheck();
  await expect(sheet.getByTestId('recording-cards-add')).toHaveText(`Add ${total - 1} card${total - 1 === 1 ? '' : 's'}`);
  await sheet.getByTestId('recording-cards-add').click();
  await expect(sheet.getByTestId('recording-cards-added')).toContainText(`✓ ${total - 1} card`);
  await expect(sheet.getByTestId('recording-cards-added')).toContainText('Made-up Channel');
  await shot(page, '03-watch-added');

  // The notes remember the recording and the line.
  const decks = await api<Array<{ id: string; name: string }>>(request, '/api/decks', { token: a.token });
  const deck = decks.find((d) => d.name === 'Made-up Channel')!;
  expect(deck).toBeTruthy();
  const full = await api<{ notes: Note[] }>(request, `/api/decks/${deck.id}`, { token: a.token });
  expect(full.notes).toHaveLength(total - 1);
  expect(full.notes.some((n) => n.hanzi === '火锅')).toBe(false);
  const parkNote = full.notes.find((n) => n.hanzi === '公园')!;
  expect(parkNote).toMatchObject({ recording_ref: `video:${a.videoId}`, recording_at_ms: 0, recording_title: 'A made-up family drama, episode 1' });

  // Real voices: that video first on these cards.
  const r = await api<{ matches: Array<{ src: string; preferred?: boolean }> }>(request, `/api/real-voices?q=${encodeURIComponent('公园')}&note_id=${parkNote.id}`, { token: a.token });
  expect(r.matches[0]).toMatchObject({ src: `video:${a.videoId}`, preferred: true });

  // A second tap gives the same suggestions back at once.
  await sheet.getByTestId('recording-cards-done').click();
  await open.click();
  await expect(page.getByTestId('recording-cards-sheet').getByTestId('recording-cards-item').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('recording-cards-sheet').getByTestId('recording-cards-item').filter({ hasText: '公园' }).first()).toContainText('Already in your decks');
  await page.getByTestId('recording-cards-sheet').getByRole('button', { name: 'Close' }).first().click();

  // Study one: the answer side says where the card came from.
  await page.goto('/decks');
  await expect(page.getByText('Made-up Channel').first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  for (let k = 0; k < 3; k++) {
    const reveal = page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first();
    if (await page.getByTestId('recording-source-line').isVisible().catch(() => false)) break;
    await reveal.click({ timeout: 30_000 }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
  const line = page.getByTestId('recording-source-line');
  await expect(line).toBeVisible({ timeout: 30_000 });
  await expect(line).toContainText('📺 From A made-up family drama, episode 1');
  await expect(line).toHaveAttribute('href', new RegExp(`/watch/${a.videoId}\\?at=\\d+`));
  await line.scrollIntoViewIfNeeded();
  await shot(page, '04-card-source-line');
});

test('🎧 My audio: make flashcards from an uploaded file → into one of his decks; nobody else can', async ({ page, request }) => {
  test.setTimeout(120_000);
  const a = await seed(request, 'upload');
  const mine = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: a.token, data: { name: 'Course words' } });

  await page.goto(`/my-audio?session_token=${a.token}`);
  const row = page.getByTestId('my-audio-item').first();
  await expect(row).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
  await shot(page, '05-my-audio-list');
  // From the source page too.
  await row.getByTestId('my-audio-open').click();
  await expect(page.getByTestId('real-voices-source-page')).toBeVisible();
  const open = page.getByTestId('recording-cards-open');
  await expect(open).toHaveText('✨ Make flashcards from this recording');
  await shot(page, '06-source-page-button');
  await open.click();

  const sheet = page.getByTestId('recording-cards-sheet');
  const items = sheet.getByTestId('recording-cards-item');
  await expect(items.first()).toBeVisible({ timeout: 30_000 });
  await expect(sheet.getByTestId('recording-cards-deck-name')).toHaveValue('Made-up Course Book');
  // Into his existing deck instead (the deck list is the device's).
  await expect(sheet.getByTestId('recording-cards-deck').locator('option', { hasText: 'Course words' })).toHaveCount(1, { timeout: 30_000 });
  await sheet.getByTestId('recording-cards-deck').selectOption({ label: 'Course words' });
  await expect(sheet.getByTestId('recording-cards-deck-name')).toHaveCount(0);
  await shot(page, '07-upload-sheet');
  const total = await items.count();
  await sheet.getByTestId('recording-cards-add').click();
  await expect(sheet.getByTestId('recording-cards-added')).toContainText('Course words');
  const full = await api<{ notes: Note[] }>(request, `/api/decks/${mine.id}`, { token: a.token });
  expect(full.notes).toHaveLength(total);
  expect(full.notes.every((n) => n.recording_ref === `upload:${a.uploadId}` && n.recording_title === 'Lesson 7: Weekends')).toBe(true);

  // Owner only: another account can't make cards from it, or see its suggestions.
  const other = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email: `rec-cards-other-${Date.now()}@test.e2e`, name: 'Other' } });
  const denied = await request.fetch(`${API}/api/recording-cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${other.session_token}` },
    data: JSON.stringify({ src: `upload:${a.uploadId}` }),
  });
  expect(denied.status()).toBe(404);
});
