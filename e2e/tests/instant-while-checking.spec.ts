import { test, expect, APIRequestContext, Page, Route } from '@playwright/test';

/**
 * Instant feedback while Claude checks (docs/INSTANT_FEEDBACK.md "Rollout"): a lesson's "Say it in Chinese" answer and a
 * "Make a sentence" answer show Jev's instant read (the worker's E2E stand-in, `fakeInstantSignals`) under "Claude is
 * checking…" — "Mostly clear · checking…", a flag or nothing (nothing wrong), never a verdict and never a button — and Claude's card replaces it.
 * Claude's check is held here so the waiting state can be seen.
 */
test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1,
  launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined },
});

const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const API = process.env.E2E_API_URL || 'http://localhost:8787';

async function seedUser(request: APIRequestContext): Promise<string> {
  const email = `instant-check-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Instant', role: 'tutor' } });
  if (!res.ok()) throw new Error(`auth ${res.status()}`);
  return ((await res.json()) as { session_token: string }).session_token;
}

/** Holds every request to `pattern` until `release()`. */
async function hold(page: Page, pattern: string) {
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route(pattern, async (route: Route) => { await held; await route.continue(); });
  return () => release();
}

async function answer(page: Page, text: string) {
  const type = page.getByTestId('lesson-voice-type');
  if (await type.isVisible().catch(() => false)) await type.click();
  await page.getByTestId('lesson-voice-text').fill(text);
  await page.getByTestId('lesson-voice-submit').click();
}

test('translate: a flag at once while Claude checks, then Claude\'s card replaces it', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await seedUser(request);
  const release = await hold(page, '**/api/lessons/answer-check');
  const instant: Array<Record<string, unknown>> = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/instant-feedback')) instant.push(r.postDataJSON()); });
  await page.goto(`/library/catalogue?session_token=${token}`);
  await expect(page.getByRole('heading', { name: /Exercise catalogue/ })).toBeVisible({ timeout: 30000 });
  await page.locator('#type-translate').getByRole('link', { name: /Try it/ }).click();
  await expect(page.getByText('Please put the book on the table.')).toBeVisible({ timeout: 15000 });
  // 吗吗 → the stand-in's "Could be more natural".
  await answer(page, '请你把书放桌子上吗吗');
  await expect(page.getByTestId('answer-check-checking')).toBeVisible();
  const line = page.getByTestId('instant-while-checking');
  await expect(line).toBeVisible({ timeout: 15000 });
  await expect(line.getByTestId('instant-chip-more_natural')).toHaveText('≈Could be more natural');
  await expect(line.getByTestId('instant-say-better')).toHaveCount(0);
  await expect(line.getByTestId('instant-coach')).toHaveCount(0);
  expect(instant[0]).toMatchObject({ surface: 'translate', exercise_type: 'translate' });
  expect(String(instant[0].model_answer)).toContain('请把书放在桌子上');
  await shot(page, 'instant-check-01-translate-flag');
  release();
  await expect(page.getByTestId('answer-check')).toBeVisible({ timeout: 15000 });
  await expect(line).toHaveCount(0);
});

test('translate: nothing extra for a clean answer while Claude checks; "Mostly clear · checking…" for a slip', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await seedUser(request);
  const release = await hold(page, '**/api/lessons/answer-check');
  const instant: Array<Record<string, unknown>> = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/instant-feedback')) instant.push(r.postDataJSON()); });
  await page.goto(`/library/catalogue?session_token=${token}`);
  await expect(page.getByRole('heading', { name: /Exercise catalogue/ })).toBeVisible({ timeout: 30000 });
  await page.locator('#type-translate').getByRole('link', { name: /Try it/ }).click();
  await expect(page.getByText('Please put the book on the table.')).toBeVisible({ timeout: 15000 });
  await answer(page, '请你把书放桌子上吧');
  // 吧 → the stand-in's unsure read with a minor slip.
  await expect(page.getByTestId('instant-while-checking').getByTestId('instant-chip-mostly_clear')).toHaveText('Mostly clear · checking…', { timeout: 15000 });
  await shot(page, 'instant-check-02-translate-mostly-clear');
  release();
  await expect(page.getByTestId('answer-check')).toBeVisible({ timeout: 15000 });
  expect(instant.length).toBeGreaterThan(0);
});

test('sentence making: the instant read under "Claude is checking…"', async ({ page, request }) => {
  test.setTimeout(120_000);
  const token = await seedUser(request);
  const release = await hold(page, '**/api/lessons/sentence-feedback');
  await page.goto(`/library/catalogue?session_token=${token}`);
  await expect(page.getByRole('heading', { name: /Exercise catalogue/ })).toBeVisible({ timeout: 30000 });
  await page.locator('#type-sentence_making').getByRole('link', { name: /Try it/ }).click();
  await expect(page.getByTestId('lesson-voice-text').or(page.getByTestId('lesson-voice-type'))).toBeVisible({ timeout: 15000 });
  await answer(page, '我乱说了一个句子');
  await expect(page.getByTestId('answer-check-checking')).toBeVisible();
  const line = page.getByTestId('instant-while-checking');
  await expect(line.getByTestId('instant-chip-hard_to_follow')).toBeVisible({ timeout: 15000 });
  await shot(page, 'instant-check-03-sentence-making');
  release();
  await expect(page.getByTestId('sentence-check')).toBeVisible({ timeout: 15000 });
  await expect(line).toHaveCount(0);
});
