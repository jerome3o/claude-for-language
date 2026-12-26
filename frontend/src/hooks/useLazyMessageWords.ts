/**
 * Word chips for older chat messages (docs/CHAT.md PR 3): a Chinese message
 * without `words` asks `POST /api/messages/:id/words` once the reader has
 * stopped with it on screen — once per message per session, a few at a time,
 * failures ignored (the message keeps the device's own word chips). New messages
 * get their words from the server in the background and arrive as `message_updated`.
 *
 * It looks when the scrolling rests, not with an observer per message: the browser
 * works out every observed message's place on every frame, which was a third of the
 * cost of scrolling a long chat. Answers that come close together are applied together.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { requestMessageWords } from '../api/chat';
import { needsWords } from '../services/chatLearning';
import type { ChatWord, MessageWithSender } from '../types';

const asked = new Set<string>();
const MAX_IN_FLIGHT = 3;
const REST_MS = 180;
const APPLY_MS = 120;
const MARGIN_PX = 200;

/** The rows on screen (a little beyond it): they are in order, so the first is found by halving. */
function visibleIds(root: HTMLElement): string[] {
  const rows = root.querySelectorAll<HTMLElement>('.chat-msg-row');
  const box = root.getBoundingClientRect();
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].getBoundingClientRect().bottom < box.top - MARGIN_PX) lo = mid + 1;
    else hi = mid;
  }
  const ids: string[] = [];
  for (let i = lo; i < rows.length && rows[i].getBoundingClientRect().top <= box.bottom + MARGIN_PX; i++) {
    rows[i].querySelectorAll<HTMLElement>('[data-msg-id]').forEach((el) => ids.push(el.dataset.msgId!));
  }
  return ids;
}

export function useLazyMessageWords(
  containerRef: RefObject<HTMLElement | null>,
  messages: MessageWithSender[],
  enabled: boolean,
  onWords: (messageId: string, words: ChatWord[], source: 'content' | 'transcript') => void,
): void {
  const onWordsRef = useRef(onWords);
  onWordsRef.current = onWords;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const look = useRef<() => void>(() => {});

  useEffect(() => {
    const root = containerRef.current;
    if (!enabled || !root) return;
    let alive = true;
    let inFlight = 0;
    const queue: string[] = [];
    let ready: Array<[string, ChatWord[], 'content' | 'transcript']> = [];
    let rest: number | undefined;
    let apply: number | undefined;

    const flush = () => {
      apply = undefined;
      const batch = ready;
      ready = [];
      for (const [id, words, source] of batch) onWordsRef.current(id, words, source);
    };
    const pump = () => {
      while (alive && inFlight < MAX_IN_FLIGHT && queue.length > 0) {
        const id = queue.shift()!;
        inFlight++;
        requestMessageWords(id)
          .then((res) => {
            if (!alive || !res.words?.length || !res.source) return;
            ready.push([id, res.words, res.source]);
            apply ??= window.setTimeout(flush, APPLY_MS);
          })
          .catch(() => {})
          .finally(() => {
            inFlight--;
            pump();
          });
      }
    };
    const lookNow = () => {
      const byId = new Map(messagesRef.current.map((m) => [m.id, m] as const));
      for (const id of visibleIds(root)) {
        const m = byId.get(id);
        if (!m || asked.has(id) || !needsWords(m)) continue;
        asked.add(id);
        queue.push(id);
      }
      pump();
    };
    const whenResting = () => {
      window.clearTimeout(rest);
      rest = window.setTimeout(lookNow, REST_MS);
    };
    look.current = whenResting;
    root.addEventListener('scroll', whenResting, { passive: true });
    whenResting();
    return () => {
      alive = false;
      window.clearTimeout(rest);
      window.clearTimeout(apply);
      if (ready.length) flush(); // asked for once a session: don't lose what came
      root.removeEventListener('scroll', whenResting);
      look.current = () => {};
    };
  }, [enabled, containerRef]);

  useEffect(() => {
    look.current();
  }, [messages]);
}
