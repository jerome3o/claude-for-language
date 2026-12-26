import { useEffect, useRef, type ReactNode } from 'react';

/** The calendar's sheet: from the bottom on a phone, in the middle on a wider screen. Esc and ✕ close it; focus comes back. */
export function Sheet({ title, onClose, children, testId, busy = false }: { title: string; onClose: () => void; children: ReactNode; testId?: string; busy?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = busy ? () => {} : onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab' || !box.current) return;
      const items = box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, a[href]');
      if (!items.length) return;
      const [first, last] = [items[0], items[items.length - 1]];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <div className="modal-overlay cal-overlay" role="presentation" onClick={() => close.current()}>
      <div className="modal cal-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box} onClick={(e) => e.stopPropagation()} data-testid={testId}>
        <div className="modal-header">
          <h2 className="modal-title">{title}</h2>
          <button type="button" className="modal-close" onClick={() => close.current()} aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
