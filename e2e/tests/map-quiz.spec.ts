/**
 * 🌍 Map quiz (docs/MAP_QUIZ.md): the public page plays for a signed-out visitor — no account, no API calls.
 * Name a few US states, give up, copy the score; then play the Daily and copy its score.
 */
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Region { id: string; name: string }
const usa = JSON.parse(readFileSync(join(__dirname, '..', '..', 'shared', 'data', 'map-quiz', 'usa.json'), 'utf8')) as { regions: Region[] };
const nameOf = (id: string) => usa.regions.find((r) => r.id === id)!.name;
const wrongFor = (id: string) => usa.regions.find((r) => r.id !== id && r.id !== 'US-DC')!.name;

test.use({ viewport: { width: 412, height: 915 } });

async function clipboard(page: Page): Promise<string> {
  return page.evaluate(() => navigator.clipboard.readText());
}

test('the public Map quiz: name them all, give up, share; then the Daily', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // The share sheet would open on a phone; here the score goes to the clipboard.
  await page.addInitScript(() => {
    try {
      Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true });
    } catch {
      // never
    }
  });
  const apiCalls: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) apiCalls.push(r.url());
  });

  await page.goto('/maps/usa');
  await expect(page.getByTestId('mq-country-home')).toBeVisible();
  await expect(page).toHaveURL(/\/maps\/usa$/);
  await expect(page.locator('[data-testid="mq-preview-map"] path[data-region]')).toHaveCount(51);

  // ---- Name them all
  await page.getByTestId('mq-play-all').click();
  await expect(page.getByTestId('mq-all-game')).toBeVisible();
  const input = page.getByTestId('mq-input');
  for (const name of ['Texas', 'california', 'New York']) {
    await input.pressSequentially(name);
    await expect(input).toHaveValue('');
  }
  await expect(page.getByTestId('mq-count')).toHaveText('3 / 50');
  await expect(page.locator('[data-region="US-TX"]').first()).toHaveAttribute('data-mark', 'unaided');
  await expect(page.getByTestId('mq-feedback')).toContainText('New York');

  // Not a state: a gentle no, the box clears.
  await input.fill('Atlantis');
  await input.press('Enter');
  await expect(page.getByTestId('mq-feedback')).toContainText("isn't one of USA's states");

  // A hint: a region flashes and its first letter shows.
  await page.getByTestId('mq-hint').click();
  await expect(page.locator('[data-hint="true"]')).toHaveCount(1);
  await expect(page.getByTestId('mq-feedback')).toContainText('💡');
  const hinted = (await page.locator('[data-hint="true"]').getAttribute('data-region'))!;
  await input.pressSequentially(nameOf(hinted));
  await expect(page.locator(`[data-region="${hinted}"]`).first()).toHaveAttribute('data-mark', 'hinted');
  await expect(page.getByTestId('mq-count')).toHaveText('4 / 50');

  // Hints until the whole name shows: it can be typed to fill it in, but it counts as missed.
  const feedback = page.getByTestId('mq-feedback');
  let presses = 1;
  for (; presses <= 30; presses++) {
    await page.getByTestId('mq-hint').click();
    await expect(feedback).toContainText('💡');
    if ((await feedback.innerText()).includes('the whole name, so it counts as missed')) break;
  }
  const shown = (await page.locator('[data-hint="true"]').getAttribute('data-region'))!;
  await expect(feedback).toContainText(nameOf(shown));
  await input.pressSequentially(nameOf(shown));
  await expect(feedback).toContainText('filled in, counts as missed');
  await expect(page.locator(`[data-region="${shown}"]`).first()).toHaveAttribute('data-mark', 'missed');
  await expect(page.getByTestId('mq-count')).toHaveText('4 / 50');

  // Give up (a second tap confirms).
  await page.getByTestId('mq-give-up').click();
  await page.getByTestId('mq-give-up').click();
  await expect(page.getByTestId('mq-all-summary')).toBeVisible();
  await expect(page.getByTestId('mq-result-score')).toContainText('4');
  await expect(page.locator('[data-testid="mq-summary-map"] [data-mark="missed"]')).toHaveCount(46);
  await expect(page.getByTestId('mq-missed-list').locator('li')).toHaveCount(46);
  await page.getByTestId('mq-copy-score').click();
  await expect(page.getByTestId('mq-toast')).toContainText('copied');
  const allText = await clipboard(page);
  expect(allText).toContain('🗺️ Map Quiz · USA · Name them all');
  expect(allText).toContain(`4/50 · ${presses + 1} hints`);
  expect(allText).toMatch(/\/maps\/usa$/);

  // ---- The Daily
  await page.getByTestId('mq-to-daily').click();
  await expect(page.getByTestId('mq-daily-game')).toBeVisible();
  const target = async () => (await page.locator('[data-mark="target"]').first().getAttribute('data-region'))!;
  for (let i = 0; i < 10; i++) {
    await expect(page.getByTestId('mq-daily-progress')).toHaveText(`${i + 1} / 10`);
    const id = await target();
    if (i === 0 || i === 1) {
      await input.pressSequentially(nameOf(id)); // 🟩
    } else if (i === 2) {
      await input.fill(wrongFor(id));
      await input.press('Enter');
      await expect(page.getByTestId('mq-feedback')).toContainText('tries left');
      await input.pressSequentially(nameOf(id)); // 🟨
    } else if (i === 3) {
      // Hints until the whole name shows: typing it moves on, but it's 🟥.
      const said = page.getByTestId('mq-feedback');
      for (let n = 0; n < 30; n++) {
        await page.getByTestId('mq-hint').click();
        if ((await said.innerText()).includes('counts as missed')) break;
      }
      await input.pressSequentially(nameOf(id));
      await expect(said).toContainText('Filled in, counts as missed');
    } else {
      await page.getByTestId('mq-skip').click(); // 🟥
    }
    // Right answers move on by themselves; Next only hurries it (it may already have gone).
    await page.getByTestId('mq-next').click({ timeout: 1000 }).catch(() => {});
  }
  await expect(page.getByTestId('mq-daily-summary')).toBeVisible();
  await expect(page.getByTestId('mq-daily-squares')).toHaveText('🟩🟩🟨🟥🟥🟥🟥🟥🟥🟥');
  await page.getByTestId('mq-copy-score').click();
  const dailyText = await clipboard(page);
  expect(dailyText).toMatch(/^🗺️ Map Quiz · USA · Daily \d{4}-\d{2}-\d{2}\n🟩🟩🟨🟥🟥🟥🟥🟥🟥🟥 3\/10 · \d+:\d{2}\n.*\/maps\/usa$/);

  // Remembered on this device: the best and today's Daily.
  await page.goto('/maps/usa');
  await expect(page.getByTestId('mq-play-all')).toContainText('Your best: 4/50');
  await expect(page.getByTestId('mq-play-daily')).toContainText('Played');
  await page.goto('/maps');
  await expect(page.getByTestId('mq-streak')).toContainText('1-day');

  // No account, no API: nothing was asked of the server.
  expect(apiCalls).toEqual([]);
});

test('the Map quiz picker, China in 汉字 and pinyin', async ({ page }) => {
  await page.goto('/maps');
  await expect(page.getByTestId('mq-picker')).toBeVisible();
  await page.getByTestId('mq-country-china').click();
  await expect(page).toHaveURL(/\/maps\/china$/);
  await page.getByTestId('mq-play-all').click();
  const input = page.getByTestId('mq-input');
  for (const name of ['广东省', 'Tibet', 'sichuan', 'Inner Mongolia']) {
    await input.pressSequentially(name);
    await expect(input).toHaveValue('');
  }
  await expect(page.getByTestId('mq-count')).toHaveText('4 / 34');
  await expect(page.locator('[data-region="xizang"]').first()).toHaveAttribute('data-mark', 'unaided');
  await page.goBack();
  await expect(page.getByTestId('mq-country-home')).toBeVisible();
});
