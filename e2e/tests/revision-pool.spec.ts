import { test, expect, APIRequestContext, Page } from '@playwright/test';

/**
 * 🔁 Today's revision — the mini lesson revisions pooled into one time-boxed run a day
 * (shared/study/revisionPool.ts; docs/STUDY_SESSION.md "Today's revision (pooled, time-boxed)"):
 * - several lessons with a revision due → Home shows ONE "Today's revision" row (2 lessons, ~N min,
 *   "1 more waiting") and no row per lesson;
 * - the run mixes the questions of both lessons (each titled with its lesson), with the retry round;
 * - the end records each lesson as its own run: one done for good, one back in a week;
 * - Home then says "✓ done today · 1 more waiting".
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const DAY = 86_400_000;

interface SeededUser { id: string; token: string }

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function seedUser(request: APIRequestContext): Promise<SeededUser> {
  const email = `pool-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  return { id: r.user.id, token: r.session_token };
}

const choice = (question: string, right: string, wrong: string) => ({ type: 'choice', question, options: [{ hanzi: right }, { hanzi: wrong }], correct: 0 });
const note = (title: string, body: string) => ({ type: 'note', title, body });

const BA = '把字句 · 我把书放好了';
const LE = '了 · 我吃了饭';
const BIG = '综合练习 · 越…越…';

const specs = {
  [BA]: { title: BA, icon: '🧩', sections: [{ exercises: [
    note('把 + object + verb + result', '把 moves the object before the verb: 我把书放在桌子上了。'),
    choice('Which one is a 把 sentence?', '我把书放在桌子上了。', '我书把放在桌子上了。'),
    choice('Which one means "I closed the door"?', '我把门关上了。', '我把门开了。'),
  ] }] },
  [LE]: { title: LE, icon: '🍜', sections: [{ exercises: [
    note('了 after the verb', '了 marks a finished action: 我吃了饭。'),
    choice('Which one means "I ate"?', '我吃了饭。', '我吃饭了吗？'),
    choice('Which one means "he went"?', '他去了。', '他去吗？'),
  ] }] },
  // A big revision (every question missed): it doesn't fit in today's 10 minutes — it waits.
  [BIG]: { title: BIG, icon: '🔁', sections: [{ exercises: Array.from({ length: 12 }, (_, i) => [
    note(`越…越… ${i + 1}`, '越来越 = more and more: 天气越来越冷了。'),
    choice(`越…越… question ${i + 1}`, '天气越来越冷了。', '天气越冷越来了。'),
  ]).flat() }] },
};

async function createLesson(request: APIRequestContext, user: SeededUser, spec: unknown): Promise<string> {
  const created = await api<{ lesson: { id: string } } | { id: string }>(request, '/api/custom-lessons', { method: 'POST', token: user.token, data: { spec } });
  return 'lesson' in created ? created.lesson.id : created.id;
}

type Lessons = { lessons: Array<{ id: string; completions?: Array<{ id: string; outcome: { keys: string[]; missed: string[] } | null }> }> };

async function outcomes(request: APIRequestContext, user: SeededUser, id: string) {
  const list = await api<Lessons>(request, '/api/custom-lessons?status=all', { token: user.token });
  return (list.lessons.find((l) => l.id === id)?.completions ?? []).map((c) => c.outcome?.missed ?? null);
}

async function pick(page: Page, text: string) {
  await page.locator('.contrast-option', { hasText: text }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
}

async function next(page: Page) {
  await page.getByRole('button', { name: /next|continue|got it/i }).first().click();
}

test("Today's revision: one row on Home, a mixed run of two lessons, each lesson's outcome recorded", async ({ page, request }) => {
  test.setTimeout(180_000);
  const user = await seedUser(request);
  // "Revision a day": about 10 minutes.
  expect(await api(request, '/api/profile/revision-box', { method: 'PUT', token: user.token, data: { revision_box_minutes: 10 } })).toEqual({ revision_box_minutes: 10 });
  const ba = await createLesson(request, user, specs[BA]);
  const le = await createLesson(request, user, specs[LE]);
  const big = await createLesson(request, user, specs[BIG]);
  const bigKeys = Array.from({ length: 12 }, (_, i) => `s0e${2 * i + 1}`);
  const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
  await api(request, '/api/custom-lessons/offline-complete', {
    method: 'POST', token: user.token,
    data: { events: [
      { id: `ba-${Date.now()}`, lesson_id: ba, correct: 1, total: 2, completed_at: ago(9), outcome: { keys: ['s0e1', 's0e2'], missed: ['s0e1'] } },
      { id: `le-${Date.now()}`, lesson_id: le, correct: 1, total: 2, completed_at: ago(8.9), outcome: { keys: ['s0e1', 's0e2'], missed: ['s0e1'] } },
      { id: `big-${Date.now()}`, lesson_id: big, correct: 0, total: 12, completed_at: ago(7.5), outcome: { keys: bigKeys, missed: bigKeys } },
    ] },
  });

  // Home: ONE row for the revisions, never a row per lesson.
  await page.goto(`/?session_token=${user.token}`);
  const row = page.getByTestId('home-hw-row').filter({ hasText: "Today's revision" });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).toContainText('2 lessons');
  await expect(row.getByTestId('hw-size')).toHaveText(/^~\d+ min$/);
  await expect(row.getByTestId('hw-due')).toHaveText('1 more waiting');
  for (const title of [BA, LE, BIG]) await expect(page.getByTestId('home-hw-row').filter({ hasText: title })).toHaveCount(0);
  await row.click();

  // One mixed run: 把 → 了 → 把 → 了, each titled with its lesson.
  await expect(page.getByText('2 lessons · mixed')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.lesson-section-title')).toContainText(BA);
  await next(page); // 把's note
  await pick(page, '我把书放在桌子上了。');
  await expect(page.locator('.lesson-section-title')).toContainText(LE);
  await next(page); // 了's note
  await pick(page, '我吃了饭。');
  await expect(page.locator('.lesson-section-title')).toContainText(BA);
  await pick(page, '我把门开了。'); // wrong
  await expect(page.locator('.lesson-section-title')).toContainText(LE);
  await pick(page, '他去了。');
  // The retry round puts the miss right.
  await expect(page.getByTestId('lesson-retry-line')).toContainText("Let's put this one right");
  await pick(page, '我把门关上了。');

  // The end: each lesson's outcome, and what waits.
  await expect(page.getByTestId('revision-pool-title')).toHaveText("Today's revision done 🎉", { timeout: 30_000 });
  await expect(page.getByTestId('revision-pool-line')).toContainText('1 more waiting');
  const results = page.getByTestId('revision-pool-result');
  await expect(results.filter({ hasText: BA })).toContainText('Back in a week · 1 to get right');
  await expect(results.filter({ hasText: LE })).toContainText('done for good');
  await expect(page.getByTestId('revision-pool-more')).toHaveText('▶ Another round');

  // Recorded as each lesson's own run (uploaded by the sync).
  await expect.poll(async () => outcomes(request, user, ba), { timeout: 30_000 }).toEqual([['s0e1'], ['s0e2']]);
  await expect.poll(async () => outcomes(request, user, le), { timeout: 30_000 }).toEqual([['s0e1'], []]);
  expect(await outcomes(request, user, big)).toEqual([bigKeys]);

  // Home: today's box is done; the big one waits, quietly.
  await page.getByTestId('lesson-done').click();
  await page.goto('/');
  const after = page.getByTestId('home-hw-row').filter({ hasText: "Today's revision" });
  await expect(after).toContainText('✓ done today', { timeout: 30_000 });
  await expect(after.getByTestId('hw-due')).toHaveText('1 more waiting');
});

test("Today's revision: a run left half-way continues where it was", async ({ page, request }) => {
  test.setTimeout(120_000);
  const user = await seedUser(request);
  const ba = await createLesson(request, user, specs[BA]);
  const le = await createLesson(request, user, specs[LE]);
  const at = new Date(Date.now() - 9 * DAY).toISOString();
  await api(request, '/api/custom-lessons/offline-complete', {
    method: 'POST', token: user.token,
    data: { events: [ba, le].map((id, i) => ({ id: `c${i}-${Date.now()}`, lesson_id: id, correct: 1, total: 2, completed_at: at, outcome: { keys: ['s0e1', 's0e2'], missed: ['s0e1'] } })) },
  });

  await page.goto(`/revision?session_token=${user.token}`);
  await expect(page.getByText('2 lessons · mixed')).toBeVisible({ timeout: 30_000 });
  await next(page);
  await page.locator('.contrast-option').first().waitFor();
  // Answer the first question, then leave.
  await page.locator('.contrast-option').first().click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Close lesson' }).click();
  expect(await outcomes(request, user, ba)).toHaveLength(1);

  // Home's row shows the run's bar; the run continues where it stopped.
  await page.goto('/');
  const row = page.getByTestId('home-hw-row').filter({ hasText: "Today's revision" });
  await expect(row.getByTestId('hw-row-bar')).toBeVisible({ timeout: 30_000 });
  await row.click();
  await expect(page.getByTestId('lesson-resume')).toContainText('Continue where you left off (3 of 6)', { timeout: 30_000 });
});
