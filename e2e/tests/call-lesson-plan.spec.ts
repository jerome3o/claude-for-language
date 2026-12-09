import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';

/**
 * 📋 This lesson — docs/VIDEO_CALLS.md "📋 This lesson". Two people in one call: the checklist shows 0/4
 * on both sides; the student starts 📞 Book a table by phone from it; the tutor confirms the booking →
 * the item ticks itself with 1/4 on both sides; a hand tick (and untick) by either person works; the
 * directions item opens the picker at the 🧭 cities; the review page says "This lesson: 2/4 done".
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'], ...LAUNCH },
  permissions: ['camera', 'microphone'],
});

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()}`);
  return (await res.json()) as T;
}

async function openAs(browser: Browser, token: string, viewport = { width: 1280, height: 860 }): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

async function joinCall(page: Page, callId: string) {
  await page.goto(`/calls/${callId}`);
  await expect(page.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
  await page.getByTestId('record-toggle').uncheck();
  await pressJoin(page);
}

async function seed(request: APIRequestContext, tag: string, name: string) {
  const email = `lp-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

const chip = (p: Page) => p.getByTestId('lesson-plan-chip');

test('this lesson: 0/4 for both; Book by phone started from it ticks itself when confirmed; a hand tick by either', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const tutor = await seed(request, 'tutor', '王老师');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token, { width: 412, height: 915 });
  await joinCall(tp, call.id);
  await joinCall(sp, call.id);

  // Both see the collapsed chip: 0/4 (a phone shows just "📋 0/4").
  await expect(chip(tp)).toContainText('This lesson 0/4', { timeout: 20000 });
  await expect(chip(sp)).toContainText('0/4');
  await expect(chip(sp)).toHaveAttribute('aria-label', 'This lesson: 0 of 4 done');
  await expect(sp.getByTestId('lesson-plan-panel')).toHaveCount(0);

  // The student opens it and starts Book a table by phone: it starts for both, the panel closes.
  await chip(sp).click();
  const panel = sp.getByTestId('lesson-plan-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('lesson-plan-item-numbers')).toContainText('Numbers');
  await expect(panel.getByTestId('lesson-plan-item-directions')).toContainText('A directions game');
  await expect(panel.getByTestId('lesson-plan-item-booking')).toContainText('Book a table by phone');
  await expect(panel.getByTestId('lesson-plan-item-errand')).toContainText('A real-life errand');
  await sp.getByTestId('lesson-plan-start-booking').click();
  await expect(panel).toHaveCount(0);
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'booking', { timeout: 15000 });
  // Started is not done.
  await expect(chip(tp)).toContainText('0/4');

  // The restaurant (the tutor) confirms the booking: the round ends → ticked for both, 1/4.
  await tp.getByTestId('booking-confirm').click();
  await expect(tp.getByTestId('booking-score')).toBeVisible({ timeout: 10000 });
  for (const p of [tp, sp]) await expect(chip(p)).toContainText('1/4', { timeout: 10000 });
  await chip(tp).click();
  await expect(tp.getByTestId('lesson-plan-item-booking')).toHaveAttribute('data-done', '1');
  await expect(tp.getByTestId('lesson-plan-item-booking')).toContainText('Done in the call');

  // A hand tick by the tutor → 2/4 on his phone too; he unticks it → 1/4; ticks again.
  await tp.getByTestId('lesson-plan-tick-numbers').click();
  await expect(chip(sp)).toContainText('2/4', { timeout: 10000 });
  await chip(sp).click();
  await expect(sp.getByTestId('lesson-plan-item-numbers')).toContainText('Ticked by 王老师');
  await sp.getByTestId('lesson-plan-tick-numbers').click();
  for (const p of [tp, sp]) await expect(chip(p)).toContainText('1/4', { timeout: 10000 });
  await sp.getByTestId('lesson-plan-tick-numbers').click();
  for (const p of [tp, sp]) await expect(chip(p)).toContainText('2/4', { timeout: 10000 });

  // The directions item opens the picker at the 🧭 cities.
  await tp.getByTestId('lesson-plan-start-directions').click();
  await expect(tp.getByTestId('activity-picker-directions')).toBeInViewport({ timeout: 10000 });
  await tp.getByRole('dialog', { name: 'Activities' }).getByLabel('Close').click();

  // A reload keeps it (the room's storage).
  await sp.reload();
  await expect(sp.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
  await pressJoin(sp);
  await expect(chip(sp)).toContainText('2/4', { timeout: 20000 });

  // ↻ Reload from ⋯ (a stuck screen, an old version): the page reloads and rejoins by itself — no pre-join.
  await sp.getByRole('button', { name: 'More' }).click();
  await sp.getByTestId('menu-reload').click();
  await expect(sp.getByTestId('call-left')).toHaveCount(0, { timeout: 30000 });
  await expect(chip(sp)).toContainText('2/4', { timeout: 30000 });
  await expect(sp.getByTestId('join-call')).toHaveCount(0);

  // The call ends: the review says so.
  await tp.getByTestId('end-call').click();
  await tp.getByTestId('end-confirm-end').click();
  await expect.poll(async () => {
    const d = await api<{ lesson_plan: { items: { id: string; done: unknown }[] } | null }>(request, `/api/calls/${call.id}`, { token: tutor.token });
    return d.lesson_plan?.items.filter((i) => i.done).map((i) => i.id) ?? null;
  }, { timeout: 30000 }).toEqual(['numbers', 'booking']);
  await sp.goto(`/calls/${call.id}/review`);
  await expect(sp.getByTestId('review-lesson-plan')).toContainText('This lesson: 2/4 done', { timeout: 30000 });
});
