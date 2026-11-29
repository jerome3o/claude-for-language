/**
 * Instant feedback (docs/INSTANT_FEEDBACK.md): a ~0.1 s, ~$0.0001 read of something the learner said or wrote,
 * from TypeSafe's one-pass decision model Jev (worker `services/jev/`), used as a ROUTER, never as a grade.
 *
 * The experiment (docs/experiments/JEV.md, parts 1 and 2) found:
 * - a 3-way ✓ / ≈ / ✗ from Jev disagrees with Claude about 1 time in 3 — so it is NEVER shown as a verdict;
 * - its "bad" ends are reliable "not right" flags: understandable ≤ 2 (97% not right per Claude), errors =
 *   serious (97%), "a teacher would say it better" = yes (82%);
 * - `no_flag` (meaning yes ∧ P(better way) < 0.2) covers ~18–20% of answers at ~90% agreement with Claude's
 *   "right" — the only place an instant ✓ is allowed, and only where a wrong ✓ is cheap;
 * - "Clear" (understandable 4) is only ~72% a later ✓ — shown as "Clear · checking…" while Claude checks.
 *
 * This file is the pure part both apps follow: the signals the worker reads out of Jev's answers, the ROUTE
 * (`clean` / `flagged` / `unsure`) and its flags, the chips a surface shows, and the read card's "used it in
 * a sentence" rule. Lab port core `InstantFeedback.kt`, parity-tested (android-lab/parity/fixtures/instant-feedback.ts).
 */
import { noteKind } from '../progress/known';

// ============ Surfaces ============

/**
 * Where an instant read is asked for. Each has its own question context in the worker's rubric
 * (worker/src/services/jev/rubric.ts):
 * - `read_sentence`: a read card (中文 → meaning) whose take used the card's word in a sentence of his own;
 * - `sentence_making`: a lesson's "make your own sentence with these words";
 * - `translate`: an English → Chinese answer (lesson translate / listen_translate, the Sentence round);
 * - `oral`: an answer said aloud to a question (oral_expression).
 */
export const INSTANT_SURFACES = ['read_sentence', 'sentence_making', 'translate', 'oral'] as const;
export type InstantSurface = (typeof INSTANT_SURFACES)[number];

export function isInstantSurface(v: unknown): v is InstantSurface {
  return typeof v === 'string' && (INSTANT_SURFACES as readonly string[]).includes(v);
}

// ============ Signals ============

export type InstantMeaning = 'yes' | 'partly' | 'no';
export type InstantErrors = 'none' | 'minor' | 'serious';
/** sentence_making only: how the target words are used (the WORST word — one question per word). */
export type InstantTarget = 'correct' | 'misused' | 'missing';
export const INSTANT_TARGETS: readonly InstantTarget[] = ['correct', 'misused', 'missing'];

/** What Jev's five answers say, normalised (worker `readJevSignals`). Scales: 1 = worst, 4 = best. */
export interface InstantSignals {
  /** Does it say what was asked / make sense and fit the task? */
  meaning: InstantMeaning;
  /** P(meaning = yes), 0–1. */
  p_meaning_yes: number;
  /** Would a native speaker understand it? 1 couldn't · 2 only with effort · 3 clear despite slips · 4 fully clear. */
  understandable: 1 | 2 | 3 | 4;
  /** Would a native speaker say it this way? 1 never · 2 a learner's phrasing · 3 acceptable · 4 exactly. */
  natural: 1 | 2 | 3 | 4;
  /** Any grammar / word-choice error? */
  errors: InstantErrors;
  /** P(a teacher would suggest a better way to say it), 0–1. */
  p_better: number;
  /**
   * sentence_making only (docs/experiments/JEV.md Part 3): the worst of Jev's per-target-word questions ("is 定下来
   * used, and used right, for this task?"). Absent on every other surface and on reads cached before it existed.
   */
  target?: InstantTarget;
}

/**
 * The flags, each one of the experiment's reliable "not right" ends (never a ✓):
 * - `meaning_off`: meaning = no (0% right per Claude);
 * - `word_missing` / `word_misused` (sentence_making): a target word missing / used wrongly — Part 3: the Coach
 *   called all 7 such answers not right;
 * - `hard_to_follow`: understandable ≤ 2 (97% not right);
 * - `something_off`: errors = serious (97% not right);
 * - `more_natural`: P(better way) ≥ 0.5 (82% not right) or natural ≤ 2 (91%).
 * In this order: the most important first.
 */
export const INSTANT_FLAGS = ['meaning_off', 'word_missing', 'hard_to_follow', 'something_off', 'word_misused', 'more_natural'] as const;
export type InstantFlag = (typeof INSTANT_FLAGS)[number];

