/**
 * The "right" moment on the study card (docs/STUDY_SESSION.md "A right answer you can see"). Jerome, Nov 2026,
 * after the boxes went (#751) and the feedback went to one line (#754): "when I get things right, it's not super
 * obvious. I wouldn't mind some haptic feedback … some indication that things are green — but not as fluorescent
 * as before. Mini confetti. Doesn't have to be too elaborate."
 *
 * ONE moment everywhere a study-card answer is judged right — a typed / spoken answer on the answer side, a 🎤 take on
 * an example sentence row; the homework pass through the same card; and the small games' questions (Tone ear, Dates
 * by ear, "Which one is it?"):
 * - a soft green wash on the thing that was right (the row / the answer area) that settles to a faint tint, and a
 *   ✓ in the same place — no thick outline;
 * - a SMALL confetti burst from that spot (the lesson feedback's burst, a dozen pieces, ~0.7 s);
 * - the StudyFeel haptic (+ its sound when sounds are on).
 * Small every time, so a run of right answers never gets noisy. Reduce motion: no confetti and the tint without
 * animation (the feel is unchanged). A moment already celebrated on this showing (Claude agreeing after the device
 * did) adds nothing but the tint.
 *
 * Lab: core `RightMoment.kt`, parity-tested (android-lab/parity/fixtures/study-feel.ts `moments`).
 */
import type { StudyFeel } from './studyFeel';

/** Where the answer was judged right. */
export type RightMomentWhere = 'question' | 'sentence_row' | 'typed_answer';

export const RIGHT_MOMENT_WHERE: readonly RightMomentWhere[] = ['question', 'sentence_row', 'typed_answer'];

export interface RightMoment {
  /** The StudyFeel to play (null = already felt on this showing). */
  feel: StudyFeel | null;
  /** Confetti pieces from the spot (0 = none). */
  confetti: number;
  /** How long the burst flies (ms); the wash settles in the same time. */
  durationMs: number;
  /** false = the tint and ✓ appear at once (reduce motion). */
  animate: boolean;
}

/** The small burst: a dozen pieces, ~0.7 s. */
export const RIGHT_MOMENT_PIECES = 12;
export const RIGHT_MOMENT_MS = 700;

export function rightMoment(
  where: RightMomentWhere,
  opts: { reduceMotion?: boolean; celebrated?: boolean } = {},
): RightMoment {
  const row = where === 'sentence_row';
  const feel: StudyFeel = row ? 'round_right' : 'success';
  const durationMs = RIGHT_MOMENT_MS;
  if (opts.celebrated) return { feel: null, confetti: 0, durationMs, animate: false };
  if (opts.reduceMotion) return { feel, confetti: 0, durationMs, animate: false };
  return { feel, confetti: row ? RIGHT_MOMENT_PIECES - 2 : RIGHT_MOMENT_PIECES, durationMs, animate: true };
}
