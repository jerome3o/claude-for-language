import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what this test is about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/**
 * 🎧 Real voices (docs/REAL_VOICES.md): `POST /api/test/real-voices` seeds a ready podcast episode
 * made of generated silence and made-up lines (one token per character) + a Watch video with the
 * same lines, both indexed at once. The explorer's Word view shows "Heard in your audio" with a
 * playable clip, the Add page finds a phrase, and a listening card's question side has its full four
 * TTS sentences, then audio-only real rows UNDER them (never his own voice), in the study session and
 * the homework pass; every card type's answer side has the section. Synthetic audio only.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOT_DIR;

async function api<T = unknown>(
  request: APIRequestContext,
  path: string,
  opts: { method?: 'GET' | 'POST' | 'PUT'; token?: string; data?: unknown } = {},
): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function seed(request: APIRequestContext, tag: string) {
  const email = `real-voices-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  await api(request, '/api/profile/real-voices', { method: 'PUT', token, data: { real_voices: true } });
  const seeded = await api<{ episode_id: string; podcast: { status: string }; video?: { status: string } }>(request, '/api/test/real-voices', {
    method: 'POST', data: { user_id: auth.user.id, video: true },
  });
  expect(seeded.podcast.status).toBe('indexed');
  return { token, userId: auth.user.id, episodeId: seeded.episode_id };
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test('the search API: words, phrases, access', async ({ request }) => {
  const a = await seed(request, 'api');
  const r = await api<{ matches: Array<{ kind: string; exact: boolean; approx: boolean; segment: { text: string } }> }>(request, `/api/real-voices?q=${encodeURIComponent('银行')}`, { token: a.token });
  expect(r.matches.length).toBeGreaterThanOrEqual(3);
  expect(r.matches.some((m) => m.kind === 'podcast' && !m.approx && (m as { playable?: string }).playable === 'clip')).toBe(true);
  const me = await api<{ real_voices: boolean }>(request, '/api/auth/me', { token: a.token });
  expect(me.real_voices).toBe(true);
  expect(r.matches.some((m) => m.kind === 'video')).toBe(true);
  const phrase = await api<{ matches: Array<{ segment: { text: string } }> }>(request, `/api/real-voices?q=${encodeURIComponent('一起去看')}`, { token: a.token });
  expect(phrase.matches[0].segment.text).toContain('一起去看');
  // Another account has none of it, and can't fetch its clips.
  const other = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email: `rv-other-${Date.now()}@test.e2e`, name: 'Other' } });
  const none = await api<{ matches: unknown[] }>(request, `/api/real-voices?q=${encodeURIComponent('银行')}`, { token: other.session_token });
  expect(none.matches).toEqual([]);
  const res = await request.fetch(`${API}/api/real-voices/clip?src=${encodeURIComponent(`podcast:${a.episodeId}`)}&from=0&to=2000`, { headers: { Authorization: `Bearer ${other.session_token}` } });
  expect(res.status()).toBe(404);
  const mine = await request.fetch(`${API}/api/real-voices/clip?src=${encodeURIComponent(`podcast:${a.episodeId}`)}&from=1000&to=2000`, { headers: { Authorization: `Bearer ${a.token}` } });
  expect(mine.status()).toBe(200);
  expect(mine.headers()['content-type']).toContain('audio/mpeg');
  expect(Number(mine.headers()['x-clip-from-ms'])).toBeLessThanOrEqual(1000);
});

test('explorer Word view + Add page: heard in your audio, ▶ plays a clip, more context', async ({ page, request }) => {
  test.setTimeout(120_000);
  const a = await seed(request, 'ui');
  await page.goto(`/add?session_token=${a.token}`);
  await expect(page.getByTestId('add-page')).toBeVisible({ timeout: 30_000 });

  // A word → the explorer's Word view, with the section.
  await page.getByTestId('add-method-type').click();
  const box = page.getByTestId('add-word-input-text');
  await box.fill('银行');
  await page.getByTestId('add-word-input-submit').click();
  const explorer = page.getByTestId('explorer');
  const section = explorer.getByTestId('real-voices-section');
  await expect(section).toBeVisible({ timeout: 30_000 });
  await expect(section.getByTestId('real-voice-row').first()).toBeVisible();
  await expect(section.getByTestId('real-voice-row').first()).toContainText('银行');
  await shot(page, '01-explorer-word-view');
  const clip = page.waitForResponse((r) => r.url().includes('/api/real-voices/clip') && r.status() === 200);
  await section.getByTestId('real-voice-play-word').first().click();
  await clip;
  const podcastRow = section.locator('[data-testid="real-voice-row"][data-kind="podcast"]').first();
  // ＋ More context and Open in source live in the row's ⋯ menu (a compact row, like the example sentences).
  await podcastRow.getByTestId('real-voice-menu').click();
  await expect(podcastRow.getByTestId('real-voice-open')).toBeVisible();
  await podcastRow.getByTestId('real-voice-more-context').click();
  await expect(podcastRow.getByTestId('real-voice-context').first()).toBeVisible();
  await expect(section.locator('[data-testid="real-voice-row"][data-kind="video"]').getByTestId('real-voice-watch').first()).toBeVisible();
  await shot(page, '02-explorer-more-context');
  await page.getByTestId('explorer-close').click();
  await expect(explorer).toBeHidden();

  // A sentence → its words + the phrase in the real audio on the Add page.
  await page.getByTestId('add-method-type').click();
  const box2 = page.getByTestId('add-word-input-text');
  await box2.fill('我们一起去看');
  await page.getByTestId('add-word-input-submit').click();
  const addSection = page.getByTestId('add-page').getByTestId('real-voices-section');
  await expect(addSection.getByTestId('real-voice-row').first()).toContainText('一起去看', { timeout: 30_000 });
  await shot(page, '03-add-page');

  // Open › → the web's source page for a podcast.
  const addRow = addSection.locator('[data-testid="real-voice-row"][data-kind="podcast"]').first();
  await addRow.getByTestId('real-voice-menu').click();
  await addRow.getByTestId('real-voice-open').click();
  await expect(page.getByTestId('real-voices-source-page')).toBeVisible();
  await expect(page.getByTestId('real-voices-source-seg').first()).toBeVisible();
  await shot(page, '04-source-page');
});

/** Answer whatever card is up (reveal, then Easy) until the listening card shows. */
async function untilListeningCard(page: Page) {
  const listen = page.getByTestId('listen-context');
  for (let i = 0; i < 10; i++) {
    if (await listen.isVisible().catch(() => false)) return;
    const reveal = page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first();
    await reveal.waitFor({ timeout: 30000 });
    if (await listen.isVisible().catch(() => false)) return;
    await reveal.click();
    await page.getByRole('button', { name: /^Easy/ }).first().dispatchEvent('click');
    await page.waitForTimeout(400);
  }
  await expect(listen).toBeVisible();
}

