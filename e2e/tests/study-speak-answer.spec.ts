import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { skipFirstCardExplainer } from './fixtures/explainer';

// The first-card explainer is not what these tests are about (fixtures/explainer.ts).
test.beforeEach(async ({ context }) => skipFirstCardExplainer(context));

/**
 * Say the answer on a typing card (docs/STUDY_SESSION.md "Say the answer"): 🎤 streams to the
 * live transcriber (Soniox, faked in the page), the transcript shows as it is spoken, ⏹ stops it
 * and the transcript waits on the REVIEW step (big hanzi + pinyin, 🔁 Retry · ✏️ Edit · ✓ Submit);
 * ✓ Submit checks it. A homophone (油 for 由) is right by sound; the review event keeps the
 * transcript as its answer and the take as its recording. Live AND upload failing: "Couldn't
 * transcribe — tap to retry", nothing submitted. "Skip the review" (Settings) checks it at once.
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

/** Review events on this device, newest last, with whether a recording is queued / was uploaded for them. */
async function localReviews(page: Page): Promise<Array<{ id: string; card_type: string; user_answer: string | null; recording: boolean }>> {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('ChineseLearningDB');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const idb = open.result;
      const tx = idb.transaction(['reviewEvents', 'cards', 'pendingRecordings'], 'readonly');
      const events = tx.objectStore('reviewEvents').getAll();
      const cards = tx.objectStore('cards').getAll();
      const recs = tx.objectStore('pendingRecordings').getAllKeys();
      tx.oncomplete = () => {
        const typeOf = new Map((cards.result as Array<{ id: string; card_type: string }>).map(c => [c.id, c.card_type]));
        const withRec = new Set(recs.result as string[]);
        resolve((events.result as Array<{ id: string; card_id: string; user_answer: string | null; reviewed_at: string }>)
          .sort((a, b) => a.reviewed_at.localeCompare(b.reviewed_at))
          .map(e => ({ id: e.id, card_type: typeOf.get(e.card_id) ?? '?', user_answer: e.user_answer, recording: withRec.has(e.id) })));
      };
    };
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

test('say the answer: live text, then the review (no keyboard), Submit — a homophone is right by sound, the take is kept', async ({ page, request }) => {
  await fakeSoniox(page);
  let uploads = 0;
  await page.route(/\/api\/transcribe$/, (route) => { uploads++; return route.fulfill({ json: { text: '油', language: 'zh' } }); });
  await seed(page, request);

  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  // Live: the provisional 油 shows in the box while speaking.
  await expect(page.getByTestId('spoken-live')).toContainText('油', { timeout: 10000 });
  await expect(page.getByTestId('spoken-cancel')).toBeVisible();
  await page.getByTestId('spoken-mic').click(); // ⏹ stop → the review

  // The review: what was said, big, with the device's pinyin — read-only, nothing focused, not checked.
  const review = page.getByTestId('spoken-review');
  await expect(review).toBeVisible({ timeout: 8000 });
  await expect(page.getByTestId('spoken-review-text')).toHaveText('油');
  await expect(page.getByTestId('spoken-review-pinyin')).toHaveText('yóu');
  await expect(page.getByTestId('study-card-back')).toBeHidden();
  await expect(page.getByPlaceholder(/Type/)).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
  // One row: 🔁 Retry · ✏️ Edit on the left, the wide ✓ Submit on the right.
  const [rb, eb, sb] = [
    await page.getByTestId('spoken-review-retry').boundingBox(),
    await page.getByTestId('spoken-review-edit').boundingBox(),
    await page.getByTestId('spoken-review-submit').boundingBox(),
  ];
  expect(rb!.x).toBeLessThan(eb!.x);
  expect(eb!.x).toBeLessThan(sb!.x);
  expect(sb!.width).toBeGreaterThan(eb!.width);
  expect(Math.abs(sb!.y - rb!.y)).toBeLessThan(2);
  expect(sb!.height).toBeGreaterThanOrEqual(44);
  await page.getByTestId('spoken-review-submit').click();

  // The card's answer once (green: it counts), then ONE compact "You said" row: 油 marked as
  // written differently, the chip still ✓ (shared/cards/spoken-result.ts).
  const answer = page.getByTestId('spoken-answer');
  await expect(answer).toBeVisible({ timeout: 8000 });
  await expect(answer).toHaveAttribute('data-verdict', 'sound');
  await expect(answer).toHaveText('由');
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-state', 'sound');
  await expect(said.getByTestId('spoken-result-hanzi')).toHaveText('油');
  await expect(said.getByTestId('spoken-result-pinyin')).toHaveText('yóu');
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Sounded right — written 油');
  await expect(said.locator('[data-mark="differs"]')).toHaveText('油');
  await expect(said.getByTestId('spoken-result-label')).toHaveText('You said 油 (yóu). Sounded right — written differently (油); the card writes 由.');
  // Nothing said twice: no diff, no second copy of the answer.
  await expect(page.locator('.answer-diff')).toHaveCount(0);
  expect(uploads).toBe(0);
  const stats = await page.evaluate(() => (window as unknown as { __soniox: { config: Record<string, unknown>; ended: boolean } }).__soniox);
  expect(stats.config).not.toHaveProperty('context'); // the answer never biases the recogniser
  expect(stats.ended).toBe(true);

  await page.getByRole('button', { name: /^Good/ }).first().click();
  await expect.poll(async () => (await localReviews(page)).filter(r => r.card_type !== 'hanzi_to_meaning').length, { timeout: 10000 }).toBe(1);
  const typed = (await localReviews(page)).find(r => r.card_type !== 'hanzi_to_meaning')!;
  expect(typed.user_answer).toBe('油');
  expect(typed.recording).toBe(true);
});

