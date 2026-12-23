/**
 * The chats kept on this device (docs/CHAT.md "Opening a chat fast"), so a conversation — the message
 * a notification was about included — shows before any request, offline too. The rules are
 * shared/chats/thread.ts; this is where the result lives: a small IndexedDB of its own.
 *
 * Every way a message arrives ends here: the open chat's requests (hooks/useChatThread.ts), the live
 * socket and a push while the app is open (`startChatThreadSync`), and a push while it is closed (the
 * service worker, public/push-sw.js, keeps a message its push carried whole; it has no session, so
 * anything else is fetched when the app opens).
 *
 * A record carries its owner: it is never shown to, or added to for, another account, and signing out
 * removes them all. Every write merges into what is stored, in one transaction (two tabs may write).
 */

import Dexie, { type Table } from 'dexie';
import { getMessagesPage, type MessagesPageResponse } from '../api/client';
import type { MessageWithSender } from '../types';
import {
  advanceCursor,
  applyChanges,
  applyNewestPage,
  applyOlderPage,
  catchUpSince,
  CHAT_CACHE_LIMIT,
  CHAT_CATCH_UP_LIMIT,
  CHAT_PAGE_SIZE,
  emptyThread,
  mergeThread,
  trimThread,
  type ThreadWindow,
} from '@shared/chats/thread';
import { chatLive } from './chatLive';

export type ChatWindow = ThreadWindow<MessageWithSender>;

export interface StoredThread {
  conversation_id: string;
  owner: string;
  window: ChatWindow;
  /** The read markers as last heard: mine places the "New messages" divider before the server answers. */
  read_me: string | null;
  read_other: string | null;
  saved_at: number;
}

/** Chats kept (the ones opened / written to last). */
const MAX_THREADS = 40;

class ChatThreadDb extends Dexie {
  threads!: Table<StoredThread, string>;
  constructor() {
    super('chat-threads');
    this.version(1).stores({ threads: 'conversation_id, saved_at' });
  }
}

let db: ChatThreadDb | null = null;
const store = () => (db ??= new ChatThreadDb());

/** Signed out / signing out: nothing is written until someone is signed in again. */
let closed = false;

// ---------- Messages the service worker kept ----------

const PUSHED_DB = 'chat-pushed';
const PUSHED_STORE = 'messages';

interface PushedMessage {
  id: string;
  recipient_id: string;
  conversation_id: string;
  message: Pick<MessageWithSender, 'id' | 'conversation_id' | 'sender_id' | 'content' | 'created_at' | 'sender'>;
}

