import { test, expect, APIRequestContext, Browser, BrowserContextOptions, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';

/**
 * 🧭 Directions (city walk) — docs/VIDEO_CALLS.md "In-call activities → Directions". Two people in a
 * call: the student walks a 3D city with the keyboard, the tutor guides from the map (and sees what
 * he sees). The walker's pose reaches the guide's map; reaching the target finishes the round for
 * both; closing cleans up (no 3D engine left alive, the call's video tiles still there); a crash in
 * the game shows its own "The game stopped" box, never a blank call; on a phone the walker walks with the
 * on-screen joystick (touch events) and the guide's map zooms.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};

test.use({
  // SwiftShader: WebGL in a headless browser without a GPU.
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...LAUNCH },
  permissions: ['camera', 'microphone'],
});

interface Stats { created: number; disposed: number; live: number; frames: number }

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
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1366, height: 768 }, ...opts });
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

async function startDirections(page: Page, city = 'clocktower') {
  await page.getByLabel('More').click();
  await page.getByTestId('menu-activities').click();
  // The 🧭 city walks sit in 交通 (Getting around).
  await page.locator('[data-testid="games-cat"][data-category="transport"]').click();
  await expect(page.getByTestId('activity-picker-directions')).toBeVisible();
  await page.locator(`[data-testid="activity-picker-row"][data-activity="directions:${city}"]`).click();
}

const stats = (p: Page) => p.evaluate(() => (window as unknown as { __directionsStats?: Stats }).__directionsStats ?? { created: 0, disposed: 0, live: 0, frames: 0 });

async function seed(request: APIRequestContext, tag: string, name: string) {
  const email = `dir-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

async function pair(browser: Browser, request: APIRequestContext, studentOpts: BrowserContextOptions = {}, tutorOpts: BrowserContextOptions = {}) {
  const tutor = await seed(request, 'tutor', '王老师');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token, tutorOpts);
  const sp = await openAs(browser, student.token, studentOpts);
  await joinCall(tp, call.id);
  await joinCall(sp, call.id);
  return { tp, sp };
}

/** The activity tile is (still) on the stage on every page. */
async function expectActivityOnStage(pages: Page[]) {
  for (const p of pages) {
    await expect(p.getByTestId('call-tiles')).toHaveAttribute('data-stage', /activity/);
    await expect(p.getByTestId('activity-tile')).toBeVisible();
  }
}

/** Hold a key on the walker's page (the game must have focus) for `ms`. */
async function hold(page: Page, key: string, ms: number) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

test('two people: the walker walks with the keyboard, the guide’s map follows, arriving finishes the round, closing cleans up', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const { tp, sp } = await pair(browser, request);

  // The tutor starts it from ⋯ → 🎲 Activities: she guides (and hosts), he walks.
  await startDirections(tp);
  await expect(sp.getByTestId('directions')).toHaveAttribute('data-role', 'walk', { timeout: 15000 });
  await expect(tp.getByTestId('directions')).toHaveAttribute('data-role', 'guide');
  await expect(sp.getByTestId('directions-goal')).toContainText('在超市门口等我');
  await expect(tp.getByTestId('directions-goal')).toContainText('Wait for me at the supermarket door');
  // The walker has no map; the guide has the map with the target and labels, and his view.
  await expect(sp.getByTestId('directions-map')).toHaveCount(0);
  await expect(tp.getByTestId('directions-map')).toBeVisible({ timeout: 15000 });
  await expect(tp.getByTestId('directions-map-target')).toBeVisible();
  await expect(tp.getByTestId('directions-map-label').filter({ hasText: '银行' })).toBeVisible();
  await expect(tp.getByTestId('directions-around')).toBeVisible();
  await expect(sp.getByTestId('directions-walk-view')).toHaveAttribute('data-state', 'ok', { timeout: 20000 });
  await expect(tp.getByTestId('directions-watch-view')).toHaveAttribute('data-state', 'ok', { timeout: 20000 });
  await expect(sp.getByTestId('directions-hint')).toBeVisible();

  // He clicks into the city and walks east (W): the guide's map arrow moves east.
  const arrow = tp.getByTestId('directions-map-walker');
  const x0 = Number(await arrow.getAttribute('data-x'));
  await sp.getByTestId('directions-walk-view').click();
  await expect(sp.getByTestId('directions-hint')).toHaveCount(0);
  await sp.keyboard.down('w');
  await expect.poll(async () => Number(await arrow.getAttribute('data-x')), { timeout: 15000 }).toBeGreaterThan(x0 + 3);
  // …and keeps going until he is at the supermarket door: both see 找到了！
  await expect(sp.getByTestId('directions-found')).toBeVisible({ timeout: 30000 });
  await sp.keyboard.up('w');
  await expect(tp.getByTestId('directions-found')).toBeVisible({ timeout: 10000 });
  await expect(tp.getByTestId('directions-found')).toContainText('找到了');
  // The game pauses on arrival, but his walking keys still never switch the call's stage (A / D / S were
  // the shortcuts that sent 找到了 off the stage for both): it stays on the Directions tile.
  for (const k of ['d', 'a', 's']) await hold(sp, k, 250);
  await expectActivityOnStage([tp, sp]);
  await expect(sp.getByTestId('directions-found')).toBeVisible();
  // The walker waits for the guide (only she picks the next place) …
  await expect(sp.getByTestId('directions-next')).toHaveCount(0);
  await expect(tp.getByTestId('directions-next')).toBeVisible();
  // … but either may swap: after the place was found a swap goes on to the NEXT place — the new walker is
  // never sent to the one just found. The guide's labels name the walker (never "his").
  await sp.getByTestId('activity-menu').click();
  await sp.getByTestId('activity-swap').click();
  await expect(sp.getByTestId('directions')).toHaveAttribute('data-role', 'guide', { timeout: 10000 });
  await expect(sp.getByTestId('directions')).toHaveAttribute('data-round', '1');
  await expect(sp.getByTestId('directions-goal')).not.toContainText('在超市门口等我');
  await expect(sp.getByTestId('directions-layout-view')).toHaveText('👀 王老师’s view');
  // A swap mid-walk keeps the place: he walks it.
  await sp.getByTestId('activity-menu').click();
  await sp.getByTestId('activity-swap').click();
  await expect(sp.getByTestId('directions')).toHaveAttribute('data-role', 'walk', { timeout: 10000 });
  await expect(sp.getByTestId('directions')).toHaveAttribute('data-round', '1');
  await expect(tp.getByTestId('directions-layout-view')).toHaveText('👀 Jerome’s view');
  await expect(sp.getByTestId('directions-found')).toHaveCount(0);
  await expectActivityOnStage([tp, sp]);

  // 🆘: the guide is told and the map pings where he is.
  await sp.getByTestId('directions-lost').click();
  await expect(tp.getByTestId('directions-lost-note')).toBeVisible({ timeout: 10000 });
  await expect(tp.getByTestId('directions-map-lost')).toBeVisible();

  await sp.getByTestId('directions-reset').click();
  // Walking keys never reach the call's own shortcuts (D = Draw, A, S, …): the game stays on the stage.
  await sp.getByTestId('directions-walk-view').click();
  for (const k of ['d', 'a', 's', 'ArrowLeft']) await hold(sp, k, 250);
  await expectActivityOnStage([tp, sp]);
  await expect(sp.getByTestId('directions')).toBeVisible();

  // The guide ends it (⋯ → End the activity): the results stay on the stage for both — his walking keys
  // included — until someone closes them.
  await tp.getByTestId('activity-menu').click();
  await tp.getByTestId('activity-finish').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-done')).toBeVisible({ timeout: 10000 });
  for (const k of ['d', 'a', 's']) await hold(sp, k, 250);
  await tp.waitForTimeout(500);
  await expectActivityOnStage([tp, sp]);
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-done')).toBeVisible();

  // Close: the tile goes for both, no 3D engine is left alive, the call's video tiles are still there.
  await tp.getByTestId('activity-done-close').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('directions')).toHaveCount(0, { timeout: 10000 });
    await expect.poll(async () => (await stats(p)).live).toBe(0);
    await expect(p.getByTestId('call-live')).toBeVisible();
    await expect(p.getByTestId('call-tiles')).toBeVisible();
    await expect(p.locator('video').first()).toBeAttached();
  }
  // The pointer is never left locked.
  expect(await sp.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await tp.context().close();
  await sp.context().close();
});

