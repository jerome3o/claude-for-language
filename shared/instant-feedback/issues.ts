/**
 * Issue-type pills (docs/INSTANT_FEEDBACK.md "Issue types"; the Coach's ⚡ Quick check, docs/CHAT.md): on the
 * `coach_check` surface the same ONE Jev request also asks a yes / no question per KIND of mistake — word order, a
 * measure word, 了 / 过 / 着, something missing, something extra, 的 / 得 / 地, 不 / 没, the question
 * form, unnatural phrasing. Each answer is P(yes); a question that clears its threshold becomes a pill ("Word order?").
 *
 * The pills are HINTS, never verdicts: the experiment (docs/experiments/JEV.md) only calibrated the rubric's five
 * questions on real answers; these only on a small synthetic set (scripts/experiments/jev/issues.mjs), so every issue
 * pill is worded tentatively ("?") and the thresholds favour precision (a missed
 * pill costs nothing — 💡 Hint still finds it; a wrong one sends him hunting for a mistake he didn't make). The sanity
 * check on synthetic sentences (scripts/experiments/jev/issues-run.mjs) is how they get tuned.
 *
 * "Meaning" is not a question of its own: it is the rubric's `meaning = no` (100 % "not right" per Claude) — "Meaning
 * off" when he gave the English he meant, else "Doesn't quite make sense".
 *
 * Pure; Lab port core `InstantIssues.kt`, parity-tested (android-lab/parity/fixtures/coach-quick.ts).
 */
import type { InstantFlag, InstantResult } from './instant';

/** The asked issue types, most useful first (the order Jev is asked in, and the tie-break). */
export const INSTANT_ISSUES = [
  'word_order', 'missing_word', 'extra_word', 'aspect', 'measure_word', 'de', 'negation', 'question_form', 'unnatural',
] as const;
export type InstantIssue = (typeof INSTANT_ISSUES)[number];

/** P(yes) per asked issue question (absent = not asked / unreadable). */
export type InstantIssueProbs = Partial<Record<InstantIssue, number>>;

export function isInstantIssue(v: unknown): v is InstantIssue {
  return typeof v === 'string' && (INSTANT_ISSUES as readonly string[]).includes(v);
}

/** The pills' words — tentative on purpose (hints, not verdicts). */
export const INSTANT_ISSUE_LABEL: Record<InstantIssue, string> = {
  word_order: 'Word order?',
  missing_word: 'Something missing?',
  extra_word: 'Extra word?',
  aspect: '了 / 过 / 着?',
  measure_word: 'Measure word?',
  de: '的 / 得 / 地?',
  negation: '不 / 没?',
  question_form: 'Question form?',
  unnatural: 'Unnatural phrasing?',
};

/**
 * P(yes) at or above which an issue becomes a pill — the most precise threshold on the synthetic sanity check
 * (docs/INSTANT_FEEDBACK.md "Issue types", Nov 2026: 70 sentences, 5 per type + 20 good; no question fired on a good
 * sentence at any threshold, so precision is about confusing one KIND of mistake for another). "Word choice?" was asked
 * too and dropped: it fired on most wrong sentences of every kind (≤ 23 % precision).
 */
export const INSTANT_ISSUE_THRESHOLD: Record<InstantIssue, number> = {
  word_order: 0.8,
  missing_word: 0.7,
  extra_word: 0.9,
  aspect: 0.7,
  measure_word: 0.5,
  de: 0.7,
  negation: 0.5,
  question_form: 0.7,
  unnatural: 0.7,
};

/** At most this many issue pills at once (the meaning pill included). */
export const INSTANT_MAX_ISSUE_PILLS = 3;

/** A Jev answer → a probability, or null (not a finite number). Clamped to 0–1. */
export function readIssueP(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null;
}

/** A received / stored issue map, field by field (unknown ids and non-numbers dropped). */
export function parseIssueProbs(raw: unknown): InstantIssueProbs {
  const out: InstantIssueProbs = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const id of INSTANT_ISSUES) {
    const p = readIssueP((raw as Record<string, unknown>)[id]);
    if (p !== null) out[id] = p;
  }
  return out;
}

/** The issues over their threshold, the most confident first (ties: the INSTANT_ISSUES order). */
export function firedIssues(probs: InstantIssueProbs | null | undefined): InstantIssue[] {
  if (!probs) return [];
  return INSTANT_ISSUES
    .filter((id) => typeof probs[id] === 'number' && probs[id]! >= INSTANT_ISSUE_THRESHOLD[id])
    .map((id, i) => ({ id, p: probs[id]!, i }))
    .sort((a, b) => (b.p - a.p) || (a.i - b.i))
    .map((x) => x.id);
}

export type IssuePillId = InstantIssue | 'meaning' | 'hard_to_follow' | 'something_off' | 'more_natural';
export interface IssuePill {
  id: IssuePillId;
  label: string;
}

export const MEANING_OFF_LABEL = 'Meaning off';
export const MEANING_UNCLEAR_LABEL = 'Doesn’t quite make sense';

/** When no issue question fired: the rubric's own flags say what kind of problem it is (never empty when flagged). */
const FALLBACK: Partial<Record<InstantFlag, { id: IssuePillId; label: string }>> = {
  hard_to_follow: { id: 'hard_to_follow', label: 'Hard to follow' },
  something_off: { id: 'something_off', label: 'Something’s off' },
  more_natural: { id: 'more_natural', label: 'Could be more natural' },
};

/**
 * The issue pills for a read that is NOT fine: "Meaning off" / "Doesn't quite make sense" first (meaning = no), then
 * the fired issue questions (most confident first); when none fired, the rubric's flags (Hard to follow · Something's
 * off · Could be more natural). At most INSTANT_MAX_ISSUE_PILLS. `meaningGiven` = he gave the English he meant.
 */
export function issuePills(result: InstantResult | null, probs: InstantIssueProbs | null | undefined, opts: { meaningGiven?: boolean } = {}): IssuePill[] {
  if (!result) return [];
  const out: IssuePill[] = [];
  if (result.signals.meaning === 'no') out.push({ id: 'meaning', label: opts.meaningGiven ? MEANING_OFF_LABEL : MEANING_UNCLEAR_LABEL });
  const fired = firedIssues(probs);
  for (const id of fired) out.push({ id, label: INSTANT_ISSUE_LABEL[id] });
  if (!fired.length) {
    for (const f of result.flags) {
      const fb = FALLBACK[f];
      if (fb && !out.some((p) => p.id === fb.id)) out.push(fb);
    }
  }
  return out.slice(0, INSTANT_MAX_ISSUE_PILLS);
}