/**
 * The note's sentence set as the server would hand it out (the local worker writes no sets without a model):
 * with the card's own sentence that is five, more than the four a showing offers.
 */
async function stubSentences(page: Page, noteId: string) {
  const SET = [
    { hanzi: '银行在哪儿？', pinyin: 'Yínháng zài nǎr?', translation: 'Where is the bank?' },
    { hanzi: '银行几点开门？', pinyin: 'Yínháng jǐ diǎn kāimén?', translation: 'What time does the bank open?' },
    { hanzi: '我在银行工作。', pinyin: 'Wǒ zài yínháng gōngzuò.', translation: 'I work at a bank.' },
    { hanzi: '这家银行很大。', pinyin: 'Zhè jiā yínháng hěn dà.', translation: 'This bank is very big.' },
  ];
  await page.route(`**/api/notes/${noteId}/sentences`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const now = new Date().toISOString();
    const sentences = SET.map((x, i) => ({
      id: `rv-s${i}`, note_id: noteId, position: i, ...x, audio_url: null, focus: 'core', focus_note: null,
      explanation: null, created_at: now, updated_at: now,
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sentences }) });
  });
}

/** "Listen in context": the full four TTS sentences first, then the real rows UNDER them. */
async function expectRealUnderSentences(page: Page) {
  const real = page.getByTestId('listen-real-row').first();
  const tts = page.getByTestId('listen-row');
  await expect(real).toBeVisible({ timeout: 30_000 });
  await expect(tts).toHaveCount(4);
  const [r, t] = [await real.boundingBox(), await tts.last().boundingBox()];
  expect(r!.y).toBeGreaterThanOrEqual(t!.y + t!.height);
}

