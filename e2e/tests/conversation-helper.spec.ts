import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * 💬 Conversation helper (docs/CONVERSATION_HELPER.md): the live screen driven by a FAKE Soniox
 * stream — no real microphone audio is transcribed and no real Soniox is called. The fake socket
 * checks the config (diarization on, key with the connection) and the test pushes diarized token
 * messages into it, as Soniox would while two people talk.
 *
 * Covers: "say a sentence" → that speaker is me; the other person's unknown word pops up with a
 * ding; his own words never pop; a direct word ask ("receipt 中文怎么说") pops the word at once (the E2E
 * stand-in of the word search answers 发票); offline → "Paused — no connection"; the after-conversation list
 * (+ Add as card / ⚡ for a word he has) and the saved session. Then Jerome's own test (alone, asked ONCE:
 * "我不知道怎么说"rocket"" → rocket → 火箭) and the Jev-routed "searching" pop-up.
 */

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

test.use({
  viewport: { width: 412, height: 915 },
  isMobile: true,
  hasTouch: true,
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
  },
});

/** A WebSocket stand-in for Soniox; `window.__convSay(speaker, text)` sends one final utterance. */
export async function fakeConversationSoniox(page: Page) {
  await page.addInitScript((fakeUrl) => {
    const Real = window.WebSocket;
    const w = window as unknown as Record<string, unknown>;
    const stats = { config: null as null | Record<string, unknown>, protocols: null as null | string[], chunks: 0, sockets: 0 };
    w.__soniox = stats;
    w.__callChimes = [];
    let current: { reply: (o: object) => void } | null = null;
    let t = 0;
    w.__convSay = (speaker: string, text: string) => {
      const start = t;
      t += 1000;
      current?.reply({ tokens: [{ text, is_final: true, speaker, start_ms: start, end_ms: t }, { text: '<end>', is_final: true }] });
      return !!current;
    };
    w.__convPartial = (speaker: string, text: string) => current?.reply({ tokens: [{ text, is_final: false, speaker }] });
    class FakeSoniox {
      readyState = 0;
      onopen: ((e: Event) => void) | null = null;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      onclose: ((e: CloseEvent) => void) | null = null;
      constructor(public url: string, protocols?: string | string[]) {
        stats.protocols = protocols === undefined ? null : ([] as string[]).concat(protocols);
        stats.sockets++;
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.(new Event('open'));
        }, 20);
      }
      reply(o: object) {
        this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(o) }));
      }
      send(data: unknown) {
        if (!stats.config) {
          stats.config = JSON.parse(String(data));
          current = this;
          return;
        }
        if (typeof data === 'string' && data === '') {
          setTimeout(() => {
            this.reply({ tokens: [], finished: true });
          }, 10);
          return;
        }
        if (typeof data === 'string') {
          // A new segment's config.
          current = this;
          return;
        }
        stats.chunks++;
      }
      close() {
        this.readyState = 3;
        if (current === this) current = null;
      }
    }
    window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
      return String(url) === fakeUrl ? (new FakeSoniox(String(url), protocols) as unknown as WebSocket) : new Real(url, protocols);
    } as unknown as typeof WebSocket;
  }, FAKE_WS);
  await page.route('**/api/transcribe/live', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ provider: 'soniox', api_key: 'snx_temp_e2e', expires_at: new Date(Date.now() + 1800e3).toISOString(), websocket_url: FAKE_WS, model: 'stt-rt-v5', language_hints: ['zh', 'en'] }),
    }),
  );
}

const say = (page: Page, speaker: string, text: string) => page.evaluate(([s, x]) => (window as unknown as { __convSay: (s: string, t: string) => boolean }).__convSay(s, x), [speaker, text] as const);

