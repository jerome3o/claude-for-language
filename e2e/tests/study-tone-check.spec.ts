import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what these tests are about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));

/**
 * The tone check (docs/STUDY_SESSION.md "Tone check"): a spoken answer whose transcript MATCHES the card (只有 heard as
 * 只有) is still ✗ when Azure marks a tone wrong — the answer red, the row ≈ with the (honest) why ("Tones: 只 may be
 * off — should be zhǐ (3rd)"), each expected character a bar to its score with the pass line, a tap on one showing its
 * numbers, the rating buttons untouched. A neutral tone (the card's pinyin) is never a tone problem. Azure is never called: the assessment is
 * answered by the spec (a flagged tone; a dead network) or by the worker's E2E stand-in (all right).
 * The helpers are the ones of study-speak-answer.spec.ts (Soniox faked in the page).
 */
test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
  },
});

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const FAKE_WS = 'wss://fake-soniox.test/transcribe-websocket';

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/**
 * Soniox stand-in: interim 油 while audio arrives, the final 油 after the end-of-audio frame. `refuse`
 * errors at once. `texts`: what each take in turn hears (the last one repeats) — default 油.
 */
async function fakeSoniox(page: Page, mode: 'ok' | 'refuse' = 'ok', texts: string[] = ['油']) {
  await page.addInitScript(([fakeUrl, fakeMode, heard]) => {
    const Real = window.WebSocket;
    const stats = { chunks: 0, ended: false, takes: 0, config: null as null | Record<string, unknown>, protocols: null as null | string[] };
    (window as unknown as { __soniox: typeof stats }).__soniox = stats;
    class FakeSoniox extends EventTarget {
      readyState = 0;
      onopen: ((e: Event) => void) | null = null;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      onclose: ((e: CloseEvent) => void) | null = null;
      private text: string;
      private configured = false;
      private chunks = 0;
      constructor(public url: string, protocols?: string | string[]) {
        super();
        this.text = (heard as string[])[Math.min(stats.takes, (heard as string[]).length - 1)];
        stats.takes++;
        // Like Soniox since Oct 2026: the key comes WITH the connection (subprotocols
        // 'soniox-api-key' + key), never in the config frame.
        stats.protocols = protocols === undefined ? null : ([] as string[]).concat(protocols);
        setTimeout(() => { this.readyState = 1; this.onopen?.(new Event('open')); }, 20);
      }
      private reply(o: object) { this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(o) })); }
      send(data: unknown) {
        if (!this.configured) {
          this.configured = true; // the first frame of a connection is its config
          stats.config = JSON.parse(String(data));
          const authed = stats.protocols?.[0] === 'soniox-api-key' && !!stats.protocols[1];
          if (!authed || 'api_key' in stats.config!) {
            setTimeout(() => {
              this.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ tokens: [], error_code: 401, error_message: 'key not sent with the connection' }) }));
              this.readyState = 3;
              this.onclose?.(new CloseEvent('close'));
            }, 20);
            return;
          }
          if (fakeMode === 'refuse') {
            setTimeout(() => {
              this.reply({ tokens: [], error_code: 402, error_message: 'Balance exhausted' });
              this.readyState = 3;
              this.onclose?.(new CloseEvent('close'));
            }, 20);
          }
          return;
        }
        if (data !== '') {
          stats.chunks++;
          this.chunks++;
          if (this.chunks === 2) this.reply({ tokens: [{ text: this.text, is_final: false }] });
          return;
        }
        stats.ended = true;
        setTimeout(() => {
          this.reply({ tokens: [{ text: this.text, is_final: true }, { text: '<fin>', is_final: true }] });
          this.reply({ tokens: [], finished: true });
        }, 30);
      }
      close() { this.readyState = 3; }
    }
    window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
      return String(url) === fakeUrl ? new FakeSoniox(String(url), protocols) : new Real(url, protocols);
    } as unknown as typeof WebSocket;
  }, [FAKE_WS, mode, texts] as const);
  await page.route('**/api/transcribe/live', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      provider: 'soniox', api_key: 'snx_temp_e2e', expires_at: new Date(Date.now() + 1800e3).toISOString(),
      websocket_url: FAKE_WS, model: 'stt-rt-v5', language_hints: ['zh', 'en'],
    }),
  }));
}

