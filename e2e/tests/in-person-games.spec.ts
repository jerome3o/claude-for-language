import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * 🤝 Games in person (docs/IN_PERSON_GAMES.md): the learner picks a game, shows the QR / copies the link; the
 * other person opens the PUBLIC guest page (/play#<token>, a second browser with no session), sees the recording
 * notice, presses Ready — and the game starts on both phones. They play a round of Describe & guess (the host
 * describes, the guest guesses), the host's phone records (🎙 indicator), he ends it: the guest page says thanks,
 * the host sees the result with the recording, and the link no longer works. A second device with the link is
 * refused while the seat is taken. The guest page only ever calls the join endpoint and the socket.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};
const PHONE = { width: 412, height: 915 };

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...LAUNCH },
});

async function seedHost(request: APIRequestContext): Promise<string> {
  const email = `ip-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Jerome Tester' } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { session_token: string }).session_token;
}

async function openHost(browser: Browser, token: string, touch = false): Promise<Page> {
  const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, permissions: ['microphone', 'clipboard-read', 'clipboard-write'], ...(touch ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

/** A fresh browser with no session and no app data: the guest's phone. */
async function openGuest(browser: Browser, link: string): Promise<{ page: Page; apiCalls: string[] }> {
  const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const apiCalls: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) apiCalls.push(`${r.method()} ${u.pathname}`);
  });
  const url = new URL(link);
  await page.goto(`${url.pathname}${url.hash}`);
  return { page, apiCalls };
}

test('in person: QR / link → guest opens it, sees the recording notice, Ready → play a round → host ends; result with the recording', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const token = await seedHost(request);
  const host = await openHost(browser, token);

  await host.goto('/in-person');
  await host.getByTestId('in-person-pick').click();
  const picker = host.getByTestId('activity-picker');
  await expect(picker).toBeVisible();
  await expect(picker.locator('[data-activity="review-together"]')).toHaveCount(0);
  await picker.getByTestId('games-search').fill('describe-food-1');
  await picker.locator('[data-testid="activity-picker-row"][data-activity="describe-food-1"]').click();
  await expect(host.getByTestId('in-person-setup')).toBeVisible();
  await expect(host.getByTestId('in-person-record')).toBeChecked();
  await host.getByTestId('in-person-start').click();

  // The invite: QR + link; waiting for them.
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'waiting', { timeout: 20000 });
  await expect(host.getByTestId('in-person-invite').locator('img')).toBeVisible();
  await expect(host.getByTestId('in-person-lobby')).toContainText('Waiting for them to open the link', { timeout: 15000 });
  const link = (await host.getByTestId('in-person-link').getAttribute('data-link'))!;
  expect(link).toMatch(/\/play#[A-Za-z0-9_-]{43}$/);

  // The guest's phone: the intro with the recording notice; the token leaves the address bar.
  const { page: guest, apiCalls } = await openGuest(browser, link);
  await expect(guest.getByTestId('play-intro')).toBeVisible({ timeout: 60000 }); // the dev server compiles the guest entry on first use
  await expect(guest.getByTestId('play-recording-notice')).toContainText('Jerome’s phone is recording the audio of this game');
  await expect(guest.getByText('Jerome Tester')).toHaveCount(0); // first name only
  expect(new URL(guest.url()).hash).toBe('');
  await expect(host.getByTestId('in-person-lobby')).toHaveAttribute('data-guest-here', '1', { timeout: 15000 });

  // A second phone with the same link: refused while the seat is taken; the host sees the knock.
  const { page: other } = await openGuest(browser, link);
  await expect(other.getByTestId('play-taken')).toBeVisible({ timeout: 20000 });
  await expect(host.getByTestId('in-person-knock')).toBeVisible({ timeout: 10000 });
  await other.context().close();

  await guest.getByTestId('play-name').fill('Li');
  await expect(guest.getByTestId('play-ready')).toBeEnabled({ timeout: 10000 });
  await guest.getByTestId('play-ready').click();

  // The game starts on both phones: the host describes, the guest guesses; the host's phone records.
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'playing', { timeout: 15000 });
  await expect(host.getByTestId('describe-target')).toHaveText('苹果', { timeout: 15000 });
  await expect(host.getByTestId('in-person-recording')).toHaveAttribute('data-recording', '1', { timeout: 15000 });
  await expect(guest.getByTestId('play-game')).toBeVisible();
  await expect(guest.getByTestId('describe-option')).toHaveCount(8);
  await expect(guest.getByTestId('describe-target')).toHaveCount(0);
  await expect(guest.getByTestId('activity-close')).toHaveCount(0); // the guest can't close the game
  await guest.getByTestId('describe-option').filter({ hasText: '苹果' }).click();
  for (const p of [host, guest]) await expect(p.getByTestId('activity-verdict')).toBeVisible({ timeout: 10000 });
  // Words they needed: no "+ Add as card" on the guest page (no account).
  await expect(guest.getByTestId('needed-word-add')).toHaveCount(0);
  await expect(host.getByTestId('needed-word-add').first()).toBeVisible();

  await host.waitForTimeout(1500); // a few seconds of audio
  host.once('dialog', (d) => void d.accept());
  await host.getByTestId('in-person-end').click();

  // The guest page thanks them; the host sees the result and the recording (on the phone, then uploaded).
  await expect(guest.getByTestId('play-ended')).toBeVisible({ timeout: 15000 });
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'ended', { timeout: 15000 });
  await expect(host.getByTestId('in-person-result')).toContainText('1 / 1 right');
  await expect(host.getByTestId('in-person-audio')).toBeAttached({ timeout: 15000 });

  // The guest page only ever talked to the join endpoint (the socket is not an HTTP request here).
  expect(apiCalls.length).toBeGreaterThan(0);
  for (const c of apiCalls) expect(c).toMatch(/^(POST \/api\/play\/join|GET \/api\/play\/[^/]+\/ws)$/);

  // The link is dead now.
  const dead = await request.post(`${API}/api/play/join`, { data: { token: link.split('#')[1] } });
  expect(dead.status()).toBe(404);

  // The recording reaches the server (the background upload) and shows in the history.
  await expect
    .poll(async () => {
      const res = await request.get(`${API}/api/in-person`, { headers: { Authorization: `Bearer ${token}` } });
      const body = (await res.json()) as { games: { has_audio: boolean; status: string; guest_name: string | null; best_stars: number | null }[] };
      return body.games[0] ? { audio: body.games[0].has_audio, status: body.games[0].status, guest: body.games[0].guest_name, stars: body.games[0].best_stars } : null;
    }, { timeout: 20000 })
    .toEqual({ audio: true, status: 'ended', guest: 'Li', stars: 3 });
  await host.goto('/in-person');
  await expect(host.getByTestId('in-person-history-row').first()).toContainText('with Li');
});

test('in person: "Remove guest · new link" during the game puts the wrong phone out and lets the right one in', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const host = await openHost(browser, await seedHost(request));
  await host.goto('/in-person');
  await host.getByTestId('in-person-pick').click();
  await host.getByTestId('games-search').fill('describe-food-1');
  await host.locator('[data-testid="activity-picker-row"][data-activity="describe-food-1"]').click();
  await host.getByTestId('in-person-record').uncheck();
  await host.getByTestId('in-person-start').click();
  await expect(host.getByTestId('in-person-lobby')).toContainText('Waiting', { timeout: 20000 });
  const oldLink = (await host.getByTestId('in-person-link').getAttribute('data-link'))!;

  // A bystander who photographed the QR joins first and presses Ready.
  const { page: wrong } = await openGuest(browser, oldLink);
  await expect(wrong.getByTestId('play-intro')).toBeVisible({ timeout: 60000 });
  await expect(wrong.getByTestId('play-recording-notice')).toHaveCount(0); // not recording: no notice
  await expect(wrong.getByTestId('play-ready')).toBeEnabled({ timeout: 10000 });
  await wrong.getByTestId('play-ready').click();
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'playing', { timeout: 15000 });

  // The host removes them: their page is closed, the old link is dead, a new QR is shown.
  host.once('dialog', (d) => void d.accept());
  await host.getByTestId('in-person-replace-guest').click();
  await expect(wrong.getByTestId('play-taken')).toHaveAttribute('data-reason', 'released', { timeout: 15000 });
  await expect(host.getByTestId('in-person-new-invite')).toBeVisible();
  const newLink = (await host.getByTestId('in-person-new-invite').getByTestId('in-person-link').getAttribute('data-link'))!;
  expect(newLink).not.toBe(oldLink);
  expect((await request.post(`${API}/api/play/join`, { data: { token: oldLink.split('#')[1] } })).status()).toBe(404);

  // The right phone opens the new link and is straight in the running game.
  const { page: right } = await openGuest(browser, newLink);
  await expect(right.getByTestId('play-game')).toBeVisible({ timeout: 60000 });
  await expect(right.getByTestId('describe-option')).toHaveCount(8);
});

test('in person: the 🧭 city walk on two phones — the walker gets the on-screen joystick, the guide the map', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const host = await openHost(browser, await seedHost(request), true);
  await host.goto('/in-person');
  await host.getByTestId('in-person-pick').click();
  await host.getByTestId('games-search').fill('directions:clocktower');
  await host.locator('[data-testid="activity-picker-row"][data-activity="directions:clocktower"]').click();
  await host.getByTestId('in-person-record').uncheck();
  await host.getByTestId('in-person-start').click();
  await expect(host.getByTestId('in-person-lobby')).toContainText('Waiting', { timeout: 20000 });
  const link = (await host.getByTestId('in-person-link').getAttribute('data-link'))!;
  const gctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const guest = await gctx.newPage();
  const u = new URL(link);
  await guest.goto(`${u.pathname}${u.hash}`);
  await expect(guest.getByTestId('play-ready')).toBeEnabled({ timeout: 60000 });
  await guest.getByTestId('play-ready').click();
  // The learner walks (role a), the guest guides (the tutor's side) — each with the phone controls of #918.
  await expect(host.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'directions', { timeout: 15000 });
  await expect(host.getByTestId('directions-touch')).toBeVisible({ timeout: 60000 });
  await expect(guest.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'directions', { timeout: 15000 });
  await expect(guest.getByTestId('directions-touch')).toHaveCount(0);
});

test('in person: a wrong or old link shows "This game is over"; the guest API refuses a bad token', async ({ browser, request }) => {
  const { page } = await openGuest(browser, `http://localhost/play#${'x'.repeat(43)}`);
  await expect(page.getByTestId('play-error')).toHaveText('This game is over', { timeout: 20000 });
  for (const body of [{}, { token: 'short' }, { token: 42 }, { token: 'y'.repeat(43) }]) {
    const res = await request.post(`${API}/api/play/join`, { data: body });
    expect(res.status()).toBe(404);
  }
  // The authed routes need a session.
  expect((await request.get(`${API}/api/in-person`)).status()).toBe(401);
});
