/**
 * 🎯 Mini goals in the study session (shared/study/miniGoal.ts; docs/STUDY_SESSION.md "Mini goals").
 *
 * - `MiniGoalBar`: a thin bar along the bottom edge of the study top bar, filling toward the next milestone (cards
 *   finished for the day). It takes no room from the counts; a tap shows "Mini goal · 7 / 20" for a moment (no 🎯 there:
 *   the Hard mode chip wears one), and it reads "Mini goal: 7 of 20 cards" aloud.
 * - `MiniGoalBanner`: at a milestone the next card is already up and fully usable — this small banner rides on top of
 *   the top bar (never over the card's prompt or its answer / rating buttons): a confetti burst, "🎯 20 done · 47 left
 *   today" and a small "Take a break" link. Only the pill itself takes taps (the layer around it lets them through). It
 *   fades out by itself after ~3.5 s, or goes at once when he rates the next card. Reduce motion: no confetti, no
 *   entrance animation. Nothing here touches the network.
 * Lab: ui/study/MiniGoalUi.kt.
 */
import { useEffect, useState } from 'react';
import { miniGoalA11y, miniGoalBanner, miniGoalBannerA11y, miniGoalLabel, type MiniGoalProgress } from '@shared/study/miniGoal';
import { ConfettiBurst } from '../ConfettiBurst';
import './MiniGoal.css';

/** How long the banner stays before it fades by itself. */
export const MINI_GOAL_BANNER_MS = 3500;
/** Its fade-out. */
const MINI_GOAL_FADE_MS = 300;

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

export function MiniGoalBanner({ reached, leftToday, onFaded, onBreak }: {
  /** Today's count at the milestone (20, 40 …). */
  reached: number;
  /** Cards still due today (the session's counts, as in the top bar and on Home). */
  leftToday: number;
  /** It faded out by itself. */
  onFaded: () => void;
  /** "Take a break": the same as leaving Study. */
  onBreak: () => void;
}) {
  const [fading, setFading] = useState(false);
  useEffect(() => {
    const fade = setTimeout(() => setFading(true), MINI_GOAL_BANNER_MS);
    const done = setTimeout(onFaded, MINI_GOAL_BANNER_MS + MINI_GOAL_FADE_MS);
    return () => {
      clearTimeout(fade);
      clearTimeout(done);
    };
    // Once per milestone (the parent keys it): a new count of cards left must not restart the clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="mini-goal-banner-layer" data-testid="mini-goal-banner-layer">
      <div className={`mini-goal-banner${fading ? ' is-fading' : ''}`} role="status" aria-label={miniGoalBannerA11y(reached, leftToday)} data-testid="mini-goal-banner">
        <span className="mini-goal-banner-burst" aria-hidden="true">
          <ConfettiBurst count={30} testId="mini-goal-confetti" />
        </span>
        <span className="mini-goal-banner-text" data-testid="mini-goal-banner-text">{miniGoalBanner(reached, leftToday)}</span>
        <button
          type="button"
          className="mini-goal-banner-break"
          onClick={(e) => {
            e.stopPropagation();
            onBreak();
          }}
          data-testid="mini-goal-break-btn"
        >
          Take a break
        </button>
      </div>
    </div>
  );
}
