/**
 * Chat notifications on the web (docs/CHAT.md §3, §5):
 *  - the service worker (public/push-sw.js) shows a `chat_message` push unless a
 *    focused, visible tab is already on that chat — `chatOpenInFront` is the rule,
 *    mirrored in the SW as `pushChatOpenInFront` (push-sw.test.ts runs both);
 *  - an open chat closes its conversation's notifications (`closeChatNotifications`)
 *    and moves the read marker (`POST /api/conversations/:id/read`, `useChatReadMarker`).
 */

import { useEffect, useRef } from 'react';
import { markConversationRead } from '../api/client';
import { noteStoredRead } from './chatThreadStore';

export interface WindowClientInfo {
  url: string;
  focused?: boolean;
  visibilityState?: string;
}

/** The path of a URL (absolute or app-relative), trailing slashes dropped; null when unparseable. */
export function chatPathOf(url: string): string | null {
  try {
    return new URL(url, 'https://app.invalid').pathname.replace(/\/+$/, '') || '/';
  } catch {
    return null;
  }
}

/** True when a focused, visible window is on the chat this push links to — then no notification. */
export function chatOpenInFront(data: { url?: string | null } | null | undefined, clients: WindowClientInfo[]): boolean {
  const target = data?.url ? chatPathOf(data.url) : null;
  if (!target) return false;
  return clients.some((c) => !!c.focused && c.visibilityState === 'visible' && chatPathOf(c.url) === target);
}

let notificationTap: { path: string; at: number } | null = null;

/** A chat notification was tapped (`at` = `performance.now()`; 0 = the tap started the app). For `chat.open`'s timings. */
export function noteNotificationTap(url: string, at: number): void {
  const path = chatPathOf(url);
  if (path) notificationTap = { path, at };
}

/** The tap that opened this chat, once. */
export function takeNotificationTap(conversationId: string | undefined): { at: number } | null {
  const t = notificationTap;
  if (!t || !conversationId || !t.path.endsWith(`/chat/${conversationId}`)) return null;
  notificationTap = null;
  return performance.now() - t.at < 60_000 ? { at: t.at } : null;
}

export const chatNotificationTag = (conversationId: string) => `chat-${conversationId}`;

/** Close the notifications this browser shows for one conversation (best effort). */
export async function closeChatNotifications(conversationId: string): Promise<number> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return 0;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || typeof reg.getNotifications !== 'function') return 0;
    const list = await reg.getNotifications({ tag: chatNotificationTag(conversationId) });
    list.forEach((n) => n.close());
    return list.length;
  } catch {
    return 0;
  }
}

/** The newest `created_at` among messages (ISO strings compare as strings), or null. */
export function newestCreatedAt(messages: ReadonlyArray<{ created_at: string }>): string | null {
  let newest: string | null = null;
  for (const m of messages) if (m.created_at && (newest === null || m.created_at > newest)) newest = m.created_at;
  return newest;
}

/** Only move the marker forward: send when there is something newer than what was last sent. */
export function shouldSendRead(newest: string | null, lastSent: string | null): boolean {
  return !!newest && (lastSent === null || newest > lastSent);
}

/**
 * What to send when the chat closes (docs/CHAT.md §2 "opening a chat reads it"): the newest
 * message not sent yet — or, when nothing was sent this visit (closed before the messages
 * loaded or within the debounce), "everything" (`{}` = no up_to: the server reads up to its
 * newest message, system rows included). null = nothing left to send.
 */
export function readToSendOnLeave(newest: string | null, lastSent: string | null): { upTo?: string } | null {
  if (newest) return shouldSendRead(newest, lastSent) ? { upTo: newest } : null;
  return lastSent === null ? {} : null;
}

const READ_DEBOUNCE_MS = 800;

function tabVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}

/**
 * While a chat is open and the tab is visible: close its notifications and mark
 * it read up to the newest message (debounced; failures and offline ignored — the
 * next change or the tab becoming visible tries again).
 */
export function useChatReadMarker(conversationId: string | undefined, newest: string | null, enabled = true): void {
  const lastSent = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ conversationId, newest, enabled });
  latest.current = { conversationId, newest, enabled };

  /** The chat as the effects last saw it — still the one being left when its cleanups run. */
  const visit = useRef({ conversationId, newest, enabled });

  useEffect(() => {
    lastSent.current = null;
  }, [conversationId]);

  useEffect(() => {
    visit.current = { conversationId, newest, enabled };
    const flush = () => {
      const { conversationId: id, newest: upTo, enabled: on } = latest.current;
      if (!id || !on || !tabVisible()) return;
      void closeChatNotifications(id);
      if (!shouldSendRead(upTo, lastSent.current)) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const sent = upTo!;
      lastSent.current = sent;
      markConversationRead(id, sent).then(
        () => void noteStoredRead(id, { me: sent }), // the next open places the divider by it
        () => {
          if (lastSent.current === sent) lastSent.current = null; // retry on the next change / visibility
        },
      );
    };
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, READ_DEBOUNCE_MS);
    };
    schedule();
    const onVisible = () => {
      if (tabVisible()) schedule();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [conversationId, newest, enabled]);

  // Leaving the chat (another chat, or the page closes): send what the debounce still held, so a
  // glance shorter than the debounce or the first load still reads the chat (Jerome, Oct 2026:
  // the Chats badge stayed at 1 on a chat whose newest message was a system row he only glanced at).
  // The send waits one tick and is dropped when the same chat mounts again at once: React's
  // StrictMode (dev) unmounts and remounts every effect on mount, which sent a premature "read
  // everything" before the messages had even loaded — the chat is still open, nothing was left.
  const pendingLeave = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => {
    if (pendingLeave.current && pendingLeave.current.id === conversationId) {
      clearTimeout(pendingLeave.current.timer);
      pendingLeave.current = null;
    }
    return () => {
      const { conversationId: id, newest: upTo, enabled: on } = visit.current;
      if (!id || !on) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const send = readToSendOnLeave(upTo, lastSent.current);
      if (!send) return;
      const timer = setTimeout(() => {
        if (pendingLeave.current?.timer === timer) pendingLeave.current = null;
        markConversationRead(id, send.upTo).then(() => send.upTo && void noteStoredRead(id, { me: send.upTo }), () => {});
      }, 0);
      pendingLeave.current = { id, timer };
    };
  }, [conversationId]);
}

const NUDGE_KEY = 'chat-notify-nudge-dismissed';

export function chatNudgeDismissed(): boolean {
  try {
    return localStorage.getItem(NUDGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissChatNudge(): void {
  try {
    localStorage.setItem(NUDGE_KEY, '1');
  } catch {
    /* private mode */
  }
}
