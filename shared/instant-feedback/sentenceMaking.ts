/**
 * A lesson's "Make a sentence" (sentence_making): INSTANT ✓ FIRST (docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓
 * first", Dec 2026).
 *
 * Jerome (Lab, a mini lesson in a homework pass; target words 对 + 有希望): the answer "took quite a while to pop up" —
 * a green "✓ Clear and natural use of 对…有希望", one line and Continue — "can we use Jev for these?". Until then Jev only
 * showed chips WHILE Claude checked, and nothing on a clean read, so he waited out the whole check (~2–5 s).
 *
 * Now, when the instant read is clean on EVERY question AND Jev's per-word question says "correct" for EVERY target
 * word (`sentenceInstantOk`), the exercise shows at once:
 * - "✓ Looks natural" (green), Continue enabled;
 * - Claude's check still running underneath, quietly ("Checking the details…").
 * Claude's card replaces the line when it lands first (as before). When he continues first, Claude's verdict is still
 * the grade of record: the player applies it LATE (shared/study/lessonRun.ts `applyLateVerdict`) — needs work / wrong
 * puts the exercise in the retry round exactly as a wrong answer would; a run already finished counts it missed first
 * time (the revision rule). Only "right" from Claude agrees.
 *
 * Why it is safe: `clean` alone (meaning yes ∧ P(better) < 0.2 ∧ no flag) is ~90% a later ✓ from Claude; the target-word
 * question on its own is only moderately reliable (AUC 0.66–0.70), so it is required ON TOP of a fully clean read, never
 * instead of one — and a late "wrong" is cheap: it lands in the retry round, where a wrong answer goes anyway.
 *
 * Offline / handwritten: unchanged (self-assessed — Jev needs a connection too). A flagged / unsure read: unchanged
 * (chips while Claude checks, then Claude's verdict). Spoken: the read already carries the transcription-slip question
 * (a same-sounding character only softens flags — it never makes a read clean). 🎤 Try again (SentenceCheckPanel) is
 * practice only and keeps its chips-while-checking line: the instant ✓ is for the first check.
 *
 * Pure; Lab port core `SentenceInstant.kt`, parity-tested (android-lab/parity/fixtures/sentence-instant.ts).
 */
import { INSTANT_CHECKING_SUFFIX, isQuietInstant, type InstantResult } from './instant';

/** Jev is asked about the first 6 target words only (worker services/jev/rubric.ts): more → never an instant ✓. */
export const SENTENCE_INSTANT_MAX_WORDS = 6;

/** The instant ✓ line. */
export const SENTENCE_INSTANT_OK_LABEL = 'Looks natural';
/** Under it, quiet, while Claude's check runs. */
export const SENTENCE_INSTANT_DETAILS = 'Checking the details…';
/**
 * Online, while Claude checks, the self-check (✗ Not quite / ✓ Got it) waits behind this quiet link instead of competing
 * with the instant ✓ / the chips (Jerome, Dec 2026): Claude's verdict is seconds away. Offline / handwritten / a failed
 * check: the self-check as before.
 */
export const SENTENCE_SKIP_WAIT = 'Don’t wait — check it myself';
/** On the end screen while a continued sentence's verdict is still on its way (the completion waits for it). */
export const SENTENCE_INSTANT_END_WAITING = 'Claude is still checking a sentence…';

/**
 * May the exercise show the instant ✓ (and enable Continue before Claude's verdict)? Only a read that is `clean` (no flag,
 * meaning yes, P(better) < 0.2) AND clean on every other question — fully understandable (4), exactly what a native
 * speaker would say (natural 4: 86% a later ✓ in the experiment, natural 3 only 51%), no error at all — AND whose
 * target-word question (the worst word) is `correct`, for 1–6 target words.
 */
export function sentenceInstantOk(result: InstantResult | null | undefined, words: number): boolean {
  if (!result || result.route !== 'clean' || result.flags.length > 0) return false;
  if (!Number.isInteger(words) || words < 1 || words > SENTENCE_INSTANT_MAX_WORDS) return false;
  const s = result.signals;
  return s.target === 'correct' && s.meaning === 'yes' && s.understandable === 4 && s.natural === 4 && s.errors === 'none';
}

