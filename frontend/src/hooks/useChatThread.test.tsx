/** Opening a chat (docs/CHAT.md "Opening a chat fast"): what this device has first, then what changed. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { MessageWithSender } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getMessagesPage = vi.fn();
vi.mock('../api/client', () => ({ getMessagesPage: (...a: unknown[]) => getMessagesPage(...a) }));
vi.mock('../services/chatLive', () => ({ chatLive: { getStatus: () => 'open', acquire: () => () => {}, onStatus: (l: (s: string) => void) => { l('open'); return () => {}; }, onEvent: () => () => {}, send: () => false } }));
vi.mock('../services/chatOutbox', () => ({
  listOutbox: async () => [], startOutbox: () => {}, subscribeOutbox: () => () => {}, onOutboxDelivered: () => () => {}, flushOutbox: async () => {},
  enqueueOutbox: async () => {}, retryOutbox: async () => {}, discardOutbox: async () => {},
}));
vi.mock('../services/chatMedia', () => ({ forgetChatMedia: async () => {}, primeChatMedia: async () => {} }));

// (`onStatus` calls back at once: the socket is up before this device's copy has been read.)
import { useChatThread, type ChatThread } from './useChatThread';
import { applyToStored, clearStoredThreads, mergeIntoStored, readStoredThread, startChatThreadSync } from '../services/chatThreadStore';

const at = (n: number) => new Date(Date.UTC(2026, 11, 20, 0, n)).toISOString();
const m = (n: number, extra: Partial<MessageWithSender> = {}) =>
  ({ id: `m${n}`, conversation_id: 'c1', sender_id: 'tutor', content: `消息 ${n}`, created_at: at(n), sender: { id: 'tutor', name: '王老师', picture_url: null }, ...extra }) as MessageWithSender;
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => m(a + i));
const me = { id: 'me', name: 'Me', picture_url: null };

let thread: ChatThread;
function Chat({ id }: { id: string }) {
  thread = useChatThread(id, me);
  return null;
}
let root: Root;
let stop: () => void;
const settle = async (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const open = async (id = 'c1') => { await act(async () => root.render(<Chat id={id} />)); await settle(); };
const shown = () => thread.serverMessages.map((x) => x.id);

beforeEach(() => {
  getMessagesPage.mockReset();
  stop = startChatThreadSync('me');
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  stop();
  await clearStoredThreads();
});

describe('useChatThread', () => {
  it('shows the pushed message while the server says nothing at all', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 5), latest_timestamp: at(5), has_older: false, read_state: { me: at(5), other: null } }, null);
    await mergeIntoStored('c1', 'me', [m(6)], { create: true }); // as a push left it
    getMessagesPage.mockReturnValue(new Promise(() => {})); // a stalled network
    await open();
    expect(thread.isLoading).toBe(false);
    expect(shown()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
    expect(thread.openedAt).toBeNull();
    // Enough to put the divider above it already.
    expect(thread.readMarkerAtOpen).toBe(at(5));
    expect(thread.timing.cached).toBe(true);
    expect(getMessagesPage).toHaveBeenCalledTimes(1);
    expect(getMessagesPage).toHaveBeenCalledWith('c1', { limit: 200, since: at(3) });
  });

  it('then takes in only what changed; the server’s marker has the last word', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 5), latest_timestamp: at(5), has_older: false, read_state: { me: at(3), other: null } }, null);
    getMessagesPage.mockResolvedValue({ messages: [m(2, { deleted_at: at(6), updated_at: at(6), content: '' }), m(7)], latest_timestamp: at(7), read_state: { me: at(5), other: at(2) }, conversation_id: 'c1', is_ai: false });
    await open();
    expect(shown()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm7']);
    expect(thread.serverMessages[1].content).toBe('');
    expect(thread.readMarkerAtOpen).toBe(at(5));
    expect(thread.timing).toMatchObject({ cached: true, load: 'changes' });
    expect((await readStoredThread('c1', 'me'))!.window.cursor).toBe(at(7));
  });

  it('with nothing kept: one bounded page, then quietly as much as the device keeps', async () => {
    getMessagesPage.mockImplementation(async (_id: string, q: { limit: number; before?: { id: string } }) =>
      q.before
        ? { messages: range(101, 350), latest_timestamp: null, has_older: true, read_state: { me: null, other: null } }
        : { messages: range(351, 400), latest_timestamp: at(400), has_older: true, pinned: [m(3, { pinned_at: at(390) })], read_state: { me: at(400), other: null }, conversation_id: 'c1', is_ai: false });
    await open();
    expect(getMessagesPage.mock.calls.map((c) => c[1])).toEqual([{ limit: 50 }, { limit: 250, before: expect.objectContaining({ id: 'm351' }) }]);
    expect(thread.serverMessages).toHaveLength(300);
    expect(thread.hasOlder).toBe(true);
    expect(thread.pinned.map((p) => p.id)).toEqual(['m3']);
    expect((await readStoredThread('c1', 'me'))!.window.messages).toHaveLength(300);
  });

  it('fetches back to the first unread message before it says where the divider goes', async () => {
    getMessagesPage.mockImplementation(async (_id: string, q: { before?: { id: string } }) =>
      q.before?.id === 'm801' ? { messages: range(301, 800), latest_timestamp: null, has_older: true }
        : { messages: range(801, 1000), latest_timestamp: at(1000), has_older: true, read_state: { me: at(700), other: null }, conversation_id: 'c1', is_ai: false });
    await open();
    expect(shown()[0]).toBe('m301');
    expect(thread.readMarkerAtOpen).toBe(at(700));
  });

  it('older pages: scrolling up, and looking for one message', async () => {
    getMessagesPage.mockImplementation(async (_id: string, q: { limit: number; before?: { id: string } }) => {
      if (!q.before) return { messages: range(951, 1000), latest_timestamp: at(1000), has_older: true, read_state: { me: at(1000), other: null }, conversation_id: 'c1', is_ai: false };
      const to = Number(q.before.id.slice(1)) - 1;
      const from = Math.max(1, to - q.limit + 1);
      return { messages: range(from, to), latest_timestamp: null, has_older: from > 1 };
    });
    await open();
    expect(shown()[0]).toBe('m701'); // the quiet fill
    await act(async () => { for (let i = 0; i < 20; i++) thread.loadOlder(); }); // every scroll event near the top
    await settle();
    expect(shown()[0]).toBe('m601');
    let found = false;
    await act(async () => { found = await thread.loadOlderUntil((list) => list.some((x) => x.id === 'm42')); });
    expect(found).toBe(true);
    expect(shown()).toEqual(range(1, 1000).map((x) => x.id).slice(shown()[0] === 'm1' ? 0 : Number(shown()[0].slice(1)) - 1)); // no gap
    await act(async () => { found = await thread.loadOlderUntil((list) => list.some((x) => x.id === 'gone')); });
    expect(found).toBe(false);
    expect(thread.hasOlder).toBe(false);
  });

  it('offline: what is here stays, no error page; nothing here = the error', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 5), latest_timestamp: at(5), has_older: false }, null);
    getMessagesPage.mockRejectedValue(new Error('offline'));
    await open();
    expect(shown()).toHaveLength(5);
    expect(thread.isLoading).toBe(false);
    expect(thread.timing.load).toBe('failed');
    await open('c2');
    expect(thread.serverMessages).toEqual([]);
    expect(thread.error).toBeTruthy();
  });

  it('says when the id became another chat, or a Claude thread', async () => {
    getMessagesPage.mockResolvedValue({ messages: [], latest_timestamp: null, conversation_id: 'c1', is_ai: false });
    await open('old');
    expect(thread.mergedInto).toBe('c1');
    getMessagesPage.mockResolvedValue({ messages: [m(1)], latest_timestamp: at(1), conversation_id: 'c-ai', is_ai: true });
    await open('c-ai');
    expect(thread.movedToClaude).toBe(true);
    expect(thread.serverMessages).toEqual([]);
  });
});
