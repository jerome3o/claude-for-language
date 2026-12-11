import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pickGame } from './fixtures/games-menu';
import { pressJoin } from './fixtures/calls';

/**
 * 📞 Book by phone (打电话预订) — docs/VIDEO_CALLS.md "In-call activities → Book by phone".
 * Two people in one call: the student calls (a task card), the tutor takes the booking on the console
 * and fills in the form; Confirm scores every field on both screens; the student swaps to take the
 * bookings himself; closing keeps the summary. A solo test call shows both sides.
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

async function openAs(browser: Browser, token: string): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1280, height: 860 } });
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
  const email = `bk-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

/** What the caller's card wants, per field (the form's encoding), read from the caller's screen. */
async function wants(page: Page): Promise<Record<string, { want: string; ok: string[] }>> {
  const lines = page.getByTestId('booking-card-line');
  await expect(lines.first()).toBeVisible({ timeout: 15000 });
  const out: Record<string, { want: string; ok: string[] }> = {};
  for (const l of await lines.all()) {
    const field = (await l.getAttribute('data-field'))!;
    out[field] = { want: (await l.getAttribute('data-want')) ?? '', ok: ((await l.getAttribute('data-ok')) ?? '').split('|') };
  }
  return out;
}

const field = (page: Page, id: string) => page.locator(`[data-testid="booking-field"][data-field="${id}"]`);
const chip = (page: Page, id: string, value: string) => field(page, id).locator(`[data-testid="booking-chip"][data-value="${value}"]`);

