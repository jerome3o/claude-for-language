import { test, expect, APIRequestContext, Page } from '@playwright/test';

/**
 * Jerome (Nov 2026), a sentence_making exercise with 本来 + 要: he said 我本来要去健身馆，但是我学中文。 and got a green
 * "✓ Natural and correct" over an explanation saying the second half didn't follow and 健身馆 is usually 健身房.
 * docs/STUDY_SESSION.md "Sentence making: an honest verdict": the E2E stand-in grades it ≈ needs work (orange); the
 * unrelated example stays folded; ✨ Show a fixed version comes on tap (his sentence vs the fix) and 🎤 Say it practises
 * it; 🎤 Try again re-checks a new sentence in place → right; Continue scores the FIRST grade (not right first time).
 * SENTENCE_VERDICT_SHOTS=<dir> also saves phone-size screenshots there (PR screenshots).
 */
test.use({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
  },
});

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.SENTENCE_VERDICT_SHOTS;
const FAKE_WS = 'wss://fake-soniox.test/transcribe-websocket';
const FIXED = '我本来要去健身房，可是后来去学中文了。';

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** Soniox stand-in for 🎤 Say it: hears `heard` (final after the end-of-audio frame). */
async function fakeSoniox(page: Page, heard: string) {
  await page.addInitScript(([fakeUrl, text]) => {
    const Real = window.WebSocket;
    class FakeSoniox extends EventTarget {
      readyState = 0;
      onopen: ((e: Event) => void) | null = null;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      onclose: ((e: CloseEvent) => void) | null = null;
      private configured = false;
      private chunks = 0;
      constructor(public url: string) {
        super();
        setTimeout(() => { this.readyState = 1; this.onopen?.(new Event('open')); }, 20);
      }
      private reply(o: object) { this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(o) })); }
      send(data: unknown) {
        if (!this.configured) { this.configured = true; return; }
        if (data !== '') {
          this.chunks++;
          if (this.chunks === 2) this.reply({ tokens: [{ text, is_final: false }] });
          return;
        }
        setTimeout(() => {
          this.reply({ tokens: [{ text, is_final: true }, { text: '<fin>', is_final: true }] });
          this.reply({ tokens: [], finished: true });
        }, 30);
      }
      close() { this.readyState = 3; }
    }
    window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
      return String(url) === fakeUrl ? new FakeSoniox(String(url)) : new Real(url, protocols);
    } as unknown as typeof WebSocket;
  }, [FAKE_WS, heard] as const);
  await page.route('**/api/transcribe/live', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      provider: 'soniox', api_key: 'snx_temp_e2e', expires_at: new Date(Date.now() + 1800e3).toISOString(),
      websocket_url: FAKE_WS, model: 'stt-rt-v5', language_hints: ['zh', 'en'],
    }),
  }));
}

const spec = {
  title: '本来 · Originally',
  icon: '🏋️',
  sections: [{
    exercises: [
      {
        type: 'sentence_making',
        words: [{ hanzi: '本来', pinyin: 'běnlái', english: 'originally' }, { hanzi: '要', pinyin: 'yào', english: 'going to' }],
        task: 'Say what you were going to do — and what happened instead.',
        example: { hanzi: '我本来要买那件衣服，后来觉得太贵了。', pinyin: 'Wǒ běnlái yào mǎi nà jiàn yīfu, hòulái juéde tài guì le.', english: 'I was going to buy that piece of clothing, but then I thought it was too expensive.' },
      },
      { type: 'note', title: 'Done', body: 'That was the last one.' },
    ],
  }],
};

async function typeInto(page: Page, prefix: string, text: string) {
  const type = page.getByTestId(`${prefix}-type`);
  if (await type.isVisible().catch(() => false)) await type.click();
  await page.getByTestId(`${prefix}-text`).fill(text);
  await page.getByTestId(`${prefix}-submit`).click();
}