test('a crash inside the game shows “The game stopped” in the tile — the call carries on — and Restart brings it back', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const { tp, sp } = await pair(browser, request);
  await startDirections(tp);
  await expect(sp.getByTestId('directions-walk-view')).toHaveAttribute('data-state', 'ok', { timeout: 20000 });
  await sp.getByTestId('directions-walk-view').click();
  await sp.evaluate(() => ((window as unknown as { __DIRECTIONS_TEST_CRASH__?: boolean }).__DIRECTIONS_TEST_CRASH__ = true));
  await expect(sp.getByTestId('directions-crashed')).toBeVisible({ timeout: 10000 });
  await expect(sp.getByTestId('call-live')).toBeVisible();
  await expect(sp.getByTestId('tile-error')).toHaveCount(0); // contained in the game, not the tile
  await expect(sp.getByTestId('activity-tile')).toBeVisible();
  expect((await stats(sp)).live).toBe(0);
  // The guide is unaffected.
  await expect(tp.getByTestId('directions-map')).toBeVisible();
  await sp.evaluate(() => ((window as unknown as { __DIRECTIONS_TEST_CRASH__?: boolean }).__DIRECTIONS_TEST_CRASH__ = false));
  await sp.getByTestId('directions-restart').click();
  await expect(sp.getByTestId('directions-walk-view')).toHaveAttribute('data-state', 'ok', { timeout: 20000 });
  await sp.getByTestId('directions-walk-view').click();
  await hold(sp, 'w', 800);
  await expect.poll(async () => (await stats(sp)).live).toBe(1);
  await tp.context().close();
  await sp.context().close();
});

