import { test, expect, APIRequestContext, Page } from '@playwright/test';

/**
 * The self-assessment buttons (shared/lesson/selfAssess.ts): an answer half in English (made up) — "Quite different from the
 * answer", Claude (the stand-in) says wrong. Jerome kept hitting the big ✓ Got it by accident on answers like it. Now only ✗ Missed it is offered (filled), with a quiet "I think I was right"
 * link that asks first. A close answer keeps both, the suggested one filled.
 * SELF_ASSESS_SHOTS=<dir> also saves phone-size screenshots there (PR screenshots).
 */
test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined },
});

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SELF_ASSESS_SHOTS;

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function typeInto(page: Page, prefix: string, text: string) {
  const type = page.getByTestId(`${prefix}-type`);
  if (await type.isVisible().catch(() => false)) await type.click();
  await page.getByTestId(`${prefix}-text`).fill(text);
  await page.getByTestId(`${prefix}-submit`).click();
}

const ROCKETS = {
  type: 'translate',
  english: 'In ten years, robots may be able to cook for us.',
  reference_hanzi: '再过十年，机器人可能就能给我们做饭了。',
  reference_pinyin: 'Zài guò shí nián, jīqìrén kěnéng jiù néng gěi wǒmen zuòfàn le.',
};

async function openLesson(page: Page, request: APIRequestContext) {
  const email = `self-assess-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Learner' } });
  const spec = { title: '机器人 · The future', icon: '🤖', sections: [{ exercises: [ROCKETS, { type: 'note', title: 'Done', body: 'That was the last one.' }] }] };
  const created = await api<{ lesson: { id: string } } | { id: string }>(request, '/api/custom-lessons', { method: 'POST', token, data: { spec } });
  const id = 'lesson' in created ? created.lesson.id : created.id;
  await page.goto(`/lessons/${id}/play?from=lessons_page&session_token=${token}`);
  await expect(page.getByText('robots may be able to cook for us')).toBeVisible({ timeout: 30_000 });
}

test('clearly wrong: only ✗ Missed it (filled) and a quiet "I think I was right" that asks first', async ({ page, request }) => {
  await openLesson(page, request);
  await typeInto(page, 'lesson-voice', '再过十年，robots可能就能cook了。');
  await expect(page.getByTestId('answer-check')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('lesson-got-it')).toHaveCount(0);
  const missed = page.getByTestId('lesson-missed-it');
  await expect(missed).toHaveClass(/primary/);
  await expect(page.getByTestId('lesson-dispute')).toHaveText('I think I was right');
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-01-clearly-wrong.png` });
  await page.getByTestId('lesson-dispute').click();
  await expect(page.getByTestId('lesson-dispute-ask')).toContainText('Count it as right?');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-02-dispute-asks.png` });
  await page.getByTestId('lesson-dispute-yes').click();
  await expect(page.getByText('That was the last one.')).toBeVisible();
});

test('a close answer keeps both buttons, the suggested one filled', async ({ page, request }) => {
  await openLesson(page, request);
  await typeInto(page, 'lesson-voice', '再过十年机器人可能能给我们做饭');
  await expect(page.getByTestId('answer-check')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('lesson-got-it')).toHaveClass(/primary/);
  await expect(page.getByTestId('lesson-missed-it')).not.toHaveClass(/primary/);
  await expect(page.getByTestId('lesson-dispute')).toHaveCount(0);
});
