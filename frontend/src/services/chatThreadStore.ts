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
 * removes them all — with everything else on this device that holds chat messages — after which no tab
 * and no push writes any until someone signs in. Every write merges into what is stored, in one
 * transaction (two tabs may write).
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

const RELATIONSHIP_PREFIX = 'chat-relationship:';
/** What localStorage keeps of chats: who they are with, the Chats list with its last messages (hooks/useChatList.ts). */
const CHAT_KEYS = [RELATIONSHIP_PREFIX, 'chat-list-v2:'];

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

/** Who is signed in, for every tab at once: a tab left open after signing out in another one writes nothing. */
const OWNER_KEY = 'chat-threads-owner';

function mayWrite(owner: string): boolean {
  if (closed) return false;
  try {
    return localStorage.getItem(OWNER_KEY) === owner;
  } catch {
    return true; // storage blocked: this tab's own word
  }
}

// ---------- Messages the service worker kept ----------

const PUSHED_DB = 'chat-pushed';
const PUSHED_STORE = 'messages';
/** Who is signed in on this browser: the service worker, which can't ask, keeps messages for nobody else. */
const PUSHED_OWNER_STORE = 'owner';

interface PushedMessage {
  id: string;
  recipient_id: string;
  conversation_id: string;
  message: Pick<MessageWithSender, 'id' | 'conversation_id' | 'sender_id' | 'content' | 'created_at' | 'sender'>;
}

/** Same name, version and stores as `pushKeepMessage` in public/push-sw.js. */
function openPushed(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PUSHED_DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(PUSHED_STORE, { keyPath: 'id' });
      req.result.createObjectStore(PUSHED_OWNER_STORE, { keyPath: 'id' });
    };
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

async function letPushesIn(owner: string): Promise<void> {
  try {
    const d = await openPushed();
    // (Signed out while it opened: the sign-out's clearing may have run already.)
    if (mayWrite(owner)) {
      const tx = d.transaction(PUSHED_OWNER_STORE, 'readwrite');
      tx.objectStore(PUSHED_OWNER_STORE).put({ id: 'me', user_id: owner });
    }
    d.close(); // once the transaction is through
  } catch {
    /* pushes keep nothing; the app fetches when it opens */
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

/** A record as this file writes it. A damaged one counts as none: the next answer replaces it. */
function sound(row: StoredThread | undefined): StoredThread | null {
  const w = row?.window;
  const ok = (m: MessageWithSender) => !!m && typeof m.id === 'string' && typeof m.created_at === 'string' && !!m.sender;
  return row && w && Array.isArray(w.messages) && Array.isArray(w.pinned) && w.messages.every(ok) && w.pinned.every(ok) ? row : null;
}

/** This device's copy of a chat, or null (none, or another account's). */
export async function readStoredThread(conversationId: string, owner: string): Promise<StoredThread | null> {
  try {
    await foldPushed(owner).catch(() => undefined);
    const row = sound(await store().threads.get(conversationId));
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
      if (!mayWrite(owner)) return;
      const found = sound(await d.threads.get(conversationId));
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

/** One field of a stored message the server told on its own (its word chips); the rest stays as stored. */
export function patchStored(conversationId: string, owner: string, messageId: string, patch: Partial<MessageWithSender>): Promise<void> {
  return update(conversationId, owner, (t) => {
    const held = t.window.messages.find((m) => m.id === messageId);
    return held ? withWindow(t, { ...t.window, messages: t.window.messages.map((m) => (m === held ? { ...m, ...patch } : m)) }) : null;
  });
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

/** This chat is no longer mine to read: this device's copy goes too. Never throws. */
export async function dropStoredThread(conversationId: string, owner: string): Promise<void> {
  try {
    const d = store();
    await d.transaction('rw', d.threads, async () => {
      if ((await d.threads.get(conversationId))?.owner === owner) await d.threads.delete(conversationId);
    });
  } catch {
    /* nothing there */
  }
}

/**
 * The server said this chat isn't there for me (removed, the relationship ended) — as opposed to not
 * answering, failing, or not knowing who I am (401: signed out), which say nothing about the chat.
 */
export function isChatGone(e: unknown): boolean {
  const { status, message } = (e ?? {}) as { status?: number; message?: string };
  return status === 403 || status === 404 || (status === 400 && message === 'Conversation not found');
}

/** Signing out / another account: every message kept on this device goes. Never throws, never holds a sign-out up. */
export function clearStoredThreads(): Promise<void> {
  closed = true;
  try {
    localStorage.removeItem(OWNER_KEY);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && CHAT_KEYS.some((p) => key.startsWith(p))) localStorage.removeItem(key);
    }
  } catch {
    /* storage blocked: nothing there */
  }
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
      const tx = d.transaction([PUSHED_STORE, PUSHED_OWNER_STORE], 'readwrite');
      tx.objectStore(PUSHED_STORE).clear();
      tx.objectStore(PUSHED_OWNER_STORE).clear();
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    });
    d.close();
  } catch {
    /* nothing there */
  }
  try {
    // Answers with messages in them that the service worker cached (vite.config.ts `api-cache`).
    const cache = (await caches.has(API_CACHE)) ? await caches.open(API_CACHE) : null;
    for (const req of cache ? await cache.keys() : []) if (CHAT_ANSWERS.test(new URL(req.url).pathname)) await cache!.delete(req);
  } catch {
    /* no Cache Storage here */
  }
}

const API_CACHE = 'api-cache';
/** Conversations and their messages, the chat lists (they quote the last message), chats with Claude. */
const CHAT_ANSWERS = /\/api\/(conversations\/|messages\/|me\/chats|me\/chat-inbox|claude\/|coach\/|relationships\/[^/]+(\/(conversations|claude-threads).*)?$)/;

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
  } catch (e) {
    if (isChatGone(e)) await dropStoredThread(conversationId, owner);
    /* else offline: the chat catches up when it opens */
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
  let left = MAX_CATCH_UPS;
  for (const row of rows) {
    const id = row.conversation_id;
    if (left === 0) return;
    if (!row.last_message || row.unread <= 0 || row.is_ai || catchingUp.has(id)) continue;
    catchingUp.add(id);
    try {
      const cursor = (await readStoredThread(id, owner))?.window.cursor;
      if (cursor && cursor >= row.last_message.created_at) continue;
      left--;
      await catchUpStored(id, owner);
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
  try {
    localStorage.setItem(OWNER_KEY, owner);
  } catch {
    /* storage blocked */
  }
  void letPushesIn(owner);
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
const relationshipKey = (relId: string) => `${RELATIONSHIP_PREFIX}${relId}`;

export function readStoredRelationship<T>(relId: string | undefined, owner: string | undefined): T | undefined {
  if (!relId || !owner) return undefined;
  try {
    const v = JSON.parse(localStorage.getItem(relationshipKey(relId)) ?? 'null') as { owner: string; data: T } | null;
    return v && v.owner === owner ? v.data : undefined;
  } catch {
    return undefined;
  }
}

export function forgetRelationship(relId: string): void {
  try {
    localStorage.removeItem(relationshipKey(relId));
  } catch {
    /* private mode */
  }
}

export function storeRelationship(relId: string, owner: string, data: unknown): void {
  try {
    localStorage.setItem(relationshipKey(relId), JSON.stringify({ owner, data }));
  } catch {
    /* private mode */
  }
}
