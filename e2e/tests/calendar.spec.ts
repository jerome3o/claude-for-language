import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * 🗓️ The shared calendar (docs/CALENDAR.md): two people in two time zones say when they are free, the
 * student asks for a time, the tutor accepts, and each sees the lesson on their own clock. Then the
 * travel question, and what is refused, warned about and closed.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LONDON = 'Europe/London';
const SHANGHAI = 'Asia/Shanghai';
const TOKYO = 'Asia/Tokyo';

interface Seeded { id: string; email: string; token: string }

async function api<T = any>(request: APIRequestContext, path: string, opts: { method?: string; token?: string; data?: unknown } = {}): Promise<{ status: number; body: T }> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  return { status: res.status(), body: (await res.json().catch(() => null)) as T };
}
async function seed(request: APIRequestContext, tag: string, name: string): Promise<Seeded> {
  const email = `calendar-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.body.user.id, email, token: r.body.session_token };
}
async function pairUp(request: APIRequestContext) {
  const tutor = await seed(request, 'tutor', 'Wang Li');
  const student = await seed(request, 'student', 'Ana Lima');
  const rel = await api(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  const relId = rel.body.data.id as string;
  await api(request, `/api/relationships/${relId}/accept`, { method: 'POST', token: student.token });
  return { tutor, student, relId };
}
/** Someone's browser, in their time zone. */
async function open(browser: Browser, who: Seeded, timezoneId: string, viewport = { width: 412, height: 915 }): Promise<Page> {
  const ctx = await browser.newContext({ viewport, timezoneId, hasTouch: viewport.width < 600 });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${who.token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}
const openCalendar = async (page: Page, relId: string) => {
  await page.goto(`/calendar/${relId}`);
  await expect(page.getByTestId('calendar-grid')).toBeVisible({ timeout: 30000 });
};

/** A date five days on: "2027-01-05", and what weekday it is. */
const target = new Date(Date.now() + 5 * 86_400_000);
const DATE = target.toISOString().slice(0, 10);
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(target);
const clock = (iso: string, timeZone: string) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
/** The start of an hour on DATE on London's clock. */
const londonIso = (hour: number) => {
  for (const off of [0, 1]) {
    const iso = new Date(Date.parse(`${DATE}T00:00:00Z`) + (hour - off) * 3_600_000).toISOString();
    if (clock(iso, LONDON) === `${String(hour).padStart(2, '0')}:00`) return iso;
  }
  throw new Error('no such hour');
};
const goToDay = async (page: Page) => {
  const day = page.getByTestId(`day-${DATE}`);
  if (!(await day.count())) await page.getByTestId('week-next').click();
  await day.click();
};

test.use(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : {});

test('London and Shanghai: both say when they are free, the student asks, the tutor accepts, each on their own clock', async ({ request, browser }) => {
  test.setTimeout(180_000);
  const { tutor, student, relId } = await pairUp(request);

  // The tutor, in Shanghai: the menu's one entry opens the calendar; weekly hours in the plain form.
  const t = await open(browser, tutor, SHANGHAI);
  await t.goto('/more/lessons');
  await t.getByRole('link', { name: /Lesson calendar/ }).click();
  await expect(t).toHaveURL(new RegExp(`/calendar/${relId}$`), { timeout: 30000 });
  await expect(t.getByTestId('calendar-zone-line')).toContainText('Shown in Shanghai time');
  await t.getByTestId('add-weekly').click();
  await t.getByTestId('weekly-sheet').getByRole('button', { name: WEEKDAY, exact: true }).click();
  await t.getByTestId('weekly-from').fill('16:00');
  await t.getByTestId('weekly-to').fill('22:00');
  await t.getByTestId('entry-save').click();
  await expect(t.getByTestId('weekly-row')).toContainText(`${WEEKDAY}s 16:00–22:00`);

  // The student, in London, on a phone: a tap on 09:00 → "I'm free then".
  const s = await open(browser, student, LONDON);
  await openCalendar(s, relId);
  await expect(s.getByTestId('calendar-zone-line')).toContainText('Shown in London time');
  await goToDay(s);
  await expect(s.getByTestId('calendar-free-them')).toHaveCount(1);
  await expect(s.getByTestId('calendar-both')).toHaveCount(0);
  const grid = s.getByTestId(`calendar-day-${DATE}`);
  await grid.click({ position: { x: 60, y: 9 * 48 + 6 } });
  const sheet = s.getByTestId('calendar-time-sheet');
  await expect(sheet.getByTestId('calendar-two-times')).toContainText('09:00–10:00');
  await expect(sheet.getByTestId('calendar-two-times')).toContainText(`${clock(londonIso(9), SHANGHAI)}–${clock(londonIso(10), SHANGHAI)} for Wang`);
  await sheet.getByTestId('calendar-to').fill('11:00');
  await sheet.getByTestId('calendar-free-once').click();
  await expect(sheet).toHaveCount(0);
  await expect(s.getByTestId('calendar-both')).toContainText('09:00–11:00');

  // …and asks for one of the times that suit both.
  await s.getByTestId('suits-slot').first().click();
  await expect(sheet.getByTestId('calendar-status')).toContainText('You are both free');
  await sheet.getByTestId('calendar-lesson-go').click();
  await expect(s.getByTestId('lesson-request')).toContainText('You asked for a lesson');
  await expect(s.getByTestId('lesson-request')).toContainText('09:00–10:00');
  // The hour that is asked about isn't offered again; the one after it still is.
  await expect(s.getByTestId('suits-slot')).toHaveCount(1);
  await expect(s.getByTestId('suits-slot')).toContainText('10:00');
  // Nothing is booked yet, and the student can't book.
  expect((await api(request, '/api/scheduled-lessons', { token: student.token })).body.lessons).toEqual([]);
  expect((await api(request, `/api/relationships/${relId}/scheduled-lessons`, { method: 'POST', token: student.token, data: { starts_at: londonIso(9) } })).status).toBe(403);

  // The tutor hears of it on their Home, sees it in Shanghai time and accepts.
  await t.goto('/');
  await t.getByTestId('calendar-home-request').click();
  const ask = t.getByTestId('lesson-request');
  await expect(ask).toContainText('Ana asks for a lesson');
  await expect(ask.getByTestId('calendar-two-times')).toContainText(`${clock(londonIso(9), SHANGHAI)}–${clock(londonIso(10), SHANGHAI)}`);
  await expect(ask.getByTestId('calendar-two-times')).toContainText('09:00–10:00 for Ana');
  await ask.getByTestId('request-accept').click();
  await expect(ask).toHaveCount(0);
  await goToDay(t);
  await expect(t.getByTestId('calendar-lesson')).toContainText(`${clock(londonIso(9), SHANGHAI)}–${clock(londonIso(10), SHANGHAI)}`);

  // Both have the one lesson, at the one moment.
  await s.reload();
  await expect(s.getByTestId('calendar-grid')).toBeVisible({ timeout: 30000 });
  await goToDay(s);
  await expect(s.getByTestId('calendar-lesson')).toContainText('09:00–10:00');
  for (const who of [tutor, student]) {
    const { lessons } = (await api(request, '/api/scheduled-lessons', { token: who.token })).body;
    expect(lessons).toHaveLength(1);
    expect(lessons[0]).toMatchObject({ starts_at: londonIso(9), duration_minutes: 60 });
  }

  // The student asks to move it; the tutor suggests another time instead; the student takes that.
  await s.getByTestId('calendar-lesson').click();
  await s.getByTestId('lesson-move').click();
  await sheet.getByTestId('calendar-from').fill('10:00');
  await expect(sheet.getByTestId('calendar-to')).toHaveValue('11:00');
  await sheet.getByTestId('calendar-lesson-go').click();
  await expect(s.getByTestId('lesson-request')).toContainText('You asked to move a lesson to');
  await t.reload();
  await t.getByTestId('request-suggest').click();
  const tSheet = t.getByTestId('calendar-time-sheet');
  await tSheet.getByTestId('calendar-from').fill(clock(londonIso(8), SHANGHAI));
  await expect(tSheet.getByTestId('calendar-status')).toContainText('Ana isn’t free');
  await expect(tSheet.getByTestId('calendar-lesson-go')).toHaveText('Suggest this time anyway');
  await tSheet.getByTestId('calendar-lesson-go').click();
  await expect(t.getByTestId('lesson-request')).toContainText('You suggested another time');
  await s.reload();
  await expect(s.getByTestId('lesson-request')).toContainText('Wang suggests another time', { timeout: 30000 });
  await s.getByTestId('request-accept').click();
  await expect(s.getByTestId('lesson-request')).toHaveCount(0);
  expect((await api(request, '/api/scheduled-lessons', { token: tutor.token })).body.lessons.map((l: { starts_at: string }) => l.starts_at)).toEqual([londonIso(8)]);
  await t.context().close();
  await s.context().close();
});

test('travelling: asked once, the hours follow or stay, a booked lesson never moves, home again', async ({ request, browser }) => {
  test.setTimeout(180_000);
  const { tutor, student, relId } = await pairUp(request);
  await api(request, '/api/calendar/weekly', { method: 'POST', token: student.token, data: { weekdays: [1, 2, 3, 4, 5, 6, 7], start: '18:00', end: '20:00', time_zone: LONDON } });
  await api(request, `/api/relationships/${relId}/scheduled-lessons`, { method: 'POST', token: tutor.token, data: { starts_at: londonIso(18) } });

  const p = await open(browser, student, TOKYO);
  const q = p.getByTestId('travel-question');
  await expect(q).toContainText('You’re in Tokyo now', { timeout: 30000 });
  await expect(q.getByTestId('travel-clock')).toContainText('18:00–20:00, Tokyo time');
  await expect(q.getByTestId('travel-moment')).toContainText(`${clock(londonIso(18), TOKYO)}–${clock(londonIso(20), TOKYO)}, Tokyo time`);
  await openCalendar(p, relId);
  await q.getByTestId('travel-clock').click();
  await expect(q).toHaveCount(0);
  await expect(p.getByTestId('trip-row')).toContainText('Tokyo');
  await expect(p.getByTestId('home-zone-row')).toContainText('London time');
  await expect(p.getByTestId('calendar-zone-line')).toContainText('Shown in Tokyo time');
  await goToDay(p);
  await expect(p.getByTestId('calendar-free-me')).toHaveCount(1);
  // The tutor now sees the student's 18:00 in Tokyo; the lesson is where it was.
  const seen = (await api(request, `/api/relationships/${relId}/calendar`, { token: tutor.token })).body;
  const later = seen.them.free.filter((x: { start: string }) => Date.parse(x.start) > Date.now() + 86_400_000);
  expect(new Set(later.map((x: { start: string }) => clock(x.start, TOKYO)))).toEqual(new Set(['18:00']));
  expect(seen.lessons[0].starts_at).toBe(londonIso(18));
  // Not asked again on this phone.
  await p.reload();
  await expect(p.getByTestId('calendar-grid')).toBeVisible({ timeout: 30000 });
  await expect(q).toHaveCount(0);
  await p.context().close();

  // A laptop left in London asks too, and "just this device" changes nothing and is remembered.
  const laptop = await open(browser, student, LONDON, { width: 1280, height: 800 });
  await openCalendar(laptop, relId);
  const lq = laptop.getByTestId('travel-question');
  await expect(lq).toContainText('Back in London?');
  await lq.getByRole('button', { name: 'No, just this device' }).click();
  await laptop.reload();
  await expect(laptop.getByTestId('calendar-grid')).toBeVisible({ timeout: 30000 });
  await expect(lq).toHaveCount(0);
  expect((await api(request, '/api/calendar', { token: student.token })).body.me).toMatchObject({ home_zone: LONDON, trips: [{ time_zone: TOKYO, end_date: null }] });
  await laptop.context().close();

  // Really home: one tap, and the hours are London's again.
  const home = await open(browser, student, LONDON);
  await home.getByTestId('travel-yes').click({ timeout: 30000 });
  await expect(home.getByTestId('travel-question')).toHaveCount(0);
  const back = (await api(request, `/api/relationships/${relId}/calendar`, { token: tutor.token })).body;
  expect(back.them.free.filter((x: { start: string }) => Date.parse(x.start) > Date.now() + 86_400_000).map((x: { start: string }) => clock(x.start, LONDON))).toContain('18:00');
  await home.context().close();
});

test('desktop: the keyboard books with a clear warning; offline it only reads; ending the connection closes it', async ({ request, browser }) => {
  test.setTimeout(150_000);
  const { tutor, student, relId } = await pairUp(request);
  await api(request, '/api/calendar/weekly', { method: 'POST', token: student.token, data: { weekdays: [1, 2, 3, 4, 5, 6, 7], start: '18:00', end: '20:00', time_zone: LONDON } });
  const page = await open(browser, tutor, LONDON, { width: 1440, height: 900 });
  await openCalendar(page, relId);
  await page.getByTestId('week-next').click();
  const grid = page.getByTestId('calendar-grid');
  await grid.focus();
  // The cursor starts on Monday 18:00–19:00: down half an hour, right a day, and half an hour longer.
  for (const key of ['ArrowDown', 'ArrowRight', 'Shift+ArrowDown']) await page.keyboard.press(key);
  await expect(page.getByTestId('calendar-cursor')).toBeVisible();
  await page.keyboard.press('Enter');
  const sheet = page.getByTestId('calendar-time-sheet');
  await expect(sheet.getByTestId('calendar-two-times')).toContainText('18:30–20:00');
  await expect(sheet.getByTestId('calendar-from')).toHaveValue('18:30');
  await sheet.getByTestId('calendar-from').fill('20:00');
  await expect(sheet.getByTestId('calendar-status')).toContainText('Ana isn’t free');
  await expect(sheet.getByTestId('calendar-lesson-go')).toHaveText('Book a lesson anyway');
  await sheet.getByTestId('calendar-lesson-go').click();
  await expect(page.getByTestId('calendar-lesson')).toContainText('20:00–21:30');

  // The same time again: refused, here and on the server.
  await page.getByTestId('calendar-lesson').click();
  await expect(page.getByTestId('lesson-sheet')).toContainText('Lesson with Ana');
  await page.keyboard.press('Escape');
  const { lessons } = (await api(request, '/api/scheduled-lessons', { token: tutor.token })).body;
  const again = await api(request, `/api/relationships/${relId}/scheduled-lessons`, { method: 'POST', token: tutor.token, data: { starts_at: lessons[0].starts_at, outside_ok: true } });
  expect([again.status, again.body.code]).toEqual([409, 'taken']);

  // Without a connection the last copy is still there, and nothing can be changed.
  await page.context().setOffline(true);
  await expect(page.locator('.cal-offline')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('calendar-lesson')).toBeVisible();
  await page.getByTestId('calendar-lesson').click();
  await expect(page.getByTestId('lesson-move')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('add-weekly')).toBeDisabled();
  await page.context().setOffline(false);

  await api(request, `/api/relationships/${relId}`, { method: 'DELETE', token: student.token });
  await page.goto(`/calendar/${relId}`);
  await expect(page.getByTestId('calendar-gone')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('calendar-lesson')).toHaveCount(0);
  await page.context().close();
});
