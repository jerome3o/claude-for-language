import { test, expect, type APIRequestContext, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';

/**
 * 🀄 Mahjong — docs/MAHJONG.md. Solo practice against bots (offline, on a phone) plays a whole hand to the win
 * screen; in a call two people set up the lobby together, the room deals, each sees only their own tiles, and a
 * move from one reaches the other.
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

async function seed(request: APIRequestContext, tag: string, name: string) {
  const email = `mj-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { email, token: r.session_token };
}

async function openAs(browser: Browser, token: string, opts: BrowserContextOptions = {}): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1280, height: 860 }, ...opts });
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

/** Play my seat until the hand is over: win when offered, pass claims, throw the drawn tile. */
async function playOut(page: Page, maxSteps = 400) {
  for (let i = 0; i < maxSteps; i++) {
    if (await page.getByTestId('mj-over').isVisible()) return;
    const claim = page.getByTestId('mj-claim');
    if (await claim.isVisible()) {
      const win = claim.getByTestId('mj-act-win');
      if (await win.isVisible()) await win.click();
      else if (await claim.getByTestId('mj-act-pass').isVisible()) await claim.getByTestId('mj-act-pass').click();
      continue;
    }
    const turn = page.getByTestId('mj-turn-actions');
    if (await turn.isVisible()) {
      const win = turn.getByTestId('mj-act-win');
      if (await win.isVisible()) {
        await win.click();
        continue;
      }
      const drawn = page.getByTestId('mj-drawn-tile');
      const target = (await drawn.count()) > 0 ? drawn : page.getByTestId('mj-hand-tile').last();
      // A tile you may not throw now (缺一门 etc.) is dimmed: pick the first one that isn't.
      const tile = (await target.getAttribute('class'))?.includes('dim') ? page.locator('[data-testid="mj-hand-tile"]:not(.dim)').first() : target;
      await tile.click();
      await tile.click();
      continue;
    }
    await page.waitForTimeout(60);
  }
  throw new Error('the hand did not finish');
}

test('solo practice on a phone, offline: rules sheet, a whole hand against a bot, the win screen, the next hand', async ({ page, request, context }) => {
  test.setTimeout(180_000);
  const me = await seed(request, 'solo', 'Jerome');
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto(`/?session_token=${me.token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await page.goto('/mahjong?fast=1&seed=e2e-solo-1');
  await expect(page.getByTestId('mj-lobby')).toBeVisible();
  // The money table is the default; this hand is played at the strict Northeast one. Every rule is a plain-language toggle.
  await expect(page.getByTestId('mj-preset-northeast_money')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('mj-preset-northeast').click();
  await expect(page.getByTestId('mj-preset-northeast')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('mj-open-rules').click();
  await expect(page.getByTestId('mj-rule-open_required')).toContainText('开门');
  await expect(page.getByTestId('mj-rule-min_suits')).toContainText('三色全');
  await page.getByTestId('mj-rule-seven_pairs').locator('input').check();
  await page.getByTestId('mj-rules-done').click();
  await expect(page.getByTestId('mj-blurb')).toContainText('Custom: 1 rule changed');

  // From here nothing needs the network.
  await context.setOffline(true);
  await page.getByTestId('mj-start').click();
  await expect(page.getByTestId('mj-table')).toBeVisible();
  // I deal: 14 tiles, two rows on a folded phone, each tile a real button.
  await expect(page.locator('[data-testid="mj-hand-tile"], [data-testid="mj-drawn-tile"]')).toHaveCount(14);
  const box = await page.getByTestId('mj-hand-tile').first().boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(40);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  // Hold a tile: its name in Chinese, pinyin and English.
  const first = page.getByTestId('mj-hand-tile').first();
  const fb = (await first.boundingBox())!;
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(page.getByTestId('mj-tile-name')).toContainText(/[一二三四五六七八九东南西北红发白][万筒条风中财板]?/);

  // A real table: the wall stands round four sides, as many tiles as the engine says are left; the dice lie in the
  // middle; the bot's hand stands as backs on the far side.
  await expect(page.getByTestId('mj-felt')).toBeVisible();
  const left = Number((await page.getByTestId('mj-wall').innerText()).replace(/\D/g, ''));
  await expect(page.getByTestId('mj-wall-tiles').locator('[data-tile="back"]')).toHaveCount(left);
  await expect(page.getByTestId('mj-die')).toHaveCount(2);
  await expect(page.getByTestId('mj-hand-row-1').locator('[data-tile="back"]')).toHaveCount(13);
  // Things to say on my turn (played offline: the text stays, no sound).
  await expect(page.locator('[data-testid="mj-phrase"][data-phrase="my_turn"]')).toBeVisible();
  await expect(page.getByTestId('mj-phrases')).toContainText('轮到我了');
  // Throw a tile: it lands in my river, I "say" it in a bubble, the bot's hand gets its draw.
  const throwIt = page.getByTestId('mj-drawn-tile');
  const thrown = await throwIt.getAttribute('data-tile');
  await throwIt.click();
  await expect(page.locator('[data-testid="mj-phrase"][data-phrase="discard"]')).toBeVisible();
  await throwIt.click();
  // (The instant bot may have claimed it straight into its meld.)
  await expect(page.locator(`[data-testid="mj-river-0"] [data-tile="${thrown}"], [data-testid="mj-melds-1"] [data-tile="${thrown}"]`)).not.toHaveCount(0);
  await expect(page.getByTestId('mj-last')).toContainText('！');
  // 🔊 reads moves aloud in solo by default; it turns off.
  await expect(page.getByTestId('mj-announce')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('mj-announce').click();
  await expect(page.getByTestId('mj-announce')).toHaveAttribute('aria-pressed', 'false');

  await playOut(page);
  const over = page.getByTestId('mj-over');
  await expect(over).toBeVisible();
  const outcome = await over.getAttribute('data-outcome');
  if (outcome === 'win') {
    await expect(page.getByTestId('mj-hand-name')).toBeVisible();
    await expect(page.getByTestId('mj-win-item').first()).toBeVisible();
  } else {
    await expect(over).toContainText('流局');
  }
  await page.getByTestId('mj-next-hand').click();
  await expect(page.getByTestId('mj-over')).toHaveCount(0);
  await expect(page.getByTestId('mj-table')).toContainText('第2局');
  await context.setOffline(false);
});

/** A saved solo game at the money table, one tap from winning: 混一色, a flower, an open kong of East, and I deal. */
function almostWon(): string {
  const rules = {
    preset: 'northeast', variant: 'money', suits: 3, winds: true, dragons: 3, flowers: true, chow: true, kong: true, rob_kong: true, seven_pairs: true, thirteen_orphans: true,
    open_required: false, need_terminal: false, min_suits: 0, need_pung: false, dragon_pair_counts: false, missing_suit: false, declare_ready: false, bao: false, min_fan: 0, max_fan: 0,
    scoring: 'money', payment: 'discarder', after_win: 'end', multi_win: false, kong_pay: false, dealer: 'keeps', claim_ms: 0,
  };
  const seat = (hand: string, extra: object = {}) => ({ hand: hand.split(' '), drawn: null, melds: [], discards: [], taken: [], flowers: [], ready: false, void_suit: null, won: false, score: 0, ...extra });
  const other = 'm1 m4 m9 p1 p4 p7 s1 s4 s7 z2 z3 z4 z7';
  const game = {
    id: 'e2e-money', seed: 's', secure_wall: false, pause_ms: 0, v: 9, rules, seats: 4, hand_no: 1, dealer: 0, rotations: 0, streak: 0, wall: ['p2', 'p3', 'p5', 'p6'], bao: null,
    seat: [
      seat('m1 m2 m3 m4 m5 m6 m7 m7 m7 z5 z5', { drawn: 'm6', flowers: ['f1'], discards: ['s2'], melds: [{ type: 'kong', tiles: ['z1', 'z1', 'z1', 'z1'], concealed: false, from: 2, claimed: 'z1' }] }),
      seat(other), seat(other), seat(other),
    ],
    turn: 0, phase: 'play', claim: null, after_kong: false, kong_discard: false, last: { seat: 0, type: 'draw', tile: null }, wins: [], hand_deltas: [0, 0, 0, 0], result: null,
  };
  return JSON.stringify({ seats: 4, rules, game });
}

test('the money table on a phone, offline: the win worked out step by step, the 胡牌 guide over the game, 算一算', async ({ page, request, context }) => {
  test.setTimeout(120_000);
  const me = await seed(request, 'money', 'Jerome');
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto(`/?session_token=${me.token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  await page.evaluate((s) => localStorage.setItem('mahjong-solo-v1', s), almostWon());
  await page.goto('/mahjong?fast=1');
  await expect(page.getByTestId('mj-table')).toBeVisible();
  await context.setOffline(true);

  // 📖 over the game: her hands, the English behind a tap; it says when it is my move; the game is untouched.
  await page.getByTestId('mj-open-guide').click();
  const pairs = page.getByTestId('mj-guide-seven_little_pairs');
  await expect(pairs).toContainText('七个对子就能胡');
  await expect(pairs).toContainText('Qī gè duìzi');
  await expect(pairs).not.toContainText('Seven pairs');
  await pairs.getByTestId('mj-en').click();
  await expect(pairs).toContainText('Seven pairs win too');
  await expect(pairs.locator('[data-tile]')).toHaveCount(14);
  await expect(pairs.getByTestId('mj-win-tile')).toHaveCount(1);
  await expect(page.getByTestId('mj-guide-move')).toContainText('轮到你了');
  await page.getByTestId('mj-guide-tab-ways').click();
  await expect(page.getByTestId('mj-guide-heaven_win')).toContainText('庄家一抓完牌就胡了');
  // The way back never scrolls away.
  await page.getByTestId('mj-guide-no_winner').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('mj-guide-close')).toBeInViewport();
  await page.getByTestId('mj-guide-close').click();
  await expect(page.locator('[data-testid="mj-hand-tile"], [data-testid="mj-drawn-tile"]')).toHaveCount(11);

  // Win: (1 + 1 flower + 2 open wind kong) × 2 × 2 = 16 from each of the three.
  await page.getByTestId('mj-act-win').click();
  const money = page.getByTestId('mj-money');
  await expect(money).toBeVisible({ timeout: 10000 });
  await expect(money).toHaveAttribute('data-each', '16');
  await expect(money).toHaveAttribute('data-total', '48');
  expect(await money.getByTestId('mj-step').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id))).toEqual(['base', 'flower_tile', 'wind_kong_open', 'half_flush', 'dealer']);
  await expect(page.getByTestId('mj-pays')).toContainText('每家给十六块');
  await expect(page.getByTestId('mj-pays-total')).toContainText('一共四十八块');
  await expect(money).toContainText('一加三是四，翻倍是八，再翻倍是十六。');
  await expect(page.getByTestId('mj-extra')).toContainText('自摸');
  await expect(page.getByTestId('mj-over')).not.toContainText('番');
  await expect(page.getByTestId('mj-next-hand')).toBeInViewport();

  // 算一算 from the lobby: a wrong tap shows the right amount and the working; the place is kept.
  await page.getByTestId('mj-to-lobby').click();
  await page.getByTestId('mj-open-practice').click();
  await expect(page.getByTestId('mj-question')).toHaveText('你胡了平胡，上家点炮。');
  await page.locator('[data-testid="mj-option"][data-value="prev"]').click();
  await page.locator('[data-testid="mj-option"][data-value="2"]').click();
  await expect(page.locator('[data-testid="mj-option"][data-value="1"]')).toContainText('✓');
  await expect(page.locator('[data-testid="mj-option"][data-value="2"]')).toContainText('✗');
  await expect(page.getByTestId('mj-answer')).toHaveText('平胡算一块，上家给我一块。');
  await expect(page.getByTestId('mj-practice-tally')).toHaveText('1 of 2 right');
  await expect(page.getByTestId('mj-practice-next')).toBeInViewport();
  await page.getByTestId('mj-practice-next').click();
  await expect(page.getByTestId('mj-question')).toHaveText('你自摸，平胡。');
  await page.getByTestId('mj-guide-close').click();
  await page.getByTestId('mj-open-practice').click();
  await expect(page.getByTestId('mj-practice-place')).toHaveText('2 of 16');
  // Her questions, then more that never run out.
  await page.getByTestId('mj-part-more').click();
  await expect(page.getByTestId('mj-practice-place')).toHaveText('Extra 1');
  await expect(page.locator('[data-testid="mj-option"]').first()).toBeVisible();
  await context.setOffline(false);
});