test('alone: practise with the target shown; 10 start / close cycles leave nothing behind; nothing renders while the tab is hidden', async ({ browser, request }) => {
  test.setTimeout(300_000);
  const me = await seed(request, 'solo', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token);
  await joinCall(page, call.id);

  await startDirections(page, 'pagoda');
  await expect(page.getByTestId('directions')).toHaveAttribute('data-role', 'solo', { timeout: 15000 });
  await expect(page.getByTestId('directions-map-target')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('directions-walk-view')).toHaveAttribute('data-state', 'ok', { timeout: 20000 });

  // Hidden tab: the loop stops (no frames), and starts again when visible.
  await page.waitForTimeout(1000);
  const setHidden = (hidden: boolean) => page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await setHidden(true);
  await page.waitForTimeout(500);
  const before = (await stats(page)).frames;
  await page.waitForTimeout(2000);
  expect((await stats(page)).frames).toBe(before);
  await setHidden(false);
  await expect.poll(async () => (await stats(page)).frames, { timeout: 10000 }).toBeGreaterThan(before);

  // Start / close ten times: every engine made is disposed, the call is still live.
  for (let i = 0; i < 10; i++) {
    if (i > 0) await startDirections(page, ['clocktower', 'pagoda', 'tvtower'][i % 3]);
    await expect(page.getByTestId('directions-walk-view')).toHaveAttribute('data-state', 'ok', { timeout: 20000 });
    await page.getByTestId('activity-close').click();
    await expect(page.getByTestId('directions')).toHaveCount(0, { timeout: 10000 });
  }
  const s = await stats(page);
  expect(s.live).toBe(0);
  expect(s.created).toBe(s.disposed);
  expect(s.created).toBeGreaterThanOrEqual(10);
  await expect(page.getByTestId('call-live')).toBeVisible();
  await page.context().close();
});

/** Touch points (CSS px) through the DevTools protocol: real touches, so Chrome makes the pointer events. */
type Pt = { x: number; y: number; id: number };
async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', touchPoints: Pt[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 4, radiusY: 4, force: 1 })) });
  return { send, detach: () => cdp.detach() };
}

const PHONE: BrowserContextOptions = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

/** Where the guide's map puts the walker (world metres). */
const mapPos = (p: Page) => p.getByTestId('directions-map-walker').evaluate((el) => [Number(el.getAttribute('data-x')), Number(el.getAttribute('data-z'))]);

