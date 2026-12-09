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
 * - "Clear" (understandable 4) is only ~72% a later ✓ — so it was shown as "Clear · checking…" while Claude checked;
 *   since Nov 2026 a read with nothing wrong shows NOTHING (`isQuietInstant`): silence means it's fine, Claude's card
 *   (where there is one) is the word.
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
 * - `oral`: an answer said aloud to a question (oral_expression);
 * - `coach_check`: a sentence of his own sent to the Coach (✏️ Check, ⚡ Quick check) — no task; `prompt_en` = the English
 *   he meant, when given. Also asks the issue-type questions (issues.ts).
 */
export const INSTANT_SURFACES = ['read_sentence', 'sentence_making', 'translate', 'oral', 'coach_check'] as const;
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
/**
 * The instant line's coach link (Dec 2026: a small text link inside the expanded better version — never a big button;
 * Jerome: "I don't like how big the 'say it more naturally' and the 'open coach' buttons are").
 */
export const INSTANT_COACH_LABEL = 'Open in Coach ›';
/** The expanded better version's label. */
export const INSTANT_BETTER_LABEL = 'A better way to say it';
/** The first chip's glyph once the better version is ready (it was ≈ / nothing, then a tiny spinner while it was made). */
export const INSTANT_BETTER_READY_GLYPH = '✨';
/** The read card's "You said" chip when the word was used in a sentence. */
export const INSTANT_USED_IN_SENTENCE = 'Used in a sentence';

/** At most this many flag chips at once (the most important first). */
export const INSTANT_MAX_CHIPS = 2;

export interface InstantView {
  /**
   * Nothing to say (Jerome, Nov 2026: "absence of other things means that I said the thing well"): a clean read, or
   * an unsure one that is fully clear with no error (meaning yes, understandable 4, errors none, no flag). The surface
   * shows NOTHING — no chip, no ✨ Say it better, no Coach — so the green "You said" box stands alone; while Claude
   * checks the same answer, nothing either (Claude's card is the word). `chips` is then [].
   */
  quiet: boolean;
  chips: InstantChip[];
  /**
   * Make the better version AUTOMATICALLY (the small model rewrites his sentence minimally, no tap — Dec 2026, Jerome:
   * "if that gets flagged, we should automatically spin up Haiku to generate a more natural version"): a flag, or unsure
   * with something small — never while Claude checks the same answer.
   */
  better: boolean;
  /**
   * The small "Open in Coach ›" text link inside the expanded better version (`link`), or none (null). Never a big
   * button (Dec 2026). The card's ⋯ → Sentence coach still opens it on a quiet read.
   */
  coach: 'link' | null;
  /** The instant ✓ counts as the final word (only `clean`, only on a surface that allows it). */
  final: boolean;
  /** What a screen reader says for the line. */
  label: string;
}

/**
 * Nothing wrong was found (`InstantView.quiet`): route `clean`, or route `unsure` that is fully clear — meaning yes,
 * understandable 4, errors none (no flag, by being unsure). Minor errors, understandable 3 or meaning "partly" still say
 * "Mostly clear" with ✨ Say it better / the Coach: there is something small to look at.
 */
export function isQuietInstant(result: InstantResult | null): boolean {
  if (!result || result.route === 'flagged') return false;
  if (result.route === 'clean') return true;
  const s = result.signals;
  return s.meaning === 'yes' && s.understandable === 4 && s.errors === 'none';
}

/**
 * The line a surface shows for an instant result. `claudeChecking`: the surface's own Claude check of the same
 * answer is running (then "Mostly clear" says "· checking…", and nothing is final); `allowFinal`: a wrong ✓ is cheap
 * here (practice), so `clean` may be the final word. A quiet read (`isQuietInstant`) shows nothing at all.
 */
export function instantView(result: InstantResult | null, opts: { claudeChecking?: boolean; allowFinal?: boolean } = {}): InstantView | null {
  if (!result) return null;
  const checking = !!opts.claudeChecking;
  const suffix = checking ? INSTANT_CHECKING_SUFFIX : '';
  const chip = (id: InstantChip['id'], tone: InstantChipTone, withSuffix = false): InstantChip => ({
    id, tone, label: INSTANT_CHIP_LABEL[id] + (withSuffix ? suffix : ''),
  });
  const quiet = isQuietInstant(result);
  let chips: InstantChip[];
  let better: boolean;
  let coach: InstantView['coach'];
  if (result.route === 'flagged') {
    chips = result.flags.slice(0, INSTANT_MAX_CHIPS).map((f) => chip(f, 'flag'));
    better = !checking;
    coach = checking ? null : 'link';
  } else if (quiet) {
    // Silence means it's fine: the green "You said" box alone (the card's ⋯ → Sentence coach is still there).
    chips = [];
    better = false;
    coach = null;
  } else {
    // Unsure with something small (a minor error, understandable 3, meaning "partly").
    chips = [chip('mostly_clear', 'neutral', checking)];
    better = !checking;
    coach = checking ? null : 'link';
  }
  const final = result.route === 'clean' && !checking && !!opts.allowFinal;
  return { quiet, chips, better, coach, final, label: chips.map((c) => c.label).join(', ') };
}

/**
 * Where the automatic better version is (docs/INSTANT_FEEDBACK.md "The better version, automatically"): `none` = not
 * asked (offline, no fix request, a quiet read), `loading` = the small model is rewriting it, `ready` = there is one,
 * `same` = it found nothing to change, `failed` = it couldn't (busy, declined, offline on the way).
 */