/** Rate read cards Good until a typing card (with its 🎤) is up. */
async function nextTypingCard(page: Page) {
  const gotIt = page.getByRole('button', { name: 'Got it' });
  const skip = page.getByTestId('skip-recording');
  const mic = page.getByTestId('spoken-mic');
  const nothingDue = page.getByText('Nothing due right now');
  const studyUrl = page.url();
  for (let i = 0; i < 10; i++) {
    await expect(skip.or(mic).or(nothingDue).first()).toBeVisible({ timeout: 20000 });
    // The session can be built before the first sync has every card of the note on the device:
    // the other card types come up once Study is opened again.
    if (await nothingDue.isVisible().catch(() => false)) {
      await page.goto(studyUrl);
      continue;
    }
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
    if (await mic.isVisible().catch(() => false)) {
      // A listen card first tries to build multiple-choice options (they fail without an AI key
      // here) and falls back to typing: wait for that to settle before using the 🎤.
      await page.waitForTimeout(300);
      await expect(page.getByText('Generating options...')).toHaveCount(0, { timeout: 15000 });
      await expect(mic).toBeVisible();
      return;
    }
    await page.waitForTimeout(500);
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
    // Between cards (or a listen card still building its options): look again.
    if (!(await skip.isVisible().catch(() => false))) continue;
    await skip.click();
    await page.getByRole('button', { name: /^Good/ }).first().click();
    await page.waitForTimeout(800);
  }
  await expect(mic).toBeVisible();
}

/**
 * `listenOnly`: the meaning → hanzi card is suspended, so the typing card is the listening one — where an answer said
 * inside a sentence stays "≈ Contains the answer" (on meaning → hanzi it is "✓ Used in a sentence", covered by
 * production-card-sentence.spec.ts).
 */
