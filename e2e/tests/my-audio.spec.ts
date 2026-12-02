import { test, expect, APIRequestContext, Page } from '@playwright/test';

test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/**
 * 🎧 My audio (docs/REAL_VOICES.md "My audio"): upload a tiny generated WAV (silence) from the page;
 * in E2E_TEST_MODE the stand-in transcriber gives it six made-up lines; the file is then indexed
 * for Real voices (a .wav can't be cut, so it plays by seeking) and found by a search — for its
 * owner only. Synthetic audio only.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOT_DIR;

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** A mono 8 kHz 16-bit WAV of `seconds` of silence. */
function silentWav(seconds: number): Buffer {
  const samples = 8000 * seconds;
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples * 2, 40);
  return b;
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test('upload a file → transcribed → indexed → found by search, for its owner only', async ({ page, request }) => {
  test.setTimeout(150_000);
  const email = `my-audio-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  await api(request, '/api/profile/real-voices', { method: 'PUT', token, data: { real_voices: true } });

  await page.goto(`/my-audio?session_token=${token}`);
  await expect(page.getByTestId('my-audio-page')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('my-audio-file').setInputFiles({ name: 'lesson-07.wav', mimeType: 'audio/wav', buffer: silentWav(3) });
  await page.getByTestId('my-audio-title').fill('Lesson 7: Weekends');
  await page.getByTestId('my-audio-label').fill('Made-up Course Book');
  await shot(page, '01-my-audio-add');
  await page.getByTestId('my-audio-upload').click();
  const item = page.getByTestId('my-audio-item').first();
  await expect(item).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
  await expect(item).toContainText('Lesson 7: Weekends');
  await shot(page, '02-my-audio-list');

  // Indexed for Real voices: a word of the stand-in transcript.
  const r = await api<{ matches: Array<{ kind: string; playable: string; title: string }> }>(request, `/api/real-voices?q=${encodeURIComponent('公园')}`, { token });
  expect(r.matches[0]).toMatchObject({ kind: 'upload', playable: 'seek', title: 'Lesson 7: Weekends' });
  const other = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email: `my-audio-other-${Date.now()}@test.e2e`, name: 'Other' } });
  expect((await api<{ matches: unknown[] }>(request, `/api/real-voices?q=${encodeURIComponent('公园')}`, { token: other.session_token })).matches).toEqual([]);

  // Open → the transcript, ▶ per sentence.
  await item.getByTestId('my-audio-open').click();
  await expect(page.getByTestId('real-voices-source-page')).toBeVisible();
  await expect(page.getByTestId('real-voices-source-seg').first()).toBeVisible();
  await expect(page.getByTestId('real-voices-source-page')).toContainText('公园');
  await shot(page, '03-my-audio-transcript');
});
