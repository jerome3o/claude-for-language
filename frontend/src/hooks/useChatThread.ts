/**
 * One open chat thread (docs/CHAT.md PR 2): the server's messages merged by id
 * from every source (this device's copy, `?since=` catch-ups, the live socket, my own sends
 * and edits), my outbox's pending bubbles, the read state, and the other
 * person's typing indicator.
 *
 * Opening (docs/CHAT.md "Opening a chat fast"): what this device keeps of the chat shows at once
 * (services/chatThreadStore.ts), then only what changed since is asked for; with nothing kept, one
 * bounded page. Older messages come a page at a time (`loadOlder`), or all of them for a search or a
 * jump (`loadOlderUntil`). The rules are shared/chats/thread.ts.
 *
 * Polling: every 3 s while the live socket is down, a 30 s safety poll while it
 * is up, and once after every (re)connect.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getMessagesPage } from '../api/client';
import type { ChatReadState } from '../api/client';
import type { ChatAttachment, MessageWithSender } from '../types';
import { advanceCursor, deliveredClientIds, TYPING_SHOW_MS } from '../services/chatThread';
import {
  applyChanges,
  applyNewestPage,
  applyOlderPage,
  backfillCount,
  CHAT_MAX_PAGE_SIZE,
  CHAT_OLDER_PAGE_SIZE,
  dividerNeedsOlder,
  emptyThread,
  mergeThread,
  pinnedInThread,
} from '@shared/chats/thread';
import {
  applyOlderToStored,
  applyToStored,
  dropStoredThread,
  fetchThread,
  isChatGone,
  mergeIntoStored,
  patchStored,
  readStoredThread,
  type ChatWindow,
  type StoredThread,
} from '../services/chatThreadStore';
import { chatLive, type ChatLiveStatus } from '../services/chatLive';
import {
  enqueueOutbox,
  flushOutbox,
  listOutbox,
  onOutboxDelivered,
  startOutbox,
  subscribeOutbox,
  retryOutbox,
  discardOutbox,
  type OutboxEntry,
} from '../services/chatOutbox';
import { forgetChatMedia, primeChatMedia } from '../services/chatMedia';
import type { ChatAlbumRef } from '../api/chat';

export const POLL_SOCKET_DOWN_MS = 3000;
export const POLL_SOCKET_UP_MS = 30_000;
/** This device's copy of a chat is waited for this long before the server is asked without it. */
export const STORED_READ_MAX_MS = 1000;

/** A message as the chat renders it: a server message, or a pending send from the outbox. */
export type ChatMessage = MessageWithSender & {
  outbox?: { client_id: string; status: OutboxEntry['status']; error?: string | null; blob?: Blob | null };
};

interface Me {
  id: string;
  name: string | null;
  picture_url: string | null;
}

/** "📷 Photo" / "🎤 Voice message" / "📄 <name>" / "🎬 Video" — reply previews and the menu. */
export function attachmentLabel(att: ChatAttachment | null | undefined): string {
  if (!att) return '';
  if (att.kind === 'image') return '📷 Photo';
  if (att.kind === 'voice') return '🎤 Voice message';
  if (att.kind === 'file') return `📄 ${att.name}`;
  return '🎬 Video';
}