/** Same name, version and store as `pushKeepMessage` in public/push-sw.js. */
function openPushed(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PUSHED_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(PUSHED_STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Takes the messages pushes left for this account (another account's are dropped). */
async function takePushed(owner: string): Promise<PushedMessage[]> {
  const d = await openPushed();
  try {
    return await new Promise((resolve, reject) => {
      const tx = d.transaction(PUSHED_STORE, 'readwrite');
      const all = tx.objectStore(PUSHED_STORE).getAll();
      all.onsuccess = () => {
        if (all.result.length > 0) tx.objectStore(PUSHED_STORE).clear();
      };
      tx.oncomplete = () => resolve((all.result as PushedMessage[]).filter((p) => p.recipient_id === owner && !!p.message?.id));
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    d.close();
  }
}

async function foldPushed(owner: string): Promise<void> {
  const byConversation = new Map<string, MessageWithSender[]>();
  for (const p of await takePushed(owner)) {
    const message = {
      check_status: null, check_feedback: null, recording_url: null, reply_to_message_id: null, translation: null, segmentation: null,
      reactions: [], reply_to: null, ...p.message, conversation_id: p.conversation_id,
    } as MessageWithSender;
    byConversation.set(p.conversation_id, [...(byConversation.get(p.conversation_id) ?? []), message]);
  }
  for (const [conv, messages] of byConversation) await mergeIntoStored(conv, owner, messages, { create: true });
}

// ---------- Reading and writing ----------

/** This device's copy of a chat, or null (none, or another account's). */
export async function readStoredThread(conversationId: string, owner: string): Promise<StoredThread | null> {
  try {
    await foldPushed(owner).catch(() => undefined);
    const row = await store().threads.get(conversationId);
    return row && row.owner === owner ? row : null;
  } catch {
    return null; // private mode, storage full: the chat loads from the server
  }
}

/** Changes the stored copy (`f` gets an empty one when there is none; null = leave it). Never throws. */
async function update(conversationId: string, owner: string, f: (t: StoredThread) => StoredThread | null): Promise<void> {
  try {
    const d = store();
    await d.transaction('rw', d.threads, async () => {
      if (closed) return;
      const found = await d.threads.get(conversationId);
      const before = found && found.owner === owner ? found : null;
      const next = f(before ?? { conversation_id: conversationId, owner, window: emptyThread(), read_me: null, read_other: null, saved_at: 0 });
      if (!next || next === before) return;
      await d.threads.put({ ...next, window: trimThread(next.window, CHAT_CACHE_LIMIT), saved_at: Date.now() });
      if (!before && (await d.threads.count()) > MAX_THREADS) {
        const oldest = await d.threads.orderBy('saved_at').first();
        if (oldest) await d.threads.delete(oldest.conversation_id);
      }
    });
  } catch {
    /* nothing kept this time; the next open asks the server */
  }
}

const withWindow = (t: StoredThread, window: ChatWindow): StoredThread => (window === t.window ? t : { ...t, window });

/** New / changed messages. `create`: also when nothing of this chat is stored yet. */
export function mergeIntoStored(conversationId: string, owner: string, messages: MessageWithSender[], opts: { create?: boolean } = {}): Promise<void> {
  if (messages.length === 0) return Promise.resolve();
  return update(conversationId, owner, (t) => (t.window.messages.length === 0 && !opts.create ? null : withWindow(t, mergeThread(t.window, messages))));
}

/** An answer to `asked` (the cursor it was asked with; null = the newest page). */
export function applyToStored(conversationId: string, owner: string, page: MessagesPageResponse, asked: string | null): Promise<void> {
  return update(conversationId, owner, (t) => {
    // The changes since a moment the stored copy hasn't reached: the ones before it would be missed for good.
    if (asked && !page.reset && (!t.window.cursor || t.window.cursor < asked)) return null;
    const next = withWindow(t, asked ? applyChanges(t.window, page) : applyNewestPage(t.window, page));
    const read_me = advanceCursor(t.read_me, page.read_state?.me);
    const read_other = advanceCursor(t.read_other, page.read_state?.other);
    return next === t && read_me === t.read_me && read_other === t.read_other ? t : { ...next, read_me, read_other };
  });
}

/** Older messages under the stored ones, up to what the device keeps. */
export function applyOlderToStored(conversationId: string, owner: string, page: MessagesPageResponse, beforeId: string): Promise<void> {
  return update(conversationId, owner, (t) =>
    !t.window.cursor || t.window.messages.length >= CHAT_CACHE_LIMIT ? null : withWindow(t, applyOlderPage(t.window, page, beforeId)),
  );
}

/** A read marker moved (mine: the next open places the divider by it). */
export async function noteStoredRead(conversationId: string, read: { me?: string | null; other?: string | null }): Promise<void> {
  try {
    const row = await store().threads.get(conversationId);
    if (!row) return;
    await update(conversationId, row.owner, (t) => {
      const read_me = advanceCursor(t.read_me, read.me);
      const read_other = advanceCursor(t.read_other, read.other);
      return read_me === t.read_me && read_other === t.read_other ? t : { ...t, read_me, read_other };
    });
  } catch {
    /* the server's marker comes with the next answer */
  }
}

/** Signing out / another account: every kept message goes. Never throws, never holds a sign-out up. */
export function clearStoredThreads(): Promise<void> {
  closed = true;
  return Promise.race([clearAll(), new Promise<void>((resolve) => setTimeout(resolve, 2000))]);
}

async function clearAll(): Promise<void> {
  try {
    await store().threads.clear();
  } catch {
    /* nothing there */
  }
  try {
    const d = await openPushed();
    await new Promise<void>((resolve) => {
      const tx = d.transaction(PUSHED_STORE, 'readwrite');
      tx.objectStore(PUSHED_STORE).clear();
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    });
    d.close();
  } catch {
    /* nothing there */
  }
}

// ---------- Asking the server ----------

/** What changed since `cursor` (a little overlap), or the newest page. */
export function fetchThread(conversationId: string, cursor: string | null): Promise<MessagesPageResponse> {
  return cursor
    ? getMessagesPage(conversationId, { limit: CHAT_CATCH_UP_LIMIT, since: catchUpSince(cursor) })
    : getMessagesPage(conversationId, { limit: CHAT_PAGE_SIZE });
}

/** Brings the stored copy of a chat that isn't open up to date. Never throws. */
export async function catchUpStored(conversationId: string, owner: string): Promise<void> {
  try {
    const cursor = (await readStoredThread(conversationId, owner))?.window.cursor ?? null;
    const page = await fetchThread(conversationId, cursor);
    if (page.is_ai || (page.conversation_id && page.conversation_id !== conversationId)) return;
    await applyToStored(conversationId, owner, page, cursor);
  } catch {
    /* offline: the chat catches up when it opens */
  }
}

/** At most this many chats are brought up to date per look at the inbox. */
const MAX_CATCH_UPS = 3;
const catchingUp = new Set<string>();

/**
 * The inbox says a chat has unread messages this device hasn't got (no push, no socket on this page):
 * fetch them now, so opening it finds them.
 */
export async function catchUpUnread(
  rows: ReadonlyArray<{ conversation_id: string; is_ai?: boolean; unread: number; last_message: { created_at: string } | null }>,
  owner: string,
): Promise<void> {
  for (const row of rows.filter((r) => r.unread > 0 && !r.is_ai && r.last_message).slice(0, MAX_CATCH_UPS)) {
    const id = row.conversation_id;
    if (catchingUp.has(id)) continue;
    catchingUp.add(id);
    try {
      const cursor = (await readStoredThread(id, owner))?.window.cursor;
      if (!cursor || cursor < row.last_message!.created_at) await catchUpStored(id, owner);
    } finally {
      catchingUp.delete(id);
    }
  }
}

/**
 * While the app is open and someone is signed in: live messages (new, edited, deleted) and read
 * markers go into the stored copies, and a push for a chat fetches it (App.tsx).
 */
export function startChatThreadSync(owner: string): () => void {
  closed = false;
  const offLive = chatLive.onEvent((e) => {
    if (e.type === 'message') {
      const conv = e.message.conversation_id;
      void mergeIntoStored(conv, owner, [e.message], { create: e.message.sender_id !== owner }).then(async () => {
        // A chat this device has nothing of yet: the rest of it too.
        if (e.message.sender_id !== owner && (await readStoredThread(conv, owner))?.window.cursor === null) await catchUpStored(conv, owner);
      });
    } else if (e.type === 'message_updated') {
      void mergeIntoStored(e.message.conversation_id, owner, [e.message]);
    } else if (e.type === 'read') {
      void noteStoredRead(e.conversation_id, e.user_id === owner ? { me: e.last_read_at } : { other: e.last_read_at });
    }
  });
  const onPush = (event: MessageEvent) => {
    const data = event.data?.type === 'push' ? event.data.data : null;
    if ((data?.type === 'chat_message' || data?.type === 'chat_correction') && typeof data.conversation_id === 'string') void catchUpStored(data.conversation_id, owner);
  };
  const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null;
  sw?.addEventListener('message', onPush);
  return () => {
    offLive();
    sw?.removeEventListener('message', onPush);
  };
}

// ---------- Who the chat is with ----------

/** The relationship as last loaded, so the header and the sides of the bubbles don't wait for it. */
const relationshipKey = (relId: string) => `chat-relationship:${relId}`;

export function readStoredRelationship<T>(relId: string | undefined, owner: string | undefined): T | undefined {
  if (!relId || !owner) return undefined;
  try {
    const v = JSON.parse(localStorage.getItem(relationshipKey(relId)) ?? 'null') as { owner: string; data: T } | null;
    return v && v.owner === owner ? v.data : undefined;
  } catch {
    return undefined;
  }
}

export function storeRelationship(relId: string, owner: string, data: unknown): void {
  try {
    localStorage.setItem(relationshipKey(relId), JSON.stringify({ owner, data }));
  } catch {
    /* private mode */
  }
}
