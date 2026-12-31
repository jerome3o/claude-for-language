import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * 🗺️ China map — the explorable map (docs/GEOGRAPHY.md "Explore"), web, on a phone:
 *   1. Finish a round of the major cities (some alone, one with a hint, one shown in full, the rest missed) → tap a dot:
 *      its card slides up over the lower part of the map, the dot stays in view; another dot changes the card; ‹ ›
 *      and a sideways swipe step through; "More" shows every fact, Back goes back to half and then closes; the empty map
 *      closes it; 广州 / 佛山 / 东莞 / 深圳 can be told apart after a zoom; Done and Again are in reach all along →
 *      "Practise these N" asks for only those, and never reaches the server.
 *   2. 🔎 Explore from the hub: every name, nothing counted, nothing sent; the picture carries its credit.
 *   3. On a wide screen the card stands beside the map.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
/** Where the PR's pictures go (unset = none). */
const SHOTS = process.env.SHOTS_DIR;

test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true });

async function signIn(page: Page, request: APIRequestContext): Promise<string> {
  const email = `geo-explore-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Learner' } });
  const { session_token } = (await res.json()) as { session_token: string };
  await page.goto(`/?session_token=${session_token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return session_token;
}

async function serverResults(request: APIRequestContext, token: string) {
  const res = await request.get(`${API}/api/me/geography/results`, { headers: { Authorization: `Bearer ${token}` } });
  return ((await res.json()) as { results: Array<Record<string, unknown>> }).results;
}

const dot = (page: Page, id: string) => page.locator(`[data-testid="geography-explore-map"] circle[data-city="${id}"]`);
const card = (page: Page) => page.getByTestId('geography-place');

/** The middle of a dot on the screen once the map has stopped gliding. */
async function where(page: Page, id: string): Promise<{ x: number; y: number }> {
  let last = '';
  await expect.poll(async () => {
    const b = await dot(page, id).boundingBox();
    const now = JSON.stringify(b);
    const still = !!b && now === last;
    last = now;
    return still;
  }, { intervals: [120] }).toBe(true);
  const b = JSON.parse(last) as { x: number; y: number; width: number; height: number };
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** A finger on the glass, not an event on the dot: what is hit is the map's own business. */
async function tap(page: Page, id: string, off = { x: 0, y: 0 }) {
  const p = await where(page, id);
  await page.touchscreen.tap(p.x + off.x, p.y + off.y);
}

test('finish a round → tap dots → the card → practise these', async ({ page, request }) => {
  test.setTimeout(150_000);
  const token = await signIn(page, request);
  await page.goto('/practice/geography');
  await page.getByTestId('geography-start-major').click();
  const box = page.getByTestId('geography-input-text');
  const say = async (text: string) => { await box.fill(text); await box.press('Enter'); };
  await say('上海 北京 成都 杭州 重庆 西安 武汉 天津 南京 青岛 宁波 合肥 郑州');
  await expect(page.getByTestId('geography-count')).toContainText('13');
  // 深圳 with a hint; 广州 shown in full, typed in: missed.
  await page.getByTestId('geography-hint').click();
  await expect(page.getByTestId('geography-hint-chip')).toContainText('深＿');
  await say('深圳');
  await page.getByTestId('geography-hint').click();
  await page.getByTestId('geography-hint').click();
  await expect(page.getByTestId('geography-hint-chip')).toContainText('广州');
  await say('广州');
  await expect(page.getByTestId('geography-count')).toContainText('14');
  await page.getByTestId('geography-give-up').click();

  await expect(page.getByTestId('geography-end')).toBeVisible();
  await expect(page.getByTestId('geography-stats')).toContainText('13 unaided');
  await expect(page.getByTestId('geography-stats')).toContainText('1 with a hint');
  await expect(page.getByTestId('geography-stats')).toContainText('5 missed');
  await expect(page.getByTestId('geography-headline')).toContainText('5 to learn');
  await expect(dot(page, 'guangdong.guangzhou')).toHaveAttribute('data-mark', 'missed');
  await expect(dot(page, 'guangdong.shenzhen')).toHaveAttribute('data-mark', 'hinted');
  await expect(page.getByTestId('geography-done')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('geography-again')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('geography-practise')).toBeInViewport({ ratio: 1 });

  // A dot (a finger's width off) → its card; the dot stays above the card.
  await tap(page, 'hubei.wuhan', { x: 9, y: 9 });
  await expect(card(page)).toHaveAttribute('data-place', 'hubei.wuhan');
  await expect(page.getByTestId('geography-place-characters')).toContainText('武汉');
  await expect(card(page)).toContainText('Wǔhàn');
  await expect(page.getByTestId('geography-place-where')).toContainText('Capital of 湖北');
  await expect(page.getByTestId('geography-place-outcome')).toContainText('Named on your own');
  await expect(dot(page, 'hubei.wuhan')).toHaveAttribute('data-selected', 'true');
  const sheet = page.getByTestId('geography-sheet');
  await expect.poll(async () => (await where(page, 'hubei.wuhan')).y < (await sheet.boundingBox())!.y).toBe(true);
  await expect(page.getByTestId('geography-done')).toBeInViewport({ ratio: 1 });

  // Another dot: the card changes in place, without closing.
  await tap(page, 'henan.zhengzhou');
  await expect(card(page)).toHaveAttribute('data-place', 'henan.zhengzhou');
  // ‹ › — the missed first, then the hinted, then the rest, round and round; a sideways swipe is the same.
  await page.getByTestId('geography-place-next').click();
  await expect(card(page)).not.toHaveAttribute('data-place', 'henan.zhengzhou');
  await page.getByTestId('geography-place-prev').click();
  await expect(card(page)).toHaveAttribute('data-place', 'henan.zhengzhou');
  const s = (await sheet.boundingBox())!;
  await page.mouse.move(s.x + 300, s.y + 110);
  await page.mouse.down();
  await page.mouse.move(s.x + 120, s.y + 114, { steps: 6 });
  await page.mouse.up();
  await expect(card(page)).not.toHaveAttribute('data-place', 'henan.zhengzhou');

  // More: every fact, the sheet up; Back: half again; Back: closed.
  await page.getByTestId('geography-place-prev').click();
  await expect(sheet).not.toHaveAttribute('data-full', 'true');
  await page.getByTestId('geography-place-more').click();
  await expect(sheet).toHaveAttribute('data-full', 'true');
  expect(await page.getByTestId('geography-place-facts').locator('li').count()).toBeGreaterThanOrEqual(4);
  // A fact is listened to first: a tap adds the characters, the next the pinyin, then the English; one more hides it.
  const fact = page.getByTestId('geography-place-facts').locator('li').first();
  await expect(fact).toHaveAttribute('data-lines', '0');
  await expect(fact.locator('.gx-fact-zh, .gx-fact-py, .gx-fact-en')).toHaveCount(0);
  await page.evaluate(() => getSelection()?.removeAllRanges());
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/01-listen-first.png` });
  for (const n of [1, 2, 3]) {
    await fact.locator('.gx-fact').click();
    await expect(fact).toHaveAttribute('data-lines', String(n));
    await expect(fact.locator('.gx-fact-zh, .gx-fact-py, .gx-fact-en')).toHaveCount(n);
  }
  const second = page.getByTestId('geography-place-facts').locator('li').nth(1);
  await second.locator('.gx-fact').click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/02-revealed.png` });
  await fact.locator('.gx-fact').click();
  await expect(fact).toHaveAttribute('data-lines', '0');
  await page.getByTestId('geography-facts-all').click();
  await expect(page.getByTestId('geography-place-facts').locator('li:not([data-lines="3"])')).toHaveCount(0);
  await page.getByTestId('geography-facts-all').click();
  await expect(page.getByTestId('geography-place-facts').locator('li:not([data-lines="0"])')).toHaveCount(0);
  await page.goBack();
  await expect(sheet).not.toHaveAttribute('data-full', 'true');
  await expect(card(page)).toBeVisible();
  await page.goBack();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId('geography-end')).toBeVisible();

  // The Pearl River's four overlap on the whole map: opening one zooms in until each can be tapped.
  await page.getByTestId('geography-missed-guangdong.guangzhou').click();
  await expect(page.getByTestId('geography-place-outcome')).toContainText('the hint showed the whole name');
  await tap(page, 'guangdong.foshan');
  await expect(card(page)).toHaveAttribute('data-place', 'guangdong.foshan');
  await tap(page, 'guangdong.dongguan');
  await expect(card(page)).toHaveAttribute('data-place', 'guangdong.dongguan');
  // The empty map (beside the zoom buttons' far side) closes the card.
  const map = (await page.getByTestId('geography-explore-map').boundingBox())!;
  await page.touchscreen.tap(map.x + map.width - 12, map.y + 12);
  await expect(card(page)).toHaveCount(0);

  // The round itself was kept: the shown one among the missed.
  await expect.poll(async () => (await serverResults(request, token)).length, { timeout: 15000 }).toBe(1);
  const [r] = await serverResults(request, token);
  expect(r).toMatchObject({ kind: 'national', scope: 'major', total: 19, hinted: ['guangdong.shenzhen'] });
  expect(r.missed as string[]).toContain('guangdong.guangzhou');

  // Practise these: the five missed and the hinted one, on the same map.
  await expect(page.getByTestId('geography-practise')).toContainText('Practise these 6');
  await page.getByTestId('geography-practise').click();
  await expect(page.getByText('Just the 6 you needed help with')).toBeVisible();
  await expect(page.getByTestId('geography-count')).toContainText('/ 6');
  await say('北京');
  await expect(page.getByTestId('geography-feedback')).toContainText('北京 — not one of these 6');
  await say('广州 深圳 佛山 东莞 苏州 长沙');
  await expect(page.getByTestId('geography-end')).toBeVisible();
  await expect(page.getByTestId('geography-headline')).toContainText('Got them all');
  await expect(page.getByTestId('geography-practice-note')).toContainText('doesn’t change your perfect days');
  // Never for or against a perfect day: nothing more reached the server, and the hub is as it was.
  await page.getByTestId('geography-done').click();
  await expect(page.getByTestId('geography-status-major')).toContainText('0 of 5 perfect days');
  await page.reload();
  await expect(page.getByTestId('geography-status-major')).toContainText('0 of 5 perfect days');
  expect(await serverResults(request, token)).toHaveLength(1);
});

