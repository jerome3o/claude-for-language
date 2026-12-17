import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';

/**
 * Jev in the Coach (docs/CHAT.md "Instant read on ✏️ Check" + "⚡ Quick check (beta)"). E2E_TEST_MODE's stand-ins
 * (worker services/instant-feedback.ts `fakeInstantSignals` / `fakeInstantIssues`, services/coach-quick-help.ts
 * `fakeQuickHelp`): on surface coach_check, 先 at the end after 了 (我吃了饭先) → "Could be more natural" + a word-order
 * issue; 我先吃了饭 → clean.
 *
 * - ✏️ Check (Full mode): while Claude's check is pending (held here so the wait can be seen), the pending card shows
 *   the instant read — flagged chips + "Claude is checking…", or "✓ Looks natural · Claude is checking…" — and once
 *   Claude's check lands the line is gone, Claude's card in its place.
 * - ⚡ Quick check: the ⚡ Quick toggle under the Chats box (beside the hint, only once ✏️ Check is offered — never on
 *   the suggestions row) → ✏️ Check becomes ⚡ Quick check → Not quite yet + Word order? +
 *   💡 Hint / ↻ Try again → 💡 reveals hint 1 → try again (still off, the hint stays) → try again right → "✓ Natural —
 *   on try 3" → Next sentence. Offline: "Quick check needs a connection", the text kept. The page's own toggle, off →
 *   back to the Chats box in Full mode.
 * - What he said, in English: ✓ Natural shows the English of his sentence under the pill; a word that changes the
 *   meaning (看到 for watching, 我最近看到了很多YouTube视频) puts "What you wrote reads as: ‘…’" + why in the first hint.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const OFF = '我吃了饭先';
const STILL_OFF = '我吃饭了先';
const RIGHT = '我先吃了饭';

interface SeededUser { id: string; token: string }

async function seedUser(request: APIRequestContext, tag: string): Promise<SeededUser> {
  const email = `coach-instant-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Jerome' } });
  expect(res.ok()).toBeTruthy();
  const r = (await res.json()) as { user: { id: string }; session_token: string };
  return { id: r.user.id, token: r.session_token };
}

async function openAs(browser: Browser, user: SeededUser, path: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}session_token=${user.token}`);
  return page;
}

async function shoot(page: Page, name: string) {
  if (!process.env.SHOOT) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `../docs/pr-screenshots/${process.env.SHOOT_DIR ?? 'coach-instant-read'}/${name}.png` });
}

/**
 * Hold Claude's check: every thread read answers with the analysis still pending (and no cursor, so the read after
 * the release fetches it). Returns the release.
 */
async function holdClaude(page: Page): Promise<() => void> {
  let hold = true;
  await page.route(/\/api\/claude\/threads\/[^/?]+(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET' || !hold) return route.fallback();
    const res = await route.fetch();
    const body = await res.json() as { messages?: Array<Record<string, unknown>>; server_time?: string };
    for (const m of body.messages ?? []) {
      if (m.role === 'assistant' && m.content_type === 'analysis') {
        m.status = 'pending';
        m.content = '';
      }
    }
    delete body.server_time;
    await route.fulfill({ response: res, json: body });
  });
  return () => { hold = false; };
}

async function typeInBox(page: Page, sentence: string) {
  const text = page.getByTestId('claude-chat-voice-text');
  const type = page.getByTestId('claude-chat-voice-type');
  await expect(text.or(type).first()).toBeVisible({ timeout: 15_000 });
  if (!(await text.isVisible())) {
    await expect(text).toBeVisible({ timeout: 3000 }).catch(() => type.click());
  }
  await text.fill(sentence);
}

async function fullCheck(page: Page, sentence: string) {
  await expect(page).toHaveURL(/\/chats(\?.*)?$/);
  await typeInBox(page, sentence);
  await expect(page.getByTestId('claude-composer-check')).toHaveText('✏️ Check');
  await page.getByTestId('claude-composer-check').click();
  await expect(page).toHaveURL(/\/chats\/claude\/(?!new)[^/?]+/, { timeout: 15_000 });
}