test('本来…要: ≈ needs work (not ✓), the fix on tap with 🎤 Say it, Try again → right, the first grade counts', async ({ page, request }) => {
  await fakeSoniox(page, FIXED);
  const email = `sentence-verdict-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const created = await api<{ lesson: { id: string } } | { id: string }>(request, '/api/custom-lessons', { method: 'POST', token, data: { spec } });
  const id = 'lesson' in created ? created.lesson.id : created.id;
  let fixCalls = 0;
  page.on('request', (r) => { if (r.url().includes('/api/lessons/sentence-fix')) fixCalls++; });

  await page.goto(`/lessons/${id}/play?from=lessons_page&session_token=${token}`);
  await expect(page.getByText('Say what you were going to do')).toBeVisible({ timeout: 30_000 });
  await typeInto(page, 'lesson-voice', '我本来要去健身馆，但是我学中文。');

  // ≈ needs work in orange — the target words used right, the second half doesn't follow.
  const verdict = page.getByTestId('sentence-feedback');
  await expect(verdict).toHaveAttribute('data-grade', 'needs_work', { timeout: 15_000 });
  await expect(page.getByTestId('sentence-feedback-headline')).toHaveText('本来…要 used right — the second half doesn’t follow');
  await expect(page.getByText('Natural and correct')).toHaveCount(0);
  // No duplicate self-check under Claude's verdict; the unrelated example is folded.
  await expect(page.getByText('Is your sentence grammatical, and does it use every word?')).toHaveCount(0);
  await expect(page.getByTestId('sentence-example-toggle')).toBeVisible();
  await expect(page.getByTestId('lesson-feedback-sentence')).toHaveCount(0);
  // Nothing pre-generated.
  expect(fixCalls).toBe(0);
  await expect(page.getByTestId('sentence-fix')).toHaveCount(0);
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-01-needs-work.png`, fullPage: true });

  // More ▸ opens the fuller text.
  await page.getByTestId('sentence-feedback-more').click();
  await expect(page.getByTestId('sentence-feedback-full')).toContainText('健身馆 is usually 健身房');

  // ✨ Show a fixed version: his sentence vs the fix, ▶ + pinyin, then 🎤 Say it.
  await page.getByTestId('sentence-show-fix').click();
  await expect(page.getByTestId('sentence-fix-expected')).toContainText(FIXED, { timeout: 15_000 });
  expect(fixCalls).toBe(1);
  await expect(page.getByTestId('sentence-fix-play')).toBeVisible();
  // The check's own correction, its pinyin made by the app (never the model's) — joined by WORD, as the card standard
  // writes it (worker appPinyin over the shared segmenter): běnlái, never "běn lái".
  await expect(page.getByTestId('sentence-fix-expected')).toContainText('Wǒ běnlái yào qù jiànshēnfáng, kěshì hòulái qù xué zhōngwén le.');
  await expect(page.getByTestId('sentence-show-fix')).toHaveCount(0);
  await page.getByTestId('lesson-say-fix-row-mic').click();
  const stop = page.getByTestId('take-lock-stop');
  await expect(page.getByTestId('lesson-say-fix-row-live')).toContainText('健身房', { timeout: 10_000 });
  if (await stop.isVisible().catch(() => false)) await stop.click();
  else await page.getByTestId('lesson-say-fix-row-mic').click();
  await expect(page.getByTestId('lesson-say-fix-row-result')).toBeVisible({ timeout: 10_000 });
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-02-fix.png`, fullPage: true });

  // 🎤 Try again: a new sentence, checked in place → ✓ right; the actions go.
  await page.getByTestId('sentence-try-again').click();
  await typeInto(page, 'sentence-try-voice', '我本来要去健身房，可是后来下雨了。');
  await expect(page.getByTestId('sentence-retry-feedback')).toHaveAttribute('data-grade', 'right', { timeout: 15_000 });
  await expect(page.getByTestId('sentence-try-again')).toHaveCount(0);
  await expect(page.getByTestId('sentence-feedback')).toHaveAttribute('data-grade', 'needs_work');
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-03-try-again-right.png`, fullPage: true });

  // Continue: the first grade counts — the attempt keeps needs work, not "right first time".
  await page.getByTestId('lesson-continue').click();
  await expect(page.getByText('That was the last one.')).toBeVisible({ timeout: 10_000 });
});

