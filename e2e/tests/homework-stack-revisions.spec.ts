import { test, expect, APIRequestContext, Page } from '@playwright/test';

/**
 * 📚 Homework stack — revisions folded in as green cards (shared/homework/stack.ts; docs/HOMEWORK.md "Homework stack"
 * → "Revisions folded in"):
 * - Settings → Lessons & homework → "Revisions in the homework stack a day" (2 here) — saved to the account;
 * - the stack's counts at the top: blue new (homework), red coming back, green revision cards;
 * - only 2 revision cards join today, from the most overdue lesson first;
 * - a lesson's revision whose cards are all answered right in the stack is recorded as one run of that lesson (outcome =
 *   missed first time), so Today's revision no longer offers it;
 * - no "read the explanation" offer, however many misses.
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
  const email = `stackrev-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  return { id: r.user.id, token: r.session_token };
}

const choice = (question: string, right: string, wrong: string) => ({ type: 'choice', question, options: [{ hanzi: right }, { hanzi: wrong }], correct: 0 });
const note = (title: string, body: string) => ({ type: 'note', title, body });

async function createLesson(request: APIRequestContext, user: SeededUser, spec: unknown): Promise<string> {
  const created = await api<{ lesson: { id: string } } | { id: string }>(request, '/api/custom-lessons', { method: 'POST', token: user.token, data: { spec } });
  return 'lesson' in created ? created.lesson.id : created.id;
}

type Lessons = { lessons: Array<{ id: string; completions?: Array<{ id: string; outcome: { keys: string[]; missed: string[] } | null }> }> };

async function outcomes(request: APIRequestContext, user: SeededUser, id: string) {
  const list = await api<Lessons>(request, '/api/custom-lessons?status=all', { token: user.token });
  return (list.lessons.find((l) => l.id === id)?.completions ?? []).map((c) => c.outcome?.missed ?? null);
}

const QUESTIONS: Record<string, { right: string; wrong: string }> = {
  'Which one is a 把 sentence?': { right: '我把书放在桌子上了。', wrong: '我书把放在桌子上了。' },
  'Which one means "I closed the door"?': { right: '我把门关上了。', wrong: '我把门开了。' },
  'Which one means "I ate"?': { right: '我吃了饭。', wrong: '我吃饭了吗？' },
  'Which one means "he went"?': { right: '他去了。', wrong: '他去吗？' },
  'Which one means "she bought it"?': { right: '她买了。', wrong: '她买吗？' },
  '越来越 — which is right?': { right: '天气越来越冷了。', wrong: '天气越冷越来了。' },
};

/** The card on top's question (one of QUESTIONS). */
async function topQuestion(page: Page): Promise<string> {
  const card = page.getByTestId('hw-stack-card');
  await expect(card).toBeVisible({ timeout: 20_000 });
  const text = (await card.textContent()) ?? '';
  const q = Object.keys(QUESTIONS).find((k) => text.includes(k));
  if (!q) throw new Error(`unknown card: ${text.slice(0, 120)}`);
  return q;
}