test('a listening card: real rows under the four sentences, audio only', async ({ page, request }) => {
  test.setTimeout(150_000);
  const a = await seed(request, 'card');
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: a.token, data: { name: 'Errands' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, {
    method: 'POST', token: a.token, data: { hanzi: '银行', pinyin: 'yínháng', english: 'bank', sentence_clue: '我去银行取钱。', sentence_clue_translation: 'I am going to the bank to take out money.' },
  });
  await stubSentences(page, note.id);
  await page.goto(`/decks?session_token=${a.token}`);
  await expect(page.getByText('Errands')).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);
  await expectRealUnderSentences(page);
  const rows = page.getByTestId('listen-real-row');
  // Which podcast it came from (its names say nothing of 银行 / "bank").
  await expect(rows.first()).toContainText('🎧 Real · Made-up Mandarin Chat · Episode 3: Errands');
  // Never the text on the question side.
  await expect(page.getByTestId('listen-real-rows')).not.toContainText('银行');
  // ▶ plays it (its clip may already be on the device — the prefetch / auto-play — so no request is awaited).
  await rows.first().getByTestId('listen-real-play').click();
  await expect(rows.first()).toHaveClass(/listen-row--played/);
  await shot(page, '05-listening-question');
  // The answer: the real lines it played lead, open, with their text and source.
  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
  const section = page.getByTestId('real-voices-section').first();
  // Collapsed by default on the answer side (the example sentences come first); a tap opens it.
  await expect(section).toHaveAttribute('data-open', 'false', { timeout: 30_000 });
  await section.scrollIntoViewIfNeeded();
  await shot(page, '10-answer-collapsed');
  await section.locator('.rv-head').click();
  await expect(section).toHaveAttribute('data-open', 'true');
  await expect(section.getByTestId('real-voice-row').first()).toContainText('银行');
});