test('the conversation helper pops up new words, helps when he asks twice, and keeps the list', async ({ page, request }) => {
  test.setTimeout(150_000);
  const email = `conv-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Conversation Tester' } });
  // He has 发票 in a deck (not known yet): afterwards it offers ⚡ Study it today, not + Add.
  const deck = await api<{ id: string }>(request, '/api/decks', { method: 'POST', token, data: { name: '办公室 Office' } });
  await api(request, `/api/decks/${deck.id}/notes`, { method: 'POST', token, data: { hanzi: '发票', pinyin: 'fāpiào', english: 'receipt; invoice' } });

  await fakeConversationSoniox(page);
  await page.goto(`/decks/${deck.id}?session_token=${token}`);
  await expect(page.getByText('发票').first()).toBeVisible({ timeout: 30_000 });

  await page.goto('/conversation');
  await expect(page.getByTestId('conversation-start')).toBeVisible();
  await expect(page.getByText('Tell the people you’re talking with that the app is listening.')).toBeVisible();
  await page.getByTestId('conversation-go').click();

  // Say a sentence so I know your voice → speaker 1 is me.
  await expect(page.getByTestId('conversation-calibrate-step')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { __soniox: { config: unknown } }).__soniox.config)).toBe(true);
  const config = await page.evaluate(() => (window as unknown as { __soniox: { config: Record<string, unknown>; protocols: string[] } }).__soniox);
  expect(config.protocols).toEqual(['soniox-api-key', 'snx_temp_e2e']);
  expect(config.config).toMatchObject({ enable_speaker_diarization: true, enable_language_identification: true, enable_endpoint_detection: true });
  expect(config.config).not.toHaveProperty('api_key');
  await say(page, '1', '我今天想练习说中文。');
  await expect(page.getByTestId('conversation-status')).toHaveText('Listening…');

  // The other person: an unknown word pops up, with the ding.
  await say(page, '2', '这个可以报销。');
  const popup = page.getByTestId('conversation-popup');
  await expect(popup).toHaveAttribute('data-hanzi', '报销', { timeout: 5_000 });
  await expect(popup).toContainText('New word');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __callChimes: string[] }).__callChimes)).toContain('conversation_ding');
  await expect(page.getByTestId('conversation-line')).toContainText('Them');

  // His own words never pop up: 出差 said by him.
  await say(page, '1', '我下周要出差。');
  await expect(page.getByTestId('conversation-line')).toContainText('You');

  // A direct word ask fires at once — no second ask (Dec 2026).
  await page.getByTestId('conversation-popup').click(); // dismiss
  await say(page, '1', 'receipt 中文怎么说？');
  await expect(page.getByTestId('conversation-popup')).toHaveAttribute('data-hanzi', '发票', { timeout: 5_000 });
  await expect(page.getByTestId('conversation-popup')).toHaveAttribute('data-reason', 'asked');
  await expect(page.getByTestId('conversation-popup')).toContainText('fāpiào');
  await expect(page.getByTestId('conversation-popup')).toContainText('receipt → 发票 fāpiào');

  // Offline → paused; back online → listening again.
  await page.context().setOffline(true);
  await expect(page.getByTestId('conversation-status')).toHaveText('Paused — no connection');
  await page.context().setOffline(false);
  await expect(page.getByTestId('conversation-status')).toHaveText('Listening…', { timeout: 10_000 });

  // End → the words of this conversation.
  await page.getByTestId('conversation-stop').click();
  await expect(page.getByTestId('conversation-after')).toBeVisible();
  const words = page.getByTestId('conversation-word');
  await expect(words).toHaveCount(2);
  await expect(words.nth(0)).toHaveAttribute('data-hanzi', '报销');
  await expect(words.nth(0)).toContainText('这个可以报销。');
  await expect(words.nth(0).getByTestId('conversation-word-add')).toBeVisible();
  await expect(words.nth(1)).toHaveAttribute('data-hanzi', '发票');
  await expect(words.nth(1).getByTestId('conversation-word-bump')).toBeVisible();
  await expect(page.getByText('出差', { exact: true })).toHaveCount(0);

  // ⚡ Study it today on the word he has.
  await words.nth(1).getByTestId('conversation-word-bump').click();
  await expect(words.nth(1).locator('.cw-msg')).toBeVisible();

  // Saved on the server (the device posts it at the end).
  await expect
    .poll(async () => (await api<{ sessions: Array<{ word_count: number; kind: string; has_transcript: boolean }> }>(request, '/api/conversation-sessions', { token })).sessions, { timeout: 15_000 })
    .toEqual([expect.objectContaining({ kind: 'table', word_count: 2, has_transcript: false })]);

  await page.goto('/conversation/history');
  await expect(page.getByTestId('conversation-session')).toHaveCount(1);
  await page.getByTestId('conversation-session').click();
  await expect(page.getByTestId('conversation-word')).toHaveCount(2);
});

/**
 * Finding the word (docs/CONVERSATION_HELPER.md): Jerome's test — alone, three lines of his, the last
 * "我不知道怎么说"rocket"。" said ONCE → rocket → 火箭 pops at once; then an English word inside his Chinese
 * is a struggle signal → the Jev stand-in says "yes" → the word search → a "Looking for this?" pop-up (苹果).
 * Both stand-ins (Jev and the model) are the E2E ones; no real Soniox, no real microphone audio.
 */
test('finding the word: an explicit ask pops at once, a Jev-routed search pops "Looking for this?"', async ({ page, request }) => {
  test.setTimeout(120_000);
  const email = `conv-word-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Conversation Tester' } });
  await fakeConversationSoniox(page);
  const searches: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/conversation-help/')) searches.push(r.url().split('/api/conversation-help/')[1]);
  });
  await page.goto(`/conversation?session_token=${token}`);
  await page.getByTestId('conversation-go').click();
  await expect(page.getByTestId('conversation-calibrate-step')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { __soniox: { config: unknown } }).__soniox.config)).toBe(true);
  await say(page, '1', '我今天想练习说中文。');
  await expect(page.getByTestId('conversation-status')).toHaveText('Listening…');

  await say(page, '1', '没有别的人。');
  await say(page, '1', '现在。');
  await say(page, '1', '我不知道怎么说"rocket"。');
  const popup = page.getByTestId('conversation-popup');
  await expect(popup).toHaveAttribute('data-hanzi', '火箭', { timeout: 5_000 });
  await expect(popup).toHaveAttribute('data-reason', 'asked');
  await expect(popup).toContainText('huǒjiàn');
  await expect(popup).toContainText('rocket → 火箭 huǒjiàn');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __callChimes: string[] }).__callChimes)).toContain('conversation_ding');
  expect(searches).toContain('find-word');
  expect(searches).not.toContain('struggle');

  // An English word inside his Chinese → Jev (stand-in: yes) → the word search → "Looking for this?".
  await popup.click();
  await say(page, '1', '我想吃一个 apple。');
  await expect(popup).toHaveAttribute('data-hanzi', '苹果', { timeout: 5_000 });
  await expect(popup).toHaveAttribute('data-reason', 'searching');
  await expect(popup).toContainText('Looking for this?');
  await expect(popup).toContainText('apple → 苹果 píngguǒ');
  expect(searches).toContain('searching');

  await page.getByTestId('conversation-stop').click();
  await expect(page.getByTestId('conversation-after')).toBeVisible();
  const words = page.getByTestId('conversation-word');
  await expect(words).toHaveCount(2);
  await expect(words.nth(0)).toHaveAttribute('data-hanzi', '火箭');
  await expect(words.nth(0)).toContainText('You asked about this');
  await expect(words.nth(1)).toHaveAttribute('data-hanzi', '苹果');
  await expect(words.nth(1)).toContainText('Looking for this?');
  await expect(page.getByText('2 new words · 1 you asked about · 1 you were looking for')).toBeVisible();
});

