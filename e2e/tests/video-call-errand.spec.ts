import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pickGame } from './fixtures/games-menu';
import { pressJoin } from './fixtures/calls';

/**
 * 🚕 打滴滴 · 🏨 酒店入住 / 退房 — docs/VIDEO_CALLS.md "In-call activities → Errands".
 * Two people in one call (the Didi): the student has an English task card (💡 peeks) and notes what he
 * finds out; the tutor is the driver with the order, the car and a map, and fills in what he says; Done
 * checks BOTH forms on both screens and the card shows its Chinese (the answer key); the next task; close
 * keeps the summary. A solo test call (the hotel): check in, then check out with the bill's live total.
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

async function startActivity(page: Page, id: string) {
  await page.getByLabel('More').click();
  await page.getByTestId('menu-activities').click();
  await pickGame(page, id);
}

async function seed(request: APIRequestContext, tag: string, name: string) {
  const email = `er-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

const field = (page: Page, id: string) => page.locator(`[data-testid="errand-field"][data-field="${id}"]`);
const chip = (page: Page, id: string, value: string) => field(page, id).locator(`[data-testid="errand-chip"][data-value="${value}"]`);
const wantOf = async (page: Page, id: string) => (await field(page, id).getAttribute('data-want')) ?? '';

/** Fill one field of MY form with `value` (a chip, ticked chips, or typed). */
async function fill(page: Page, id: string, value: string) {
  const f = field(page, id);
  const type = await f.getAttribute('data-type');
  if (type === 'choice') await chip(page, id, value).click();
  else if (type === 'multi') {
    // One tick at a time: each tick sends the whole set the room has, so wait for the room's answer.
    for (const v of value.split(',').filter(Boolean)) {
      await chip(page, id, v).click();
      await expect(chip(page, id, v)).toHaveClass(/\bon\b/, { timeout: 10000 });
    }
  }
  else {
    await page.getByTestId(`errand-input-${id}`).fill(value);
    await page.getByTestId(`errand-input-${id}`).press('Enter');
  }
}

test('didi: the student calls with an English card, the driver has the console; Done checks both forms on both screens', async ({ browser, request }) => {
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

  await startActivity(sp, 'errand-didi');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'errand', { timeout: 15000 });
  await expect(tp.getByTestId('errand-view')).toHaveAttribute('data-view', 'tutor');
  await expect(sp.getByTestId('errand-view')).toHaveAttribute('data-view', 'student');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You’re the passenger');
  await expect(tp.getByTestId('activity-role-badge')).toContainText('You’re the driver');
  // Asymmetric: the student has the card and his notes, the driver the order, the car, the map and her form.
  await expect(sp.getByTestId('errand-card')).toBeVisible();
  await expect(sp.getByTestId('errand-map')).toHaveCount(0);
  await expect(tp.getByTestId('errand-card')).toHaveCount(0);
  await expect(tp.getByTestId('errand-map')).toBeVisible();
  await expect(tp.locator('[data-testid="errand-map-spot"][data-car="1"]')).toHaveCount(1);
  await expect(tp.getByTestId('errand-console-section').first()).toContainText('订单');
  await expect(tp.getByTestId('errand-staff-phrases')).toContainText('您手机尾号是多少？');
  // EN (the student's default): English ONLY — no hanzi, no pinyin on the card, his notes or the useful sentences.
  await expect(sp.getByTestId('errand-card')).toHaveAttribute('data-lang', 'en');
  await expect(sp.getByTestId('errand-lang')).toHaveAttribute('data-lang', 'en');
  await expect(sp.locator('[data-testid="errand-card"] [lang="zh"], [data-testid="errand-card"] .bk-py')).toHaveCount(0);
  await expect(sp.locator('[data-testid="errand-notes"] [lang="zh"], [data-testid="errand-notes"] .bk-py')).toHaveCount(0);
  await expect(sp.getByTestId('errand-card')).toContainText('Your phone number ends in');
  await expect(sp.getByTestId('errand-caller-phrases')).toHaveAttribute('data-lang', 'en');
  // The tutor's console defaults to 中文.
  await expect(tp.getByTestId('errand-console-lang')).toHaveAttribute('data-lang', 'zh');
  // 中文: hanzi with pinyin, no English.
  await sp.getByTestId('errand-lang-zh').click();
  await expect(sp.locator('[data-testid="errand-card-line"] .bk-hz').first()).toContainText('我');
  await expect(sp.locator('[data-testid="errand-card-line"] .bk-card-en')).toHaveCount(0);
  await expect(sp.getByTestId('errand-caller-phrases')).toHaveAttribute('data-lang', 'zh');
  await sp.getByTestId('errand-lang-en').click();
  await expect(sp.locator('[data-testid="errand-card-line"] .bk-hz')).toHaveCount(0);
  // Each fills only their own form.
  await expect(sp.locator('[data-testid="errand-field"][data-by="b"]')).toHaveCount(0);
  await expect(tp.locator('[data-testid="errand-field"][data-by="a"]')).toHaveCount(0);

  // The driver hears the last four digits; the passenger hears the plate (typed loosely) — and gets the colour wrong.
  await fill(tp, 'last4', await wantOf(tp, 'last4'));
  await expect(sp.getByTestId('errand-progress')).toContainText('1 / 1', { timeout: 10000 });
  const plate = await wantOf(sp, 'plate');
  await fill(sp, 'plate', `${plate.slice(0, 1)} ${plate.slice(1).toLowerCase()}`);
  const colour = await wantOf(sp, 'colour');
  const wrongColour = colour === 'white' ? 'black' : 'white';
  await fill(sp, 'colour', wrongColour);
  await expect(tp.getByTestId('errand-their-progress')).toContainText('2 / 2', { timeout: 10000 });
  // Either says Done — here the passenger.
  await sp.getByTestId('errand-done').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('errand-score')).toHaveText('2 / 3 right', { timeout: 10000 });
    await expect(p.getByTestId('errand-check-row')).toHaveCount(3);
    await expect(p.locator('[data-testid="errand-check-row"][data-field="colour"]')).toHaveAttribute('data-verdict', 'wrong');
    await expect(p.locator('[data-testid="errand-check-row"][data-field="plate"]')).toHaveAttribute('data-verdict', 'right');
    await expect(p.locator('[data-testid="errand-check-row"][data-field="last4"]')).toHaveAttribute('data-verdict', 'right');
  }
  await expect(sp.getByTestId('activity-score')).toHaveText('✓ 2/3');
  // 🎲 The round's stars (2/3 = ★) — his first play of it: a new best, on both screens.
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('activity-stars')).toHaveAttribute('data-stars', '1');
    await expect(p.getByTestId('activity-new-best')).toBeVisible();
  }
  // After Done the card shows both languages — the answer key.
  await expect(sp.getByTestId('errand-card')).toHaveAttribute('data-lang', 'both');

  // Next: the driver can't find him (the pin is at the wrong gate) — the forms are empty, the card English again.
  await tp.getByTestId('activity-next').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('errand-view')).toHaveAttribute('data-mode', 'wrong_pin', { timeout: 10000 });
  await expect(sp.getByTestId('errand-card')).toHaveAttribute('data-lang', 'en');
  await expect(tp.locator('[data-testid="errand-field"][data-filled="1"]')).toHaveCount(0);
  await expect(tp.locator('[data-testid="errand-field"][data-by="b"]')).toHaveCount(2);
  await expect(sp.locator('[data-testid="errand-field"][data-by="a"]')).toHaveCount(3);
  await fill(tp, 'pickup', await wantOf(tp, 'pickup'));
  await fill(sp, 'minutes', await wantOf(sp, 'minutes'));
  await expect(tp.getByTestId('errand-their-progress')).toContainText('1 / 3', { timeout: 10000 });

  // Close: the tile goes for both; the lesson keeps the summary.
  await tp.getByTestId('activity-close').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveCount(0, { timeout: 10000 });
  const detail = await api<{ activities: { kind: string; summary: { errand?: { venue: string; tasks: number; fields_right: number; fields_total: number; missed: string[] } } }[] }>(request, `/api/calls/${call.id}`, { token: tutor.token });
  expect(detail.activities).toHaveLength(1);
  expect(detail.activities[0].kind).toBe('errand');
  expect(detail.activities[0].summary.errand).toMatchObject({ venue: 'didi', tasks: 1, fields_right: 2, fields_total: 3, missed: ['车的颜色'] });
});

