import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/auth';
import { kitchenPicture } from './fixtures/kitchen-scene';

/**
 * 🌍 Name It (docs/NAME_IT.md), end to end: one tap on a photo gives the link; a friend who opens it at once waits, and it
 * turns into the game by itself; the wrong thing is taken out under the same link; a friend without an account plays it in
 * two languages, shares, sees the answers, practises — and the link is turned off.
 * No model is called: the worker's stand-ins find and name the things of the drawn kitchen.
 */

const say = async (page: Page, word: string) => {
  await page.getByTestId('ni-input').fill(word);
  await page.keyboard.press('Enter');
};
const count = (page: Page) => page.getByTestId('ni-count');

test('a photo becomes a link at once, the link becomes the game by itself; a thing taken out; played in two languages; turned off', async ({ authenticatedPage: maker, browser }) => {
  test.setTimeout(180_000);
  // ---- making it: one tap, and the next screen has the link, long before the game is there
  await maker.setViewportSize({ width: 412, height: 915 });
  await maker.gotoAuthenticated('/picture-hunt?new=game');
  await maker.locator('input[type=file]').setInputFiles({ name: 'kitchen.jpg', mimeType: 'image/jpeg', buffer: await kitchenPicture(browser) });
  await maker.locator('#ph-caption').fill('Kitchen (slow 12)'); // the stand-in takes its time, like the real thing
  await expect(maker.getByText('Anyone with the link can see this photo.')).toBeVisible();
  await maker.getByTestId('ph-for-friends').click();
  await expect(maker).toHaveURL(/\/picture-hunt\/[^/]+\/game$/);
  await expect(maker.getByTestId('nm-link')).toHaveText(/\/name-it\/[a-zA-Z0-9]{20}$/, { timeout: 5_000 });
  await expect(maker.getByTestId('nm-making')).toContainText('You can send the link now');
  const url = await maker.getByTestId('nm-link').innerText();
  const path = new URL(url).pathname;
  const makersPage = maker.url();
  await maker.goto('about:blank'); // nobody's phone is needed from here

  // ---- a friend opens it straight away, with nothing: no account, no cookies
  const early = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const waiting = await early.newPage();
  await waiting.goto(path);
  await expect(waiting.getByTestId('ni-waiting-making')).toContainText('being prepared');
  await expect(waiting.getByTestId('ni-start-button')).toBeDisabled();
  const said = await waiting.request.get(`/api${path}`);
  expect(said.status()).toBe(202);
  expect(await said.json()).toEqual({ state: 'making' });
  expect((await waiting.request.get(`/api${path}/picture`)).status()).toBe(404);
  await waiting.getByTestId('ni-lang-ko').click();
  await waiting.evaluate(() => { (window as unknown as { same: boolean }).same = true; });
  await expect(waiting.getByTestId('ni-start-button')).toHaveText('Start in Korean', { timeout: 60_000 });
  expect(await waiting.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true); // no reload
  await expect(waiting.getByTestId('ni-start')).toContainText('14 things');
  await waiting.getByTestId('ni-start-button').click();
  await expect(count(waiting)).toHaveText('0/14');
  await early.close();

  // ---- the maker takes the wrong thing out: the same link
  await maker.gotoAuthenticated(new URL(makersPage).pathname);
  await expect(maker.getByTestId('nm-live')).toContainText('14 things to name, in 6 languages');
  await maker.getByTestId('nm-edit').click();
  await expect(maker.getByTestId('nm-save')).toHaveText('Nothing changed');
  await maker.locator('.nm-thing', { hasText: 'lamp' }).click();
  await maker.getByTestId('nm-save').click();
  await expect(maker.getByTestId('nm-live')).toContainText('13 things to name');
  await expect(maker.getByTestId('nm-link')).toHaveText(url);

  // ---- another friend plays that one
  const friend = await browser.newContext({ viewport: { width: 412, height: 915 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await friend.newPage();
  const asked: string[] = [];
  page.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api/')) asked.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await page.goto(path);
  await expect(page.getByTestId('ni-start')).toContainText('13 things');
  await expect(page.getByTestId('ni-start-button')).toBeDisabled();
  await page.getByTestId('ni-lang-es').click();
  await page.getByTestId('ni-start-button').click();
  await expect(count(page)).toHaveText('0/13');
  await expect(page.getByTestId('ni-clock')).toHaveText(/^(2:00|1:5\d)$/);
  // Everything a player needs is here now: the rest works without a network.
  await friend.setOffline(true);
  await say(page, 'taza');
  await expect(count(page)).toHaveText('1/13');
  await expect(page.getByTestId('ni-said')).toContainText('la taza');
  await say(page, 'el ventana');
  await expect(page.getByTestId('ni-said')).toContainText('it’s la');
  await say(page, 'ARBOL');
  await expect(count(page)).toHaveText('2/13');
  await expect(page.getByTestId('ni-input')).toHaveValue('ARBOL');
  await say(page, 'taza');
  await expect(page.getByTestId('ni-said')).toContainText('you have this one');
  await say(page, 'botela');
  await expect(page.getByTestId('ni-said')).toContainText('la botella');
  await page.getByTestId('ni-done').click();

  await expect(page.getByTestId('ni-score')).toContainText('3/13');
  await page.getByTestId('ni-copy').click();
  await expect(page.getByTestId('ni-copy')).toHaveText('✓ Copied');
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  expect(shared.split('\n')[0]).toBe('🔎 Name It · 🇪🇸 Spanish');
  expect(shared).toContain('3/13');
  expect((shared.match(/🟩/gu) ?? []).length).toBe(3);
  expect((shared.match(/⬜/gu) ?? []).length).toBe(10);
  expect(shared.split('\n').at(-1)).toBe(url);
  for (const word of ['taza', 'ventana', 'cup', 'gato']) expect(shared).not.toContain(word);
  const answers = page.getByTestId('ni-answers').getByRole('listitem');
  await expect(answers).toHaveCount(13);
  await expect(answers.filter({ hasText: 'el gato' })).toContainText('missed');
  await expect(answers.filter({ hasText: 'la taza' })).toContainText('found');
  await expect(page.getByTestId('ni-answers')).not.toContainText('lámpara');

  // ---- practice: hints that grow, and a word that was shown comes round again
  await page.getByTestId('ni-practice-missed').click();
  await expect(page.getByTestId('ni-left')).toHaveText('10 to go');
  const hint = page.getByTestId('ni-hint-button');
  await hint.click();
  await expect(page.getByTestId('ni-hint')).toContainText('glowing');
  await hint.click();
  await expect(page.getByTestId('ni-hint')).toContainText('clock');
  await hint.click();
  await expect(page.getByTestId('ni-hint')).toContainText('el r');
  await hint.click();
  await expect(page.getByTestId('ni-hint')).toContainText('el reloj');
  await say(page, 'reloj');
  await expect(page.getByTestId('ni-said')).toContainText('comes round once more');
  await expect(page.getByTestId('ni-left')).toHaveText('10 to go');
  for (const word of ['libro', 'planta', 'silla', 'mesa', 'manzana', 'pan', 'gato', 'pared', 'suelo', 'reloj']) await say(page, word);
  await expect(page.getByTestId('ni-learned')).toContainText('New words you learned');
  await expect(page.getByTestId('ni-learned').getByRole('listitem').first()).toContainText('el reloj');

  // ---- again, in Japanese: every way of writing it; the language is remembered
  await page.getByTestId('ni-other').click();
  await page.getByTestId('ni-lang-ja').click();
  await page.getByTestId('ni-start-button').click();
  for (const [i, word] of ['コップ', 'isu', 'まど', '猫', 'tokē', 'ringo', 'hon', 'びん', 'teeburu', 'パン', 'かべ', 'yuka', 'shokubutu'].entries()) {
    await say(page, word);
    if (i < 12) await expect(count(page), word).toHaveText(`${i + 1}/13`);
  }
  await expect(page.getByTestId('ni-score')).toContainText('13/13');
  await expect(page.getByTestId('ni-share-text')).toContainText('👑 13/13');
  // Playing asked the server for the game and its picture, and nothing else.
  expect([...new Set(asked)]).toEqual([`GET /api${path}`, `GET /api${path}/picture`]);
  await friend.setOffline(false);
  await page.goto(path);
  await expect(page.getByTestId('ni-start').getByRole('button').first()).toContainText('日本語');
  await expect(page.getByTestId('ni-lang-ja')).toContainText('best 13/13');
  await expect(page.getByTestId('ni-start-button')).toHaveText('Start in Japanese');

  // ---- the maker turns it off
  await maker.getByTestId('nm-off').click();
  await maker.getByTestId('nm-off-yes').click();
  await expect(maker.getByText('This picture is private again')).toBeVisible();
  const gone = await browser.newContext();
  const later = await gone.newPage();
  await later.goto(path);
  await expect(later.getByTestId('ni-gone')).toBeVisible();
  expect((await later.request.get(`/api${path}`)).status()).toBe(404);
  expect((await later.request.get(`/api${path}/picture`)).status()).toBe(404);
  await gone.close();
  await friend.close();
});

test('the clock: two minutes, back to two with every right answer, and over when it is over', async ({ page, testUser, request, browser }) => {
  test.setTimeout(90_000);
  const api = `${process.env.E2E_API_URL || 'http://localhost:8787'}/api`;
  const headers = { Authorization: `Bearer ${testUser.sessionToken}` };
  const up = await request.post(`${api}/picture-hunts/upload`, { headers: { ...headers, 'Content-Type': 'image/png' }, data: await kitchenPicture(browser, 'png') });
  const { hunt } = await up.json();
  const poll = async (path: string, get: (b: { hunt?: { status: string }; game?: { status: string } }) => string | undefined) => {
    await expect.poll(async () => get(await (await request.get(`${api}${path}`, { headers })).json()), { timeout: 40_000 }).toBe('ready');
  };
  await poll(`/picture-hunts/${hunt.id}`, (b) => b.hunt?.status);
  expect((await request.post(`${api}/picture-hunts/${hunt.id}/game`, { headers, data: { object_ids: ['o1', 'o6', 'o7', 'o8', 'o12'], public: true } })).status()).toBe(202);
  await poll(`/picture-hunts/${hunt.id}/game`, (b) => b.game?.status);
  const { game } = await (await request.get(`${api}/picture-hunts/${hunt.id}/game`, { headers })).json();

  await page.clock.install({ time: new Date('2026-06-01T03:30:00Z') });
  await page.goto(new URL(game.url).pathname);
  await page.getByTestId('ni-lang-de').click();
  await page.getByTestId('ni-start-button').click();
  await page.clock.runFor(90_000);
  await expect(page.getByTestId('ni-clock')).toHaveText(/^0:(30|29|28)$/);
  await say(page, 'Katze');
  await expect(page.getByTestId('ni-clock')).toHaveText(/^(2:00|1:5\d)$/);
  // The phone sleeps for an hour.
  await page.clock.fastForward(3_600_000);
  await expect(page.getByTestId('ni-result')).toContainText('Time’s up!');
  await expect(page.getByTestId('ni-score')).toContainText('1/5');
});

test('the plain page says what this is', async ({ page }) => {
  await page.goto('/name-it');
  await expect(page.getByTestId('ni-about')).toContainText('no account, nothing to install');
  await expect(page.getByRole('link', { name: /Make one/ })).toHaveAttribute('href', '/picture-hunt?new=game');
});
