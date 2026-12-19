/**
 * 🎯 Mini goals in the study session (shared/study/miniGoal.ts; docs/STUDY_SESSION.md "Mini goals").
 *
 * - `MiniGoalBar`: a thin bar along the bottom edge of the study top bar, filling toward the next milestone. It takes
 *   no room from the counts; a tap shows "Mini goal · 7 / 20" for a moment (no 🎯 there: the Hard mode chip wears one), and it reads "Mini goal: 7 of 20 cards" aloud.
 * - `MiniGoalBreak`: the brief card shown in place of the next card when a rating reaches a milestone — a small
 *   confetti burst (not the session-end rain), "🎯 20 done", "2 chunks today · 47 left today", **Keep going** and
 *   **Take a break**. Reduce motion: no confetti, no entrance animation. Nothing here touches the network.
 * Lab: ui/study/MiniGoalUi.kt.
 */
import { useEffect, useRef, useState } from 'react';
import { miniGoalA11y, miniGoalLabel, miniGoalLine, miniGoalTitle, type MiniGoalProgress } from '@shared/study/miniGoal';
import { ConfettiBurst } from '../ConfettiBurst';
import './MiniGoal.css';

export function MiniGoalBar({ progress }: { progress: MiniGoalProgress }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), 2500);
    return () => clearTimeout(t);
  }, [open, progress.done]);
  const pct = Math.max(0, Math.min(100, (progress.done / progress.of) * 100));
  return (
    <button
      type="button"
      className="mini-goal-bar"
      aria-label={miniGoalA11y(progress)}
      onClick={(e) => {
        e.stopPropagation();
        setOpen((o) => !o);
      }}
      data-testid="mini-goal-bar"
      data-done={progress.done}
      data-of={progress.of}
    >
      <span className="mini-goal-bar-track" aria-hidden="true">
        <span className="mini-goal-bar-fill" style={{ width: `${pct}%` }} />
      </span>
      {open && (
        <span className="mini-goal-bar-tip" role="status" data-testid="mini-goal-tip">
          Mini goal · {miniGoalLabel(progress)}
        </span>
      )}
    </button>
  );
}

export function MiniGoalBreak({ reached, chunk, leftToday, onKeepGoing, onBreak }: {
  /** Today's count at the milestone (20, 40 …). */
  reached: number;
  chunk: number;
  /** Cards still in today's queue. */
  leftToday: number;
  onKeepGoing: () => void;
  onBreak: () => void;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keepRef.current?.focus();
  }, []);
  return (
    <div className="mini-goal-break" role="dialog" aria-modal="true" aria-labelledby="mini-goal-title" data-testid="mini-goal-break">
      <div className="mini-goal-break-card">
        <div className="mini-goal-break-icon" aria-hidden="true">
          <span className="mini-goal-break-emoji">🎉</span>
          <ConfettiBurst count={30} testId="mini-goal-confetti" />
        </div>
        <h2 id="mini-goal-title" className="mini-goal-break-title">{miniGoalTitle(chunk)}</h2>
        <p className="mini-goal-break-line" data-testid="mini-goal-line">{miniGoalLine(reached, chunk, leftToday)}</p>
        <p className="mini-goal-break-hint">Take five if you like: your count carries on when you come back.</p>
        <div className="mini-goal-break-actions">
          <button ref={keepRef} type="button" className="btn btn-primary btn-block" onClick={onKeepGoing} data-testid="mini-goal-keep-going">
            Keep going
          </button>
          <button type="button" className="btn btn-secondary btn-block" onClick={onBreak} data-testid="mini-goal-break-btn">
            Take a break
          </button>
        </div>
      </div>
    </div>
  );
}