test('✏️ Check: the instant read shows while Claude checks, then Claude\'s card replaces it', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const user = await seedUser(request, 'full');
  const page = await openAs(browser, user, '/coach');
  const release = await holdClaude(page);

  // Flagged: the flags at once, "Claude is checking…".
  await fullCheck(page, OFF);
  const line = page.getByTestId('coach-instant-line');
  await expect(line).toBeVisible({ timeout: 10_000 });
  await expect(line).toHaveAttribute('data-kind', 'flagged');
  await expect(page.getByTestId('coach-instant-chip-more_natural')).toContainText('Could be more natural');
  await expect(line).toContainText('Claude is checking…');
  await expect(page.getByTestId('coach-reply-pending')).toBeVisible();
  await shoot(page, 'web-01-check-flagged-instant');

  release();
  await page.reload();
  // Claude's check (the E2E coach: "Looks good!") — the grade of record, with no instant chip beside it.
  await expect(page.getByText('(E2E) Looks fine.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('coach-instant-line')).toHaveCount(0);
  await expect(page.getByTestId('coach-reply-pending')).toHaveCount(0);
  await shoot(page, 'web-03-after-claude');

  // Clean: "✓ Looks natural · Claude is checking…".
  const page2 = await openAs(browser, user, '/coach');
  await holdClaude(page2);
  await fullCheck(page2, RIGHT);
  const clean = page2.getByTestId('coach-instant-line');
  await expect(clean).toHaveAttribute('data-kind', 'clean', { timeout: 10_000 });
  await expect(clean).toHaveText('✓Looks natural · Claude is checking…');
  await shoot(page2, 'web-02-check-clean-instant');
});

test('⚡ Quick check: Not quite yet → 💡 hint → try again → ✓ Natural on try 3', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const user = await seedUser(request, 'quick');
  const page = await openAs(browser, user, '/coach');
  await expect(page).toHaveURL(/\/chats(\?.*)?$/);

  // The ⚡ Quick toggle: not on the suggestions row; under the box beside the hint once ✏️ Check is offered. Full
  // (off) by default → on: ✏️ Check becomes ⚡ Quick check and the hint says so for a moment.
  await expect(page.getByTestId('chats-composer-chips')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('coach-quick-toggle')).toHaveCount(0);
  await typeInBox(page, OFF);
  const toggle = page.getByTestId('claude-composer-hintrow').getByTestId('coach-quick-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toHaveAccessibleName('Quick check mode (beta)');
  await expect(page.getByTestId('claude-composer-check')).toHaveText('✏️ Check');
  await shoot(page, 'web-04a-toggle-full');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('claude-composer-hint')).toHaveText('⚡ Quick check on — instant feedback, Claude on demand');
  await expect(page.getByTestId('claude-composer-check')).toHaveText('⚡ Quick check');
  await shoot(page, 'web-04b-toggle-quick');
  if (process.env.SHOOT) {
    // The unfolded Pixel Fold: the same row, nothing clipped.
    await page.setViewportSize({ width: 884, height: 1104 });
    await shoot(page, 'web-04c-toggle-quick-unfolded');
    await page.setViewportSize({ width: 412, height: 915 });
  }
  // The note gives way to the hint again.
  await expect(page.getByTestId('claude-composer-hint')).not.toHaveText(/Quick check on/, { timeout: 6000 });
  await expect(page.getByTestId('chats-composer-chips').getByTestId('coach-quick-toggle')).toHaveCount(0);
  await page.getByTestId('claude-composer-check').click();
  await expect(page).toHaveURL(/\/coach\/quick/);
  await expect(page.getByTestId('coach-quick-toggle')).toHaveAttribute('aria-checked', 'true');

  // Try 1: Not quite yet + the issue pill, 💡 Hint · ↻ Try again.
  const card = page.getByTestId('coach-quick-result');
  await expect(card).toHaveAttribute('data-tone', 'amber', { timeout: 10_000 });
  await expect(page.getByTestId('coach-quick-main-pill')).toContainText('Not quite yet');
  await expect(page.getByTestId('coach-quick-issue-word_order')).toHaveText('Word order?');
  await expect(page.getByTestId('coach-quick-hint-btn')).toHaveText('💡 Hint');
  await expect(page.getByTestId('coach-quick-retry')).toHaveText('↻ Try again');
  await shoot(page, 'web-05-quick-not-yet');

  // 💡 → hint 1 (where).
  await page.getByTestId('coach-quick-hint-btn').click();
  await expect(page.getByTestId('coach-quick-hint-1')).toContainText('Look at where 先 is.');
  await expect(page.getByTestId('coach-quick-hint-btn')).toHaveText('💡 Another hint');
  // A word-order slip that keeps the meaning: no literal reading, the usual hint.
  await expect(page.getByTestId('coach-quick-literal-1')).toHaveCount(0);

  // Explain (on demand): Claude's 1–3 lines, never the answer.
  await page.getByTestId('coach-quick-explain-btn').click();
  await expect(page.getByTestId('coach-quick-explain')).toContainText('adverbs go before the verb');
  await shoot(page, 'web-06-quick-explain');
  await page.getByTestId('coach-quick-explain-btn').click();
  await expect(page.getByTestId('coach-quick-explain')).toHaveCount(0);

  // Try 2: still off; the hint stays.
  await page.getByTestId('coach-quick-retry').click();
  await page.getByTestId('coach-quick-voice-type').click();
  await page.getByTestId('coach-quick-voice-text').fill(STILL_OFF);
  await page.getByTestId('coach-quick-voice-submit').click();
  await expect(page.getByTestId('coach-quick-sentence')).toHaveText(STILL_OFF, { timeout: 10_000 });
  await expect(page.getByTestId('coach-quick-hint-1')).toBeVisible();
  await page.getByTestId('coach-quick-hint-btn').click();
  await expect(page.getByTestId('coach-quick-hint-2')).toContainText('先 is an adverb');
  await shoot(page, 'web-07-quick-hint');

  // Try 3: right.
  await page.getByTestId('coach-quick-retry').click();
  await page.getByTestId('coach-quick-voice-text').or(page.getByTestId('coach-quick-voice-type')).first().waitFor();
  if (await page.getByTestId('coach-quick-voice-type').isVisible()) await page.getByTestId('coach-quick-voice-type').click();
  await page.getByTestId('coach-quick-voice-text').fill(RIGHT);
  await page.getByTestId('coach-quick-voice-submit').click();
  await expect(page.getByTestId('coach-quick-finish')).toContainText('✓ Natural — on try 3', { timeout: 10_000 });
  await expect(page.getByTestId('coach-quick-result')).toHaveAttribute('data-tone', 'good');
  await expect(page.getByTestId('coach-quick-next')).toBeVisible();
  // The English of what he said, under the pill (the help asked at once on a pass).
  await expect(page.getByTestId('coach-quick-translation')).toHaveText('“I ate first.”', { timeout: 10_000 });
  await shoot(page, 'web-08-quick-natural');

  // Next sentence; offline keeps the text.
  await page.getByTestId('coach-quick-next').click();
  await expect(page.getByTestId('coach-quick-intro')).toBeVisible();
  if (await page.getByTestId('coach-quick-voice-type').isVisible()) await page.getByTestId('coach-quick-voice-type').click();
  await page.getByTestId('coach-quick-voice-text').fill(OFF);
  await page.context().setOffline(true);
  await page.getByTestId('coach-quick-voice-submit').click();
  await expect(page.getByTestId('coach-quick-error')).toContainText('Quick check needs a connection');
  await expect(page.getByTestId('coach-quick-voice-text')).toHaveValue(OFF);
  await page.context().setOffline(false);

  // The page's toggle, off → Full, back on the Chats box (where ✏️ Check is ✏️ Check again).
  await page.getByTestId('coach-quick-toggle').click();
  await expect(page).toHaveURL(/\/chats(\?.*)?$/);
  await typeInBox(page, RIGHT);
  await expect(page.getByTestId('coach-quick-toggle')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('claude-composer-check')).toHaveText('✏️ Check');
});

