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
 * 3. **A new sentence gets a new page** (Jerome, Dec 2026: "it keeps the old hints and the old guesses from a previous
 *    time … it should give me a new page if it's a new sentence"): `quickFreshReason` decides whether a sentence starts
 *    a fresh chain — one handed in from outside (the Chats box), one after ✓ Natural, one on a chain left over an hour
 *    (`quickStale`), or one that is clearly a different sentence from the last try (`quickSentenceOverlap` under
 *    `QUICK_SAME_SENTENCE_MIN`). Opening the screen on a stale chain shows a fresh page too, and "New sentence" wipes it
 *    by hand. A fresh page also clears the stored English meaning.
 *
 * Pure; Lab port core `CoachQuick.kt`, parity-tested (android-lab/parity/fixtures/coach-quick.ts).
 */
import type { InstantResult, InstantChip } from '../instant-feedback/instant';
import { INSTANT_CHIP_LABEL, INSTANT_MAX_CHIPS, isQuietInstant } from '../instant-feedback/instant';
import { issuePills, type InstantIssueProbs, type IssuePill, type IssuePillId } from '../instant-feedback/issues';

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

/**
 * What his sentence literally says when the mistake changes the meaning (`quickLiteralReading`): "What you wrote reads
 * as: ‘…’" + one line why.
 */
export interface QuickLiteral {
  reading: string;
  why: string;
}

/**
 * A revealed hint: its level (1 where · 2 what kind · 3 the fixed fragment), the attempt (1-based) it was for, and —
 * on the first hint revealed for that attempt — the literal reading of that attempt, when there is one.
 */
export interface QuickHint {
  level: 1 | 2 | 3;
  text: string;
  attempt: number;
  literal?: QuickLiteral;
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
  /** Last activity on the chain (epoch ms; stamped by the device on every save — `quickTouch`). None = an old chain. */
  at?: number;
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

/**
 * A hint revealed for the current attempt (ignored when it is not the next level). `literal` (the current attempt's
 * `quickLiteralReading`) rides on the FIRST hint revealed for this attempt only — once per attempt, never repeated.
 */
export function quickAddHint(chain: QuickChain, level: 1 | 2 | 3, text: string, literal?: QuickLiteral | null): QuickChain {
  const next = quickNextHelp(chain);
  const t = text.trim();
  if (!next || next.kind !== 'hint' || next.level !== level || !t) return chain;
  const attempt = chain.attempts.length;
  const reading = literal?.reading.trim() ?? '';
  const why = literal?.why.trim() ?? '';
  const lit = reading && why && !chain.hints.some((h) => h.attempt === attempt) ? { literal: { reading, why } } : {};
  return { ...chain, hints: [...chain.hints, { level, text: t, attempt, ...lit }] };
}

/** "Show the answer" used: the corrected sentence (+ pinyin) for the current attempt. */
export function quickShowAnswer(chain: QuickChain, text: string, pinyin = ''): QuickChain {
  const t = text.trim();
  if (quickNextHelp(chain)?.kind !== 'answer' || !t) return chain;
  return { ...chain, answer: { text: t, pinyin: pinyin.trim(), attempt: chain.attempts.length } };
}

// ============ A new sentence, a new page (Dec 2026) ============

/** A chain left this long (no attempt / hint) is stale: opening the screen, or a new sentence, starts a fresh page. */
export const QUICK_STALE_MS = 60 * 60 * 1000;
/**
 * A sentence typed in the screen's own box continues the chain when it shares at least this much with the last try
 * (`quickSentenceOverlap`): genuine edits score 0.5 and up (one character swapped in a 2-character phrase is 0.5, a
 * word added or dropped ~0.8), unrelated sentences that only share 我 / 了 / 的 score well under it.
 */
export const QUICK_SAME_SENTENCE_MIN = 0.4;
export const QUICK_NEW_SENTENCE_LABEL = 'New sentence';

/**
 * Why a sentence starts a fresh chain: handed in from outside (the Chats box, `?text=`), the chain had finished
 * (✓ Natural), it was stale (`quickStale`), or the sentence is clearly different from the last try.
 */
export type QuickFreshReason = 'handed_in' | 'finished' | 'stale' | 'different';
/** What `coach.quick_fresh` reports: a fresh reason, or the page wiped otherwise (opened stale, New / Next sentence). */
export type QuickFreshEvent = QuickFreshReason | 'stale_open' | 'manual' | 'next';

/** The chain with its last activity stamped (every save). */
export function quickTouch(chain: QuickChain, now: number): QuickChain {
  return { ...chain, at: now };
}

/** The chain has tries and nothing happened on it for over `QUICK_STALE_MS` (a chain without a stamp is stale). */
export function quickStale(chain: QuickChain, now: number): boolean {
  if (chain.attempts.length === 0) return false;
  return typeof chain.at !== 'number' || !Number.isFinite(chain.at) || now - chain.at > QUICK_STALE_MS;
}

/** A sentence's letters and digits (any script, lower-cased), one per code point: what the overlap compares. */
function sentenceChars(s: string): string[] {
  return Array.from(s.toLowerCase()).filter((c) => /^[\p{L}\p{N}]$/u.test(c));
}

/**
 * How much two sentences share, 0–1: the Dice coefficient over their characters as multisets (2 × shared / total;
 * punctuation and spaces ignored). Two empty sentences are the same (1).
 */
export function quickSentenceOverlap(a: string, b: string): number {
  const ca = sentenceChars(a);
  const cb = sentenceChars(b);
  if (ca.length + cb.length === 0) return 1;
  const counts = new Map<string, number>();
  for (const c of ca) counts.set(c, (counts.get(c) ?? 0) + 1);
  let shared = 0;
  for (const c of cb) {
    const n = counts.get(c) ?? 0;
    if (n > 0) { shared++; counts.set(c, n - 1); }
  }
  return (2 * shared) / (ca.length + cb.length);
}

/**
 * Whether [text] starts a fresh chain, and why (null = it is another try of the current sentence). Handed in from
 * outside → always fresh. Typed / said in the screen's own box: nothing on the page → null; after ✓ Natural →
 * 'finished'; a stale chain → 'stale'; little in common with the last try → 'different'.
 */
export function quickFreshReason(chain: QuickChain, text: string, opts: { handedIn?: boolean; now: number }): QuickFreshReason | null {
  if (opts.handedIn) return 'handed_in';
  const last = chain.attempts[chain.attempts.length - 1];
  if (!last) return null;
  if (quickPassed(last.result)) return 'finished';
  if (quickStale(chain, opts.now)) return 'stale';
  return quickSentenceOverlap(last.text, text) < QUICK_SAME_SENTENCE_MIN ? 'different' : null;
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
    const l = x.literal as Record<string, unknown> | null | undefined;
    const literal = l && typeof l === 'object' && typeof l.reading === 'string' && l.reading.trim() && typeof l.why === 'string' && l.why.trim()
      ? { literal: { reading: l.reading, why: l.why } } : {};
    return [{ level, text: x.text, attempt: typeof x.attempt === 'number' ? x.attempt : 1, ...literal }];
  }).slice(0, QUICK_HINT_LEVELS);
  const a = r.answer as Record<string, unknown> | null | undefined;
  const answer = a && typeof a === 'object' && typeof a.text === 'string' && a.text.trim()
    ? { text: a.text, pinyin: typeof a.pinyin === 'string' ? a.pinyin : '', attempt: typeof a.attempt === 'number' ? a.attempt : 1 }
    : null;
  const at = typeof r.at === 'number' && Number.isFinite(r.at) ? { at: r.at } : {};
  return { attempts: attempts.slice(-20), hints, answer, ...at };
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
  /**
   * What HIS sentence says, in natural English (shown under ✓ Natural as a quiet quoted line — `quickTranslationLine`).
   * Optional: help written before Dec 2026 has none.
   */
  translation?: string;
  /**
   * Not quite only: what his sentence LITERALLY says, when the mistake changes the meaning (a wrong word, the wrong
   * order); null for a tone / character slip, a missing or extra particle, or when it still means what he meant.
   */
  literal_reading?: string | null;
  /** One short line: why it reads that way (never the corrected sentence). null with `literal_reading`. */
  literal_why?: string | null;
}

