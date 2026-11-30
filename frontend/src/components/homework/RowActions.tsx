/**
 * The long-press / ⋯ menu on a homework or mini lesson row (docs/HOMEWORK.md §3d, docs/STUDY_SESSION.md
 * "Row menu"): Home's card, /homework and Mini Lessons' To do. Which actions a row offers, their words,
 * the confirm and the toast are the shared rules (shared/homework/row-actions.ts; Lab: same port).
 *
 *  - Skip this homework (the tutor's homework) → a `skip` event; confirmed; Undo.
 *  - Stop revising — done for good (a revision / his own lesson) → a revisit_events retire; Undo = restore.
 *  - Delete lesson → DELETE /api/custom-lessons/:id (confirmed, needs a connection).
 *  - Skip handwriting exercises → the account switch on; Undo turns it off.
 *  - 📌 Add to my homework (his own lesson on Mini Lessons) → a due-date step (Today · Tomorrow · In 3
 *    days · In a week · a date), then POST /api/me/homework (docs/HOMEWORK.md "Self-set homework").
 *  - Remove from my homework (homework he set himself) → a `skip` event, no confirm; Undo.
 *
 * `useRowActions(from)` gives `open(target)` for a row and the element to render (sheet + toast).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  selfHomeworkAddedToast,
  selfHomeworkDueChoices,
  daysBetween,
  SELF_HOMEWORK_PICKER_TITLE,
  homeworkRowActionConfirm,
  homeworkRowActionIcon,
  homeworkRowActionLabel,
  homeworkRowActions,
  homeworkRowActionToast,
  homeworkRowActionUndoable,
  type HomeworkRowAction,
  type HomeworkRowKind,
} from '@shared/homework';
import { lessonHasHandwriting } from '@shared/lesson';
import { db } from '../../db/database';
import { addSelfHomework, recordSkip, recordUndoOf } from '../../services/homework';
import { studyToday } from '../../services/studyDay';
import { markLessonDone } from '../../services/lessonLearn';
import { deleteLessonOfflineFirst } from '../../services/lessonDeletes';
import { readSkipHandwriting, saveSkipHandwriting } from '../../services/skipHandwriting';
import { track } from '../../services/analytics';
import { useLongPress } from '../chat/useLongPress';
import './RowActions.css';

export type RowActionsFrom = 'home' | 'homework' | 'lessons_page';

/** What a row's menu acts on. */
export interface RowActionTarget {
  kind: HomeworkRowKind;
  title: string;
  tutor_name: string | null;
  assignment_id: string | null;
  /** The assignment's kind (deck / lesson / reader / link) for analytics; null without one. */
  assignment_kind: string | null;
  lesson_id: string | null;
  /** His own lesson with no homework open on it: offer "📌 Add to my homework" (the Mini Lessons page). */
  can_add_to_homework?: boolean;
}

interface Opened {
  target: RowActionTarget;
  actions: HomeworkRowAction[];
  confirm: HomeworkRowAction | null;
  busy: boolean;
  error: string | null;
  /** "📌 Add to my homework": the due date picked in its date step. */
  due: string;
}

interface ToastState {
  text: string;
  undo: (() => Promise<void>) | null;
}

