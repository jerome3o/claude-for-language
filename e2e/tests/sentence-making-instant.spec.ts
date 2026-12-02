import { test, expect, APIRequestContext, Page, Route } from '@playwright/test';

/**
 * "Make a sentence": instant ✓ first (docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first"). Jev's stand-in
 * (`fakeInstantSignals`) reads a sentence holding every target word as clean + every word correct, so "✓ Looks natural" +
 * Continue show at once while Claude's check is HELD here; Claude's card replaces the line when it lands. Continued
 * first, Claude's late "needs work" puts the exercise in the retry round — or, the run already through, the end waits
 * for the verdict and counts it missed first time. An unsure read with nothing wrong says its soft "might".
 * SENTENCE_INSTANT_SHOTS=<dir> also saves phone-size screenshots there (PR screenshots).
 */
test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined },
});

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SENTENCE_INSTANT_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** Holds every request to `pattern` until `release()`. */
async function hold(page: Page, pattern: string) {
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route(pattern, async (route: Route) => { await held; await route.continue(); });
  return () => release();
}

async function typeInto(page: Page, prefix: string, text: string) {
  const type = page.getByTestId(`${prefix}-type`);
  if (await type.isVisible().catch(() => false)) await type.click();
  await page.getByTestId(`${prefix}-text`).fill(text);
  await page.getByTestId(`${prefix}-submit`).click();
}

const HOPE = {
  type: 'sentence_making',
  words: [{ hanzi: '对', pinyin: 'duì', english: 'towards; about' }, { hanzi: '有希望', pinyin: 'yǒu xīwàng', english: 'to have hope' }],
  task: 'Say what you have (or don’t have) hope for.',
  example: { hanzi: '我对明年的比赛很有希望。', pinyin: 'Wǒ duì míngnián de bǐsài hěn yǒu xīwàng.', english: 'I have high hopes for next year’s match.' },
};
const BENLAI = {
  type: 'sentence_making',
  words: [{ hanzi: '本来', pinyin: 'běnlái', english: 'originally' }, { hanzi: '要', pinyin: 'yào', english: 'going to' }],
  task: 'Say what you were going to do — and what happened instead.',
  example: { hanzi: '我本来要买那件衣服，后来觉得太贵了。', pinyin: 'Wǒ běnlái yào mǎi nà jiàn yīfu, hòulái juéde tài guì le.', english: 'I was going to buy that piece of clothing, but then I thought it was too expensive.' },
};

