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

// The device's storage, as slow as a test wants it.
const storage = vi.hoisted(() => ({ read: null as null | (() => Promise<unknown>) }));
vi.mock('../services/chatThreadStore', async (original) => {
  const real = await original<typeof import('../services/chatThreadStore')>();
  return { ...real, readStoredThread: (id: string, owner: string) => (storage.read ? storage.read() : real.readStoredThread(id, owner)) };
});

// (`onStatus` calls back at once: the socket is up before this device's copy has been read.)
import { useChatThread, type ChatThread } from './useChatThread';
import Dexie from 'dexie';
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
  storage.read = null;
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

  it('never opened (no marker): no divider, and no walk through the history for one', async () => {
    getMessagesPage.mockImplementation(async (_id: string, q: { limit: number; before?: { id: string } }) =>
      q.before ? { messages: range(701, 950), latest_timestamp: null, has_older: true } : { messages: range(951, 1000), latest_timestamp: at(1000), has_older: true, read_state: { me: null, other: null }, conversation_id: 'c1', is_ai: false });
    await open();
    expect(getMessagesPage.mock.calls.map((c) => c[1].limit)).toEqual([50, 250]); // the page and the quiet fill
    expect(thread.openedAt).not.toBeNull();
    expect(thread.readMarkerAtOpen).toBeNull();
  });

  it('a nudge while the first answer is on its way asks once more', async () => {
    let answer!: (v: unknown) => void;
    getMessagesPage.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    getMessagesPage.mockResolvedValue({ messages: [m(6)], latest_timestamp: at(6), read_state: { me: at(5), other: null }, conversation_id: 'c1', is_ai: false });
    await open();
    await act(async () => { void thread.pollNow(); }); // a push for message 6, after the server wrote its answer
    await act(async () => answer({ messages: range(1, 5), latest_timestamp: at(5), has_older: false, read_state: { me: at(5), other: null }, conversation_id: 'c1', is_ai: false }));
    await settle();
    expect(shown()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
    expect(getMessagesPage).toHaveBeenCalledTimes(2);
  });

  it('storage that never answers, or a damaged record: the server is asked all the same', async () => {
    getMessagesPage.mockImplementation(async (id: string) => ({ messages: range(1, 5).map((x) => ({ ...x, conversation_id: id })), latest_timestamp: at(5), has_older: false, read_state: { me: at(5), other: null }, conversation_id: id, is_ai: false }));
    storage.read = () => new Promise(() => {});
    await open();
    expect(getMessagesPage).not.toHaveBeenCalled();
    await settle(1100);
    expect(shown()).toHaveLength(5);

    storage.read = async () => ({ conversation_id: 'c2', owner: 'me', read_me: null, read_other: null, saved_at: 1, window: { messages: [null], pinned: [], cursor: null, has_older: false } });
    await open('c2');
    expect(thread.openedAt).not.toBeNull();

    storage.read = null;
    const raw = await new Dexie('chat-threads').open();
    await raw.table('threads').put({ conversation_id: 'c3', owner: 'me', saved_at: 1, window: { messages: [{ id: 'm1' }] } });
    raw.close();
    getMessagesPage.mockResolvedValue({ messages: range(1, 2).map((x) => ({ ...x, conversation_id: 'c3' })), latest_timestamp: at(2), has_older: false, conversation_id: 'c3', is_ai: false });
    await open('c3');
    expect(shown()).toEqual(['m1', 'm2']);
    expect((await readStoredThread('c3', 'me'))!.window.messages).toHaveLength(2); // and replaced by a good one
  });

  it('a chat I lost access to: gone from the screen and from this device', async () => {
    for (const refusal of [{ status: 400, message: 'Conversation not found' }, { status: 403, message: 'Not authorized' }, { status: 404, message: 'Not found' }]) {
      await applyToStored('c1', 'me', { messages: range(1, 5), latest_timestamp: at(5), has_older: false }, null);
      getMessagesPage.mockRejectedValue(Object.assign(new Error(refusal.message), { status: refusal.status }));
      await open('c-other');
      await open('c1');
      expect(thread.gone).toBe(true);
      expect(shown()).toEqual([]);
      expect(thread.error).toBeTruthy();
      expect(await readStoredThread('c1', 'me')).toBeNull();
    }
  });

  it('signed out, a failing server or no network say nothing about the chat: it stays', async () => {
    const failures = [new Error('Unauthorized'), Object.assign(new Error('HTTP 500'), { status: 500 }), Object.assign(new Error('HTTP 503'), { status: 503 }), Object.assign(new Error('Invalid limit'), { status: 400 }), new TypeError('Failed to fetch')];
    for (const failure of failures) {
      await applyToStored('c1', 'me', { messages: range(1, 5), latest_timestamp: at(5), has_older: false }, null);
      getMessagesPage.mockRejectedValue(failure);
      await open('c-other');
      await open('c1');
      expect(thread.gone).toBe(false);
      expect(shown()).toHaveLength(5);
      expect((await readStoredThread('c1', 'me'))!.window.messages).toHaveLength(5);
    }
  });

  it('messages may be missing in the middle: not up to date until the server has answered', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 5), latest_timestamp: at(5), has_older: false, read_state: { me: at(5), other: null } }, null);
    await mergeIntoStored('c1', 'me', [m(8)], { create: true }); // 6 and 7 were photos: their pushes carried nothing to keep
    getMessagesPage.mockRejectedValueOnce(Object.assign(new Error('HTTP 503'), { status: 503 })); // online, but the server fails
    await open();
    expect(shown()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm8']);
    expect(thread.upToDate).toBe(false);
    getMessagesPage.mockResolvedValue({ messages: range(6, 8), latest_timestamp: at(8), read_state: { me: at(5), other: null }, conversation_id: 'c1', is_ai: false });
    await act(async () => { await thread.pollNow(); });
    expect(shown()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']);
    expect(thread.upToDate).toBe(true);
    getMessagesPage.mockRejectedValue(new Error('offline'));
    await act(async () => { await thread.pollNow(); });
    expect(thread.upToDate).toBe(false);
  });

  it('what this page only supposes is on screen, never in this device’s copy', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 2), latest_timestamp: at(2), has_older: false }, null);
    getMessagesPage.mockReturnValue(new Promise(() => {}));
    await open();
    await act(async () => thread.showMessage({ ...thread.serverMessages[0], content: '', deleted_at: at(9) }));
    await act(async () => thread.applyWords('m2', [{ hanzi: '消息', pinyin: 'xiāoxi', english: 'message' }] as never, 'content'));
    await settle();
    expect(thread.serverMessages[0].deleted_at).toBe(at(9));
    const kept = (await readStoredThread('c1', 'me'))!.window.messages;
    expect(kept[0]).toMatchObject({ content: '消息 1' });
    expect(kept[0].deleted_at).toBeUndefined();
    expect(kept[1].words).toHaveLength(1); // the server's word chips are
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
