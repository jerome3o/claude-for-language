/**
 * Claude's check of a sentence the learner MADE (sentence_making; docs/STUDY_SESSION.md "Sentence making: an honest
 * verdict"). Jerome said 我本来要去健身馆，但是我学中文。 for 本来 + 要 and got a green "✓ Natural and correct" over an
 * explanation saying the second half didn't follow and 健身馆 is usually 健身房. So:
 *
 * 1. **Three grades**, not right / wrong:
 *    - `right` (green ✓) — natural, every target word used well;
 *    - `needs_work` (orange ≈) — the target words are used right, but the sentence has a real problem elsewhere: it
 *      doesn't make sense or hang together, a wrong word, a grammar slip;
 *    - `wrong` (red ✗) — a target word misused or missing.
 *    Scored like the answer check's "almost": only `right` counts as right first time; needs_work comes back in the
 *    lesson's retry round / revision.
 * 2. **Coherent** — the grade agrees with the words: a `right` whose headline / reason / more names a problem ("but",
 *    "should", "usually X", "unnatural"…) is `needs_work` (`guardSentenceGrade`); a word that isn't in the sentence is
 *    never "used" (→ `wrong`). Applied by the worker before it answers AND by both apps on what they get
 *    (`sentenceCheckView`), so an older cached answer can't show green over a correction either.
 * 3. **Slim** — one headline line, at most one short reason line, the fuller text only behind "More ▸" when it adds
 *    something; when that text holds the reason (a cut "…" line), More ▸ opens it IN PLACE of the reason line, so the
 *    reason is never read twice (`moreIncludesReason`). No corrected sentence in the first call (fast): a `fixable` flag only.
 * 4. **Iterate** — 🎤 Try again (a new sentence, re-checked the same way, practice only) and ✨ Show a fixed version
 *    (a second small call that fixes HIS sentence with minimal edits, cached per exercise + sentence).
 *
 * Pure; the Lab port is core `SentenceCheck.kt`, parity-tested (android-lab/parity/fixtures/sentence-check.ts).
 */
import { normalizeHanziAnswer, sentenceUsesWord } from './answer-check';
import { punctuationComplaint } from './answerCheck';
import { scrubSpokenTranscript } from '../cards/answer';
import { digitsToHanzi } from '../text/numberHanzi';
import { RESULT_STATE_ICON } from '../study/resultState';
import type { LessonSentence } from './types';

/**
 * v1 = correct / minor / incorrect + comment + a corrected sentence; v2 = the grades, headline, reason, fixable;
 * v3 = ONE checker with the Coach (Sonnet, the Coach's rubric + the exercise), the minimal correction back with the
 * grade, the instant pills reviewed, punctuation never a problem (Jerome's 除非…否则 "missing comma", Nov 2026);
 * v4 = transcription slips: the card's word put back, the transcript's pinyin given, a same-sound "correction" is no issue;
 * v5 = a target word heard as same-syllable characters (even another tone: 住的里 for 住得离) counts as used; the lesson's lean output.
 */
export const SENTENCE_CHECK_VERSION = 5;
/**
 * v2 = the fix is told what the check found wrong (a fix made without it may only re-punctuate); v3 = the check's own
 * correction; v4 = transcription slips (a fix that only swaps same-sounding characters is no fix).
 */
export const SENTENCE_FIX_VERSION = 4;
/** The exercise type a check / fix is cached under (the answer checks' table, `lesson_answer_checks`). */
export const SENTENCE_CHECK_CACHE_TYPE = 'sentence_making';
export const SENTENCE_FIX_CACHE_TYPE = 'sentence_making_fix';

export type SentenceGrade = 'right' | 'needs_work' | 'wrong';
export const SENTENCE_GRADES: readonly SentenceGrade[] = ['right', 'needs_work', 'wrong'];
export type SentenceTone = 'good' | 'warn' | 'bad';
/**
 * The judged-result state every "how did I do" surface shares (right ✓ · close ≈ · wrong ✗ — shared/study/resultState.ts,
 * the same icon and colour as every other result): needs_work IS close, the same ≈ and colour as an
 * answer check's "almost". The apps colour a grade by this, never by a style of its own.
 */
export type SentenceResultState = 'right' | 'close' | 'wrong';
export function sentenceResultState(grade: SentenceGrade): SentenceResultState {
  return grade === 'right' ? 'right' : grade === 'needs_work' ? 'close' : 'wrong';
}

