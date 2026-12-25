import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * 🎉 Family party games (docs/PARTY_GAMES.md): his phone and two family phones in three browsers, one round of each game.
 * The microphone is the E2E seam `window.__partyTest` + `__partySay(text, final?)`; the voice clip and the "better way"
 * take the worker's stand-ins.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};
const PHONE = { width: 412, height: 915 };
test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'], ...LAUNCH } });

async function openHost(browser: Browser, request: APIRequestContext): Promise<Page> {
  const res = await request.post(`${API}/api/test/auth`, { data: { email: `party-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`, name: 'Jerome Tester' } });
  expect(res.ok()).toBeTruthy();
  const { session_token } = (await res.json()) as { session_token: string };
  const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => {
    (window as unknown as { __partyTest?: boolean }).__partyTest = true;
  });
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept());
  await page.goto(`/?session_token=${session_token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

async function openGuest(browser: Browser, link: string, name: string): Promise<{ page: Page; calls: string[] }> {
  const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const calls: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) calls.push(`${r.method()} ${u.pathname}`);
  });
  const url = new URL(link);
  await page.goto(`${url.pathname}${url.hash}`);
  await page.getByTestId('party-name').fill(name);
  await page.getByTestId('party-join').click();
  await expect(page.getByTestId('party-guest')).toHaveAttribute('data-state', 'lobby', { timeout: 20000 });
  return { page, calls };
}

async function say(page: Page, text: string, final = true) {
  await page.waitForFunction(() => typeof (window as unknown as { __partySay?: unknown }).__partySay === 'function', null, { timeout: 15000 });
  await page.evaluate(([t, f]) => (window as unknown as { __partySay: (x: string, y: boolean) => void }).__partySay(t as string, f as boolean), [text, final] as const);
}

const state = (p: Page) => p.locator('[data-testid="party-guest"], [data-testid="party-host"]');

test('🎮 and 🎬 with two family phones: the menu, the QR link, a round of each, coming back, the scores, the end', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const host = await openHost(browser, request);

  // More → Games & practice → 🎉, next to Games in person.
  await host.goto('/more/games');
  await host.getByText('Family party games').click();
  await expect(host.getByTestId('party-start-page')).toBeVisible();
  await host.getByTestId('party-create').click();
  await expect(host.getByTestId('party-host')).toHaveAttribute('data-state', 'lobby', { timeout: 20000 });
  await expect(host.getByTestId('party-start')).toBeDisabled();
  const link = (await host.getByTestId('party-copy').getAttribute('data-link'))!;
  expect(link).toMatch(/\/party#[A-Za-z0-9_-]{43}$/);

  const ana = await openGuest(browser, link, 'Ana');
  const ben = await openGuest(browser, link, 'Ben');
  expect(new URL(ana.page.url()).hash).toBe(''); // the token is gone from the address bar
  await expect(host.getByTestId('party-player')).toHaveCount(2);

  // ── 🎮 Remote control ──
  await host.getByTestId('party-start').click();
  await expect(state(host)).toHaveAttribute('data-state', 'build');
  await expect(host.getByTestId('party-who')).toContainText('熊猫');
  const [boss, judge] = (await state(ana.page).getAttribute('data-state')) === 'build-mine' ? [ana.page, ben.page] : [ben.page, ana.page];
  await expect(state(boss)).toHaveAttribute('data-state', 'build-mine');
  const tile = (id: string) => boss.locator(`[data-testid="party-tile"][data-id="${id}"]`);
  await tile('put').click();
  await tile('sock').click();
  await expect(boss.getByTestId('party-sentence')).toHaveText('Jerome, put a sock …');
  await tile('head').click();
  await expect(judge.getByText('is plotting…')).toBeVisible();
  await boss.getByTestId('party-send').click();
  await expect(judge.getByText('Put a sock on your head.')).toBeVisible();
  // His phone: only the ear and the clock.
  await expect(state(host)).toHaveAttribute('data-state', 'act', { timeout: 20000 });
  await expect(host.getByTestId('party-host')).not.toContainText('sock');
  await expect(host.getByTestId('party-host')).not.toContainText('袜子');
  await host.getByTestId('party-replay').click();
  await host.getByTestId('party-hint-hanzi').click();
  await expect(host.getByTestId('party-hints-shown')).toContainText('把袜子放在头上。');
  await expect(host.getByTestId('party-hints-shown')).not.toContainText('sock');
  // Nobody can fail him before he has moved.
  await expect(judge.getByTestId('party-vote-no')).toBeDisabled();
  await host.getByTestId('party-done').click();
  await expect(judge.getByTestId('party-vote-no')).toBeEnabled();
  await judge.getByTestId('party-vote-yes').click();
  await expect(boss.getByTestId('party-vote-yes')).toHaveAttribute('aria-pressed', 'false');
  await boss.getByTestId('party-vote-no').click();
  for (const p of [host, boss, judge]) await expect(p.getByTestId('party-reveal')).toHaveAttribute('data-verdict', 'yes', { timeout: 10000 });
  await expect(host.getByTestId('party-notes')).toContainText('Bǎ wàzi fàng zài tóu shàng.');
  await expect(judge.getByTestId('party-guest')).not.toContainText('袜子');
  // + Add as card: his side only.
  await expect(judge.getByTestId('party-add')).toHaveCount(0);
  await host.getByTestId('party-add').click();
  await expect(host.getByTestId('add-chunk-modal')).toContainText('把袜子放在头上。');
  await host.keyboard.press('Escape');
  if (await host.getByTestId('add-chunk-modal').count()) await host.locator('.add-chunk-backdrop').click({ position: { x: 5, y: 5 } });

  // A phone reloads in the middle: the same seat, no name asked.
  await judge.reload();
  await expect(state(judge)).not.toHaveAttribute('data-state', /intro|connecting/, { timeout: 20000 });

  // The scores and the awards; then the other game, without scanning again.
  await host.getByTestId('party-menu').click();
  await host.getByTestId('party-finish').click();
  for (const p of [host, boss, judge]) await expect(p.getByTestId('party-awards')).toBeVisible({ timeout: 15000 });
  await expect(host.getByTestId('party-keep')).toContainText('把袜子放在头上。');
  await host.getByTestId('party-other').click();

  // ── 🎬 Bad subtitles ──
  await expect(state(host)).toHaveAttribute('data-state', 'ready');
  const secret = await host.getByTestId('party-secret').locator('.pt-secret-main b').innerText();
  const zh = await host.getByTestId('party-secret').locator('.pt-secret-main .zh').innerText();
  await expect(ana.page.getByText('Only Jerome’s phone listens')).toBeVisible();
  await ben.page.getByTestId('party-kids').click();
  await host.getByTestId('party-talk').click();
  await expect(host.getByTestId('party-mic')).toHaveAttribute('data-mic', 'listening');
  await say(host, '这个东西', false);
  await expect(ana.page.getByTestId('party-subtitles')).toContainText('this thing');
  await say(host, '这个东西很大，我很喜欢。');
  await expect(ana.page.getByTestId('party-subtitles')).toContainText('this thing very big, I very like.');
  await say(host, `它是${zh}。`);
  for (const p of [ana.page, ben.page]) await expect(p.getByTestId('party-subtitles')).toContainText('it is 🚨 CHEATING.');
  await ana.page.getByTestId('party-guess').fill('wheelbarrow');
  await ana.page.getByTestId('party-guess').press('Enter');
  for (const p of [host, ben.page]) await expect(p.getByTestId('party-guesses')).toContainText('wheelbarrow');
  await expect(ben.page.getByTestId('party-picture')).toHaveCount(6);
  await expect(ana.page.getByTestId('party-guest')).not.toContainText(zh);
  await ana.page.getByTestId('party-guess').fill(` The ${secret.toUpperCase()}s `);
  await ana.page.getByTestId('party-guess-send').click();
  for (const p of [host, ana.page, ben.page]) await expect(p.getByTestId('party-reveal')).toHaveAttribute('data-verdict', 'guessed', { timeout: 10000 });
  await expect(ben.page.getByTestId('party-funniest')).toContainText('CHEATING');
  // His notes: what he said, and (a moment later) a better way. Not theirs.
  await expect(host.getByTestId('party-said')).toContainText('这个东西很大，我很喜欢。');
  await expect(host.getByTestId('party-said')).toContainText('A better way', { timeout: 15000 });
  await expect(ana.page.getByTestId('party-said')).toHaveCount(0);
  await host.getByTestId('party-next').click();
  await expect(state(host)).toHaveAttribute('data-state', 'ready');

  // The end: every page is told, the link is dead.
  await host.getByTestId('party-menu').click();
  await host.getByTestId('party-close').click();
  for (const p of [ana.page, ben.page]) await expect(state(p)).toHaveAttribute('data-state', 'over', { timeout: 15000 });
  const late = await browser.newContext({ viewport: PHONE });
  const latePage = await late.newPage();
  await latePage.goto(new URL(link).pathname + new URL(link).hash);
  await expect(latePage.getByText('This party is over')).toBeVisible({ timeout: 20000 });
  // The family's pages asked the API for nothing but the way in.
  expect([...new Set([...ana.calls, ...ben.calls])]).toEqual(['POST /api/party/join']);
});

test('one phone between them, and a phone that joins late', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const host = await openHost(browser, request);
  await host.goto('/party-games');
  await host.getByTestId('party-create').click();
  const link = (await host.getByTestId('party-copy').getAttribute('data-link'))!;
  const one = await openGuest(browser, link, 'The family');
  await expect(one.page.getByText('Only one phone? Pass it round')).toBeVisible();
  await host.getByTestId('party-level-harder').click();
  await host.getByTestId('party-start').click();
  await expect(state(one.page)).toHaveAttribute('data-state', 'build-mine');
  await one.page.getByTestId('party-random').click();
  await one.page.getByTestId('party-send').click();
  await expect(state(host)).toHaveAttribute('data-state', 'act', { timeout: 20000 });
  const late = await openGuestLate(browser, link);
  await expect(state(late)).toHaveAttribute('data-state', 'act');
  await host.getByTestId('party-done').click();
  await one.page.getByTestId('party-vote-close').click();
  await late.getByTestId('party-vote-close').click();
  await expect(host.getByTestId('party-reveal')).toHaveAttribute('data-verdict', 'close', { timeout: 15000 });
  // His phone reloads: the party is still there.
  await host.reload();
  await expect(host.getByTestId('party-reveal')).toBeVisible({ timeout: 20000 });
});

test('his page reloads while he talks, a phone is removed and the link replaced in the middle of a game', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const host = await openHost(browser, request);
  await host.goto('/party-games');
  await host.getByTestId('party-create').click();
  const link = (await host.getByTestId('party-copy').getAttribute('data-link'))!;
  const ana = await openGuest(browser, link, 'Ana');
  const ben = await openGuest(browser, link, 'Ben');
  await host.getByTestId('party-game-subs').click();
  await host.getByTestId('party-start').click();
  await host.getByTestId('party-talk').click();
  const read = ana.page.getByTestId('party-subtitles');
  await say(host, '这个东西很大。');
  await expect(read).toContainText('this thing very big.');
  await say(host, '我很喜欢。');
  await expect(read).toContainText('I very like.');

  // The page starts again in the middle of his turn: what he says next still arrives, after what was there.
  await host.reload();
  await expect(host.getByTestId('party-mic')).toHaveAttribute('data-mic', 'listening', { timeout: 20000 });
  await say(host, '你也喜欢。');
  await expect(read).toContainText('you also like.');
  await expect(read).toContainText('this thing very big.');

  // ⋯ in the middle of the game: a phone is removed, and the link it came by replaced.
  await host.getByTestId('party-menu').click();
  await expect(host.getByTestId('party-player')).toHaveCount(2);
  await host.getByRole('button', { name: 'Remove Ben' }).click();
  await expect(host.getByTestId('party-player')).toHaveCount(1);
  await expect(ben.page.getByText('You’ve left the party')).toBeVisible({ timeout: 15000 });
  await host.getByTestId('party-invite-more').click();
  await host.getByTestId('party-renew-link').click();
  await expect(host.getByText('Phones already in stay in')).toBeVisible();
  const fresh = (await host.getByTestId('party-copy').getAttribute('data-link'))!;
  expect(fresh).not.toBe(link);
  // The old link is dead for the removed phone; the one that stayed comes back by its own seat, the new link lets anyone in.
  await ben.page.reload();
  await expect(ben.page.getByText('This party is over')).toBeVisible({ timeout: 20000 });
  await ana.page.reload();
  await expect(state(ana.page)).toHaveAttribute('data-state', 'talk', { timeout: 20000 });
  const back = await openGuestLate(browser, fresh);
  await expect(state(back)).toHaveAttribute('data-state', 'talk', { timeout: 20000 });

  // No answer from the server: the phone keeps its seat and offers another try.
  await ana.page.route('**/api/party/join', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"busy"}' }));
  await ana.page.reload();
  await expect(ana.page.getByText('Can’t get in')).toBeVisible({ timeout: 20000 });
  await ana.page.unroute('**/api/party/join');
  await ana.page.getByRole('button', { name: 'Try again' }).click();
  await expect(state(ana.page)).toHaveAttribute('data-state', 'talk', { timeout: 20000 });
});

async function openGuestLate(browser: Browser, link: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: PHONE });
  const page = await ctx.newPage();
  const url = new URL(link);
  await page.goto(`${url.pathname}${url.hash}`);
  await page.getByTestId('party-name').fill('Late');
  await page.getByTestId('party-join').click();
  return page;
}
