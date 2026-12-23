/**
 * The part of a chat a device holds (docs/CHAT.md "Opening a chat fast"): the newest messages in
 * one unbroken run, kept on the device and caught up with what changed (`?since=`), older ones
 * fetched a page at a time (`?before=`).
 *
 * Pure rules shared by both apps: the web (hooks/useChatThread.ts, services/chatThreadStore.ts) and
 * the Lab app (core `ChatThread.kt`, parity-tested by android-lab/parity/fixtures/chat-thread.ts).
 *
 * What always holds:
 *  - `messages` has NO GAP: nothing between its oldest and its newest is missing without `cursor`
 *    saying so (everything created or changed after `cursor` comes with the next `?since=`);
 *  - a change to a message older than the oldest one held is not put in the list (that would leave
 *    a hole); it comes, up to date, when its page is fetched. Pinned ones are kept aside in `pinned`;
 *  - a newer version of a message always wins, whatever order the answers arrive in, so a slow
 *    page can't bring a deleted message back;
 *  - a quote follows its original: deleting or editing a message changes the replies that quote it.
 */

export interface ThreadMessage {
  id: string;
  sender_id: string;
  created_at: string;
  content?: string;
  updated_at?: string | null;
  client_id?: string | null;
  deleted_at?: string | null;
  pinned_at?: string | null;
  reply_to?: { id: string; content: string; deleted_at?: string | null } | null;
}

export interface ThreadWindow<T extends ThreadMessage> {
  /** Oldest first, no gaps. */
  messages: T[];
  /** Pinned messages older than the oldest one held (the pinned bar shows them too). */
  pinned: T[];
  /** Everything created or changed up to here is in; null = never loaded from the server. */
  cursor: string | null;
  /** The server has messages older than the oldest one held. */
  has_older: boolean;
}

/** An answer of `GET /api/conversations/:id/messages?limit=…` (fields an older server leaves out are optional). */
export interface ThreadPage<T extends ThreadMessage> {
  messages: T[];
  latest_timestamp?: string | null;
  has_older?: boolean;
  pinned?: T[];
  /** `?since=` with more changes than `limit`: this is the newest page instead. */
  reset?: boolean;
}

/** Messages in the first page of a chat this device has nothing of. */
export const CHAT_PAGE_SIZE = 50;
/** Messages per page while scrolling up. */
export const CHAT_OLDER_PAGE_SIZE = 100;
/** Messages per page while looking for one (search, a jump) — also the most a request may ask for. */
export const CHAT_MAX_PAGE_SIZE = 500;
/** The newest messages of a chat kept on the device. */
export const CHAT_CACHE_LIMIT = 300;
/** More changes than this since the last visit: the newest page instead of all of them. */
export const CHAT_CATCH_UP_LIMIT = 200;
/**
 * `?since=` goes back this far behind the cursor: a message is stamped a moment before it is
 * stored, so one stamped earlier can appear after a later one was already read. Merging is by id.
 */
export const CATCH_UP_OVERLAP_MS = 2 * 60 * 1000;

export function emptyThread<T extends ThreadMessage>(): ThreadWindow<T> {
  return { messages: [], pinned: [], cursor: null, has_older: false };
}

/** A message's version: its last change, else its creation (ISO strings compare as strings). */
export function messageVersion(m: ThreadMessage): string {
  return m.updated_at && m.updated_at > m.created_at ? m.updated_at : m.created_at;
}

