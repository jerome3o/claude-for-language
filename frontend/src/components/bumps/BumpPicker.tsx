import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BUMP_HOLD_HINT, bumpPickerButtonLabel, bumpPickerChange, bumpPickerHeading, showBumpHoldHint,
  type BumpPickerRow, type BumpPickerVia, type BumpSource,
} from '@shared/decks';
import {
  applyBumpPicker, loadBumpPickerState, noteHoldHintOpened, noteHoldHintShown, readHoldHint,
  type BumpOutcome, type BumpPickerState,
} from '../../services/studyBumps';
import { track, trackError } from '../../services/analytics';
import './bumps.css';

/**
 * "Hold ⚡ to choose the card" (shared/decks/bump-picker.ts; docs/STUDY_SESSION.md). Every ⚡ Study-it-today button
 * keeps its TAP (the one rule, study-today.ts); a LONG PRESS — right-click or Shift+F10 / the context-menu key on a
 * desktop — opens ONE picker: the word's card types with what each trains and its state, multi-select, Study today.
 */

const HOLD_MS = 450;
const MOVE_PX = 10;

/**
 * Long press / right-click / keyboard on a button, without breaking its tap: spread `handlers` on the button. A
 * long press swallows the click that follows it; moving the finger (a scroll) cancels it. Pointer events don't
 * reach the parents, so a card's own long-press menus never start under a ⚡.
 */
export function useBumpHold(onHold: (via: BumpPickerVia) => void, enabled = true) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  /** When the picker last opened from this button (ms): the click / contextmenu that follow a long press are its own. */
  const firedAt = useRef(0);
  const pointerType = useRef<string>('mouse');
  const holdRef = useRef(onHold);
  holdRef.current = onHold;

  const cancel = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  }, []);
  useEffect(() => {
    return cancel;
  }, [cancel]);

  const fire = useCallback((via: BumpPickerVia) => {
    cancel();
    // Only a touch / pen hold is followed by its own click and (Android) contextmenu.
    if (via === 'long_press') firedAt.current = Date.now();
    try {
      navigator.vibrate?.(12);
    } catch {
      /* no haptics */
    }
    holdRef.current(via);
  }, [cancel]);

  if (!enabled) return { handlers: {}, swallowClick: () => false };
  return {
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        e.stopPropagation();
        pointerType.current = e.pointerType;
        if (e.button !== 0) return;
        start.current = { x: e.clientX, y: e.clientY };
        timer.current = window.setTimeout(() => fire('long_press'), HOLD_MS);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = start.current;
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_PX) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        // Android Chrome sends contextmenu for a long press too: one picker, whichever comes first.
        if (Date.now() - firedAt.current < 1000) return;
        fire(pointerType.current === 'mouse' ? 'right_click' : 'long_press');
      },
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          e.stopPropagation();
          fire('keyboard');
        }
      },
      'aria-haspopup': 'dialog' as const,
      'aria-keyshortcuts': 'Shift+F10',
    },
    /** Call first in onClick: true = this click ends a long press, do nothing. */
    swallowClick: () => {
      if (Date.now() - firedAt.current > 1500) return false;
      firedAt.current = 0;
      return true;
    },
  };
}

/**
 * The picker sheet. Loads from the device (offline), saves through services/studyBumps applyBumpPicker.
 * `header` / `extra` turn it into a card's actions sheet (components/cards/CardActionsSheet.tsx): the
 * card on top, the same card-type rows, then more actions (✏️ Edit, 🔍 Explore, ↑ Up next) above the buttons.
 */