/**
 * 🎙 Keep the audio + ✨ Make flashcards from this conversation (docs/CONVERSATION_HELPER.md "Kept
 * audio and flashcards"). The microphone is Chromium's FAKE device (a synthetic tone — no real
 * voice), the transcript the fake Soniox above; the cards come from the E2E stand-in proposer.
 */
test('keep the audio: the recording is kept privately; flashcards from the popped words', async ({ page, request }) => {
  test.setTimeout(150_000);
  const email = `conv-audio-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const { session_token: token } = await api<{ session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name: 'Conversation Tester' } });

  await fakeConversationSoniox(page);
  await page.goto(`/conversation?session_token=${token}`);
  await expect(page.getByTestId('conversation-start')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('conversation-calibrate').uncheck();
  await page.getByTestId('conversation-keep-audio').check();
  await expect(page.getByTestId('conversation-consent')).toHaveText('🎙 Ask before recording — the audio is kept privately in your account.');
  await expect(page.getByTestId('conversation-keep')).toBeChecked();
  await page.getByTestId('conversation-go').click();

  await expect(page.getByTestId('conversation-recording')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { __soniox: { config: unknown } }).__soniox.config)).toBe(true);
  await expect(page.getByTestId('conversation-status')).toHaveText('Listening…');
  await say(page, '2', '这个可以报销。');
  await expect(page.getByTestId('conversation-popup')).toHaveAttribute('data-hanzi', '报销', { timeout: 5_000 });
  await say(page, '2', '我上周出差了。');
  await page.waitForTimeout(1500);

  await page.getByTestId('conversation-stop').click();
  await expect(page.getByTestId('conversation-after')).toBeVisible();
  await expect(page.getByTestId('conversation-kept-audio')).toBeVisible();

  // The recording reaches the server (after the session), private to its owner.
  let sessionId = '';
  await expect
    .poll(async () => {
      const { sessions } = await api<{ sessions: Array<{ id: string; has_audio: boolean; has_transcript: boolean }> }>(request, '/api/conversation-sessions', { token });
      sessionId = sessions[0]?.id ?? '';
      return sessions[0];
    }, { timeout: 20_000 })
    .toMatchObject({ has_audio: true, has_transcript: true });
  const mine = await request.fetch(`${API}/api/conversation-audio/${sessionId}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(mine.status()).toBe(200);
  expect(mine.headers()['content-type']).toMatch(/^audio\//);
  const nobody = await request.fetch(`${API}/api/conversation-audio/${sessionId}`);
  expect(nobody.status()).toBe(404);
  const { session } = await api<{ session: { transcript: Array<{ text: string; start_ms?: number; end_ms?: number }> } }>(request, `/api/conversation-sessions/${sessionId}`, { token });
  const line = session.transcript.find((l) => l.text === '这个可以报销。');
  expect(line?.start_ms).toBeGreaterThanOrEqual(0);
  expect(line!.end_ms!).toBeGreaterThan(line!.start_ms!);

  // ✨ Make flashcards: untick one word, Claude's (stand-in) cards with the heard sentence, add them.
  const box = page.getByTestId('conversation-flashcards');
  await expect(box.getByTestId('conversation-flashcards-word')).toHaveCount(2);
  await box.getByTestId('conversation-flashcards-word').filter({ hasText: '出差' }).click();
  await box.getByTestId('conversation-flashcards-go').click();
  await expect(page.getByTestId('chat-card-item')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.getByTestId('chat-card-item')).toContainText('报销');
  await expect(page.getByTestId('chat-card-item')).toContainText('这个可以报销。');
  await page.locator('.chat-cards-add').click();
  await expect(page.getByTestId('chat-cards-added')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('chat-cards-done').click();
  await expect(box.locator('.cf-done')).toBeVisible();

  // The note exists in "From chats", with the heard sentence as its clue.
  await expect
    .poll(async () => {
      const decks = await api<Array<{ id: string; name: string }>>(request, '/api/decks', { token });
      const out: Array<[string, string | null]> = [];
      for (const d of decks) {
        const deck = await api<{ notes?: Array<{ hanzi: string; sentence_clue?: string | null }> }>(request, `/api/decks/${d.id}`, { token });
        for (const n of deck.notes ?? []) out.push([n.hanzi, n.sentence_clue ?? null]);
      }
      return out;
    }, { timeout: 15_000 })
    .toContainEqual(['报销', '这个可以报销。']);
});