async function seed(page: Page, request: APIRequestContext, note = { hanzi: '由', pinyin: 'yóu', english: 'from; by' }, opts: { listenOnly?: boolean; meaningOnly?: boolean } = {}) {
  const email = `speak-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const auth = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Speaker' } });
  const token = auth.session_token;
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: '说出答案' } });
  const created = await api<{ id: string }>(request, `/api/decks/${deck.id}/notes`, { method: 'POST', token, data: note });
  if (opts.listenOnly || opts.meaningOnly) {
    const held = opts.listenOnly ? 'meaning_to_hanzi' : 'audio_to_hanzi';
    await api(request, '/api/me/card-holds', { method: 'POST', token, data: { note_ids: [created.id], card_types: [held], kind: 'suspend' } });
  }
  await page.goto(`/decks?session_token=${token}`);
  await expect(page.getByText('说出答案').first()).toBeVisible({ timeout: 30000 });
  if (opts.listenOnly || opts.meaningOnly) {
    // The hold has to be on the device before the session is built.
    await expect.poll(() => page.evaluate(() => new Promise<number>((resolve) => {
      const open = indexedDB.open('ChineseLearningDB');
      open.onerror = () => resolve(0);
      open.onsuccess = () => {
        try {
          const req = open.result.transaction('cardHolds', 'readonly').objectStore('cardHolds').count();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(0);
        } catch { resolve(0); }
      };
    })), { timeout: 30000 }).toBeGreaterThan(0);
  }
  await page.goto(`/study?deck=${deck.id}&autostart=true`);
}

test.describe.configure({ timeout: 90000 });

const ZHIYOU = { hanzi: '只有', pinyin: 'zhǐyǒu', english: 'only' };

async function sayIt(page: Page) {
  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('只有', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-review')).toBeVisible({ timeout: 8000 });
  await page.getByTestId('spoken-review-submit').click();
}

test('a tone Azure marks wrong makes a matching transcript ✗, with the tone label and the pinyin he should have said', async ({ page, request }) => {
  await fakeSoniox(page, 'ok', ['只有']);
  const asked: string[] = [];
  await page.route('**/api/pronunciation/assess', async (route) => {
    asked.push(route.request().postData() ?? '');
    await route.fulfill({
      json: {
        checked: true, status: 'Success', score: 74, mode: 'fussy', result: null,
        char_scores: [
          { char: '只', score: 62, error: 'None', tone_suspect: true, initial_score: 95, final_score: 41, final_tone: 3 },
          { char: '有', score: 96, error: 'None', tone_suspect: true, initial_score: 97, final_score: 95, final_tone: 3 },
        ],
      },
    });
  });
  await seed(page, request, ZHIYOU, { meaningOnly: true });
  await sayIt(page);

  const answer = page.getByTestId('spoken-answer');
  await expect(answer).toHaveText('只有', { timeout: 8000 });
  await expect(answer).toHaveAttribute('data-verdict', 'exact'); // the transcript matched…
  await expect(answer).toHaveClass(/spoken-answer-hanzi--wrong/); // …the tones did not
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-tone-check', 'fail');
  await expect(said).toHaveAttribute('data-state', 'close');
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Tones: 只 may be off — should be zhǐ (3rd)');
  const chars = said.getByTestId('tone-check-char');
  await expect(chars).toHaveCount(2);
  await expect(chars.nth(0)).toHaveAttribute('data-issue', 'tone');
  await expect(chars.nth(0)).toContainText('zhǐ');
  await expect(chars.nth(0)).toContainText('tone?');
  await expect(chars.nth(1)).toHaveAttribute('data-issue', 'ok');
  // Each tile is a bar to its score with the pass line, and says so to a screen reader.
  await expect(chars.nth(0)).toHaveAttribute('data-score', '62');
  await expect(chars.nth(0)).toHaveAttribute('data-line', '82');
  await expect(chars.nth(0)).toHaveAttribute('aria-label', '只 62 of 100, needs 82 — the tone may be off');
  // The reference was the card's word with its expected tones, and the ✗ never rates the card.
  expect(asked.length).toBe(1);
  expect(asked[0]).toContain('只有');
  expect(asked[0]).toMatch(/name="tones"\r\n\r\n3 3\r\n/);
  for (const r of [/^Again/, /^Hard/, /^Good/, /^Easy/]) await expect(page.getByRole('button', { name: r }).first()).toBeEnabled();
  // Tap a tile → its numbers: the score and the line, the weaker part, the pinyin, ▶ (never throws).
  await chars.nth(0).click();
  const detail = said.getByTestId('tone-check-detail');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('62 of 100');
  await expect(detail).toContainText('Needs 82');
  await expect(detail).toContainText('The vowel / tone part');
  await expect(detail).toContainText('41 · weakest');
  await expect(detail).toContainText('Should be zhǐ (3rd)');
  await detail.getByTestId('tone-check-detail-play').click();
  await chars.nth(0).click();
  await expect(detail).toHaveCount(0);
});

test('a neutral tone is never a tone problem: 地方 with a weak 方 (fang) passes Fussy', async ({ page, request }) => {
  await fakeSoniox(page, 'ok', ['地方']);
  await page.route('**/api/pronunciation/assess', (route) => route.fulfill({
    json: {
      checked: true, status: 'Success', score: 84, mode: 'fussy', result: null,
      char_scores: [
        { char: '地', score: 90, error: 'None', tone_suspect: true, initial_score: 94, final_score: 88, final_tone: 4 },
        { char: '方', score: 81, error: 'None', tone_suspect: true, initial_score: 93, final_score: 62, final_tone: 1 },
      ],
    },
  }));
  await seed(page, request, { hanzi: '地方', pinyin: 'dìfang', english: 'place' }, { meaningOnly: true });
  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('地方', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-review')).toBeVisible({ timeout: 8000 });
  await page.getByTestId('spoken-review-submit').click();
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-tone-check', 'pass', { timeout: 10000 });
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Match');
  const chars = said.getByTestId('tone-check-char');
  await expect(chars.nth(1)).toHaveAttribute('data-line', '80'); // a neutral syllable's line is the Normal one
});

test('every tone right (the worker’s E2E stand-in): ✓ Match and "Tones ✓"', async ({ page, request }) => {
  await fakeSoniox(page, 'ok', ['只有']);
  await seed(page, request, ZHIYOU, { meaningOnly: true });
  await sayIt(page);
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-tone-check', 'pass', { timeout: 10000 });
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Match');
  await expect(page.getByTestId('spoken-answer')).toHaveClass(/spoken-answer-hanzi--right/);
});

test('the check cannot be had (network error): "Tones not checked", the transcript decides, nothing hangs', async ({ page, request }) => {
  await fakeSoniox(page, 'ok', ['只有']);
  await page.route('**/api/pronunciation/assess', (route) => route.abort('failed'));
  await seed(page, request, ZHIYOU, { meaningOnly: true });
  await sayIt(page);
  const said = page.getByTestId('spoken-result');
  await expect(said.getByTestId('tone-check')).toHaveText('Tones not checked', { timeout: 10000 });
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Match');
  await expect(page.getByTestId('spoken-answer')).toHaveClass(/spoken-answer-hanzi--right/);
  await page.getByRole('button', { name: /^Good/ }).first().click();
});