export type InstantBetterStatus = 'none' | 'loading' | 'ready' | 'same' | 'failed';

/**
 * The glyph in front of a chip. Only the FIRST chip carries the better version's state: a tiny spinner while it is
 * made (`spinner`), ✨ once it is ready (tap the pill / the grey line to expand it); otherwise — and on every other
 * chip, and when it found nothing or failed — the tone's own glyph: ≈ a flag, ✓ good, nothing for a neutral chip.
 */
export function instantChipLead(tone: InstantChipTone, better: InstantBetterStatus, first: boolean): 'spinner' | '✨' | '≈' | '✓' | '' {
  if (first && better === 'loading') return 'spinner';
  if (first && better === 'ready') return INSTANT_BETTER_READY_GLYPH;
  return tone === 'good' ? '✓' : tone === 'flag' ? '≈' : '';
}

// ============ The sentence's tone (word ✓, sentence ✓ / ≈ / ✗) ============

/**
 * A word used in a sentence of his own has TWO verdicts (Jerome, Nov 2026, on 方面: he said 学习方面他很聪明 for the
 * picked example 他在学习方面很聪明 and the box went fully green — "I got the WORD right but didn't really say the
 * sentence right … green around the word, but orange or red around the sentence"):
 *
 * - the WORD: the card's word was said (`isSentenceAttempt` / `isProductionSentenceAttempt`) — a small green
 *   "✓ 方面" pill, and the card counts it right as before (the rating, Hard mode, the homework pass are unchanged);
 * - the SENTENCE (`sentenceTone`), the colour of the whole "You said" box:
 *   - `right` ✓ green: one of the note's example sentences said (`matchesExampleSentence` — no instant read at all), or a
 *     read with nothing wrong (`isQuietInstant`: clean, or fully clear with no error) — nothing else is shown;
 *   - `close` ≈ yellow: understandable but not good Chinese — a minor error, understandable 3, meaning "partly" (a
 *     paraphrase that drops or changes part of the picked example), or a soft / grammar flag (Could be more natural,
 *     Something's off = errors serious, Check the target word);
 *   - `wrong` ✗ red: it doesn't make sense — Doesn't quite make sense (meaning no), Hard to follow (understandable ≤ 2),
 *     A target word is missing. A serious grammar error in a sentence that is still understandable stays ≈: Jerome's
 *     line is "understandable but not good Chinese → orange, made no sense → red";
 *   - `checking` (blue, dots): the instant read is on its way — never green before something said it's fine;
 *   - `unknown` (grey, no icon): no read (offline, a failure, no key) — the word pill alone says what is known.
 *
 * A re-ordering alone never makes it red: that is the instant read's call (natural Chinese word order is fine).
 */
export type SentenceTone = 'right' | 'close' | 'wrong' | 'checking' | 'unknown';

/** The flags that make the sentence ✗ (it doesn't make sense); every other flag is ≈. */
export const SENTENCE_WRONG_FLAGS: readonly InstantFlag[] = ['meaning_off', 'word_missing', 'hard_to_follow'];

export function sentenceTone(args: {
  /** He said one of the note's example sentences (`matchesExampleSentence`). */
  exampleMatch: boolean;
  /** The instant read (null = none yet / none at all). */
  result: InstantResult | null;
  /** A read is on its way. */
  reading: boolean;
}): SentenceTone {
  if (args.exampleMatch) return 'right';
  const r = args.result;
  if (!r) return args.reading ? 'checking' : 'unknown';
  if (r.flags.some((f) => SENTENCE_WRONG_FLAGS.includes(f))) return 'wrong';
  return isQuietInstant(r) ? 'right' : 'close';
}

/** The sentence chip's words (with an icon — ✓ / ≈ / ✗ / dots / none — so no tone relies on colour alone). */
export const SENTENCE_TONE_CHIP: Record<SentenceTone, string> = {
  right: 'Good sentence',
  close: 'Sentence could be better',
  wrong: 'Sentence unclear',
  checking: 'Checking the sentence…',
  unknown: 'Used in a sentence',
};
/** The chip when he said one of the note's examples. */
export const SENTENCE_TONE_EXAMPLE_CHIP = 'Matches the example';

/** The sentence chip's icon: check | approx | close | checking | none. */
export const SENTENCE_TONE_ICON: Record<SentenceTone, 'check' | 'approx' | 'close' | 'checking' | 'none'> = {
  right: 'check', close: 'approx', wrong: 'close', checking: 'checking', unknown: 'none',
};

export function sentenceToneChip(tone: SentenceTone, exampleMatch: boolean): string {
  return tone === 'right' && exampleMatch ? SENTENCE_TONE_EXAMPLE_CHIP : SENTENCE_TONE_CHIP[tone];
}

/** The word pill inside the box: "✓ 方面" (the word was said — the card's own verdict). */
export function sentenceWordPill(word: string): string {
  return `✓ ${word.trim()}`;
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

/** The instant request's task line for a read card's word (what Jev and Claude's fix are told). */
export function readSentenceTask(hanzi: string, english: string | null | undefined): string {
  const meaning = (english ?? '').trim();
  return meaning ? `Use ${hanzi.trim()} (${meaning}) in a sentence of your own.` : `Use ${hanzi.trim()} in a sentence of your own.`;
}
