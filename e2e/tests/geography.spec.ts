import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 🗺️ China map (docs/GEOGRAPHY.md), web:
 *   1. Round 1 typed: several names at once fill their regions; a repeat says "already named", a city says where it
 *      is; 💡 Hint highlights the best-known unnamed place with its first character, a second press shows it all with
 *      pinyin; naming it counts "with a hint"; I give up shows the missed on the map + the list; the result reaches
 *      the server (the outbox) and counts on the hub; a missed name / a place on the summary map opens the explorer.
 *   2. Voice: 🎤 → the take is transcribed (mocked: the upload path, Chrome's fake microphone) and checked at once.
 *   3. Round 2: three perfect provinces days (from the server — as if played on the Lab app) open 北京's districts;
 *      the round zooms to 北京 and its districts fill in.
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
  await expect(page.getByTestId('geography-round2')).toContainText('Opens once you can name all the provinces');
  await expect(page.getByTestId('geography-city-round-beijing')).toHaveAttribute('data-status', 'locked');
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
  await page.getByTestId('geography-hint').click();
  await expect(page.getByTestId('geography-hint-chip')).toContainText('上海');
  await expect(page.getByTestId('geography-hint-chip')).toContainText('Shànghǎi');
  await expect(page.getByTestId('geography-hint')).toBeDisabled();
  await box.fill('上海');
  await box.press('Enter');
  await expect(feedback).toContainText('✓ 上海 (with a hint)');
  await expect(page.locator('[data-testid="geography-map"] path[data-region="shanghai"]')).toHaveAttribute('data-mark', 'hinted');

  await page.getByTestId('geography-give-up').click();
  await expect(page.getByTestId('geography-end')).toBeVisible();
  await expect(page.getByTestId('geography-score')).toContainText('5');
  await expect(page.getByTestId('geography-stats')).toContainText('4 unaided');
  await expect(page.getByTestId('geography-stats')).toContainText('1 with a hint');
  await expect(page.getByTestId('geography-stats')).toContainText('29 missed');
  await expect(page.locator('[data-testid="geography-end-map"] path[data-region="xianggang"]')).toHaveAttribute('data-mark', 'missed');
  await expect(page.getByTestId('geography-missed')).toContainText('香港');
  await expect(page.getByTestId('geography-missed')).toContainText('Xiānggǎng');

  // A "To learn" name and any place on the summary map open the explorer on the short name (福建, not 福建省).
  await page.getByTestId('geography-missed-fujian').click();
  const explorer = page.getByTestId('explorer');
  await expect(explorer).toBeVisible();
  await expect(explorer).toContainText('福建');
  await page.getByTestId('explorer-close').click();
  await expect(explorer).toHaveCount(0);
  await page.locator('[data-testid="geography-end-map"] path[data-region="sichuan"]').dispatchEvent('click');
  await expect(explorer).toContainText('四川');
  await page.getByTestId('explorer-close').click();

  // Uploaded by the outbox (after the round, online).
  await expect.poll(async () => (await serverResults(request, token)).length, { timeout: 15000 }).toBe(1);
  const [r] = await serverResults(request, token);
  expect(r).toMatchObject({ kind: 'provinces', scope: 'china', total: 34, hinted: ['shanghai'], gave_up: true, client: 'web' });
  expect((r.unaided as string[]).sort()).toEqual(['beijing', 'guangdong', 'sichuan', 'zhejiang']);

  await page.getByTestId('geography-done').click();
  await expect(page.getByTestId('geography-round1-today')).toContainText('5 / 34');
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

test('Round 2: three perfect days open 北京, zoomed in; its districts fill in', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await signIn(page, request);
  const ids = MAP.regions.map((r) => r.id);
  const t = Date.now() - 6 * 86400_000;
  const results = [1, 2, 3].map((d) => ({
    id: `e2e-provinces-${d}-${Date.now()}`, kind: 'provinces', scope: 'china', study_day: `2026-11-0${d}`,
    started_at: t + d * 86400_000, finished_at: t + d * 86400_000 + 90_000, total: 34,
    unaided: ids, hinted: [], missed: [], bonus: [], hints: 0, gave_up: false, via: 'solo', client: 'lab',
  }));
  const seeded = await request.post(`${API}/api/me/geography/results`, { headers: { Authorization: `Bearer ${token}` }, data: { results } });
  expect(seeded.ok()).toBe(true);

  await page.goto('/practice/geography');
  await expect(page.getByTestId('geography-round1')).toContainText('Mastered');
  await expect(page.getByTestId('geography-city-round-beijing')).toHaveAttribute('data-status', 'open');
  await expect(page.getByTestId('geography-city-round-shanghai')).toHaveAttribute('data-status', 'locked');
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