/**
 * - `clean`: no flag and the experiment's `no_flag` gate (meaning yes ∧ P(better) < 0.2) — about 9 in 10 of these
 *   Claude also calls right; an instant ✓ only where the surface allows one;
 * - `flagged`: at least one flag — offer the improvement (Claude's fix, the Coach);
 * - `unsure`: neither — say nothing final; a surface with a Claude check waits for it.
 */
export type InstantRoute = 'clean' | 'flagged' | 'unsure';

export interface InstantResult {
  route: InstantRoute;
  flags: InstantFlag[];
  signals: InstantSignals;
}

/** The `no_flag` gate's P(better way) threshold (docs/experiments/JEV.md Part 2, declared before the run). */
export const INSTANT_CLEAN_MAX_P_BETTER = 0.2;
/** P(better way) at or above which "Could be more natural" is flagged. */
export const INSTANT_BETTER_FLAG_P = 0.5;

/** The flags these signals raise, most important first. */
export function instantFlags(s: InstantSignals): InstantFlag[] {
  const out: InstantFlag[] = [];
  if (s.meaning === 'no') out.push('meaning_off');
  if (s.target === 'missing') out.push('word_missing');
  if (s.understandable <= 2) out.push('hard_to_follow');
  if (s.errors === 'serious') out.push('something_off');
  if (s.target === 'misused') out.push('word_misused');
  if (s.p_better >= INSTANT_BETTER_FLAG_P || s.natural <= 2) out.push('more_natural');
  return out;
}

/** Signals → the route and its flags. A flag always wins over the clean gate. */
export function instantRoute(s: InstantSignals): InstantResult {
  const flags = instantFlags(s);
  const route: InstantRoute = flags.length > 0
    ? 'flagged'
    : s.meaning === 'yes' && s.p_better < INSTANT_CLEAN_MAX_P_BETTER ? 'clean' : 'unsure';
  return { route, flags, signals: s };
}

/** A stored / received result checked field by field (null = not one). */
export function parseInstantResult(raw: unknown): InstantResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = (raw as { signals?: unknown }).signals;
  if (!s || typeof s !== 'object') return null;
  const x = s as Record<string, unknown>;
  const lvl = (v: unknown): 1 | 2 | 3 | 4 | null => (v === 1 || v === 2 || v === 3 || v === 4 ? v : null);
  const p = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);
  const meaning = x.meaning === 'yes' || x.meaning === 'partly' || x.meaning === 'no' ? x.meaning : null;
  const errors = x.errors === 'none' || x.errors === 'minor' || x.errors === 'serious' ? x.errors : null;
  const understandable = lvl(x.understandable);
  const natural = lvl(x.natural);
  const pm = p(x.p_meaning_yes);
  const pb = p(x.p_better);
  if (!meaning || !errors || !understandable || !natural || pm === null || pb === null) return null;
  const target = (INSTANT_TARGETS as readonly unknown[]).includes(x.target) ? x.target as InstantTarget : null;
  // The route is always re-derived: a rule changed since the result was stored applies to it too.
  return instantRoute({ meaning, p_meaning_yes: pm, understandable, natural, errors, p_better: pb, ...(target ? { target } : {}) });
}

// ============ What a surface shows ============

export type InstantChipTone = 'good' | 'flag' | 'neutral';

export interface InstantChip {
  id: 'natural' | 'clear' | 'mostly_clear' | InstantFlag;
  label: string;
  tone: InstantChipTone;
}

/** The chips' words. */
export const INSTANT_CHIP_LABEL: Record<InstantChip['id'], string> = {
  natural: 'Natural',
  clear: 'Clear',
  mostly_clear: 'Mostly clear',
  meaning_off: 'Doesn’t quite make sense',
  word_missing: 'A target word is missing',
  hard_to_follow: 'Hard to follow',
  something_off: 'Something’s off',
  word_misused: 'Check the target word',
  more_natural: 'Could be more natural',
};

/** While Claude's own check of the same answer runs (a surface with a Claude grade): "Clear · checking…". */
export const INSTANT_CHECKING_SUFFIX = ' · checking…';
export const INSTANT_SAY_BETTER_LABEL = '✨ Say it better';
export const INSTANT_COACH_LABEL = 'Open in Coach';
export const INSTANT_MORE_LABEL = 'More ▸';
/** The one-line hint on a read card's question side, the first few times. */
export const INSTANT_SENTENCE_TIP = 'Tip: say the word in a sentence for feedback';
/** The read card's "You said" chip when the word was used in a sentence. */
export const INSTANT_USED_IN_SENTENCE = 'Used in a sentence';

/** At most this many flag chips at once (the most important first). */
export const INSTANT_MAX_CHIPS = 2;

export interface InstantView {
  chips: InstantChip[];
  /** Offer ✨ Say it better (Claude rewrites his sentence minimally): a flag, or unsure. */
  improve: boolean;
  /** Open in Coach: `button` beside Say it better, `quiet` = a small "More ▸" link (a clean read), null = none. */
  coach: 'button' | 'quiet' | null;
  /** The instant ✓ counts as the final word (only `clean`, only on a surface that allows it). */
  final: boolean;
  /** What a screen reader says for the line. */
  label: string;
}