/** Claude's feedback on a sentence the learner made (stored in the attempt as `answer.feedback`). */
export interface SentenceFeedback {
  /** Legacy (older apps read it): right → correct, needs_work → minor, wrong → incorrect. */
  verdict: 'correct' | 'minor' | 'incorrect';
  /** The grade (v2); absent on a v1 check — `sentenceGradeOf` derives it. */
  grade?: SentenceGrade;
  /** One short line: what's right and the one thing to change. */
  headline?: string;
  /** At most one short line: why. */
  reason?: string;
  /** The fuller explanation, only when it adds something. */
  more?: string;
  /** Claude can fix his sentence with small edits (✨ Show a fixed version). */
  fixable?: boolean;
  /** Did the sentence use every target word (in a sense that fits)? */
  uses_all_words: boolean;
  /** v1 and v3: his sentence minimally corrected (v3: by the same call as the grade — ✨ Show a fixed version shows it at once). */
  corrected?: LessonSentence;
  /** Legacy (older apps show it): headline + reason. */
  comment: string;
  /**
   * v3: what the check says is wrong, one entry per problem (empty = nothing to fix). When present, the grade's
   * coherence comes from it — never from reading the prose (`sentenceCheckView`).
   */
  issues?: SentenceIssue[];
}

/** His sentence fixed with minimal edits (✨ Show a fixed version). */
export interface SentenceFix {
  hanzi: string;
  pinyin?: string;
  english?: string;
  /** One short line: what changed and why (optional; older cached fixes have none). */
  why?: string;
}

export const SENTENCE_CHECK_LIMITS = { headline: 100, reason: 220, more: 500, line: 110, sentence: 300, words: 6 } as const;

// ============ Copy ============

export const SENTENCE_TRY_AGAIN_LABEL = 'Try again';
export const SENTENCE_SHOW_FIX_LABEL = 'Show a fixed version';
export const SENTENCE_FIX_LABEL = 'Fixed';
export const SENTENCE_SAY_FIX_LABEL = 'Say it';
export const SENTENCE_MORE_LABEL = 'More';
export const SENTENCE_EXAMPLE_TOGGLE = 'Example sentence';
export const SENTENCE_FIXING_LINE = 'Fixing your sentence…';
export const SENTENCE_FIX_OFFLINE = 'A fixed version needs a connection — try again when you’re online.';
export const SENTENCE_FIX_FAILED = 'Claude couldn’t fix this one — try saying it another way.';
export const SENTENCE_RETRY_OFFLINE = 'Claude can’t check it offline — compare it with the example.';
export const SENTENCE_RETRY_NOTE = 'Practice — your first answer is the one that counts';
export const SENTENCE_SELF_CHECK = 'Is your sentence grammatical, and does it use every word?';
export const SENTENCE_SELF_CHECK_HANDWRITTEN = 'Compare with the example — is your sentence right, and does it use every word?';
export const SENTENCE_RIGHT_HEADLINE = 'Natural and correct';
export const SENTENCE_MISSING_WORD_HEADLINE = 'Use every target word';
export const SENTENCE_WRONG_HEADLINE = 'Not quite — check how the target words are used';
/** Not right → straight into the Coach, seeded with THIS check (no second Claude call, no other verdict). */
export const SENTENCE_OPEN_COACH_LABEL = 'Open in Coach';
export const SENTENCE_OPEN_COACH_HINT = 'Ask Claude why, or try another way';
export const SENTENCE_OPEN_COACH_OFFLINE = 'The Coach needs a connection.';

/** Is the Coach offered under this check (anything but a ✓)? */
export function sentenceCoachOffered(view: Pick<SentenceCheckView, 'right'>): boolean {
  return !view.right;
}

// ============ What the checks read: the transcript rules ============

/**
 * The rules every check of a made sentence states — Claude's check (the lesson's and the Coach's: the same core) and
 * Jev's instant read — so a spoken sentence is read the same way everywhere. One text, in one place.
 */
