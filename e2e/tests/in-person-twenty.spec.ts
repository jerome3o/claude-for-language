import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * ❓ Twenty questions (猜猜我是谁) in person (docs/IN_PERSON_GAMES.md + docs/VIDEO_CALLS.md "Twenty questions"): the
 * learner hosts on his phone and guesses; the guest opens the public link on theirs and keeps the secret. The guest taps
 * 是 / 不是 / 不一定 (↶ undo), the counter and the answers show on both phones, a wrong typed guess costs a question,
 * the right one ends the secret with ★ on both; the guest then says a spoken guess was right (✓); the host ends it and
 * sees the result.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};
const PHONE = { width: 412, height: 915 };

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'], ...LAUNCH },
});

async function seedHost(request: APIRequestContext): Promise<string> {
  const email = `tw-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Jerome Tester' } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { session_token: string }).session_token;
}

async function openHost(browser: Browser, token: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, permissions: ['microphone'] });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

async function openGuest(browser: Browser, link: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const url = new URL(link);
  await page.goto(`${url.pathname}${url.hash}`);
  return page;
}

test('twenty questions in person: the guest keeps the secret and taps 是 / 不是, the host guesses on his phone', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const host = await openHost(browser, await seedHost(request));
  await host.goto('/in-person');
  await host.getByTestId('in-person-pick').click();
  await host.getByTestId('games-search').fill('twenty-animals-things');
  await host.locator('[data-testid="activity-picker-row"][data-activity="twenty-animals-things"]').click();
  await expect(host.getByTestId('in-person-setup')).toBeVisible();
  await host.getByTestId('in-person-record').uncheck();
  await host.getByTestId('in-person-start').click();
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'waiting', { timeout: 20000 });
  const link = (await host.getByTestId('in-person-link').getAttribute('data-link'))!;

  const guest = await openGuest(browser, link);
  await expect(guest.getByTestId('play-intro')).toBeVisible({ timeout: 60000 });
  await guest.getByTestId('play-name').fill('Li');
  await guest.getByTestId('play-ready').click();

  // The host guesses (the student side), the guest answers with the secret on their screen.
  await expect(host.getByTestId('twenty-view')).toHaveAttribute('data-view', 'guesser', { timeout: 20000 });
  await expect(guest.getByTestId('twenty-view')).toHaveAttribute('data-view', 'answerer');
  await expect(host.getByTestId('twenty-secret')).toHaveCount(0);
  await expect(host.getByTestId('twenty-reply-yes')).toHaveCount(0);
  await expect(host.getByTestId('twenty-group')).toBeVisible();
  const secret = (await guest.getByTestId('twenty-secret').locator('.bk-hz').first().textContent())!.trim();
  expect(secret.length).toBeGreaterThan(0);
  // Not on the guesser's screen — leaving out the question helper, a fixed list for the pack whose sample guess
  // ("是熊猫吗？") may happen to contain the secret (猫 / 熊猫) without giving anything away.
  const hostText = await host.getByTestId('twenty-view').evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelector('[data-testid="twenty-helper"]')?.remove();
    return copy.textContent ?? '';
  });
  expect(hostText).not.toContain(secret);

  // The question helper is there (collapsed) with whole yes / no questions.
  await host.getByTestId('twenty-helper').locator('summary').click();
  await expect(host.getByTestId('twenty-helper')).toContainText('它是动物吗？');

  // Three answers, one taken back: the counter and the log on both phones.
  await guest.getByTestId('twenty-reply-yes').click();
  await guest.getByTestId('twenty-reply-no').click();
  await guest.getByTestId('twenty-reply-maybe').click();
  await guest.getByTestId('twenty-undo').click();
  for (const p of [host, guest]) {
    await expect(p.getByTestId('twenty-used')).toHaveText('2', { timeout: 10000 });
    await expect(p.getByTestId('twenty-last')).toHaveAttribute('data-reply', 'no');
  }

  // A wrong typed guess costs a question; the right one ends the secret.
  const wrong = secret === '狗' ? '猫' : '狗';
  await host.getByTestId('twenty-guess-input').fill(wrong);
  await host.getByTestId('twenty-guess').click();
  await expect(host.getByTestId('twenty-guess-wrong')).toBeVisible();
  for (const p of [host, guest]) await expect(p.getByTestId('twenty-used')).toHaveText('3', { timeout: 10000 });
  await expect(guest.getByTestId('twenty-their-guesses')).toContainText(wrong);
  await host.getByTestId('twenty-guess-input').fill(secret);
  await host.getByTestId('twenty-guess').click();
  for (const p of [host, guest]) {
    await expect(p.getByTestId('twenty-result-head')).toHaveText('🎉 Guessed in 4 questions', { timeout: 10000 });
    await expect(p.getByTestId('twenty-result-secret')).toContainText(secret);
    await expect(p.getByTestId('activity-stars')).toHaveAttribute('data-stars', '3');
  }

  // Next secret: a different one; the guest says a spoken guess was right.
  await host.getByTestId('activity-next').click();
  await expect(guest.getByTestId('twenty-secret')).toBeVisible({ timeout: 10000 });
  const second = (await guest.getByTestId('twenty-secret').locator('.bk-hz').first().textContent())!.trim();
  expect(second).not.toBe(secret);
  await guest.getByTestId('twenty-got').click();
  for (const p of [host, guest]) await expect(p.getByTestId('twenty-result-head')).toHaveText('🎉 Guessed in 1 question', { timeout: 10000 });

  host.once('dialog', (d) => void d.accept());
  await host.getByTestId('in-person-end').click();
  await expect(guest.getByTestId('play-ended')).toBeVisible({ timeout: 15000 });
  await expect(host.getByTestId('in-person-result')).toBeVisible({ timeout: 15000 });
  await expect(host.getByTestId('in-person-result')).toContainText('2 / 2 guessed');
});
