/**
 * Jev in the Coach (docs/CHAT.md "Instant read on ✏️ Check" + "⚡ Quick check (beta)", docs/INSTANT_FEEDBACK.md).
 *
 * 1. **Full mode — the instant read while Claude checks.** ✏️ Check also fires Jev's ~0.1 s read of the same sentence
 *    (surface `coach_check`); while Claude's check is pending the thread shows `coachCheckingLine`: the flags at once
 *    ("≈ Could be more natural" … + "Claude is checking…"), or "✓ Looks natural · Claude is checking…", or nothing
 *    (unsure). Claude's card replaces it: Claude is the grade of record, the read is never stored as the analysis.
 *
 * 2. **⚡ Quick check (beta) — Jev only, no Claude unless asked.** He writes / says a sentence; only the instant read
 *    runs. The result is ONE main pill — "✓ Natural" (green) or "Not quite yet" (amber; red when the meaning is off or
 *    it is hard to follow) — the issue-type pills under it (instant-feedback/issues.ts), then 💡 Hint · ↻ Try again.
 *    Each 💡 tap reveals the next level for the CURRENT attempt (where → what kind → the fixed fragment), then
 *    "Show the answer"; hints already shown stay when he tries again. A clean read ends the chain: "✓ Natural — on
 *    try 3", then Next sentence / Explain anyway. The chain lives on the device (not a coach conversation).
 *
 * Pure; Lab port core `CoachQuick.kt`, parity-tested (android-lab/parity/fixtures/coach-quick.ts).
 */
import type { InstantResult, InstantChip } from '../instant-feedback/instant';
import { INSTANT_CHIP_LABEL, INSTANT_MAX_CHIPS, isQuietInstant } from '../instant-feedback/instant';
import { issuePills, type InstantIssueProbs, type IssuePill } from '../instant-feedback/issues';

// ============ The request ============

/** The instant read's request for a Coach sentence (`POST /api/instant-feedback`). */
export interface CoachInstantRequest {
  surface: 'coach_check';
  answer: string;
  input?: 'spoken' | 'typed';
  /** The English he meant (Quick check's optional field): "Meaning off" is judged against it. */
  prompt_en?: string;
}

export const COACH_MEANING_MAX = 200;

export function coachInstantRequest(text: string, opts: { spoken?: boolean; meaning?: string | null } = {}): CoachInstantRequest | null {
  const answer = text.trim();
  if (!/\p{Script=Han}/u.test(answer)) return null;
  const meaning = Array.from((opts.meaning ?? '').trim()).slice(0, COACH_MEANING_MAX).join('');
  return {
    surface: 'coach_check',
    answer,
    ...(opts.spoken !== undefined ? { input: opts.spoken ? 'spoken' as const : 'typed' as const } : {}),
    ...(meaning ? { prompt_en: meaning } : {}),
  };
}

// ============ Full mode: the line while Claude checks ============

export const COACH_CLAUDE_CHECKING = 'Claude is checking…';
export const COACH_LOOKS_NATURAL = 'Looks natural';

export type CoachCheckingLine =
  | { kind: 'clean'; label: string }
  | { kind: 'flagged'; chips: InstantChip[]; note: string };

/**
 * What the pending ✏️ Check shows from the instant read: nothing wrong (the quiet read, `isQuietInstant` — clean, or
 * unsure but fully clear) → "✓ Looks natural · Claude is checking…"; flagged → its chips (the most important first) +
 * "Claude is checking…"; any other unsure / no read → null (only Claude's own "Checking your sentence…"). Gone once
 * Claude's check is in (`claudeDone`): never a chip beside the grade of record. (Unlike the lessons' chips-while-checking,
 * which stay silent on a quiet read, the Coach says it: Jerome asked for immediate feedback on ✏️ Check.)
 */
export function coachCheckingLine(result: InstantResult | null, opts: { claudeDone?: boolean } = {}): CoachCheckingLine | null {
  if (!result || opts.claudeDone) return null;
  if (isQuietInstant(result)) return { kind: 'clean', label: `${COACH_LOOKS_NATURAL} · ${COACH_CLAUDE_CHECKING}` };
  if (result.route === 'flagged') {
    return {
      kind: 'flagged',
      chips: result.flags.slice(0, INSTANT_MAX_CHIPS).map((id) => ({ id, label: INSTANT_CHIP_LABEL[id], tone: 'flag' as const })),
      note: COACH_CLAUDE_CHECKING,
    };
  }
  return null;
}

// ============ ⚡ Quick check ============

export type CoachMode = 'full' | 'quick';
export const COACH_MODES: readonly CoachMode[] = ['full', 'quick'];
export const COACH_MODE_LABEL: Record<CoachMode, string> = { full: 'Full', quick: '⚡ Quick' };
export const COACH_QUICK_BETA = 'beta';
/** The Chats box's ✏️ Check in Quick mode. */
export const COACH_QUICK_CHECK_LABEL = '⚡ Quick check';
export const COACH_QUICK_TITLE = 'Quick check';
/**
 * The ⚡ Quick toggle (an on / off switch, labelled `COACH_MODE_LABEL.quick` + beta). On the Chats box it sits under the
 * box beside the hint, only while ✏️ Check / ⚡ Quick check is offered; on the Quick check page in its header.
 */