test('a paused spoken take is checked as one utterance: 我不知道。 我妹妹有，不有新电脑。', async ({ request }) => {
  const email = `sentence-pause-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const r = await api<{ feedback: { grade: string; headline: string; reason?: string }; sentence: string }>(request, '/api/lessons/sentence-feedback', {
    method: 'POST', token, data: { words: ['不知道', '有没有'], sentence: '我不知道。 我妹妹有，不有新电脑。', input: 'spoken' },
  });
  expect(r.sentence).toBe('我不知道我妹妹有不有新电脑');
  expect(r.feedback.grade).toBe('needs_work');
  expect(`${r.feedback.headline} ${r.feedback.reason ?? ''}`).not.toMatch(/split|separate sentences|punctuation/i);
  // Typed answers keep their punctuation.
  const typed = await api<{ sentence: string }>(request, '/api/lessons/sentence-feedback', {
    method: 'POST', token, data: { words: ['本来', '要'], sentence: '我本来要去健身房，可是后来下雨了。', input: 'typed' },
  });
  expect(typed.sentence).toBe('我本来要去健身房，可是后来下雨了。');
});

/**
 * Jerome (Nov 2026), 从…的角度: 从我妈妈的角度来看我和我妹妹住在很远的地方 is needs work for MEANING (no view of hers).
 * Its reason is too long for one line: More ▸ opens the whole of it IN PLACE of the cut line (read once). ✨ Show a fixed
 * version used to come back "needs a connection" while online — the fixer, not told the problem, handed his sentence
 * back re-punctuated (the stand-in does the same without the problem); now the fix is told it and adds her view.
 */
test('从…的角度: More opens the reason in place; the fix is told the problem and comes back', async ({ page, request }) => {
  const email = `sentence-angle-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const angle = {
    title: '角度 · Point of view',
    icon: '👀',
    sections: [{
      exercises: [
        {
          type: 'sentence_making',
          words: [{ hanzi: '角度', pinyin: 'jiǎodù', english: 'angle; point of view' }],
          task: 'Say how someone in your family sees something.',
          example: { hanzi: '从老师的角度来看，这个问题很简单。', pinyin: 'Cóng lǎoshī de jiǎodù lái kàn, zhège wèntí hěn jiǎndān.', english: 'From the teacher’s point of view, this question is easy.' },
        },
        { type: 'note', title: 'Done', body: 'That was the last one.' },
      ],
    }],
  };
  const created = await api<{ lesson: { id: string } } | { id: string }>(request, '/api/custom-lessons', { method: 'POST', token, data: { spec: angle } });
  const id = 'lesson' in created ? created.lesson.id : created.id;

  await page.goto(`/lessons/${id}/play?from=lessons_page&session_token=${token}`);
  await expect(page.getByText('Say how someone in your family sees something.')).toBeVisible({ timeout: 30_000 });
  await typeInto(page, 'lesson-voice', '从我妈妈的角度来看我和我妹妹住在很远的地方');

  await expect(page.getByTestId('sentence-feedback')).toHaveAttribute('data-grade', 'needs_work', { timeout: 15_000 });
  await expect(page.getByTestId('sentence-feedback-headline')).toHaveText('从…的角度 used right — unclear what the angle reveals');
  await expect(page.getByTestId('sentence-feedback-reason')).toHaveText(/thinks or feels…/);
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-04-cut-reason.png`, fullPage: true });

  // More ▸: the whole reason in place of the cut line — never the line and then all of it again.
  await page.getByTestId('sentence-feedback-more').click();
  await expect(page.getByTestId('sentence-feedback-reason')).toHaveCount(0);
  await expect(page.getByTestId('sentence-feedback-full')).toContainText('only states where you live');
  await expect(page.getByText(/should lead to what she thinks or feels/)).toHaveCount(1);
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-05-more-in-place.png`, fullPage: true });

  // ✨ Show a fixed version: the request carries the problem; the fix adds her view.
  const fixRequest = page.waitForRequest((r) => r.url().includes('/api/lessons/sentence-fix'));
  await page.getByTestId('sentence-show-fix').click();
  expect(JSON.parse((await fixRequest).postData() ?? '{}').problem).toMatch(/unclear what the angle reveals/);
  await expect(page.getByTestId('sentence-fix-expected')).toContainText('住得太远了', { timeout: 15_000 });
  await expect(page.getByTestId('sentence-fix-offline')).toHaveCount(0);
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-06-angle-fix.png`, fullPage: true });
});

test('a fixer that only re-punctuates: 502, not retryable, "couldn’t fix" — never a busy 503', async ({ request }) => {
  const email = `sentence-nofix-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  // No check on the server and no problem sent: the stand-in hands his sentence back re-punctuated, every try.
  const res = await request.fetch(`${API}/api/lessons/sentence-fix`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    data: JSON.stringify({ words: ['角度'], sentence: '从我妈妈的角度来看我和我妹妹住在很远的地方', input: 'spoken' }),
  });
  expect(res.status()).toBe(502);
  expect(await res.json()).toEqual({ error: 'Claude couldn’t fix this one — try saying it another way.', retryable: false });
});

