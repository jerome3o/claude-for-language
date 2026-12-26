/**
 * The keyboard in a chat's message list (docs/CHAT.md "Desktop"). The list is ONE tab stop — a chat has
 * thousands of words and buttons, and the composer comes after them. Inside it: ↑ / ↓ go from message to
 * message, ← / → from word to word (Enter looks the word up), Enter or the menu key opens the message's
 * menu, Escape goes back to the composer.
 */
import { useCallback, type KeyboardEvent, type RefObject } from 'react';

const BUBBLE = '.chat-message .chat-bubble:not(.typing)';

/** The last message on screen (where ↑ from below starts). */
function lastVisible(list: HTMLElement): HTMLElement | null {
  const box = list.getBoundingClientRect();
  const bubbles = [...list.querySelectorAll<HTMLElement>(BUBBLE)];
  for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i].getBoundingClientRect().top < box.bottom - 8) return bubbles[i];
  return bubbles[bubbles.length - 1] ?? null;
}

export function useMessageKeys(listRef: RefObject<HTMLElement | null>, onLeave: () => void) {
  return useCallback(
    (e: KeyboardEvent) => {
      const list = listRef.current;
      if (!list || e.altKey || e.ctrlKey || e.metaKey) return;
      // Something is open over the chat (a picture, the menu): the keys are its.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const at = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT|VIDEO|AUDIO)$/.test(at.tagName)) return;
      const bubble = at.closest<HTMLElement>('.chat-bubble');
      const go = (el: HTMLElement | null | undefined) => {
        if (!el) return;
        e.preventDefault();
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: 'nearest' });
      };
      switch (e.key) {
        case 'ArrowUp':
        case 'ArrowDown': {
          if (!bubble) return go(at === list ? lastVisible(list) : null);
          const all = [...list.querySelectorAll<HTMLElement>(BUBBLE)];
          return go(all[all.indexOf(bubble) + (e.key === 'ArrowUp' ? -1 : 1)]);
        }
        case 'ArrowLeft':
        case 'ArrowRight': {
          if (!bubble) return;
          const words = [...bubble.querySelectorAll<HTMLElement>('.chat-word')];
          const i = words.indexOf(at);
          if (e.key === 'ArrowLeft' && i === 0) return go(bubble);
          return go(words[i + (e.key === 'ArrowLeft' ? -1 : 1)]);
        }
        case 'Enter':
          // On the message itself (a word or a button on it has its own Enter).
          if (!bubble || at !== bubble || bubble.classList.contains('listening')) return;
          e.preventDefault();
          bubble.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
          return;
        case 'Escape':
          e.preventDefault();
          e.stopPropagation();
          return onLeave();
      }
    },
    [listRef, onLeave],
  );
}