/** The hint text for a level (1-based). */
export function quickHintText(help: QuickHelp | null, level: 1 | 2 | 3): string {
  return help?.hints[level - 1]?.trim() ?? '';
}

// ============ What he said, in English (Dec 2026) ============

/**
 * Jerome (Dec 2026): when it's right, show the English of what he said under the pill; when it's not, where it helps,
 * say what he ACTUALLY wrote reads as and why — inside the hint, no new screen. Both come from the same Claude call as
 * the hints (`POST /api/coach/quick-help`; Jev, the instant read, only answers questions — it writes no text). A pass
 * asks for that help at once (no pills — the same request "Explain anyway" makes) and shows the line when it arrives.
 */
export const QUICK_LITERAL_LEAD = 'What you wrote reads as:';

/**
 * Pill kinds that are a small grammar-word slip (了 / 过 / 着, 的 / 得 / 地, a measure word, the question form): a literal
 * reading is never shown when these are ALL the pills he saw — the usual hint is enough for those.
 */
export const QUICK_LITERAL_SKIP_PILLS: readonly IssuePillId[] = ['aspect', 'de', 'measure_word', 'question_form'];

const QUOTE_CHARS = new Set(['"', "'", '“', '”', '‘', '’', '「', '」', '『', '』', '«', '»']);