test('the source: named on the question, ⟲ Around plays the lines around it, the answer links to it at that moment', async ({ page, request }) => {
  test.setTimeout(150_000);
  const email = `real-voices-source-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  await api(request, '/api/profile/real-voices', { method: 'PUT', token, data: { real_voices: true } });
  // Made-up lines: 银行 is said in the fourth (0:15), with a conversation before and after it.
  const lines = ['大家好，欢迎收听。', '今天我们聊聊周末。', '你周末一般做什么？', '我们今天去银行取钱吧。', '然后去超市买东西。', '最后回家做饭。'];
  const seeded = await api<{ episode_id: string; podcast: { status: string } }>(request, '/api/test/real-voices', {
    method: 'POST', data: { user_id: auth.user.id, lines },
  });
  expect(seeded.podcast.status).toBe('indexed');
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Weekend words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, {
    method: 'POST', token, data: { hanzi: '银行', pinyin: 'yínháng', english: 'bank', sentence_clue: '我去银行取钱。', sentence_clue_translation: 'I am going to the bank to take out money.' },
  });
  await stubSentences(page, note.id);
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Weekend words', { exact: true }).first()).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);

  // The question side: the row names the podcast and its episode — never the text.
  const row = page.getByTestId('listen-real-row').first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).toContainText('🎧 Real · Made-up Mandarin Chat · Episode 3: Errands');
  await expect(page.getByTestId('listen-real-rows')).not.toContainText('银行');
  // Two short lines at most, cut with … when long: the name never widens the card past the phone's width.
  const rowBox = await row.boundingBox();
  expect(rowBox!.x + rowBox!.width).toBeLessThanOrEqual(412);
  await shot(page, '11-question-source-named');
  // ⟲ Around: the line before, this one and the next as one clip (segments 2–4), audio only.
  const segs = page.waitForResponse((r) => r.url().includes('/api/real-voices/segments') && r.url().includes('from_i=2') && r.url().includes('to_i=4') && r.status() === 200);
  const clip = page.waitForResponse((r) => r.url().includes('/api/real-voices/clip') && r.url().includes('from=9900') && r.status() === 200);
  await row.getByTestId('listen-real-around').click();
  await segs;
  await clip;
  await expect(row).toHaveClass(/listen-row--played/);
  await expect(page.getByTestId('listen-context')).not.toContainText('超市');
  await shot(page, '11b-question-around-playing');

  // The answer side: the line's source is a link to it, at that moment.
  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
  const section = page.getByTestId('real-voices-section').first();
  await expect(section).toHaveAttribute('data-open', 'false', { timeout: 30_000 });
  await section.locator('.rv-head').click();
  const link = section.getByTestId('real-voice-row').first().getByTestId('real-voice-source-link');
  await expect(link).toContainText('podcast · Made-up Mandarin Chat · Episode 3: Errands · 0:15 ›');
  await link.scrollIntoViewIfNeeded();
  await shot(page, '12-answer-source-link');
  await link.click();

  // The source page opens AT the line (highlighted), with the lines around it; one tap plays on from a little before.
  await expect(page).toHaveURL(new RegExp(`/real-voices/source\\?src=podcast%3A${seeded.episode_id}&at=15000`));
  const at = page.locator('[data-testid="real-voices-source-seg"][data-at="true"]');
  await expect(at).toContainText('我们今天去银行取钱吧。', { timeout: 30_000 });
  await expect(page.getByTestId('real-voices-source-seg')).toHaveCount(6);
  await expect(at).toBeInViewport();
  const leadClip = page.waitForResponse((r) => r.url().includes('/api/real-voices/clip') && r.url().includes('from=4900') && r.status() === 200);
  await page.getByTestId('real-voices-source-lead-in').click();
  await leadClip;
  await expect(page.getByTestId('real-voices-source-stop')).toBeVisible();
  await page.getByTestId('real-voices-source-stop').click();
  await shot(page, '13-source-page-at-line');
});

test('the answer side: a match past the first lines shows a window around it; a tap on the text opens the whole line', async ({ page, request }) => {
  test.setTimeout(150_000);
  const email = `real-voices-expand-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const token = auth.session_token;
  await api(request, '/api/profile/real-voices', { method: 'PUT', token, data: { real_voices: true } });
  // Made-up lines: 态度 near the end of a long one (Jerome: "often it's hidden at the end of a sentence somewhere").
  const long = '他大学毕业以后去北京的一家大医院上班，到现在已经五年了，他的工作态度一直很好，同事们都很喜欢他。';
  const seeded = await api<{ podcast: { status: string } }>(request, '/api/test/real-voices', {
    method: 'POST', data: { user_id: auth.user.id, lines: ['大家好，欢迎收听。', long, '最后回家做饭。'], title: 'Episode 7: Work and life' },
  });
  expect(seeded.podcast.status).toBe('indexed');
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Work words' } });
  await api(request, `/api/decks/${deck.id}/notes`, {
    method: 'POST', token, data: { hanzi: '态度', pinyin: 'tàidu', english: 'attitude', sentence_clue: '他的态度很好。', sentence_clue_translation: 'His attitude is good.' },
  });
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Work words', { exact: true }).first()).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
  const section = page.getByTestId('real-voices-section').first();
  await expect(section).toHaveAttribute('data-open', 'false', { timeout: 30_000 });
  await section.locator('.rv-head').click();
  const row = section.getByTestId('real-voice-row').first();
  const text = row.getByTestId('real-voice-text');
  await expect(text).toContainText('态度', { timeout: 30_000 });
  await row.scrollIntoViewIfNeeded();
  await shot(page, '14-answer-row-collapsed');
  // Collapsed: a window around the match, the word marked and on screen (not cut off at the end of the second line).
  await expect(text).toHaveAttribute('data-expanded', 'false');
  await expect(row.locator('.rv-zh')).toHaveText(/^….*工作态度/);
  const mark = row.locator('mark');
  const [markBox, zhBox] = [await mark.boundingBox(), await row.locator('.rv-zh').boundingBox()];
  expect(markBox!.y + markBox!.height).toBeLessThanOrEqual(zhBox!.y + zhBox!.height + 1);
  // A tap on the text opens the whole line (still marked); ▶ / Word / ⋯ stay as they were.
  const expand = row.getByTestId('real-voice-expand');
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expand.click();
  await expect(text).toHaveAttribute('data-expanded', 'true');
  await expect(expand).toHaveAttribute('aria-expanded', 'true');
  await expect(row.locator('.rv-zh')).toHaveText(long);
  await expect(mark).toHaveText('态度');
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, '15-answer-row-expanded');
  // A second tap closes it.
  await row.locator('.rv-zh').click();
  await expect(text).toHaveAttribute('data-expanded', 'false');
  await expect(row.locator('.rv-zh')).toHaveText(/^…/);
});