async function answer(page: Page, q: string, right: boolean) {
  const card = page.getByTestId('hw-stack-card');
  await card.locator('.contrast-option', { hasText: right ? QUESTIONS[q].right : QUESTIONS[q].wrong }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
}

async function counts(page: Page) {
  const c = page.getByTestId('hw-stack-counts');
  return [await c.getByTestId('hw-stack-counts-new').textContent(), await c.getByTestId('hw-stack-counts-again').textContent(), await c.getByTestId('hw-stack-counts-review').textContent()].map(Number);
}

test('homework stack: revisions join as green cards (a daily cap), counts at the top, a revision done in the stack is recorded', async ({ page, request }) => {
  test.setTimeout(180_000);
  const user = await seedUser(request);
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + DAY).toISOString().slice(0, 10);

  // Two lessons run over a week ago with a miss each: both revisions are due. 把 is the more overdue.
  const ba = await createLesson(request, user, { title: '把字句 · 我把书放好了', icon: '🧩', sections: [{ exercises: [
    note('把 + object + verb + result', '把 moves the object before the verb: 我把书放在桌子上了。'),
    choice('Which one is a 把 sentence?', '我把书放在桌子上了。', '我书把放在桌子上了。'),
    choice('Which one means "I closed the door"?', '我把门关上了。', '我把门开了。'),
  ] }] });
  const yue = await createLesson(request, user, { title: '越…越…', icon: '🔁', sections: [{ exercises: [
    note('越来越', '越来越 = more and more: 天气越来越冷了。'),
    choice('越来越 — which is right?', '天气越来越冷了。', '天气越冷越来了。'),
  ] }] });
  const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
  await api(request, '/api/custom-lessons/offline-complete', {
    method: 'POST', token: user.token,
    data: { events: [
      { id: `ba-${Date.now()}`, lesson_id: ba, correct: 1, total: 2, completed_at: ago(10), outcome: { keys: ['s0e1', 's0e2'], missed: ['s0e1'] } },
      { id: `yue-${Date.now()}`, lesson_id: yue, correct: 0, total: 1, completed_at: ago(8), outcome: { keys: ['s0e1'], missed: ['s0e1'] } },
    ] },
  });
  // His own homework lesson for tomorrow: three questions — the blue cards.
  const own = await createLesson(request, user, { title: '了 · 我吃了饭', icon: '🍜', sections: [{ exercises: [
    note('了 after the verb', '了 marks a finished action: 我吃了饭。'),
    choice('Which one means "I ate"?', '我吃了饭。', '我吃饭了吗？'),
    choice('Which one means "he went"?', '他去了。', '他去吗？'),
    choice('Which one means "she bought it"?', '她买了。', '她买吗？'),
  ] }] });
  await api(request, '/api/me/homework', { method: 'POST', token: user.token, data: { items: [{ kind: 'lesson', target_id: own, due_date: tomorrow }], today } });

  // Settings → Lessons & homework → "Revisions in the homework stack a day": 3 (5 by default; saved to the account).
  await page.goto(`/settings/lessons?session_token=${user.token}`);
  const setting = page.getByTestId('stack-revisions');
  await expect(setting).toBeAttached({ timeout: 30_000 });
  await setting.scrollIntoViewIfNeeded();
  await expect(setting).toBeVisible();
  await expect(page.getByTestId('stack-revisions-5')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('stack-revisions-3').click();
  await expect(page.getByTestId('stack-revisions-3')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await api<{ stack_revisions_a_day: number }>(request, '/api/auth/me', { token: user.token })).stack_revisions_a_day, { timeout: 15_000 }).toBe(3);

  // The stack is built from the device when it opens: wait for the sync to have brought the homework row and the
  // three lessons down (opening it before that showed "Stack cleared" — flaky on CI).
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open('ChineseLearningDB'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const count = (store: string) => new Promise<number>((res) => {
      if (!db.objectStoreNames.contains(store)) return res(0);
      const r = db.transaction(store).objectStore(store).count();
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(0);
    });
    const n = [await count('homeworkAssignments'), await count('customLessons')];
    db.close();
    return n;
  }), { timeout: 30_000 }).toEqual([1, 3]);

  // The stack: 3 homework + 3 of the revisions' cards (把's revision first: its miss + the one got right; then 越).
  await page.goto('/homework-stack?from=home');
  await expect(page.getByTestId('hw-stack-left')).toHaveText('6 exercises left', { timeout: 30_000 });
  expect(await counts(page)).toEqual([3, 0, 3]);
  await expect(page.getByTestId('hw-stack-offer')).toHaveCount(0);

  let missedOnce = false;
  for (let n = 0; n < 20; n++) {
    if (await page.getByTestId('hw-stack-empty').isVisible().catch(() => false)) break;
    const q = await topQuestion(page);
    const card = page.getByTestId('hw-stack-card');
    const isRevision = await page.getByTestId('hw-stack-revision').isVisible().catch(() => false);
    // A homework card missed once: it turns red and comes back 3–10 cards later (or at the end).
    if (!missedOnce && !isRevision) {
      missedOnce = true;
      await answer(page, q, false);
      await expect(page.getByTestId('hw-stack-flash')).toHaveText(/^↻ (Back in ([3-9]|10) cards|Back at the end|Back in [12] cards?)$/);
      const [, again] = await counts(page);
      expect(again).toBe(1);
      continue;
    }
    if (isRevision) await expect(card).toContainText('🔁 Revision');
    await answer(page, q, true);
  }
  // Never offered the explanation, and the stack is cleared.
  await expect(page.getByTestId('hw-stack-offer')).toHaveCount(0);
  await expect(page.getByTestId('hw-stack-empty')).toBeVisible({ timeout: 20_000 });

  // Both revisions were recorded as one run each, all right first time → done for good; the homework lesson too.
  await expect.poll(async () => outcomes(request, user, ba), { timeout: 30_000 }).toEqual([['s0e1'], []]);
  await expect.poll(async () => outcomes(request, user, yue), { timeout: 30_000 }).toEqual([['s0e1'], []]);
  await expect.poll(async () => (await outcomes(request, user, own)).length, { timeout: 30_000 }).toBe(1);

  // Today's revision has nothing left to offer for them.
  await page.goto('/');
  await expect(page.getByTestId('home-hw-row').filter({ hasText: "Today's revision" }).filter({ hasText: 'lessons' })).toHaveCount(0);
});
