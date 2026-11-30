import { test, expect, APIRequestContext } from '@playwright/test';

/**
 * Self-set homework (docs/HOMEWORK.md §3f): a mini lesson made in his OWN account (as the MCP
 * create_custom_lesson does) never reaches Home — until he puts it on his homework: Mini Lessons →
 * ⋯ → 📌 Add to my homework → Today. Home's card then shows it beside his tutor's homework, marked
 * "Set by you", and a tap plays the lesson. The tutor's view of his homework never shows it.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: string; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function seedUser(request: APIRequestContext, tag: string, name: string) {
  const email = `selfhw-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.user.id, email, token: r.session_token };
}

const choice = (question: string, options: Array<[string, string, string]>) => ({
  type: 'choice',
  question,
  options: options.map(([hanzi, pinyin, english]) => ({ hanzi, pinyin, english })),
  correct: 0,
});

test('his own lesson → 📌 Add to my homework → on Home beside the tutor’s, "Set by you" → plays', async ({ page, request }) => {
  test.setTimeout(120_000);
  const tutor = await seedUser(request, 'tutor', 'Minghui');
  const student = await seedUser(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  const relId = rel.data.id;
  await api(request, `/api/relationships/${relId}/accept`, { method: 'POST', token: student.token });

  // The tutor's homework (one-off, due tomorrow).
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: tutor.token, data: { name: '餐厅点菜' } });
  await api(request, `/api/decks/${deck.id}/notes/batch`, {
    method: 'POST', token: tutor.token,
    data: { notes: [['菜单', 'càidān', 'menu'], ['服务员', 'fúwùyuán', 'waiter']].map(([hanzi, pinyin, english]) => ({ hanzi, pinyin, english })) },
  });
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await api(request, `/api/relationships/${relId}/homework`, {
    method: 'POST', token: tutor.token,
    data: { today, items: [{ kind: 'deck', source_id: deck.id, mode: 'one_off', due_date: tomorrow }] },
  });

  // His own lesson, made in his account (what Claude's create_custom_lesson does).
  const made = await api<{ lesson?: { id: string }; id?: string }>(request, '/api/custom-lessons', {
    method: 'POST', token: student.token,
    data: { spec: { title: '订酒店 Booking a hotel', sections: [{ exercises: [
      choice('Which one means “room”?', [['房间', 'fángjiān', 'room'], ['押金', 'yājīn', 'deposit']]),
      choice('Which one means “to check in”?', [['入住', 'rùzhù', 'to check in'], ['退房', 'tuìfáng', 'to check out']]),
    ] }] } },
  });
  const lessonId = made.lesson?.id ?? made.id!;

  // Before: Home shows only the tutor's homework.
  await page.goto(`/?session_token=${student.token}`);
  await expect(page.getByTestId('homework-home-card')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('home-hw-row-wrap').filter({ hasText: '餐厅点菜' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('home-hw-row-wrap').filter({ hasText: '订酒店' })).toHaveCount(0);

  // Mini Lessons → ⋯ → 📌 Add to my homework → Today.
  await page.goto('/lessons');
  const card = page.getByTestId(`mini-lesson-${lessonId}`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByTestId('row-menu-btn').click();
  await expect(page.getByTestId('row-action-add_to_homework')).toContainText('Add to my homework');
  await page.getByTestId('row-action-add_to_homework').click();
  await expect(page.getByTestId('self-homework-due')).toBeVisible();
  await expect(page.getByTestId('self-homework-due-today')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('row-actions-confirm-go').click();
  await expect(page.getByTestId('row-actions-toast')).toContainText('Added to your homework — due today');
  await expect(card.getByTestId('mini-lesson-on-homework')).toContainText('On your homework · due today', { timeout: 10_000 });

  // The server has it, as HIS homework — never on the tutor's view.
  const mine = await api<{ assignments: Array<{ id: string; target_id: string; relationship_id: string; tutor_name: string | null; due_date: string }> }>(request, '/api/me/homework', { token: student.token });
  const self = mine.assignments.find((a) => a.target_id === lessonId)!;
  expect(self).toMatchObject({ relationship_id: 'self', tutor_name: null });
  const tutorView = await api<{ assignments: Array<{ target_id: string }> }>(request, `/api/relationships/${relId}/homework?today=${today}`, { token: tutor.token });
  expect(tutorView.assignments.some((a) => a.target_id === lessonId)).toBe(false);

  // Home: beside the tutor's row, "Set by you", no "From Minghui" heading.
  await page.goto('/');
  const selfRow = page.getByTestId('home-hw-row-wrap').filter({ hasText: '订酒店' });
  await expect(selfRow).toBeVisible({ timeout: 20_000 });
  await expect(selfRow.getByTestId('hw-self')).toHaveText('Set by you');
  await expect(selfRow.getByTestId('hw-due')).toHaveText('due today');
  await expect(page.getByTestId('home-hw-row-wrap').filter({ hasText: '餐厅点菜' }).getByTestId('hw-self')).toHaveCount(0);
  await expect(page.getByTestId('homework-home-card').locator('h2')).toHaveText('Homework');

  // /homework lists it too, "set by you".
  await page.goto('/homework');
  await expect(page.getByText('mini lesson · set by you')).toBeVisible({ timeout: 20_000 });

  // A tap on Home's row plays the lesson.
  await page.goto('/');
  await selfRow.getByTestId('home-hw-row').click();
  await expect(page).toHaveURL(new RegExp(`/homework/${self.id}`));
  await expect(page.getByText('Which one means “room”?')).toBeVisible({ timeout: 30_000 });
});

test('POST /api/me/homework: someone else’s lesson is 404; a second add is skipped', async ({ request }) => {
  const a = await seedUser(request, 'a', 'Jerome');
  const b = await seedUser(request, 'b', 'Other');
  const made = await api<{ lesson?: { id: string }; id?: string }>(request, '/api/custom-lessons', {
    method: 'POST', token: b.token,
    data: { spec: { title: 'Not his', sections: [{ exercises: [choice('A?', [['对', 'duì', 'right'], ['错', 'cuò', 'wrong']])] }] } },
  });
  const theirs = made.lesson?.id ?? made.id!;
  const res = await request.fetch(`${API}/api/me/homework`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${a.token}` },
    data: JSON.stringify({ items: [{ kind: 'lesson', target_id: theirs }] }),
  });
  expect(res.status()).toBe(404);

  const first = await api<{ assignments: unknown[] }>(request, '/api/me/homework', { method: 'POST', token: b.token, data: { items: [{ kind: 'lesson', target_id: theirs }] } });
  expect(first.assignments).toHaveLength(1);
  const second = await api<{ assignments: unknown[]; skipped: unknown[] }>(request, '/api/me/homework', { method: 'POST', token: b.token, data: { items: [{ kind: 'lesson', target_id: theirs }] } });
  expect(second.assignments).toHaveLength(0);
  expect(second.skipped).toHaveLength(1);
});
