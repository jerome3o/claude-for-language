import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

/**
 * Today is the session (docs/STUDY_SESSION.md "Leaving Study and coming back"): a card answered by SPEAKING comes
 * back as it was — its "You said" — never as a typed answer. Jerome, Nov 2026: he said "它是一个内心强大的人" for 强大
 * ("powerful"), the back showed "You said … ✓ Used in a sentence" and 🎤 Say it again; after another view and back
 * (or the phone dropping the app) the same card showed "✗ 8 extra characters · YOUR ANSWER 它是一个内心强大的人" — the
 * typed-answer diff — because only the text survived, not that it was spoken. The resume point now carries how the
 * answer was given and its transcripts (shared/study/resume.ts `resumeAnswerFields` / `restoredAnswer`), and a read
 * card's take is kept in IndexedDB. Checked after ✕ → the Decks page → Study again, and after a reload (memory gone both times).
 */
test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1,
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
  },
});

const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string, wait = 1800) => {
  if (!SHOTS) return;
  await page.waitForTimeout(wait); // past the "right" moment's confetti
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SAID = '它是一个内心强大的人。';
const SAID_SHOWN = '它是一个内心强大的人';

async function api<T = unknown>(
  request: APIRequestContext,
  path: string,
  opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {},
): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** A new account with the one word 强大, only [keep]'s card in the queue; every take is heard as SAID. */
async function setUp(page: Page, request: APIRequestContext, keep: 'hanzi_to_meaning' | 'meaning_to_hanzi') {
  await skipFirstCardExplainer(page.context());
  await page.route('**/api/transcribe/live', (route) => route.fulfill({ json: { provider: 'upload' } }));
  await page.route(/\/api\/transcribe$/, (route) => route.fulfill({ json: { text: SAID, language: 'zh', provider: 'e2e' } }));
  await page.route('**/api/notes/*/ensure-audio', (route) => route.abort());
  await page.route('**/api/sentences/top-up', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"queued":0,"note_ids":[]}' }));
  const email = `resume-spoken-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Resume spoken' } });
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: 'Everyday words' } });
  const note = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes?check=none`, {
    method: 'POST', token, data: { hanzi: '强大', pinyin: 'qiángdà', english: 'powerful' },
  });
  const others = ['hanzi_to_meaning', 'meaning_to_hanzi', 'audio_to_hanzi'].filter((t) => t !== keep);
  await api(request, '/api/me/card-holds', { method: 'POST', token, data: { note_ids: [note.id], card_types: others, kind: 'suspend' } });
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('Everyday words').first()).toBeVisible({ timeout: 30000 });
  const studyUrl = `/study?deck=${deck.id}&autostart=true`;
  const ready = keep === 'hanzi_to_meaning' ? page.getByRole('button', { name: 'Record Your Pronunciation' }) : page.getByTestId('spoken-mic');
  await expect(async () => {
    await page.goto(studyUrl);
    await expect(ready).toBeVisible({ timeout: 10000 });
  }).toPass({ timeout: 90000 });
  return { studyUrl, ready };
}

/** ✕, the Decks page, then Study again. */
async function awayAndBack(page: Page, studyUrl: string) {
  await page.getByTestId('study-close').click();
  await expect(page).not.toHaveURL(/\/study/);
  await page.goto('/decks');
  await expect(page.getByText('Everyday words').first()).toBeVisible({ timeout: 30000 });
  await page.goto(studyUrl);
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 30000 });
}

test('a spoken sentence on English → 汉字 comes back spoken (You said, Say it again), never as a typed diff', async ({ page, request }) => {
  test.setTimeout(180_000);
  const { studyUrl, ready: mic } = await setUp(page, request, 'meaning_to_hanzi');
  await mic.click();
  await page.waitForTimeout(1200);
  await page.getByTestId('spoken-mic').click();
  await page.getByTestId('spoken-review-submit').click({ timeout: 15000 });
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 15000 });

  const expectSpokenBack = async () => {
    const said = page.getByTestId('spoken-result');
    await expect(said).toBeVisible({ timeout: 15000 });
    await expect(said).toHaveAttribute('data-state', 'sentence');
    await expect(said).toContainText(SAID_SHOWN);
    await expect(page.getByTestId('spoken-say-again')).toBeVisible();
    await expect(page.getByTestId('typed-answer-diff')).toHaveCount(0);
    await expect(page.getByText(/extra characters?/)).toHaveCount(0);
  };
  await expectSpokenBack();

  // Away and back.
  await awayAndBack(page, studyUrl);
  await expectSpokenBack();

  // A reload (the phone dropped the tab): memory is gone, the resume point still says it was spoken.
  await page.reload();
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 30000 });
  await expectSpokenBack();
  await shot(page, 'resume-spoken-01-typing-card-after-reload');
});

test('a read card take with a sentence comes back with its You said box after leaving and a reload', async ({ page, request }) => {
  test.setTimeout(180_000);
  const { studyUrl, ready: record } = await setUp(page, request, 'hanzi_to_meaning');
  await record.click();
  const stop = page.getByRole('button', { name: 'Stop Recording' });
  await expect(stop).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await stop.click();
  await page.getByRole('button', { name: 'Check Answer' }).click();
  await expect(page.getByTestId('study-card-back')).toBeVisible();

  const expectTakeBack = async () => {
    const box = page.getByTestId('you-said');
    await expect(box).toHaveAttribute('data-state', 'sentence', { timeout: 15000 });
    await expect(box).toContainText(SAID_SHOWN);
    // The word ✓ as a pill; the box carries the sentence's own tone (docs/INSTANT_FEEDBACK.md "Word ✓, sentence ✓ / ≈ / ✗").
    await expect(page.getByTestId('you-said-word')).toBeVisible();
    await expect(box).toHaveAttribute('data-sentence-tone', /right|close|wrong|checking|unknown/);
    await expect(page.getByRole('button', { name: 'Record again' })).toBeVisible();
    await expect(page.getByTestId('typed-answer-diff')).toHaveCount(0);
    await expect(page.getByText(/extra characters?/)).toHaveCount(0);
  };
  await expectTakeBack();

  await awayAndBack(page, studyUrl);
  await expectTakeBack();

  await page.reload();
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 30000 });
  await expectTakeBack();
  // The take itself came back too (IndexedDB): ⋯ → "Play my recording" is there.
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: /Play my recording/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await shot(page, 'resume-spoken-02-read-card-after-reload');
});
