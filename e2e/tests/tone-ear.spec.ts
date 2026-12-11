import { test, expect, APIRequestContext, Page } from '@playwright/test';

/**
 * 🎧 Tone ear (docs/TONES.md): More → Practice → Tone ear finds the learner's tone mates (买 / 卖, 汤 / 糖, 有 / 又,
 * 时间 / 实践, 问 / 吻) in his own words; a Which word? round plays the word's clip, a right tap moves on by itself, a
 * wrong one shows the answer with both words side by side and Next →; ✕ → the end screen (score, the miss, a new
 * best, his tone ear in plain words). Opening it asks the server for In a sentence frames (the E2E stand-in writes
 * them at once) and fetches their clips; an In a sentence round plays a filled sentence; Which tones? offers pinyin.
 * `?seed=` fixes the round. Clips are mocked (E2E is hermetic): the notes get a clip key in what the API hands the
 * device, /api/audio/* and /api/practice/tts answer a short silent WAV. The answers go up to the server once the
 * round is over (POST /api/me/tone-ear/answers — what Claude reads through MCP get_my_tone_ear_results).
 *
 * TONE_SHOTS=<dir> also saves phone-size screenshots there (PR screenshots).
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';
const SHOTS = process.env.TONE_SHOTS;

test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
// Twelve notes, a first sync and two rounds: more than the default 30 s on a busy runner.
test.describe.configure({ timeout: 180_000 });

function silentWav(seconds: number, rate = 8000): Buffer {
  const samples = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples * 2, 40);
  return buf;
}
const CLIP = silentWav(0.4);

const WORDS: Array<[string, string, string]> = [
  ['买', 'mǎi', 'to buy'], ['卖', 'mài', 'to sell'],
  ['汤', 'tāng', 'soup'], ['糖', 'táng', 'sugar'],
  ['有', 'yǒu', 'to have'], ['又', 'yòu', 'again'],
  ['时间', 'shíjiān', 'time'], ['实践', 'shíjiàn', 'practice'],
  ['问', 'wèn', 'to ask'], ['吻', 'wěn', 'to kiss'],
  ['你好', 'nǐ hǎo', 'hello'], ['谢谢', 'xièxie', 'thank you'],
];

async function api<T = unknown>(request: APIRequestContext, path: string, token: string, method = 'GET', data?: unknown): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!res.ok()) throw new Error(`${method} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function setUp(request: APIRequestContext, page: Page) {
  const email = `tones-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const res = await request.post(`${API}/api/test/auth`, { data: { email, name: 'Jerome' } });
  expect(res.ok()).toBeTruthy();
  const { session_token: token } = (await res.json()) as { session_token: string };
  const deck = await api<{ id: string }>(request, '/api/decks', token, 'POST', { name: 'Market words' });
  for (const [hanzi, pinyin, english] of WORDS) {
    await api(request, `/api/decks/${deck.id}/notes?check=none`, token, 'POST', { hanzi, pinyin, english });
  }

  // E2E makes no TTS: every note gets a clip key in what the API hands the device; the clips are a silent WAV.
  const withClip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(withClip);
    if (v && typeof v === 'object') {
      const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withClip(x)])) as Record<string, unknown>;
      if ('audio_url' in o && 'hanzi' in o && 'deck_id' in o && !o.audio_url) o.audio_url = `generated/e2e-${String(o.id)}.mp3`;
      return o;
    }
    return v;
  };
  // Only the API (`/api/…`), never Vite's own modules (`/src/api/…`).
  await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    if (req.method() !== 'GET' || /\/api\/audio\//.test(req.url())) return route.fallback();
    const r = await route.fetch();
    if (!(r.headers()['content-type'] ?? '').includes('application/json')) return route.fulfill({ response: r });
    return route.fulfill({ response: r, json: withClip(await r.json()) });
  });
  await page.route((url) => url.pathname.startsWith('/api/audio/'), (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: CLIP }));
  await page.route('**/api/notes/*/ensure-audio', (route) => route.fulfill({ json: { status: 'ok' } }));
  const tts: string[] = [];
  await page.route('**/api/practice/tts', async (route) => {
    tts.push((JSON.parse(route.request().postData() || '{}') as { text: string }).text);
    await route.fulfill({ json: { audio_base64: CLIP.toString('base64'), content_type: 'audio/wav' } });
  });
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30_000 });
  return { token, tts };
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** Open Tone ear once his words are on the device (the first sync may still be running). */
async function openToneEar(page: Page, seed: number) {
  await expect
    .poll(async () => {
      await page.goto(`/practice/tones?seed=${seed}`);
      await page.getByTestId('tone-ear-stats').waitFor({ timeout: 30_000 });
      return page.getByTestId('tone-ear-stats').innerText();
    }, { timeout: 120_000, intervals: [1_000, 2_000, 3_000] })
    .toContain('5 tone-mate groups');
}