test('on a phone: the walker walks with the on-screen joystick (and looks with the other thumb at the same time) and arrives; the guide’s map zooms', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const { tp, sp } = await pair(browser, request, PHONE, PHONE);
  await startDirections(tp, 'clocktower');
  // The phone walks: the 3D view with the touch controls (no "use a computer" message any more).
  await expect(sp.getByTestId('directions')).toHaveAttribute('data-role', 'walk', { timeout: 15000 });
  await expect(sp.getByTestId('directions')).toHaveAttribute('data-input', 'touch');
  await expect(sp.getByTestId('directions-mobile')).toHaveCount(0);
  await expect(sp.getByTestId('directions-walk-view')).toHaveAttribute('data-state', 'ok', { timeout: 60000 });
  const zone = sp.getByTestId('directions-touch');
  await expect(zone).toBeVisible();
  await expect(sp.getByTestId('directions-hint')).toContainText('Left thumb');
  // Big enough for a thumb.
  const boostBox = (await sp.getByTestId('directions-boost').boundingBox())!;
  expect(Math.min(boostBox.width, boostBox.height)).toBeGreaterThanOrEqual(56);

  // The guide (also on a phone) has the map; his arrow is at the start.
  const arrow = tp.getByTestId('directions-map-walker');
  await expect(arrow).toBeVisible({ timeout: 15000 });
  const x0 = Number(await arrow.getAttribute('data-x'));
  const compass = sp.getByTestId('directions-compass');
  await expect(compass).toContainText('朝东');

  // Two thumbs at once: the right one drags left = look left (north of east, the compass says so); then the
  // left one lands in the lower left and pushes up = walk — while the right is still down (multitouch).
  const z = (await zone.boundingBox())!;
  const stick = { x: z.x + z.width * 0.25, y: z.y + z.height * 0.8, id: 1 };
  const pushed = { ...stick, y: stick.y - 80 };
  const look = { x: z.x + z.width * 0.7, y: z.y + z.height * 0.55, id: 2 };
  const looked = { ...look, x: look.x - 96 };
  const t = await touch(sp);
  await t.send('touchStart', [look]);
  await expect(sp.getByTestId('directions-hint')).toHaveCount(0);
  for (let i = 1; i <= 8; i++) await t.send('touchMove', [{ ...look, x: look.x - i * 12 }]);
  await expect(compass).toContainText('朝东北', { timeout: 5000 });
  await t.send('touchStart', [looked, stick]);
  await expect(sp.getByTestId('directions-stick')).toBeVisible();
  await t.send('touchMove', [looked, { ...stick, y: stick.y - 30 }]);
  await t.send('touchMove', [looked, pushed]);
  // The guide's map follows him.
  await expect.poll(async () => Number(await arrow.getAttribute('data-x')), { timeout: 15000 }).toBeGreaterThan(x0 + 1);
  await expect(compass).toContainText('朝东北');
  await t.send('touchEnd', []);
  await expect(sp.getByTestId('directions-stick')).toBeHidden();
  // ↺ Back to start (facing east again), then the left thumb alone walks him there.
  await sp.getByTestId('directions-reset').click();
  await expect(compass).not.toContainText('朝东北', { timeout: 5000 });
  await expect.poll(async () => Number(await arrow.getAttribute('data-x')), { timeout: 15000 }).toBeLessThan(x0 + 0.5);
  await t.send('touchStart', [stick]);
  await t.send('touchMove', [{ ...stick, y: stick.y - 30 }]);
  await t.send('touchMove', [pushed]);
  await expect.poll(async () => Number(await arrow.getAttribute('data-x')), { timeout: 15000 }).toBeGreaterThan(x0 + 3);
  // …and holding on walks him to the supermarket door: 找到了 on both phones.
  await expect(sp.getByTestId('directions-found')).toBeVisible({ timeout: 40000 });
  await t.send('touchEnd', []);
  await expect(tp.getByTestId('directions-found')).toBeVisible({ timeout: 10000 });
  await expect(sp.getByTestId('directions-stick')).toBeHidden();
  // How it runs here (software WebGL — a phone's GPU is far faster): logged, not asserted.
  const perf = await sp.evaluate(() => (window as unknown as { __directionsStats?: { frameMs?: number; dpr?: number } }).__directionsStats);
  console.log(`[directions] phone walker: ~${perf?.frameMs} ms a frame, pixel ratio ${perf?.dpr}`);

  // The guide's map on her phone: ＋ zooms in (labels bigger), ⤢ shows the whole city again.
  const svg = tp.getByTestId('directions-map-svg');
  await expect(svg).toHaveAttribute('data-zoom', '1.00');
  await tp.getByTestId('directions-map-zoom-in').click();
  await expect.poll(async () => Number(await svg.getAttribute('data-zoom'))).toBeGreaterThan(1.5);
  await tp.getByTestId('directions-map-fit').click();
  await expect(svg).toHaveAttribute('data-zoom', '1.00');
  // …and she can switch to his view on the phone too.
  await expect(tp.getByTestId('directions-layout-view')).toBeVisible();
  await expect(sp.getByTestId('call-live')).toBeVisible();
  await t.detach();
  await tp.context().close();
  await sp.context().close();
});

