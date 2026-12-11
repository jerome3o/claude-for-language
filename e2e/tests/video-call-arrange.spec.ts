import { test, expect, APIRequestContext, Browser, BrowserContextOptions, Page } from '@playwright/test';
import { pickGame } from './fixtures/games-menu';
import { pressJoin } from './fixtures/calls';

/**
 * Arrange the room (摆一摆) — docs/VIDEO_CALLS.md "In-call activities → Arrange the room".
 * Two people in one call: the tutor guides (sees the target), the student drags things from the tray
 * into the room with the mouse; the tutor sees his board move live; Check scores it on both screens.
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

async function openAs(browser: Browser, token: string, opts: BrowserContextOptions = {}): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1280, height: 860 }, ...opts });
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
  const email = `arr-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

/** Drag a thing from the tray to board units (x of 100, y of `h`) with the mouse, in small steps. */
async function dragToRoom(page: Page, piece: string, x: number, y: number, h = 70) {
  const from = page.locator(`[data-testid="arrange-tray-piece"][data-piece="${piece}"]`);
  const board = page.getByTestId('arrange-board');
  await board.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const b = (await board.boundingBox())!;
  const a2 = (await from.boundingBox())!;
  await page.mouse.move(a2.x + a2.width / 2, a2.y + a2.height / 2);
  await page.mouse.down();
  const tx = b.x + (x / 100) * b.width;
  const ty = b.y + (y / h) * b.height;
  await page.mouse.move(tx, ty, { steps: 12 });
  await page.waitForTimeout(200);
  await page.mouse.move(tx + 1, ty, { steps: 2 });
  await page.mouse.up();
}

