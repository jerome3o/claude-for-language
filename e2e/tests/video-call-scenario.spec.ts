import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';
import { pickGame } from './fixtures/games-menu';

/**
 * 🎬 Scenario games — docs/VIDEO_CALLS.md "In-call activities → Scenario games".
 * Two people in one call play 🧋 点奶茶: the student has an English-only card (EN by default; 中文 on his
 * switch) and notes what the shop assistant tells him; the tutor has the Chinese console and notes his order.
 * ✓ Check marks every field on both screens with stars and shows both cards in both languages; the next
 * round deals another variant; the summary is kept with the lesson.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const LAUNCH = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'], ...LAUNCH },
  permissions: ['camera', 'microphone'],
});

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()}`);
  return (await res.json()) as T;
}

async function openAs(browser: Browser, token: string, viewport = { width: 1280, height: 860 }): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

async function joinCall(page: Page, callId: string) {
  await page.goto(`/calls/${callId}`);
  await expect(page.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
  await page.getByTestId('record-toggle').uncheck();
  await pressJoin(page);
}

async function seed(request: APIRequestContext, tag: string, name: string) {
  const email = `sc-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

const field = (page: Page, id: string) => page.locator(`[data-testid="scenario-field"][data-field="${id}"]`);
const chip = (page: Page, id: string, value: string) => field(page, id).locator(`[data-testid="scenario-chip"][data-value="${value}"]`);

/** Fill one field of MY form with `value` (a chip, ticked chips, or typed). */
async function fill(page: Page, id: string, value: string) {
  const f = field(page, id);
  const type = await f.getAttribute('data-type');
  if (type === 'choice') await chip(page, id, value).click();
  else if (type === 'multi') {
    for (const v of value.split(',').filter(Boolean)) {
      await chip(page, id, v).click();
      await expect(chip(page, id, v)).toHaveClass(/\bon\b/, { timeout: 10000 });
    }
  } else {
    const input = page.getByTestId(`scenario-input-${id}`);
    // A time is typed as on a phone keypad (no colon): 15:30 → "1530".
    await input.fill(type === 'time' ? value.replace(':', '') : value);
    await input.press('Enter');
  }
  await expect(f).toHaveAttribute('data-filled', '1', { timeout: 10000 });
}

/** Every field of a side: [id, right answer, type]. */
const fieldsOf = (page: Page, by: 'a' | 'b') =>
  page.locator(`[data-testid="scenario-field"][data-by="${by}"]`).evaluateAll((els) => els.map((e) => [e.getAttribute('data-field') ?? '', e.getAttribute('data-want') ?? '', e.getAttribute('data-type') ?? ''] as const));