export const COACH_QUICK_TOGGLE_A11Y = 'Quick check mode (beta)';
/** The short note shown in place of the hint for a few seconds after a switch. */
export const COACH_MODE_NOTE: Record<CoachMode, string> = {
  full: '✏️ Full check on — Claude checks every sentence',
  quick: '⚡ Quick check on — instant feedback, Claude on demand',
};
export const COACH_MODE_NOTE_MS = 3000;

export function parseCoachMode(v: unknown): CoachMode {
  return v === 'quick' ? 'quick' : 'full';
}

/**
 * The read says nothing is wrong — the quiet read of docs/INSTANT_FEEDBACK.md (`isQuietInstant`: route clean, or unsure
 * but fully clear with no error). That is the finish line of a Quick check chain.
 */
export function quickPassed(result: InstantResult | null): boolean {
  return isQuietInstant(result);
}

export type QuickTone = 'good' | 'amber' | 'red';
export interface QuickMainPill { label: string; tone: QuickTone }

export const QUICK_NATURAL = '✓ Natural';
export const QUICK_NOT_YET = 'Not quite yet';

/** The one main pill: ✓ Natural (green) · Not quite yet (red when the meaning is off or it is hard to follow, else amber). */
export function quickMainPill(result: InstantResult | null): QuickMainPill | null {
  if (!result) return null;
  if (quickPassed(result)) return { label: QUICK_NATURAL, tone: 'good' };
  const red = result.flags.includes('meaning_off') || result.flags.includes('hard_to_follow');
  return { label: QUICK_NOT_YET, tone: red ? 'red' : 'amber' };
}

/** The issue pills under "Not quite yet" (none for a passed read). */
export function quickIssuePills(result: InstantResult | null, issues: InstantIssueProbs | null | undefined, meaningGiven: boolean): IssuePill[] {
  return !result || quickPassed(result) ? [] : issuePills(result, issues, { meaningGiven });
}

/** One attempt of a chain (what the device keeps: the text and its read). */
export interface QuickAttempt {
  text: string;
  /** null = no read (offline, Jev down): the attempt waits for one. */
  result: InstantResult | null;
  issues?: InstantIssueProbs | null;
}

/** A revealed hint: its level (1 where · 2 what kind · 3 the fixed fragment), the attempt (1-based) it was for. */
export interface QuickHint {
  level: 1 | 2 | 3;
  text: string;
  attempt: number;
}

/** The answer, once "Show the answer" was used (for the attempt it was asked on). */
export interface QuickAnswer {
  text: string;
  pinyin: string;
  attempt: number;
}

export interface QuickChain {
  attempts: QuickAttempt[];
  hints: QuickHint[];
  /** "Show the answer" was used: what it showed. */
  answer: QuickAnswer | null;
}

export const QUICK_HINT_LEVELS = 3;
export const QUICK_HINT_LEVEL_NAME: Record<1 | 2 | 3, string> = { 1: 'Where', 2: 'What kind', 3: 'The fix' };

export function emptyQuickChain(): QuickChain {
  return { attempts: [], hints: [], answer: null };
}

/** The chain is finished: the last attempt read clean. */
export function quickFinished(chain: QuickChain): boolean {
  const last = chain.attempts[chain.attempts.length - 1];
  return !!last && quickPassed(last.result);
}

/**
 * What 💡 does next on the current attempt: the next hint level (1–3), then the answer, then nothing. Only on an
 * attempt that read and isn't fine.
 */
export function quickNextHelp(chain: QuickChain): { kind: 'hint'; level: 1 | 2 | 3 } | { kind: 'answer' } | null {
  const last = chain.attempts[chain.attempts.length - 1];
  if (!last || !last.result || quickPassed(last.result)) return null;
  const shown = Math.min(chain.hints.length, QUICK_HINT_LEVELS);
  if (shown < QUICK_HINT_LEVELS) return { kind: 'hint', level: (shown + 1) as 1 | 2 | 3 };
  return chain.answer ? null : { kind: 'answer' };
}

export const QUICK_HINT_LABEL = '💡 Hint';
export const QUICK_NEXT_HINT_LABEL = '💡 Another hint';
export const QUICK_SHOW_ANSWER_LABEL = 'Show the answer';
export const QUICK_TRY_AGAIN_LABEL = '↻ Try again';
export const QUICK_EXPLAIN_LABEL = 'Explain';
export const QUICK_EXPLAIN_ANYWAY_LABEL = 'Explain anyway';
export const QUICK_GO_FURTHER_LABEL = 'Go further';
export const QUICK_NEXT_SENTENCE_LABEL = 'Next sentence';
export const QUICK_OFFLINE = 'Quick check needs a connection — your sentence is kept.';
export const QUICK_FAILED = 'Couldn’t read that one just now — try again.';
export const QUICK_PLACEHOLDER = 'Write or say a sentence in Chinese…';
export const QUICK_MEANING_PLACEHOLDER = 'What you meant, in English (optional)';
export const QUICK_HELP_FAILED = 'Claude couldn’t help with this one — try again.';
export const QUICK_HELP_OFFLINE = 'Hints need a connection.';