test('book by phone: the tutor takes the booking, Confirm scores every field on both screens; the student swaps; close keeps the summary', async ({ browser, request }) => {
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

  await startActivity(sp, 'booking-restaurant');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'booking', { timeout: 15000 });
  await expect(tp.getByTestId('booking-view')).toHaveAttribute('data-view', 'staff');
  await expect(sp.getByTestId('booking-view')).toHaveAttribute('data-view', 'caller');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You call to book');
  await expect(tp.getByTestId('activity-role-badge')).toContainText('You take the booking');
  // Asymmetric: the caller has the card, not the console; the staff has the console + form, not the card.
  await expect(sp.getByTestId('booking-card-line')).toHaveCount(4);
  await expect(sp.getByTestId('booking-card')).toContainText('Bamboo Garden Restaurant');
  await expect(sp.getByTestId('booking-form')).toHaveCount(0);
  await expect(sp.getByTestId('booking-calendar')).toHaveCount(0);
  await expect(tp.getByTestId('booking-card')).toHaveCount(0);
  await expect(tp.getByTestId('booking-field')).toHaveCount(4);
  await expect(tp.getByTestId('booking-calendar')).toBeVisible();
  await expect(tp.getByTestId('booking-staff-phrases')).toContainText('请问几位？');
  await expect(sp.getByTestId('booking-progress')).toContainText('0 / 4');
  // The caller's card is EN by default — English only (he says it in Chinese himself); 中文 shows hanzi + pinyin instead.
  await expect(sp.getByTestId('booking-card')).toHaveAttribute('data-lang', 'en');
  await expect(sp.locator('[data-testid="booking-card"] [lang="zh"], [data-testid="booking-card"] .bk-py')).toHaveCount(0);
  await expect(sp.locator('[data-testid="booking-card-line"][data-field="surname"]')).toContainText('Book it under the name');
  await sp.getByTestId('booking-lang-zh').click();
  await expect(sp.locator('[data-testid="booking-card-line"] .bk-hz')).toHaveCount(4);
  await expect(sp.locator('[data-testid="booking-card-line"] .bk-card-en')).toHaveCount(0);
  await expect(sp.getByTestId('booking-caller-phrases')).toHaveAttribute('data-lang', 'zh');
  await sp.getByTestId('booking-lang-en').click();
  await expect(sp.locator('[data-testid="booking-card-line"] .bk-hz')).toHaveCount(0);
  // The useful sentences are English too (Dec 2026: "I want it to be in English so I don't just read the script").
  await expect(sp.getByTestId('booking-caller-phrases')).toHaveAttribute('data-lang', 'en');
  await expect(sp.locator('[data-testid="booking-caller-phrases"] .arr-word-hanzi')).toHaveCount(0);

  // The tutor books what she "hears": the day + time from the calendar, the party size, the name — one wrong number.
  const w = await wants(sp);
  // A full (满) time first: the console warns her.
  const fullCell = tp.locator('[data-testid="booking-cell"][data-full="1"]').first();
  if (await fullCell.count()) {
    await fullCell.click();
    await expect(tp.getByTestId('booking-full-warning')).toBeVisible({ timeout: 10000 });
  }
  await tp.locator(`[data-testid="booking-cell"][data-day="${w.day.want}"][data-time="${w.time.want}"]`).click();
  await expect(tp.getByTestId('booking-full-warning')).toHaveCount(0, { timeout: 10000 });
  await expect(chip(tp, 'day', w.day.want)).toHaveClass(/\bon\b/, { timeout: 10000 });
  await expect(chip(tp, 'time', w.time.want)).toHaveClass(/\bon\b/);
  const wrongParty = String(Number(w.party.want) + 1);
  await chip(tp, 'party', wrongParty).click();
  await tp.getByTestId('booking-input-surname').fill(`${w.surname.want}先生`);
  await tp.getByTestId('booking-input-surname').press('Enter');
  await expect(sp.getByTestId('booking-progress')).toContainText('4 / 4', { timeout: 10000 });
  // Only the staff confirms.
  await expect(sp.getByTestId('booking-confirm')).toHaveCount(0);
  await tp.getByTestId('booking-confirm').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('booking-score')).toHaveText('3 / 4 booked right', { timeout: 10000 });
    await expect(p.getByTestId('booking-check-row')).toHaveCount(4);
    await expect(p.locator('[data-testid="booking-check-row"][data-field="party"]')).toHaveAttribute('data-verdict', 'wrong');
    await expect(p.locator('[data-testid="booking-check-row"][data-field="party"]')).toContainText(wrongParty);
    await expect(p.locator('[data-testid="booking-check-row"][data-field="surname"]')).toHaveAttribute('data-verdict', 'right');
    await expect(p.locator('[data-testid="booking-check-row"][data-field="day"]')).toContainText('日期');
  }
  await expect(sp.getByTestId('activity-score')).toHaveText('✓ 3/4');
  // 🎲 3/4 = ★★ (≥ 70%) — a new best.
  await expect(sp.getByTestId('activity-stars')).toHaveAttribute('data-stars', '2');
  await expect(sp.getByTestId('activity-new-best')).toBeVisible();
  // After Confirm the card shows both languages — the answer key.
  await expect(sp.getByTestId('booking-card')).toHaveAttribute('data-lang', 'both');
  await expect(sp.locator('[data-testid="booking-card-line"] .bk-hz')).toHaveCount(4);

  // Next call: harder (seven fields), the form empty again.
  await sp.getByTestId('activity-next').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('booking-view')).toHaveAttribute('data-round', '1', { timeout: 10000 });
  await expect(sp.getByTestId('booking-card')).toHaveAttribute('data-lang', 'en');
  await expect(sp.locator('[data-testid="booking-card-line"] .bk-hz')).toHaveCount(0);
  await expect(tp.getByTestId('booking-field')).toHaveCount(7);
  await expect(tp.locator('[data-testid="booking-field"][data-filled="1"]')).toHaveCount(0);

  // The student swaps: he takes the booking now, she calls (with fresh details).
  await sp.getByTestId('activity-menu').click();
  await sp.getByTestId('activity-swap').click();
  await expect(sp.getByTestId('booking-view')).toHaveAttribute('data-view', 'staff', { timeout: 10000 });
  await expect(tp.getByTestId('booking-view')).toHaveAttribute('data-view', 'caller');
  await expect(sp.getByTestId('activity-swap-note')).toContainText('now you take the booking');
  const w2 = await wants(tp);
  await chip(sp, 'party', w2.party.want).click();
  await expect(tp.getByTestId('booking-progress')).toContainText('1 / 7', { timeout: 10000 });

  // Close: the tile goes for both; the lesson keeps the summary.
  await tp.getByTestId('activity-close').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveCount(0, { timeout: 10000 });
  const detail = await api<{ activities: { kind: string; summary: { booking?: { venue: string; calls: number; fields_right: number; fields_total: number; missed: string[] } } }[] }>(request, `/api/calls/${call.id}`, { token: tutor.token });
  expect(detail.activities).toHaveLength(1);
  expect(detail.activities[0].kind).toBe('booking');
  expect(detail.activities[0].summary.booking).toMatchObject({ venue: 'restaurant', calls: 1, fields_right: 3, fields_total: 4, missed: ['人数'] });
});

test('book by phone alone: a solo test call shows the card and the console side by side', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const me = await seed(request, 'solo', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token);
  await joinCall(page, call.id);
  await startActivity(page, 'booking-hotel');
  await expect(page.getByTestId('booking-view')).toHaveAttribute('data-view', 'solo', { timeout: 15000 });
  await expect(page.getByTestId('booking-solo-caller')).toBeVisible();
  await expect(page.getByTestId('booking-solo-staff')).toBeVisible();
  await expect(page.getByTestId('activity-role')).toHaveText('Both sides');
  await expect(page.getByTestId('booking-card')).toContainText('Riverside Hotel');
  const w = await wants(page);
  await chip(page, 'checkin', w.checkin.want).click();
  await chip(page, 'checkout', w.checkout.want).click();
  await chip(page, 'room', w.room.want).click();
  await page.getByTestId('booking-input-surname').fill(w.surname.want);
  await page.getByTestId('booking-input-surname').blur();
  await expect(page.getByTestId('booking-progress')).toContainText('4 / 4', { timeout: 10000 });
  await page.getByTestId('booking-confirm').click();
  await expect(page.getByTestId('booking-score')).toHaveText('🎉 4 / 4 booked right', { timeout: 10000 });
  await expect(page.locator('[data-testid="booking-card-line"].right')).toHaveCount(4);
});
