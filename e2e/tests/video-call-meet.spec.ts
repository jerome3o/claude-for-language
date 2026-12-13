import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pickGame } from './fixtures/games-menu';
import { pressJoin } from './fixtures/calls';

/**
 * 📍 Let's meet (约个时间见面) — docs/VIDEO_CALLS.md "In-call activities → Let's meet".
 * In a call: the student invites (an English plan card), the tutor is the friend with the diary, the places and the
 * form; she writes the plan down and ✓ Confirm checks every field on both screens; level 2 has a diary clash — the
 * console warns her at the busy first suggestion, and booking it scores "you were busy then". In person: the guest's
 * phone shows the friend's side (diary + form) and the host's the card.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};
const PHONE = { width: 412, height: 915 };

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

async function seed(request: APIRequestContext, tag: string, name: string) {
  const email = `mt-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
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

/** A right plan and the first suggestion, read from the inviter's card (the form's encoding). */
async function cardAnswers(page: Page): Promise<{ solution: Record<string, string>; first: { day: string; time: string } }> {
  const card = page.getByTestId('meet-card');
  await expect(card).toBeVisible({ timeout: 15000 });
  const solution = JSON.parse((await card.getAttribute('data-solution'))!) as Record<string, string>;
  const [day, time] = ((await card.getAttribute('data-first')) ?? '').split('@');
  return { solution, first: { day, time } };
}

const chip = (page: Page, field: string, value: string) => page.locator(`[data-testid="meet-chip"][data-field="${field}"][data-value="${value}"]`);

/** The friend writes a plan down with the chips (the time as hour + minutes). */
async function writePlan(page: Page, plan: Record<string, string>) {
  if (plan.day) await chip(page, 'day', plan.day).click();
  if (plan.time) {
    const [h, m] = plan.time.split(':').map(Number);
    await page.locator(`[data-testid="meet-hour"][data-value="${h}"]`).click();
    await page.locator(`[data-testid="meet-minute"][data-value="${m}"]`).click();
  }
  if (plan.place) await chip(page, 'place', plan.place).click();
  if (plan.spot) await chip(page, 'spot', plan.spot).click();
  if (plan.bring) await chip(page, 'bring', plan.bring).click();
}

test("let's meet in a call: the friend writes the plan from the diary, Confirm checks it on both; a diary clash", async ({ browser, request }) => {
  test.setTimeout(180_000);
  const tutor = await seed(request, 'tutor', '王老师');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token);
  await joinCall(tp, call.id);
  await joinCall(sp, call.id);

  // The games menu: 📍 under 基本交际, found by its name.
  await sp.getByLabel('More').click();
  await sp.getByTestId('menu-activities').click();
  await sp.getByTestId('activity-picker').getByTestId('games-search').fill('meet');
  await expect(sp.locator('[data-testid="activity-picker-row"][data-activity="meet-friend"]')).toContainText('Let’s meet');
  await pickGame(sp, 'meet-friend');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'meet', { timeout: 15000 });
  await expect(sp.getByTestId('meet-view')).toHaveAttribute('data-view', 'inviter');
  await expect(tp.getByTestId('meet-view')).toHaveAttribute('data-view', 'friend');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You invite your friend');
  await expect(tp.getByTestId('activity-role-badge')).toContainText('You’re the friend');
  // Asymmetric: the card for the inviter (English, no Chinese while playing), the diary + form for the friend.
  await expect(sp.getByTestId('meet-card')).toHaveAttribute('data-lang', 'en');
  await expect(sp.locator('[data-testid="meet-card-line"] .bk-hz')).toHaveCount(0);
  await expect(sp.getByTestId('meet-card-line')).toHaveCount(4); // plan · day · time · place
  await expect(sp.getByTestId('meet-form')).toHaveCount(0);
  await expect(sp.getByTestId('meet-diary')).toHaveCount(0);
  await expect(tp.getByTestId('meet-card')).toHaveCount(0);
  await expect(tp.getByTestId('meet-diary-day')).toHaveCount(7);
  await expect(tp.getByTestId('meet-field')).toHaveCount(3);
  await expect(tp.getByTestId('meet-friend-phrases')).toContainText('不见不散');
  await sp.getByTestId('meet-lang-zh').click();
  await expect(sp.locator('[data-testid="meet-card-line"] .bk-hz').first()).toContainText('一起');
  await sp.getByTestId('meet-lang-en').click();

  // Level 1: she writes the right plan; he sees it fill up; only the friend confirms.
  const l1 = await cardAnswers(sp);
  await writePlan(tp, l1.solution);
  await expect(sp.getByTestId('meet-progress')).toContainText('3 / 3', { timeout: 10000 });
  await expect(sp.getByTestId('meet-confirm')).toHaveCount(0);
  await tp.getByTestId('meet-confirm').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('meet-score')).toHaveText('🎉 3 / 3 agreed right', { timeout: 10000 });
    await expect(p.getByTestId('meet-check-row')).toHaveCount(3);
  }
  await expect(sp.getByTestId('activity-stars')).toHaveAttribute('data-stars', '3');
  await expect(sp.getByTestId('meet-card')).toHaveAttribute('data-lang', 'both');

  // Level 2: a diary clash — the spot is asked too.
  await tp.getByTestId('activity-next').click();
  await expect(sp.getByTestId('meet-view')).toHaveAttribute('data-round', '1', { timeout: 10000 });
  await expect(sp.getByTestId('meet-view')).toHaveAttribute('data-clash', '1');
  await expect(tp.getByTestId('meet-field')).toHaveCount(4);
  const l2 = await cardAnswers(sp);
  // His first suggestion: the console warns her she's busy then.
  await writePlan(tp, { day: l2.first.day, time: l2.first.time });
  await expect(tp.getByTestId('meet-busy-warning')).toBeVisible({ timeout: 10000 });
  // The spot chips are the chosen place's.
  await expect(tp.locator('[data-testid="meet-field"][data-field="spot"] .mt-hint')).toBeVisible();
  await writePlan(tp, { place: l2.solution.place, spot: l2.solution.spot });
  await tp.getByTestId('meet-confirm').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('meet-score')).toHaveText('3 / 4 agreed right', { timeout: 10000 });
    await expect(p.locator('[data-testid="meet-check-row"][data-verdict="busy"]')).toHaveCount(1);
    await expect(p.locator('[data-testid="meet-check-row"][data-verdict="busy"]')).toContainText('you were busy then');
  }

  // Finish: the summary keeps it.
  await tp.getByTestId('activity-next').click();
  await expect(sp.getByTestId('meet-view')).toHaveAttribute('data-round', '2', { timeout: 10000 });
  await tp.getByTestId('activity-menu').click();
  await tp.getByTestId('activity-finish').click();
  await expect(sp.getByTestId('activity-done-score')).toContainText('6 / 7 details agreed right · 0 / 1 diary clash sorted out', { timeout: 10000 });
  await tp.getByTestId('activity-close').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveCount(0, { timeout: 10000 });
  const detail = await api<{ activities: { kind: string; summary: { meet?: { rounds: number; fields_right: number; fields_total: number; clashes: number; clashes_solved: number } } }[] }>(request, `/api/calls/${call.id}`, { token: tutor.token });
  expect(detail.activities[0].kind).toBe('meet');
  expect(detail.activities[0].summary.meet).toMatchObject({ rounds: 2, fields_right: 6, fields_total: 7, clashes: 1, clashes_solved: 0 });
});