export const SENTENCE_TRANSCRIPT_RULES: readonly string[] = [
  'Punctuation is NEVER a mistake: never judge, mention or ask for a comma, a full stop, a pause or a sentence break. A spoken sentence reaches you with the recogniser\'s punctuation removed — read it as ONE continuous utterance (除非我爸爸妈妈搬到英国去否则我不会住在伦敦 is a perfect sentence).',
  'Fillers (嗯, 呃, 那个, 就是), a restart or a repeated word are not mistakes.',
  // Transcription slips (docs/INSTANT_FEEDBACK.md): Jerome said 煸 biān, the recogniser wrote 编, the fix "changed 编 to 煸".
  'A spoken sentence is an automatic speech-recognition transcript (its pinyin with tones is given when known). A character that sounds exactly like a more plausible one — the same syllable AND tone (编 for 煸 biān, 在/再, 他/她, 的/得/地, 做/作) — is a transcription error, the recogniser\'s, not the learner\'s: read the sentence as that plausible reading (the target word, when it sounds like it) and judge THAT. Never mention, "correct" or penalise such a swap, and never list it as a change or an issue.',
  'A 儿 the recogniser added or dropped (一点 / 一点儿, 哪 / 哪儿, 玩 / 玩儿) is never a mistake.',
  // Jerome, Dec 2026: 住得离 said, the recogniser wrote 住的里 — "Check the target word" and both word chips went red.
  'In a spoken sentence, a TARGET WORD written as other characters with the same syllables — even with another tone (住的 for 住得, 里 for 离) — standing where the word belongs is the recogniser\'s: count the target word as used, with its own meaning; never call it missing or misused for that.',
  'Numbers written as digits (3, 2026) are the same as the characters.',
  'Judge the words, grammar, word order and meaning only.',
];

/** Hesitation sounds dropped from a spoken sentence before any check reads it (never words: 那个 / 就是 stay). */
const SPOKEN_FILLERS = /嗯+|呃+|(?<![A-Za-z])(?:um+|uh+|erm+)(?![A-Za-z])/giu;

/**
 * The sentence every check reads (Claude's, Jev's, the cache key's): punctuation ALWAYS removed — it is never graded,
 * and a take whose `input` didn't say "spoken" (an older app) must not be marked for the recogniser's commas — and,
 * for a spoken / edited take, the hesitation sounds (嗯, 呃) dropped.
 */
export function sentenceCheckAnswer(text: string, input?: string | null): string {
  const scrubbed = scrubSpokenTranscript(text ?? '');
  if (input !== 'spoken' && input !== 'edited') return scrubbed;
  return scrubbed.replace(SPOKEN_FILLERS, ' ').replace(/\s+/g, ' ').replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu, '$1').trim();
}

/** A line about a pause (on top of the answer checks' punctuation words). */
const PAUSE_LINE = /(?<![A-Za-z0-9_])(?:pause|pauses|pausing|paused)(?![A-Za-z0-9_])/i;

/**
 * Every line of a not-right check is only about punctuation / a pause / a sentence break: nothing a learner can learn
 * from — never a reason for needs_work (on a typed sentence too, conservatively). Empty lines don't count; at least one
 * line must say it.
 */
export function punctuationOnlyProblem(lines: ReadonlyArray<string | null | undefined>): boolean {
  const said = lines.map((l) => (l ?? '').trim()).filter(Boolean);
  return said.length > 0 && said.every((l) => punctuationComplaint(l) || PAUSE_LINE.test(l));
}

/** The grade's mark: icon + tone + a word for screen readers (never colour alone). */
export function sentenceGradeChip(grade: SentenceGrade): { icon: string; tone: SentenceTone; label: string } {
  switch (grade) {
    case 'right': return { icon: RESULT_STATE_ICON.right, tone: 'good', label: 'Right' };
    case 'needs_work': return { icon: RESULT_STATE_ICON.close, tone: 'warn', label: 'Nearly' };
    default: return { icon: RESULT_STATE_ICON.wrong, tone: 'bad', label: 'Not quite' };
  }
}

/** "本来 and 要", "a, b and c"; more than three → "The target words". */
export function targetWordsPhrase(words: readonly string[]): string {
  const ws = words.map((w) => w.trim()).filter(Boolean);
  if (ws.length === 0 || ws.length > 3) return 'The target words';
  if (ws.length === 1) return ws[0];
  return `${ws.slice(0, -1).join(', ')} and ${ws[ws.length - 1]}`;
}

/** The needs_work headline when Claude's own line didn't say what to change: "本来 and 要 used right — one thing to fix". */
export function needsWorkHeadline(words: readonly string[]): string {
  return `${targetWordsPhrase(words)} used right — one thing to fix`;
}