export function useRowActions(from: RowActionsFrom, onChanged?: (action: HomeworkRowAction) => void): {
  open: (target: RowActionTarget) => void;
  element: ReactNode;
} {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const changed = useRef(onChanged);
  changed.current = onChanged;

  const open = useCallback((target: RowActionTarget) => {
    void (async () => {
      let hasHandwriting = false;
      if (target.lesson_id) {
        const row = await db.customLessons.get(target.lesson_id).catch(() => undefined);
        hasHandwriting = !!row && lessonHasHandwriting(row.spec);
      }
      const actions = homeworkRowActions({
        kind: target.kind,
        assignment_id: target.assignment_id,
        lesson_id: target.lesson_id,
        has_handwriting: hasHandwriting,
        skip_handwriting: readSkipHandwriting(),
        can_add_to_homework: target.can_add_to_homework,
      });
      if (actions.length === 0) return;
      setOpened({ target, actions, confirm: null, busy: false, error: null, due: studyToday() });
    })();
  }, []);

  const run = useCallback(async (o: Opened, action: HomeworkRowAction) => {
    const { target } = o;
    const props = { action, kind: target.kind, from };
    let undo: (() => Promise<void>) | null = null;
    let toastText: string | null = null;
    if (action === 'add_to_homework' && target.lesson_id) {
      const today = studyToday();
      const res = await addSelfHomework('lesson', target.lesson_id, o.due);
      track('homework.self_set', { action: 'add', kind: 'lesson', due_in: daysBetween(today, o.due), from });
      toastText = res.already ? 'Already on your homework' : selfHomeworkAddedToast(o.due, today);
    } else if (action === 'remove_homework' && target.assignment_id) {
      // No tutor to tell: the same offline-first `skip` event, which hides it from every list.
      const event = await recordSkip(target.assignment_id);
      track('homework.self_set', { action: 'remove', kind: target.assignment_kind ?? 'lesson', from });
      undo = async () => {
        await recordUndoOf(target.assignment_id!, event.id);
        track('homework.self_set', { action: 'undo', kind: target.assignment_kind ?? 'lesson', from });
      };
    } else if (action === 'skip_homework' && target.assignment_id) {
      const event = await recordSkip(target.assignment_id);
      track('homework.skipped', { kind: target.assignment_kind ?? 'lesson', undo: false });
      undo = async () => {
        await recordUndoOf(target.assignment_id!, event.id);
        track('homework.skipped', { kind: target.assignment_kind ?? 'lesson', undo: true });
      };
    } else if (action === 'done_for_good' && target.lesson_id) {
      await markLessonDone(target.lesson_id, 'retire');
      undo = async () => { await markLessonDone(target.lesson_id!, 'restore'); };
    } else if (action === 'delete_lesson' && target.lesson_id) {
      // Offline-first: gone here at once, the server hears of it now or on the next sync.
      await deleteLessonOfflineFirst(target.lesson_id);
    } else if (action === 'skip_handwriting') {
      track('settings.skip_handwriting', { on: true, source: 'row_menu' });
      await saveSkipHandwriting(true).catch(() => undefined);
      undo = async () => {
        track('settings.skip_handwriting', { on: false, source: 'undo' });
        await saveSkipHandwriting(false).catch(() => undefined);
      };
    }
    track('lesson.row_action', { ...props, undo: false });
    changed.current?.(action);
    setOpened(null);
    setToast({
      text: toastText ?? homeworkRowActionToast(action, target),
      undo: homeworkRowActionUndoable(action) && undo
        ? async () => {
          await undo!();
          track('lesson.row_action', { ...props, undo: true });
          changed.current?.(action);
        }
        : null,
    });
  }, [from]);

  const choose = useCallback((action: HomeworkRowAction) => {
    if (!opened || opened.busy) return;
    if (!opened.confirm && (action === 'add_to_homework' || homeworkRowActionConfirm(action, opened.target))) {
      setOpened({ ...opened, confirm: action, error: null });
      return;
    }
    const o = { ...opened, busy: true, error: null };
    setOpened(o);
    run(o, action).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Something went wrong';
      setOpened({ ...o, busy: false, error: msg });
    });
  }, [opened, run]);

  const element = (
    <>
      {opened && (
        <RowActionsSheet
          opened={opened}
          onChoose={choose}
          onCancel={() => setOpened(opened.confirm ? { ...opened, confirm: null, error: null } : null)}
          onClose={() => setOpened(null)}
          onDue={(due) => setOpened({ ...opened, due, error: null })}
        />
      )}
      {toast && (
        <RowActionToast
          text={toast.text}
          onUndo={toast.undo ? () => { const u = toast.undo!; setToast(null); void u(); } : null}
          onDone={() => setToast(null)}
        />
      )}
    </>
  );
  return { open, element };
}