test('the answer said inside a sentence is right — the read card\'s yellow "Contains the answer", nothing red', async ({ page, request }) => {
  // Jerome said 他长得很好。 for 长得 and every character came back red; same rule here with 由.
  await fakeSoniox(page, 'ok', ['这件事由我负责。']);
  await seed(page, request, undefined, { listenOnly: true });

  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('由我负责', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await page.getByTestId('spoken-review-submit').click();

  const contains = page.getByTestId('spoken-answer');
  await expect(contains).toBeVisible({ timeout: 8000 });
  await expect(contains).toHaveAttribute('data-verdict', 'contains');
  await expect(contains).toHaveText('由');
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-state', 'contains');
  await expect(said.getByTestId('spoken-result-hanzi')).toHaveText('这件事由我负责'); // a word card: the recogniser's 。 is dropped
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Contains the answer');
  await expect(said.locator('[data-mark="right"]')).toHaveText('由');
  await expect(page.getByTestId('study-card-back').locator('.diff-wrong, [data-mark="wrong"]')).toHaveCount(0);
  await expect(page.getByTestId('typed-answer-diff')).toHaveCount(0);
});

test('Jerome\'s 狼 said 朗 (tones off): the answer once with its pinyin and meaning, ONE compact "You said" row — ≈ Close, 朗 marked — nothing said twice', async ({ page, request }) => {
  await fakeSoniox(page, 'ok', ['朗']);
  await seed(page, request, { hanzi: '狼', pinyin: 'láng', english: 'wolf' });

  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('朗', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await page.getByTestId('spoken-review-submit').click();

  const back = page.getByTestId('study-card-back');
  const answer = page.getByTestId('spoken-answer');
  await expect(answer).toHaveText('狼', { timeout: 8000 });
  await expect(answer).toHaveAttribute('data-verdict', 'close');
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-state', 'close');
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Tone off on 狼');
  await expect(said.getByTestId('spoken-result-chip')).toHaveAttribute('data-icon', 'approx');
  await expect(said.locator('[data-mark="tone"]')).toHaveText('朗');
  await expect(said.getByTestId('spoken-result-label')).toHaveText('You said 朗 (lǎng). Close. Tone off on 狼. Tone off: 朗. Answer: 狼.');
  // The row's second line is the answer he was trying to say (Jerome, Dec 2026: "we could just have the correct answer
  // there"), never his own pinyin — that waits behind a tap on what he said.
  await expect(said.getByTestId('spoken-result-target')).toHaveAttribute('data-kind', 'word');
  await expect(said.getByTestId('spoken-result-target-hanzi')).toHaveText('狼');
  await expect(said.getByTestId('spoken-result-target-pinyin')).toHaveText('láng');
  await expect(said.getByTestId('spoken-result-pinyin')).toHaveCount(0);
  await said.getByTestId('spoken-result-hanzi').click();
  await expect(said.getByTestId('spoken-result-pinyin')).toHaveText('lǎng');
  await said.getByTestId('spoken-result-hanzi').click();
  // Said once, the card's pinyin straight under the answer: no diff, no ↓, no pill.
  await expect(back.locator('.answer-diff, .answer-diff-arrow, .you-said')).toHaveCount(0);
  await expect(back.getByText('朗', { exact: true })).toHaveCount(1);
  const [a, py, meaning, row] = [
    await answer.boundingBox(),
    await back.locator('.pinyin').first().boundingBox(),
    await back.locator('.study-back-meaning').boundingBox(),
    await said.boundingBox(),
  ];
  expect(py!.y).toBeGreaterThan(a!.y);
  expect(py!.y - (a!.y + a!.height)).toBeLessThan(16);
  expect(meaning!.y).toBeGreaterThan(py!.y);
  expect(row!.y).toBeGreaterThan(meaning!.y);
  expect(row!.height).toBeLessThan(110); // one compact row + the answer's line (the old box alone was ≥ 88px)
  await expect(said.getByTestId('you-said-play')).toHaveCount(0); // no ▶ on the row: the take is in ⋯
  await expect(said.getByTestId('you-said-coach')).toBeVisible(); // ✎ Open in Coach
});

test('Jerome\'s 有点儿 said, 有点 transcribed (the recogniser dropped the erhua 儿): a Match, never "Missing 儿"', async ({ page, request }) => {
  // shared/cards/erhua.ts: an erhua 儿 is optional in a spoken answer; 女儿 / 儿子 keep theirs (unit + parity tests).
  await fakeSoniox(page, 'ok', ['我妈妈做的菜有点偏淡。']);
  await seed(page, request, { hanzi: '我妈妈做的菜有点儿偏淡。', pinyin: 'Wǒ māma zuò de cài yǒudiǎnr piāndàn.', english: 'My mum’s cooking is a bit bland.' });

  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('有点偏淡', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await page.getByTestId('spoken-review-submit').click();

  const answer = page.getByTestId('spoken-answer');
  await expect(answer).toBeVisible({ timeout: 8000 });
  await expect(answer).toHaveAttribute('data-verdict', 'equivalent');
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-state', 'match');
  await expect(said.getByTestId('spoken-result-chip')).toHaveText('Match');
  await expect(said.locator('[data-mark="missing"], [data-mark="wrong"]')).toHaveCount(0);
  await expect(page.getByText(/Missing 儿/)).toHaveCount(0);
});

test('live and upload both failing:"Couldn’t transcribe — tap to retry", nothing submitted, the retry fills it', async ({ page, request }) => {
  await fakeSoniox(page, 'refuse');
  let fail = true;
  await page.route(/\/api\/transcribe$/, (route) => (fail
    ? route.fulfill({ status: 502, json: { error: "Couldn't transcribe the recording" } })
    : route.fulfill({ json: { text: '由', language: 'zh' } })));
  await seed(page, request);

  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await page.waitForTimeout(1200);
  await page.getByTestId('spoken-mic').click();
  const retry = page.getByTestId('spoken-retry');
  await expect(retry).toBeVisible({ timeout: 10000 });
  // Not submitted: still the question, with 🔁 Retry (a new take) and ✏️ Type — no Submit.
  await expect(page.getByTestId('study-voice-first')).toBeVisible();
  await expect(page.getByTestId('spoken-failed-row')).toBeVisible();
  await expect(page.getByTestId('spoken-type')).toBeVisible();
  await expect(page.getByTestId('spoken-review-retry')).toBeVisible();
  await expect(page.getByTestId('spoken-review-submit')).toHaveCount(0);

  fail = false;
  await retry.click(); // the same take, uploaded again → the review
  await expect(page.getByTestId('spoken-review-text')).toHaveText('由', { timeout: 8000 });
  await page.getByTestId('spoken-review-submit').click();
  await expect(page.getByTestId('spoken-result')).toHaveAttribute('data-state', 'match', { timeout: 8000 });
});

test('voice first: one row — ✏️ Type, 👁 Show answer, the wide 🎤 Say it — no box and no keyboard; ✏️ Type opens the box for this card only', async ({ page, request }) => {
  await fakeSoniox(page);
  await seed(page, request);

  await nextTypingCard(page);
  await expect(page.getByTestId('study-voice-first')).toBeVisible();
  const say = page.getByRole('button', { name: 'Say it', exact: true });
  const type = page.getByRole('button', { name: 'Type the answer' });
  const show = page.getByRole('button', { name: 'Show answer', exact: true });
  await expect(say).toBeVisible();
  await expect(type).toBeVisible();
  await expect(show).toBeVisible();
  // One row: Type and Show answer on the left, Say it (the widest) on the right, all the same height.
  const [sb, tb, hb] = [await say.boundingBox(), await type.boundingBox(), await show.boundingBox()];
  expect(tb!.x).toBeLessThan(hb!.x);
  expect(hb!.x).toBeLessThan(sb!.x);
  expect(sb!.width).toBeGreaterThan(hb!.width);
  expect(Math.abs(sb!.y - tb!.y)).toBeLessThan(2);
  expect(Math.abs(sb!.height - hb!.height)).toBeLessThan(2);
  expect(sb!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByPlaceholder(/Type/)).toHaveCount(0);
  // Nothing focused that would pop the keyboard up.
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');

  await page.getByTestId('spoken-type').click();
  const box = page.getByPlaceholder(/Type/);
  await expect(box).toBeFocused();
  await expect(page.getByTestId('spoken-mic')).toBeVisible(); // the small 🎤 beside the box
  await expect(page.locator('.study-voice-say')).toHaveCount(0);
  await box.fill('由');
  await box.press('Enter');
  await expect(page.locator('.answer-diff').first()).toBeVisible();
  await page.getByRole('button', { name: /^Good/ }).first().click();
  // The next typing card (if any) opens voice first again.
  const next = page.getByTestId('study-voice-first').or(page.getByTestId('skip-recording')).or(page.getByText(/All done|Nothing due/));
  await expect(next.first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByPlaceholder(/Type/)).toHaveCount(0);
});

test('review: 🔁 Retry replaces the take; ✏️ Edit puts it in the box (focused) and an edited answer is checked as typed', async ({ page, request }) => {
  // The first take hears 有 (wrong), the retake 油, which is then edited to 由.
  await fakeSoniox(page, 'ok', ['有', '油']);
  await seed(page, request);

  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('有', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-review-text')).toHaveText('有', { timeout: 8000 });

  // Retry: listening again; the new take replaces the first.
  await page.getByTestId('spoken-review-retry').click();
  await expect(page.getByTestId('spoken-review')).toHaveCount(0);
  await expect(page.getByTestId('spoken-live')).toContainText('油', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-review-text')).toHaveText('油', { timeout: 8000 });

  // Edit: the box, prefilled and focused (keyboard up); nothing checked yet.
  await page.getByTestId('spoken-review-edit').click();
  const box = page.getByPlaceholder(/Type/);
  await expect(box).toHaveValue('油');
  await expect(box).toBeFocused();
  await expect(page.getByTestId('study-card-back')).toBeHidden();
  await box.fill('由');
  await box.press('Enter');
  // Checked as typed: exact, no "sounded right" note.
  await expect(page.locator('.answer-diff').first()).toBeVisible({ timeout: 8000 });
  await expect(page.getByTestId('spoken-result')).toHaveCount(0);
  await expect(page.getByTestId('spoken-say-again')).toHaveCount(0); // a typed answer has no Say it again

  await page.getByRole('button', { name: /^Good/ }).first().click();
  await expect.poll(async () => (await localReviews(page)).filter(r => r.card_type !== 'hanzi_to_meaning').length, { timeout: 10000 }).toBe(1);
  const typed = (await localReviews(page)).find(r => r.card_type !== 'hanzi_to_meaning')!;
  expect(typed.user_answer).toBe('由');
  expect(typed.recording).toBe(true); // the retake rides with the review
});

test('"Skip the review" on (a choice kept from the old auto-submit switch): checked as soon as he stops', async ({ page, request }) => {
  await page.addInitScript(() => { try { localStorage.setItem('spoken-answer-auto-submit-v1', '1'); } catch { /* */ } });
  await fakeSoniox(page);
  await seed(page, request);

  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('油', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-result')).toHaveAttribute('data-state', 'sound', { timeout: 8000 });
  await expect(page.getByTestId('spoken-review')).toHaveCount(0);
});

/**
 * Counts what the card plays: its clip (any <audio>) or the device voice reading the word (no clip
 * in the test, none being made — "Audio coming…" would make it wait).
 */
async function countCardPlays(page: Page) {
  await page.route('**/api/notes/*/ensure-audio', (route) => route.abort());
  await page.addInitScript(() => {
    const w = window as unknown as { __cardPlays: string[] };
    w.__cardPlays = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      w.__cardPlays.push(this.src);
      return play.call(this);
    };
    if ('speechSynthesis' in window) {
      const speak = window.speechSynthesis.speak.bind(window.speechSynthesis);
      window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => { w.__cardPlays.push(`tts:${u.text}`); speak(u); };
    }
  });
}
const cardPlays = (page: Page) => page.evaluate(() => (window as unknown as { __cardPlays: string[] }).__cardPlays.length);

test('say it again: the question while the new take is said, its review there, the NEW verdict after Submit, the clip once; cancel keeps the answer', async ({ page, request }) => {
  // The first take hears 油 (right by sound), the second 由 (exact), the third (cancelled) 有.
  await fakeSoniox(page, 'ok', ['油', '由', '有']);
  await countCardPlays(page);
  await seed(page, request);

  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('油', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await page.getByTestId('spoken-review-submit').click();
  await expect(page.locator('[data-testid="spoken-result"][data-state="sound"]')).toBeVisible({ timeout: 8000 });
  await expect(page.getByTestId('spoken-result-hanzi')).toHaveText('油');
  // The reveal's auto-play has happened; from here on only "Say it again" may add one.
  await expect.poll(() => cardPlays(page)).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  const afterReveal = await cardPlays(page);

  // Say it again: the question with the live box; the old verdict is out of sight.
  await page.getByTestId('spoken-say-again').click();
  await expect(page.getByTestId('study-sayagain')).toBeVisible();
  await expect(page.getByTestId('study-card-back')).toBeHidden();
  await expect(page.locator('[data-testid="spoken-result"][data-state="sound"]')).toBeHidden();
  await expect(page.getByTestId('spoken-live')).toContainText('由', { timeout: 10000 });
  expect(await cardPlays(page)).toBe(afterReveal);
  // No ratings while re-recording: ⏹ Stop and ← Back where they were.
  await expect(page.getByRole('button', { name: /^Good/ })).toHaveCount(0);
  await expect(page.getByTestId('study-action-row')).toHaveCount(0);
  await expect(page.getByTestId('study-rerecord-bar')).toBeVisible();
  await page.getByTestId('rerecord-stop').click(); // ⏹ → the review, still on the question side
  await expect(page.getByTestId('study-sayagain').getByTestId('spoken-review-text')).toHaveText('由', { timeout: 8000 });
  await expect(page.getByTestId('study-card-back')).toBeHidden();
  // The review's controls are in the footer, once — still no ratings.
  await expect(page.getByTestId('spoken-review-submit')).toHaveCount(1);
  await expect(page.getByTestId('study-rerecord-bar').getByTestId('spoken-review-submit')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Good/ })).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(await cardPlays(page)).toBe(afterReveal); // nothing plays until it is submitted
  await page.getByTestId('spoken-review-submit').click();

  // The answer again, with the NEW verdict (exact — no "sounded right" note), and the clip once.
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 8000 });
  await expect(page.getByTestId('study-sayagain')).toHaveCount(0);
  await expect(page.locator('[data-testid="spoken-result"][data-state="sound"]')).toHaveCount(0);
  await expect(page.getByTestId('spoken-result')).toHaveAttribute('data-state', 'match');
  await expect(page.getByTestId('spoken-answer')).toHaveAttribute('data-verdict', 'exact');
  // Submitted: the ratings are back, the bar is gone.
  await expect(page.getByRole('button', { name: /^Good/ }).first()).toBeVisible();
  await expect(page.getByTestId('study-rerecord-bar')).toHaveCount(0);
  await expect.poll(() => cardPlays(page)).toBe(afterReveal + 1);
  await page.waitForTimeout(1000);
  expect(await cardPlays(page)).toBe(afterReveal + 1);

  // Say it again → ← Back: back to the answer, the 由 result unchanged, nothing played, the ratings back.
  await page.getByTestId('spoken-say-again').click();
  await expect(page.getByTestId('spoken-live')).toContainText('有', { timeout: 10000 });
  await page.getByTestId('rerecord-back').click();
  await expect(page.getByTestId('study-card-back')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Good/ }).first()).toBeVisible();
  await expect(page.getByTestId('spoken-result')).toHaveAttribute('data-state', 'match');
  await page.waitForTimeout(800);
  expect(await cardPlays(page)).toBe(afterReveal + 1);

  // The review keeps the latest answer and a recording.
  await page.getByRole('button', { name: /^Good/ }).first().click();
  await expect.poll(async () => (await localReviews(page)).filter(r => r.card_type !== 'hanzi_to_meaning').length, { timeout: 10000 }).toBe(1);
  const typed = (await localReviews(page)).find(r => r.card_type !== 'hanzi_to_meaning')!;
  expect(typed.user_answer).toBe('由');
  expect(typed.recording).toBe(true);
});