// ============ The coherence guard ============

// English words matched with explicit ASCII edges (never `\b`), so the Lab's Java regexes agree character for character.
const W = (words: string) => `(?<![A-Za-z0-9_])(?:${words})(?![A-Za-z0-9_])`;

/** Praise that only LOOKS like a problem ("nothing to fix", "no mistakes", "not wrong"), removed before looking for one. */
const PRAISE = new RegExp(W([
  'nothing to (?:fix|change|correct)', 'no need to (?:fix|change)', 'no (?:real )?(?:mistakes?|errors?|problems?|issues?|fix(?:es)?)',
  'not (?:wrong|a mistake|an error)', 'without (?:any )?(?:mistakes?|errors?)', 'nothing wrong', 'can.t fault',
].join('|')), 'gi');

/**
 * A line that names a problem: a contrast / correction cue, or a word that says something is off. LEGACY checks only
 * (v1 / v2, no `issues`). Never plain negation ("isn't", "doesn't", "not", "no", "never", "without"): those describe
 * what a sentence MEANS as often as what is wrong with it (Jerome, Nov 2026: "Natural use of 定下来 to say the plan
 * isn't yet fixed." came out ≈).
 */
const PROBLEM = new RegExp(W([
  'but', 'however', 'though', 'although', 'should', 'shouldn.t', 'instead', 'usually', 'normally', 'typically',
  'rather than', 'better', 'more natural', 'more common', 'more idiomatic', 'unnatural', 'awkward', 'odd', 'strange',
  'wrong', 'incorrect', 'mistake', 'mistakes', 'error', 'missing', 'typo',
  'not quite', 'needs', 'need to', 'fix', 'replace', 'change', 'confusing', 'unclear', 'contrived', 'illogical',
  'doesn.t follow', 'does not follow', 'mismatch', 'misused', 'overused',
].join('|')), 'i');

/** Does this line name a problem (and so can't sit under a ✓)? Legacy checks; v3 checks list their `issues`. */
export function namesProblem(text: string | null | undefined): boolean {
  const t = (text ?? '').replace(PRAISE, ' ');
  return PROBLEM.test(t);
}

/**
 * The last resort on a v3 check (which lists its `issues`): a ✓ HEADLINE that plainly says something is wrong — only
 * unmistakable phrases, never a contrast word, never negation.
 */
const CLEAR_PROBLEM = new RegExp(W([
  'should be', 'should use', 'should say', 'incorrect', 'wrong word', 'is wrong', 'are wrong', 'a mistake', 'an error',
  'is missing', 'are missing', 'unnatural', 'awkward', 'misused', 'doesn.t follow', 'does not follow', 'not quite right',
].join('|')), 'i');

export function clearProblemPhrase(text: string | null | undefined): boolean {
  return CLEAR_PROBLEM.test((text ?? '').replace(PRAISE, ' '));
}

// ============ The structured issues (v3) ============

/** What a v3 check says is wrong — one entry per problem; empty = nothing to fix. */
export type SentenceIssueKind = 'grammar' | 'word' | 'meaning' | 'naturalness' | 'target_word' | 'punctuation';
export const SENTENCE_ISSUE_KINDS: readonly SentenceIssueKind[] = ['grammar', 'word', 'meaning', 'naturalness', 'target_word', 'punctuation'];
export interface SentenceIssue {
  kind: SentenceIssueKind;
  /** The Chinese at fault, as in his sentence ('' = none). */
  quote?: string;
  /** One short line in English. */
  text: string;
}

/** The issues a learner can learn from: never punctuation / a pause / a sentence break. */
export function realSentenceIssues(issues: readonly SentenceIssue[] | null | undefined): SentenceIssue[] {
  return (issues ?? []).filter((i) => i.kind !== 'punctuation' && !punctuationOnlyProblem([i.text]));
}

/** A connector the problem clause starts with ("but", "however,") — dropped when the clause stands alone. */
const LEAD = new RegExp(`^(?:${W('but|however|though|although|yet|and|so')})[ ,，]*`, 'i');

/** The clauses of an explanation: split at sentence ends and semicolons. */
export function explanationClauses(text: string | null | undefined): string[] {
  return (text ?? '').split(/(?<=[.!?。！？])\s+|[;；]\s*/u).map((s) => s.trim()).filter(Boolean);
}