test('in a call: either person sets up the lobby, the room deals, each sees only their own two hands, a move reaches the other', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const tutor = await seed(request, 'tutor', '王老师');
  const student = await seed(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const { call } = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  const tp = await openAs(browser, tutor.token);
  const sp = await openAs(browser, student.token, { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  for (const p of [tp, sp]) {
    await p.goto(`/calls/${call.id}`);
    await expect(p.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
    await p.getByTestId('record-toggle').uncheck();
    await pressJoin(p);
  }

  // The student starts it from ⋯ → 🎲.
  await sp.getByLabel('More').click();
  await sp.getByTestId('menu-activities').click();
  await sp.locator('[data-testid="activity-picker-row"][data-activity="mahjong"]').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('mj-lobby')).toBeVisible({ timeout: 15000 });
  // He picks four seats; she sees it. She picks Sichuan, then back to Northeast; he sees it.
  await sp.getByTestId('mj-seats-4').click();
  await expect(tp.getByTestId('mj-seats-4')).toHaveAttribute('aria-checked', 'true');
  await tp.getByTestId('mj-preset-sichuan').click();
  await expect(sp.getByTestId('mj-preset-sichuan')).toHaveAttribute('aria-checked', 'true');
  await tp.getByTestId('mj-preset-northeast_money').click();
  await expect(sp.getByTestId('mj-preset-northeast_money')).toHaveAttribute('aria-checked', 'true');
  await tp.getByTestId('mj-start').click();

  for (const p of [tp, sp]) await expect(p.getByTestId('mj-table')).toBeVisible({ timeout: 15000 });
  // Two hands each: tabs for his 东 and 西 hands; seat 0 (his) deals.
  await expect(sp.getByTestId('mj-tab-0')).toBeVisible();
  await expect(sp.getByTestId('mj-tab-2')).toBeVisible();
  await expect(tp.getByTestId('mj-tab-1')).toBeVisible();
  await expect(tp.getByTestId('mj-tab-3')).toBeVisible();
  await expect(sp.getByTestId('mj-me')).toHaveAttribute('data-seat', '0');
  await expect(sp.locator('[data-testid="mj-hand-tile"], [data-testid="mj-drawn-tile"]')).toHaveCount(14);
  // Hidden information on her screen: his seats are backs only — no face of his.
  await expect(tp.getByTestId('mj-hand-row-0').locator('[data-tile="back"]')).toHaveCount(14);
  await expect(tp.getByTestId('mj-hand-row-0').locator('[data-tile]:not([data-tile="back"])')).toHaveCount(0);
  await expect(tp.getByTestId('mj-count-0')).toContainText('14');
  // The same wall and dice on both screens (built from what each can see).
  for (const attr of ['data-dice', 'data-wall']) {
    expect(await tp.getByTestId('mj-felt').getAttribute(attr)).toBe(await sp.getByTestId('mj-felt').getAttribute(attr));
  }
  // His other hand (西, across from his 东) is face up on his screen; her hands are backs.
  await expect(sp.getByTestId('mj-hand-row-2').locator('[data-tile="back"]')).toHaveCount(0);
  await expect(sp.getByTestId('mj-hand-row-1').locator('[data-tile]:not([data-tile="back"])')).toHaveCount(0);
  // 🔊 is off by default in a call.
  await expect(sp.getByTestId('mj-announce')).toHaveAttribute('aria-pressed', 'false');
  await expect(tp.getByTestId('mj-waiting')).toContainText('Jerome');

  // He throws his drawn tile; it lands in his river on her screen.
  const drawn = sp.getByTestId('mj-drawn-tile');
  const tile = await drawn.getAttribute('data-tile');
  await drawn.click();
  await drawn.click();
  await expect(tp.getByTestId('mj-river-0').locator(`[data-tile="${tile}"]`)).toHaveCount(1, { timeout: 10000 });
  // …and he says it: "Jerome: 五条！" on her screen.
  await expect(tp.getByTestId('mj-last')).toContainText('Jerome:', { timeout: 10000 });
  // Either a claim prompt or the next turn reaches her (her 南 hand is next).
  await expect(tp.getByTestId('mj-claim').or(tp.getByTestId('mj-turn-actions'))).toBeVisible({ timeout: 10000 });

  // 📖 The guide opens over the game for her alone; the game is still there underneath.
  const v = await tp.getByTestId('mj-table').getAttribute('data-v');
  await tp.getByTestId('mj-open-guide').click();
  await expect(tp.getByTestId('mj-guide-seven_little_pairs')).toContainText('七小对儿');
  await expect(sp.getByTestId('mj-guide')).toHaveCount(0);
  await tp.getByTestId('mj-guide-close').click();
  await expect(tp.getByTestId('mj-guide')).toHaveCount(0);
  expect(Number(await tp.getByTestId('mj-table').getAttribute('data-v'))).toBeGreaterThanOrEqual(Number(v));

  // Closing ends it for both; the call goes on.
  await tp.getByTestId('activity-close').click();
  for (const p of [tp, sp]) await expect(p.getByTestId('mj-table')).toHaveCount(0, { timeout: 10000 });
});