/** The 💡 button's words (null = no button). */
export function quickHelpLabel(chain: QuickChain): string | null {
  const next = quickNextHelp(chain);
  if (!next) return null;
  if (next.kind === 'answer') return `💡 ${QUICK_SHOW_ANSWER_LABEL}`;
  return next.level === 1 ? QUICK_HINT_LABEL : QUICK_NEXT_HINT_LABEL;
}

/** "✓ Natural — first try" / "✓ Natural — on try 3". */
export function quickFinishLabel(attempts: number): string {
  return attempts <= 1 ? `${QUICK_NATURAL} — first try` : `${QUICK_NATURAL} — on try ${attempts}`;
}

/** A new attempt joins the chain (a finished chain starts over: Next sentence). Hints and the answer stay. */
export function quickAddAttempt(chain: QuickChain, attempt: QuickAttempt): QuickChain {
  const base = quickFinished(chain) ? emptyQuickChain() : chain;
  return { ...base, attempts: [...base.attempts, attempt] };
}

/** A hint revealed for the current attempt (ignored when it is not the next level). */
export function quickAddHint(chain: QuickChain, level: 1 | 2 | 3, text: string): QuickChain {
  const next = quickNextHelp(chain);
  const t = text.trim();
  if (!next || next.kind !== 'hint' || next.level !== level || !t) return chain;
  return { ...chain, hints: [...chain.hints, { level, text: t, attempt: chain.attempts.length }] };
}

/** "Show the answer" used: the corrected sentence (+ pinyin) for the current attempt. */
export function quickShowAnswer(chain: QuickChain, text: string, pinyin = ''): QuickChain {
  const t = text.trim();
  if (quickNextHelp(chain)?.kind !== 'answer' || !t) return chain;
  return { ...chain, answer: { text: t, pinyin: pinyin.trim(), attempt: chain.attempts.length } };
}

/** A stored chain read back field by field (results re-derived by the caller's parser; bad attempts dropped). */
export function parseQuickChain(raw: unknown, parseResult: (r: unknown) => InstantResult | null): QuickChain {
  if (!raw || typeof raw !== 'object') return emptyQuickChain();
  const r = raw as Record<string, unknown>;
  const attempts = (Array.isArray(r.attempts) ? r.attempts : []).flatMap((a): QuickAttempt[] => {
    if (!a || typeof a !== 'object') return [];
    const x = a as Record<string, unknown>;
    if (typeof x.text !== 'string' || !x.text.trim()) return [];
    return [{ text: x.text, result: parseResult(x.result), issues: (x.issues && typeof x.issues === 'object') ? x.issues as InstantIssueProbs : null }];
  });
  const hints = (Array.isArray(r.hints) ? r.hints : []).flatMap((h): QuickHint[] => {
    if (!h || typeof h !== 'object') return [];
    const x = h as Record<string, unknown>;
    const level = x.level === 1 || x.level === 2 || x.level === 3 ? x.level : null;
    if (!level || typeof x.text !== 'string' || !x.text.trim()) return [];
    return [{ level, text: x.text, attempt: typeof x.attempt === 'number' ? x.attempt : 1 }];
  }).slice(0, QUICK_HINT_LEVELS);
  const a = r.answer as Record<string, unknown> | null | undefined;
  const answer = a && typeof a === 'object' && typeof a.text === 'string' && a.text.trim()
    ? { text: a.text, pinyin: typeof a.pinyin === 'string' ? a.pinyin : '', attempt: typeof a.attempt === 'number' ? a.attempt : 1 }
    : null;
  return { attempts: attempts.slice(-20), hints, answer };
}

// ============ The help Claude writes (💡 hints, Explain, the answer) ============

/** What `POST /api/coach/quick-help` returns for one attempt (Haiku, cached for everyone by sentence + meaning + pills). */
export interface QuickHelp {
  /** 1–3 short lines: what is off and why (Explain). Empty for a sentence that is fine. */
  explanation: string;
  /** Exactly three levels: where · what kind of fix · the fixed fragment. */
  hints: [string, string, string];
  /** The corrected sentence ("Show the answer"); his own when nothing needs changing. */
  corrected: string;
  corrected_pinyin: string;
  /** Claude found nothing to change. */
  ok: boolean;
}

/** The hint text for a level (1-based). */
export function quickHintText(help: QuickHelp | null, level: 1 | 2 | 3): string {
  return help?.hints[level - 1]?.trim() ?? '';
}