/**
 * Nov 2026 (docs/STUDY_SESSION.md "Sentence making: an honest verdict", docs/INSTANT_FEEDBACK.md "Pills Claude sees"):
 * ONE checker for the lesson and the Coach, the Jev veto, the pills kept with Claude's word on each, Open in Coach
 * seeded with THIS check. The stand-in grades the garbled 定下来乱我的东西去不吃了 RIGHT but agrees with Jev's "Hard to
 * follow" — the rule makes it ≈; 定下来的时间我们还不知道 is right and Claude strikes Jev's "Could be more natural".
 */
const dingSpec = (title: string) => ({
  title,
  icon: '📅',
  sections: [{
    exercises: [
      {
        type: 'sentence_making',
        words: [{ hanzi: '定下来', pinyin: 'dìng xiàlái', english: 'to settle, to fix' }],
        task: 'Structure ④ — talk about a plan whose date isn’t fixed yet.',
        example: { hanzi: '我们去旅行的时间还没定下来。', pinyin: 'Wǒmen qù lǚxíng de shíjiān hái méi dìng xiàlái.', english: 'The date of our trip isn’t fixed yet.' },
      },
      { type: 'note', title: 'Done', body: 'That was the last one.' },
    ],
  }],
});

async function openDingLesson(page: Page, request: APIRequestContext, tag: string) {
  const email = `sentence-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const created = await api<{ lesson: { id: string } } | { id: string }>(request, '/api/custom-lessons', { method: 'POST', token, data: { spec: dingSpec(`定下来 · ${tag}`) } });
  const id = 'lesson' in created ? created.lesson.id : created.id;
  await page.goto(`/lessons/${id}/play?from=lessons_page&session_token=${token}`);
  await expect(page.getByText('talk about a plan whose date')).toBeVisible({ timeout: 30_000 });
}

test('a garbled sentence is never ✓: the agreed pill vetoes it, its reason on tap, Open in Coach shows the same verdict', async ({ page, request }) => {
  await openDingLesson(page, request, 'garbled');
  await typeInto(page, 'lesson-voice', '定下来乱我的东西去不吃了');

  await expect(page.getByTestId('sentence-feedback')).toHaveAttribute('data-grade', 'needs_work', { timeout: 15_000 });
  await expect(page.getByTestId('sentence-feedback-headline')).toHaveText('After 乱 the sentence can’t be followed');
  await expect(page.getByText('Natural and correct')).toHaveCount(0);

  // The pills stay under the grade, with Claude's word on each.
  await expect(page.getByTestId('sentence-pills')).toBeVisible();
  await expect(page.getByTestId('instant-pill-hard_to_follow')).toHaveAttribute('data-state', 'agreed');
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-07-garbled-flagged.png`, fullPage: true });

  // Tap a pill → a 1–2 line reason about THIS sentence; a second tap closes it.
  await page.getByTestId('instant-pill-hard_to_follow').click();
  const reason = page.getByTestId('instant-pill-reason');
  await expect(reason).toHaveAttribute('data-state', 'done', { timeout: 10_000 });
  await expect(reason).toContainText('乱 breaks the sentence');
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-08-pill-reason.png`, fullPage: true });
  await page.getByTestId('instant-pill-hard_to_follow').click();
  await expect(reason).toHaveCount(0);

  // 💬 Open in Coach: the thread STARTS with this check — the same grade and headline, the exercise, the pills.
  await page.getByTestId('sentence-open-coach').click();
  await expect(page.getByTestId('coach-grade')).toHaveAttribute('data-grade', 'needs_work', { timeout: 20_000 });
  await expect(page.getByTestId('coach-grade-headline')).toHaveText('After 乱 the sentence can’t be followed');
  await expect(page.getByTestId('coach-exercise')).toContainText('定下来');
  await expect(page.getByTestId('coach-pill-hard_to_follow')).toBeVisible();
  // The same pills as the lesson's row, and his garbled sentence is never shown as the corrected one.
  await expect(page.getByTestId('coach-pill-more_natural')).toHaveCount(0);
  await expect(page.locator('.coach-corrected-hanzi')).toHaveCount(0);
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-09-open-in-coach.png`, fullPage: true });
});

