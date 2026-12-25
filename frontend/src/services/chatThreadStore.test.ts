/** The chats kept on this device (docs/CHAT.md "Opening a chat fast"), against fake-indexeddb. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { MessageWithSender } from '../types';

const getMessagesPage = vi.fn();
vi.mock('../api/client', () => ({ getMessagesPage: (...a: unknown[]) => getMessagesPage(...a) }));
type Listener = (e: unknown) => void;
const live = vi.hoisted(() => ({ listeners: new Set<(e: unknown) => void>() }));
vi.mock('./chatLive', () => ({ chatLive: { onEvent: (l: Listener) => { live.listeners.add(l); return () => live.listeners.delete(l); } } }));

import {
  applyOlderToStored,
  applyToStored,
  catchUpStored,
  catchUpUnread,
  clearStoredThreads,
  mergeIntoStored,
  noteStoredRead,
  readStoredRelationship,
  readStoredThread,
  startChatThreadSync,
  storeRelationship,
} from './chatThreadStore';

const at = (n: number) => new Date(Date.UTC(2026, 11, 20, 0, n)).toISOString();
const m = (n: number, extra: Partial<MessageWithSender> = {}) =>
  ({ id: `m${n}`, conversation_id: 'c1', sender_id: 'tutor', content: `消息 ${n}`, created_at: at(n), sender: { id: 'tutor', name: '王老师', picture_url: null }, ...extra }) as MessageWithSender;
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => m(a + i));
const ids = async (conv = 'c1', owner = 'me') => (await readStoredThread(conv, owner))?.window.messages.map((x) => x.id);
const settle = () => new Promise((r) => setTimeout(r, 40));

let stop: () => void;
beforeEach(() => {
  getMessagesPage.mockReset();
  getMessagesPage.mockRejectedValue(new Error('offline'));
  stop = startChatThreadSync('me');
});
afterEach(async () => {
  stop();
  await clearStoredThreads();
});

describe('chatThreadStore', () => {
  it('a page, then what changed since it, then an older page', async () => {
    await applyToStored('c1', 'me', { messages: range(51, 100), latest_timestamp: at(100), has_older: true, read_state: { me: at(99), other: at(50) } }, null);
    expect(await readStoredThread('c1', 'me')).toMatchObject({ read_me: at(99), read_other: at(50), window: { cursor: at(100), has_older: true } });
    await applyToStored('c1', 'me', { messages: [m(60, { deleted_at: at(101), updated_at: at(101), content: '' }), m(101)], latest_timestamp: at(101) }, at(100));
    await applyOlderToStored('c1', 'me', { messages: range(41, 50), latest_timestamp: null, has_older: true }, 'm51');
    const t = (await readStoredThread('c1', 'me'))!;
    expect(t.window.messages).toHaveLength(61);
    expect(t.window.messages[0].id).toBe('m41');
    expect(JSON.stringify(t)).not.toContain('消息 60'); // deleted: not a word of it stays
  });

  it('changes asked for from further on than the stored copy are not taken (the ones before would be lost for good)', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 10), latest_timestamp: at(10), has_older: false }, null);
    await applyToStored('c1', 'me', { messages: [m(30)], latest_timestamp: at(30) }, at(20));
    expect((await readStoredThread('c1', 'me'))!.window.cursor).toBe(at(10));
    expect(await ids()).not.toContain('m30');
  });

  it('is one account’s only: never shown to, nor added to for, another', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 3), latest_timestamp: at(3), has_older: false }, null);
    expect(await readStoredThread('c1', 'other')).toBeNull();
    await mergeIntoStored('c1', 'other', [m(9)], { create: true });
    expect(await ids()).toHaveLength(3); // they aren't who is signed in: nothing of theirs is written
    stop();
    stop = startChatThreadSync('other');
    await mergeIntoStored('c1', 'other', [m(9)], { create: true });
    expect(await ids('c1', 'other')).toEqual(['m9']); // theirs alone — mine went
    expect(await readStoredThread('c1', 'me')).toBeNull();
  });

  it('signing out removes every chat, and a late answer writes nothing back', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 3), latest_timestamp: at(3), has_older: false }, null);
    await clearStoredThreads();
    await mergeIntoStored('c1', 'me', [m(4)], { create: true });
    await applyToStored('c1', 'me', { messages: range(1, 4), latest_timestamp: at(4) }, null);
    expect(await readStoredThread('c1', 'me')).toBeNull();
  });

  it('signing out takes everything on this device that holds messages, for every tab', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 3), latest_timestamp: at(3), has_older: false }, null);
    storeRelationship('r1', 'me', { id: 'r1' });
    localStorage.setItem('chat-list-v2:me', '{"conversations":[]}');
    localStorage.setItem('something-else', '1');
    const kept = new Set(['/api/conversations/c1/messages', '/api/conversations/c1/messages?since=x', '/api/relationships/r1/conversations', '/api/relationships/r1', '/api/me/chats?exclude_ai=1', '/api/coach/conversations/k1', '/api/decks', '/api/relationships/r1/shared-decks'].map((p) => `https://app.example${p}`));
    const cache = { keys: async () => [...kept].map((url) => ({ url })), delete: async (r: { url: string }) => kept.delete(r.url) };
    vi.stubGlobal('caches', { has: async (n: string) => n === 'api-cache', open: async () => cache });
    // The other tab: the same storage, its own memory.
    vi.resetModules();
    const otherTab = await import('./chatThreadStore');
    try {
      await clearStoredThreads();
    } finally {
      vi.unstubAllGlobals();
    }
    expect([...kept].map((u) => new URL(u).pathname)).toEqual(['/api/decks', '/api/relationships/r1/shared-decks']);
    expect(readStoredRelationship('r1', 'me')).toBeUndefined();
    expect(localStorage.getItem('chat-list-v2:me')).toBeNull();
    expect(localStorage.getItem('something-else')).toBe('1');
    await otherTab.mergeIntoStored('c1', 'me', [m(4)], { create: true });
    expect(await otherTab.readStoredThread('c1', 'me')).toBeNull();
    // Signed in again: kept again.
    stop = startChatThreadSync('me');
    await mergeIntoStored('c1', 'me', [m(5)], { create: true });
    expect(await ids()).toEqual(['m5']);
  });

  it('a chat that isn’t mine any more goes with the catch-up that finds out; a failure keeps it', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 3), latest_timestamp: at(3), has_older: false }, null);
    getMessagesPage.mockRejectedValueOnce(Object.assign(new Error('HTTP 502'), { status: 502 }));
    await catchUpStored('c1', 'me');
    expect(await ids()).toHaveLength(3);
    getMessagesPage.mockRejectedValueOnce(Object.assign(new Error('Conversation not found'), { status: 400 }));
    await catchUpStored('c1', 'me');
    expect(await readStoredThread('c1', 'me')).toBeNull();
  });

  it('live messages, edits, deletes and read markers reach a chat that isn’t open', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 3), latest_timestamp: at(3), has_older: false }, null);
    const say = (e: unknown) => live.listeners.forEach((l) => l(e));
    say({ type: 'message', message: m(4), relationship_id: 'r1' });
    say({ type: 'message_updated', message: m(2, { deleted_at: at(5), updated_at: at(5), content: '' }) });
    say({ type: 'read', conversation_id: 'c1', user_id: 'me', last_read_at: at(4) });
    await settle();
    const t = (await readStoredThread('c1', 'me'))!;
    expect(t.window.messages.map((x) => x.content)).toEqual(['消息 1', '', '消息 3', '消息 4']);
    expect(t.read_me).toBe(at(4));
    expect(t.window.cursor).toBe(at(3)); // a live message is no proof that nothing was missed
  });

  it('a live message in a chat this device has nothing of brings the page with it', async () => {
    getMessagesPage.mockResolvedValue({ messages: range(1, 8), latest_timestamp: at(8), has_older: false, conversation_id: 'c1', is_ai: false });
    live.listeners.forEach((l) => l({ type: 'message', message: m(8) }));
    await settle();
    await settle();
    expect(getMessagesPage).toHaveBeenCalledWith('c1', { limit: 50 });
    expect(await ids()).toHaveLength(8);
  });

  it('a catch-up asks from a little before the cursor; an old practice chat or a merged id is not kept', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 3), latest_timestamp: at(30), has_older: false }, null);
    getMessagesPage.mockResolvedValueOnce({ messages: [m(31)], latest_timestamp: at(31), conversation_id: 'c1', is_ai: false });
    await catchUpStored('c1', 'me');
    expect(getMessagesPage).toHaveBeenCalledWith('c1', { limit: 200, since: at(28) });
    expect(await ids()).toEqual(['m1', 'm2', 'm3', 'm31']);
    getMessagesPage.mockResolvedValueOnce({ messages: [m(1)], latest_timestamp: at(1), conversation_id: 'c9', is_ai: true });
    await catchUpStored('c9', 'me');
    getMessagesPage.mockResolvedValueOnce({ messages: [m(1)], latest_timestamp: at(1), conversation_id: 'c1' });
    await catchUpStored('old', 'me');
    expect(await readStoredThread('c9', 'me')).toBeNull();
    expect(await readStoredThread('old', 'me')).toBeNull();
    await catchUpStored('c1', 'me'); // offline: nothing thrown, nothing lost
    expect(await ids()).toHaveLength(4);
  });

  it('the inbox shows unread messages this device hasn’t got: fetched now', async () => {
    await applyToStored('c1', 'me', { messages: range(1, 3), latest_timestamp: at(3), has_older: false }, null);
    await applyToStored('c2', 'me', { messages: [m(1, { conversation_id: 'c2' })], latest_timestamp: at(9), has_older: false }, null);
    getMessagesPage.mockResolvedValue({ messages: [m(5)], latest_timestamp: at(5), conversation_id: 'c1', is_ai: false });
    const row = (conversation_id: string, n: number, extra = {}) => ({ conversation_id, unread: 1, last_message: { created_at: at(n) }, ...extra });
    await catchUpUnread([row('c1', 5), row('c2', 9), row('c3', 5, { is_ai: true }), row('c4', 5, { unread: 0 })], 'me');
    expect(getMessagesPage.mock.calls.map((c) => c[0])).toEqual(['c1']);
    expect(await ids()).toContain('m5');
  });

  it('three chats already here don’t take the places of the one that is behind', async () => {
    const row = (conversation_id: string, n: number) => ({ conversation_id, unread: 1, last_message: { created_at: at(n) } });
    const behind = ['c5', 'c6', 'c7', 'c8'];
    for (const c of ['c1', 'c2', 'c3']) await applyToStored(c, 'me', { messages: [m(1, { conversation_id: c })], latest_timestamp: at(9), has_older: false }, null);
    await catchUpUnread([...['c1', 'c2', 'c3'].map((c) => row(c, 9)), ...behind.map((c) => row(c, 9))], 'me');
    expect(getMessagesPage.mock.calls.map((c) => c[0])).toEqual(['c5', 'c6', 'c7']);
  });

  it('keeps the newest 300 of a chat, and the pinned ones it cuts off', async () => {
    const all = range(1, 320).map((x) => (x.id === 'm5' ? { ...x, pinned_at: at(400) } : x));
    await applyToStored('c1', 'me', { messages: all, latest_timestamp: at(400), has_older: false }, null);
    const t = (await readStoredThread('c1', 'me'))!;
    expect(t.window.messages).toHaveLength(300);
    expect(t.window.has_older).toBe(true);
    expect(t.window.pinned.map((p) => p.id)).toEqual(['m5']);
  });

  it('a read marker only moves forward, and starts no copy by itself', async () => {
    await noteStoredRead('c1', { me: at(3) });
    expect(await readStoredThread('c1', 'me')).toBeNull();
    await mergeIntoStored('c1', 'me', [m(1)], { create: true });
    await noteStoredRead('c1', { me: at(3) });
    await noteStoredRead('c1', { me: at(2) });
    expect((await readStoredThread('c1', 'me'))!.read_me).toBe(at(3));
  });

  it('the relationship is remembered per account', () => {
    storeRelationship('r1', 'me', { id: 'r1' });
    expect(readStoredRelationship('r1', 'me')).toEqual({ id: 'r1' });
    expect(readStoredRelationship('r1', 'other')).toBeUndefined();
    expect(readStoredRelationship('r2', 'me')).toBeUndefined();
  });
});
