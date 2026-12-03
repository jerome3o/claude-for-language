/**
 * 💬 Conversation helper — "is he searching for a word?" (docs/CONVERSATION_HELPER.md "Finding the word").
 *
 * Jerome (Dec 2026): "it would be good if it notices me struggling. A little Jev thing like 'is he struggling
 * to find a word?', then a quick Claude call with the transcript to generate what it thinks the word is … just
 * one word". Two halves, both on the device's clock and pure:
 *
 *  1. WHEN to ask Jev (`noteMyLine`): his own lines (or an unknown speaker's) are collected; Jev is asked ONE
 *     narrow question about them every JEV_INTERVAL_MS of new speech, or at once at the pause after a line
 *     with a struggle SIGNAL (`struggleSignals`: a filler 呃 / 嗯 / um, a restart "the… the…" / 我我, a clause
 *     broken off, English inside his Chinese). Never two checks within JEV_MIN_GAP_MS, none while a Jev-routed
 *     word search is cooling down (JEV_ROUTED_COOLDOWN_MS) or the hour's caps are used up.
 *  2. WHAT the answer does (`routeSearching`): Jev is a ROUTER, never a grade (docs/INSTANT_FEEDBACK.md). Only a
 *     strong "yes" (P(yes) ≥ JEV_YES_P) proceeds to the one small word-finding call; "partly" (or a weak yes)
 *     arms and waits for a second signal — another partly / yes within JEV_PARTLY_WINDOW_MS proceeds, and the
 *     next line of his is checked without waiting for the interval.
 *
 * The question is UNVALIDATED (no experiment yet): every check is logged (`conversation.word_search`) so it can
 * be measured. Lab port `core/…/conversation/Conversation.kt` (`ConversationSearching`), parity-tested.
 */
import { isHanCodePoint } from '../progress/known';
import { ENGLISH_FILLERS, englishWords, STRUGGLE_CONTEXT_MS, type AskKind, type TranscriptLine } from './struggle';

/** New speech from him this long (first unchecked line → now) asks Jev. */
export const JEV_INTERVAL_MS = 9_000;
/** Never two Jev checks closer than this. */
export const JEV_MIN_GAP_MS = 4_000;
/** At least this long between two Jev-routed word searches (and no Jev check in between). */
export const JEV_ROUTED_COOLDOWN_MS = 20_000;
/** At most this many Jev-routed word searches an hour. */
export const JEV_ROUTED_PER_HOUR = 8;
/** At most this many Jev checks an hour (one every ~10 s of non-stop talk). */
export const JEV_CHECKS_PER_HOUR = 360;
/** A "yes" this sure proceeds at once; a weaker one counts as "partly". */
export const JEV_YES_P = 0.6;
/** A "partly" is a first signal: a second partly / yes within this long proceeds. */
export const JEV_PARTLY_WINDOW_MS = 30_000;
/** Jev sees at most this many of the last lines (within STRUGGLE_CONTEXT_MS). */
export const JEV_CONTEXT_LINES = 6;
const HOUR_MS = 3_600_000;

/** The word-finding call answers "found" only at this confidence or more (Jev-routed: a higher bar). */
export const FIND_WORD_MIN_CONFIDENCE = 0.5;
export const FIND_WORD_MIN_CONFIDENCE_SEARCHING = 0.7;

export type StruggleSignal = 'filler' | 'restart' | 'unfinished' | 'english';

/** Hesitation sounds in Chinese speech (the recogniser writes them as these). */
export const ZH_FILLERS: readonly string[] = ['呃', '嗯', '额', '啊啊', '那个那个', '就是就是', '这个这个'];
const EN_HESITATIONS = new Set(['um', 'umm', 'uh', 'uhh', 'er', 'erm', 'hmm']);
const FILLERS = new Set(ENGLISH_FILLERS);
/** A line that ends on one of these, with no full stop, stopped mid-clause. */
const DANGLING_END = ['的', '一个', '那个', '这个', '个', '是', '在', '要', '想', '很', '把', '给', '跟', '和', '对', '有', '去', '用', '叫', '说'];
const SENTENCE_END = ['。', '？', '！', '?', '!', '.'];

