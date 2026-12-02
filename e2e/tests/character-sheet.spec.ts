import { test, expect, APIRequestContext } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what these tests are about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));

/**
 * The character sheet (docs/STUDY_SESSION.md "Character sheet"): tap a character on the card
 * back → card-independent dictionary data from GET /api/chars (no AI call), and "Words with 行"
 * marked from the learner's own cards — ✓ Known for a mature card, 📚 In your decks for one
 * still being learned — then a word row opens the explorer's Word view, where a word they
 * don't have is added and one they have offers Open card / ⚡ Study it today.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const DAY = 86_400_000;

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

test('card back → tap 行 → the sheet shows its words with Known / In your decks → add one', async ({ page, request }) => {
  if (process.env.PR_SHOTS) await page.setViewportSize({ width: 412, height: 915 });
  test.setTimeout(90_000);
  const email = `chars-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Char sheet' } });
  const token = auth.session_token;

  // The dictionary endpoint itself: card-independent, from the static data.
  const xing = await api<{ record: { char: string; readings: Array<{ pinyin: string }>; words: Array<{ hanzi: string }> } }>(
    request, `/api/chars/${encodeURIComponent('行')}`, { token },
  );
  expect(xing.record.readings.map((r) => r.pinyin)).toEqual(expect.arrayContaining(['xíng', 'háng']));
  expect(xing.record.words.map((w) => w.hanzi)).toEqual(expect.arrayContaining(['进行', '银行', '行业']));

  const study = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: '银行 deck' } });
  await api(request, `/api/decks/${study.id}/notes`, { method: 'POST', token, data: { hanzi: '银行', pinyin: 'yínháng', english: 'bank' } });
  const other = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Older words' } });
  const known = await api<{ id: string }>(request, `/api/decks/${other.id}/notes`, { method: 'POST', token, data: { hanzi: '进行', pinyin: 'jìnxíng', english: 'to carry out' } });
  // 进行 is mature: every card reviewed Easy three times over the last half year.
  const { cards } = await api<{ cards: Array<{ id: string }> }>(request, `/api/notes/${known.id}`, { token });
  const events = cards.flatMap((c) => [200, 150, 40].map((daysAgo, i) => ({
    id: `e2e-${c.id}-${i}`, card_id: c.id, rating: 3, reviewed_at: new Date(Date.now() - daysAgo * DAY).toISOString(),
  })));
  await api(request, '/api/reviews', { method: 'POST', token, data: { events } });

  await page.goto(`/decks?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await expect(page.getByText('Older words')).toBeVisible({ timeout: 30000 });
  // 进行 is "Known" from the review events ON THE DEVICE, which the background sync downloads after
  // the decks: wait for them, or the sheet (rightly) says "In your decks" (flaky in CI).
  await expect.poll(() => page.evaluate(() => new Promise<number>((resolve) => {
    const open = indexedDB.open('ChineseLearningDB');
    open.onsuccess = () => { const r = open.result.transaction('reviewEvents').objectStore('reviewEvents').count(); r.onsuccess = () => resolve(r.result); };
    open.onerror = () => resolve(0);
  })), { timeout: 30000 }).toBeGreaterThanOrEqual(events.length);
  await page.goto(`/study?deck=${study.id}&autostart=true`);
  const reveal = page.getByRole('button', { name: /Skip recording|Show Answer|Check Answer|Reveal/i }).first();
  await reveal.waitFor({ timeout: 30000 });
  const gotIt = page.getByRole('button', { name: 'Got it' });
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
  const typed = page.locator('input[type="text"], textarea').first();
  if (await typed.isVisible().catch(() => false)) await typed.fill('银行');
  await reveal.click();
  await page.getByTestId('study-action-row').waitFor({ timeout: 15000 });

  // Tap 行 on the back: it opens the card's word 银行 (the word it belongs to); its 行 chip → the character.
  await page.locator('.diff-char-clickable, .hanzi-char-clickable').filter({ hasText: '行' }).first().click();
  await page.getByRole('dialog', { name: 'The word 银行' }).getByRole('button', { name: /^The character 行/ }).click();
  const sheet = page.getByRole('dialog', { name: 'The character 行' });
  await expect(sheet).toContainText('xíng');
  await expect(sheet).toContainText('Words with 行');

  const rows = sheet.getByTestId('char-word-row');
  // The card's own word comes first, highlighted, and is "in your decks" (new card).
  await expect(rows.first()).toContainText('银行');
  await expect(rows.first()).toHaveAttribute('data-status', 'in_decks');
  await expect(rows.first()).toContainText('📚 In your decks');
  const jinxing = rows.filter({ hasText: '进行' });
  await expect(jinxing).toHaveAttribute('data-status', 'known');
  await expect(jinxing).toContainText('✓ Known');
  const hangye = rows.filter({ hasText: '行业' });
  await expect(hangye).toHaveAttribute('data-status', 'none');

  // A word row opens its Word view (the language explorer); add 行业 from there — ONE tap, no deck
  // picker (source decks): straight into "From the explorer".
  await hangye.click();
  const hangyeView = page.getByRole('dialog', { name: 'The word 行业' });
  await expect(hangyeView).toContainText('hángyè');
  await hangyeView.getByTestId('explorer-add-card').click();
  await expect(page.getByRole('dialog', { name: 'Add 行业 as a card' })).toHaveCount(0);
  // Straight away — before the sync brings the new note to the device — ⚡ Study it today for it
  // (Jerome had to close and reopen the explorer, sometimes several times, to get that button).
  await expect(hangyeView.getByTestId('xp-added')).toContainText('✓ Added to From the explorer', { timeout: 10000 });
  await expect(hangyeView.getByTestId('added-to-deck-change')).toBeVisible();
  const studyToday = hangyeView.getByTestId('xp-added').getByRole('button', { name: '⚡ Study it today' });
  await expect(studyToday).toBeVisible();
  if (process.env.PR_SHOTS) await page.screenshot({ path: `${process.env.PR_SHOTS}/web-01-just-added.png` });
  await studyToday.click();
  await expect(hangyeView.getByTestId('xp-added')).toContainText('行业');
  if (process.env.PR_SHOTS) await page.screenshot({ path: `${process.env.PR_SHOTS}/web-02-bumped.png` });

  // Back to 行; a word they already have offers Open card and ⚡ Study it today.
  await page.getByTestId('explorer-back').click();
  await expect(sheet).toBeVisible();
  await sheet.getByTestId('char-word-row').filter({ hasText: '进行' }).click();
  const have = page.getByRole('dialog', { name: 'The word 进行' });
  await expect(have.getByTestId('explorer-word-card')).toContainText('You have this card in Older words');
  await expect(have.getByRole('button', { name: '⚡ Study it today' })).toBeVisible();
  await expect(have.getByRole('button', { name: 'Open card →' })).toBeVisible();
});
