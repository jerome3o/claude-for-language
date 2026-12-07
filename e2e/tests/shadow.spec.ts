import { test, expect, APIRequestContext, Page } from '@playwright/test';

/**
 * 🗣 Shadow (docs/WATCH.md "Shadow", docs/REAL_VOICES.md): say each line after the speaker.
 * - Watch with the dev-build stand-in player (never a real YouTube frame) and the E2E stand-in transcript: the line
 *   plays, pauses at its end, the microphone opens by itself (Chromium's fake device), ⏹ → the take is transcribed
 *   (the upload path, mocked) → "You said" + the score → ➡ Next line.
 * - A video whose owner turned embedding off (the stand-in fails with 150): added without its length, the transcript
 *   made anyway, the reader — each line read with the app voice (practice TTS, mocked) — and Shadow on it.
 * - 🎧 My audio: a generated WAV, its stand-in transcript, Shadow on the source page.
 * Synthetic content only.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHADOW_SHOTS;

test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

const videoId = () => `Sh${Math.random().toString(36).slice(2, 11).padEnd(9, 'x')}`;

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** A mono 8 kHz 16-bit WAV of `seconds` of silence. */
function silentWav(seconds: number): Buffer {
  const samples = Math.round(8000 * seconds);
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

/** Sign in, the stand-in player, YouTube thumbnails answered locally, the take's transcription mocked (upload path). */
async function setup(page: Page, request: APIRequestContext, said: () => string) {
  const email = `shadow-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  await page.addInitScript(() => {
    (window as unknown as { __watchStandIn: number }).__watchStandIn = 60;
    try {
      localStorage.setItem('chat-notify-nudge-dismissed', '1');
      localStorage.setItem('shadow.handsFree', '1');
      localStorage.setItem('shadow.autoAdvance', '0');
      localStorage.setItem('shadow.listenFirst', '0');
    } catch {
      /* ignore */
    }
  });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqPtfDwAEPgHfJPpN2QAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: png }));
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: said(), language: 'zh', provider: 'test' } }));
  // The app voice: a short silent clip (the reader's TTS is mocked — no provider call).
  const clip = silentWav(0.4).toString('base64');
  await page.route('**/api/practice/tts', (route) => route.fulfill({ json: { audio_base64: clip, content_type: 'audio/wav' } }));
  await page.goto(`/?session_token=${token}`);
  await page.waitForLoadState('networkidle');
  return token;
}

/** The microphone opened by itself after the line: stop the take, the mocked transcript comes back checked. */
async function sayIt(page: Page, panel: string) {
  await expect(page.getByTestId(panel)).toHaveAttribute('data-phase', 'listening', { timeout: 20_000 });
  await page.getByTestId(`${panel}-mic`).click();
  await expect(page.getByTestId(`${panel}-result`)).toBeVisible({ timeout: 20_000 });
}

test('watch: 🗣 Shadow — the line plays, pauses, the mic opens, "You said" + score, next line', async ({ page, request }) => {
  test.setTimeout(150_000);
  let said = '你怎么才回来？饭都凉了。';
  await setup(page, request, () => said);
  const id = videoId();
  await page.goto(`/watch/${id}?source=paste`);
  await expect(page.getByTestId('watch-stand-in')).toBeVisible();
  await expect(page.getByTestId('watch-lines').locator('li.watch-line').first()).toBeVisible({ timeout: 40_000 });

  await page.getByTestId('watch-shadow-start').click();
  const panel = page.getByTestId('watch-shadow');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('watch-shadow-count')).toContainText('Line 1 of');
  // Never over the player: the panel is below the video. The line plays first.
  await expect(page.getByTestId('watch-stand-in')).toHaveAttribute('data-playing', 'true');
  const video = await page.getByTestId('watch-video').boundingBox();
  const box = await panel.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(video!.y + video!.height - 1);
  await expect(panel).toHaveAttribute('data-phase', 'playing');
  await shot(page, '01-watch-shadow-listen');
  await expect(panel).toHaveAttribute('data-phase', 'listening', { timeout: 20_000 });
  // Nothing plays into the take: the stand-in is paused while the microphone is open.
  await expect(page.getByTestId('watch-stand-in')).toHaveAttribute('data-playing', 'false');
  await shot(page, '02-watch-shadow-listening');
  await page.getByTestId('watch-shadow-mic').click();
  const result = page.getByTestId('watch-shadow-result');
  await expect(result).toBeVisible({ timeout: 20_000 });
  await expect(result).toHaveAttribute('data-state', /match|sound/);
  await expect(page.getByTestId('watch-shadow-score')).toContainText('100%');
  await shot(page, '03-watch-shadow-result');

  // ➡ Next line: a take that misses some of it → marked, with the share right.
  said = '学校今天开会';
  await page.getByTestId('watch-shadow-next').click();
  await expect(page.getByTestId('watch-shadow-count')).toContainText('Line 2 of');
  await sayIt(page, 'watch-shadow');
  await expect(result).toHaveAttribute('data-state', /close|wrong|contains/);
  await expect(page.getByTestId('watch-shadow-score')).toContainText('of the line right');
  await expect(page.getByTestId('watch-shadow-summary')).toContainText('2 lines');
  await shot(page, '04-watch-shadow-partial');

  // Listen first: the next line's Chinese is covered until he has had a go.
  await page.getByTestId('watch-shadow-listen-first').click();
  said = '老师说什么了？是不是又说你上课不认真？';
  await page.getByTestId('watch-shadow-next').click();
  await expect(page.getByTestId('watch-shadow-covered')).toBeVisible();
  await sayIt(page, 'watch-shadow');
  await expect(page.getByTestId('watch-shadow-covered')).toHaveCount(0);
  await expect(page.getByTestId('watch-shadow-zh')).toContainText('老师说什么了');

  await page.getByTestId('watch-shadow-done').click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId('watch-card')).toBeVisible();
});

test('watch: embedding off → added without its length, the reader with the app voice, and Shadow on it', async ({ page, request }) => {
  test.setTimeout(150_000);
  const said = '你怎么才回来？饭都凉了。';
  await setup(page, request, () => said);
  await page.addInitScript(() => {
    (window as unknown as { __watchStandInFail: number }).__watchStandInFail = 150;
  });
  const id = videoId();
  const added = page.waitForRequest((r) => r.url().endsWith('/api/watch/videos') && r.method() === 'POST');
  await page.goto(`/watch/${id}?source=paste`);
  const problem = page.getByTestId('watch-player-problem');
  await expect(problem).toContainText("This video can't play inside the app");
  await expect(problem).toContainText('app’s voice');
  await expect(page.getByTestId('watch-reader-real-voices')).toContainText('🎧 My audio');
  await expect(problem.getByRole('link', { name: '▶ Watch on YouTube ↗' })).toHaveAttribute('href', `https://www.youtube.com/watch?v=${id}`);
  await expect(page.getByTestId('watch-stand-in')).toHaveCount(0);
  expect((await added).postDataJSON()).toMatchObject({ video_id: id, embeddable: false });

  // The transcript is made from the whole video (the stand-in: 2 minutes) and read with the app voice.
  await expect(page.getByTestId('watch-lines').locator('li.watch-line').first()).toBeVisible({ timeout: 40_000 });
  const tts = page.waitForRequest('**/api/practice/tts');
  await page.getByRole('button', { name: 'Next line' }).click();
  await tts;
  await expect(page.getByTestId('watch-reader-voice')).toContainText('App voice');
  await shot(page, '05-watch-reader');

  await page.getByTestId('watch-shadow-start').click();
  await expect(page.getByTestId('watch-shadow')).toContainText('App voice — not the original speaker');
  await sayIt(page, 'watch-shadow');
  await expect(page.getByTestId('watch-shadow-result')).toBeVisible();
  await shot(page, '06-watch-reader-shadow');
  await page.getByTestId('watch-shadow-done').click();
});