function isHan(ch: string): boolean {
  return isHanCodePoint(ch.codePointAt(0)!);
}

/**
 * The deterministic struggle signals in one line of his, in a fixed order: filler · restart · unfinished ·
 * english. Cheap; they only decide WHEN Jev is asked, never whether a word pops.
 */
export function struggleSignals(text: string): StruggleSignal[] {
  const out: StruggleSignal[] = [];
  const chars = Array.from(text);
  const words = englishWords(text);
  const han = chars.filter(isHan);
  if (ZH_FILLERS.some((f) => text.includes(f)) || words.some((w) => EN_HESITATIONS.has(w))) out.push('filler');

  // A restart: the same 1–3 Han characters said twice in a row (我我, 我想我想), or the same English word
  // twice in a row ("the… the…"), or an ellipsis / dash cut.
  let restart = text.includes('…') || text.includes('...') || text.includes('——');
  const hanStr = chars.filter((c) => isHan(c) || c === '，' || c === ',').join('');
  const h = Array.from(hanStr);
  for (let n = 1; n <= 3 && !restart; n++) {
    for (let i = 0; i + 2 * n <= h.length; i++) {
      const a = h.slice(i, i + n).join('');
      const b = h.slice(i + n, i + 2 * n).join('');
      if (a !== b || !Array.from(a).every(isHan)) continue;
      // Real doubled words (看看, 谢谢, 妈妈, 常常…) are single characters said twice; count a doubled single
      // character only for pronouns and 那 / 这 (我我, 那那), where it is a stumble.
      if (n === 1 && !'我你他她它那这就'.includes(a)) continue;
      restart = true;
      break;
    }
  }
  for (let i = 0; i + 1 < words.length && !restart; i++) if (words[i] === words[i + 1] && words[i].length > 0) restart = true;
  if (restart) out.push('restart');

  // A clause broken off: no closing punctuation, and it ends on a word that needs more after it.
  const trimmed = text.trim();
  const last = Array.from(trimmed).pop() ?? '';
  const endsOpen = !SENTENCE_END.includes(last);
  if (han.length >= 2 && (last === '，' || last === ',' || (endsOpen && DANGLING_END.some((d) => trimmed.endsWith(d))))) out.push('unfinished');

  if (han.length > 0 && words.some((w) => w.length >= 2 && !FILLERS.has(w))) out.push('english');
  return out;
}

export interface SearchingState {
  /** When the first of his lines Jev hasn't seen was heard (null = none). */
  pending_since: number | null;
  /** How many such lines. */
  pending_lines: number;
  last_check_at: number | null;
  /** A "partly" (or weak yes) is waiting for a second signal since then. */
  partly_at: number | null;
  /** Jev checks in the last hour. */
  checks: number[];
  /** Jev-routed word searches in the last hour. */
  routed: number[];
}

export const EMPTY_SEARCHING: SearchingState = { pending_since: null, pending_lines: 0, last_check_at: null, partly_at: null, checks: [], routed: [] };

export type SearchingCheckReason = 'interval' | 'signal' | 'armed';

/** Why no check may run now (null = it may). */
export function searchingBlocked(state: SearchingState, at: number): 'gap' | 'cooldown' | 'cap' | null {
  const lastRouted = state.routed.length ? state.routed[state.routed.length - 1] : null;
  if (lastRouted !== null && at - lastRouted < JEV_ROUTED_COOLDOWN_MS) return 'cooldown';
  if (state.routed.filter((t) => at - t < HOUR_MS).length >= JEV_ROUTED_PER_HOUR) return 'cap';
  if (state.checks.filter((t) => at - t < HOUR_MS).length >= JEV_CHECKS_PER_HOUR) return 'cap';
  if (state.last_check_at !== null && at - state.last_check_at < JEV_MIN_GAP_MS) return 'gap';
  return null;
}

