import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what this test is about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

/**
 * 🎧 Real voices (docs/REAL_VOICES.md): `POST /api/test/real-voices` seeds a ready podcast episode
 * made of generated silence and made-up lines (one token per character) + a Watch video with the
 * same lines, both indexed at once. The explorer's Word view shows "Heard in your audio" with a
 * playable clip, the Add page finds a phrase, and a listening card's question side has audio-only
 * real rows. Synthetic audio only.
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
  await addSection.locator('[data-testid="real-voice-row"][data-kind="podcast"]').first().getByTestId('real-voice-open').click();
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

test('a listening card: real rows on the question side, audio only', async ({ page, request }) => {
  test.setTimeout(150_000);
  const a = await seed(request, 'card');
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: a.token, data: { name: 'Errands' } });
  await api(request, `/api/decks/${deck.id}/notes`, { method: 'POST', token: a.token, data: { hanzi: '银行', pinyin: 'yínháng', english: 'bank' } });
  await page.goto(`/decks?session_token=${a.token}`);
  await expect(page.getByText('Errands')).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);
  const rows = page.getByTestId('real-voice-question-row');
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  await expect(rows.first()).toContainText('🎧 Real · podcast');
  // Never the text or the source's title on the question side.
  await expect(page.getByTestId('real-voice-question')).not.toContainText('银行');
  await expect(page.getByTestId('real-voice-question')).not.toContainText('Episode');
  const clip = page.waitForResponse((r) => r.url().includes('/api/real-voices/clip') && r.status() === 200);
  await rows.first().getByTestId('real-voice-question-sentence').click();
  await clip;
  await shot(page, '05-listening-question');
});

test('a card made in a recorded lesson hears that lesson first; nobody else hears it', async ({ page, request }) => {
  test.setTimeout(150_000);
  const a = await seed(request, 'lesson');
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: a.token, data: { name: 'Lesson words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, { method: 'POST', token: a.token, data: { hanzi: '银行', pinyin: 'yínháng', english: 'bank' } });
  const lesson = await api<{ call_id: string; index: { status: string } }>(request, '/api/test/real-voices-lesson', { method: 'POST', data: { user_id: a.userId, note_id: note.id } });
  expect(lesson.index.status).toBe('indexed');

  // The API: the lesson's moment first for this card, labelled with the tutor and the date.
  type M = { kind: string; preferred?: boolean; title: string; label: string; src: string };
  const r = await api<{ matches: M[] }>(request, `/api/real-voices?q=${encodeURIComponent('银行')}&note_id=${note.id}`, { token: a.token });
  expect(r.matches[0]).toMatchObject({ kind: 'call', preferred: true, title: 'Minghui in your lesson', label: '3 Oct' });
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

  // The listening card: the lesson's row first, with its date — never the text.
  await page.goto(`/decks?session_token=${a.token}`);
  await expect(page.getByText('Lesson words')).toBeVisible({ timeout: 30000 });
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
  await untilListeningCard(page);
  const rows = page.getByTestId('real-voice-question-row');
  await expect(rows.first()).toContainText('🎧 Real · lesson · 3 Oct', { timeout: 30_000 });
  await expect(page.getByTestId('real-voice-question')).not.toContainText('银行');
  const played = page.waitForResponse((res) => res.url().includes('/api/real-voices/clip') && res.status() === 200);
  await rows.first().getByTestId('real-voice-question-sentence').click();
  await played;
  await shot(page, '06-lesson-question');

  // The answer side: the section (collapsed) opens on the lesson's moment, badged.
  await page.getByRole('button', { name: /Skip recording|Show answer|Check Answer/i }).first().click();
  const section = page.getByTestId('real-voices-section');
  await expect(section).toBeVisible({ timeout: 30_000 });
  await section.getByRole('button', { name: /Heard in your audio/ }).click();
  await expect(page.getByTestId('real-voice-lesson-badge').first()).toHaveText('🎓 Minghui in your lesson · 3 Oct');
  await section.scrollIntoViewIfNeeded();
  await shot(page, '07-lesson-answer');
});
