import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * 💬 Conversation helper (docs/CONVERSATION_HELPER.md): the live screen driven by a FAKE Soniox
 * stream — no real microphone audio is transcribed and no real Soniox is called. The fake socket
 * checks the config (diarization on, key with the connection) and the test pushes diarized token
 * messages into it, as Soniox would while two people talk.
 *
 * Covers: "say a sentence" → that speaker is me; the other person's unknown word pops up with a
 * ding; his own words never pop; asking twice ("receipt 怎么说") fires the struggle check (the E2E
 * stand-in answers 发票) → an "In Chinese" pop-up at once; offline → "Paused — no connection"; the
 * after-conversation list (+ Add as card / ⚡ for a word he has) and the saved session.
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

  // "Let me ask a couple of times": the first ask does nothing, the second pops the word at once.
  await page.getByTestId('conversation-popup').click(); // dismiss
  await say(page, '1', 'receipt 中文怎么说？');
  await page.waitForTimeout(500);
  await expect(page.getByTestId('conversation-popup')).toHaveCount(0);
  await say(page, '2', '你说什么？');
  await say(page, '1', 'receipt 怎么说？');
  await expect(page.getByTestId('conversation-popup')).toHaveAttribute('data-hanzi', '发票', { timeout: 5_000 });
  await expect(page.getByTestId('conversation-popup')).toHaveAttribute('data-reason', 'english_word');
  await expect(page.getByTestId('conversation-popup')).toContainText('fāpiào');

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