function outboxBubble(entry: OutboxEntry, me: Me): ChatMessage {
  let attachment: ChatAttachment | null = null;
  if (entry.kind === 'image') {
    attachment = { kind: 'image', width: entry.width || 0, height: entry.height || 0, bytes: entry.blob?.size || 0, mime: entry.mime || 'image/jpeg' };
  } else if (entry.kind === 'file') {
    attachment = { kind: 'file', name: entry.name || 'file', bytes: entry.blob?.size || 0, mime: entry.mime || 'application/octet-stream' };
  } else if (entry.kind === 'video') {
    attachment = { kind: 'video', bytes: entry.blob?.size || 0, mime: entry.mime || 'video/mp4', duration_ms: entry.duration_ms, width: entry.width, height: entry.height };
  } else if (entry.kind === 'voice') {
    attachment = {
      kind: 'voice',
      duration_ms: entry.duration_ms || 0,
      bytes: entry.blob?.size || 0,
      mime: entry.mime || 'audio/webm',
      transcript_status: 'pending',
    };
  }
  return {
    id: `outbox:${entry.client_id}`,
    conversation_id: entry.conversation_id,
    sender_id: me.id,
    content: entry.content,
    created_at: entry.created_at,
    check_status: null,
    check_feedback: null,
    recording_url: null,
    reply_to_message_id: entry.reply_to_message_id ?? null,
    translation: null,
    segmentation: null,
    client_id: entry.client_id,
    album_id: entry.album?.id ?? null,
    album_index: entry.album?.index ?? null,
    attachment,
    media_url: null,
    sender: { id: me.id, name: me.name, picture_url: me.picture_url },
    reply_to:
      entry.reply_to_message_id && entry.reply_preview
        ? {
            id: entry.reply_to_message_id,
            content: entry.reply_preview.content,
            sender: { id: '', name: entry.reply_preview.sender_name, picture_url: null },
          }
        : null,
    outbox: { client_id: entry.client_id, status: entry.status, error: entry.error, blob: entry.blob },
  };
}

export interface ChatThread {
  isLoading: boolean;
  error: unknown;
  /** Server messages (oldest first) followed by my pending sends. */
  messages: ChatMessage[];
  /** Server messages only. */
  serverMessages: MessageWithSender[];
  readState: ChatReadState;
  /**
   * My read marker as it was when the chat opened (the "New messages" divider): the one this device
   * last heard until the server answers (`openedAt`), then the server's.
   */
  readMarkerAtOpen: string | null;
  /** Set once the server's first answer of this visit is in. */
  openedAt: number | null;
  /** Every pinned message, newest pin first — also ones older than what is loaded. */
  pinned: MessageWithSender[];
  /** The server has messages older than the first one here. */
  hasOlder: boolean;
  loadingOlder: boolean;
  /** Scrolling up: the page before the first message here. */
  loadOlder: () => void;
  /** Fetches older messages until `done` says so or there are no more. True when `done` did. */
  loadOlderUntil: (done: (messages: MessageWithSender[]) => boolean) => Promise<boolean>;
  /** This id is not a chat (any more): it was merged into `mergedInto`, or lives in a Claude thread. */
  mergedInto: string | null;
  movedToClaude: boolean;
  /** How the open went, for `chat.open` (ms since the hook mounted on this chat). */
  timing: OpenTiming;
  otherTyping: boolean;
  liveStatus: ChatLiveStatus;
  sendText: (content: string, replyTo?: MessageWithSender | null) => Promise<void>;
  sendMedia: (input: {
    kind: 'image' | 'voice' | 'file' | 'video';
    blob: Blob;
    caption?: string;
    name?: string;
    width?: number;
    height?: number;
    duration_ms?: number;
    replyTo?: MessageWithSender | null;
    /** A photo of an album (photos picked together, docs/CHAT.md "Photo albums"). */
    album?: ChatAlbumRef | null;
  }) => Promise<void>;
  retry: (clientId: string) => void;
  discard: (clientId: string) => void;
  /** Merge a message the server answered with (edit / delete / pin results, the AI's reply). */
  applyMessage: (message: MessageWithSender) => void;
  /** A message as this page thinks it is now: on screen only, never in this device's copy — that holds what the server said. */
  showMessage: (message: MessageWithSender) => void;
  /** A message's word chips, asked for on their own. */
  applyWords: (messageId: string, words: NonNullable<MessageWithSender['words']>, source: MessageWithSender['words_source']) => void;
  pollNow: () => Promise<void>;
  /**
   * What is on screen is all there is, as far as the server's last answer goes. False from opening until
   * the first answer, and again when one couldn't be had: messages may be missing, in the middle too (a
   * push carried the last one, not the ones before it).
   */
  upToDate: boolean;
  /** The server says this chat isn't there for me (any more): nothing of it is shown or kept. */
  gone: boolean;
  /** Tell the other person I'm typing (throttling is the caller's). */
  sendTyping: () => void;
}