export function BumpPicker(props: {
  noteIds: string[];
  source: BumpSource;
  via: BumpPickerVia;
  hanziById?: Map<string, string>;
  justCreated?: boolean;
  onClose: () => void;
  onSaved?: (message: string, outcome: BumpOutcome) => void;
  /** Replaces the "Study 银行 today" title (the rows get a small "Study it today" label instead). */
  header?: React.ReactNode;
  /** More actions under the rows, above Cancel / Study today. */
  extra?: React.ReactNode;
  testId?: string;
}) {
  const { noteIds, source, via, hanziById, justCreated, onClose, onSaved, header, extra } = props;
  const [state, setState] = useState<BumpPickerState | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = noteIds.join(',');

  useEffect(() => {
    let live = true;
    noteHoldHintOpened();
    loadBumpPickerState(noteIds, hanziById, justCreated ? { justCreated: new Set(noteIds) } : {})
      .then((s) => {
        if (!live) return;
        setState(s);
        setPicked(s.rows.filter((r) => r.checked).map((r) => r.card_type));
        track('study.bump_picker_open', { source, via, bumped: s.inToday !== null, words: s.words });
      })
      .catch((err) => {
        trackError('bump_picker_load', err);
        if (live) setError('Couldn’t read this word’s cards');
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggle = (row: BumpPickerRow) => {
    if (row.disabled) return;
    setPicked((p) => (p.includes(row.card_type) ? p.filter((t) => t !== row.card_type) : [...p, row.card_type]));
  };

  async function save() {
    if (!state || busy) return;
    const change = bumpPickerChange(state.inToday, picked);
    if (change.action === 'none') return onClose();
    setBusy(true);
    setError(null);
    try {
      const out = await applyBumpPicker(noteIds, picked, source, via, hanziById);
      onSaved?.(out.message, out);
      onClose();
    } catch (err) {
      trackError('bump_picker_save', err);
      setError(err instanceof Error ? err.message : 'Couldn’t save');
      setBusy(false);
    }
  }

  const label = state ? bumpPickerButtonLabel(state.inToday, picked) : 'Loading…';
  const nothing = !!state && state.inToday === null && picked.length === 0;
  const heading = state ? bumpPickerHeading(state.hanzi, state.words) : 'Study it today';
  const sheet = (
    <div className="bump-picker-layer" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <div className="bump-picker-backdrop" onClick={busy ? undefined : onClose} role="presentation" />
      <div className={`bump-picker${header ? ' bump-picker--actions' : ''}`} role="dialog" aria-modal="true" aria-label={heading} data-testid={props.testId ?? 'bump-picker'}>
        <div className="bump-picker-grip" aria-hidden="true" />
        {header}
        <div className={`bump-picker-head${header ? ' bump-picker-head--label' : ''}`}>
          <div className="bump-picker-title">
            {header ? (
              '⚡ Study it today'
            ) : state?.hanzi ? (
              <>
                Study <span lang="zh">{state.hanzi}</span> today
              </>
            ) : (
              heading
            )}
          </div>
          <div className="bump-picker-sub">
            {state?.inToday ? 'In today’s study — change which cards.' : 'Choose which card to practise today.'}
          </div>
        </div>
        <div className="bump-picker-rows" role="group" aria-label="Card types">
          {(state?.rows ?? []).map((row) => {
            const on = picked.includes(row.card_type);
            return (
              <label
                key={row.card_type}
                className={`bump-picker-row${on ? ' is-on' : ''}${row.disabled ? ' is-disabled' : ''}`}
                data-testid={`bump-picker-${row.card_type}`}
                data-checked={on}
              >
                <input type="checkbox" checked={on} disabled={row.disabled || busy} onChange={() => toggle(row)} />
                <span className="bump-picker-text">
                  <span className="bump-picker-name" lang="zh">{row.title}</span>
                  <span className="bump-picker-trains">{row.trains}</span>
                  {state && state.words === 1 && (
                    <span className="bump-picker-state">
                      {row.state}
                      {row.in_today && <span className="bump-picker-today"> · ⚡ in today</span>}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
        {error && <div className="bump-picker-error" role="alert">{error}</div>}
        {extra}
        <div className="bump-picker-actions sheet-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary bump-picker-save" onClick={() => void save()} disabled={!state || busy || nothing} data-testid="bump-picker-save">
            {busy ? 'Saving…' : label}
          </button>
        </div>
      </div>
    </div>
  );
  return createPortal(sheet, document.body);
}

/**
 * Everything a ⚡ button needs for the picker: spread `holdProps` on it, call `swallowClick()` first in its
 * onClick, render `picker`.
 */
export function useBumpPicker(opts: {
  noteIds: string[];
  source: BumpSource;
  hanziById?: Map<string, string>;
  justCreated?: boolean;
  onSaved?: (message: string, outcome: BumpOutcome) => void;
  enabled?: boolean;
}) {
  const [via, setVia] = useState<BumpPickerVia | null>(null);
  const enabled = opts.enabled !== false && opts.noteIds.length > 0;
  const { handlers, swallowClick } = useBumpHold((v) => setVia(v), enabled);
  const picker = via ? (
    <BumpPicker
      noteIds={opts.noteIds}
      source={opts.source}
      via={via}
      hanziById={opts.hanziById}
      justCreated={opts.justCreated}
      onClose={() => setVia(null)}
      onSaved={opts.onSaved}
    />
  ) : null;
  return { holdProps: handlers, swallowClick, picker, open: via !== null };
}

/** The quiet "Hold ⚡ to choose the card" under a ⚡ — the first few app sessions, until the picker was opened once. */
export function BumpHoldHint({ className }: { className?: string }) {
  const [show] = useState(() => {
    const v = readHoldHint();
    return showBumpHoldHint(v.sessions, v.opened);
  });
  useEffect(() => {
    if (show) noteHoldHintShown();
  }, [show]);
  if (!show) return null;
  return (
    <span className={`bump-hold-hint${className ? ` ${className}` : ''}`} data-testid="bump-hold-hint">
      {BUMP_HOLD_HINT}
    </span>
  );
}
