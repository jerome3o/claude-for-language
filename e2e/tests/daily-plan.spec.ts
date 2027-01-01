import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/** 🗒️ Today's plan (docs/DAILY_PLAN.md): the flashcards' end screen → exercises → "Nice, you did 5!" → what's next, and the editor. */
const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

async function api<T>(request: APIRequestContext, method: string, path: string, token?: string, data?: unknown): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method, headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!res.ok()) throw new Error(`${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

const WORDS: Array<[string, string, string]> = [
  ['我吃了饭。', 'I ate.', '我吃饭吗？'], ['他去了。', 'He went.', '他去吗？'], ['她买了。', 'She bought it.', '她买吗？'],
  ['我们到了。', 'We have arrived.', '我们到吗？'], ['他睡了。', 'He fell asleep.', '他睡吗？'], ['我看了。', 'I watched it.', '我看吗？'],
];

test('after the flashcards: exercises, a pop-up at the goal, then what is next; the plan can be changed', async ({ page, request }) => {
  test.setTimeout(150_000);
  const { session_token: token } = await api<{ session_token: string }>(request, 'POST', '/api/test/auth', undefined, {
    email: `plan-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`, name: 'Learner',
  });
  const deck = await api<{ id: string }>(request, 'POST', '/api/decks', token, { name: 'Food' });
  await api(request, 'PUT', `/api/decks/${deck.id}/settings`, token, { new_cards_per_day: 1, secondary_cards_per_day: 0 });
  await api(request, 'POST', `/api/decks/${deck.id}/notes`, token, { hanzi: '蛋糕', pinyin: 'dàngāo', english: 'cake' });
  const made = await api<{ lesson?: { id: string }; id?: string }>(request, 'POST', '/api/custom-lessons', token, {
    spec: { title: '了 · It happened', icon: '🍜', sections: [{ exercises: WORDS.map(([right, english, wrong]) => ({
      type: 'choice', question: `Which one means “${english}”?`, options: [{ hanzi: right }, { hanzi: wrong }], correct: 0,
    })) }] },
  });
  await api(request, 'POST', '/api/me/homework', token, { items: [{ kind: 'lesson', target_id: made.lesson?.id ?? made.id, due_date: new Date().toISOString().slice(0, 10) }], today: new Date().toISOString().slice(0, 10) });
  await api(request, 'PUT', '/api/profile/daily-plan', token, { steps: [{ id: 'homework', goal: 5 }, { id: 'china_map' }, { id: 'reader' }] });

  await page.goto(`/?session_token=${token}`);
  await expect(page.getByTestId('plan-home')).toContainText('Next: Flashcards', { timeout: 30_000 });
  await expect(page.getByTestId('hw-stack-entry')).toBeVisible({ timeout: 30_000 });

  // The one card of today, then the end of the flashcards.
  await page.goto('/study?autostart=true');
  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Easy/ }).first().dispatchEvent('click');
  const done = page.getByTestId('study-done');
  await expect(done).toBeVisible({ timeout: 20_000 });
  await expect(done.getByTestId('plan-row-flashcards')).toHaveAttribute('data-done', 'true');
  await expect(done.getByTestId('plan-next')).toContainText('Homework exercises');
  await page.waitForTimeout(3500); // the confetti
  await shot(page, 'web-1-flashcards-done');
  await done.getByTestId('plan-next').click();

  for (let i = 0; i < 5; i++) {
    const card = page.getByTestId('hw-stack-card');
    const [right] = WORDS[i];
    await card.locator('.contrast-option', { hasText: right }).click({ timeout: 20_000 });
    if (i < 4) await page.getByRole('button', { name: /Continue/ }).click();
  }
  const popup = page.getByTestId('plan-popup');
  await expect(popup).toHaveCount(0);
  await page.getByRole('button', { name: /Continue/ }).click();
  await expect(popup).toContainText('Nice, you did 5!');
  await page.waitForTimeout(900);
  await shot(page, 'web-2-popup');
  await page.getByTestId('plan-popup-next').click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(popup).toHaveCount(0);
  await expect(page.getByTestId('plan-row-homework')).toHaveAttribute('data-done', 'true');
  await expect(page.getByTestId('plan-next')).toContainText('China map');
  await shot(page, 'web-3-plan');

  // Change it: the reader before the map, Tone ear added.
  await page.getByTestId('plan-change').click();
  await page.getByRole('button', { name: 'Move Graded reader up' }).click();
  await page.getByTestId('plan-add').click();
  await page.getByTestId('plan-add-tone_ear').click();
  await expect(page.getByTestId('plan-edit-tone_ear')).toBeVisible();
  await page.getByTestId('daily-plan').scrollIntoViewIfNeeded();
  await shot(page, 'web-4-settings');
  await expect.poll(async () => (await api<{ daily_plan: { steps: Array<{ id: string }> } }>(request, 'GET', '/api/profile/daily-plan', token)).daily_plan.steps.map((s) => s.id))
    .toEqual(['homework', 'reader', 'china_map', 'tone_ear']);
});