/** The first clause of `text` that names a problem, its leading "but" dropped and capitalised; null when none does. */
export function problemClause(text: string | null | undefined): string | null {
  for (const c of explanationClauses(text)) {
    if (!namesProblem(c)) continue;
    const s = c.replace(LEAD, '').trim();
    if (!s) continue;
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  return null;
}

/**
 * The grade the words allow: a target word missing → `wrong`; a `right` whose own lines name a problem → `needs_work`;
 * otherwise as given.
 */
export function guardSentenceGrade(grade: SentenceGrade, lines: ReadonlyArray<string | null | undefined>, usesAllWords: boolean): SentenceGrade {
  if (!usesAllWords) return 'wrong';
  if (grade === 'right' && lines.some(namesProblem)) return 'needs_work';
  return grade;
}

/** A v1 check's grade: correct → right, minor → needs_work, incorrect → wrong; a word not used → wrong. */
export function legacyGrade(verdict: string | null | undefined, usesAllWords: boolean): SentenceGrade {
  if (!usesAllWords) return 'wrong';
  if (verdict === 'correct') return 'right';
  if (verdict === 'minor') return 'needs_work';
  return 'wrong';
}

/** Grade → the legacy verdict older apps read. */
export function legacyVerdict(grade: SentenceGrade): SentenceFeedback['verdict'] {
  return grade === 'right' ? 'correct' : grade === 'needs_work' ? 'minor' : 'incorrect';
}

const cps = (s: string) => [...s];

/** The first sentence of a line, at most `max` characters (answer-diff's `firstSentence`, kept here to avoid a cycle). */
export function sentenceLine(text: string | null | undefined, max: number = SENTENCE_CHECK_LIMITS.line): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const m = t.match(/^.+?[.!?。！？](?=\s|$)/u);
  const s = (m ? m[0] : t).trim();
  if (cps(s).length <= max) return s;
  // Too long: cut at the last comma (when it keeps at least half), else the last space, never mid-word.
  const head = cps(s).slice(0, max - 1).join('');
  const comma = Math.max(head.lastIndexOf(', '), head.lastIndexOf('，'));
  const space = head.lastIndexOf(' ');
  const at = comma >= head.length / 2 ? comma : space > 0 ? space : head.length;
  return `${head.slice(0, at).replace(/[\s,，;；:：—-]+$/u, '')}…`;
}

/** What a sentence check shows (both apps; the attempt review too). */
export interface SentenceCheckView {
  grade: SentenceGrade;
  icon: string;
  tone: SentenceTone;
  /** right · close · wrong — what the apps colour it by (needs_work = close). */
  state: SentenceResultState;
  label: string;
  /** The ONE headline line. */
  headline: string;
  /** At most one short reason line ('' = none). */
  reason: string;
  /** The fuller text behind "More ▸" ('' = nothing more to say). */
  more: string;
  /**
   * `more` already holds the reason line's text (the line is a cut of it, or Claude repeated it there): once opened,
   * More ▸ shows `more` IN PLACE of the reason — the full text once, never the cut line and then the whole of it again.
   */
  moreIncludesReason: boolean;
  /** ✨ Show a fixed version is offered. */
  fixable: boolean;
  /** Counts as right (the exercise's score). */
  right: boolean;
  /** The guard changed Claude's grade (analytics / tests). */
  downgraded: boolean;
  /** A not-right grade whose only problem was punctuation / a pause became right (analytics / tests). */
  upgraded: boolean;
}

const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();

/** Does `more` already say the reason line (cut or not — its "…" aside; spacing and case aside)? */
export function moreIncludesReason(more: string, reason: string): boolean {
  const key = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
  const stem = key(reason).replace(/…$/u, '').trim();
  return stem.length > 0 && key(more).includes(stem);
}

/**
 * A check (v2, or a v1 one from an older server / attempt) → what to show. Idempotent: the view of a normalised
 * check is that check. `words` = the exercise's target words (for the needs_work headline).
 */
