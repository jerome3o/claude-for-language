import { test, expect } from './fixtures/auth';

/**
 * Say it back — hands-free turns in a composed audio lesson (docs/AUDIO_LESSONS.md "Say it back"). A plan
 * with two `say` blocks is made through the API (the real worker: the chime synthesised, the voices the E2E
 * fakes), then played in the player with hands-free on: at each turn the lesson stops, the microphone opens
 * (Chromium's fake device), the take goes to the transcription stand-in (no live key → POST /api/transcribe,
 * mocked: a right take, then a wrong one), the player dings / buzzes, counts, carries on, and shows the
 * summary; the progress survives a reload.
 */
test.use({
  permissions: ['microphone'],
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
  },
});

const RIGHT = '我打算去爬山。';
const SECOND = '周末快乐。';

test('hands-free: the lesson stops at each turn, listens, dings / buzzes, carries on, then the summary', async ({ authenticatedPage: page, testUser, request }) => {
  test.setTimeout(180_000);
  const API_URL = process.env.E2E_API_URL || 'http://localhost:8787';
  const headers = { Authorization: `Bearer ${testUser.sessionToken}` };
  const plan = {
    version: 1,
    title: '跟我说：周末',
    blocks: [
      { type: 'chapter', title: '跟我说' },
      { type: 'zh', hanzi: '我们练习两个句子。' },
      { type: 'say', hanzi: RIGHT, english: "I'm planning to go hiking.", times: 1, max_tries: 2, listen_ms: 2000 },
      { type: 'say', hanzi: SECOND, english: 'Happy weekend!', times: 1, max_tries: 1, listen_ms: 2000 },
      { type: 'zh', hanzi: '下次见。' },
    ],
  };
  const dry = await request.post(`${API_URL}/api/audio-lessons/composed/preview`, { headers, data: { plan } });
  expect(dry.ok()).toBe(true);
  const preview = await dry.json();
  expect(preview.problems).toEqual([]);
  expect(preview.say_points.map((p: { hanzi: string }) => p.hanzi)).toEqual([RIGHT, SECOND]);

  const made = await request.post(`${API_URL}/api/audio-lessons`, { headers, data: { format: 'composed', plan } });
  expect(made.status()).toBe(202);
  const id = (await made.json()).lesson.id as string;
  // A plain listen beside it (no turns) — the list marks only the interactive one.
  const plainPlan = { version: 1, title: '周末的计划', blocks: [{ type: 'chapter', title: '听' }, { type: 'zh', hanzi: '我打算去爬山。' }] };
  const plainMade = await request.post(`${API_URL}/api/audio-lessons`, { headers, data: { format: 'composed', plan: plainPlan } });
  expect(plainMade.status()).toBe(202);
  const plainId = (await plainMade.json()).lesson.id as string;
  for (const lessonId of [id, plainId]) {
    await expect
      .poll(async () => (await (await request.get(`${API_URL}/api/audio-lessons/${lessonId}`, { headers })).json()).lesson.status, { timeout: 90_000 })
      .toBe('ready');
  }

  // The list: "🎤 Interactive · 2 turns" on the lesson with turns, nothing on the plain one.
  await page.gotoAuthenticated('/audio-lessons');
  await expect(page.getByTestId(`al-interactive-${id}`)).toHaveText('🎤 Interactive · 2 turns', { timeout: 30000 });
  await expect(page.getByRole('button', { name: 'Play 周末的计划' })).toBeVisible();
  await expect(page.getByTestId(`al-interactive-${plainId}`)).toHaveCount(0);

  // Transcription: no live key (every take is uploaded); the first take is right, the second is not.
  const heard = ['我打算去爬山', '我打算去吃饭'];
  let uploads = 0;
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => {
    const text = heard[Math.min(uploads, heard.length - 1)];
    uploads++;
    return route.fulfill({ json: { text, language: 'zh', provider: 'e2e' } });
  });

  await page.gotoAuthenticated(`/audio-lessons/${id}`);
  await expect(page.getByText('✓ Saved on this phone · plays offline')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('al-player-interactive')).toHaveText('🎤 Interactive · 2 turns');
  // Hands-free is on by default for a lesson with turns; the transcript marks each turn.
  await expect(page.getByTestId('al-handsfree')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('al-handsfree-note')).toBeVisible();
  await expect(page.getByTestId('al-say-badge')).toHaveText(['🎤 ×1', '🎤 ×1']);

  await page.getByRole('button', { name: 'Play', exact: true }).click();

  // Turn 1: the lesson stops and listens.
  const turn = page.getByTestId('say-turn');
  await expect(turn).toBeVisible({ timeout: 30000 });
  await expect(turn).toContainText("I'm planning to go hiking.");
  await expect(turn).toHaveAttribute('data-phase', 'listening', { timeout: 10000 });
  expect(await page.getByTestId('lesson-audio').evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
  // The take is checked (right) → ding, 很好, and on: the first badge turns ✓.
  await expect(page.getByTestId('al-say-badge').first()).toHaveText('🎤 ✓', { timeout: 30000 });

  // Turn 2: a wrong take → buzz, the model again, and on (max tries 1).
  await expect(turn).toContainText('Happy weekend!', { timeout: 30000 });
  await expect(page.getByTestId('say-take')).toContainText('我打算去吃饭', { timeout: 30000 });
  await expect(page.getByTestId('say-take')).toContainText('✕');

  // The end: the summary.
  const summary = page.getByTestId('say-summary');
  await expect(summary).toBeVisible({ timeout: 60000 });
  await expect(summary).toContainText('1 / 2 right first time');
  expect(uploads).toBe(2);
  await expect(page.getByTestId('al-say-badge')).toHaveText(['🎤 ✓', '🎤 ✓']);

  // The progress is kept on this device: after a reload the turns are done and the summary is there.
  await page.reload();
  await expect(page.getByTestId('say-summary')).toContainText('1 / 2 right first time', { timeout: 30000 });
  // ↺ Practise again opens the turns again; hands-free off turns them into plain pauses.
  await page.getByTestId('say-again').click();
  await expect(page.getByTestId('al-say-badge')).toHaveText(['🎤 ×1', '🎤 ×1']);
  await page.getByTestId('al-handsfree').click();
  await expect(page.getByTestId('al-handsfree')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('al-handsfree-note')).toHaveCount(0);
});