test('🔎 Explore from the hub: every name, a picture with its credit, nothing counted', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await signIn(page, request);
  await page.goto('/practice/geography');
  await page.getByTestId('geography-explore-major').click();
  await expect(page.locator('[data-testid="geography-explore-map"] circle[data-city]')).toHaveCount(19);
  await expect(page.getByTestId('geography-places')).toContainText('佛山');
  // Tap, then press and slide, as in Google Maps: down zooms in, up zooms out, and no card is left open — on a dot too.
  const zoomed = async () => Number(await page.getByTestId('geography-explore-map').getAttribute('data-zoom'));
  const slide = async (id: string, dy: number) => {
    const p = await where(page, id);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.up();
    await page.mouse.down();
    await page.mouse.move(p.x, p.y + Math.sign(dy) * 9);
    await page.mouse.move(p.x, p.y + dy, { steps: 6 });
    await page.mouse.up();
  };
  await slide('sichuan.chengdu', 110);
  await expect.poll(zoomed).toBeGreaterThan(1.8);
  expect(await zoomed()).toBeLessThan(2.3);
  await expect(card(page)).toHaveCount(0);
  await slide('sichuan.chengdu', -70);
  await expect.poll(zoomed).toBeLessThan(1.5);
  await expect(card(page)).toHaveCount(0);
  await page.getByTestId('geography-zoom-reset').click();
  await expect.poll(zoomed).toBe(1);
  await page.waitForTimeout(400); // not the second tap of another double
  await tap(page, 'sichuan.chengdu');
  await expect(card(page)).toHaveAttribute('data-place', 'sichuan.chengdu');
  await expect(page.getByTestId('geography-place-outcome')).toHaveCount(0);
  const picture = page.getByTestId('geography-photo').locator('img');
  await expect.poll(() => picture.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(600);
  await expect(page.getByTestId('geography-photo-credit')).toContainText(/Photo: .+(CC|Public domain)/);
  // Its characters are one tap away.
  await page.getByTestId('geography-place-characters').click();
  await expect(page.getByTestId('explorer')).toContainText('成都');
  await page.getByTestId('explorer-close').click();
  await expect(card(page)).toBeVisible();
  await page.getByTestId('geography-zoom-in').click();
  await expect.poll(async () => Number(await page.getByTestId('geography-explore-map').getAttribute('data-zoom'))).toBeGreaterThan(1.5);
  await page.getByTestId('geography-done').click();

  // A province's cities, from the tiles.
  await page.getByTestId('geography-tile-explore').click();
  await page.getByTestId('geography-city-round-sichuan').getByRole('button').click();
  await expect(page.getByTestId('geography-places')).toContainText('绵阳');
  await page.getByTestId('geography-done').click();
  await expect(page.getByTestId('geography-stage-major')).toHaveAttribute('data-state', 'new');
  expect(await serverResults(request, token)).toEqual([]);

  // Every picture is credited on the licences page.
  await page.goto('/about/licences');
  await expect(page.getByTestId('licences-photos').locator('li').filter({ hasText: '成都' })).toContainText(/CC|Public domain/);
});

test('a picture that will not load leaves the card with its words', async ({ page, request }) => {
  await signIn(page, request);
  await page.route('**/geography/photos/**', (route) => route.abort());
  await page.goto('/practice/geography?explore=major');
  await page.getByTestId('geography-place-shaanxi.xian').click();
  await page.getByTestId('geography-place-facts').locator('.gx-fact').first().click();
  await expect(page.getByTestId('geography-place-facts')).toContainText('西安');
  await expect(page.getByTestId('geography-photo')).toHaveCount(0);
});

test.describe('unfolded / desktop', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: false });
  test('the card stands beside the map', async ({ page, request }) => {
    await signIn(page, request);
    await page.goto('/practice/geography?explore=major');
    await page.getByTestId('geography-place-jiangsu.suzhou').click();
    await expect(card(page)).toBeVisible();
    const at = await where(page, 'jiangsu.suzhou');
    const sheet = (await page.getByTestId('geography-sheet').boundingBox())!;
    expect(at.x).toBeGreaterThan(sheet.x + sheet.width);
    await page.keyboard.press('ArrowRight');
    await expect(card(page)).not.toHaveAttribute('data-place', 'jiangsu.suzhou');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
  });
});
