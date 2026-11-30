import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * The Coach's 🔤 Translate (docs/CHAT.md "The Coach conversation" → "Translate: the natural way, and a question
 * when it's ambiguous"), web:
 *   1. an ambiguous sentence ("Can you help me?" — a friend or a stranger?) comes back as "Which do you mean?"
 *      with a chip per reading + "Just translate it"; a chip answers it and the translation for that reading
 *      follows in the same thread (您 for someone he doesn't know); the chips are gone;
 *   2. a clear sentence (Jerome's province question) comes back the natural way, the note says where it departs
 *      from the English, the literal version is an alternative "closer to the English";
 *   3. 🎤 Practise saying it under the recommended line, saying the ALTERNATIVE: it counts against that version
 *      ("You said another version shown here") instead of "Didn't match".
 * Claude is the worker's E2E stand-in (E2E_TEST_MODE, 2.5 s per answer); the microphone is Chrome's fake device
 * and the transcription is mocked (the upload path).
 *
 * SHOOT=1 saves phone-size screenshots into docs/pr-screenshots/coach-idiomatic (PR screenshots).
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const PROVINCE = "Is it normal for Chinese people to live in a province that they didn't grow up in?";
const NATURAL = '中国人在外地生活很正常吗？';
const LITERAL_SAID = '中国人住在不是自己长大的省份正常吗';

test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

async function shoot(page: Page, name: string) {
  if (!process.env.SHOOT) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SHOOT_DIR || '../docs/pr-screenshots/coach-idiomatic'}/${name}.png` });
}

async function signIn(page: Page, request: APIRequestContext) {
  const email = `coach-translate-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Jerome' } });
  const { session_token } = (await res.json()) as { session_token: string };
  await page.addInitScript(() => {
    try {
      localStorage.setItem('chat-notify-nudge-dismissed', '1');
    } catch {
      /* ignore */
    }
  });
  await page.goto(`/?session_token=${session_token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
}

test('an ambiguous sentence: "Which do you mean?" with chips, a chip brings the translation for that reading', async ({ page, request }) => {
  test.setTimeout(120_000);
  await signIn(page, request);
  // An English deep link translates at once, in a new Claude thread.
  await page.goto(`/coach?text=${encodeURIComponent('Can you help me?')}`);
  await expect(page).toHaveURL(/\/chats\/claude\/(?!new)[^/?]+/, { timeout: 15000 });
  const clarify = page.getByTestId('coach-clarify');
  await expect(clarify).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('coach-clarify-question')).toContainText('Who are you asking?');
  await expect(page.getByTestId('coach-clarify-option-0')).toHaveText('A friend');
  await expect(page.getByTestId('coach-clarify-option-1')).toHaveText('Someone I don’t know');
  await expect(page.getByTestId('coach-clarify-skip')).toHaveText('Just translate it');
  await shoot(page, 'web-02-clarify');

  await page.getByTestId('coach-clarify-option-1').click();
  // His answer is his message; the translation for that reading follows; the chips are gone.
  const translation = page.getByTestId('coach-translation');
  await expect(translation).toContainText('您能帮我一下吗', { timeout: 20000 });
  await expect(page.getByTestId('coach-clarify-option-0')).toHaveCount(0);
  await expect(page.getByTestId('coach-clarify-question')).toBeVisible();
  await shoot(page, 'web-03-after-pick');
});

test('a clear sentence: the natural line, a short note on where it departs from the English, and practising the alternative counts', async ({ page, request }) => {
  test.setTimeout(120_000);
  await signIn(page, request);
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: LITERAL_SAID, language: 'zh', provider: 'test' } }));

  await page.goto(`/coach?text=${encodeURIComponent(PROVINCE)}`);
  await expect(page).toHaveURL(/\/chats\/claude\/(?!new)[^/?]+/, { timeout: 15000 });
  const translation = page.getByTestId('coach-translation');
  await expect(translation).toContainText(NATURAL, { timeout: 20000 });
  await expect(translation).toContainText('How a Chinese person would say it');
  await expect(page.getByTestId('coach-translation-note')).toContainText('外地');
  await expect(page.locator('.coach-alternative-item').last()).toContainText('closer to the English');
  await expect(page.getByTestId('coach-clarify')).toHaveCount(0);
  await shoot(page, 'web-01-translation');

  // 🎤 under the recommended line, saying the literal alternative instead.
  await page.getByTestId('coach-practise-mic').click();
  await page.waitForTimeout(1200);
  await page.getByTestId('coach-practise-mic').click();
  await expect(page.getByTestId('coach-practise-result')).toHaveAttribute('data-state', /match|sound/, { timeout: 20000 });
  await expect(page.getByTestId('coach-practise-other')).toContainText('中国人住在不是自己长大的省份');
  await page.getByTestId('coach-practise').scrollIntoViewIfNeeded();
  await shoot(page, 'web-04-practise-other-version');
});