test('"🎤 Say it" practice after Show answer: the say-again flow, shown as "You said" only (a sentence with the word), the clip once, Retry any number of times; the answer stays empty and the take goes up', async ({ page, request }) => {
  // First practice take: the answer inside a sentence; the next one: a wrong word. On the English → 汉字 card: the
  // listening card of a word has 🎤 Say it — the word or a sentence instead (listen-card-say-sentence.spec.ts).
  await fakeSoniox(page, 'ok', ['这件事由我负责。', '有']);
  await countCardPlays(page);
  await seed(page, request, undefined, { meaningOnly: true });

  await nextTypingCard(page);
  await page.getByRole('button', { name: 'Show answer', exact: true }).click();
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 8000 });
  await expect(page.getByTestId('spoken-say-again')).toHaveCount(0);
  const practice = page.getByTestId('spoken-say-practice');
  await expect(practice).toHaveText(/Say it$/);
  await expect.poll(() => cardPlays(page)).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  const afterReveal = await cardPlays(page);

  // The question with the live box, like Say it again; its review has no ✏️ Edit.
  await practice.click();
  await expect(page.getByTestId('study-sayagain')).toBeVisible();
  await expect(page.getByTestId('study-card-back')).toBeHidden();
  await expect(page.getByTestId('spoken-live')).toContainText('由我负责', { timeout: 10000 });
  await expect(page.getByRole('button', { name: /^Again/ })).toHaveCount(0);
  await page.getByTestId('rerecord-stop').click();
  // A word card: the recogniser's trailing 。 is not shown.
  await expect(page.getByTestId('study-sayagain').getByTestId('spoken-review-text')).toHaveText('这件事由我负责', { timeout: 8000 });
  await expect(page.getByTestId('spoken-review-edit')).toHaveCount(0);
  await page.getByTestId('spoken-review-submit').click();

  // Back on the answer: "You said" — the word used in a sentence (✓ 由); no answer diff, the card's clip once.
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 8000 });
  const said = page.getByTestId('practice-you-said');
  await expect(said).toHaveAttribute('data-state', 'sentence');
  await expect(said.getByTestId('you-said-word')).toHaveText('✓ 由');
  await expect(page.locator('.answer-diff')).toHaveCount(0);
  await expect.poll(() => cardPlays(page)).toBe(afterReveal + 1);
  await expect(practice).toHaveText(/Say it again$/);

  // Again: 有 (yǒu) — the tones are off: ≈ Close with 有 marked red, still only "You said".
  await practice.click();
  await expect(page.getByTestId('spoken-live')).toContainText('有', { timeout: 10000 });
  await page.getByTestId('rerecord-stop').click();
  await page.getByTestId('spoken-review-submit').click();
  await expect(page.getByTestId('practice-you-said')).toHaveAttribute('data-state', 'close', { timeout: 8000 });
  await expect(page.getByTestId('practice-you-said').locator('[data-mark="tone"]')).toHaveText('有');
  await expect(page.locator('.answer-diff')).toHaveCount(0);

  // He rates himself as usual: no answer on the review, the practice take kept as its recording.
  await page.getByRole('button', { name: /^Again/ }).first().click();
  await expect.poll(async () => (await localReviews(page)).filter(r => r.card_type !== 'hanzi_to_meaning').length, { timeout: 10000 }).toBe(1);
  const typed = (await localReviews(page)).find(r => r.card_type !== 'hanzi_to_meaning')!;
  expect(typed.user_answer).toBeNull();
  expect(typed.recording).toBe(true);
});