async function openLesson(page: Page, request: APIRequestContext, tag: string, exercises: unknown[]) {
  const email = `sentence-instant-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Learner' } });
  const title = (exercises[0] as { words: Array<{ hanzi: string }> }).words.map((w) => w.hanzi).join('…');
  const spec = { title: `${title} · structures`, icon: '🌱', sections: [{ exercises }] };
  const created = await api<{ lesson: { id: string } } | { id: string }>(request, '/api/custom-lessons', { method: 'POST', token, data: { spec } });
  const id = 'lesson' in created ? created.lesson.id : created.id;
  await page.goto(`/lessons/${id}/play?from=lessons_page&session_token=${token}`);
}

test('a clean read with every target word right: ✓ Looks natural + Continue at once, Claude\'s card replaces it', async ({ page, request }) => {
  const release = await hold(page, '**/api/lessons/sentence-feedback');
  await openLesson(page, request, 'hope', [HOPE, { type: 'note', title: 'Done', body: 'That was the last one.' }]);
  await expect(page.getByText('what you have (or don’t have) hope for')).toBeVisible({ timeout: 30_000 });
  await typeInto(page, 'lesson-voice', '我对我们的足球队还有希望');

  const ok = page.getByTestId('sentence-instant-ok');
  await expect(ok).toContainText('Looks natural', { timeout: 15_000 });
  await expect(page.getByTestId('sentence-instant-details')).toHaveText('Checking the details…');
  await expect(page.getByTestId('lesson-continue')).toBeEnabled();
  // The self-check doesn't compete with it; Claude's own "checking" line gives way to the quiet one.
  await expect(page.getByTestId('lesson-got-it')).toHaveCount(0);
  await expect(page.getByTestId('lesson-skip-wait')).toHaveCount(0);
  await expect(page.getByTestId('answer-check-checking')).toHaveCount(0);
  await expect(page.getByTestId('sentence-feedback')).toHaveCount(0);
  await shot(page, 'web-01-instant-ok');

  release();
  await expect(page.getByTestId('sentence-feedback')).toHaveAttribute('data-grade', 'right', { timeout: 15_000 });
  await expect(page.getByTestId('sentence-feedback-headline')).toHaveText('Clear and natural use of 对…有希望');
  await expect(ok).toHaveCount(0);
  await shot(page, 'web-02-claude-lands');
  await page.getByTestId('lesson-continue').click();
  await expect(page.getByText('That was the last one.')).toBeVisible();
});

test('continued on the instant ✓, Claude\'s late "needs work" puts the exercise in the retry round', async ({ page, request }) => {
  const release = await hold(page, '**/api/lessons/sentence-feedback');
  await openLesson(page, request, 'overturn', [BENLAI, { type: 'note', title: 'Next', body: 'One more note before the end.' }]);
  await expect(page.getByText('Say what you were going to do')).toBeVisible({ timeout: 30_000 });
  await typeInto(page, 'lesson-voice', '我本来要去健身馆，但是我学中文。');
  await expect(page.getByTestId('sentence-instant-ok')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('lesson-continue').click();
  await expect(page.getByText('One more note before the end.')).toBeVisible();

  // Claude lands after Continue: needs work → owed.
  const landed = page.waitForResponse('**/api/lessons/sentence-feedback');
  release();
  await landed;
  await expect(page.getByTestId('lesson-run-bar')).toBeVisible();
  await page.getByRole('button', { name: /Next|Continue|Got it/ }).first().click();
  await expect(page.getByTestId('lesson-retry-line')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Say what you were going to do')).toBeVisible();
  await shot(page, 'web-03-retry-round');
});

test('the run already through: the end waits for the verdict, then counts it missed first time', async ({ page, request }) => {
  const release = await hold(page, '**/api/lessons/sentence-feedback');
  await openLesson(page, request, 'end', [BENLAI]);
  await expect(page.getByText('Say what you were going to do')).toBeVisible({ timeout: 30_000 });
  await typeInto(page, 'lesson-voice', '我本来要去健身馆，但是我学中文。');
  await expect(page.getByTestId('sentence-instant-ok')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('lesson-continue').click();
  await expect(page.getByTestId('lesson-complete')).toBeVisible();
  await expect(page.getByTestId('lesson-end-waiting')).toHaveText(/Claude is still checking a sentence/);
  await shot(page, 'web-04-end-waiting');
  release();
  await expect(page.getByTestId('lesson-end-waiting')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId('lesson-end-line')).toContainText('Back in a week');
  await expect(page.getByText('0/1 right first time')).toBeVisible();
});

test('an unsure read with nothing wrong says its soft "might" while Claude checks; the self-check waits behind "Don\'t wait"', async ({ page, request }) => {
  const release = await hold(page, '**/api/lessons/sentence-feedback');
  await openLesson(page, request, 'soft', [HOPE]);
  await expect(page.getByText('what you have (or don’t have) hope for')).toBeVisible({ timeout: 30_000 });
  // 其实 → the stand-in's unsure read with P(better) 0.4.
  await typeInto(page, 'lesson-voice', '其实我对我们的足球队还有希望');
  await expect(page.getByTestId('instant-chip-soft')).toHaveText('A teacher might phrase it differently · checking…', { timeout: 15_000 });
  await expect(page.getByTestId('sentence-instant-ok')).toHaveCount(0);
  await expect(page.getByTestId('lesson-got-it')).toHaveCount(0);
  await shot(page, 'web-05-soft-line');
  await page.getByTestId('lesson-skip-wait').click();
  await expect(page.getByTestId('lesson-got-it')).toBeVisible();
  release();
  await expect(page.getByTestId('sentence-feedback')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('instant-chip-soft')).toHaveCount(0);
});
