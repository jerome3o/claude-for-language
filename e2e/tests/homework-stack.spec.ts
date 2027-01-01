import { test, expect, APIRequestContext, Page } from '@playwright/test';

/**
 * 📚 The homework stack (experimental; shared/homework/stack.ts, docs/HOMEWORK.md "Homework stack (experimental)"):
 * every open homework lesson's exercises as ONE pile of cards.
 * - Home shows "📚 Homework stack · N exercises" (notes and the talk-for-a-minute oral_expression left out);
 * - the counts at the top (blue new · red coming back · green revision);
 * - a miss comes back 3–10 cards later — at the end when fewer remain ("🔁 Back again"); no explanation offer, ever
 *   (💡 Explain opens it on demand);
 * - a lesson whose cards are all right completes its assignment (the tutor's sees it as done);
 * - leaving keeps everything: the stack resumes where it was, and the last lesson completes too;
 * - an answer turns the card round and the card wears its verdict (✓ with a small burst / ✗).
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
  const email = `stack-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.user.id, email, token: r.session_token };
}

const choice = (question: string, right: string, wrong: string) => ({ type: 'choice', question, options: [{ hanzi: right }, { hanzi: wrong }], correct: 0 });
const note = (title: string, body: string) => ({ type: 'note', title, body });

/**
 * Answer the choice card on top: the option with `text`, then Continue. With `verdict`, the card first turns round to
 * its answer side and wears that verdict (✓ / ✗ on the card — docs/HOMEWORK.md "The card turns round").
 */