/** A line with its spaces collapsed and the quotes around it taken off. */
function bare(v: unknown): string {
  if (typeof v !== 'string') return '';
  const cs = Array.from(v.replace(/\s+/gu, ' ').trim());
  let a = 0;
  let b = cs.length;
  while (a < b && (QUOTE_CHARS.has(cs[a]) || cs[a] === ' ')) a++;
  while (b > a && (QUOTE_CHARS.has(cs[b - 1]) || cs[b - 1] === ' ')) b--;
  return cs.slice(a, b).join('');
}

/** Letters and digits only (any script): how "does this line contain the answer?" is compared. */
function lettersOnly(s: string): string {
  return Array.from(s).filter((c) => /^[\p{L}\p{N}]$/u.test(c)).join('');
}

/** The quiet line under ✓ Natural: “I've been watching a lot of YouTube videos lately.” (null = none yet). */
export function quickTranslationLine(help: QuickHelp | null | undefined): string | null {
  const t = bare(help?.translation);
  return t ? `“${t}”` : null;
}

/**
 * The literal reading to show with a hint on a not-quite attempt, or null: Claude found something to change, gave both
 * lines, the pills he saw are not ALL small grammar-word slips (`QUICK_LITERAL_SKIP_PILLS`), and neither line contains
 * the corrected sentence (never a spoiler for the retry).
 */
export function quickLiteralReading(help: QuickHelp | null | undefined, pillIds: readonly string[]): QuickLiteral | null {
  if (!help || help.ok) return null;
  const reading = bare(help.literal_reading);
  const why = typeof help.literal_why === 'string' ? help.literal_why.replace(/\s+/gu, ' ').trim() : '';
  if (!reading || !why) return null;
  if (pillIds.length > 0 && pillIds.every((id) => (QUICK_LITERAL_SKIP_PILLS as readonly string[]).includes(id))) return null;
  const answer = lettersOnly(help.corrected ?? '');
  if (answer.length >= 4 && (lettersOnly(reading).includes(answer) || lettersOnly(why).includes(answer))) return null;
  return { reading, why };
}

/** "What you wrote reads as: ‘I caught sight of a lot of YouTube videos lately.’" */
export function quickLiteralLine(literal: QuickLiteral): string {
  return `${QUICK_LITERAL_LEAD} ‘${bare(literal.reading)}’`;
}