async function question(page: Page) {
  const q = page.getByTestId('tone-ear-question');
  await expect(q).toBeVisible();
  return { kind: await q.getAttribute('data-kind'), answer: await q.getAttribute('data-answer'), correct: Number(await q.getAttribute('data-correct')) };
}

test('Which word?: his tone mates, a right and a wrong answer, side by side, the end screen, the answers uploaded', async ({ page, request }) => {
  const { token } = await setUp(request, page);
  const uploads: number[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/me/tone-ear/answers')) uploads.push(Date.now());
  });
  await page.goto('/more');
  await expect(page.getByRole('link', { name: /Tone ear/ })).toBeVisible();
  await page.getByRole('link', { name: /Tone ear/ }).click();
  await expect(page).toHaveURL(/\/practice\/tones$/);

  await openToneEar(page, 5);
  await expect(page.getByTestId('tone-ear-mates')).toContainText(/买 \/ 卖|卖 \/ 买/);
  await expect(page.getByTestId('tone-ear-mates')).toContainText(/时间 \/ 实践|实践 \/ 时间/);
  await shot(page, '01-start');

  await page.getByTestId('tone-ear-mode-word').click();
  await page.getByTestId('tone-ear-start-btn').click();
  await expect(page.getByTestId('tone-ear-play')).toBeVisible();
  await expect(page.getByTestId('tone-ear-progress')).toContainText('1 / 20');

  // 1: right — it moves on by itself.
  const first = await question(page);
  expect(first.kind).toBe('word');
  await expect(page.getByTestId('tone-ear-question')).toContainText('Which word did you hear?');
  await shot(page, '02-which-word');
  await page.getByTestId(`tone-ear-choice-${first.correct}`).click();
  await expect(page.getByTestId('tone-ear-right')).toBeVisible();
  await expect(page.getByTestId('tone-ear-right')).toContainText(first.answer!);
  await expect(page.getByTestId('tone-ear-tally')).toContainText('✓ 1');
  await expect(page.getByTestId('tone-ear-progress')).toContainText('2 / 20', { timeout: 5_000 });

  // 2: wrong — the answer, both words side by side, Next →; the miss is asked again later (21 questions).
  const second = await question(page);
  await page.getByTestId('tone-ear-replay').click(); // heard again before answering
  const wrong = second.correct === 0 ? 1 : 0;
  await page.getByTestId(`tone-ear-choice-${wrong}`).click();
  const shown = page.getByTestId('tone-ear-wrong');
  await expect(shown).toBeVisible();
  await expect(shown).toContainText(second.answer!);
  await expect(page.getByTestId('tone-ear-side-by-side')).toBeVisible();
  await expect(page.getByTestId('tone-ear-side-0')).toContainText(second.answer!);
  await page.getByTestId('tone-ear-side-1').click();
  await expect(page.getByTestId('tone-ear-progress')).toContainText('2 / 21');
  await shot(page, '05-miss-side-by-side');
  await page.getByTestId('tone-ear-next').click();
  await expect(page.getByTestId('tone-ear-progress')).toContainText('3 / 21');
  // Nothing goes up during the round.
  expect(uploads).toEqual([]);

  await page.getByRole('button', { name: 'End the round' }).click();
  const done = page.getByTestId('tone-ear-done');
  await expect(done).toBeVisible();
  await expect(page.getByTestId('tone-ear-score')).toContainText('1 / 2');
  await expect(page.getByTestId('tone-ear-new-best')).toBeVisible();
  await expect(page.getByTestId('tone-ear-miss')).toHaveCount(1);
  await expect(page.getByTestId('tone-ear-miss')).toContainText(second.answer!);
  await expect(page.getByTestId('tone-ear-confusion')).toBeVisible();
  await shot(page, '07-end');

  // The round's two answers reached the server (newest first), with what played, what he picked and the replay.
  type Answer = { kind: string; mode: string; hanzi: string; picked_hanzi: string; right: boolean; replays: number; choices: unknown[]; client: string; round_id: string };
  await expect
    .poll(async () => (await api<{ answers: Answer[] }>(request, '/api/me/tone-ear/answers', token)).answers.length, { timeout: 30_000 })
    .toBe(2);
  const { answers } = await api<{ answers: Answer[] }>(request, '/api/me/tone-ear/answers', token);
  expect(answers.map((a) => [a.kind, a.mode, a.right, a.client])).toEqual([['word', 'word', false, 'web'], ['word', 'word', true, 'web']]);
  expect(answers[0]).toMatchObject({ hanzi: second.answer, replays: 1 });
  expect(answers[0].picked_hanzi).not.toBe(second.answer);
  expect(answers[1]).toMatchObject({ hanzi: first.answer, replays: 0 });
  expect(answers[0].choices.length).toBeGreaterThanOrEqual(2);
  expect(answers[0].round_id).toBe(answers[1].round_id);

  // Again: a new round straight away.
  await page.getByTestId('tone-ear-again').click();
  await expect(page.getByTestId('tone-ear-progress')).toContainText('1 / 20');
});

