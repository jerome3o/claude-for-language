import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 🗺️ China map (docs/GEOGRAPHY.md), web:
 *   1. Round 1 typed: several names at once fill their regions; a repeat says "already named", a city says where it
 *      is; 💡 Hint highlights the best-known unnamed place with its first character — named then, it counts "with a
 *      hint"; a second press shows it all with pinyin: it counts as missed, typed or not; I give up shows the missed on
 *      the map + the list; the result reaches the server (the outbox) and counts on the hub; a missed name opens its
 *      card, the card's 汉字 the explorer (the explorable map itself: geography-explore.spec.ts).
 *   2. Voice: 🎤 → the take is transcribed (mocked: the upload path, Chrome's fake microphone) and checked at once.
 *   3. Nothing is locked: with five perfect provinces days from the server (as if played on the Lab app) the provinces
 *      are "✓ Known · review in N days" and Today suggests the major cities; 北京's districts open from the grid without
 *      any unlock (zoomed in; its districts fill in).
 *   4. The major cities: one national map with a dot per city; a municipality by its city name; a city of another stage
 *      says which; 💡 rings a dot; give up → the missed dots; the round reaches the server.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const MAP = JSON.parse(readFileSync(join(__dirname, '../../shared/data/geography/china-map.json'), 'utf8')) as {
  regions: Array<{ id: string; hanzi: string; cities: Array<{ id: string; hanzi: string; bonus?: boolean }> }>;
};

test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

async function signIn(page: Page, request: APIRequestContext): Promise<string> {
  const email = `geography-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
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

test('Round 1: type names, hints, give up — missed on the map, the result on the server', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await signIn(page, request);
  await page.goto('/practice/geography');
  // Nothing is locked: every stage is open; Today suggests the provinces.
  await expect(page.getByTestId('geography-stage-provinces')).toHaveAttribute('data-state', 'new');
  await expect(page.getByTestId('geography-stage-major')).toHaveAttribute('data-state', 'new');
  await expect(page.getByTestId('geography-city-round-beijing')).toHaveAttribute('data-state', 'new');
  await expect(page.getByTestId('geography-page')).not.toContainText('🔒');
  await expect(page.getByTestId('geography-today')).toContainText('Provinces');
  await page.getByTestId('geography-start-provinces').click();

  const box = page.getByTestId('geography-input-text');
  await box.fill('广东省、四川 北京市浙江 成都');
  await box.press('Enter');
  await expect(page.getByTestId('geography-count')).toContainText('4');
  for (const id of ['guangdong', 'sichuan', 'beijing', 'zhejiang']) {
    await expect(page.locator(`[data-testid="geography-map"] path[data-region="${id}"]`)).toHaveAttribute('data-mark', 'unaided');
  }
  const feedback = page.getByTestId('geography-feedback');
  await expect(feedback).toContainText('✓ 广东 · 四川 · 北京 · 浙江');
  await expect(feedback).toContainText('成都 is a city in 四川');

  await box.fill('四川');
  await box.press('Enter');
  await expect(feedback).toContainText('四川 — already named');

  // 💡 the best-known unnamed place: 上海.
  await page.getByTestId('geography-hint').click();
  await expect(page.getByTestId('geography-hint-chip')).toContainText('上＿');
  await expect(page.locator('[data-testid="geography-map"] path[data-region="shanghai"]')).toHaveAttribute('data-hint', 'true');
  // The next press shows the whole name; the button says so.
  await expect(page.getByTestId('geography-hint')).toContainText('Show the name');
  await page.getByTestId('geography-hint').click();
  await expect(page.getByTestId('geography-hint-chip')).toContainText('上海');
  await expect(page.getByTestId('geography-hint-chip')).toContainText('Shànghǎi');
  await expect(page.getByTestId('geography-reveal-note')).toContainText('counts as missed');
  await expect(page.getByTestId('geography-hint')).toBeDisabled();
  await box.fill('上海');
  await box.press('Enter');
  await expect(feedback).toContainText('上海 — filled in, counts as missed');
  await expect(page.locator('[data-testid="geography-map"] path[data-region="shanghai"]')).toHaveAttribute('data-mark', 'missed');
  await expect(page.getByTestId('geography-count')).toContainText('4');
  await expect(page.getByTestId('geography-count-missed')).toContainText('1 missed');
  // Its first character only (香＿): with a hint.
  await page.getByTestId('geography-hint').click();
  await expect(page.getByTestId('geography-hint-chip')).toContainText('香＿');
  await box.fill('香港');
  await box.press('Enter');
  await expect(feedback).toContainText('✓ 香港 (with a hint)');
  await expect(page.locator('[data-testid="geography-map"] path[data-region="xianggang"]')).toHaveAttribute('data-mark', 'hinted');

  await page.getByTestId('geography-give-up').click();
  await expect(page.getByTestId('geography-end')).toBeVisible();
  await expect(page.getByTestId('geography-score')).toContainText('5');
  await expect(page.getByTestId('geography-stats')).toContainText('4 unaided');
  await expect(page.getByTestId('geography-stats')).toContainText('1 with a hint');
  await expect(page.getByTestId('geography-stats')).toContainText('29 missed');
  await expect(page.locator('[data-testid="geography-explore-map"] path[data-region="shanghai"]')).toHaveAttribute('data-mark', 'missed');
  await expect(page.locator('[data-testid="geography-explore-map"] path[data-region="fujian"]')).toHaveAttribute('data-mark', 'missed');
  await expect(page.getByTestId('geography-missed')).toContainText('上海');
  await expect(page.getByTestId('geography-missed')).toContainText('Shànghǎi');
  await expect(page.getByTestId('geography-hinted')).toContainText('香港');

  // A "To learn" name opens its card, and the card's 汉字 the word explorer on the short name (福建, not 福建省).
  await page.getByTestId('geography-missed-fujian').click();
  await expect(page.getByTestId('geography-place')).toHaveAttribute('data-place', 'fujian');
  await page.getByTestId('geography-place-characters').click();
  const explorer = page.getByTestId('explorer');
  await expect(explorer).toBeVisible();
  await expect(explorer).toContainText('福建');
  await page.getByTestId('explorer-close').click();
  await expect(explorer).toHaveCount(0);
  await page.getByTestId('geography-place-close').click();

  // Uploaded by the outbox (after the round, online).
  await expect.poll(async () => (await serverResults(request, token)).length, { timeout: 15000 }).toBe(1);
  const [r] = await serverResults(request, token);
  expect(r).toMatchObject({ kind: 'provinces', scope: 'china', total: 34, hinted: ['xianggang'], gave_up: true, client: 'web' });
  expect((r.unaided as string[]).sort()).toEqual(['beijing', 'guangdong', 'sichuan', 'zhejiang']);
  expect(r.missed as string[]).toHaveLength(29);
  expect(r.missed as string[]).toContain('shanghai');

  await expect(page.getByTestId('geography-mastery')).toContainText('0 of 5 perfect days');
  await page.getByTestId('geography-done').click();
  await expect(page.getByTestId('geography-status-provinces')).toContainText('0 of 5 perfect days');
});

test('voice: a spoken take is transcribed and checked at once', async ({ page, request }) => {
  test.setTimeout(120_000);
  await signIn(page, request);
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: '湖南，湖北，河南。', language: 'zh', provider: 'test' } }));
  await page.goto('/practice/geography?play=provinces');
  await page.getByTestId('geography-input-mic').click();
  await page.getByTestId('geography-input-stop').click();
  await expect(page.getByTestId('geography-count')).toContainText('3', { timeout: 15000 });
  await expect(page.getByTestId('geography-feedback')).toContainText('✓ 湖南 · 湖北 · 河南');
});

test('nothing is locked: five perfect days make the provinces known; 北京 opens from the grid', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await signIn(page, request);
  const ids = MAP.regions.map((r) => r.id);
  const t = Date.now() - 6 * 86400_000;
  // Five perfect days ending yesterday (their study days in the past, relative to today).
  const day = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
  const results = [6, 5, 4, 3, 2].map((d) => ({
    id: `e2e-provinces-${d}-${Date.now()}`, kind: 'provinces', scope: 'china', study_day: day(d),
    started_at: t + (6 - d) * 3600_000, finished_at: t + (6 - d) * 3600_000 + 90_000, total: 34,
    unaided: ids, hinted: [], missed: [], bonus: [], hints: 0, gave_up: false, via: 'solo', client: 'lab',
  }));
  const seeded = await request.post(`${API}/api/me/geography/results`, { headers: { Authorization: `Bearer ${token}` }, data: { results } });
  expect(seeded.ok()).toBe(true);

  await page.goto('/practice/geography');
  await expect(page.getByTestId('geography-stage-provinces')).toHaveAttribute('data-state', 'known');
  await expect(page.getByTestId('geography-status-provinces')).toContainText(/✓ Known · review in \d+ days/);
  await expect(page.getByTestId('geography-today')).toContainText('Major cities');
  await expect(page.getByTestId('geography-city-round-shanghai')).toHaveAttribute('data-state', 'new');
  await page.getByTestId('geography-city-round-beijing').getByRole('button').click();

  await expect(page.getByRole('heading', { name: /北京 · districts/ })).toBeVisible();
  const bj = MAP.regions.find((r) => r.id === 'beijing')!;
  await expect(page.locator('[data-testid="geography-map"] circle[data-city]')).toHaveCount(bj.cities.length);
  const box = page.getByTestId('geography-input-text');
  await box.fill('朝阳区 海淀 东城 西城 天津');
  await box.press('Enter');
  await expect(page.getByTestId('geography-count')).toContainText('4');
  await expect(page.locator('[data-testid="geography-map"] circle[data-city="beijing.haidian"]')).toHaveAttribute('data-mark', 'unaided');
  await expect(page.getByTestId('geography-feedback')).toContainText('天津 is a province');
});

test('the major cities: one national map, a dot per city; pointers to the other stages; the result on the server', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await signIn(page, request);
  await page.goto('/practice/geography');
  await page.getByTestId('geography-start-major').click();
  await expect(page.getByRole('heading', { name: 'Major cities' })).toBeVisible();
  const dots = page.locator('[data-testid="geography-map"] circle.geo-city.is-stage');
  await expect(dots).toHaveCount(19);
  const box = page.getByTestId('geography-input-text');
  await box.fill('重庆 上海市 北京 洛阳 四川');
  await box.press('Enter');
  await expect(page.getByTestId('geography-count')).toContainText('3');
  await expect(page.locator('[data-testid="geography-map"] circle[data-city="chongqing"]')).toHaveAttribute('data-mark', 'unaided');
  // The province outlines are only the background in a dots round.
  await expect(page.locator('[data-testid="geography-map"] path[data-region]')).toHaveCount(0);
  const feedback = page.getByTestId('geography-feedback');
  await expect(feedback).toContainText('✓ 重庆 · 上海 · 北京');
  await expect(feedback).toContainText('洛阳 (河南) is one of the northern second-tier cities — not one of the major cities');
  await expect(feedback).toContainText('四川 is a province — name the major cities');
  // 💡 rings the best-known unnamed dot: 深圳.
  await page.getByTestId('geography-hint').click();
  await expect(page.getByTestId('geography-hint-chip')).toContainText('深＿');
  await expect(page.getByTestId('geography-map-hint-ring')).toBeVisible();
  await page.getByTestId('geography-give-up').click();
  await expect(page.getByTestId('geography-end')).toBeVisible();
  await expect(page.locator('[data-testid="geography-explore-map"] circle[data-city="hubei.wuhan"]')).toHaveAttribute('data-mark', 'missed');
  await expect(page.getByTestId('geography-missed')).toContainText('武汉');
  await expect.poll(async () => (await serverResults(request, token)).length, { timeout: 15000 }).toBe(1);
  const [r] = await serverResults(request, token);
  expect(r).toMatchObject({ kind: 'national', scope: 'major', total: 19, unaided: ['chongqing', 'shanghai', 'beijing'], hinted: [], hints: 1, gave_up: true, client: 'web' });
  expect(r.missed as string[]).toHaveLength(16);
  expect(r.missed as string[]).toContain('guangdong.shenzhen');
});
