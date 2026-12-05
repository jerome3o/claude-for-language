import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';

/**
 * A Coach follow-up that comes back as a whole check card in raw JSON (Dec 2026: he said what he meant, and the
 * reply re-issued the check as `{"kind":"chinese","coach":{…}}` + prose; the chat showed the JSON). The apps draw
 * it as the card and the prose — never JSON — while it streams in, once stored, and after a reload
 * (shared/coach/jsonReply.ts, docs/CHAT.md "Coach follow-ups never show JSON"). E2E_TEST_MODE's stand-in model
 * answers a message containing "reply as JSON" that way (worker claude-agent/fake.ts FAKE_JSON_CHUNKS).
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SENTENCE = '我想另外两个朋友跟我去北京。';
const CORRECTED = '我想再找两个朋友跟我一起去北京。';

interface SeededUser { id: string; token: string }

async function seedUser(request: APIRequestContext): Promise<SeededUser> {
  const email = `coach-json-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Jerome' } });
  expect(res.ok()).toBeTruthy();
  const r = (await res.json()) as { user: { id: string }; session_token: string };
  return { id: r.user.id, token: r.session_token };
}

async function openAs(browser: Browser, user: SeededUser, path: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}session_token=${user.token}`);
  return page;
}

async function shoot(page: Page, name: string) {
  if (!process.env.SHOOT) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `../docs/pr-screenshots/coach-raw-json-reply/${name}.png` });
}

/** The thread's text never carries the JSON. */
async function expectNoJson(page: Page) {
  const text = await page.getByTestId('claude-chat-thread').innerText();
  expect(text).not.toContain('"kind"');
  expect(text).not.toContain('"coach"');
  expect(text).not.toContain('originalInput');
}

test('a follow-up that comes back as JSON shows the check card and the prose, streaming and stored', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const user = await seedUser(request);
  const page = await openAs(browser, user, '/coach');
  await expect(page).toHaveURL(/\/chats$/);
  const box = page.getByTestId('claude-chat-voice-text');
  const type = page.getByTestId('claude-chat-voice-type');
  await expect(box.or(type).first()).toBeVisible({ timeout: 15_000 });
  if (!(await box.isVisible())) await type.click();
  await box.fill(SENTENCE);
  await page.getByTestId('claude-composer-check').click();
  await expect(page).toHaveURL(/\/chats\/claude\/(?!new)[^/?]+/, { timeout: 15_000 });
  await expect(page.getByText('(E2E) Looks fine.')).toBeVisible({ timeout: 20_000 });

  await page.getByTestId('claude-chat-voice-type').click();
  await page.getByTestId('claude-chat-voice-text').fill('No, I meant another two friends — reply as JSON');
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  // While it streams (the stand-in sends the JSON in two slow halves): never JSON on screen.
  const card = page.getByTestId('claude-embedded-analysis');
  const updating = page.getByTestId('claude-embedded-analysis-pending');
  let sawUpdating = false;
  for (let i = 0; i < 60 && !(await card.isVisible()); i++) {
    await expectNoJson(page);
    if (!sawUpdating && (await updating.isVisible())) {
      sawUpdating = true;
      await expect(updating).toContainText('Updating the correction…');
      await shoot(page, '01-streaming-updating');
    }
    await page.waitForTimeout(200);
  }

  // The card, then the prose under it.
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card).toContainText(CORRECTED);
  await expect(card).toContainText('another two friends');
  const reply = page.getByTestId('claude-chat-reply').last();
  await expect(reply).toContainText('Ah, that makes sense', { timeout: 20_000 });
  await expectNoJson(page);
  await card.scrollIntoViewIfNeeded();
  await shoot(page, '02-card-then-prose');
  await reply.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shoot(page, '03-prose-under-card');

  // Stored: a reload draws it the same way.
  await page.reload();
  await expect(page.getByTestId('claude-embedded-analysis')).toContainText(CORRECTED, { timeout: 20_000 });
  await expect(page.getByTestId('claude-chat-reply').last()).toContainText('Ah, that makes sense');
  await expectNoJson(page);
  await page.getByTestId('claude-embedded-analysis').scrollIntoViewIfNeeded();
  await shoot(page, '04-after-reload');
  await page.context().close();
});