test('on a phone: holding ⏩ runs, ↺ goes back to the start, a pinch never zooms the page', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const me = await seed(request, 'touch-solo', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token, PHONE);
  await joinCall(page, call.id);
  await startDirections(page, 'pagoda');
  await expect(page.getByTestId('directions')).toHaveAttribute('data-role', 'solo', { timeout: 15000 });
  await expect(page.getByTestId('directions-walk-view')).toHaveAttribute('data-state', 'ok', { timeout: 60000 });
  await expect(page.getByTestId('directions-map-walker')).toBeVisible({ timeout: 15000 });
  const z = (await page.getByTestId('directions-touch').boundingBox())!;
  const page0 = await page.evaluate(() => [window.scrollX, window.scrollY, window.visualViewport?.scale ?? 1]);
  const t = await touch(page);
  // A two-finger pinch on the view must not zoom (or scroll) the page.
  await t.send('touchStart', [{ x: z.x + z.width * 0.6, y: z.y + 60, id: 1 }, { x: z.x + z.width * 0.8, y: z.y + 120, id: 2 }]);
  await t.send('touchMove', [{ x: z.x + z.width * 0.5, y: z.y + 30, id: 1 }, { x: z.x + z.width * 0.9, y: z.y + 160, id: 2 }]);
  await t.send('touchEnd', []);
  // The stick pushed all the way walks (4.2 m/s ≈ 15 km/h), part-way is slower, and holding ⏩ runs (7.5 m/s).
  const kmh = () => page.evaluate(() => (window as unknown as { __directionsStats?: { kmh?: number } }).__directionsStats?.kmh ?? 0);
  const s = { x: z.x + z.width * 0.25, y: z.y + z.height * 0.85, id: 3 };
  const b = (await page.getByTestId('directions-boost').boundingBox())!;
  const boost = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 4 };
  await t.send('touchStart', [s]);
  await t.send('touchMove', [{ ...s, y: s.y - 30 }]);
  await expect.poll(kmh, { timeout: 5000, intervals: [100] }).toBeGreaterThan(2);
  expect(await kmh()).toBeLessThan(12);
  await t.send('touchEnd', []);
  await page.getByTestId('directions-reset').click();
  await t.send('touchStart', [s]);
  await t.send('touchMove', [{ ...s, y: s.y - 70 }]);
  await expect.poll(kmh, { timeout: 5000, intervals: [100] }).toBeGreaterThan(12);
  expect(await kmh()).toBeLessThan(18);
  await t.send('touchEnd', []);
  await page.getByTestId('directions-reset').click();
  await t.send('touchStart', [s]);
  await t.send('touchMove', [{ ...s, y: s.y - 70 }]);
  await t.send('touchStart', [{ ...s, y: s.y - 70 }, boost]);
  await expect(page.getByTestId('directions-boost')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(kmh, { timeout: 5000, intervals: [100] }).toBeGreaterThan(22);
  await t.send('touchEnd', []);
  await expect(page.getByTestId('directions-boost')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(kmh, { timeout: 5000 }).toBeLessThan(2);
  // ↺ Back to start: the map's arrow is on 起 again.
  const start = ((await page.getByTestId('directions-map-start').getAttribute('transform')) ?? '').match(/-?[\d.]+/g)!.map(Number);
  await page.getByTestId('directions-reset').click();
  await expect.poll(async () => {
    const p = await mapPos(page);
    return Math.hypot(p[0] - start[0], p[1] - start[1]);
  }).toBeLessThan(1);
  expect(await page.evaluate(() => [window.scrollX, window.scrollY, window.visualViewport?.scale ?? 1])).toEqual(page0);
  await t.detach();
  await page.getByTestId('activity-close').click();
  await expect.poll(async () => (await stats(page)).live).toBe(0);
  await page.context().close();
});

interface CityStats extends Stats { city?: { id: string; people: number; vehicles: number; rides: number; calls: number; triangles: number } }
const cityStats = (p: Page) => p.evaluate(() => (window as unknown as { __directionsStats?: CityStats }).__directionsStats ?? null);