/**
 * One finished line of HIS (role me, or unknown when nobody is mapped). `explicit` = it was an explicit word
 * ask, answered on its own (no Jev). Returns whether to ask Jev now, and why.
 */
export function noteMyLine(
  state: SearchingState,
  text: string,
  at: number,
  explicit = false,
): { state: SearchingState; check: SearchingCheckReason | null } {
  const checks = state.checks.filter((t) => at - t < HOUR_MS);
  const routed = state.routed.filter((t) => at - t < HOUR_MS);
  const partly_at = state.partly_at !== null && at - state.partly_at <= JEV_PARTLY_WINDOW_MS ? state.partly_at : null;
  if (explicit) return { state: { ...state, checks, routed, partly_at, pending_since: null, pending_lines: 0 }, check: null };
  const pending_since = state.pending_since ?? at;
  const pending_lines = state.pending_lines + 1;
  const next: SearchingState = { ...state, checks, routed, partly_at, pending_since, pending_lines };
  if (searchingBlocked(next, at) !== null) return { state: next, check: null };
  const reason: SearchingCheckReason | null =
    struggleSignals(text).length > 0 ? 'signal' : partly_at !== null ? 'armed' : at - pending_since >= JEV_INTERVAL_MS ? 'interval' : null;
  if (reason === null) return { state: next, check: null };
  return { state: { ...next, pending_since: null, pending_lines: 0, last_check_at: at, checks: [...checks, at] }, check: reason };
}

export type JevSearchingChoice = 'yes' | 'partly' | 'no';

/**
 * Jev's answer → proceed to the word search or not. Only a strong yes proceeds by itself; partly (or a weak
 * yes) proceeds when another partly / yes came within JEV_PARTLY_WINDOW_MS, otherwise it arms; no disarms.
 * null (Jev failed / no key) changes nothing.
 */
export function routeSearching(
  state: SearchingState,
  answer: { choice: JevSearchingChoice; p_yes: number } | null,
  at: number,
): { state: SearchingState; proceed: boolean } {
  if (!answer) return { state, proceed: false };
  if (answer.choice === 'no') return { state: { ...state, partly_at: null }, proceed: false };
  const strong = answer.choice === 'yes' && answer.p_yes >= JEV_YES_P;
  const armed = state.partly_at !== null && at - state.partly_at <= JEV_PARTLY_WINDOW_MS;
  if (strong || armed) return { state: { ...state, partly_at: null, routed: [...state.routed, at] }, proceed: true };
  return { state: { ...state, partly_at: at }, proceed: false };
}

/** The lines Jev sees: the last JEV_CONTEXT_LINES within STRUGGLE_CONTEXT_MS. */
export function searchingContext(lines: readonly TranscriptLine[], now: number): TranscriptLine[] {
  return lines.filter((l) => now - l.at <= STRUGGLE_CONTEXT_MS).slice(-JEV_CONTEXT_LINES);
}

/** The English word he used inside his Chinese (the word search's hint), or null. */
export function englishHint(text: string): string | null {
  const words = englishWords(text).filter((w) => w.length >= 2 && !FILLERS.has(w));
  return words.length > 0 && words.length <= 3 ? words.join(' ') : null;
}

/** What the word search was asked: an explicit ask's kind, or `searching` (Jev-routed). */
export type FindWordKind = Extract<AskKind, 'how_say' | 'what_means'> | 'searching';

/**
 * The pop-up's line saying what it answers: "rocket → 火箭 huǒjiàn" for an English word, "报销 bàoxiāo —
 * to reimburse" for a Chinese word asked about, "Looking for this word?" when Jev guessed with no English hint.
 */
export function wordFoundWhy(kind: FindWordKind, target: string | null, word: { hanzi: string; pinyin: string; english: string }): string {
  const py = word.pinyin ? ` ${word.pinyin}` : '';
  if (target && /[a-z]/i.test(target)) return `${target} → ${word.hanzi}${py}`;
  if (kind === 'what_means') return `${word.hanzi}${py}${word.english ? ` — ${word.english}` : ''}`;
  return 'Looking for this word?';
}