async function quickType(page: Page, sentence: string) {
  await page.getByTestId('coach-quick-voice-text').or(page.getByTestId('coach-quick-voice-type')).first().waitFor({ timeout: 15_000 });
  if (await page.getByTestId('coach-quick-voice-type').isVisible()) await page.getByTestId('coach-quick-voice-type').click();
  await page.getByTestId('coach-quick-voice-text').fill(sentence);
  await page.getByTestId('coach-quick-voice-submit').click();
}

test('⚡ Quick check: the hint says what he actually wrote; ✓ Natural shows his sentence in English', async ({ browser, request }) => {
  test.setTimeout(90_000);
  const user = await seedUser(request, 'literal');
  const page = await openAs(browser, user, '/coach/quick');
  await expect(page.getByTestId('coach-quick-intro')).toBeVisible({ timeout: 15_000 });

  // 看到 for watching: a word that changes the meaning → the first hint carries the literal reading + why. No
  // translation of the target anywhere.
  await quickType(page, '我最近看到了很多YouTube视频');
  await expect(page.getByTestId('coach-quick-main-pill')).toContainText('Not quite yet', { timeout: 10_000 });
  await expect(page.getByTestId('coach-quick-translation')).toHaveCount(0);
  await page.getByTestId('coach-quick-hint-btn').click();
  await expect(page.getByTestId('coach-quick-hint-1')).toContainText('Look at the verb.');
  const literal = page.getByTestId('coach-quick-literal-1');
  await expect(literal).toContainText('What you wrote reads as: ‘Lately I\'ve caught sight of a lot of YouTube videos.’');
  await expect(literal).toContainText('看到 means ‘caught sight of’');
  await expect(literal).not.toContainText('我最近看了很多');
  await shoot(page, 'web-01-quick-literal-hint');

  // The next hint of the same attempt doesn't repeat it.
  await page.getByTestId('coach-quick-hint-btn').click();
  await expect(page.getByTestId('coach-quick-hint-2')).toBeVisible();
  await expect(page.getByTestId('coach-quick-literal-2')).toHaveCount(0);

  // Try 2: right → ✓ Natural + the English of what he said; the literal reading stays with try 1's hint.
  await page.getByTestId('coach-quick-retry').click();
  await quickType(page, '我最近看了很多YouTube视频');
  await expect(page.getByTestId('coach-quick-finish')).toContainText('✓ Natural — on try 2', { timeout: 10_000 });
  await expect(page.getByTestId('coach-quick-translation')).toHaveText('“I\'ve been watching a lot of YouTube videos lately.”', { timeout: 10_000 });
  await expect(page.getByTestId('coach-quick-literal-1')).toBeVisible();
  await shoot(page, 'web-02-quick-natural-translation');

  // First try: the line shows too.
  await page.getByTestId('coach-quick-next').click();
  await quickType(page, '我先吃了饭');
  await expect(page.getByTestId('coach-quick-finish')).toContainText('✓ Natural — first try', { timeout: 10_000 });
  await expect(page.getByTestId('coach-quick-translation')).toHaveText('“I ate first.”', { timeout: 10_000 });
  await shoot(page, 'web-03-quick-first-try-translation');
});