test('In a sentence (frames written on opening, clips fetched) and Which tones?', async ({ page, request }) => {
  const { tts } = await setUp(request, page);
  await openToneEar(page, 2);
  // The server wrote the frames (stand-in) and the device fetched their clips: the mode lights up.
  await expect(page.getByTestId('tone-ear-mode-sentence')).toBeEnabled({ timeout: 30_000 });
  expect(tts).toContain('我说的是买。');

  await page.getByTestId('tone-ear-mode-sentence').click();
  await page.getByTestId('tone-ear-start-btn').click();
  const s = await question(page);
  expect(s.kind).toBe('sentence');
  await expect(page.getByTestId('tone-ear-question')).toContainText('Which word is in the sentence?');
  await shot(page, '04-sentence');
  await page.getByTestId(`tone-ear-choice-${s.correct}`).click();
  await expect(page.getByTestId('tone-ear-right')).toContainText(`我说的是${s.answer}。`);
  // At once: a right answer moves on by itself after a second.
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/04b-sentence-answered.png` });
  await page.getByRole('button', { name: 'End the round' }).click();
  await expect(page.getByTestId('tone-ear-done')).toBeVisible();

  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByTestId('tone-ear-mode-tones').click();
  await page.getByTestId('tone-ear-start-btn').click();
  const t = await question(page);
  expect(t.kind).toBe('tones');
  await expect(page.getByTestId('tone-ear-question')).toContainText('Which tones did you hear?');
  // Four pinyin choices, no hanzi (the ear, not the eye).
  await expect(page.locator('.te-choice-pinyin')).toHaveCount(4);
  await shot(page, '03-which-tones');
  const wrong = t.correct === 0 ? 1 : 0;
  await page.getByTestId(`tone-ear-choice-${wrong}`).click();
  await expect(page.getByTestId('tone-ear-wrong')).toContainText(t.answer!);
});