test('the new cities: each starts alone, renders with people, traffic and rides, and is disposed cleanly', async ({ browser, request }) => {
  test.setTimeout(300_000);
  const me = await seed(request, 'cities', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token, { viewport: { width: 1280, height: 800 } });
  await joinCall(page, call.id);
  for (const city of ['riverside', 'hutong', 'nightmarket']) {
    await startDirections(page, city);
    await expect(page.getByTestId('directions')).toHaveAttribute('data-role', 'solo', { timeout: 15000 });
    await expect(page.getByTestId('directions-walk-view')).toHaveAttribute('data-state', 'ok', { timeout: 30000 });
    await expect(page.getByTestId('directions-map')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('directions-map-target')).toBeVisible();
    await expect.poll(async () => (await cityStats(page))?.city?.id, { timeout: 15000 }).toBe(city);
    const s = await cityStats(page);
    expect(s?.city?.people).toBeGreaterThan(5);
    expect(s?.city?.vehicles).toBeGreaterThan(2);
    expect(s?.city?.rides).toBeGreaterThanOrEqual(2);
    // a handful of merged meshes, not thousands of draw calls
    expect(s?.city?.calls).toBeLessThan(60);
    const before = (await stats(page)).frames;
    await expect.poll(async () => (await stats(page)).frames, { timeout: 15000 }).toBeGreaterThan(before + 5);
    // day ↔ night, on this screen only
    const t = page.getByTestId('directions-time');
    const pressed = (await t.getAttribute('aria-pressed')) ?? 'false';
    await t.click();
    await expect(t).toHaveAttribute('aria-pressed', pressed === 'true' ? 'false' : 'true');
    await page.getByTestId('activity-close').click();
    await expect(page.getByTestId('directions')).toHaveCount(0, { timeout: 10000 });
    await expect.poll(async () => (await stats(page)).live).toBe(0);
  }
  const s = await stats(page);
  expect(s.created).toBe(s.disposed);
  await expect(page.getByTestId('call-live')).toBeVisible();
  await page.context().close();
});

test('riding: E gets on the shared bike by the start, it goes faster, the map shows a bike; E again gets off', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const me = await seed(request, 'ride', 'Jerome');
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: me.token, data: {} });
  const page = await openAs(browser, me.token, { viewport: { width: 1280, height: 800 } });
  await joinCall(page, call.id);
  // Riverside's first round starts by the hospital with a yellow share bike right there.
  await startDirections(page, 'riverside');
  const view = page.getByTestId('directions-walk-view');
  await expect(view).toHaveAttribute('data-state', 'ok', { timeout: 30000 });
  await view.click({ position: { x: 300, y: 300 } });
  await expect(page.getByTestId('directions-use')).toHaveAttribute('data-kind', 'ride', { timeout: 10000 });
  const walker = page.getByTestId('directions-map-walker');
  await expect(walker).toHaveAttribute('data-ride', 'walk');
  await page.keyboard.press('e');
  await expect(page.getByTestId('directions-ride')).toHaveAttribute('data-ride', 'bike', { timeout: 5000 });
  await expect(page.getByTestId('directions-use')).toHaveAttribute('data-kind', 'off');
  await expect(walker).toHaveAttribute('data-ride', 'bike', { timeout: 5000 });
  await expect(page.getByTestId('directions-map-ride')).toBeVisible();
  // Pedal east: faster than walking (4.2 m/s ≈ 15 km/h).
  const x0 = Number(await walker.getAttribute('data-x'));
  await page.keyboard.down('w');
  await expect.poll(async () => Number(await page.getByTestId('directions-speed').getAttribute('data-kmh')), { timeout: 5000 }).toBeGreaterThan(18);
  await page.waitForTimeout(500);
  await page.keyboard.up('w');
  await expect.poll(async () => Number(await walker.getAttribute('data-x'))).toBeGreaterThan(x0 + 4);
  // Off again: on foot, the map's arrow too; the bike stays where he left it, so E offers it again.
  await page.keyboard.press('e');
  await expect(page.getByTestId('directions-ride')).toHaveCount(0, { timeout: 5000 });
  await expect(walker).toHaveAttribute('data-ride', 'walk', { timeout: 5000 });
  await expect(page.getByTestId('directions-use')).toHaveAttribute('data-kind', 'ride');
  // Esc frees the mouse (pointer lock), then the tile's ✕ can be clicked.
  await page.evaluate(() => document.exitPointerLock());
  await page.getByTestId('activity-close').click();
  await expect.poll(async () => (await stats(page)).live).toBe(0);
  expect(await page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await page.context().close();
});
