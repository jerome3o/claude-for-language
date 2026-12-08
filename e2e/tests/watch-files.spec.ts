import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, APIRequestContext, Page } from '@playwright/test';

test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/**
 * 📺 Watch — his own video files (docs/WATCH.md "Video files"): upload a generated 12-second WebM
 * (ffmpeg's test pattern + a tone — fixtures/watch-file.webm, no real media) from the Watch page; the
 * device pulls its audio track out, both upload in parts, the stand-in transcriber (E2E_TEST_MODE)
 * gives it six made-up lines; the player streams it in a <video> from the owner-only route, the
 * transcript follows the video, `?at=` opens at a moment, and another account gets 404.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOT_DIR;
const VIDEO = readFileSync(join(__dirname, 'fixtures', 'watch-file.webm'));

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; token?: string; data?: unknown } = {}): Promise<{ status: number; body: T }> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  return { status: res.status(), body: (await res.json().catch(() => null)) as T };
}

async function signIn(request: APIRequestContext, who: string): Promise<string> {
  const email = `watch-files-${who}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: who } });
  return r.body.session_token;
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test('a video file: upload from Watch → transcribed → the transcript follows the video; ?at=; owner only', async ({ page, request }) => {
  test.setTimeout(180_000);
  const token = await signIn(request, 'Jerome');

  await page.goto(`/watch?session_token=${token}`);
  await expect(page.getByTestId('watch-file-pick')).toBeVisible({ timeout: 30_000 });
  await shot(page, '01-watch-add-file');
  await page.getByTestId('watch-file-input').setInputFiles({ name: '家常菜.第一集.webm', mimeType: 'video/webm', buffer: VIDEO });
  // The device reads the file and pulls its sound out; the title starts from the file name.
  await expect(page.getByTestId('watch-file-upload')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('watch-file-title')).toHaveValue('家常菜 第一集');
  await expect(page.getByTestId('watch-file-form')).toContainText('The sound is ready');
  await page.getByTestId('watch-file-title').fill('第一集 · 周末');
  await page.getByTestId('watch-file-series').fill('家常菜');
  await shot(page, '02-watch-file-picked');
  await page.getByTestId('watch-file-upload').click();

  // Uploaded → the player, streaming the file; the stand-in transcript arrives.
  await page.waitForURL(/\/watch\/uv_[a-z0-9]+/, { timeout: 60_000 });
  const id = page.url().match(/\/watch\/(uv_[a-z0-9]+)/)![1];
  await expect(page.getByTestId('watch-file-video')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('watch-line-0')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('watch-lines')).toContainText('今天我们聊一聊周末去哪儿玩。');

  // Its track came along: the server has the file and its sound, for him only.
  const detail = await api<{ video: { status: string; kind: string; media_path: string; src: string; lines: unknown[] } }>(request, `/api/watch/videos/${id}`, { token });
  expect(detail.status).toBe(200);
  expect(detail.body.video).toMatchObject({ kind: 'file', media_path: `/api/user-video-media/${id}`, src: `upload:${id}` });
  const item = await api<{ item: { has_track: boolean; media: string; bytes: number } }>(request, `/api/my-audio/${id}`, { token });
  expect(item.body.item).toMatchObject({ has_track: true, media: 'video', bytes: VIDEO.length });
  // Not in My audio (one place only).
  expect((await api<{ items: unknown[] }>(request, '/api/my-audio', { token })).body.items).toEqual([]);

  // ▶ — the video plays and the transcript follows it (line 2 starts at 5.3 s).
  await expect(page.getByTestId('watch-play')).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId('watch-play').click();
  await expect(page.getByTestId('watch-line-1')).toHaveClass(/current/, { timeout: 15_000 });
  await expect(page.getByTestId('watch-card')).toContainText('周末去哪儿玩');
  await shot(page, '03-watch-file-playing');
  await page.getByTestId('watch-play').click();

  // ?at= (a Real voices row / a card's "From…") opens the player at that moment.
  await page.goto(`/watch/${id}?at=10600`);
  await expect(page.getByTestId('watch-file-video')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.getByTestId('watch-file-video').evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(10);
  expect(await page.getByTestId('watch-file-video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(10.8);
  await expect(page.getByTestId('watch-line-2')).toHaveClass(/current/, { timeout: 10_000 });

  // On the list with its 📁 tile.
  await page.goto('/watch');
  const row = page.locator('[data-testid="watch-row"][data-kind="file"]');
  await expect(row).toContainText('第一集 · 周末');
  await expect(row).toContainText('家常菜');
  await shot(page, '04-watch-list-with-file');

  // Another account: 404 everywhere, and the player says so.
  const other = await signIn(request, 'Other');
  expect((await api(request, `/api/watch/videos/${id}`, { token: other })).status).toBe(404);
  expect((await api<{ videos: unknown[] }>(request, '/api/watch', { token: other })).body.videos).toEqual([]);
  const stream = await request.fetch(`${API}/api/user-video-media/${id}`, { headers: { Authorization: `Bearer ${other}`, Range: 'bytes=0-99' } });
  expect(stream.status()).toBe(404);
  const mine = await request.fetch(`${API}/api/user-video-media/${id}`, { headers: { Authorization: `Bearer ${token}`, Range: 'bytes=0-99' } });
  expect(mine.status()).toBe(206);
  await page.goto(`/watch/${id}?session_token=${other}`);
  await expect(page.getByTestId('watch-file-missing')).toBeVisible({ timeout: 30_000 });

  // Back as him: ✕ deletes the file (after asking).
  await page.goto(`/watch?session_token=${token}`);
  page.once('dialog', (d) => void d.accept());
  await page.locator('[data-testid="watch-row"][data-kind="file"]').getByTestId('watch-row-remove').click();
  await expect(page.locator('[data-testid="watch-row"][data-kind="file"]')).toHaveCount(0);
  expect((await api(request, `/api/watch/videos/${id}`, { token })).status).toBe(404);

  // A video picked in 🎧 My audio points to Watch (a file lives in one place only).
  await page.goto('/my-audio');
  await page.getByTestId('my-audio-file').setInputFiles({ name: '家常菜.第二集.webm', mimeType: 'video/webm', buffer: VIDEO });
  await expect(page.getByTestId('my-audio-video-hint')).toBeVisible();
  await shot(page, '05-my-audio-video-hint');
});