/**
 * A new sentence, a new page (Jerome, Dec 2026: "it keeps the old hints and the old guesses from a previous time … it
 * should give me a new page if it's a new sentence"; `quickFreshReason` in shared/coach/quick.ts): a sentence handed in
 * from the Chats box (`?text=`) wipes the old tries, hints and English meaning; an edit typed in the box continues the
 * chain, a clearly different sentence starts fresh; "New sentence" wipes it by hand; a chain left over an hour opens on
 * a fresh page.
 */
test('⚡ Quick check: a new sentence gets a new page', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const user = await seedUser(request, 'fresh');
  const page = await openAs(browser, user, '/coach/quick');
  await expect(page.getByTestId('coach-quick-intro')).toBeVisible({ timeout: 15_000 });

  // An earlier sentence with a hint and an English meaning.
  await page.getByTestId('coach-quick-meaning-open').click();
  await page.getByTestId('coach-quick-meaning').fill("I've been watching a lot of YouTube videos lately");
  await quickType(page, '我最近看到了很多YouTube视频');
  await expect(page.getByTestId('coach-quick-main-pill')).toContainText('Not quite yet', { timeout: 10_000 });
  await page.getByTestId('coach-quick-hint-btn').click();
  await expect(page.getByTestId('coach-quick-hint-1')).toBeVisible();
  await expect(page.getByTestId('coach-quick-new')).toHaveText('New sentence');
  if (process.env.SHOOT) {
    // Before: what the old app made of the Chats box's next sentence — added to this chain as "try 2", the old hint
    // and meaning kept (the stored state it left, rendered by today's screen).
    const before = await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('coach-quick-chain-v1') ?? '{}');
      c.attempts.push({ ...c.attempts[0], text: '我吃了饭先' });
      return JSON.stringify(c);
    });
    const now = await page.evaluate(() => localStorage.getItem('coach-quick-chain-v1'));
    await page.evaluate((v) => localStorage.setItem('coach-quick-chain-v1', v), before);
    await page.reload();
    await expect(page.getByTestId('coach-quick-earlier')).toBeVisible({ timeout: 15_000 });
    await shoot(page, 'web-01-before-old-hints-kept');
    await page.evaluate((v) => localStorage.setItem('coach-quick-chain-v1', v!), now);
    await page.reload();
    await expect(page.getByTestId('coach-quick-hint-1')).toBeVisible({ timeout: 15_000 });
  }

  // The Chats box hands in a different sentence: a fresh page — no old try, hint or meaning.
  await page.goto(`/coach/quick?text=${encodeURIComponent('我吃了饭先')}&session_token=${user.token}`);
  await expect(page.getByTestId('coach-quick-sentence')).toHaveText('我吃了饭先', { timeout: 15_000 });
  await expect(page.getByTestId('coach-quick-main-pill')).toContainText('Not quite yet');
  await expect(page.getByTestId('coach-quick-hint-1')).toHaveCount(0);
  await expect(page.getByTestId('coach-quick-earlier')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('coach-quick-meaning-v1'))).toBeNull();
  await shoot(page, 'web-02-after-handed-in-fresh-page');

  // An edit of it in the box continues the chain (try 2, the hint kept).
  await page.getByTestId('coach-quick-hint-btn').click();
  await expect(page.getByTestId('coach-quick-hint-1')).toContainText('Look at where 先 is.');
  await page.getByTestId('coach-quick-retry').click();
  await quickType(page, '我吃饭了先');
  await expect(page.getByTestId('coach-quick-sentence')).toHaveText('我吃饭了先', { timeout: 10_000 });
  await expect(page.getByTestId('coach-quick-earlier')).toContainText('我吃了饭先');
  await expect(page.getByTestId('coach-quick-hint-1')).toBeVisible();
  await shoot(page, 'web-03-edit-continues-new-sentence-link');

  // A clearly different sentence in the box: fresh.
  await page.getByTestId('coach-quick-retry').click();
  await quickType(page, '我最近看到了很多YouTube视频');
  await expect(page.getByTestId('coach-quick-sentence')).toHaveText('我最近看到了很多YouTube视频', { timeout: 10_000 });
  await expect(page.getByTestId('coach-quick-earlier')).toHaveCount(0);
  await expect(page.getByTestId('coach-quick-hint-1')).toHaveCount(0);

  // New sentence: wiped by hand.
  await page.getByTestId('coach-quick-hint-btn').click();
  await expect(page.getByTestId('coach-quick-hint-1')).toBeVisible();
  await page.getByTestId('coach-quick-new').click();
  await expect(page.getByTestId('coach-quick-intro')).toBeVisible();
  await expect(page.getByTestId('coach-quick-result')).toHaveCount(0);
  await expect(page.getByTestId('coach-quick-voice-text').or(page.getByTestId('coach-quick-voice-type')).first()).toBeVisible();
  await shoot(page, 'web-04-new-sentence-wiped');

  // A chain left over an hour opens on a fresh page.
  await quickType(page, '我吃了饭先');
  await expect(page.getByTestId('coach-quick-main-pill')).toContainText('Not quite yet', { timeout: 10_000 });
  await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('coach-quick-chain-v1') ?? '{}');
    c.at = Date.now() - 2 * 60 * 60 * 1000;
    localStorage.setItem('coach-quick-chain-v1', JSON.stringify(c));
  });
  await page.reload();
  await expect(page.getByTestId('coach-quick-intro')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('coach-quick-result')).toHaveCount(0);
});