test('milk tea: an English card vs a Chinese console; ✓ Check marks both forms with stars on both screens', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const tutor = await seed(request, 'tutor', 'Wang Laoshi');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token);
  await joinCall(tp, call.id);
  await joinCall(sp, call.id);

  await sp.getByLabel('More').click();
  await sp.getByTestId('menu-activities').click();
  // The games menu: the scenario games sit in their categories — 旅游 ordered by step, 🧋 under 吃饭.
  const catBtn = (id: string) => sp.locator(`[data-testid="games-cat"][data-category="${id}"]`);
  await catBtn('travel').click();
  const travel = sp.locator('[data-testid="games-category"][data-category="travel"]');
  await expect(travel.locator('[data-testid="activity-picker-row"][data-activity^="sc-"]').first()).toBeVisible();
  const steps = (await travel.locator('.gm-step').allInnerTexts()).map((t) => Number(t.replace(/\D/g, '')));
  expect(steps.length).toBeGreaterThanOrEqual(12);
  expect(steps).toEqual([...steps].sort((x, y) => x - y));
  await sp.getByTestId('games-back').click();
  await catBtn('food').click();
  await expect(sp.locator('[data-testid="games-category"][data-category="food"] [data-testid="activity-picker-row"][data-activity="sc-milk-tea"]')).toBeVisible();
  await sp.getByTestId('games-back').click();
  await pickGame(sp, 'sc-milk-tea');
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveAttribute('data-kind', 'scenario', { timeout: 15000 });
  await expect(tp.getByTestId('scenario-view')).toHaveAttribute('data-view', 'tutor');
  await expect(sp.getByTestId('scenario-view')).toHaveAttribute('data-view', 'student');
  await expect(sp.getByTestId('activity-role-badge')).toContainText('You’re the customer');
  await expect(tp.getByTestId('activity-role-badge')).toContainText('You’re the server');
  const variant = await sp.getByTestId('scenario-view').getAttribute('data-variant');
  await expect(tp.getByTestId('scenario-view')).toHaveAttribute('data-variant', variant ?? '');

  // Asymmetric: the student has the card + his form, the tutor the console + hers.
  await expect(sp.getByTestId('scenario-card')).toBeVisible();
  await expect(sp.getByTestId('scenario-console')).toHaveCount(0);
  await expect(tp.getByTestId('scenario-console')).toBeVisible();
  await expect(tp.getByTestId('scenario-card')).toHaveCount(0);
  await expect(sp.locator('[data-testid="scenario-field"][data-by="b"]')).toHaveCount(0);
  await expect(tp.locator('[data-testid="scenario-field"][data-by="a"]')).toHaveCount(0);

  // EN (the student's default): English ONLY — no Chinese anywhere in his game, the title bar included.
  await expect(sp.getByTestId('scenario-side-a')).toHaveAttribute('data-lang', 'en');
  // (The switch's own "中文" label aside.)
  const zhIn = async (l: ReturnType<Page['locator']>) => ((await l.innerText()).replace(/中文/g, '').match(/.{0,30}[\u4e00-\u9fff].{0,10}/) ?? [''])[0];
  expect(await zhIn(sp.getByTestId('scenario-view'))).toBe('');
  expect(await zhIn(sp.locator('.act-bar'))).toBe('');
  // 中文 (the tutor's default): Chinese with pinyin.
  await expect(tp.getByTestId('scenario-side-b')).toHaveAttribute('data-lang', 'zh');
  await expect(tp.locator('[data-testid="scenario-console"] .bk-hz').first()).toBeVisible();
  // His switch shows the Chinese, and back.
  await sp.getByTestId('scenario-lang-zh').click();
  await expect(sp.getByTestId('scenario-side-a')).toHaveAttribute('data-lang', 'zh');
  await expect(sp.locator('[data-testid="scenario-card"] .bk-hz').first()).toBeVisible();
  await sp.getByTestId('scenario-lang-en').click();
  await expect(sp.locator('[data-testid="scenario-card"] .bk-hz')).toHaveCount(0);

  // The student fills his notes right; the tutor gets every field but the first right.
  const mine = await fieldsOf(sp, 'a');
  const hers = await fieldsOf(tp, 'b');
  expect(mine.length).toBeGreaterThan(0);
  expect(hers.length).toBeGreaterThan(1);
  for (const [id, want] of mine) await fill(sp, id, want);
  await expect(tp.getByTestId('scenario-progress-b')).toContainText(`${mine.length} / ${mine.length}`, { timeout: 10000 });
  const [firstId, firstWant, firstType] = hers[0];
  if (firstType === 'choice') {
    const other = await field(tp, firstId).locator('[data-testid="scenario-chip"]').evaluateAll((els, w) => els.map((e) => e.getAttribute('data-value')).find((v) => v !== w) ?? '', firstWant);
    await fill(tp, firstId, other);
  }
  for (const [id, want] of hers.slice(1)) await fill(tp, id, want);

  // Either checks — here the tutor. Both screens: right / wrong per field, the stars once, both cards in both languages.
  await tp.getByTestId('scenario-check-btn').click();
  const total = mine.length + hers.length;
  const right = total - 1;
  for (const p of [tp, sp]) {
    await expect(p.getByTestId('scenario-score')).toContainText(`${right} / ${total} right`, { timeout: 10000 });
    await expect(p.getByTestId('scenario-check-row')).toHaveCount(total);
    await expect(p.locator(`[data-testid="scenario-check-row"][data-field="${firstId}"]`)).toHaveAttribute('data-verdict', /wrong|missing/);
    await expect(p.getByTestId('scenario-answer-key')).toBeVisible();
    await expect(p.locator('[data-testid="scenario-answer-key"] .bk-hz').first()).toBeVisible();
    // The round's stars show ONCE: the tile's line (with "New best!"), not a second line beside the check.
    await expect(p.getByTestId('activity-stars')).toHaveCount(1);
    await expect(p.getByTestId('scenario-stars')).toHaveCount(0);
    await expect(p.locator('[data-testid="activity-tile"] [aria-label$="of 3 stars"]')).toHaveCount(1);
  }
  const stars = Number(await sp.getByTestId('activity-stars').getAttribute('data-stars'));
  expect(stars).toBe(right / total >= 0.7 ? 2 : right / total >= 0.4 ? 1 : 0);
  // After the check the student's own card shows its Chinese too (the answer key).
  await expect(sp.getByTestId('scenario-side-a')).toHaveAttribute('data-lang', 'both');
  await expect(sp.getByTestId('activity-score')).toHaveText(`✓ ${right}/${total}`);

  // Next: another variant, empty forms, his card English again.
  await sp.getByTestId('activity-next').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('scenario-view')).toHaveAttribute('data-round', '1', { timeout: 10000 });
  const next = await sp.getByTestId('scenario-view').getAttribute('data-variant');
  expect(next).not.toBe(variant);
  await expect(sp.getByTestId('scenario-side-a')).toHaveAttribute('data-lang', 'en');
  await expect(tp.locator('[data-testid="scenario-field"][data-filled="1"]')).toHaveCount(0);

  // End: the summary with stars; the lesson keeps it.
  await tp.getByTestId('activity-menu').click();
  await tp.getByTestId('activity-finish').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-done-score')).toContainText(`${right} / ${total} details right`, { timeout: 10000 });
  await tp.getByTestId('activity-done-close').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('activity-tile')).toHaveCount(0, { timeout: 10000 });
  const detail = await api<{ activities: { kind: string; summary: { scenario?: { category: string; rounds: number; fields_right: number; fields_total: number; stars: number } } }[] }>(request, `/api/calls/${call.id}`, { token: tutor.token });
  expect(detail.activities).toHaveLength(1);
  expect(detail.activities[0].kind).toBe('scenario');
  expect(detail.activities[0].summary.scenario).toMatchObject({ category: 'food', rounds: 1, fields_right: right, fields_total: total, stars });
});
