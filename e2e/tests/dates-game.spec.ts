import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { dateItem, type DateItem, type DatesLevel } from '../../shared/dates';

/**
 * 📅 Dates by ear (docs/DATES_GAME.md): More → Practice → the setup (1 min, level 1) → 3-2-1 → the round. Each item
 * plays a practice-TTS clip (mocked here: E2E is hermetic) and the tappable picker takes the date: one right (✓, it
 * moves on by itself), one wrong (✗ with the answer: hanzi, pinyin, the date; Next →), then ✕ ends the round → the end
 * screen (score, accuracy, new best, the miss with ▶). `?seed=` makes the items a known sequence
 * (dateItem(level, seed + n)) so the spec knows the answers. Level 2 checks the year + weekday grids.
 *
 * DATES_SHOTS=<dir> also saves phone-size screenshots there (PR screenshots).
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.DATES_SHOTS;

test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

function silentWav(seconds: number, rate = 8000): Buffer {
  const samples = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples * 2, 40);
  return buf;
}
const CLIP = silentWav(0.5);

async function signIn(request: APIRequestContext, page: Page) {
  const email = `dates-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Jerome' } });
  expect(res.ok()).toBeTruthy();
  const { session_token } = (await res.json()) as { session_token: string };
  const texts: string[] = [];
  await page.route('**/api/practice/tts', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}') as { text: string; voice_id?: string };
    texts.push(body.text);
    await route.fulfill({ json: { audio_base64: CLIP.toString('base64'), content_type: 'audio/wav' } });
  });
  await page.goto(`/?session_token=${session_token}`);
  await page.locator('.header').waitFor({ timeout: 30_000 });
  return texts;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(900); // let the button / badge transitions settle
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function pick(page: Page, item: DateItem, wrongDay = false) {
  const a = item.answer;
  if (a.year !== null) {
    await page.getByTestId(`dp-decade-${Math.floor(a.year / 10) * 10}`).click();
    await page.getByTestId(`dp-year-digit-${a.year % 10}`).click();
  }
  await page.getByTestId(`dp-month-${a.month}`).click();
  await page.getByTestId(`dp-day-${wrongDay ? (a.day % 28) + 1 : a.day}`).click();
  if (a.weekday !== null) await page.getByTestId(`dp-weekday-${a.weekday}`).click();
}

async function startRound(page: Page, level: DatesLevel, seed: number) {
  await page.goto(`/practice/dates?seed=${seed}`);
  await page.getByTestId('dates-duration-60').click();
  await page.getByTestId(`dates-level-${level}`).click();
  await shot(page, `01-setup-level${level}`);
  await page.getByTestId('dates-start').click();
  await expect(page.getByTestId('dates-countdown')).toBeVisible();
  await expect(page.getByTestId('dates-item')).toBeVisible({ timeout: 15_000 });
}

test('a 1-minute round: one right, one wrong, the end screen', async ({ page, request }) => {
  const texts = await signIn(request, page);
  await page.goto('/more');
  await expect(page.getByRole('link', { name: /Dates by ear/ })).toBeVisible();
  await page.getByRole('link', { name: /Dates by ear/ }).click();
  await expect(page).toHaveURL(/\/practice\/dates$/);

  const SEED = 500;
  await startRound(page, 1, SEED);
  const first = dateItem(1, SEED);
  const second = dateItem(1, SEED + 1);
  await expect(page.getByTestId('dates-item')).toHaveAttribute('data-item-key', first.key);
  await expect(page.getByTestId('dates-clock')).toContainText(/[01]:\d\d/);
  // The clip came from the practice TTS, and the next ones are fetched ahead.
  await expect.poll(() => texts.includes(first.hanzi)).toBe(true);
  await expect.poll(() => texts.length).toBeGreaterThan(3);

  await expect(page.getByTestId('dates-check')).toBeDisabled();
  await pick(page, first);
  await shot(page, '02-item-picker');
  await page.getByTestId('dates-check').click();
  await expect(page.getByTestId('dates-right')).toBeVisible();
  await expect(page.getByTestId('dates-right')).toContainText(first.hanzi);
  await expect(page.getByTestId('dates-tally')).toContainText('✓ 1');
  await shot(page, '03-right');

  // A right answer moves on by itself.
  await expect(page.getByTestId('dates-item')).toHaveAttribute('data-item-key', second.key, { timeout: 5_000 });
  await pick(page, second, true);
  await page.getByTestId('dates-check').click();
  const wrong = page.getByTestId('dates-wrong');
  await expect(wrong).toBeVisible();
  await expect(wrong).toContainText(second.hanzi);
  await expect(wrong).toContainText(second.pinyin);
  await expect(wrong).toContainText(`${second.answer.day}`);
  await shot(page, '04-wrong');
  await page.getByTestId('dates-next').click();
  await expect(page.getByTestId('dates-item')).toHaveAttribute('data-item-key', dateItem(1, SEED + 2).key);

  await page.getByRole('button', { name: 'End the round' }).click();
  const done = page.getByTestId('dates-done');
  await expect(done).toBeVisible();
  await expect(page.getByTestId('dates-score')).toContainText('1 / 2');
  await expect(done).toContainText('50% right');
  await expect(page.getByTestId('dates-new-best')).toBeVisible();
  await expect(page.getByTestId('dates-miss')).toHaveCount(1);
  await expect(page.getByTestId('dates-miss')).toContainText(second.hanzi);
  await shot(page, '05-end');

  // The best is kept on the device for this level + duration.
  await page.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByTestId('dates-best')).toContainText('1 right');
});

test('level 2 asks the year and the weekday', async ({ page, request }) => {
  await signIn(request, page);
  // The first seed whose level-2 item says a year AND a weekday.
  let seed = 700;
  while (dateItem(2, seed).answer.year === null || dateItem(2, seed).answer.weekday === null) seed++;
  const item = dateItem(2, seed);
  await startRound(page, 2, seed);
  await expect(page.getByTestId('dates-item')).toHaveAttribute('data-item-key', item.key);
  await expect(page.getByTestId(`dp-weekday-1`)).toBeVisible();
  await pick(page, item);
  await shot(page, '06-level2-picker');
  await page.getByTestId('dates-check').click();
  await expect(page.getByTestId('dates-right')).toBeVisible();
  await expect(page.getByTestId('dates-right')).toContainText(String(item.answer.year));
});