export function sentenceCheckView(f: SentenceFeedback, words: readonly string[]): SentenceCheckView {
  const legacy = !f.grade;
  const given: SentenceGrade = f.grade && SENTENCE_GRADES.includes(f.grade) ? f.grade : legacyGrade(f.verdict, f.uses_all_words);
  const headline0 = (f.headline ?? '').trim();
  // A v1 check had no headline: its comment is the reason.
  const reason0 = (legacy ? f.comment : f.reason ?? '').trim();
  let more0 = (f.more ?? '').trim();
  // Punctuation is never the learner's problem (Jerome's 除非…否则 "missing comma between clauses", Nov 2026).
  let grade: SentenceGrade;
  let upgraded = false;
  if (Array.isArray(f.issues)) {
    // v3: coherence from the check's own list of issues — right ⇔ nothing real to fix.
    const real = realSentenceIssues(f.issues);
    if (!f.uses_all_words) grade = 'wrong';
    else if (given === 'right') grade = real.length || clearProblemPhrase(headline0) ? 'needs_work' : 'right';
    else if (!real.length && (f.issues.length > 0 || punctuationOnlyProblem([headline0, reason0, more0]))) { grade = 'right'; upgraded = true; }
    else grade = given;
  } else {
    upgraded = given !== 'right' && f.uses_all_words && punctuationOnlyProblem([headline0, reason0, more0]);
    grade = upgraded ? 'right' : guardSentenceGrade(given, [headline0, reason0, more0], f.uses_all_words);
  }
  const downgraded = !upgraded && grade !== given;
  let headline = headline0;
  let reason = reason0;
  if (upgraded) {
    headline = SENTENCE_RIGHT_HEADLINE;
    reason = '';
    more0 = '';
  }
  if (!f.uses_all_words && (given !== 'wrong' || !headline0)) {
    headline = SENTENCE_MISSING_WORD_HEADLINE;
  } else if (downgraded || !headline) {
    if (grade === 'right') headline = SENTENCE_RIGHT_HEADLINE;
    else if (grade === 'needs_work') headline = headline0 && (Array.isArray(f.issues) ? clearProblemPhrase(headline0) : namesProblem(headline0)) ? headline0 : needsWorkHeadline(words);
    else headline = headline0 || SENTENCE_WRONG_HEADLINE;
  }
  if (downgraded && grade === 'needs_work') {
    const firstIssue = realSentenceIssues(f.issues)[0];
    reason = firstIssue ? firstIssue.text : problemClause(reason0) ?? problemClause(more0) ?? reason0;
  }
  const headLine = sentenceLine(headline, SENTENCE_CHECK_LIMITS.headline);
  const reasonLine = sentenceLine(reason);
  // More ▸ only when it adds: the explanation as Claude wrote it when the lines shown are a cut of it, and `more`.
  const fuller: string[] = [];
  const pushMore = (t: string) => {
    if (t && !same(t, headLine) && !same(t, reasonLine) && !fuller.some((x) => same(x, t))) fuller.push(t);
  };
  if (reason && reason0 && !same(reason0, reasonLine)) pushMore(reason0);
  pushMore(more0);
  const chip = sentenceGradeChip(grade);
  const reasonShown = same(reasonLine, headLine) ? '' : reasonLine;
  const moreText = fuller.join(' ');
  return {
    grade,
    icon: chip.icon,
    tone: chip.tone,
    state: sentenceResultState(grade),
    label: chip.label,
    headline: headLine,
    reason: reasonShown,
    more: moreText,
    moreIncludesReason: !!moreText && moreIncludesReason(moreText, reasonShown),
    fixable: grade !== 'right' && f.fixable !== false,
    right: grade === 'right',
    downgraded,
    upgraded,
  };
}

/** The grade of a stored check (the attempt review, analytics). */
export function sentenceGradeOf(f: SentenceFeedback): SentenceGrade {
  return sentenceCheckView(f, []).grade;
}

// ============ The worker's side: the model's answer → the stored shape ============

const str = (v: unknown, max: number) => (typeof v === 'string' ? cps(v.replace(/\s+/g, ' ').trim()).slice(0, max).join('') : '');

/** The sentence with every punctuation mark and space removed (dictated punctuation is noise). */
export function withoutPunctuation(text: string): string {
  return text.replace(/[\p{P}\p{S}\s]/gu, '');
}

/**
 * The check_sentence tool's input → the stored feedback (throws when the essentials are missing, so the call is
 * retried). Accepts the v1 shape too (verdict + comment). A word not in the sentence is never "used".
 */