test('the yellow "You said" box: the round ✎ Check in Coach checks the sentence in a Claude thread (✏️ Check), and "Back to your card" brings the card back as it was', async ({ page, request }) => {
  await fakeSoniox(page, 'ok', ['它的作业由我写的。']);
  const started: Array<{ text?: string; intent?: string }> = [];
  await page.route(/\/api\/claude\/threads$/, (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    started.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { error: 'Claude is busy — try again', retryable: true } });
  });
  await seed(page, request, undefined, { listenOnly: true });

  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('由我写', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await page.getByTestId('spoken-review-submit').click();
  const said = page.getByTestId('spoken-result');
  await expect(said).toHaveAttribute('data-state', 'contains', { timeout: 8000 });
  const coach = said.getByTestId('you-said-coach');
  await expect(coach).toBeVisible();
  // The result rows' one round button (a 36px circle with a hairline, a 44px target) on the right, named for screen readers.
  await expect(coach).toHaveAccessibleName('Check in Coach');
  const [box, btn] = [await said.boundingBox(), await coach.boundingBox()];
  expect(btn!.height).toBeGreaterThanOrEqual(36);
  expect(btn!.width).toBeGreaterThanOrEqual(36);
  expect(box!.x + box!.width - (btn!.x + btn!.width)).toBeLessThan(12);
  expect(Math.abs(btn!.width - btn!.height)).toBeLessThan(1);
  expect(await coach.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('50%');
  // The buttons never push what was said off-centre (equal side columns).
  const body = await said.locator('.spoken-result-body').boundingBox();
  expect(Math.abs((body!.x + body!.width / 2) - (box!.x + box!.width / 2))).toBeLessThan(2);

  await coach.click();
  await expect(page).toHaveURL(/\/chats\/claude\/[^/?]+\?.*source=study_card/);
  await expect.poll(() => started.length, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
  expect(started[0]).toMatchObject({ text: '它的作业由我写的', intent: 'check' });

  await page.getByTestId('coach-back-to-card').click();
  await expect(page.getByTestId('study-card-back')).toBeVisible({ timeout: 30000 });
  // Still the spoken answer with its yellow row (not re-checked as typed).
  await expect(page.getByTestId('spoken-result')).toHaveAttribute('data-state', 'contains');
  await expect(page.getByTestId('spoken-say-again')).toBeVisible();
});

test('a match ("You said" green) has no coach button', async ({ page, request }) => {
  await fakeSoniox(page, 'ok', ['由']);
  await seed(page, request);
  await nextTypingCard(page);
  await page.getByTestId('spoken-mic').click();
  await expect(page.getByTestId('spoken-live')).toContainText('由', { timeout: 10000 });
  await page.getByTestId('spoken-mic').click();
  await page.getByTestId('spoken-review-submit').click();
  await expect(page.getByTestId('spoken-result')).toHaveAttribute('data-state', 'match', { timeout: 8000 });
  await expect(page.getByTestId('spoken-answer')).toHaveAttribute('data-verdict', 'exact');
  await expect(page.getByTestId('you-said-coach')).toHaveCount(0);
});
