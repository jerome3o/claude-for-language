/**
 * Scrolling in an open chat (docs/CHAT.md "Scrolling"):
 *  - on open: to the "New messages" divider when there is one, else the bottom (this device's copy
 *    shows first: if the server then puts the divider elsewhere, go there unless the reader has moved);
 *  - at the bottom it STAYS at the bottom, whatever grows — a new message, a picture or a link card that
 *    arrives, "… is typing", the keyboard, the box you type in (one ResizeObserver, before the paint);
 *  - reading above, nothing ever moves the view: new messages are counted for the "↓ N new" pill
 *    (my own send goes down);
 *  - near the top: `onNearTop` fetches older messages; they go on top and what is read stays in place;
 *  - `jumpTo(id)`: centre a message and flash it (pins, quotes, search).
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { countNewFromOthers } from '../services/chatThread';

const BOTTOM_SLACK_PX = 80;
/** This close to the top (about two screens), the older page is asked for. */
const NEAR_TOP_PX = 1600;
/** A new message slides the thread up; anything taller just appears. */
const SLIDE_MAX_PX = 320;
const SLIDE_MS = 200;

interface Msg {
  id: string;
  sender_id: string;
  created_at: string;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** The divider near the top of the view, else the bottom. No animation. */
function placeAtOpen(el: HTMLElement, dividerId: string | null) {
  const divider = dividerId ? el.querySelector<HTMLElement>('[data-unread-divider]') : null;
  if (!divider) {
    el.scrollTop = el.scrollHeight;
    return;
  }
  // (Measured on screen: rows off screen contain their layout, so offsetTop would be the row's own.)
  const place = () => {
    el.scrollTop = Math.max(0, el.scrollTop + divider.getBoundingClientRect().top - el.getBoundingClientRect().top - 12);
  };
  place();
  place(); // the rows around it have their real height now
}

export function useChatScroll({
  messages,
  myId,
  ready,
  dividerId,
  resetKey,
  onNearTop,
}: {
  messages: readonly Msg[];
  myId: string;
  /** The first load is in (the divider is known). */
  ready: boolean;
  dividerId: string | null;
  /** Changes per conversation. */
  resetKey: string | undefined;
  /** The reader is close to the first message (more can be fetched). */
  onNearTop?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** The list inside the scrolling element: its height is the thread's. */
  const contentRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  const [seenUpTo, setSeenUpTo] = useState<string | null>(null);
  const initialDone = useRef(false);
  const lastId = useRef<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Until then the thread is sliding (a transform counts as scrollable height) or on its way down. */
  const slidingUntil = useRef(0);
  const headingDownUntil = useRef(0);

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
    if (!smooth || reducedMotion() || typeof el.scrollTo !== 'function') {
      el.scrollTop = el.scrollHeight;
      return;
    }
    // From far up: straight to the last screen, then glide.
    const away = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (away > el.clientHeight * 2) el.scrollTop = el.scrollHeight - el.clientHeight * 2;
    headingDownUntil.current = performance.now() + 700;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  const onScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    laidOut.current.top = el.scrollTop;
    if (performance.now() < slidingUntil.current) return;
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
    laidOut.current.oldestId = oldestId;
    laidOut.current.height = el.scrollHeight;
    onScroll();
  }, [ready, messages.length, dividerId, newest, oldestId, onScroll]);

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
      // (The browser's own scroll anchoring may have done it; setting it again would stop a fling.)
      if (Math.abs(el.scrollTop - top) > 1) el.scrollTop = top;
      before.top = top;
    }
    before.oldestId = oldestId;
    before.height = el.scrollHeight;
  }, [oldestId]);

  // New messages after that: at the bottom the thread slides up for them.
  useLayoutEffect(() => {
    if (!initialDone.current || !newest) return;
    if (newest.id === lastId.current) return;
    lastId.current = newest.id;
    const el = containerRef.current;
    if (!el) return;
    if (!atBottomRef.current) {
      if (newest.sender_id === myId) scrollToBottom(true);
      return;
    }
    const grown = el.scrollHeight - laidOut.current.height;
    laidOut.current.height = el.scrollHeight;
    el.scrollTop = el.scrollHeight;
    const list = contentRef.current;
    if (!list || typeof list.animate !== 'function' || grown <= 0 || grown > SLIDE_MAX_PX || reducedMotion()) return;
    slidingUntil.current = performance.now() + SLIDE_MS + 20;
    list.animate([{ transform: `translateY(${grown}px)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    setTimeout(onScroll, SLIDE_MS + 40);
  }, [newest, myId, scrollToBottom, onScroll]);

  // Anything that grows or shrinks (pictures, link cards, typing, the keyboard, the composer) while at
  // the bottom: stay there. Runs after layout and before the paint, so nothing is seen to move.
  const mounted = ready && messages.length > 0;
  useEffect(() => {
    const el = containerRef.current;
    const list = contentRef.current;
    if (!el || !list || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!initialDone.current) return;
      const now = performance.now();
      if (now >= slidingUntil.current) laidOut.current.height = el.scrollHeight;
      if (atBottomRef.current) el.scrollTop = el.scrollHeight;
      else if (now < headingDownUntil.current) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    });
    ro.observe(el);
    ro.observe(list);
    return () => ro.disconnect();
  }, [resetKey, mounted]);

  // While at the bottom everything is seen.
  useEffect(() => {
    if (atBottom && newest) setSeenUpTo((prev) => (!prev || newest.created_at > prev ? newest.created_at : prev));
  }, [atBottom, newest]);

  const pillCount = atBottom ? 0 : countNewFromOthers(messages, myId, seenUpTo);

  const jumpTo = useCallback((id: string) => {
    const el = containerRef.current;
    const target = el?.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(id)}"]`);
    if (!el || !target) return false;
    const away = Math.abs(target.getBoundingClientRect().top - el.getBoundingClientRect().top);
    if (away < el.clientHeight * 1.5 && !reducedMotion()) {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else {
      // Far away: be there at once. The rows on the way have never been laid out, so settle over two frames.
      target.scrollIntoView({ block: 'center' });
      requestAnimationFrame(() => {
        target.scrollIntoView({ block: 'center' });
        requestAnimationFrame(() => target.scrollIntoView({ block: 'center' }));
      });
    }
    setFlashId(id);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashId(null), 1800);
    return true;
  }, []);

  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  return { containerRef, contentRef, onScroll, atBottom, pillCount, scrollToBottom, jumpTo, flashId };
}