test('arrange the room: the student drags things in, the tutor sees them live, Check scores both screens, close keeps the result', async ({ browser, request }) => {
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

  await startActivity(tp, 'arrange-bedroom-1');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'arrange', { timeout: 15000 });
  await expect(tp.getByTestId('arrange-view')).toHaveAttribute('data-view', 'guide');
  await expect(sp.getByTestId('arrange-view')).toHaveAttribute('data-view', 'arranger');
  await expect(tp.getByTestId('activity-role-badge')).toContainText('You guide');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You arrange');
  // The guide has the target, the sentences and the words; the arranger has pictures only.
  await expect(tp.getByTestId('arrange-target-piece')).toHaveCount(4);
  await expect(tp.getByTestId('arrange-say')).toHaveCount(4);
  await expect(tp.getByTestId('arrange-say').first()).toContainText('把台灯放在书桌上的左边。');
  await expect(tp.getByTestId('arrange-words')).toContainText('左边');
  await expect(sp.getByTestId('arrange-say')).toHaveCount(0);
  await expect(sp.getByTestId('arrange-tray-piece')).toHaveCount(4);
  await expect(sp.locator('.arr-tray-label')).toHaveCount(0);
  await sp.getByTestId('arrange-labels').click();
  await expect(sp.locator('.arr-tray-label').first()).toHaveText('台灯');
  // The guide can't drag anything (no tray).
  await expect(tp.getByTestId('arrange-tray')).toHaveCount(0);

  // 把书放在床上 — the book onto the bed, with the mouse.
  await dragToRoom(sp, 'book', 84, 30);
  const book = sp.locator('[data-testid="arrange-piece"][data-piece="book"]');
  await expect(book).toHaveCount(1, { timeout: 10000 });
  // The tutor sees it on his board, live.
  const liveBook = tp.locator('[data-testid="arrange-live-piece"][data-piece="book"]');
  await expect(liveBook).toHaveCount(1, { timeout: 10000 });
  expect(Math.abs(Number(await liveBook.getAttribute('data-x')) - 84)).toBeLessThanOrEqual(3);
  await expect(tp.locator('[data-testid="arrange-say"][data-piece="book"]')).toHaveAttribute('data-state', 'placed');
  // 台灯 onto the desk, on the left.
  await dragToRoom(sp, 'lamp', 31, 11);
  await expect(tp.locator('[data-testid="arrange-live-piece"][data-piece="lamp"]')).toHaveCount(1, { timeout: 10000 });
  // 杯子 somewhere wrong (on the floor).
  await dragToRoom(sp, 'cup', 20, 60);
  await expect(tp.locator('[data-testid="arrange-live-piece"][data-piece="cup"]')).toHaveCount(1, { timeout: 10000 });

  // The tutor presses Check: both see 2 / 4 and the wrong ones ringed.
  await tp.getByTestId('arrange-check').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('arrange-score')).toHaveText('2 / 4 in the right place', { timeout: 10000 });
    await expect(p.locator('[data-testid="arrange-wrong"] li')).toHaveCount(2);
  }
  await expect(sp.locator('[data-testid="arrange-piece"][data-piece="cup"]')).toHaveAttribute('data-wrong', '1');
  await expect(sp.locator('[data-testid="arrange-piece"][data-piece="book"]')).toHaveAttribute('data-wrong', '0');
  await expect(sp.locator('[data-testid="arrange-ghost"][data-piece="cup"]')).toHaveCount(1);
  await expect(sp.getByTestId('arrange-wrong')).toContainText('把鞋放在床下面。');
  await expect(sp.getByTestId('activity-score')).toHaveText('✓ 2/4');

  // Next room: round 2, six things, the tray full again.
  await sp.getByTestId('activity-next').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('arrange-view')).toHaveAttribute('data-round', '1', { timeout: 10000 });
  await expect(sp.getByTestId('arrange-tray-piece')).toHaveCount(6);

  // End it (⋯ → End the activity): the results stay on the stage for both until someone closes them.
  await tp.getByTestId('activity-menu').click();
  await tp.getByTestId('activity-finish').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-done')).toBeVisible({ timeout: 10000 });
  await tp.waitForTimeout(1000);
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('call-tiles')).toHaveAttribute('data-stage', /activity/);
    await expect(p.getByTestId('activity-done')).toBeVisible();
  }

  // Close: the tile goes for both; the lesson keeps the summary.
  await tp.getByTestId('activity-done-close').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveCount(0, { timeout: 10000 });
  const detail = await api<{ activities: { kind: string; summary: { arrange?: { scene: string; items_right: number; items_total: number; words: string[] } } }[] }>(request, `/api/calls/${call.id}`, { token: tutor.token });
  expect(detail.activities).toHaveLength(1);
  expect(detail.activities[0].kind).toBe('arrange');
  expect(detail.activities[0].summary.arrange).toMatchObject({ scene: 'bedroom', items_right: 2, items_total: 4 });
});

test('arrange the room alone: a solo test call shows both sides; tap a thing, then the room', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const me = await seed(request, 'solo', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token);
  await joinCall(page, call.id);
  await startActivity(page, 'arrange-kitchen-1');
  await expect(page.getByTestId('arrange-view')).toHaveAttribute('data-view', 'solo', { timeout: 15000 });
  await expect(page.getByTestId('arrange-target-board')).toBeVisible();
  await expect(page.getByTestId('arrange-board')).toBeVisible();
  await expect(page.getByTestId('activity-role')).toHaveText('Both sides');
  // Tap the pot in the tray, then the stove: 把锅放在炉子上。
  await page.locator('[data-testid="arrange-tray-piece"][data-piece="pot"]').click();
  // Click relative to the board at click time: the tile can still be settling onto the stage, and a
  // bounding box read a moment earlier then lands the tap on the tile's title bar.
  const board = page.getByTestId('arrange-board');
  const b = (await board.boundingBox())!;
  await board.click({ position: { x: 0.4 * b.width, y: (8 / 70) * b.height } });
  await expect(page.locator('[data-testid="arrange-piece"][data-piece="pot"]')).toHaveCount(1, { timeout: 10000 });
  await page.getByTestId('arrange-check').click();
  await expect(page.getByTestId('arrange-score')).toHaveText('1 / 4 in the right place', { timeout: 10000 });
  await expect(page.locator('[data-testid="arrange-say"][data-piece="pot"]')).toHaveAttribute('data-state', 'right');
});