export function normalizeSentenceFeedback(raw: unknown, input: { words: readonly string[]; sentence: string; input?: string | null }): SentenceFeedback {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const L = SENTENCE_CHECK_LIMITS;
  // Typed: a word that isn't in the sentence is never "used". Spoken: the recogniser can mishear a word (有没有 →
  // 有不有), so the model's reading of what he meant decides.
  const spoken = input.input === 'spoken' || input.input === 'edited';
  const allPresent = spoken || input.words.every((w) => sentenceUsesWord(input.sentence, w));
  const usesAll = r.uses_all_words !== false && allPresent;
  let grade: SentenceGrade | null = (SENTENCE_GRADES as readonly unknown[]).includes(r.grade) ? r.grade as SentenceGrade : null;
  let headline = str(r.headline, L.headline);
  let reason = str(r.reason, L.reason);
  let more = str(r.more, L.more);
  // v3 (the one checker): a critique of 1–3 sentences → its first sentence is the reason, the rest is More ▸.
  const critique = str(r.critique, L.more);
  if (critique && !reason) {
    const clauses = critique.match(/[^.!?。！？]+[.!?。！？]*/gu)?.map((c) => c.trim()).filter(Boolean) ?? [critique];
    reason = str(clauses[0], L.reason);
    if (!more) more = str(clauses.slice(1).join(' '), L.more);
  }
  const v1 = r.verdict === 'correct' || r.verdict === 'minor' || r.verdict === 'incorrect';
  if (!grade && v1) {
    grade = legacyGrade(r.verdict as string, usesAll);
    if (!reason) reason = str(r.comment, L.more);
  }
  if (!grade || (!headline && !reason)) throw new Error('Invalid sentence check from AI');
  // v3: the structured issues (the grade's coherence comes from them — sentenceCheckView).
  let issues: SentenceIssue[] | undefined = Array.isArray(r.issues) ? normalizeSentenceIssues(r.issues) : undefined;
  // The minimal correction (v3), kept only when it changes WORDS: a "correction" that only re-punctuates his sentence
  // says the sentence was right all along.
  const c = (r.corrected && typeof r.corrected === 'object' ? r.corrected : null) as Record<string, unknown> | null;
  const correctedHanzi = c ? str(c.hanzi, L.sentence) : '';
  const sameWords = !!correctedHanzi && withoutPunctuation(digitsToHanzi(correctedHanzi)) === withoutPunctuation(digitsToHanzi(input.sentence));
  if (grade !== 'right' && sameWords && usesAll) {
    grade = 'right';
    headline = SENTENCE_RIGHT_HEADLINE;
    reason = '';
    more = '';
    if (issues) issues = [];
  }
  const draft: SentenceFeedback = {
    verdict: legacyVerdict(grade), grade, headline, reason, more, fixable: r.fixable !== false, uses_all_words: usesAll, comment: '',
    ...(issues ? { issues } : {}),
  };
  const view = sentenceCheckView(draft, input.words);
  const out: SentenceFeedback = {
    verdict: legacyVerdict(view.grade),
    grade: view.grade,
    headline: view.headline,
    uses_all_words: usesAll,
    fixable: view.fixable && (!correctedHanzi || !sameWords),
    comment: [view.headline, view.reason].filter(Boolean).join(' — '),
  };
  if (view.reason) out.reason = view.reason;
  if (view.more) out.more = view.more;
  // Stored: the real issues only (punctuation never), none under a ✓ the issues allowed.
  if (issues) out.issues = view.upgraded ? [] : realSentenceIssues(issues);
  if (!view.right && correctedHanzi && !sameWords && /\p{Script=Han}/u.test(correctedHanzi)) {
    const corrected: LessonSentence = { hanzi: correctedHanzi };
    const english = str(c!.english, L.sentence);
    const pinyin = str(c!.pinyin, L.sentence * 6);
    if (pinyin) corrected.pinyin = pinyin;
    if (english) corrected.english = english;
    out.corrected = corrected;
  }
  return out;
}

/** A model's / stored issues → at most 4, each with a known kind, a short text and the quoted Chinese. */
export function normalizeSentenceIssues(raw: unknown): SentenceIssue[] {
  if (!Array.isArray(raw)) return [];
  const out: SentenceIssue[] = [];
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const text = str(o.text, 160);
    if (!text) continue;
    const kind = (SENTENCE_ISSUE_KINDS as readonly unknown[]).includes(o.kind) ? o.kind as SentenceIssueKind : 'grammar';
    const quote = str(o.quote, 40);
    out.push(quote ? { kind, quote, text } : { kind, text });
    if (out.length === 4) break;
  }
  return out;
}

