import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what this test is about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
// The Pixel Fold, folded.
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/**
 * Fresh words wait (shared/decks/fresh-cards.ts; docs/STUDY_SESSION.md "Fresh words wait"). Jerome, Nov 2026: "When
 * I add a new card during a study session, or click ⚡ Study today … it usually comes up as the VERY NEXT card … I
 * just looked at it, so I get it straight away." So: during a session, a word bumped from the explorer (the card's
 * sentence → "What's going on here?" → the word → ⚡ Study it today) is NOT the next card; once 8 other cards have
 * been rated it comes.
 *
 * Once it may come, the session's ⚡ mix still draws (at least half the picks): the page's Math.random is replaced by
 * a generator that never reaches 0.5, so the first draw after the gap picks it and "after 8 reviews" is exact. (Not 0
 * every time: ids made with Math.random must stay distinct.)
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

async function api<T = unknown>(
  request: APIRequestContext,
  path: string,
  opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {},
): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** Active ⚡ bumps on this device. */
async function bumpsOnDevice(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('ChineseLearningDB');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db.transaction(['studyBumps'], 'readonly').objectStore('studyBumps').getAll();
          req.onsuccess = () => {
            resolve((req.result as Array<{ pending?: string | null }>).filter((b) => b.pending !== 'clear').length);
            db.close();
          };
          req.onerror = () => reject(req.error);
        };
      }),
  );
}

const CLUE = '老师喜欢在课上和学生互动。';
const FILLERS: Array<[string, string, string]> = [
  ['老师', 'lǎoshī', 'teacher'],
  ['学生', 'xuésheng', 'student'],
  ['朋友', 'péngyou', 'friend'],
  ['学校', 'xuéxiào', 'school'],
  ['医生', 'yīshēng', 'doctor'],
  ['电脑', 'diànnǎo', 'computer'],
  ['手机', 'shǒujī', 'mobile phone'],
  ['苹果', 'píngguǒ', 'apple'],
  ['米饭', 'mǐfàn', 'cooked rice'],
  ['中国', 'Zhōngguó', 'China'],
];

const REVEAL = /Skip recording|Show answer|Check Answer/i;

/** Turn the card on screen over (a read card: Skip recording) and read its word. */
async function revealWord(page: Page): Promise<string> {
  await page.getByRole('button', { name: REVEAL }).first().click();
  const hanzi = page.locator('.hanzi-large').first();
  await expect(hanzi).toBeVisible({ timeout: 15000 });
  return ((await hanzi.textContent()) ?? '').trim();
}

test('⚡ during a session: the word is not the next card — it comes after 8 other cards', async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    let seed = 20261129;
    Math.random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return (seed / 2147483648) * 0.45;
    };
  });
  const email = `fresh-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  await api(request, '/api/profile/study-budget', { method: 'PUT', token, data: { new_cards_per_day: FILLERS.length, secondary_cards_per_day: 0 } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Classroom' } });
  // A new deck takes 3 of the budget a day (its cap): let this one give all ten.
  await api(request, `/api/decks/${deck.id}/settings`, { method: 'PUT', token, data: { new_cards_per_day: FILLERS.length, secondary_cards_per_day: 0 } });
  for (const [hanzi, pinyin, english] of FILLERS) {
    await api(request, `/api/decks/${deck.id}/notes`, {
      method: 'POST', token, data: {
        hanzi, pinyin, english,
        sentence_clue: CLUE,
        sentence_clue_pinyin: 'Lǎoshī xǐhuan zài kè shang hé xuésheng hùdòng.',
        sentence_clue_translation: 'The teacher likes to interact with the students in class.',
      },
    });
  }
  // The word he will bump: in a deck that gives no new cards a day (0 + 0), so only ⚡ brings it in.
  const later = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Later' } });
  await api(request, `/api/decks/${later.id}/settings`, { method: 'PUT', token, data: { new_cards_per_day: 0, secondary_cards_per_day: 0 } });
  await api(request, `/api/decks/${later.id}/notes`, { method: 'POST', token, data: { hanzi: '喜欢', pinyin: 'xǐhuan', english: 'to like' } });

  // The breakdown (Haiku on the real server): mocked.
  const breakdown = async (route: import('@playwright/test').Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        explanation: {
          words: [
            { hanzi: '老师', pinyin: 'lǎoshī', gloss: 'teacher' },
            { hanzi: '喜欢', pinyin: 'xǐhuan', gloss: 'to like' },
            { hanzi: '互动', pinyin: 'hùdòng', gloss: 'to interact' },
          ],
          construction: '喜欢 + a whole activity: 在课上和学生互动.',
          translation: 'The teacher likes to interact with the students in class.',
        },
      }),
    });
  };
  await page.route('**/api/sentences/*/explain', breakdown);
  await page.route('**/api/sentences/explain-text', breakdown);

  await page.goto(`/decks?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await expect(page.getByText('Classroom')).toBeVisible({ timeout: 30000 });
  await page.goto('/study?autostart=true');

  await expect(page.getByRole('button', { name: REVEAL }).first()).toBeVisible({ timeout: 30000 });
  const onScreen = await revealWord(page);
  expect(FILLERS.map((f) => f[0])).toContain(onScreen);

  // The card's sentence → "What's going on here?" → 喜欢 → the explorer → ⚡ Study it today.
  const explain = page.getByRole('button', { name: /going on here/ });
  for (let i = 0; i < 4 && !(await explain.isVisible().catch(() => false)); i++) {
    await page.locator('.sentence-set-hidden, .sentence-set-reveal').first().click();
    await page.waitForTimeout(150);
  }
  await expect(explain).toBeVisible();
  await explain.click();
  const breakdownView = page.getByTestId('sentence-word-breakdown');
  await expect(breakdownView).toBeVisible();
  await breakdownView.getByRole('button', { name: 'Explore 喜欢' }).click();
  const wordView = page.getByRole('dialog', { name: 'The word 喜欢' });
  await expect(wordView).toBeVisible();
  await wordView.getByRole('button', { name: /⚡ Study it today/ }).first().click();
  await expect.poll(() => bumpsOnDevice(page), { timeout: 15000 }).toBe(1);
  await page.getByTestId('explorer-close').click();
  await expect(page.getByTestId('explorer')).toHaveCount(0);
  // The card on screen stays.
  await expect(page.locator('.hanzi-large').first()).toHaveText(onScreen);
  await page.waitForTimeout(500);

  // Rate it and 7 more: none of the next cards is 喜欢…
  const seen: string[] = [];
  for (let i = 0; i < 8; i++) {
    // Easy (a new card leaves today's queue) — once the buttons are live again (disabled while a rating is saved).
    const easy = page.getByRole('button', { name: /^Easy/ }).first();
    await expect(easy).toBeEnabled({ timeout: 15000 });
    await easy.click();
    await expect(page.getByRole('button', { name: REVEAL }).first()).toBeVisible({ timeout: 15000 });
    seen.push(await revealWord(page));
  }
  // …until 8 other cards have been rated: the 9th card is the word (reviews are still left).
  expect(seen.slice(0, 7)).not.toContain('喜欢');
  expect(seen[7]).toBe('喜欢');
  expect(new Set(seen.slice(0, 7)).size).toBe(7);
});