test('arrange a new scene alone: the living room — place the TV, Check; then two identical cushions count for either spot', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const me = await seed(request, 'living', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token);
  await joinCall(page, call.id);
  await startActivity(page, 'arrange-living-room-1');
  await expect(page.getByTestId('arrange-view')).toHaveAttribute('data-view', 'solo', { timeout: 15000 });
  const board = page.getByTestId('arrange-board');
  await expect(board).toBeVisible();
  /** Tap a thing in the tray, then its spot in the room (board units; the click is relative to the board). */
  const put = async (piece: string, x: number, y: number) => {
    await page.locator(`[data-testid="arrange-tray-piece"][data-piece="${piece}"]`).click();
    const b = (await board.boundingBox())!;
    await board.click({ position: { x: (x / 100) * b.width, y: (y / 70) * b.height } });
    await expect(page.locator(`[data-testid="arrange-piece"][data-piece="${piece}"]`)).toHaveCount(1, { timeout: 10000 });
  };
  // Round 1: 把电视放在电视柜上。
  await expect(page.getByTestId('arrange-say').first()).toContainText('把电视放在电视柜上。');
  await expect(page.getByTestId('arrange-tray-piece')).toHaveCount(4);
  await put('tv', 50, 9);
  await page.getByTestId('arrange-check').click();
  await expect(page.getByTestId('arrange-score')).toHaveText('1 / 4 in the right place', { timeout: 10000 });
  await expect(page.locator('[data-testid="arrange-say"][data-piece="tv"]')).toHaveAttribute('data-state', 'right');
  await expect(page.locator('[data-testid="arrange-ghost"][data-piece="cup"]')).toHaveCount(1);

  // Round 2: six things, but the two cushions are said in one sentence (one row).
  await page.getByTestId('activity-next').click();
  await expect(page.getByTestId('arrange-view')).toHaveAttribute('data-round', '1', { timeout: 10000 });
  await expect(page.getByTestId('arrange-tray-piece')).toHaveCount(6);
  await expect(page.getByTestId('arrange-say')).toHaveCount(5);
  const cushions = page.locator('[data-testid="arrange-say"][data-count="2"]');
  await expect(cushions).toContainText('把两个靠垫放在沙发上，一边一个。');
  // Each cushion on the OTHER one's spot: still right — they look the same.
  await put('cushion2', 41, 60);
  await put('cushion1', 59, 60);
  await page.getByTestId('arrange-check').click();
  await expect(page.getByTestId('arrange-score')).toHaveText('2 / 6 in the right place', { timeout: 10000 });
  await expect(cushions).toHaveAttribute('data-state', 'right');
  await expect(page.locator('[data-testid="arrange-piece"][data-piece="cushion1"]')).toHaveAttribute('data-wrong', '0');
  await expect(page.locator('[data-testid="arrange-piece"][data-piece="cushion2"]')).toHaveAttribute('data-wrong', '0');
});

