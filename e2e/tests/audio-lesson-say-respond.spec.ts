import { test, expect } from './fixtures/auth';

/**
 * Say it back — open answers (docs/AUDIO_LESSONS.md "Say it back — open answers"). A composed plan with two
 * "respond" turns (open questions) is made through the API, then played with hands-free on: at each turn the lesson
 * stops and listens (Chromium's fake microphone, the transcription stand-in mocked), the answer — not one of the
 * examples — goes to the worker's judge (POST /api/audio-lessons/:id/say/:n/judge; its E2E stand-in: ✓ for a weekend
 * answer, ✕ + a better version for one about 明天), and the card shows the question, what he said, ✓ / ✕, the reason
 * and the better version; then the summary.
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

test('hands-free open questions: judged by meaning — ✓, then a needs-work answer with the better version', async ({ authenticatedPage: page, testUser, request }) => {
  test.setTimeout(180_000);
  const API_URL = process.env.E2E_API_URL || 'http://localhost:8787';
  const headers = { Authorization: `Bearer ${testUser.sessionToken}` };
  const plan = {
    version: 1,
    title: '回答问题：周末',
    blocks: [
      { type: 'chapter', title: '回答问题' },
      { type: 'zh', hanzi: '我问，你回答。' },
      {
        type: 'say', check: 'respond', question: '你周末做了什么？', english: 'What did you do at the weekend?',
        expect: 'says what they did at the weekend, in the past tense', examples: ['我周末去爬山了。'], must_use: '了', listen_ms: 2000,
      },
      {
        type: 'say', check: 'respond', question: '你上个周末去哪儿了？', english: 'Where did you go last weekend?',
        expect: 'says where they went last weekend', examples: ['我上个周末去公园了。'], max_tries: 1, listen_ms: 2000,
      },
      { type: 'zh', hanzi: '下次见。' },
    ],
  };
  const dry = await request.post(`${API_URL}/api/audio-lessons/composed/preview`, { headers, data: { plan } });
  expect(dry.ok()).toBe(true);
  const preview = await dry.json();
  expect(preview.problems).toEqual([]);
  expect(preview.say_points.map((p: { check: string; question: string }) => [p.check, p.question])).toEqual([['respond', '你周末做了什么？'], ['respond', '你上个周末去哪儿了？']]);

  const made = await request.post(`${API_URL}/api/audio-lessons`, { headers, data: { format: 'composed', plan } });
  expect(made.status()).toBe(202);
  const id = (await made.json()).lesson.id as string;
  await expect
    .poll(async () => (await (await request.get(`${API_URL}/api/audio-lessons/${id}`, { headers })).json()).lesson.status, { timeout: 90_000 })
    .toBe('ready');

  // Transcription: no live key (every take is uploaded). Turn 1: a fine answer (not an example) → the judge's ✓;
  // turn 2: an answer about tomorrow → ✕ + the better version.
  const heard = ['我周末跟朋友去游泳了', '我明天去公园'];
  let uploads = 0;
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => {
    const text = heard[Math.min(uploads, heard.length - 1)];
    uploads++;
    return route.fulfill({ json: { text, language: 'zh', provider: 'e2e' } });
  });
  const verdicts: Array<{ ok: boolean; better_zh?: string }> = [];
  page.on('response', async (res) => {
    if (/\/say\/\d+\/judge$/.test(res.url()) && res.ok()) verdicts.push(await res.json());
  });

  await page.gotoAuthenticated(`/audio-lessons/${id}`);
  await expect(page.getByText('✓ Saved on this phone · plays offline')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('al-handsfree')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  // Turn 1: the question on the card, never the answer; it listens.
  const turn = page.getByTestId('say-turn');
  await expect(turn).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('say-question')).toContainText('你周末做了什么？');
  await expect(turn).toContainText('What did you do at the weekend?');
  await expect(page.getByTestId('say-must-use')).toHaveText('Use 了');
  await expect(turn).not.toContainText('我周末去爬山了。');
  await expect(turn).toHaveAttribute('data-phase', 'listening', { timeout: 10000 });
  // Judged ✓ → the first badge turns ✓.
  await expect(page.getByTestId('al-say-badge').first()).toHaveText('🎤 ✓', { timeout: 30000 });

  // Turn 2: ✕ with the reason and the better version.
  await expect(page.getByTestId('say-question')).toContainText('你上个周末去哪儿了？', { timeout: 30000 });
  await expect(page.getByTestId('say-take')).toContainText('我明天去公园', { timeout: 30000 });
  await expect(page.getByTestId('say-better')).toContainText('我上个周末去公园了。', { timeout: 30000 });
  await expect(page.getByTestId('say-reason')).toContainText('tomorrow');
  await expect(page.getByTestId('say-take')).toContainText('✕');

  // The end: the summary.
  const summary = page.getByTestId('say-summary');
  await expect(summary).toBeVisible({ timeout: 60000 });
  await expect(summary).toContainText('1 / 2 right first time');
  expect(uploads).toBe(2);
  expect(verdicts.map((v) => v.ok)).toEqual([true, false]);
  expect(verdicts[1].better_zh).toBe('我上个周末去公园了。');
});