// ---------------------------------------------------------------------------------------------
// The soft line (Dec 2026): an unsure read was invisible
// ---------------------------------------------------------------------------------------------
//
// On sentence_making nearly every read came back `unsure` with nothing wrong — meaning yes, understandable 4, no error,
// no target-word flag, and P(a teacher would suggest a better way) between 0.2 and 0.5: just above the clean gate, just
// under the "Could be more natural" flag. "Quiet when clear" showed nothing for it, so Jerome — who says he has said
// plenty of wrong things in these exercises — never saw the read at all, even on a sentence Claude then called needs
// work. The surface's context is deliberately forgiving (any content that fits, transcript slips never count), and on
// HIS sentences the Coach calls ~3 in 4 not right (docs/experiments/JEV.md Part 3) while Jev's hard flags fire on ~1 in 8.
//
// So while Claude checks, such a read now says what the signal honestly says — a possibility, never a verdict:
// "A teacher might phrase it differently · checking…" (neutral, no ≈ / ✗), and only where the experiment found the signal
// carries information: P(better) ≥ SENTENCE_SOFT_BETTER_P (the upper half of the unsure band; `better` is the strongest
// single question, AUC 0.88) or natural = 3 ("acceptable, a little stiff": 51% a later ✓, vs 86% at natural 4). The
// lower half of the band next to the clean gate (P(better) 0.2–0.35, natural 4) stays quiet: there the read is mostly
// a ✓ and a "might" would be noise. Claude's card replaces the line; it is never kept, never told to Claude, never scored.

/** P(better) at or above which an otherwise clean sentence_making read says "might" while Claude checks. */
export const SENTENCE_SOFT_BETTER_P = 0.35;
/** The soft line's words. */
export const SENTENCE_SOFT_LABEL = 'A teacher might phrase it differently';

/**
 * The soft line for a sentence_making read while Claude checks (null = none): a quiet read (nothing flagged) that is not
 * the instant ✓, with P(better) ≥ SENTENCE_SOFT_BETTER_P or natural 3.
 */
export function sentenceSoftLine(result: InstantResult | null | undefined, words: number): string | null {
  if (!result || !isQuietInstant(result) || sentenceInstantOk(result, words)) return null;
  const s = result.signals;
  if (s.p_better < SENTENCE_SOFT_BETTER_P && s.natural >= 4) return null;
  return SENTENCE_SOFT_LABEL + INSTANT_CHECKING_SUFFIX;
}

/** Claude's check of the sentence on screen: not asked (handwritten), running, in, or none to be had (offline, a failure). */
export type SentenceMakingClaude = 'none' | 'checking' | 'done' | 'unavailable';

/**
 * What the result side shows:
 * - `claude`: Claude's verdict (its card) + Continue scoring it — as before;
 * - `instant_ok`: "✓ Looks natural" + "Checking the details…" + Continue (counts right until Claude says otherwise);
 * - `self_check`: the self-check line + ✗ Not quite / ✓ Got it (offline, handwritten, a failed check, or while Claude
 *   checks a read that isn't fully clean — with "Claude is checking…" and the chips above).
 */
export type SentenceMakingScreen = 'claude' | 'instant_ok' | 'self_check';

export function sentenceMakingScreen(claude: SentenceMakingClaude, instantOk: boolean): SentenceMakingScreen {
  if (claude === 'done') return 'claude';
  if (claude === 'checking' && instantOk) return 'instant_ok';
  return 'self_check';
}

/** What became of an instant ✓ once Claude's verdict came: it agreed (right), overturned it (needs work / wrong), or none came. */
export type SentenceInstantVerdict = 'agreed' | 'overturned' | 'unchecked';

/** The verdict word for Claude's `right` (null = no verdict: offline, a failure — the instant ✓ stands). */
export function sentenceInstantVerdict(claudeRight: boolean | null | undefined): SentenceInstantVerdict {
  return claudeRight == null ? 'unchecked' : claudeRight ? 'agreed' : 'overturned';
}

/**
 * When Claude's verdict met the instant ✓ (analytics `lesson.sentence_instant_verdict { when }`): still on screen, after
 * Continue during the run, or after the run's end (then it decides the completion's "missed first time").
 */
export type SentenceInstantWhen = 'on_screen' | 'after_continue' | 'after_finish';

export function sentenceInstantWhen(continued: boolean, finished: boolean): SentenceInstantWhen {
  return !continued ? 'on_screen' : finished ? 'after_finish' : 'after_continue';
}

/**
 * Analytics only (`feedback.instant_shown { better }`): where P(better) fell — under the clean gate, the quiet lower half
 * of the unsure band, its upper half (the soft line), or at / over the flag. Lets the dashboard show the split of reads.
 */
export type InstantBetterBand = 'lt20' | '20_35' | '35_50' | 'ge50';
export function instantBetterBand(pBetter: number): InstantBetterBand {
  return pBetter < 0.2 ? 'lt20' : pBetter < SENTENCE_SOFT_BETTER_P ? '20_35' : pBetter < 0.5 ? '35_50' : 'ge50';
}