test('arrange on a phone: tap a thing, tap the room; drag with a finger (held above the thumb); tap a placed thing to move it; Check', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const me = await seed(request, 'phone', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token, { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await joinCall(page, call.id);
  await startActivity(page, 'arrange-bedroom-1');
  await expect(page.getByTestId('arrange-view')).toHaveAttribute('data-view', 'solo', { timeout: 15000 });
  const board = page.getByTestId('arrange-board');
  const tray = page.getByTestId('arrange-tray');
  const piece = (id: string) => page.locator(`[data-testid="arrange-piece"][data-piece="${id}"]`);
  const trayPiece = (id: string) => page.locator(`[data-testid="arrange-tray-piece"][data-piece="${id}"]`);
  await expect(board).toBeVisible();
  // The room uses the whole width; the tray is one row (it scrolls sideways when it's full).
  const bb = (await board.boundingBox())!;
  expect(bb.width).toBeGreaterThan(330);
  await expect(tray).toHaveCSS('flex-wrap', 'nowrap');
  await expect(tray).toHaveCSS('overflow-x', 'auto');
  const tops = await page.getByTestId('arrange-tray-piece').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  /** Tap a spot of the room (board units), relative to the board at tap time (it can still be settling). */
  const tapRoom = async (x: number, y: number) => {
    const b = (await board.boundingBox())!;
    await board.tap({ position: { x: (x / 100) * b.width, y: (y / 70) * b.height } });
  };
  await expect(page.getByTestId('arrange-hint')).toContainText('Tap a thing');

  // Tap the lamp: it lifts; tap its spot: 把台灯放在书桌上的左边。
  await trayPiece('lamp').tap();
  await expect(trayPiece('lamp')).toHaveClass(/\bon\b/);
  await expect(page.getByTestId('arrange-hint')).toContainText('Now tap the room');
  await tapRoom(31, 11);
  await expect(piece('lamp')).toHaveCount(1, { timeout: 10000 });
  expect(Math.abs(Number(await piece('lamp').getAttribute('data-x')) - 31)).toBeLessThanOrEqual(2);

  // Drag the cup with a finger: it rides ABOVE the fingertip, so the finger lets go under the spot.
  await trayPiece('cup').scrollIntoViewIfNeeded();
  const from = (await trayPiece('cup').boundingBox())!;
  const b = (await board.boundingBox())!;
  const tx = b.x + (50 / 100) * b.width;
  const ty = b.y + (12 / 70) * b.height + 56; // LIFT_PX below the spot
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y!, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
  const sx = from.x + from.width / 2;
  const sy = from.y + from.height / 2;
  await touch('touchStart', sx, sy);
  for (let i = 1; i <= 12; i++) await touch('touchMove', sx + ((tx - sx) * i) / 12, sy + ((ty - sy) * i) / 12);
  await expect(page.getByTestId('arrange-dragging')).toBeVisible();
  await touch('touchEnd');
  await expect(piece('cup')).toHaveCount(1, { timeout: 10000 });
  expect(Math.abs(Number(await piece('cup').getAttribute('data-x')) - 50)).toBeLessThanOrEqual(3);
  expect(Math.abs(Number(await piece('cup').getAttribute('data-y')) - 12)).toBeLessThanOrEqual(3);
  await cdp.detach();

  // The book onto the floor, then tap it (picked up) and tap the bed: it moves there.
  await trayPiece('book').tap();
  await tapRoom(20, 60);
  await expect(piece('book')).toHaveCount(1, { timeout: 10000 });
  await piece('book').tap();
  await expect(page.getByTestId('arrange-hint')).toContainText('Tap the room to move it');
  await tapRoom(84, 30);
  await expect.poll(async () => Number(await piece('book').getAttribute('data-x')), { timeout: 10000 }).toBeGreaterThan(80);

  // The shoes: on the bed, then ⬇ Under it.
  await trayPiece('shoes').tap();
  await tapRoom(84, 40);
  await expect(piece('shoes')).toHaveCount(1, { timeout: 10000 });
  await piece('shoes').tap();
  await page.getByTestId('arrange-under').tap();
  await expect(piece('shoes')).toHaveAttribute('data-under', '1', { timeout: 10000 });
  await expect(page.getByTestId('arrange-tray')).toContainText('Everything is in the room');

  await page.getByTestId('arrange-check').tap();
  await expect(page.getByTestId('arrange-score')).toHaveText('🎉 4 / 4 — all in the right place!', { timeout: 10000 });
  await page.context().close();
});
