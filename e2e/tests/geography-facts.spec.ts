import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * 🗺️ China map Round 3 — the basics (docs/GEOGRAPHY.md "Round 3"), web:
 *   1. Learn: a fact said back (Chrome's fake microphone, the transcription mocked: the upload path) is checked like a
 *      spoken answer — a match marks it ✓ Said; the learn session reaches the server.
 *   2. Recall: what he types is checked (the worker's E2E stand-in, no model): ✓ accurate claims tick listed facts off,
 *      a 不是 claim is ✗ with a correction, 3 accurate is reached; the round reaches the server.
 *   3. Offline: the check says it needs a connection and keeps what he wrote.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

async function signIn(page: Page, request: APIRequestContext): Promise<string> {
  const email = `geo-facts-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Learner' } });
  const { session_token } = (await res.json()) as { session_token: string };
  await page.goto(`/?session_token=${session_token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return session_token;
}

async function serverFacts(request: APIRequestContext, token: string) {
  const res = await request.get(`${API}/api/me/geography/results`, { headers: { Authorization: `Bearer ${token}` } });
  return ((await res.json()) as { facts: Array<Record<string, unknown>> }).facts;
}

test('Learn: saying a fact back marks it said; the session reaches the server', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await signIn(page, request);
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: '四川的省会是成都。', language: 'zh', provider: 'test' } }));
  await page.goto('/practice/geography');
  await page.getByTestId('geography-facts-round-sichuan').getByRole('button').click();
  await expect(page.getByTestId('geography-fact-sichuan.capital')).toContainText('Sìchuān de shěnghuì shì Chéngdū.');
  await page.getByTestId('geography-fact-practise-sichuan.capital-mic').click();
  await page.getByTestId('geography-fact-practise-sichuan.capital-mic').click();
  await expect(page.getByTestId('geography-fact-said-sichuan.capital')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('geography-facts-progress')).toContainText('Said back 1 / 10');
  await expect.poll(async () => (await serverFacts(request, token)).length, { timeout: 15000 }).toBe(1);
  expect((await serverFacts(request, token))[0]).toMatchObject({ kind: 'facts_learn', scope: 'sichuan', facts: ['sichuan.capital'], client: 'web' });
});

test('Recall: claims checked, facts ticked off, 3 accurate reached; the round reaches the server', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await signIn(page, request);
  await page.goto('/practice/geography?play=facts:sichuan');
  await page.getByTestId('geography-facts-recall').click();
  const type = page.getByTestId('geography-recall-input-type');
  if (await type.isVisible()) await type.click();
  await page.getByTestId('geography-recall-input-text').fill('四川的省会是成都。川菜很麻辣。四川不是在海边。大熊猫住在四川');
  await page.getByTestId('geography-recall-input-submit').click();
  const claims = page.getByTestId('geography-claims');
  await expect(claims.locator('[data-verdict="accurate"]')).toHaveCount(3, { timeout: 15000 });
  await expect(claims.locator('[data-verdict="inaccurate"]')).toHaveCount(1);
  await expect(claims).toContainText('Ticks off: 四川的省会是成都。');
  await expect(page.getByTestId('geography-recall-score')).toContainText('3 / 3 accurate');
  await expect.poll(async () => (await serverFacts(request, token)).length, { timeout: 15000 }).toBe(1);
  const [r] = await serverFacts(request, token);
  expect(r).toMatchObject({ kind: 'facts_recall', scope: 'sichuan', claims: 4, accurate: 3, inaccurate: 1 });
  expect((r.facts as string[]).sort()).toEqual(['sichuan.capital', 'sichuan.culture', 'sichuan.food'].sort());
  await page.getByTestId('geography-recall-done').click();
  await expect(page.getByTestId('geography-facts-round-sichuan')).toContainText('0/10 said');
});

test('Recall offline: needs a connection, keeps the text', async ({ page, request, context }) => {
  test.setTimeout(120_000);
  await signIn(page, request);
  await page.goto('/practice/geography?play=facts:beijing');
  await page.getByTestId('geography-facts-recall').click();
  const type = page.getByTestId('geography-recall-input-type');
  if (await type.isVisible()) await type.click();
  await page.getByTestId('geography-recall-input-text').fill('北京是中国的首都');
  await context.setOffline(true);
  await page.getByTestId('geography-recall-input-submit').click();
  await expect(page.getByTestId('geography-recall-error')).toContainText('needs a connection');
  await expect(page.getByTestId('geography-recall-input-text')).toHaveValue('北京是中国的首都');
  await context.setOffline(false);
});
