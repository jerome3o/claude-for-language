import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * 🤝🇨🇳 Chinese only & 🎲 game feedback in person (docs/IN_PERSON_GAMES.md). The host's phone is the only mic (the E2E seam
 * `window.__gameEnglishTest` + `__gameEnglishSay(text)` stands in for its live transcript): English in a round is flagged on
 * both phones as said by "someone", with the one-phone caveat; the GUEST page's "That wasn't English" takes it back; the
 * round ends with the host's ✓ / ● ("tips after the game, in its History"); after the game the feedback (run at once
 * through /api/test/game-feedback, the stand-in answers) is in the game's 🕘 History. The guest is told what's said is
 * transcribed.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};
const PHONE = { width: 412, height: 915 };

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'], ...LAUNCH },
});

async function seedHost(request: APIRequestContext): Promise<string> {
  const email = `ipf-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Jerome Tester' } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { session_token: string }).session_token;
}

async function openHost(browser: Browser, token: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, permissions: ['microphone'] });
  await ctx.addInitScript(() => {
    (window as unknown as { __gameEnglishTest?: boolean }).__gameEnglishTest = true;
  });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

async function say(page: Page, text: string) {
  await page.waitForFunction(() => typeof (window as unknown as { __gameEnglishSay?: unknown }).__gameEnglishSay === 'function', null, { timeout: 15000 });
  await page.evaluate((t) => (window as unknown as { __gameEnglishSay: (x: string) => void }).__gameEnglishSay(t), text);
}

test('in person: Chinese only flags English as someone’s with the caveat, the guest dismisses it; ✓ / ● per round; the feedback lands in the game’s history', async ({ browser, request }) => {
  test.setTimeout(200_000);
  const token = await seedHost(request);
  const host = await openHost(browser, token);

  await host.goto('/in-person');
  await host.getByTestId('in-person-pick').click();
  const picker = host.getByTestId('activity-picker');
  await picker.getByTestId('games-search').fill('describe-food-1');
  await picker.locator('[data-testid="activity-picker-row"][data-activity="describe-food-1"]').click();
  const setup = host.getByTestId('in-person-setup');
  await expect(setup.getByTestId('in-person-chinese-only-switch')).toBeChecked();
  await expect(setup.getByTestId('in-person-caveat')).toContainText('One phone in a room — background noise can trip this');
  await host.getByTestId('in-person-record').uncheck();
  await host.getByTestId('in-person-start').click();
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'waiting', { timeout: 20000 });
  const link = (await host.getByTestId('in-person-link').getAttribute('data-link'))!;

  const gctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2 });
  const guest = await gctx.newPage();
  const url = new URL(link);
  await guest.goto(`${url.pathname}${url.hash}`);
  await expect(guest.getByTestId('play-intro')).toBeVisible({ timeout: 60000 });
  // The honest notice: what's said is transcribed; what is kept.
  await expect(guest.getByTestId('play-transcript-notice')).toContainText('What’s said in this game is transcribed on Jerome’s phone');
  await expect(guest.getByTestId('play-transcript-notice')).toContainText('Chinese-only');
  await expect(guest.getByTestId('play-kept-notice')).toContainText('Your name, your answers in this game and the transcript of what’s said are kept in Jerome’s account');
  await expect(guest.getByTestId('play-recording-notice')).toHaveCount(0);
  await guest.getByTestId('play-name').fill('Ana');
  await expect(guest.getByTestId('play-ready')).toBeEnabled({ timeout: 10000 });
  await guest.getByTestId('play-ready').click();
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'playing', { timeout: 15000 });
  await expect(host.getByTestId('activity-chinese-only')).toBeVisible();

  // The one mic hears English (and Chinese): flagged on both phones, as "someone"'s, with the caveat.
  await say(host, '这个 how do you say this one');
  await say(host, '我们一起去吧');
  for (const p of [host, guest]) {
    const flags = p.getByTestId('game-english');
    await expect(flags).toHaveAttribute('data-count', '1', { timeout: 15000 });
    await expect(flags.getByTestId('game-english-line')).toContainText('someone');
    await expect(flags.getByTestId('game-english-caveat')).toContainText('One phone in a room');
  }
  // "That wasn't English" — from the guest page.
  await guest.getByTestId('game-english-dismiss').click();
  for (const p of [host, guest]) await expect(p.getByTestId('game-english')).toHaveAttribute('data-count', '0', { timeout: 10000 });
  // Again, and this time it stays.
  await say(host, 'what is the word for apple');
  await expect(host.getByTestId('game-english')).toHaveAttribute('data-count', '1', { timeout: 15000 });

  // The guest guesses: the round ends; the host gets the ● (English used) — "tips after the game"; the guest no chip.
  await guest.getByTestId('describe-option').filter({ hasText: '苹果' }).click();
  await expect(host.getByTestId('game-round-verdict')).toHaveAttribute('data-verdict', 'later', { timeout: 15000 });
  await expect(host.getByTestId('game-round-verdict')).toContainText('tips after the game, in its 🕘 History');
  await expect(guest.getByTestId('game-round-verdict')).toHaveCount(0);

  host.once('dialog', (d) => void d.accept());
  await host.getByTestId('in-person-end').click();
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'ended', { timeout: 15000 });
  await expect(host.getByTestId('in-person-feedback-note')).toBeVisible();
  const games = (await (await request.get(`${API}/api/in-person`, { headers: { Authorization: `Bearer ${token}` } })).json()) as { games: { id: string; chinese_only: boolean }[] };
  expect(games.games[0].chinese_only).toBe(true);
  await request.post(`${API}/api/test/game-feedback`, { data: { call_id: games.games[0].id, in_person: true } });

  // The game's 🕘 History: the play in person with Ana, the English → how to say it in Chinese.
  await host.goto('/in-person');
  await host.getByTestId('in-person-pick').click();
  await expect(picker.getByTestId('games-go-over-count')).toHaveText('2', { timeout: 20000 });
  await picker.getByTestId('games-search').fill('describe-food-1');
  // (The app's sync badge sits over the sheet's bottom corner at phone width — click the button itself.)
  await picker.locator('[data-testid="game-row"][data-activity="describe-food-1"]').getByTestId('game-history-open').dispatchEvent('click');
  const play = picker.getByTestId('game-play');
  await expect(play).toHaveAttribute('data-source', 'in_person');
  await expect(play).toContainText('🤝 In person with Ana');
  await expect(play.getByTestId('game-play-stars')).toContainText('−1 ⭐ for English');
  await expect(play.locator('[data-testid="game-feedback-item"][data-kind="english"]')).toContainText('这个用中文怎么说？');
  await expect(play.locator('[data-testid="game-feedback-item"][data-kind="speech"]')).toContainText('我们一起去吃饭吧。');
});