test("let's meet in person: the guest's phone is the friend (diary + form), the host's the card", async ({ browser, request }) => {
  test.setTimeout(180_000);
  const { token } = await seed(request, 'host', 'Jerome Tester');
  const host = await openAs(browser, token, PHONE);
  await host.goto('/in-person');
  await host.getByTestId('in-person-pick').click();
  await host.getByTestId('games-search').fill('meet-friend');
  await host.locator('[data-testid="activity-picker-row"][data-activity="meet-friend"]').click();
  await expect(host.getByTestId('in-person-setup')).toBeVisible();
  await host.getByTestId('in-person-record').uncheck();
  await host.getByTestId('in-person-start').click();
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'waiting', { timeout: 20000 });
  const link = (await host.getByTestId('in-person-link').getAttribute('data-link'))!;

  const gctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2 });
  const guest = await gctx.newPage();
  const url = new URL(link);
  await guest.goto(`${url.pathname}${url.hash}`);
  await expect(guest.getByTestId('play-intro')).toBeVisible({ timeout: 60000 });
  await guest.getByTestId('play-name').fill('Li');
  await guest.getByTestId('play-ready').click();

  await expect(host.getByTestId('meet-view')).toHaveAttribute('data-view', 'inviter', { timeout: 20000 });
  await expect(guest.getByTestId('meet-view')).toHaveAttribute('data-view', 'friend');
  await expect(guest.getByTestId('meet-diary')).toBeVisible();
  await expect(guest.getByTestId('meet-card')).toHaveCount(0);
  await expect(host.getByTestId('meet-form')).toHaveCount(0);

  const { solution } = await cardAnswers(host);
  // A diary day row picks the day too.
  await guest.locator(`[data-testid="meet-diary-day"][data-day="${solution.day}"]`).click();
  await expect(chip(guest, 'day', solution.day)).toHaveClass(/\bon\b/, { timeout: 10000 });
  await writePlan(guest, { time: solution.time, place: solution.place });
  await expect(host.getByTestId('meet-progress')).toContainText('3 / 3', { timeout: 10000 });
  await guest.getByTestId('meet-confirm').click();
  for (const p of [host, guest]) await expect(p.getByTestId('meet-score')).toHaveText('🎉 3 / 3 agreed right', { timeout: 10000 });

  host.once('dialog', (d) => void d.accept());
  await host.getByTestId('in-person-end').click();
  await expect(guest.getByTestId('play-ended')).toBeVisible({ timeout: 15000 });
  await expect(host.getByTestId('in-person-result')).toContainText('3 / 3 agreed right', { timeout: 15000 });
});
