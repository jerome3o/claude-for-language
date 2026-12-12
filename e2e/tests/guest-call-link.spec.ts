import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';

/**
 * 🔗 Guest links for video calls (docs/VIDEO_CALLS.md "Guest links"): the host starts a call with a guest and
 * makes a link; someone WITHOUT an account opens it in another browser, types a name, allows the camera and
 * waits in the lobby; the host admits them; both are in the call (WebRTC with Chromium's fake devices, chat both
 * ways); the host turns the link off and the guest is out. An expired link shows its message.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

test.use({
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  },
  permissions: ['camera', 'microphone'],
  viewport: { width: 412, height: 915 },
});

async function seedHost(request: APIRequestContext): Promise<string> {
  const email = `guest-host-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Sam Rivera' } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { session_token: string }).session_token;
}

async function hostPage(browser: Browser, token: string): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 412, height: 915 } });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

/** A browser with no account at all (no session anywhere), opening the guest link. */
async function guestPage(browser: Browser, linkUrl: string): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 412, height: 915 } });
  const page = await ctx.newPage();
  // The link's own origin may differ from the dev server's in a test: keep only its path + fragment.
  const u = new URL(linkUrl);
  await page.goto(`${u.pathname}${u.hash}`);
  return page;
}

async function makeLink(host: Page): Promise<string> {
  await host.getByTestId('guest-link-make').click();
  const input = host.getByTestId('guest-link-url');
  await expect(input).toBeVisible({ timeout: 15000 });
  const url = await input.inputValue();
  expect(url).toMatch(/\/g#[A-Za-z0-9_-]{43}$/);
  return url;
}

test('a guest without an account joins from a link, waits, is let in, and is out when the link is turned off', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const token = await seedHost(request);
  const host = await hostPage(browser, token);

  // ---- The host starts a call with a guest: the invite sheet opens at once; one person, the default.
  await host.goto('/calls');
  await host.getByTestId('calls-with-guest').click();
  await host.waitForURL(/\/calls\/[^/?]+\?guest=1$/);
  const callId = new URL(host.url()).pathname.split('/')[2];
  await expect(host.getByTestId('guest-invite-sheet')).toBeVisible();
  await expect(host.getByTestId('guest-max-1')).toHaveAttribute('aria-checked', 'true');
  const link = await makeLink(host);
  await host.getByTestId('guest-invite-sheet').getByRole('button', { name: 'Close' }).click();
  await pressJoin(host);

  // ---- The guest: the token never reaches the address bar's history; a name, the camera, the lobby.
  const guest = await guestPage(browser, link);
  await expect(guest.getByTestId('guest-name')).toBeVisible({ timeout: 20000 });
  expect(guest.url()).not.toContain('#');
  await expect(guest.getByRole('heading', { name: 'Sam invited you to a video call' })).toBeVisible();
  await guest.getByTestId('guest-name-input').fill('Ana');
  await guest.getByTestId('guest-name-next').click();
  await expect(guest.getByTestId('guest-devices')).toBeVisible();
  await guest.getByTestId('guest-join').click();
  await expect(guest.getByTestId('guest-lobby')).toBeVisible({ timeout: 20000 });
  await expect(guest.getByRole('heading', { name: 'Waiting for Sam to let you in' })).toBeVisible();

  // ---- The host lets her in.
  const prompt = host.getByTestId('guest-waiting');
  await expect(prompt).toContainText('Ana is waiting', { timeout: 20000 });
  await host.getByTestId('guest-admit').click();

  // ---- Both are in the call: video both ways, chat both ways.
  await expect(guest.getByTestId('guest-in-call')).toBeVisible({ timeout: 20000 });
  await expect(guest.getByTestId('guest-remote-video')).toBeAttached({ timeout: 30000 });
  await expect(host.getByTestId('remote-video')).toBeAttached({ timeout: 30000 });
  await host.getByTestId('open-chat').click();
  await guest.getByTestId('guest-open-chat').click();
  await guest.getByTestId('guest-chat-input').fill('你好！');
  await guest.keyboard.press('Enter');
  await expect(host.getByTestId('call-panel-chat').getByText('你好！')).toBeVisible({ timeout: 15000 });
  await host.getByTestId('call-chat-input').fill('欢迎');
  await host.keyboard.press('Enter');
  await expect(guest.getByText('欢迎')).toBeVisible({ timeout: 15000 });

  // ---- A guest credential opens nothing of the host's account (the API answers 401).
  const credential = await guest.evaluate(() => JSON.parse(sessionStorage.getItem('guest-call-lobby') || '{}').credential as string);
  expect(credential).toMatch(/^gc_/);
  for (const path of [`/api/calls/${callId}`, '/api/decks', '/api/auth/me']) {
    const res = await request.get(`${API}${path}`, { headers: { Authorization: `Bearer ${credential}` } });
    expect(res.status(), path).toBe(401);
  }

  // ---- The host turns the link off: the guest is out at once, with a clear message.
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByTestId('menu-invite-guest').click();
  await host.getByTestId('guest-link-revoke').click();
  await expect(guest.getByTestId('guest-final')).toBeVisible({ timeout: 20000 });
  await expect(guest.getByTestId('guest-final').locator('[data-status]')).toHaveAttribute('data-status', 'revoked');
  await expect(guest.getByText('This link has been turned off')).toBeVisible();
  await expect(host.getByTestId('guest-link-make')).toBeVisible();

  // ---- An expired link: a new one, two hours later (the test seeder), shows its message — never a crash.
  const second = await makeLink(host);
  const exp = await request.post(`${API}/api/test/guest-link-expire`, { data: { call_id: callId } });
  expect(((await exp.json()) as { expired: number }).expired).toBeGreaterThan(0);
  const late = await guestPage(browser, second);
  await expect(late.getByTestId('guest-final').locator('[data-status]')).toHaveAttribute('data-status', 'expired', { timeout: 20000 });
  await expect(late.getByText('This link has expired')).toBeVisible();

  // ---- A link that never existed.
  const bogus = await guestPage(browser, `${new URL(second).origin}/g#${'x'.repeat(43)}`);
  await expect(bogus.getByTestId('guest-final').locator('[data-status]')).toHaveAttribute('data-status', 'invalid', { timeout: 20000 });
});
