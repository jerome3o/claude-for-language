/**
 * The self-assessment buttons under a checked lesson answer (translate, listen_translate, describe the picture, oral /
 * speak, sentence_making's self-check) — which are shown, and which one is the primary (filled) one.
 *
 * Jerome (Dec 2026, Lab, a homework pass's "Say it in Chinese"): an answer half in English — "Quite different from the
 * answer", ✗ Missed it ringed — and ✓ Got it was still the big filled button: "I've accidentally clicked the 'I've got it right' button a few times here…
 * If it was totally off, then we could just not have that button."
 *
 * - **Clearly wrong** — Claude's check says `wrong`, or (no verdict of Claude's: offline, a failure, not asked) the
 *   device's diff says "Quite different from the answer": ✓ Got it is NOT a button. ✗ Missed it alone, full width and
 *   primary (→ the retry round), and a quiet text link "I think I was right" that asks to confirm (a check can be wrong:
 *   a transcription slip, another good wording).
 * - **Otherwise** the primary (filled) one is the SUGGESTED one (Claude's `suggested`); with no suggestion (no check)
 *   Got it, as before.
 * - **While Claude checks**: both, neither filled — the verdict is seconds away.
 * - The practice 🎤 Say it again never changes this ("Practice — doesn't change your score").
 *
 * Pure; Lab core `SelfAssess.kt`, parity-tested (android-lab/parity/fixtures/self-assess.ts).
 */
import { ANSWER_DIFF_FAR, answerDiff, answerDiffSummary } from '../cards/answer-diff';
import type { AnswerCheckSuggestion, AnswerCheckVerdict } from './answerCheck';

export type SelfAssessChoice = 'got_it' | 'missed_it';

export interface SelfAssessView {
  /** ✓ Got it as a button (false = only the quiet "I think I was right" link, which asks first). */
  gotIt: boolean;
  /** The filled button (null = neither: Claude is still checking). */
  primary: SelfAssessChoice | null;
  /** The quiet link under a lone ✗ Missed it. */
  dispute: boolean;
}

/** The quiet link when only ✗ Missed it is offered, and its confirmation. */
export const SELF_ASSESS_DISPUTE = 'I think I was right';
export const SELF_ASSESS_DISPUTE_ASK = 'Count it as right? Only if the check got it wrong.';
export const SELF_ASSESS_DISPUTE_YES = 'Yes, count it as right';

/** The device's "Quite different from the answer" (shared/cards/answer-diff.ts), for a Chinese answer and model. */
export function answerFarOff(answer: string | null | undefined, model: string | null | undefined, written = false): boolean {
  const a = (answer ?? '').trim();
  const m = (model ?? '').trim();
  if (!a || !m || !/\p{Script=Han}/u.test(a) || !/\p{Script=Han}/u.test(m)) return false;
  return answerDiffSummary(answerDiff(a, m, { written })) === ANSWER_DIFF_FAR;
}

export function selfAssessView(args: {
  /** Claude's suggestion (null = no check, or still checking). */
  suggested: AnswerCheckSuggestion | null | undefined;
  /** Claude's verdict (null = none). */
  verdict: AnswerCheckVerdict | null | undefined;
  /** Claude's check is on its way. */
  checking: boolean;
  /** The device's diff says "Quite different from the answer" (`answerFarOff`). */
  far: boolean;
}): SelfAssessView {
  const verdict = args.verdict ?? null;
  const clearlyWrong = verdict === 'wrong' || (verdict === null && !args.checking && args.far);
  if (clearlyWrong) return { gotIt: false, primary: 'missed_it', dispute: true };
  if (args.checking) return { gotIt: true, primary: null, dispute: false };
  return { gotIt: true, primary: args.suggested ?? 'got_it', dispute: false };
}
