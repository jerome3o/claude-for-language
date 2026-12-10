import { test, expect, APIRequestContext } from '@playwright/test';

/**
 * Scheduled lessons (docs/VIDEO_CALLS.md "Scheduled lessons"): the tutor plans a lesson
 * starting in 5 minutes from the student's page (＋ Add) → the student sees
 * "📞 Lesson with <tutor> …" above Home and the "Next lesson" line → Join opens the
 * relationship's call. ✕ hides it for that lesson; the call page itself never shows it.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

interface SeededUser { id: string; email: string; token: string }

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST' | 'DELETE'; token?: string; data?: unknown } = {}): Promise<{ status: number; body: T }> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  return { status: res.status(), body: (await res.json().catch(() => null)) as T };
}

async function seedUser(request: APIRequestContext, tag: string, name: string): Promise<SeededUser> {
  const email = `lesson-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.body.user.id, email, token: r.body.session_token };
}

test.use({
  ...(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : {}),
  viewport: { width: 412, height: 915 },
});

test('the tutor plans a lesson in 5 minutes → the student sees the banner → Join opens the call', async ({ page, request, browser }) => {
  test.setTimeout(150_000);
  const tutor = await seedUser(request, 'tutor', '王老师');
  const student = await seedUser(request, 'student', 'Sam Student');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  const relId = rel.body.data.id;
  await api(request, `/api/relationships/${relId}/accept`, { method: 'POST', token: student.token });

  // The student, before anything is planned: no banner, no next-lesson line.
  await page.goto(`/?session_token=${student.token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await expect(page.getByTestId('lesson-banner')).toHaveCount(0);
  await expect(page.getByTestId('next-lesson-line')).toHaveCount(0);

  // The tutor: the student's page → Lessons → ＋ Add, today, in 5 minutes.
  const tctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const tp = await tctx.newPage();
  await tp.goto(`/?session_token=${tutor.token}`);
  await tp.locator('.header').waitFor({ timeout: 30000 });
  await tp.goto(`/connections/${relId}`);
  const section = tp.getByTestId('scheduled-lessons');
  await expect(section).toContainText('No lessons planned', { timeout: 30000 });
  await section.getByTestId('add-lesson').click();
  const sheet = tp.getByTestId('add-lesson-sheet');
  await expect(sheet).toBeVisible();
  const { date, time } = await tp.evaluate(() => {
    const d = new Date(Date.now() + 5 * 60_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
  });
  await sheet.locator('#sl-date').fill(date);
  await sheet.locator('#sl-time').fill(time);
  await sheet.getByRole('button', { name: '45 min' }).click();
  await sheet.locator('#sl-note').fill('第八课');
  await sheet.getByTestId('save-lesson').click();
  await expect(sheet).toHaveCount(0);
  await expect(section.getByTestId('scheduled-lesson-row')).toHaveCount(1);
  await expect(section.getByTestId('scheduled-lesson-row')).toContainText('45 min · 第八课');
  // The tutor sees the banner too (it is within 10 minutes of the start); ✕ hides it for this lesson.
  await expect(tp.getByTestId('lesson-banner')).toContainText('Lesson with Sam', { timeout: 15000 });
  await tp.getByTestId('lesson-banner-close').click();
  await expect(tp.getByTestId('lesson-banner')).toHaveCount(0);
  await tp.goto('/more');
  await tp.locator('.header').waitFor({ timeout: 30000 });
  await expect(tp.getByTestId('lesson-banner')).toHaveCount(0);

  // The API: both sides list it; the student can't change it.
  const listed = await api<{ lessons: Array<{ id: string; my_role: string; other_user_name: string; duration_minutes: number }> }>(request, '/api/scheduled-lessons', { token: student.token });
  expect(listed.body.lessons).toHaveLength(1);
  expect(listed.body.lessons[0]).toMatchObject({ my_role: 'student', other_user_name: '王老师', duration_minutes: 45 });
  expect((await api(request, `/api/scheduled-lessons/${listed.body.lessons[0].id}`, { method: 'DELETE', token: student.token })).status).toBe(403);

  // The student: the bar above Home and the next-lesson line.
  await page.reload();
  await page.locator('.header').waitFor({ timeout: 30000 });
  const banner = page.getByTestId('lesson-banner');
  await expect(banner).toBeVisible({ timeout: 30000 });
  await expect(banner).toContainText(/Lesson with 王老师 in [1-5] min/);
  await expect(page.getByTestId('next-lesson-line')).toContainText('Next lesson with 王老师: Today');

  // Other main pages show it too.
  await page.goto('/decks');
  await expect(page.getByTestId('lesson-banner')).toBeVisible({ timeout: 15000 });

  // Join → the relationship's call (started now, since none is live).
  await page.getByTestId('lesson-banner-join').click();
  await page.waitForURL(/\/calls\/[^/]+$/, { timeout: 30000 });
  const callId = new URL(page.url()).pathname.split('/').pop()!;
  const calls = await api<{ calls: Array<{ id: string; relationship_id: string }> }>(request, '/api/calls?live=1', { token: tutor.token });
  expect(calls.body.calls.find((c) => c.id === callId)?.relationship_id).toBe(relId);
  // Never on the call page.
  await expect(page.getByTestId('lesson-banner')).toHaveCount(0);


  await tctx.close();
});
