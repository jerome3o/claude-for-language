/** A request that never answers doesn't stop a chat from catching up (docs/CHAT.md "Opening a chat fast"): the real client, a dead `fetch`. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../services/chatLive', () => ({ chatLive: { getStatus: () => 'open', acquire: () => () => {}, onStatus: () => () => {}, onEvent: () => () => {}, send: () => false } }));
vi.mock('../services/chatOutbox', () => ({ listOutbox: async () => [], startOutbox: () => {}, subscribeOutbox: () => () => {}, onOutboxDelivered: () => () => {}, flushOutbox: async () => {} }));

import { MESSAGES_PAGE_TIMEOUT_MS } from '../api/client';
import { useChatThread, type ChatThread } from './useChatThread';

const me = { id: 'me', name: 'Me', picture_url: null };
const message = (id: string, minute: number) => ({ id, conversation_id: 'c1', sender_id: 'tutor', content: '你好', created_at: new Date(Date.UTC(2026, 11, 20, 0, minute)).toISOString(), sender: { id: 'tutor', name: '王老师', picture_url: null } });
const page = (...list: ReturnType<typeof message>[]) => new Response(JSON.stringify({ messages: list, latest_timestamp: list.at(-1)!.created_at, has_older: false, read_state: { me: null, other: null }, conversation_id: 'c1', is_ai: false }));

let thread: ChatThread;
function Chat() {
  thread = useChatThread('c1', me);
  return null;
}
let root: Root;
const settle = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(() => {
  // The 15 s pass quickly; every other timer is real (fake-indexeddb needs them).
  const real = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', ((f: () => void, ms?: number, ...a: unknown[]) => real(f, ms === MESSAGES_PAGE_TIMEOUT_MS ? 80 : ms, ...(a as []))) as typeof setTimeout);
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('a request that hangs', () => {
  it.each([
    ['before its headers', () => new Promise<Response>(() => {})],
    ['in its body', async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) }) as unknown as Response],
  ])('%s: given up, and the next poll catches up', async (_where, hang) => {
    expect(MESSAGES_PAGE_TIMEOUT_MS).toBeLessThanOrEqual(15_000);
    const signals: AbortSignal[] = [];
    const answers: Array<() => Promise<Response>> = [hang, async () => page(message('m1', 1)), hang, async () => page(message('m1', 1), message('m2', 2))];
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return (answers.shift() ?? (() => Promise.reject(new Error('unexpected'))))();
    }));
    await act(async () => root.render(<Chat />));
    await settle(40);
    expect(thread.isLoading).toBe(true);
    await settle(120);
    expect(signals[0].aborted).toBe(true);
    expect(thread.error).toBeTruthy(); // said, instead of loading for ever
    await act(async () => { await thread.pollNow(); });
    expect(thread.serverMessages.map((m) => m.id)).toEqual(['m1']);
    expect(thread.upToDate).toBe(true);
    // Once it is open too.
    await act(async () => { await thread.pollNow(); });
    expect(signals[2].aborted).toBe(true);
    await act(async () => { await thread.pollNow(); });
    expect(thread.serverMessages.map((m) => m.id)).toEqual(['m1', 'm2']);
  });
});
