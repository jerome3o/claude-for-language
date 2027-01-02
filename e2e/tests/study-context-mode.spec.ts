import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/**
 * 💬 Context mode (docs/STUDY_SESSION.md "Context mode"): switched on in the session's header, a listening card shows a
 * picture, the scene and sound-only lines instead of its sentences; the text comes with the answer. The scene is the
 * worker's own E2E one (services/context-scenes.ts), written by the same endpoint a card without one calls.
 */
const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOTS_DIR;

async function api<T>(request: APIRequestContext, path: string, token?: string, data?: unknown): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!res.ok()) throw new Error(`${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function untilListeningCard(page: Page) {
  const listening = page.getByTestId('listen-context').or(page.getByTestId('context-scene'));
  const reveal = page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first();
  for (let i = 0; i < 10; i++) {
    await expect(listening.or(reveal).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(300);
    if (await listening.first().isVisible()) return;
    await reveal.click();
    await page.getByRole('button', { name: /^Easy/ }).first().dispatchEvent('click');
    await page.waitForTimeout(400);
  }
  throw new Error('no listening card came up');
}

test('a listening card plays a conversation with a picture, and the answer shows its text', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', undefined, {
    email: `context-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`, name: 'Learner',
  });
  const deck = await api<{ id: string }>(request, '/api/decks', token, { name: 'Food' });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, token, { hanzi: '蛋糕', pinyin: 'dàngāo', english: 'cake' });
  expect(await api(request, '/api/me/context-scenes/ensure', token, { note_ids: [note.id] })).toEqual({ queued: 1, coming: [note.id] });

  await page.goto(`/decks?session_token=${token}`);
  await expect(page.locator('.deck-card-title', { hasText: 'Food' })).toBeVisible({ timeout: 30_000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);

  // Off by default: the sentences. One tap on 💬 and the same card has its conversation.
  const chip = page.getByTestId('context-mode-chip');
  await expect(chip).toHaveAttribute('aria-pressed', 'false', { timeout: 30_000 });
  await expect(page.getByTestId('listen-context')).toBeVisible();
  await chip.click();
  const scene = page.getByTestId('context-scene');
  await expect(scene).toContainText('Two friends at a table by the window');
  await expect(page.getByTestId('context-scene-picture')).toBeVisible();
  await expect(page.getByTestId('context-line')).toHaveCount(4);
  await expect(page.getByTestId('listen-context')).toHaveCount(0);
  // Nothing that gives the word away: no Chinese and no English of the lines, in the text or the labels.
  const html = await scene.evaluate((el) => el.outerHTML);
  expect(html).not.toMatch(/\p{Script=Han}/u);
  expect(html).not.toContain('Look at this');
  // The line with the word is marked.
  await expect(page.getByTestId('context-line').nth(1)).toHaveAttribute('aria-label', /The word is in this line/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-question.png` });

  await page.getByRole('button', { name: /Show answer|Check Answer/i }).first().click();
  const answer = page.getByTestId('context-scene-answer');
  // Sound first, then a tap each: the Chinese (with 🎤), the pinyin, the English.
  await expect(answer).not.toContainText('蛋糕');
  const line = answer.getByTestId('context-answer-line').nth(1);
  const reveal = line.getByTestId('context-line-reveal');
  await expect(line.getByTestId('sentence-practise-mic')).toHaveCount(0);
  await reveal.click();
  await expect(line.locator('.context-word')).toHaveText('蛋糕');
  await expect(line.getByTestId('sentence-practise-mic')).toBeVisible();
  await expect(line).toContainText('Tap for pinyin');
  await reveal.click();
  await expect(line.locator('.context-line-pinyin')).toBeVisible();
  await expect(line).not.toContainText('Look at this!');
  await reveal.click({ position: { x: 10, y: 8 } });
  await expect(line).toContainText('Look at this!');
  await answer.getByTestId('context-line-reveal').nth(2).click();
  await answer.scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-answer.png` });
  await answer.getByTestId('context-show-all').click();
  await expect(answer).toContainText('你看，蛋糕！');

  // The switch stays on for this device.
  await page.reload();
  await expect(chip).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
});