export interface OpenTiming {
  /** The first messages were handed to the screen. */
  first_ms?: number;
  /** Caught up with the server. */
  ready_ms?: number;
  /** The first messages came from this device. */
  cached: boolean;
  load?: 'changes' | 'page' | 'reset' | 'failed';
  /** `performance.now()` when the chat was opened. */
  started_at: number;
}

export function useChatThread(
  convId: string | undefined,
  me: Me | null,
  opts: { enabled?: boolean; onDelivered?: (message: MessageWithSender) => void } = {},
): ChatThread {
  const enabled = !!convId && !!me && opts.enabled !== false;
  const onDeliveredRef = useRef(opts.onDelivered);
  onDeliveredRef.current = opts.onDelivered;
  const [win, setWinState] = useState<ChatWindow>(emptyThread);
  /** The thread as of now (state is a render behind); always written through `setWin`. */
  const winRef = useRef(win);
  const [outbox, setOutbox] = useState<OutboxEntry[]>([]);
  const [readState, setReadState] = useState<ChatReadState>({ me: null, other: null });
  const [readMarkerAtOpen, setReadMarkerAtOpen] = useState<string | null>(null);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const openedRef = useRef(false);
  const [error, setError] = useState<unknown>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [upToDate, setUpToDate] = useState(false);
  const [gone, setGoneState] = useState(false);
  const goneRef = useRef(false);
  const setGone = useCallback((v: boolean) => {
    goneRef.current = v;
    setGoneState(v);
  }, []);
  const [mergedInto, setMergedInto] = useState<string | null>(null);
  const [movedToClaude, setMovedToClaude] = useState(false);
  const [typingUntil, setTypingUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [liveStatus, setLiveStatus] = useState<ChatLiveStatus>(chatLive.getStatus());
  const convRef = useRef(convId);
  convRef.current = convId;
  const meId = me?.id ?? '';
  const timing = useRef<OpenTiming>({ cached: false, started_at: performance.now() });
  const syncing = useRef<{ again: boolean } | null>(null);
  /** This device's copy has been looked at: only then is it known what to ask the server for. */
  const restored = useRef(false);
  const olderChain = useRef<Promise<unknown>>(Promise.resolve());
  /** A page asked for by scrolling up is on its way. */
  const scrolling = useRef(false);

  const setWin = useCallback((f: (w: ChatWindow) => ChatWindow) => {
    const next = f(winRef.current);
    if (next === winRef.current) return;
    winRef.current = next;
    if (timing.current.first_ms === undefined && next.messages.length > 0) timing.current.first_ms = Math.round(performance.now() - timing.current.started_at);
    setWinState(next);
  }, []);

  // Reset per conversation.
  useEffect(() => {
    winRef.current = emptyThread();
    setWinState(winRef.current);
    setOutbox([]);
    setReadState({ me: null, other: null });
    setReadMarkerAtOpen(null);
    setOpenedAt(null);
    setError(null);
    setUpToDate(false);
    setGone(false);
    setMergedInto(null);
    setMovedToClaude(false);
    setLoadingOlder(false);
    setTypingUntil(0);
    openedRef.current = false;
    syncing.current = null;
    restored.current = false;
    olderChain.current = Promise.resolve();
    timing.current = { cached: false, started_at: performance.now() };
  }, [convId, setGone]);

  /** Messages from the socket, my sends and edits. They never move the cursor: what came before them may be missing. */
  const mergeIn = useCallback(
    (incoming: MessageWithSender[], keep = true) => {
      const id = convRef.current;
      const mine = incoming.filter((m) => m.conversation_id === id || !m.conversation_id);
      if (!id || mine.length === 0) return;
      setWin((w) => mergeThread(w, mine));
      if (meId && keep) void mergeIntoStored(id, meId, mine);
    },
    [meId, setWin],
  );

  const applyWords = useCallback<ChatThread['applyWords']>(
    (messageId, words, words_source) => {
      const id = convRef.current;
      setWin((w) => ({ ...w, messages: w.messages.map((m) => (m.id === messageId ? { ...m, words, words_source } : m)) }));
      if (id && meId) void patchStored(id, meId, messageId, { words, words_source });
    },
    [meId, setWin],
  );

  const mergeReadState = useCallback((rs: ChatReadState | undefined) => {
    if (!rs) return;
    setReadState((prev) => ({
      me: advanceCursor(prev.me, rs.me),
      other: advanceCursor(prev.other, rs.other),
    }));
  }, []);

  /** One older page on top. Pages are fetched one after another; false when there is none or it failed. */
  const fetchOlder = useCallback(
    (limit: number, quiet = false): Promise<boolean> => {
      const id = convRef.current;
      const run = async (): Promise<boolean> => {
        const first = winRef.current.messages[0];
        if (!id || convRef.current !== id || !first || !winRef.current.has_older) return false;
        try {
          const page = await getMessagesPage(id, { limit, before: first });
          if (convRef.current !== id) return false;
          setWin((w) => applyOlderPage(w, page, first.id));
          if (meId) void applyOlderToStored(id, meId, page, first.id);
          return true;
        } catch {
          return false; // offline or a hiccup — scrolling up asks again
        }
      };
      const next = olderChain.current.then(run, run);
      olderChain.current = next;
      if (quiet) return next;
      // Said at once: it may first have to wait for the quiet fill.
      setLoadingOlder(true);
      return next.finally(() => {
        if (convRef.current === id && olderChain.current === next) setLoadingOlder(false);
      });
    },
    [meId, setWin],
  );

  const syncOnce = useCallback(
    async (id: string) => {
      const asked = winRef.current.cursor;
      const page = await fetchThread(id, asked);
      if (convRef.current !== id) return;
      if (page.is_ai) return setMovedToClaude(true);
      const answered = page.conversation_id ?? page.messages[0]?.conversation_id;
      if (answered && answered !== id) return setMergedInto(answered);
      setWin((w) => (asked ? applyChanges(w, page) : applyNewestPage(w, page)));
      if (meId) void applyToStored(id, meId, page, asked);
      setError(null);
      setGone(false);
      setUpToDate(true);
      mergeReadState(page.read_state);
      if (openedRef.current) return;
      openedRef.current = true;
      timing.current.ready_ms = Math.round(performance.now() - timing.current.started_at);
      timing.current.load = page.reset ? 'reset' : asked ? 'changes' : 'page';
      const marker = page.read_state?.me ?? null;
      // More unread than the page holds: the divider's place is further up.
      while (convRef.current === id && dividerNeedsOlder(winRef.current, marker)) if (!(await fetchOlder(CHAT_MAX_PAGE_SIZE))) break;
      if (convRef.current !== id) return;
      setReadMarkerAtOpen(marker);
      setOpenedAt(Date.now());
      // Quietly, so as much as this device keeps reads offline.
      const more = backfillCount(winRef.current);
      if (more > 0) void fetchOlder(more, true);
    },
    [meId, setWin, setGone, mergeReadState, fetchOlder],
  );

  /** Asks the server for what is new — one request at a time; asked meanwhile = once more after it. */
  const pollNow = useCallback(async () => {
    const id = convRef.current;
    if (!id || !restored.current) return;
    if (syncing.current) {
      // The answer on its way may have been written before what this is about.
      syncing.current.again = true;
      return;
    }
    const mine = { again: false };
    syncing.current = mine;
    try {
      do {
        mine.again = false;
        await syncOnce(id);
      } while (mine.again && convRef.current === id);
    } catch (e) {
      if (convRef.current !== id) return;
      setUpToDate(false);
      if (isChatGone(e)) {
        // Not mine to read any more: not on this device either.
        setWin(emptyThread);
        setGone(true);
        if (meId) void dropStoredThread(id, meId);
      }
      // Else offline or a hiccup: what is on the device stays, the next poll tries again.
      if (!openedRef.current) {
        timing.current.load = 'failed';
        setError(e ?? new Error('Failed to load'));
      }
    } finally {
      if (syncing.current === mine) syncing.current = null;
    }
  }, [syncOnce, meId, setWin, setGone]);

  // Opening: this device's copy first, then what changed.
  useEffect(() => {
    if (!enabled || !convId) return;
    let alive = true;
    const show = (stored: StoredThread | null) => {
      // (Later than STORED_READ_MAX_MS is still in time, until the server has answered.)
      if (!alive || openedRef.current || goneRef.current || !stored || stored.window.messages.length === 0) return;
      setWin((w) => mergeThread(stored.window, w.messages));
      timing.current.cached = true;
      setReadMarkerAtOpen((prev) => prev ?? stored.read_me);
      mergeReadState({ me: stored.read_me, other: stored.read_other });
    };
    // Whatever becomes of this device's copy — slow storage, a damaged record — the server is asked.
    const ask = () => {
      clearTimeout(slow);
      if (!alive || restored.current) return;
      restored.current = true;
      void pollNow();
    };
    const slow = setTimeout(ask, STORED_READ_MAX_MS);
    void readStoredThread(convId, meId).then(show).catch(() => undefined).then(ask);
    return () => {
      alive = false;
      clearTimeout(slow);
    };
  }, [enabled, convId, meId, mergeReadState, setWin, pollNow]);

  // The live socket.
  useEffect(() => {
    if (!enabled) return;
    const release = chatLive.acquire();
    setLiveStatus(chatLive.getStatus());
    const offStatus = chatLive.onStatus((s) => {
      setLiveStatus(s);
      if (s === 'open') void pollNow(); // catch up on whatever happened while it was down
    });
    const offEvent = chatLive.onEvent((e) => {
      const id = convRef.current;
      if (!id) return;
      if ((e.type === 'message' || e.type === 'message_updated') && e.message.conversation_id === id) {
        mergeIn([e.message]);
        if (e.message.deleted_at) void forgetChatMedia(e.message.id);
        if (e.type === 'message' && e.message.sender_id !== meId) setTypingUntil(0);
      } else if (e.type === 'read' && e.conversation_id === id) {
        if (e.user_id === meId) mergeReadState({ me: e.last_read_at, other: null });
        else mergeReadState({ me: null, other: e.last_read_at });
      } else if (e.type === 'typing' && e.conversation_id === id && e.user_id !== meId) {
        setTypingUntil(Date.now() + TYPING_SHOW_MS);
      }
    });
    return () => {
      offStatus();
      offEvent();
      release();
    };
  }, [enabled, meId, mergeIn, mergeReadState, pollNow]);

  // Polling: fast while the socket is down, a slow safety net while it is up.
  const answered = openedAt !== null || !!error;
  useEffect(() => {
    if (!enabled || !answered) return;
    const every = liveStatus === 'open' && upToDate ? POLL_SOCKET_UP_MS : POLL_SOCKET_DOWN_MS;
    const t = setInterval(() => void pollNow(), every);
    return () => clearInterval(t);
  }, [enabled, answered, liveStatus, upToDate, pollNow]);

  // A push for this chat (the service worker tells every tab): fetch at once.
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data?.type === 'push' ? event.data.data : null;
      if (data?.type === 'chat_message' && data.conversation_id === convRef.current) void pollNow();
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [enabled, pollNow]);

  // The outbox: load this chat's pending sends, follow changes, flush on open.
  useEffect(() => {
    if (!enabled || !convId) return;
    let alive = true;
    const load = () =>
      listOutbox(convId).then((rows) => {
        if (alive) setOutbox(rows);
      });
    startOutbox();
    void load();
    const off = subscribeOutbox(() => void load());
    const offDelivered = onOutboxDelivered((message, entry) => {
      if (entry.conversation_id !== convRef.current) return;
      if (entry.blob && entry.kind !== 'text') void primeChatMedia(message.id, entry.blob);
      mergeIn([message]);
      onDeliveredRef.current?.(message);
    });
    void flushOutbox({ conversationId: convId, force: true });
    return () => {
      alive = false;
      off();
      offDelivered();
    };
  }, [enabled, convId, mergeIn]);

  // The typing indicator expires by itself.
  useEffect(() => {
    if (typingUntil <= Date.now()) return;
    const t = setTimeout(() => setNow(Date.now()), typingUntil - Date.now() + 20);
    return () => clearTimeout(t);
  }, [typingUntil]);

  const replyPreview = (m: MessageWithSender | null | undefined) =>
    m ? { content: m.content || attachmentLabel(m.attachment), sender_name: m.sender.name } : null;

  const sendText = useCallback(
    async (content: string, replyTo?: MessageWithSender | null) => {
      if (!convId) return;
      await enqueueOutbox({
        conversation_id: convId,
        kind: 'text',
        content,
        reply_to_message_id: replyTo?.id ?? null,
        reply_preview: replyPreview(replyTo),
      });
    },
    [convId],
  );

  const sendMedia = useCallback<ChatThread['sendMedia']>(
    async (input) => {
      if (!convId) return;
      await enqueueOutbox({
        conversation_id: convId,
        kind: input.kind,
        content: input.caption?.trim() || '',
        blob: input.blob,
        mime: input.blob.type,
        width: input.width ?? null,
        height: input.height ?? null,
        duration_ms: input.duration_ms ?? null,
        name: input.name ?? null,
        album: input.album ?? null,
        reply_to_message_id: input.replyTo?.id ?? null,
        reply_preview: replyPreview(input.replyTo),
      });
    },
    [convId],
  );

  const serverMessages = win.messages;
  const messages = useMemo<ChatMessage[]>(() => {
    if (!me) return serverMessages;
    const delivered = deliveredClientIds(serverMessages, me.id);
    const pending = outbox.filter((e) => !delivered.has(e.client_id)).map((e) => outboxBubble(e, me));
    return pending.length ? [...serverMessages, ...pending] : serverMessages;
  }, [serverMessages, outbox, me]);
  const pinned = useMemo(() => pinnedInThread(win), [win]);

  const loadOlder = useCallback(() => {
    // Called on every scroll near the top: one page at a time.
    if (scrolling.current || !openedRef.current || !winRef.current.has_older) return;
    scrolling.current = true;
    void fetchOlder(CHAT_OLDER_PAGE_SIZE).finally(() => {
      scrolling.current = false;
    });
  }, [fetchOlder]);
  const loadOlderUntil = useCallback<ChatThread['loadOlderUntil']>(
    async (done) => {
      while (!done(winRef.current.messages)) if (!(await fetchOlder(CHAT_MAX_PAGE_SIZE))) return done(winRef.current.messages);
      return true;
    },
    [fetchOlder],
  );

  const sendTyping = useCallback(() => {
    if (convRef.current) chatLive.send({ type: 'typing', conversation_id: convRef.current });
  }, []);

  return {
    isLoading: enabled && openedAt === null && !error && messages.length === 0,
    error,
    messages,
    serverMessages,
    readState,
    readMarkerAtOpen,
    openedAt,
    pinned,
    hasOlder: win.has_older,
    loadingOlder,
    loadOlder,
    loadOlderUntil,
    mergedInto,
    movedToClaude,
    timing: timing.current,
    otherTyping: typingUntil > now && typingUntil > Date.now(),
    liveStatus,
    sendText,
    sendMedia,
    retry: (clientId) => void retryOutbox(clientId),
    discard: (clientId) => void discardOutbox(clientId),
    applyMessage: (m) => mergeIn([m]),
    showMessage: (m) => mergeIn([m], false),
    applyWords,
    upToDate,
    gone,
    pollNow,
    sendTyping,
  };
}