function RowActionsSheet({ opened, onChoose, onCancel, onClose, onDue }: {
  opened: Opened;
  onChoose: (a: HomeworkRowAction) => void;
  onCancel: () => void;
  onClose: () => void;
  onDue: (due: string) => void;
}) {
  const { target, actions, confirm, busy, error } = opened;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const confirmText = confirm ? homeworkRowActionConfirm(confirm, target) : null;
  return (
    <div className="row-actions-backdrop" role="presentation" onClick={() => { if (!busy) onClose(); }}>
      <div className="row-actions-sheet" role="dialog" aria-modal="true" aria-label={target.title} onClick={(e) => e.stopPropagation()} data-testid="row-actions-sheet">
        <div className="row-actions-grip" aria-hidden="true" />
        <div className="row-actions-title" lang="zh">{target.title}</div>
        {confirm === 'add_to_homework' ? (
          <>
            <DueDateStep due={opened.due} onDue={onDue} />
            {error && <p className="row-actions-error" role="alert">{error}</p>}
            <div className="row-actions-confirm-row">
              <button type="button" className="row-actions-btn row-actions-btn--secondary" onClick={onCancel} disabled={busy}>Cancel</button>
              <button
                type="button"
                className="row-actions-btn row-actions-btn--primary"
                onClick={() => onChoose(confirm)}
                disabled={busy || !opened.due}
                data-testid="row-actions-confirm-go"
              >
                {busy ? '…' : `📌 ${homeworkRowActionLabel(confirm, target.kind)}`}
              </button>
            </div>
          </>
        ) : confirm && confirmText ? (
          <>
            <p className="row-actions-confirm" data-testid="row-actions-confirm">{confirmText}</p>
            {error && <p className="row-actions-error" role="alert">{error}</p>}
            <div className="row-actions-confirm-row">
              <button type="button" className="row-actions-btn row-actions-btn--secondary" onClick={onCancel} disabled={busy}>Cancel</button>
              <button
                type="button"
                className={`row-actions-btn ${confirm === 'delete_lesson' ? 'row-actions-btn--danger' : 'row-actions-btn--primary'}`}
                onClick={() => onChoose(confirm)}
                disabled={busy}
                data-testid="row-actions-confirm-go"
              >
                {busy ? '…' : homeworkRowActionLabel(confirm, target.kind)}
              </button>
            </div>
          </>
        ) : (
          <>
            {error && <p className="row-actions-error" role="alert">{error}</p>}
            <ul className="row-actions-list">
              {actions.map((a) => (
                <li key={a}>
                  <button
                    type="button"
                    className={`row-actions-item${a === 'delete_lesson' ? ' row-actions-item--danger' : ''}`}
                    onClick={() => onChoose(a)}
                    disabled={busy}
                    data-testid={`row-action-${a}`}
                  >
                    <span className="row-actions-icon" aria-hidden="true">{homeworkRowActionIcon(a)}</span>
                    <span>{homeworkRowActionLabel(a, target.kind)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="row-actions-btn row-actions-btn--secondary row-actions-close" onClick={onClose}>Cancel</button>
          </>
        )}
      </div>
    </div>
  );
}

/** "📌 Add to my homework"'s date step: quick choices (Today first) and any other date. */
function DueDateStep({ due, onDue }: { due: string; onDue: (due: string) => void }) {
  const today = studyToday();
  const choices = selfHomeworkDueChoices(today);
  const custom = !choices.some((c) => c.date === due);
  return (
    <div className="row-actions-due" data-testid="self-homework-due">
      <p className="row-actions-due-title">{SELF_HOMEWORK_PICKER_TITLE}</p>
      <div className="row-actions-due-chips" role="radiogroup" aria-label="Due date">
        {choices.map((c) => (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={due === c.date}
            className={`row-actions-due-chip${due === c.date ? ' is-on' : ''}`}
            onClick={() => onDue(c.date)}
            data-testid={`self-homework-due-${c.key}`}
          >
            {c.label}
          </button>
        ))}
      </div>
      <label className={`row-actions-due-date${custom ? ' is-on' : ''}`}>
        <span>Or pick a date</span>
        <input type="date" value={due} min={today} onChange={(e) => onDue(e.target.value)} data-testid="self-homework-due-date" />
      </label>
      <p className="row-actions-due-note">It goes on Home&rsquo;s homework card, marked &ldquo;Set by you&rdquo;.</p>
    </div>
  );
}

function RowActionToast({ text, onUndo, onDone }: { text: string; onUndo: (() => void) | null; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 6000);
    return () => clearTimeout(t);
  }, [text, onDone]);
  return (
    <div className="row-actions-toast" role="status" data-testid="row-actions-toast">
      <span>{text}</span>
      {onUndo && <button type="button" className="row-actions-toast-undo" onClick={onUndo} data-testid="row-actions-undo">Undo</button>}
    </div>
  );
}

/**
 * The gesture for a row: long-press on touch, right-click with a mouse; `suppressTap()` stops the tap
 * that ends a long press from opening the row.
 */
export function useRowPress(onMenu: () => void): {
  handlers: ReturnType<ReturnType<typeof useLongPress>['bind']> & { onContextMenu: (e: React.MouseEvent) => void };
  suppressTap: () => boolean;
} {
  const { bind, suppressTap } = useLongPress();
  return {
    handlers: {
      ...bind(onMenu),
      onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); onMenu(); },
    },
    suppressTap,
  };
}

/** The visible ⋯ next to a row (same menu as the long-press). */
export function RowMenuButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="row-menu-btn" onClick={onClick} aria-label={`More for ${label}`} data-testid="row-menu-btn">
      ⋯
    </button>
  );
}
