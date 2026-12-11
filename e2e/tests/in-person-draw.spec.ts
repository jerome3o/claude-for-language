import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * ✏️ Draw what I say (我说你画) in person (docs/IN_PERSON_GAMES.md + docs/VIDEO_CALLS.md "Draw what I say"): the learner
 * hosts and describes the picture on his phone; the guest opens the public link and draws with a finger (colours, undo,
 * clear). The host never sees the drawing until Done; then both see the picture and the drawing side by side, the host
 * ticks what came out right and the score follows on both phones; the next picture starts with an empty canvas.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};
const PHONE = { width: 412, height: 915 };

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'], ...LAUNCH },
});

async function seedHost(request: APIRequestContext): Promise<string> {
  const email = `dw-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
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

async function stroke(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.getByTestId('draw-canvas').boundingBox())!;
  const at = ([x, y]: [number, number]) => [box.x + (x / 1000) * box.width, box.y + (y / 750) * box.height] as const;
  const [ax, ay] = at(from);
  const [bx, by] = at(to);
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move((ax + bx) / 2, (ay + by) / 2 + 10, { steps: 6 });
  await page.mouse.move(bx, by, { steps: 6 });
  await page.mouse.up();
}

test('draw what I say in person: the guest draws on their phone, the host describes, compares and ticks', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const host = await openHost(browser, await seedHost(request));
  await host.goto('/in-person');
  await host.getByTestId('in-person-pick').click();
  await host.getByTestId('games-search').fill('draw-things-places');
  await host.locator('[data-testid="activity-picker-row"][data-activity="draw-things-places"]').click();
  await expect(host.getByTestId('in-person-setup')).toBeVisible();
  await host.getByTestId('in-person-record').uncheck();
  await host.getByTestId('in-person-start').click();
  await expect(host.getByTestId('in-person-game')).toHaveAttribute('data-state', 'waiting', { timeout: 20000 });
  const link = (await host.getByTestId('in-person-link').getAttribute('data-link'))!;

  const guest = await openGuest(browser, link);
  await expect(guest.getByTestId('play-intro')).toBeVisible({ timeout: 60000 });
  await guest.getByTestId('play-name').fill('Li');
  await guest.getByTestId('play-ready').click();

  // The host describes (he sees the picture, never the canvas); the guest draws (never the picture).
  await expect(host.getByTestId('draw-view')).toHaveAttribute('data-view', 'describer', { timeout: 20000 });
  await expect(guest.getByTestId('draw-view')).toHaveAttribute('data-view', 'drawer');
  await expect(host.getByTestId('draw-scene')).toBeVisible();
  await expect(host.getByTestId('draw-canvas')).toHaveCount(0);
  await expect(guest.getByTestId('draw-scene')).toHaveCount(0);

  // Draw: a red line, a green one, take the green back — the host sees the count, not the lines.
  await guest.getByTestId('draw-colour-red').click();
  await stroke(guest, [700, 80], [900, 200]);
  await expect(guest.getByTestId('draw-canvas')).toHaveAttribute('data-strokes', '1', { timeout: 10000 });
  await guest.getByTestId('draw-colour-green').click();
  await stroke(guest, [100, 500], [300, 700]);
  await expect(guest.getByTestId('draw-canvas')).toHaveAttribute('data-strokes', '2', { timeout: 10000 });
  await expect(host.getByTestId('draw-status')).toContainText('2 strokes so far');
  await guest.getByTestId('draw-undo').click();
  await expect(host.getByTestId('draw-status')).toContainText('1 stroke so far', { timeout: 10000 });

  // Done: the picture and the drawing side by side on both phones; the host ticks, the score follows on both.
  await guest.getByTestId('draw-done-drawer').click();
  for (const p of [host, guest]) {
    await expect(p.getByTestId('draw-result-scene')).toBeVisible({ timeout: 10000 });
    await expect(p.getByTestId('draw-result-drawing').locator('polyline')).toHaveCount(1);
    await expect(p.getByTestId('draw-score')).toHaveText('0 / 7 right');
  }
  await expect(guest.locator('[data-testid="draw-tick"][data-id="sun:what"]')).toBeDisabled();
  for (const id of ['sun:what', 'sun:where', 'cat:what']) await host.locator(`[data-testid="draw-tick"][data-id="${id}"]`).click();
  for (const p of [host, guest]) await expect(p.getByTestId('draw-score')).toHaveText('3 / 7 right', { timeout: 10000 });
  await expect(host.getByTestId('activity-stars')).toHaveAttribute('data-stars', '1');
  await expect(host.getByTestId('draw-key')).toContainText('右上角有一个太阳。');

  // The next picture: an empty canvas.
  await host.getByTestId('activity-next').click();
  await expect(guest.getByTestId('draw-canvas')).toHaveAttribute('data-strokes', '0', { timeout: 10000 });
  host.once('dialog', (d) => void d.accept());
  await host.getByTestId('in-person-end').click();
  await expect(guest.getByTestId('play-ended')).toBeVisible({ timeout: 15000 });
  await expect(host.getByTestId('in-person-result')).toContainText('3 / 7 drawn right', { timeout: 15000 });
});
