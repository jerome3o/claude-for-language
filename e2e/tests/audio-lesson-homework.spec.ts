import { test, expect, APIRequestContext } from '@playwright/test';

/**
 * Voice-only homework (docs/HOMEWORK.md §13): the tutor makes a composed audio lesson with a say turn in HER
 * account, sends it from "Send homework" → 🎧 Audio; the student gets their own copy, opens it from the homework
 * page, the lesson stops at the turn and listens (Chromium's fake microphone, the transcription stand-in answers
 * right), and at the end the homework is done with the result — which the tutor sees on the student's page.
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

const API = process.env.E2E_API_URL || 'http://localhost:8787';

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function seedUser(request: APIRequestContext, tag: string, name: string) {
  const email = `alhw-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.user.id, email, token: r.session_token };
}

test('tutor sends an audio lesson → the student says it back → done, and the tutor sees the result', async ({ page, request }) => {
  test.setTimeout(240_000);
  const tutor = await seedUser(request, 'tutor', 'Minghui');
  const student = await seedUser(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const relId = rel.data.id;

  // In HER account: a short composed lesson with one turn.
  const plan = {
    version: 1,
    title: '跟我说：爬山',
    blocks: [
      { type: 'zh', hanzi: '我打算去爬山。', english: "I'm planning to go hiking." },
      { type: 'say', hanzi: '我打算去爬山。', english: "I'm planning to go hiking.", times: 1, max_tries: 2, listen_ms: 2000 },
      { type: 'zh', hanzi: '很好，下次见。' },
    ],
  };
  const made = await api<{ lesson: { id: string } }>(request, '/api/audio-lessons', { method: 'POST', token: tutor.token, data: { format: 'composed', plan } });
  await expect
    .poll(async () => (await api<{ lesson: { status: string } }>(request, `/api/audio-lessons/${made.lesson.id}`, { token: tutor.token })).lesson.status, { timeout: 90_000 })
    .toBe('ready');

  // ---- Tutor: Send homework → 🎧 Audio → the lesson → Send.
  await page.goto(`/connections/${relId}?session_token=${tutor.token}`);
  await page.getByRole('button', { name: '📤 Send homework' }).first().click({ timeout: 30_000 });
  await page.getByTestId('send-audio-tab').click();
  await page.getByTestId('send-audio-option').filter({ hasText: '跟我说：爬山' }).click();
  await page.getByTestId('send-audio-send').click();
  await expect(page.locator('.td-result')).toContainText('Sent “跟我说：爬山” to Jerome', { timeout: 15_000 });

  const mine = await api<{ assignments: Array<{ id: string; kind: string; target_id: string; details: { say_points: number } }> }>(request, '/api/me/homework', { token: student.token });
  expect(mine.assignments).toHaveLength(1);
  expect(mine.assignments[0]).toMatchObject({ kind: 'audio_lesson', details: { say_points: 1 } });
  const copyId = mine.assignments[0].target_id;
  expect(copyId).not.toBe(made.lesson.id);

  // ---- Student: the homework → open the lesson → the turn → done at the end.
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: '我打算去爬山', language: 'zh', provider: 'e2e' } }));
  await page.goto(`/homework?session_token=${student.token}`);
  const row = page.getByTestId('hw-row').filter({ hasText: '跟我说：爬山' });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.click();
  await expect(page.getByTestId('audio-lesson-pass')).toContainText('1 turn to say');
  await page.getByTestId('audio-lesson-pass-open').click();
  await expect(page).toHaveURL(new RegExp(`/audio-lessons/${copyId}$`));
  await expect(page.getByText('Homework from Minghui')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('✓ Saved on this phone · plays offline')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByTestId('say-summary')).toContainText('1 / 1 right first time', { timeout: 90_000 });

  // The done event reaches the server with the result; the tutor sees it on the student's page.
  await expect
    .poll(async () => (await api<{ assignments: Array<{ status: string }> }>(request, '/api/me/homework', { token: student.token })).assignments[0].status, { timeout: 30_000 })
    .toBe('done');
  const theirs = await api<{ assignments: Array<{ done_note?: string }> }>(request, `/api/relationships/${relId}/homework`, { token: tutor.token });
  expect(theirs.assignments[0].done_note).toBe('🎧 Said back: 1 / 1 right first time');
});
