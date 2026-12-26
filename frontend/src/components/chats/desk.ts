/**
 * The desktop layout of the chats (docs/CHAT.md "Desktop"): from this width the list and the conversation are
 * side by side (components/chats/ChatsShell.tsx). `useInChatsDesk()` tells a conversation it is in it.
 */
import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import type { VoiceDictation } from '../../hooks/useVoiceDictation';

/** Keep in step with the 900px media queries of the chat's stylesheets. */
export const CHATS_DESK_QUERY = '(min-width: 900px)';

const query = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(CHATS_DESK_QUERY) : null);

export function useChatsDeskWidth(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const mq = query();
      mq?.addEventListener('change', changed);
      return () => mq?.removeEventListener('change', changed);
    },
    () => query()?.matches ?? false,
    () => false,
  );
}

export const ChatsDeskContext = createContext(false);

export function useInChatsDesk(): boolean {
  return useContext(ChatsDeskContext);
}

/**
 * At a keyboard the box is for typing, with 🎤 Say it in it: once a take is sent or thrown away the box is
 * there again (on a phone the voice row is; `defaultMode` says where each starts).
 */
export function useDeskTyping(desk: boolean, voice: Pick<VoiceDictation, 'state' | 'type'>): void {
  const { mode, phase } = voice.state;
  const before = useRef(phase);
  useEffect(() => {
    const was = before.current;
    before.current = phase;
    if (desk && mode === 'voice' && phase === 'idle' && was !== 'idle') voice.type();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desk, mode, phase]);
}
