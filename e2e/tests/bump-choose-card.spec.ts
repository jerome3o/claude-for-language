import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * "Hold ⚡ to choose the card" (shared/decks/bump-picker.ts, docs/STUDY_SESSION.md). Jerome on the homework pass
 * for 哪有哪有 ("Not at all! — modest reply to a compliment"): "it's something I will SAY, quickly … so I want the
 * English → Hanzi card, not the listening card." A TAP on ⚡ still bumps the listening card; a LONG PRESS opens the
 * picker: English → 中文 only → saved as a card-level bump → the session's first card is that English → 中文 card.
 * Then the picker on the bumped word shows what is in today, and unticking everything takes it out.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SHOTS_DIR;

// The phone the app is used on (folded Pixel Fold).
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined } });
test.beforeEach(async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem('pass-hard-mode-v1', 'off'));
  await skipFirstCardExplainer(context);
});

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

async function seedUser(request: APIRequestContext, tag: string, name: string) {
  const email = `bumppick-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.user.id, email, token: r.session_token };
}

/** Press and hold (a mouse held still past the long-press time): the picker, never the tap. */
async function hold(page: Page, selector: ReturnType<Page['locator']>) {
  await selector.scrollIntoViewIfNeeded();
  const box = (await selector.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
}

test('a long press on ⚡ chooses English → 中文 for 哪有哪有; the session shows that card first', async ({ page, request }) => {
  test.setTimeout(150_000);
  const tutor = await seedUser(request, 'tutor', 'Minghui');
  const student = await seedUser(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', {
    method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' },
  });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  // A spent budget: nothing new comes today unless ⚡ puts it there.
  await api(request, '/api/profile/study-budget', { method: 'PUT', token: student.token, data: { new_cards_per_day: 0, secondary_cards_per_day: 0 } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token: tutor.token, data: { name: 'Lesson 28 Nov' } });
  await api(request, `/api/decks/${deck.id}/notes?check=none`, {
    method: 'POST', token: tutor.token,
    data: { hanzi: '哪有哪有', pinyin: 'nǎ yǒu nǎ yǒu', english: 'Not at all! — modest reply to a compliment', fun_facts: '哪 (nǎ) where · 有 (yǒu) have — "where is there such a thing?"' },
  });
  const due = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  await api(request, `/api/relationships/${rel.data.id}/homework`, {
    method: 'POST', token: tutor.token, data: { items: [{ kind: 'deck', source_id: deck.id, mode: 'one_off', due_date: due }] },
  });
  const mine = await api<{ assignments: Array<{ id: string; target_id: string }> }>(request, '/api/me/homework', { token: student.token });
  const assignmentId = mine.assignments[0].id;
  const copy = await api<{ notes: Array<{ id: string; hanzi: string }> }>(request, `/api/decks/${mine.assignments[0].target_id}`, { token: student.token });
  const noteId = copy.notes[0].id;

  // E2E makes no TTS: give the word its clip in what the API hands the device, so a tap would bump its listening card.
  const CLIP = 'generated/e2e-nayou.mp3';
  const withClip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(withClip);
    if (v && typeof v === 'object') {
      const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withClip(x)]));
      if (o.id === noteId && 'audio_url' in o) o.audio_url = CLIP;
      return o;
    }
    return v;
  };
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    if (req.method() !== 'GET' || /\/api\/audio\//.test(req.url())) return route.fallback();
    const res = await route.fetch();
    if (!(res.headers()['content-type'] ?? '').includes('application/json')) return route.fulfill({ response: res });
    return route.fulfill({ response: res, json: withClip(await res.json()) });
  });
  await page.route('**/api/notes/*/ensure-audio', (route) =>
    route.fulfill({ json: { note: { id: noteId, audio_url: CLIP, updated_at: new Date().toISOString() }, word: 'ok', sentence: 'none' } }));
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));

  await page.goto(`/?session_token=${student.token}`);
  await expect(page.getByTestId('homework-home-card')).toBeVisible({ timeout: 60_000 });
  await page.goto(`/homework/${assignmentId}`);
  await expect(page.getByTestId('hw-pass-card')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('skip-recording').click();

  const extras = page.getByTestId('hw-pass-extras');
  const bump = extras.getByRole('button', { name: /Study it today|today ✓/ });
  await expect(bump).toHaveText('⚡ Study it today · listening card', { timeout: 15_000 });
  // The quiet cue, the first few times.
  await expect(page.getByTestId('bump-hold-hint')).toHaveText('Hold ⚡ to choose the card');

  // ---- Long press: the picker, the tap's listening card ticked — nothing bumped by the press itself.
  await hold(page, bump);
  const picker = page.getByTestId('bump-picker');
  await expect(picker).toBeVisible();
  await expect(bump).toHaveAttribute('aria-pressed', 'false');
  await expect(picker.locator('.bump-picker-name')).toHaveText(['English → 中文', 'Listen → 中文', '中文 → meaning']);
  await expect(picker.getByTestId('bump-picker-audio_to_hanzi').locator('input')).toBeChecked();
  await expect(picker.getByTestId('bump-picker-meaning_to_hanzi')).toContainText('Say it — production');
  await picker.getByTestId('bump-picker-audio_to_hanzi').click();
  await picker.getByTestId('bump-picker-meaning_to_hanzi').click();
  await expect(picker.getByTestId('bump-picker-save')).toHaveText('⚡ Study English → 中文 today');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/01-pass-picker.png` });
  await picker.getByTestId('bump-picker-save').click();
  await expect(picker).toHaveCount(0);
  await expect(bump).toHaveText('⚡ English → 中文 today ✓');
  await expect(page.getByTestId('pass-bump-hint')).toHaveText('Its other cards come later, with your daily new cards.');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/02-pass-english-today.png` });
  await expect
    .poll(async () => (await api<{ bumps: Array<{ hanzi: string; source: string; card_types: string[] | null }> }>(request, '/api/me/bumps', { token: student.token })).bumps
      .map((b) => [b.hanzi, b.source, b.card_types]), { timeout: 15_000 })
    .toEqual([['哪有哪有', 'homework_pass', ['meaning_to_hanzi']]]);

  // ---- The picker on the bumped word: what is in today, marked.
  await hold(page, bump);
  await expect(picker).toBeVisible();
  await expect(picker.getByTestId('bump-picker-meaning_to_hanzi').locator('input')).toBeChecked();
  await expect(picker.getByTestId('bump-picker-meaning_to_hanzi')).toContainText('⚡ in today');
  await picker.getByTestId('bump-picker-audio_to_hanzi').click();
  await expect(picker.getByTestId('bump-picker-save')).toHaveText('⚡ Study 2 cards today');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/03-picker-bumped.png` });
  // Back out: nothing changes.
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker).toHaveCount(0);
  await expect(bump).toHaveText('⚡ English → 中文 today ✓');

  // ---- The session: the bumped English → 中文 card first (the English prompt, not the hanzi), ⚡ badge.
  await page.goto('/study?autostart=true');
  await expect(page.getByTestId('study-bump-badge')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.study-fullscreen')).toContainText('Not at all!');
  await expect(page.locator('.study-fullscreen')).not.toContainText('哪有哪有');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/04-session-english-card.png` });

  // ---- Untick everything: "Take it out of today".
  await page.goto(`/cards/${noteId}`);
  const hub = page.getByTestId('bump-button');
  await expect(hub).toHaveText('⚡ English → 中文 today ✓', { timeout: 30_000 });
  await hold(page, hub);
  await expect(picker).toBeVisible();
  await picker.getByTestId('bump-picker-meaning_to_hanzi').click();
  await expect(picker.getByTestId('bump-picker-save')).toHaveText('Take it out of today');
  await picker.getByTestId('bump-picker-save').click();
  await expect(hub).toHaveAttribute('aria-pressed', 'false');
  await expect
    .poll(async () => (await api<{ bumps: unknown[] }>(request, '/api/me/bumps', { token: student.token })).bumps.length, { timeout: 15_000 })
    .toBe(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