async function pick(page: Page, question: string, text: string, verdict?: 'right' | 'wrong') {
  const card = page.getByTestId('hw-stack-card');
  await expect(card).toContainText(question, { timeout: 20_000 });
  await expect(card).toHaveAttribute('data-face', 'question');
  await card.locator('.contrast-option', { hasText: text }).click();
  if (verdict) {
    await expect(card).toHaveAttribute('data-face', 'answer');
    await expect(card).toHaveAttribute('data-verdict', verdict);
    await expect(page.getByTestId('hw-stack-verdict')).toHaveText(verdict === 'right' ? '✓' : '✗');
    // The small burst is the card's own (from the card, not the banner); only on a right answer.
    await expect(card.getByTestId('hw-stack-burst')).toHaveCount(verdict === 'right' ? 1 : 0);
  }
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('homework stack: open → answer → miss → it comes back → explanation offer → leave → resume → assignments complete', async ({ page, request }) => {
  test.setTimeout(180_000);
  const tutor = await seedUser(request, 'tutor', 'Minghui');
  const student = await seedUser(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  const relId = rel.data.id;
  await api(request, `/api/relationships/${relId}/accept`, { method: 'POST', token: student.token });
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  // The tutor's lesson (due today): an intro note, two questions and a "talk for a minute" — 2 cards.
  const lib = await api<{ id: string }>(request, '/api/lesson-library', {
    method: 'POST', token: tutor.token,
    data: { spec: { title: '把字句 · 我把书放好了', icon: '🧩', sections: [{ exercises: [
      note('把 + object + verb + result', '把 moves the object before the verb: 我把书放在桌子上了。'),
      choice('Which one is a 把 sentence?', '我把书放在桌子上了。', '我书把放在桌子上了。'),
      choice('Which one means "I closed the door"?', '我把门关上了。', '我把门开了。'),
      { type: 'oral_expression', prompt: 'Talk for a minute about tidying your room, using 把.' },
    ] }] } },
  });
  const sent = await api<{ assignments: Array<{ id: string; target_id: string }> }>(request, `/api/relationships/${relId}/homework`, {
    method: 'POST', token: tutor.token,
    data: { today, items: [{ kind: 'lesson', source_id: lib.id, mode: 'one_off', due_date: today }] },
  });
  const tutorAssignment = sent.assignments[0];

  // His own lesson, set as his homework for tomorrow: a note and three questions — 3 cards.
  const made = await api<{ lesson?: { id: string }; id?: string }>(request, '/api/custom-lessons', {
    method: 'POST', token: student.token,
    data: { spec: { title: '了 · 我吃了饭', icon: '🍜', sections: [{ exercises: [
      note('了 after the verb', '了 marks a finished action: 我吃了饭。'),
      choice('Which one means "I ate"?', '我吃了饭。', '我吃饭了吗？'),
      choice('Which one means "he went"?', '他去了。', '他去吗？'),
      choice('Which one means "she bought it"?', '她买了。', '她买吗？'),
    ] }] } },
  });
  const ownLesson = made.lesson?.id ?? made.id!;
  const self = await api<{ assignments: Array<{ id: string }> }>(request, '/api/me/homework', { method: 'POST', token: student.token, data: { items: [{ kind: 'lesson', target_id: ownLesson, due_date: tomorrow }], today } });
  const selfAssignment = self.assignments[0];

  await page.goto(`/?session_token=${student.token}`);
  const entry = page.getByTestId('hw-stack-entry');
  await expect(entry).toBeVisible({ timeout: 30_000 });
  await expect(entry).toContainText('Homework stack · 5 exercises');
  // The old list is still there: By assignment.
  await expect(page.getByTestId('home-hw-row-wrap').filter({ hasText: '把字句' })).toBeVisible();
  await expect(page.getByTestId('hw-stack-entry-by-assignment')).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/homework-stack/);
  await expect(page.getByTestId('hw-stack-left')).toHaveText('5 exercises left', { timeout: 20_000 });
  const counts = page.getByTestId('hw-stack-counts');
  await expect(counts.getByTestId('hw-stack-counts-new')).toHaveText('5');
  await expect(counts.getByTestId('hw-stack-counts-again')).toHaveText('0');
  await expect(counts.getByTestId('hw-stack-counts-review')).toHaveText('0');

  // No intro note first: the oldest lesson's first QUESTION, then the next lesson's (interleaved).
  await expect(page.getByTestId('hw-stack-source')).toContainText('把字句');
  await pick(page, 'Which one is a 把 sentence?', '我把书放在桌子上了。', 'right');
  await expect(page.getByTestId('hw-stack-left')).toHaveText('4 exercises left');
  // A miss: back 3–10 cards later — here only 3 others are left, so after them (at the end).
  await pick(page, 'Which one means "I ate"?', '我吃饭了吗？', 'wrong');
  await expect(page.getByTestId('hw-stack-flash')).toHaveText(/^↻ (Back in 3 cards|Back at the end)$/);
  await expect(page.getByTestId('hw-stack-left')).toHaveText('4 exercises left');
  await expect(counts.getByTestId('hw-stack-counts-new')).toHaveText('3');
  await expect(counts.getByTestId('hw-stack-counts-again')).toHaveText('1');
  // The tutor's lesson's last card: the lesson is done (its talk-for-a-minute left out).
  await pick(page, 'Which one means "I closed the door"?', '我把门关上了。');
  await expect(page.getByTestId('hw-stack-flash')).toContainText('done — it counts as homework');
  // A second miss from 了: no "read the explanation" banner (removed) — 💡 Explain opens it on demand.
  await pick(page, 'Which one means "he went"?', '他去吗？');
  await expect(page.getByTestId('hw-stack-card')).toContainText('Which one means "she bought it"?');
  await expect(page.getByTestId('hw-stack-offer')).toHaveCount(0);
  await page.getByTestId('hw-stack-explain').click();
  await expect(page.getByTestId('hw-stack-explain-sheet')).toContainText('了 marks a finished action');
  await page.getByTestId('hw-stack-explain-close').click();
  await expect(page.getByTestId('hw-stack-explain-sheet')).toHaveCount(0);
  await pick(page, 'Which one means "she bought it"?', '她买了。');
  // The first miss is back, three cards later (the end of the stack).
  await expect(page.getByTestId('hw-stack-card')).toContainText('Which one means "I ate"?');
  await expect(page.getByTestId('hw-stack-again')).toHaveText('🔁 Back again');
  await expect(page.getByTestId('hw-stack-left')).toHaveText('2 exercises left');

  // The tutor's assignment is complete on the server (she sees it).
  await expect.poll(async () => {
    const view = await api<{ assignments: Array<{ id: string; status: string }> }>(request, `/api/relationships/${relId}/homework?today=${today}`, { token: tutor.token });
    return view.assignments.find((a) => a.id === tutorAssignment.id)?.status;
  }, { timeout: 30_000 }).toBe('done');

  // Leave mid-stack: nothing is lost.
  await page.getByTestId('hw-stack-close').click();
  await page.goto('/homework');
  await expect(page.getByTestId('hw-stack-entry')).toContainText('Homework stack · 2 exercises', { timeout: 20_000 });
  await page.getByTestId('hw-stack-entry').click();
  await expect(page.getByTestId('hw-stack-resumed')).toContainText('Picking up where you left off · 2 exercises left', { timeout: 20_000 });
  await expect(page.getByTestId('hw-stack-card')).toContainText('Which one means "I ate"?');
  await pick(page, 'Which one means "I ate"?', '我吃了饭。');
  await pick(page, 'Which one means "he went"?', '他去了。');
  await expect(page.getByTestId('hw-stack-empty')).toBeVisible();
  await expect(page.getByTestId('hw-stack-empty')).toContainText('Stack cleared');

  // His own homework is complete too, and the lesson's run carries what was missed first time.
  await expect.poll(async () => {
    const mine = await api<{ assignments: Array<{ id: string; status: string }> }>(request, '/api/me/homework', { token: student.token });
    return mine.assignments.find((a) => a.id === selfAssignment.id)?.status;
  }, { timeout: 30_000 }).toBe('done');
  await expect.poll(async () => {
    const list = await api<{ lessons: Array<{ id: string; completions?: Array<{ outcome: { keys: string[]; missed: string[] } | null }> }> }>(request, '/api/custom-lessons?status=all', { token: student.token });
    return list.lessons.find((l) => l.id === ownLesson)?.completions?.[0]?.outcome?.missed ?? null;
  }, { timeout: 30_000 }).toEqual(['s0e1', 's0e2']);
});

test('homework stack: what matters first — important ones first, set-aside ones out until brought back; the rows say when it was sent', async ({ page, request }) => {
  const student = await seedUser(request, 'levels', 'Jerome');
  const today = new Date().toISOString().slice(0, 10);
  const made = await api<{ lesson?: { id: string }; id?: string }>(request, '/api/custom-lessons', {
    method: 'POST', token: student.token,
    data: { spec: { title: '在中国 · 出门在外', icon: '🧳', sections: [{ exercises: [
      choice('Which one means "what is called"?', '所谓的朋友。', '朋友来了。'),
      choice('Which one asks to stop the taxi here?', '师傅，在这儿停就行。', '师傅，您贵姓？'),
      choice('Which one means "the more, the better"?', '越多越好。', '多少钱？'),
    ] }] } },
  });
  const lesson = made.lesson?.id ?? made.id!;
  await api(request, '/api/me/homework', { method: 'POST', token: student.token, data: { items: [{ kind: 'lesson', target_id: lesson }], today } });
  await api(request, '/api/me/homework/priorities', { method: 'PUT', token: student.token, data: { lessons: [{ lesson_id: lesson, priorities: { s0e0: 'later', s0e1: 'high' } }] } });

  await page.goto(`/homework?session_token=${student.token}`);
  const entry = page.getByTestId('hw-stack-entry');
  await expect(entry).toContainText('Homework stack · 2 exercises', { timeout: 30_000 });
  await expect(entry).toContainText('⭐ 1 important one first · 1 set aside');
  await expect(page.getByTestId('hw-sent').first()).toHaveText(/added (today|yesterday)/);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/web-homework.png` });

  await entry.click();
  await pick(page, 'Which one asks to stop the taxi here?', '师傅，在这儿停就行。');
  await expect(page.getByTestId('hw-stack-card')).toContainText('the more, the better');

  await page.goto('/homework');
  await page.getByTestId('hw-stack-bring-back').click();
  await expect(page.getByTestId('hw-stack-bring-back')).toHaveCount(0, { timeout: 15_000 });
  await expect(entry).toContainText('Homework stack · 2 exercises');
});
