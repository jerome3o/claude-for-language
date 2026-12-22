import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';
import { pickGame } from './fixtures/games-menu';

/**
 * 🗺️ China map in a call (中国地图) — docs/VIDEO_CALLS.md "In-call activities → China map". Two people in one call:
 * the student starts it and picks the provinces; names he types fill in on both screens; the tutor highlights a place (the
 * room picks it at random; ↻ another; a tap) — she sees its name and the clue picker, he sees only the highlighted
 * outline (his socket never receives the name, and his map's DOM carries no id of a place not named yet); the
 * clues she picks show as chips on both screens until it is named; "I give up" shows the missed places to both. Then the
 * major cities (a dot each: his DOM has no id for an unnamed dot, his socket never the hinted city). Then the
 * basics: what he says is checked and shows to both; the tutor marks a claim by hand.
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
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1280, height: 900 } });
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
  const email = `geo-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

async function say(page: Page, testId: string, text: string) {
  const type = page.getByTestId(`${testId}-type`);
  if (await type.isVisible()) await type.click();
  const box = page.getByTestId(`${testId}-text`);
  await box.fill(text);
  await box.press('Enter');
}

test('china map in a call: names fill in for both; the tutor’s hint and clues; the student never gets the name', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const tutor = await seed(request, 'tutor', '王老师');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token);

  // Everything the student's socket receives (the room's messages), to check the hinted name never arrives.
  const studentFrames: string[] = [];
  sp.on('websocket', (ws) => ws.on('framereceived', (f) => { if (typeof f.payload === 'string') studentFrames.push(f.payload); }));

  await joinCall(tp, call.id);
  await joinCall(sp, call.id);

  // The student starts it from the games menu; either may pick the round.
  await sp.getByLabel('More').click();
  await sp.getByTestId('menu-activities').click();
  await pickGame(sp, 'china-map');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'geography', { timeout: 15000 });
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You name the places');
  await expect(tp.getByTestId('activity-role-badge')).toContainText('You guide and give clues');
  await sp.getByTestId('geo-call-pick-provinces').click();

  // Names he types fill in on both maps.
  await expect(sp.getByTestId('geo-call-round')).toBeVisible({ timeout: 10000 });
  await say(sp, 'geo-call-input', '北京 上海');
  for (const p of [tp, sp]) await expect(p.getByTestId('geo-call-count')).toHaveText('2 / 34', { timeout: 10000 });
  await expect(tp.locator('[data-region="beijing"]')).toHaveAttribute('data-mark', 'unaided');
  // The student can't hint.
  await expect(sp.getByTestId('geo-call-hint')).toHaveCount(0);

  // The tutor highlights a place (💡): the ROOM picks one of the five best-known unnamed at random — she sees its name
  // and the picker; he sees the outline only, and nothing in his DOM carries its id (only named places carry one).
  const POOL: Record<string, string> = { 广东: 'guangdong', 香港: 'xianggang', 四川: 'sichuan', 浙江: 'zhejiang', 江苏: 'jiangsu' };
  const secretName = async () => (await tp.getByTestId('geo-call-secret').locator('.gc-secret-name').textContent())?.trim() ?? '';
  /** The ids on the student's page: which elements carry one, and whether a given id is anywhere in the DOM. */
  const studentIds = () => sp.evaluate(() => ({
    tagged: [...document.querySelectorAll('[data-region],[data-city],[data-dot]')].map((e) => e.getAttribute('data-region') ?? e.getAttribute('data-city') ?? e.getAttribute('data-dot')).sort(),
    html: document.documentElement.outerHTML,
  }));
  const framesBefore = studentFrames.length;
  await tp.getByTestId('geo-call-hint').click();
  await expect(tp.getByTestId('geo-call-secret')).toBeVisible({ timeout: 10000 });
  const first = await secretName();
  expect(Object.keys(POOL)).toContain(first);
  await expect(sp.getByTestId('geo-call-map-spot')).toBeVisible({ timeout: 10000 });
  await expect(sp.getByTestId('geo-call-look')).toBeVisible();
  await expect(sp.getByTestId('geo-call-guide')).toHaveCount(0);
  let dom = await studentIds();
  expect(dom.tagged).toEqual(['beijing', 'shanghai']);
  expect(dom.html).not.toContain(POOL[first]);
  // ↻ Another place: a different one (again the room's pick), still nothing on his page names it.
  await tp.getByTestId('geo-call-another').click();
  await expect.poll(secretName, { timeout: 10000 }).not.toBe(first);
  const second = await secretName();
  expect(Object.keys(POOL)).toContain(second);
  await expect(sp.getByTestId('geo-call-map-spot')).toBeVisible();
  dom = await studentIds();
  expect(dom.tagged).toEqual(['beijing', 'shanghai']);
  expect(dom.html).not.toContain(POOL[second]);
  // She taps 广东 on her map (her map keeps the ids; a tap names the place).
  if (second !== '广东') await tp.locator('[data-region="guangdong"]').dispatchEvent('click');
  await expect(tp.getByTestId('geo-call-secret')).toContainText('广东', { timeout: 10000 });
  await expect(tp.getByTestId('geo-call-secret')).toContainText('Guǎngdōng');
  await expect(sp.getByTestId('geo-call-map-spot')).toBeVisible({ timeout: 10000 });
  dom = await studentIds();
  expect(dom.tagged).toEqual(['beijing', 'shanghai']);
  expect(dom.html).not.toContain('guangdong');

  // Clues she picks show on both screens.
  await tp.getByTestId('geo-call-clue-char').click();
  await tp.getByTestId('geo-call-clue-capital').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('geo-call-clues')).toContainText('广＿', { timeout: 10000 });
    await expect(p.getByTestId('geo-call-clues')).toContainText('省会：广州');
  }
  await expect(sp.getByTestId('activity-tile')).not.toContainText('广东');
  await expect(sp.getByTestId('activity-tile')).not.toContainText('粤');
  // His socket never received the name, its pinyin, or a clue not shown.
  // (The round's place list — every province, the map he already has — is the only place a place's id appears; the
  // room's random pick is why it can't tell him which.)
  const sent = studentFrames.slice(framesBefore).join('\n').replace(/"(items|required)":\[[^\]]*\]/g, '');
  expect(sent).toContain('省会：广州');
  for (const secret of ['广东', 'guangdong', 'Guǎngdōng', 'Guangdong', '简称：粤', POOL[first], POOL[second]]) expect(sent).not.toContain(secret);
  // No clue key names the place (a fact is keyed by its place in the picker).
  expect(sent).not.toMatch(/"key":"fact:[a-z]/);

  // He names it: the clues go, it counts "after a hint".
  await say(sp, 'geo-call-input', '广东');
  for (const p of [tp, sp]) await expect(p.getByTestId('geo-call-count')).toHaveText('3 / 34', { timeout: 10000 });
  await expect(sp.getByTestId('geo-call-clues')).toHaveCount(0);
  await expect(tp.locator('[data-region="guangdong"]')).toHaveAttribute('data-mark', 'hinted');

  // I give up: the missed places show on both screens.
  await sp.getByTestId('geo-call-give-up').click();
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('geo-call-end')).toContainText('31 to learn', { timeout: 10000 });
    await expect(p.getByTestId('geo-call-missed-xinjiang')).toBeVisible();
  }

  // The major cities (a national-dots stage): one map, a dot each. The tutor's 💡 rings a dot for him — a point only;
  // his DOM carries the ids of named dots only, and his socket never gets the hinted city's name or id.
  await tp.getByTestId('activity-next').click();
  await expect(sp.getByTestId('geo-call-pick')).toBeVisible({ timeout: 10000 });
  await sp.getByTestId('geo-call-national-scope').selectOption('major');
  await sp.getByTestId('geo-call-pick-national').click();
  await expect(sp.getByTestId('geo-call-round')).toHaveAttribute('data-mode', 'national', { timeout: 10000 });
  await expect(sp.locator('[data-testid="geo-call-map"] circle.geo-city.is-stage')).toHaveCount(19);
  await say(sp, 'geo-call-input', '上海 重庆');
  for (const p of [tp, sp]) await expect(p.getByTestId('geo-call-count')).toHaveText('2 / 19', { timeout: 10000 });
  const dotFrames = studentFrames.length;
  await tp.getByTestId('geo-call-hint').click();
  await expect(tp.getByTestId('geo-call-secret')).toBeVisible({ timeout: 10000 });
  const dotSecret = await secretName();
  const MAJOR: Record<string, string> = { 北京: 'beijing', 深圳: 'guangdong.shenzhen', 广州: 'guangdong.guangzhou', 成都: 'sichuan.chengdu', 杭州: 'zhejiang.hangzhou' };
  expect(Object.keys(MAJOR)).toContain(dotSecret);
  await expect(sp.getByTestId('geo-call-map-spot')).toBeVisible({ timeout: 10000 });
  await expect(sp.getByTestId('geo-call-map-hint-ring')).toBeVisible();
  dom = await studentIds();
  expect(dom.tagged).toEqual(['chongqing', 'shanghai']);
  expect(dom.html).not.toContain(MAJOR[dotSecret]);
  const dotSent = studentFrames.slice(dotFrames).join('\n').replace(/"(items|required)":\[[^\]]*\]/g, '');
  for (const secret of [dotSecret, MAJOR[dotSecret]]) expect(dotSent).not.toContain(secret);
  await sp.getByTestId('geo-call-give-up').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('geo-call-end')).toContainText('17 to learn', { timeout: 10000 });

  // The basics of 四川: what he says is checked and shows to both; the tutor marks a claim by hand.
  await tp.getByTestId('activity-next').click();
  await expect(sp.getByTestId('geo-call-pick')).toBeVisible({ timeout: 10000 });
  await tp.getByTestId('geo-call-fact-scope').selectOption('sichuan');
  await tp.getByTestId('geo-call-pick-facts').click();
  await expect(tp.getByTestId('geo-call-fact-list')).toContainText('四川的省会是成都', { timeout: 10000 });
  await expect(sp.getByTestId('geo-call-fact-list')).toHaveCount(0);
  const type = sp.getByTestId('geo-call-fact-input-type');
  if (await type.isVisible()) await type.click();
  await sp.getByTestId('geo-call-fact-input-text').fill('四川的省会是成都。四川不是在南方');
  await sp.getByTestId('geo-call-fact-input-submit').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('geo-call-claim')).toHaveCount(2, { timeout: 15000 });
  await expect(tp.getByTestId('geo-call-claim').nth(1)).toHaveAttribute('data-verdict', 'inaccurate');
  await tp.getByTestId('geo-call-mark-right-0-1').click();
  await expect(sp.getByTestId('geo-call-claim').nth(1)).toHaveAttribute('data-verdict', 'accurate', { timeout: 10000 });
  await expect(sp.getByTestId('geo-call-claim').nth(1)).toContainText('tutor’s mark');
  await sp.getByTestId('geo-call-facts-done').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('geo-call-end')).toContainText('2 accurate', { timeout: 10000 });

  // The rounds count in his own map progress (played via the call).
  const mine = await api<{ results: { kind: string; via: string }[]; facts: { kind: string; via: string }[] }>(request, '/api/me/geography/results', { token: student.token });
  expect(mine.results.map((r) => r.kind).sort()).toEqual(['national', 'provinces']);
  expect(mine.results.every((r) => r.via === 'call')).toBe(true);
  expect(mine.facts).toEqual([expect.objectContaining({ kind: 'facts_recall', via: 'call' })]);
});
