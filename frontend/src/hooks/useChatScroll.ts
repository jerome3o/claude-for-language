/**
 * Scrolling in an open chat (docs/CHAT.md PR 2 "Unread"):
 *  - on open: to the "New messages" divider when there is one, else the bottom (this device's copy
 *    shows first: if the server then puts the divider elsewhere, go there unless the reader has moved);
 *  - near the top: `onNearTop` fetches older messages; they go on top and what is read stays in place;
 *  - new messages: follow them when at the bottom (or when I sent it), else count
 *    them for the "↓ N new" pill;
 *  - `jumpTo(id)`: centre a message and flash it (pins, search).
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { countNewFromOthers } from '../services/chatThread';

const BOTTOM_SLACK_PX = 80;
/** This close to the top (about two screens), the older page is asked for. */
const NEAR_TOP_PX = 1600;

interface Msg {
  id: string;
  sender_id: string;
  created_at: string;
}

/** The divider near the top of the view, else the bottom. No animation. */
function placeAtOpen(el: HTMLElement, dividerId: string | null) {
  const divider = dividerId ? el.querySelector<HTMLElement>('[data-unread-divider]') : null;
  el.scrollTop = divider ? Math.max(0, divider.offsetTop - el.offsetTop - 12) : el.scrollHeight;
}

export function useChatScroll({
  messages,
  myId,
  ready,
  dividerId,
  resetKey,
  followKey,
  onNearTop,
}: {
  messages: readonly Msg[];
  myId: string;
  /** The first load is in (the divider is known). */
  ready: boolean;
  dividerId: string | null;
  /** Changes per conversation. */
  resetKey: string | undefined;
  /** Something else at the bottom grew (the typing row): follow it when at the bottom. */
  followKey?: unknown;
  /** The reader is close to the first message (more can be fetched). */
  onNearTop?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  const [seenUpTo, setSeenUpTo] = useState<string | null>(null);
  const initialDone = useRef(false);
  const lastId = useRef<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const newest = messages.length ? messages[messages.length - 1] : null;
  const oldestId = messages.length ? messages[0].id : null;
  /** Where the first placement (divider / bottom) left the list. */
  const placed = useRef<{ dividerId: string | null; top: number } | null>(null);
  /** The list as last laid out, to keep the reader's place when older messages go on top. */
  const laidOut = useRef<{ oldestId: string | null; height: number; top: number }>({ oldestId: null, height: 0, top: 0 });
  const nearTop = useRef(onNearTop);
  nearTop.current = onNearTop;

  useLayoutEffect(() => {
    initialDone.current = false;
    lastId.current = null;
    placed.current = null;
    laidOut.current = { oldestId: null, height: 0, top: 0 };
    atBottomRef.current = true;
    setAtBottom(true);
    setSeenUpTo(null);
  }, [resetKey]);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = containerRef.current;
    if (!el) return;
    if (smooth && typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    else el.scrollTop = el.scrollHeight;
  }, []);

  const onScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    laidOut.current.top = el.scrollTop;
    if (initialDone.current && el.scrollTop < NEAR_TOP_PX) nearTop.current?.();
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_SLACK_PX;
    if (bottom !== atBottomRef.current) {
      atBottomRef.current = bottom;
      setAtBottom(bottom);
    }
  }, []);

  // First paint of a conversation: divider or bottom, no animation.
  useLayoutEffect(() => {
    if (!ready || initialDone.current || messages.length === 0) return;
    const el = containerRef.current;
    if (!el) return;
    initialDone.current = true;
    lastId.current = newest?.id ?? null;
    placeAtOpen(el, dividerId);
    placed.current = { dividerId, top: el.scrollTop };
    onScroll();
  }, [ready, messages.length, dividerId, newest, onScroll]);

  // The server's answer puts the divider somewhere else than this device's copy did: go there, unless
  // the reader has moved. (Before the "new messages" effect below, which would go to the bottom.)
  useLayoutEffect(() => {
    const el = containerRef.current;
    const p = placed.current;
    if (!el || !p || p.dividerId === dividerId) return;
    p.dividerId = dividerId;
    if (Math.abs(laidOut.current.top - p.top) > 4) return;
    lastId.current = newest?.id ?? null;
    placeAtOpen(el, dividerId);
    p.top = el.scrollTop;
    onScroll();
  }, [dividerId, newest, onScroll]);

  // Older messages went on top: the same message stays under the reader's eyes.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const before = laidOut.current;
    if (initialDone.current && before.oldestId && oldestId !== before.oldestId && el.scrollHeight > before.height) {
      const top = before.top + (el.scrollHeight - before.height);
      if (placed.current && Math.abs(before.top - placed.current.top) <= 4) placed.current.top = top;
      el.scrollTop = top;
      before.top = top;
    }
    before.oldestId = oldestId;
    before.height = el.scrollHeight;
  });

  // New messages after that.
  useLayoutEffect(() => {
    if (!initialDone.current || !newest) return;
    if (newest.id === lastId.current) return;
    lastId.current = newest.id;
    if (atBottomRef.current || newest.sender_id === myId) scrollToBottom(true);
  }, [newest, myId, scrollToBottom]);

  useLayoutEffect(() => {
    if (initialDone.current && atBottomRef.current) scrollToBottom(true);
  }, [followKey, scrollToBottom]);

  // While at the bottom everything is seen.
  useEffect(() => {
    if (atBottom && newest) setSeenUpTo((prev) => (!prev || newest.created_at > prev ? newest.created_at : prev));
  }, [atBottom, newest]);

  const pillCount = atBottom ? 0 : countNewFromOthers(messages, myId, seenUpTo);

  const jumpTo = useCallback((id: string) => {
    const el = containerRef.current?.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(id)}"]`);
    if (!el) return false;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlashId(id);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashId(null), 1800);
    return true;
  }, []);

  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  return { containerRef, onScroll, atBottom, pillCount, scrollToBottom, jumpTo, flashId };
}
