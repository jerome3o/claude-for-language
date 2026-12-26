import { useEffect, useRef } from 'react';

/** Escape closes this sheet / dialog, and the focus is inside it from the start (back where it was at the end). Returns the panel's ref. */
export function useSheetKeys<T extends HTMLElement>(onClose: () => void) {
  const panel = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (panel.current && !panel.current.contains(before)) {
      panel.current.tabIndex = -1;
      panel.current.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const at = document.activeElement;
      if (before?.isConnected && (!at || at === document.body)) before.focus({ preventScroll: true });
    };
  }, []);
  return panel;
}