test('a card made in a recorded lesson hears that lesson first; nobody else hears it', async ({ page, request }) => {
  test.setTimeout(150_000);
  const a = await seed(request, 'lesson');
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: a.token, data: { name: 'Lesson words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, { method: 'POST', token: a.token, data: { hanzi: '银行', pinyin: 'yínháng', english: 'bank' } });
  const lesson = await api<{ call_id: string; index: { status: string }; student_piece_id: string; student: { status: string } }>(request, '/api/test/real-voices-lesson', {
    method: 'POST', data: { user_id: a.userId, note_id: note.id, student_lines: ['我觉得，呃，银行。', '银行。再说一遍？'] },
  });
  expect(lesson.index.status).toBe('indexed');
  expect(lesson.student.status).toBe('indexed');

  // The API: the lesson's moment first for this card, labelled with the tutor and the date.
  type M = { kind: string; preferred?: boolean; title: string; label: string; src: string };
  const r = await api<{ matches: M[] }>(request, `/api/real-voices?q=${encodeURIComponent('银行')}&note_id=${note.id}`, { token: a.token });
  expect(r.matches[0]).toMatchObject({ kind: 'call', preferred: true, title: 'Minghui in your lesson', label: '3 Oct' });
  // The lesson's lines carry English (the transcriber gave none: the index filled it in).
  expect((r.matches[0] as M & { segment: { english: string | null } }).segment.english).toBeTruthy();
  // His own lines are never returned (Dec 2026) — only with include_own=1, and then marked and last.
  expect(r.matches.some((m) => m.src === `call:${lesson.student_piece_id}`)).toBe(false);
  const withOwn = await api<{ matches: M[] }>(request, `/api/real-voices?q=${encodeURIComponent('银行')}&note_id=${note.id}&include_own=1`, { token: a.token });
  const own = withOwn.matches.filter((m) => (m as M & { own_voice?: boolean }).own_voice);
  expect(own.length).toBeGreaterThan(0);
  expect(own.every((m) => m.src === `call:${lesson.student_piece_id}`)).toBe(true);
  expect((withOwn.matches[withOwn.matches.length - 1] as M & { own_voice?: boolean }).own_voice).toBe(true);
  const clipUrl = `${API}/api/real-voices/clip?src=${encodeURIComponent(r.matches[0].src)}&from=0&to=4000`;
  const clip = await request.fetch(clipUrl, { headers: { Authorization: `Bearer ${a.token}` } });
  expect(clip.status()).toBe(200);
  expect(clip.headers()['content-type']).toContain('audio/webm');
  // Another learner never hears it.
  const b = await seed(request, 'lesson-other');
  const other = await api<{ matches: M[] }>(request, `/api/real-voices?q=${encodeURIComponent('银行')}`, { token: b.token });
  expect(other.matches.some((m) => m.kind === 'call')).toBe(false);
  const denied = await request.fetch(clipUrl, { headers: { Authorization: `Bearer ${b.token}` } });
  expect(denied.status()).toBe(404);

  // The listening card: the lesson's rows first, with its date — never the text, never his own voice.
  await page.goto(`/decks?session_token=${a.token}`);
  await expect(page.getByText('Lesson words')).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);
  const rows = page.getByTestId('listen-real-row');
  await expect(rows.first()).toContainText('🎧 Real · lesson · 3 Oct', { timeout: 30_000 });
  await expect(page.getByTestId('listen-real-rows')).not.toContainText('银行');
  await expect(page.locator(`[data-testid="listen-real-row"][data-src="call:${lesson.student_piece_id}"]`)).toHaveCount(0);
  expect(await rows.count()).toBeLessThanOrEqual(3);
  // ▶ plays it (the clip may already be on the device — the prefetch / auto-play — so no request is awaited).
  await rows.first().getByTestId('listen-real-play').click();
  await expect(rows.first()).toHaveClass(/listen-row--played/);
  await shot(page, '06-lesson-question');

  // The answer side: open on the lesson's moment, badged, with its English; never his own lines.
  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
  const section = page.getByTestId('real-voices-section').first();
  // Collapsed by default on the answer side (the example sentences come first); a tap opens it.
  await expect(section).toHaveAttribute('data-open', 'false', { timeout: 30_000 });
  await section.locator('.rv-head').click();
  await expect(section).toHaveAttribute('data-open', 'true');
  await expect(section.getByTestId('real-voice-lesson-badge').first()).toContainText('🎓 lesson · 3 Oct');
  await expect(section.getByTestId('real-voice-row').first().locator('.rv-en')).not.toBeEmpty();
  await expect(section.getByTestId('real-voices-own-toggle')).toHaveCount(0);
  // Compact rows: about two lines each, like the example sentences — not a big card per match.
  const firstRow = section.getByTestId('real-voice-row').first();
  expect((await firstRow.boundingBox())!.height).toBeLessThan(110);
  await section.scrollIntoViewIfNeeded();
  await shot(page, '07-lesson-answer');
  // ⋯ holds the secondary actions.
  await firstRow.getByTestId('real-voice-menu').click();
  await expect(firstRow.getByTestId('real-voice-open')).toBeVisible();
  await expect(firstRow.getByTestId('real-voice-more-context')).toBeVisible();
  await shot(page, '07b-lesson-answer-menu');
  await page.keyboard.press('Escape');
  await expect(firstRow.getByTestId('real-voice-open')).toBeHidden();
});