test('hotel alone: check in and out in a solo test call — both sides at once, the bill totals live', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const me = await seed(request, 'solo', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token);
  await joinCall(page, call.id);
  await startActivity(page, 'errand-hotel');
  await expect(page.getByTestId('errand-view')).toHaveAttribute('data-view', 'solo', { timeout: 15000 });
  await expect(page.getByTestId('errand-solo-student')).toBeVisible();
  await expect(page.getByTestId('errand-solo-tutor')).toBeVisible();
  await expect(page.getByTestId('activity-role')).toHaveText('Both sides');
  await expect(page.getByTestId('errand-view')).toHaveAttribute('data-mode', 'checkin');
  await expect(page.getByTestId('errand-console-section').first()).toContainText('今天到店的客人');

  // Check in: every field right on both forms.
  const ids = await page.locator('[data-testid="errand-field"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-field') ?? ''));
  expect(ids).toEqual(['roomno', 'deposit', 'breakfast', 'surname', 'room', 'nights']);
  for (const id of ids) await fill(page, id, await wantOf(page, id));
  await expect(page.locator('[data-testid="errand-field"][data-filled="1"]')).toHaveCount(6, { timeout: 10000 });
  await page.getByTestId('errand-done').click();
  await expect(page.getByTestId('errand-score')).toHaveText('🎉 6 / 6 right', { timeout: 10000 });

  // On to check-out (skip the requests and the problem): the minibar adds to the bill as it's ticked.
  await page.getByTestId('activity-next').click();
  for (let i = 0; i < 2; i++) {
    await page.getByTestId('activity-menu').click();
    await page.getByTestId('activity-skip').click();
  }
  await expect(page.getByTestId('errand-view')).toHaveAttribute('data-mode', 'checkout', { timeout: 10000 });
  const before = Number((await page.getByTestId('errand-bill-total').innerText()).replace(/[^0-9]/g, ''));
  await fill(page, 'minibar', await wantOf(page, 'minibar'));
  const total = await wantOf(page, 'total');
  await expect(page.getByTestId('errand-bill-total')).toHaveText(`¥${total}`, { timeout: 10000 });
  expect(Number(total)).toBeGreaterThan(before);
  for (const id of ['roomno', 'invoice', 'total']) await fill(page, id, await wantOf(page, id));
  await expect(page.locator('[data-testid="errand-field"][data-filled="1"]')).toHaveCount(4, { timeout: 10000 });
  await page.getByTestId('errand-done').click();
  await expect(page.getByTestId('errand-score')).toHaveText('🎉 4 / 4 right', { timeout: 10000 });
});