test('my audio: 🗣 Shadow on the source page with the real recording', async ({ page, request }) => {
  test.setTimeout(150_000);
  let said = '';
  const token = await setup(page, request, () => said);
  await api(request, '/api/profile/real-voices', { method: 'PUT', token, data: { real_voices: true } });
  await page.goto('/my-audio');
  await expect(page.getByTestId('my-audio-page')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('my-audio-file').setInputFiles({ name: 'weekend-chat.wav', mimeType: 'audio/wav', buffer: silentWav(40) });
  await page.getByTestId('my-audio-title').fill('Weekend chat');
  await page.getByTestId('my-audio-upload').click();
  const item = page.getByTestId('my-audio-item').first();
  await expect(item).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
  await item.getByTestId('my-audio-open').click();
  await expect(page.getByTestId('real-voices-source-seg').first()).toBeVisible();
  const first = (await page.getByTestId('real-voices-source-seg').first().locator('.rv-zh').textContent()) ?? '';
  said = first;

  await page.getByTestId('real-voices-source-shadow').click();
  const panel = page.getByTestId('rv-shadow');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('rv-shadow-count')).toContainText('Line 1 of');
  await sayIt(page, 'rv-shadow');
  await expect(page.getByTestId('rv-shadow-result')).toHaveAttribute('data-state', /match|sound/);
  await expect(page.getByTestId('rv-shadow-score')).toContainText('100%');
  await shot(page, '07-my-audio-shadow');
  await page.getByTestId('rv-shadow-done').click();
  await expect(panel).toHaveCount(0);
});