test('the homework pass: a listening card has the lesson under its sentences, a reading card\'s answer has the section', async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => localStorage.setItem('pass-hard-mode-v1', 'off'));
  const a = await seed(request, 'pass');
  const tutorEmail = `rv-pass-tutor-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const tutor = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email: tutorEmail, name: 'Minghui' } });
  const me = await api<{ email: string }>(request, '/api/auth/me', { token: a.token });
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', {
    method: 'POST', token: tutor.session_token, data: { recipient_email: me.email, role: 'tutor' },
  });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: a.token });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: tutor.session_token, data: { name: 'Lesson 3 Oct' } });
  for (const n of [
    { hanzi: '银行', pinyin: 'yínháng', english: 'bank', sentence_clue: '我去银行取钱。' },
    { hanzi: '电影', pinyin: 'diànyǐng', english: 'film' },
  ]) await api(request, `/api/decks/${deck.id}/notes`, { method: 'POST', token: tutor.session_token, data: n });
  const due = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  await api(request, `/api/relationships/${rel.data.id}/homework`, {
    method: 'POST', token: tutor.session_token, data: { items: [{ kind: 'deck', source_id: deck.id, mode: 'one_off', due_date: due }] },
  });
  const mine = await api<{ assignments: Array<{ id: string; target_id: string }> }>(request, '/api/me/homework', { token: a.token });
  const copy = await api<{ notes: Array<{ id: string; hanzi: string }> }>(request, `/api/decks/${mine.assignments[0].target_id}`, { token: a.token });
  const yinhang = copy.notes.find((n) => n.hanzi === '银行')!.id;
  // The homework was made in a recorded lesson: its 银行 was said there (and he said it too).
  const lesson = await api<{ student_piece_id: string }>(request, '/api/test/real-voices-lesson', {
    method: 'POST', data: { user_id: a.userId, note_id: yinhang, student_lines: ['我觉得，呃，银行。'] },
  });
  // 银行 reaches the device with only its listening card, so the pass shows it as one (its first angle).
  const listeningOnly = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(listeningOnly).filter((x) => x !== undefined);
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (o.note_id === yinhang && typeof o.card_type === 'string' && o.card_type !== 'audio_to_hanzi') return undefined;
      return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, listeningOnly(x)]));
    }
    return v;
  };
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    if (req.method() !== 'GET' || /\/api\/(audio|real-voices)/.test(req.url())) return route.fallback();
    const res = await route.fetch();
    if (!(res.headers()['content-type'] ?? '').includes('application/json')) return route.fulfill({ response: res });
    return route.fulfill({ response: res, json: listeningOnly(await res.json()) });
  });
  await stubSentences(page, yinhang);
  await page.goto(`/?session_token=${a.token}`);
  await expect(page.getByTestId('homework-home-card')).toBeVisible({ timeout: 60_000 });
  await page.goto(`/homework/${mine.assignments[0].id}`);
  await expect(page.getByTestId('hw-pass-card')).toBeVisible({ timeout: 30_000 });

  // Whichever word comes first: 银行 is a listening card with the lesson under its sentences; 电影 a reading card.
  for (let step = 0; step < 2; step++) {
    const listening = await page.getByTestId('listen-context').isVisible().catch(() => false);
    if (listening) {
      await expectRealUnderSentences(page);
      await expect(page.getByTestId('listen-real-row').first()).toContainText('🎧 Real · lesson · 3 Oct');
      await expect(page.getByTestId('listen-real-rows')).not.toContainText('银行');
      await expect(page.locator(`[data-testid="listen-real-row"][data-src="call:${lesson.student_piece_id}"]`)).toHaveCount(0);
      await shot(page, '08-pass-listening-question');
      await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
      const section = page.getByTestId('real-voices-section').first();
      // Collapsed by default on the answer side (the example sentences come first); a tap opens it.
  await expect(section).toHaveAttribute('data-open', 'false', { timeout: 30_000 });
  await section.locator('.rv-head').click();
  await expect(section).toHaveAttribute('data-open', 'true');
      await expect(section.getByTestId('real-voice-lesson-badge').first()).toContainText('🎓 lesson');
    } else {
      await expect(page.locator('.hanzi-large')).toHaveText('电影', { timeout: 15_000 });
      // The question side of a reading card never has real rows (the text would spoil it).
      await expect(page.getByTestId('listen-real-row')).toHaveCount(0);
      await page.getByTestId('skip-recording').click();
      const section = page.getByTestId('real-voices-section').first();
      await expect(section).toBeVisible({ timeout: 30_000 });
      await expect(section).toHaveAttribute('data-open', 'false');
      await section.getByRole('button', { name: /Heard in your audio/ }).click();
      await expect(section.getByTestId('real-voice-row').first()).toContainText('电影');
      await section.scrollIntoViewIfNeeded();
      await shot(page, '09-pass-reading-answer');
    }
    await page.getByTestId('hw-gotit').click();
  }
  // The pass's own requests may still be in flight through the listening-only route when the test ends.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