/** Oldest first; the same instant in id order (the server's page order). */
export function compareThreadMessages(a: ThreadMessage, b: ThreadMessage): number {
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The poll cursor only moves forward. */
export function advanceCursor(current: string | null, candidate: string | null | undefined): string | null {
  if (!candidate) return current;
  if (!current || candidate > current) return candidate;
  return current;
}

function same<T>(a: T, b: T): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Merge incoming server messages into the thread by id: a newer (or equal)
 * version replaces the one held, an older one (a slow poll racing a live
 * `message_updated`) is ignored. Oldest first. Returns `prev` itself when
 * nothing changed, so a repeat costs no render and no write.
 */
export function mergeMessages<T extends ThreadMessage>(prev: readonly T[], incoming: readonly T[]): T[] {
  if (incoming.length === 0) return prev as T[];
  const index = new Map<string, number>();
  prev.forEach((m, i) => index.set(m.id, i));
  let next: T[] | null = null;
  let needsSort = false;
  for (const m of incoming) {
    if (!m || !m.id) continue;
    const i = index.get(m.id);
    if (i === undefined) {
      next = next ?? prev.slice();
      const last = next[next.length - 1];
      if (last && compareThreadMessages(last, m) > 0) needsSort = true;
      index.set(m.id, next.length);
      next.push(m);
      continue;
    }
    const held: T = (next ?? prev)[i];
    if (messageVersion(m) < messageVersion(held)) continue;
    if (same(held, m)) continue;
    next = next ?? prev.slice();
    next[i] = m;
  }
  if (!next) return prev as T[];
  if (needsSort) next.sort(compareThreadMessages);
  return next;
}

/** Replies quoting one of `originals` show it as it is now (a deleted message: no text). */
function requote<T extends ThreadMessage>(messages: T[], originals: ReadonlyMap<string, T>): T[] {
  if (originals.size === 0) return messages;
  let next: T[] | null = null;
  messages.forEach((m, i) => {
    const original = m.reply_to ? originals.get(m.reply_to.id) : undefined;
    if (!original || !m.reply_to) return;
    const deleted_at = original.deleted_at ?? null;
    const content = deleted_at ? '' : original.content ?? '';
    if (m.reply_to.content === content && (m.reply_to.deleted_at ?? null) === deleted_at) return;
    next = next ?? messages.slice();
    next[i] = { ...m, reply_to: { ...m.reply_to, content, deleted_at } };
  });
  return next ?? messages;
}

const isPinned = (m: ThreadMessage) => !!m.pinned_at && !m.deleted_at;

/** New and changed messages from anywhere (the socket, a push, `?since=`, my own edits). Returns `win` itself when nothing changed. */
export function mergeThread<T extends ThreadMessage>(win: ThreadWindow<T>, incoming: readonly T[]): ThreadWindow<T> {
  const oldest = win.messages[0];
  const held = new Map(win.messages.map((m) => [m.id, m] as const));
  const originals = new Map<string, T>();
  const inside: T[] = [];
  let pinned = win.pinned;
  for (const m of incoming) {
    if (!m || !m.id) continue;
    const seen = originals.get(m.id) ?? held.get(m.id);
    if (seen && messageVersion(m) < messageVersion(seen)) continue;
    if (!held.has(m.id) && win.has_older && oldest && compareThreadMessages(m, oldest) < 0) {
      // Older than what is held: only the pinned bar needs it.
      const p = pinned.find((x) => x.id === m.id);
      if (p && messageVersion(m) < messageVersion(p)) continue;
      if (isPinned(m) ? !p || !same(p, m) : !!p) pinned = [...pinned.filter((x) => x.id !== m.id), ...(isPinned(m) ? [m] : [])];
    } else {
      inside.push(m);
    }
    originals.set(m.id, m);
  }
  const messages = requote(mergeMessages(win.messages, inside), originals);
  if (messages !== win.messages && pinned.length > 0) {
    const ids = new Set(messages.map((m) => m.id));
    if (pinned.some((p) => ids.has(p.id))) pinned = pinned.filter((p) => !ids.has(p.id));
  }
  pinned = requote(pinned, originals);
  if (messages === win.messages && pinned === win.pinned) return win;
  return { ...win, messages, pinned };
}

/**
 * The newest page (`?limit=`): the server's truth from its oldest message on. What was held before
 * it goes (nobody knows what changed there without a cursor; it is fetched again on scrolling up);
 * what arrived while the page was on its way stays.
 */
export function applyNewestPage<T extends ThreadMessage>(win: ThreadWindow<T>, page: ThreadPage<T>): ThreadWindow<T> {
  const newest = page.messages[page.messages.length - 1];
  const inPage = new Map(page.messages.map((m) => [m.id, m] as const));
  const kept = win.messages.filter((m) => !newest || inPage.has(m.id) || compareThreadMessages(m, newest) > 0);
  const ahead = new Map<string, T>();
  for (const m of kept) {
    const p = inPage.get(m.id);
    if (!p || messageVersion(m) > messageVersion(p)) ahead.set(m.id, m);
  }
  const messages = requote(mergeMessages(kept, page.messages), ahead);
  const ids = new Set(messages.map((m) => m.id));
  let cursor = page.latest_timestamp ?? null;
  if (!cursor) for (const m of page.messages) cursor = advanceCursor(cursor, messageVersion(m));
  return {
    messages,
    pinned: (page.pinned ?? []).filter((p) => isPinned(p) && !ids.has(p.id)),
    cursor: advanceCursor(win.cursor, cursor),
    has_older: !!page.has_older,
  };
}

/** The answer to `?since=<catchUpSince(cursor)>&limit=`: what was created or changed, or (`reset`) the newest page. */
export function applyChanges<T extends ThreadMessage>(win: ThreadWindow<T>, page: ThreadPage<T>): ThreadWindow<T> {
  if (page.reset) return applyNewestPage(win, page);
  const merged = mergeThread(win, page.messages);
  const cursor = advanceCursor(win.cursor, page.latest_timestamp);
  return cursor === merged.cursor ? merged : { ...merged, cursor };
}

/** The page before message `beforeId` (`?before=`). Ignored when that is no longer the oldest one held. */
export function applyOlderPage<T extends ThreadMessage>(win: ThreadWindow<T>, page: ThreadPage<T>, beforeId: string): ThreadWindow<T> {
  const oldest = win.messages[0];
  if (!oldest || oldest.id !== beforeId) return win;
  const older = page.messages.filter((m) => compareThreadMessages(m, oldest) < 0);
  const messages = mergeMessages(older, win.messages);
  const ids = new Set(older.map((m) => m.id));
  return {
    ...win,
    messages,
    pinned: win.pinned.filter((p) => !ids.has(p.id)),
    has_older: !!page.has_older && older.length > 0,
  };
}

/** The newest `limit` messages, for the copy on the device. */
export function trimThread<T extends ThreadMessage>(win: ThreadWindow<T>, limit: number = CHAT_CACHE_LIMIT): ThreadWindow<T> {
  if (win.messages.length <= limit) return win;
  const cut = win.messages.length - limit;
  return {
    ...win,
    messages: win.messages.slice(cut),
    pinned: [...win.pinned, ...win.messages.slice(0, cut).filter(isPinned)],
    has_older: true,
  };
}

/** Every pinned message, newest pin first (the pinned bar shows the first). */
export function pinnedInThread<T extends ThreadMessage>(win: Pick<ThreadWindow<T>, 'messages' | 'pinned'>): T[] {
  const all = [...win.pinned, ...win.messages.filter(isPinned)];
  return all.sort((a, b) => ((a.pinned_at ?? '') < (b.pinned_at ?? '') ? 1 : (a.pinned_at ?? '') > (b.pinned_at ?? '') ? -1 : 0));
}

/** `?since=` for a cursor: a little behind it (CATCH_UP_OVERLAP_MS). */
export function catchUpSince(cursor: string): string {
  const ms = Date.parse(cursor);
  return Number.isFinite(ms) ? new Date(ms - CATCH_UP_OVERLAP_MS).toISOString() : cursor;
}

/**
 * The first unread message may be older than what is held: the "New messages" divider can't be
 * placed until the messages back to `marker` (my read marker before this visit) are here.
 *
 * No marker = this chat was never opened: everything in it is new, so there is NO divider and nothing
 * to fetch for one; the chat opens at its newest message (`firstUnreadId` in both apps, and the
 * server's first page, agree).
 */
export function dividerNeedsOlder(win: Pick<ThreadWindow<ThreadMessage>, 'messages' | 'has_older'>, marker: string | null | undefined): boolean {
  const oldest = win.messages[0];
  return !!marker && win.has_older && !!oldest && oldest.created_at > marker;
}

/** How many older messages to fetch quietly after a chat opened, so CHAT_CACHE_LIMIT of them read offline. */
export function backfillCount(win: Pick<ThreadWindow<ThreadMessage>, 'messages' | 'has_older'>, limit: number = CHAT_CACHE_LIMIT): number {
  return win.has_older ? Math.max(0, limit - win.messages.length) : 0;
}
