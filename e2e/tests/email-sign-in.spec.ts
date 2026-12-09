import { test, expect, APIRequestContext } from '@playwright/test';

/**
 * Sign in with an e-mail code (docs/AUTH.md "Sign in with an e-mail code") end to end: the sign-in page's
 * "Sign in with e-mail" → the neutral "If this address can sign in…" → the 6-digit code (E2E_TEST_MODE
 * never e-mails it: /api/test/email-code hands it over) → the same `?code=` + verifier exchange as Google
 * → signed in. An address nobody invited sees exactly the same message and nothing is sent.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

test.use({ launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}, viewport: { width: 412, height: 915 } });

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}) {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  return { status: res.status(), body: (await res.json().catch(() => null)) as T };
}

const NEUTRAL = /If .+ can sign in, we’ve sent a 6-digit code/;

test('an admitted address signs in with an e-mail code', async ({ page, request }) => {
  const email = `email-code-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  await api(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Mei Lin' } });

  await page.goto('/');
  await page.getByTestId('splash-email-toggle').click();
  await page.getByTestId('email-signin-address').fill(email.toUpperCase());
  await page.getByTestId('email-signin-send').click();
  await expect(page.getByTestId('email-signin-sent')).toContainText(NEUTRAL);
  await expect(page.getByTestId('email-signin-resend')).toBeDisabled();

  const sent = await api<{ code: string }>(request, '/api/test/email-code', { method: 'POST', data: { email } });
  expect(sent.status).toBe(200);
  expect(sent.body.code).toMatch(/^\d{6}$/);

  // Six digits: signs in without another tap.
  await page.getByTestId('email-signin-code').fill(sent.body.code);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await expect(page).not.toHaveURL(/code=/);
  const token = await page.evaluate(() => localStorage.getItem('session_token'));
  expect(token).toBeTruthy();
  const me = await api<{ email: string }>(request, '/api/auth/me', { token: token! });
  expect(me.status).toBe(200);
  expect(me.body.email).toBe(email);

  // The code was single use.
  const again = await request.post(`${API}/api/auth/email/verify`, { data: { email, code: sent.body.code, challenge: 'A'.repeat(43) } });
  expect(again.status()).toBe(400);
});

test('an address nobody invited sees the same message, gets no code, and a guess is refused', async ({ page, request }) => {
  const email = `stranger-${Date.now()}@test.e2e`;
  await page.goto('/');
  await page.getByTestId('splash-email-toggle').click();
  await page.getByTestId('email-signin-address').fill(email);
  await page.getByTestId('email-signin-send').click();
  await expect(page.getByTestId('email-signin-sent')).toContainText(NEUTRAL);

  const sent = await api(request, '/api/test/email-code', { method: 'POST', data: { email } });
  expect(sent.status).toBe(404);

  await page.getByTestId('email-signin-code').fill('123456');
  await expect(page.getByTestId('email-signin-error')).toContainText("That code didn't work");
  expect(await page.evaluate(() => localStorage.getItem('session_token'))).toBeNull();
});