test('Claude corrects a pill: right, "Could be more natural" struck with its note', async ({ page, request }) => {
  await openDingLesson(page, request, 'overrule');
  await typeInto(page, 'lesson-voice', '定下来的时间我们还不知道');

  await expect(page.getByTestId('sentence-feedback')).toHaveAttribute('data-grade', 'right', { timeout: 15_000 });
  const pill = page.getByTestId('instant-pill-more_natural');
  await expect(pill).toHaveAttribute('data-state', 'cleared');
  await expect(page.getByTestId('instant-pill-note-more_natural')).toContainText('Topic first is natural here');
  await expect(page.getByTestId('sentence-open-coach')).toHaveCount(0);
  await pill.click();
  await expect(page.getByTestId('instant-pill-reason')).toContainText('Actually this is fine', { timeout: 10_000 });
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-10-claude-corrects-a-pill.png`, fullPage: true });
});

test('a long spoken sentence is graded right — the instant read found nothing wrong, so no pill under it', async ({ page, request }) => {
  const long = '我们打算明年去中国旅行但是具体的时间还没定下来因为我妹妹的工作还不确定';
  await fakeSoniox(page, long);
  await openDingLesson(page, request, 'long');
  await page.getByTestId('lesson-voice-say').click();
  await expect(page.getByTestId('lesson-voice-live')).toContainText('定下来', { timeout: 10_000 });
  await page.getByTestId('lesson-voice-stop').click();
  await expect(page.getByTestId('lesson-voice-review-text')).toContainText('定下来', { timeout: 10_000 });
  await page.getByTestId('lesson-voice-submit').click();

  await expect(page.getByTestId('sentence-feedback')).toHaveAttribute('data-grade', 'right', { timeout: 15_000 });
  await expect(page.getByTestId('sentence-feedback-headline')).toHaveText('定下来 used naturally — a clear, connected plan');
  // Quiet when clear (docs/INSTANT_FEEDBACK.md): a read with nothing wrong keeps no pill — Claude's card is the word.
  await expect(page.getByTestId('sentence-pills')).toHaveCount(0);
  await page.mouse.move(0, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-11-long-spoken-right.png`, fullPage: true });
});

test('punctuation is never the problem: 除非…否则 said without a pause, and a praise headline with "isn’t", are right', async ({ request }) => {
  const email = `sentence-punct-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Jerome' } });
  const unless = await api<{ feedback: { grade: string } }>(request, '/api/lessons/sentence-feedback', {
    method: 'POST', token, data: { words: ['除非', '否则'], sentence: '除非我爸爸妈妈搬到英国去否则我不会住在伦敦', input: 'spoken' },
  });
  expect(unless.feedback.grade).toBe('right');
  const plan = await api<{ feedback: { grade: string } }>(request, '/api/lessons/sentence-feedback', {
    method: 'POST', token, data: { words: ['定下来'], sentence: '我去中国的打算还没定下来', input: 'spoken' },
  });
  expect(plan.feedback.grade).toBe('right');
});