/**
 * The line a surface shows for an instant result. `claudeChecking`: the surface's own Claude check of the same
 * answer is running (then "Clear" says "· checking…", and nothing is final); `allowFinal`: a wrong ✓ is cheap
 * here (practice), so `clean` may be the final word.
 */
export function instantView(result: InstantResult | null, opts: { claudeChecking?: boolean; allowFinal?: boolean } = {}): InstantView | null {
  if (!result) return null;
  const checking = !!opts.claudeChecking;
  const suffix = checking ? INSTANT_CHECKING_SUFFIX : '';
  const chip = (id: InstantChip['id'], tone: InstantChipTone, withSuffix = false): InstantChip => ({
    id, tone, label: INSTANT_CHIP_LABEL[id] + (withSuffix ? suffix : ''),
  });
  let chips: InstantChip[];
  let improve: boolean;
  let coach: InstantView['coach'];
  if (result.route === 'flagged') {
    chips = result.flags.slice(0, INSTANT_MAX_CHIPS).map((f) => chip(f, 'flag'));
    improve = true;
    coach = 'button';
  } else if (result.route === 'clean') {
    chips = [chip(checking ? 'clear' : 'natural', checking ? 'neutral' : 'good', checking)];
    improve = false;
    coach = 'quiet';
  } else {
    chips = [chip(result.signals.understandable === 4 ? 'clear' : 'mostly_clear', 'neutral', checking)];
    improve = !checking;
    coach = checking ? null : 'button';
  }
  const final = result.route === 'clean' && !checking && !!opts.allowFinal;
  return { chips, improve, coach, final, label: chips.map((c) => c.label).join(', ') };
}

/** The "problem" Claude's fix is told about (sentence-fix's `problem`), from the flags. '' = none named. */
export function instantFixProblem(result: InstantResult | null): string {
  if (!result) return '';
  const parts: string[] = [];
  for (const f of result.flags) {
    if (f === 'meaning_off') parts.push('it does not quite make sense as a whole');
    else if (f === 'word_missing') parts.push('a target word is missing');
    else if (f === 'word_misused') parts.push('a target word is not used the way a native speaker would use it here');
    else if (f === 'hard_to_follow') parts.push('a native speaker would find it hard to follow');
    else if (f === 'something_off') parts.push('it has a grammar or word-choice error');
    else parts.push('a native speaker would say it more naturally');
  }
  if (!parts.length) return 'make it sound the way a native speaker would say it';
  return parts.join('; ');
}

// ============ The read card: the word used in a sentence ============

/** At least this many MORE Chinese characters than the word make a take a sentence attempt. */
export const SENTENCE_ATTEMPT_EXTRA_CHARS = 2;
/** The tip shows on at most this many read cards (per device), and never again once he used a word in a sentence. */
export const SENTENCE_TIP_SHOWS = 5;

const HAN_ALL = /\p{Script=Han}/gu;
function hanCount(text: string): number {
  return (text.match(HAN_ALL) ?? []).length;
}

/**
 * Did he use the card's WORD in a sentence of his own? A read card (hanzi → meaning) of a word (1–4 Chinese
 * characters, no sentence punctuation — `noteKind`), a take that isn't a plain match but contains the word (by
 * hanzi or by sound: `compareTranscription`'s `containsExpected`, homophone-aware) and has at least
 * `SENTENCE_ATTEMPT_EXTRA_CHARS` more Chinese characters than the word. Then the reading counts as a match
 * ("✓ Used in a sentence") and the sentence gets an instant read.
 */
export function isSentenceAttempt(args: {
  cardType: string;
  hanzi: string;
  transcript: string;
  comparison: { isMatch: boolean; containsExpected: boolean } | null | undefined;
}): boolean {
  const c = args.comparison;
  if (args.cardType !== 'hanzi_to_meaning' || !c || c.isMatch || !c.containsExpected) return false;
  if (noteKind(args.hanzi) !== 'word') return false;
  return hanCount(args.transcript) >= hanCount(args.hanzi) + SENTENCE_ATTEMPT_EXTRA_CHARS;
}

/** Does the read card's question side show the tip? `shown` = read cards it was shown on, `used` = ever made a sentence attempt. */
export function sentenceTipShows(shown: number, used: boolean): boolean {
  return !used && shown < SENTENCE_TIP_SHOWS;
}

/** The instant request's task line for a read card's word (what Jev and Claude's fix are told). */
export function readSentenceTask(hanzi: string, english: string | null | undefined): string {
  const meaning = (english ?? '').trim();
  return meaning ? `Use ${hanzi.trim()} (${meaning}) in a sentence of your own.` : `Use ${hanzi.trim()} in a sentence of your own.`;
}