/**
 * Why a fix_sentence answer isn't a fix: no Chinese, his own sentence back (only the punctuation changed), or — a
 * spoken one — only characters that sound the same swapped (`sound`: it "fixed" the speech recogniser).
 */
export class SentenceFixRejected extends Error {
  constructor(readonly kind: 'invalid' | 'same' | 'sound') {
    super(kind === 'same' ? 'The fix is the same sentence' : kind === 'sound' ? 'The fix only swaps same-sounding characters' : 'Invalid sentence fix from AI');
  }
}

/** The most a check's problem may add to the fix's prompt (the client's copy is only ever prompt text). */
export const SENTENCE_FIX_PROBLEM_MAX = 600;

/**
 * What the check found wrong, for ✨ Show a fixed version's prompt: the headline, the reason and the fuller text, each
 * said once (`moreIncludesReason`). '' for a right sentence. Both apps send it with the request; the server prefers
 * its own cached check of the same sentence.
 */
export function sentenceFixProblem(f: SentenceFeedback, words: readonly string[]): string {
  const v = sentenceCheckView(f, words);
  if (v.right) return '';
  const parts = [v.headline, v.moreIncludesReason ? '' : v.reason, v.more].filter(Boolean);
  return cleanSentenceFixProblem(parts.join(' '));
}

/** Request text → the problem line (spacing collapsed, at most SENTENCE_FIX_PROBLEM_MAX); '' when it isn't text. */
export function cleanSentenceFixProblem(raw: unknown): string {
  return str(raw, SENTENCE_FIX_PROBLEM_MAX);
}

/**
 * The fix_sentence tool's input → the fix (throws SentenceFixRejected when it isn't one: no Chinese, or his own
 * sentence back — the call is retried with the reason). Pinyin / English are optional.
 */
export function normalizeSentenceFix(raw: unknown, sentence: string): SentenceFix {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hanzi = str(r.hanzi, SENTENCE_CHECK_LIMITS.sentence);
  if (!hanzi || !/\p{Script=Han}/u.test(hanzi)) throw new SentenceFixRejected('invalid');
  if (withoutPunctuation(digitsToHanzi(hanzi)) === withoutPunctuation(digitsToHanzi(sentence))) throw new SentenceFixRejected('same');
  const out: SentenceFix = { hanzi };
  const pinyin = str(r.pinyin, SENTENCE_CHECK_LIMITS.sentence * 6);
  const english = str(r.english, SENTENCE_CHECK_LIMITS.sentence);
  const why = str(r.why, SENTENCE_CHECK_LIMITS.line);
  if (pinyin) out.pinyin = pinyin;
  if (english) out.english = english;
  if (why) out.why = why;
  return out;
}

/** A request body → the check's input, or the problems (400). */
export interface SentenceCheckInput { words: string[]; task?: string; sentence: string }
export function pickSentenceCheckInput(raw: unknown): { input: SentenceCheckInput } | { problems: string[] } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const L = SENTENCE_CHECK_LIMITS;
  const words = Array.isArray(b.words) ? b.words.filter((w): w is string => typeof w === 'string' && w.trim().length > 0).map((w) => w.trim()).slice(0, L.words) : [];
  const sentence = typeof b.sentence === 'string' ? cps(b.sentence.trim()).slice(0, L.sentence).join('') : '';
  const task = typeof b.task === 'string' && b.task.trim() ? cps(b.task.trim()).slice(0, 300).join('') : undefined;
  const problems: string[] = [];
  if (words.length === 0) problems.push('words are required');
  if (!sentence) problems.push('sentence is required');
  return problems.length ? { problems } : { input: task ? { words, task, sentence } : { words, sentence } };
}

/**
 * The text a check / fix is cached by (server: SHA-256 of it in `lesson_answer_checks`; device: the text itself).
 * Sentences that differ only in punctuation / spacing / digits share one.
 */
export function sentenceCheckCacheText(input: SentenceCheckInput, kind: 'check' | 'fix'): string {
  const version = kind === 'check' ? SENTENCE_CHECK_VERSION : SENTENCE_FIX_VERSION;
  const key = normalizeHanziAnswer(digitsToHanzi(input.sentence.normalize('NFKC')));
  return [`${SENTENCE_CHECK_CACHE_TYPE}:${kind}:v${version}`, input.words.join('、'), (input.task ?? '').trim(), key].join('\n');
}
