/**
 * The study card's answer check for the typing cards (meaning → hanzi, audio → hanzi): the
 * decision behind the back's AnswerDiff, and its SPOKEN mode for an answer said aloud with the
 * 🎤 button instead of typed (docs/STUDY_SESSION.md "Say the answer").
 *
 * Typed: exact → punctuation-only → equivalent (numbers ↔ hanzi, 两 / 二; `hanziAnswerKey`) →
 * a listed alternative → wrong.
 *
 * Spoken: speech can't tell 由 / 油 / 游 apart, so after the typed check a transcript whose
 * hanzi differ but whose pinyin WITH TONES is the expected answer's counts as right by sound
 * (`sound`: "Sounded right ✓ — written 由"). The pinyin of both sides is the app's own automatic
 * pinyin (pinyin-pro + the 一 / 不 tone changes, `applyYiBuToneChanges`) over the answer key; the
 * note's own written pinyin is accepted as a target too (a polyphone pinyin-pro reads otherwise).
 * The same syllables with different tones (or none) is `close` — still wrong, like a typo.
 *
 * Said inside a sentence (`contains`): like the read card's "You said … ✅ Answer found in your
 * sentence" (shared/recordings/transcript.ts, which uses `spokenAnswerWithin` too), a transcript
 * that CONTAINS the answer counts — 他长得很好。 for 长得. Either the answer's hanzi (or an
 * alternative's) appear as one contiguous stretch of the transcript (answer keys: numbers →
 * hanzi, 两 → 二, no punctuation or spaces; common traditional characters → simplified), or a
 * contiguous window of the transcript's syllables sounds like the answer (a homophone inside the
 * sentence). A one-character answer counts too (好 in 我很好), exactly as on the read card.
 * Syllables compare with tones, except that a NEUTRAL syllable of the answer (得 de in 长得 —
 * pinyin-pro reads 他长得很好 as … dé …) matches that syllable said in any tone; the same rule
 * applies to the whole-answer `sound` check.
 *
 * A dropped little word (`dropped`, given by `practiseSentence` in shared/coach/practise.ts — saying a
 * SENTENCE aloud: the Sentence round, the example sentence rows, the Coach — never by this check, so a
 * lesson whose point IS the 了 still marks it): a sentence (≥ `DROPPED_MIN_CHARS` Han characters) said
 * with exactly one of `DROPPABLE_FUNCTION_CHARS` missing — 虾饺我最喜欢的点心 for 虾饺是我最喜欢的点心 —
 * counts as right: an unstressed 是 / 的 / 了 is the first thing a recogniser loses when the learner
 * pauses (Jerome: "it interprets my pause as grammar"). By hanzi or by sound (`droppedFunctionChar`).
 *
 * The erhua 儿 is optional (shared/cards/erhua.ts; Jerome, Nov 2026: he said 有点儿, the recogniser wrote 有点 and
 * the app said "Missing 儿"): when a check finds the take wrong, it runs again with every optional erhua 儿 taken out
 * of both sides (有点儿 ≡ 有点, 一会儿 ≡ 一会, 哪儿 ≡ 哪 — never 女儿 ≡ 女 or 儿子 ≡ 子; the card's pinyin decides first,
 * else the word dictionary). Only 儿 differing = `equivalent` (the same answer); a homophone or the answer inside a
 * sentence on top keeps its own verdict (`sound`, `contains`). Applies to `checkSpokenAnswer`, `spokenAnswerWithin`
 * and `droppedFunctionChar`; the typed check stays strict.
 *
 * Never used to bias recognition: the expected answer is NOT sent to the recogniser
 * (shared/transcription/soniox.ts `buildSonioxConfig` has no context).
 *
 * Lab port: core `AnswerKey.check` / `AnswerKey.checkSpoken`, parity-tested
 * (android-lab/parity/fixtures/spoken-answer.ts → SpokenAnswerParityTest).
 */
import { pinyin } from 'pinyin-pro';
import { hanziAnswerKey, stripAnswerPunctuation } from '../text/numberHanzi';
import { applyYiBuToneChanges } from '../pinyin/toneChange';
import { toSimplified } from '../picture-hunt/match';
import { withoutOptionalErhua, withoutOptionalErhuaPinyin } from './erhua';

export type AnswerVerdict =
  | 'exact'
  | 'punctuation_only'
  | 'equivalent'
  | 'alternative'
  /** Spoken only: other characters, the same pinyin with tones (a homophone). */
  | 'sound'
  /** Spoken only: the answer said inside a longer sentence (its hanzi, or a homophone window) — right. */
  | 'contains'
  /**
   * Spoken only: a sentence said with ONE short unstressed word missing (是 / 的 / 了 / 一 / 个 …) —
   * the recogniser swallows those when the learner pauses, so it counts as right (`droppedFunctionChar`).
   */
  | 'dropped'
  /** Spoken only: the same syllables with other tones (or the recogniser gave none) — wrong. */
  | 'close'
  | 'wrong';

/** A verdict that counts as right (green on the back, the "correct" sound in the Lab app). */
export function isAcceptedVerdict(v: AnswerVerdict): boolean {
  return v !== 'wrong' && v !== 'close';
}

const normalize = (s: string) => s.trim().toLowerCase();

/** The typed answer against the card's hanzi (and its accepted alternatives). */
export function checkTypedAnswer(userAnswer: string, correct: string, alternatives: readonly string[] = []): AnswerVerdict {
  const user = userAnswer.trim();
  if (normalize(user) === normalize(correct)) return 'exact';
  if (stripAnswerPunctuation(user) === stripAnswerPunctuation(correct)) return 'punctuation_only';
  const userKey = hanziAnswerKey(user);
  if (userKey === hanziAnswerKey(correct)) return 'equivalent';
  const normalizedUser = normalize(user);
  if (alternatives.some(alt => normalize(alt) === normalizedUser || hanziAnswerKey(alt) === userKey)) return 'alternative';
  return 'wrong';
}

const TONED = 'āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ';
const BASE = 'aaaaeeeeiiiioooouuuuüüüü';
/** Everything that isn't a pinyin letter goes: spaces, apostrophes, punctuation, digits. */
const NOT_PINYIN = /[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]/g;
const HAN = /\p{Script=Han}/u;

/** Tone-marked pinyin as one comparable run: NFC, lower case, letters and tone-marked vowels only. */
export function normalizeSpokenPinyin(py: string): string {
  return py.normalize('NFC').toLowerCase().replace(NOT_PINYIN, '');
}

/** The same run with the tones taken off (ǚ → ü). */
export function tonelessPinyin(key: string): string {
  let out = '';
  for (const ch of key) {
    const i = TONED.indexOf(ch);
    out += i >= 0 ? BASE[i] : ch;
  }
  return out;
}

/** What a hanzi string sounds like: the answer key (numbers → hanzi, 两 → 二, no punctuation), then the app's automatic pinyin. */
export function spokenPinyinKey(hanzi: string): string {
  const key = hanziAnswerKey(hanzi);
  if (!key) return '';
  return normalizeSpokenPinyin(applyYiBuToneChanges(key, pinyin(key, { toneType: 'symbol', type: 'string' })));
}

/**
 * Each character of a hanzi string's answer key with its syllable (the app's automatic pinyin
 * + the 一 / 不 tone changes, normalised); null for a non-Han character.
 */
export function spokenSyllables(hanzi: string): (string | null)[] {
  const key = hanziAnswerKey(hanzi);
  if (!key) return [];
  const chars = [...key];
  const tokens = applyYiBuToneChanges(key, pinyin(key, { toneType: 'symbol', type: 'string' })).split(' ');
  if (tokens.length !== chars.length) return chars.map(() => null);
  return chars.map((c, i) => (HAN.test(c) ? normalizeSpokenPinyin(tokens[i]) || null : null));
}

const allSyllables = (xs: readonly (string | null)[]): xs is string[] => xs.length > 0 && xs.every(x => x !== null);

const hasToneMark = (py: string) => tonelessPinyin(py) !== py;

/**
 * Heard syllables against the answer's, one by one: equal, or the answer's is neutral (no tone
 * mark) and only the tone differs. Only an answer with at least one toned syllable gets that
 * allowance — an all-neutral one (吗 ma) must be heard as is, else 妈 would count for 吗.
 */
function syllablesMatch(heard: readonly string[], target: readonly string[]): boolean {
  if (heard.length !== target.length) return false;
  const neutralOk = target.some(hasToneMark);
  return heard.every((h, i) => h === target[i] || (neutralOk && !hasToneMark(target[i]) && tonelessPinyin(h) === target[i]));
}

/**
 * Heard syllables against a pinyin run with no syllable boundaries (the note's written pinyin):
 * each syllable must come next in the run as said, or toneless where the run is (a neutral
 * syllable). Only a run with at least one tone mark gets that allowance, so pinyin written
 * without tones never accepts every tone.
 */
function runMatches(heard: readonly string[], run: string): boolean {
  const toned = hasToneMark(run);
  let pos = 0;
  for (const h of heard) {
    if (run.startsWith(h, pos)) { pos += h.length; continue; }
    const bare = tonelessPinyin(h);
    if (toned && run.startsWith(bare, pos)) { pos += bare.length; continue; }
    return false;
  }
  return pos === run.length;
}

interface SpokenTargets { syllables: string[][]; runs: string[] }

function spokenTargets(correct: string, alternatives: readonly string[], notePinyin: string): SpokenTargets {
  const syllables: string[][] = [];
  for (const t of [correct, ...alternatives]) {
    const s = spokenSyllables(t);
    if (allSyllables(s)) syllables.push(s);
  }
  const run = normalizeSpokenPinyin(notePinyin);
  return { syllables, runs: run ? [run] : [] };
}

/** Do these heard syllables sound like the answer (an alternative, the note's pinyin)? */
function soundsLike(heard: readonly string[], targets: SpokenTargets): boolean {
  return targets.syllables.some(t => syllablesMatch(heard, t))
    || targets.runs.some(r => runMatches(heard, r));
}

/**
 * Is the answer said somewhere inside the transcript? `hanzi`: its characters (or an
 * alternative's) appear as one contiguous stretch of the transcript's answer key (common
 * traditional characters → simplified on both sides); `sound`: a contiguous window of the
 * transcript's syllables sounds like it (tones count; a neutral syllable of the answer matches
 * any tone). null = not found. A window may be the whole transcript, so callers check the
 * whole-answer verdicts first. The typing cards' spoken check (`contains`) and the read card's
 * "Contains the answer" (shared/recordings/transcript.ts) both use it.
 */
export function spokenAnswerWithin(
  transcript: string,
  correct: string,
  alternatives: readonly string[] = [],
  notePinyin = '',
): 'hanzi' | 'sound' | null {
  const found = answerWithinAsIs(transcript, correct, alternatives, notePinyin);
  if (found) return found;
  const e = erhuaFree(transcript, correct, alternatives, notePinyin);
  return e?.within ? answerWithinAsIs(e.transcript, e.correct, e.alternatives, e.notePinyin) : null;
}

function answerWithinAsIs(
  transcript: string,
  correct: string,
  alternatives: readonly string[],
  notePinyin: string,
): 'hanzi' | 'sound' | null {
  if (!HAN.test(transcript)) return null;
  const heardKey = toSimplified(hanziAnswerKey(transcript));
  for (const t of [correct, ...alternatives]) {
    const k = toSimplified(hanziAnswerKey(t));
    if (k && HAN.test(k) && heardKey.includes(k)) return 'hanzi';
  }
  const heard = spokenSyllables(transcript);
  const targets = spokenTargets(correct, alternatives, notePinyin);
  if (targets.syllables.length === 0 && targets.runs.length === 0) return null;
  for (let i = 0; i < heard.length; i++) {
    for (let j = i + 1; j <= heard.length; j++) {
      const w = heard.slice(i, j);
      if (!allSyllables(w)) break;
      if (soundsLike(w, targets)) return 'sound';
    }
  }
  return null;
}

/**
 * A transcript of the learner saying the answer. Exact / equivalent / alternative hanzi first
 * (the typed check), then by sound: `sound` when its toned pinyin is the answer's (or an
 * alternative's, or the note's written pinyin; a neutral syllable of the answer matches any
 * tone), `contains` when the answer is said inside a longer sentence (`spokenAnswerWithin`),
 * `close` when only the toneless syllables of the whole match.
 */
export function checkSpokenAnswer(
  transcript: string,
  correct: string,
  alternatives: readonly string[] = [],
  notePinyin = '',
): AnswerVerdict {
  const v = spokenVerdictAsIs(transcript, correct, alternatives, notePinyin);
  if (isAcceptedVerdict(v) && v !== 'contains') return v;
  const e = erhuaFree(transcript, correct, alternatives, notePinyin);
  if (!e) return v;
  const w = spokenVerdictAsIs(e.transcript, e.correct, e.alternatives, e.notePinyin, e.within);
  // Only an optional 儿 apart: the same answer (`equivalent`, also over "contains": 小孩儿 said for 小孩); a homophone
  // keeps its verdict (`sound`), and so does the answer said inside a sentence.
  if (isAcceptedVerdict(w) && w !== 'contains') return w === 'exact' || w === 'punctuation_only' ? 'equivalent' : w;
  if (isAcceptedVerdict(v)) return v;
  if (isAcceptedVerdict(w)) return w;
  return w === 'close' ? 'close' : v;
}

/** Han characters in an answer key. */
const hanCount = (s: string) => [...hanziAnswerKey(s)].filter((c) => HAN.test(c)).length;

/**
 * Both sides (and the alternatives, and the card's pinyin) with every optional erhua 儿 out; null = no such 儿.
 * `within`: the answer may still be found INSIDE the transcript — only while it keeps two characters or more
 * (一会儿 → 一会 inside 我等一会再走); 哪儿 → 哪 alone would be "found" in 哪个, so a one-character remainder must
 * be the whole take.
 */
interface ErhuaFree { transcript: string; correct: string; alternatives: string[]; notePinyin: string; within: boolean }
function erhuaFree(transcript: string, correct: string, alternatives: readonly string[], notePinyin: string): ErhuaFree | null {
  const t = withoutOptionalErhua(transcript);
  const c = withoutOptionalErhua(correct, notePinyin);
  const alts = alternatives.map((a) => withoutOptionalErhua(a));
  if (t === transcript && c === correct && alts.every((a, i) => a === alternatives[i])) return null;
  return {
    transcript: t,
    correct: c,
    alternatives: alts,
    notePinyin: notePinyin ? withoutOptionalErhuaPinyin(correct, notePinyin) ?? '' : '',
    within: c === correct || hanCount(c) >= 2,
  };
}


function spokenVerdictAsIs(
  transcript: string,
  correct: string,
  alternatives: readonly string[],
  notePinyin: string,
  within = true,
): AnswerVerdict {
  const typed = checkTypedAnswer(transcript, correct, alternatives);
  if (typed !== 'wrong') return typed;
  if (!HAN.test(transcript)) return 'wrong';
  const heard = spokenPinyinKey(transcript);
  if (!heard) return 'wrong';
  const keys = [correct, ...alternatives].map(spokenPinyinKey);
  keys.push(normalizeSpokenPinyin(notePinyin));
  const live = keys.filter(t => t.length > 0);
  if (live.includes(heard)) return 'sound';
  const syllables = spokenSyllables(transcript);
  if (allSyllables(syllables) && soundsLike(syllables, spokenTargets(correct, alternatives, notePinyin))) return 'sound';
  if (within && answerWithinAsIs(transcript, correct, alternatives, notePinyin)) return 'contains';
  const bare = tonelessPinyin(heard);
  if (live.some(t => tonelessPinyin(t) === bare)) return 'close';
  return 'wrong';
}

/**
 * The short unstressed words a speech recogniser drops when the learner pauses. Never 不 / 没 / 吗
 * (they change the meaning) and never a content word.
 */
export const DROPPABLE_FUNCTION_CHARS = '是的了一个地得着吧呢啊';
/** A dropped word is forgiven only in a sentence: at least this many Han characters in the answer. */
export const DROPPED_MIN_CHARS = 4;

/**
 * The one short function word (`DROPPABLE_FUNCTION_CHARS`) the transcript leaves out of the answer,
 * everything else said — by hanzi (traditional → simplified; punctuation, spaces and numbers as in the
 * answer key) or by sound (toned syllables; a neutral syllable of the answer matches any tone). null =
 * not that (more or other differences, a short answer, not all Chinese).
 */
export function droppedFunctionChar(transcript: string, correct: string): string | null {
  const found = droppedAsIs(transcript, correct);
  if (found !== null) return found;
  const e = erhuaFree(transcript, correct, [], '');
  return e ? droppedAsIs(e.transcript, e.correct) : null;
}

function droppedAsIs(transcript: string, correct: string): string | null {
  const heardKey = toSimplified(hanziAnswerKey(transcript));
  const t = [...toSimplified(hanziAnswerKey(correct))];
  const h = [...heardKey];
  if (t.length < DROPPED_MIN_CHARS || h.length !== t.length - 1) return null;
  if (!t.every(c => HAN.test(c)) || !h.every(c => HAN.test(c))) return null;
  const heardSyllables = spokenSyllables(transcript);
  const targetSyllables = spokenSyllables(correct);
  const bySound = allSyllables(heardSyllables) && allSyllables(targetSyllables) && targetSyllables.length === t.length;
  for (let i = 0; i < t.length; i++) {
    if (!DROPPABLE_FUNCTION_CHARS.includes(t[i])) continue;
    if ([...t.slice(0, i), ...t.slice(i + 1)].join('') === heardKey) return t[i];
    if (bySound && syllablesMatch(heardSyllables, [...targetSyllables.slice(0, i), ...targetSyllables.slice(i + 1)])) return t[i];
  }
  return null;
}

/** The line under a spoken answer on the back (null = nothing to add). */
export function spokenVerdictNote(verdict: AnswerVerdict, correct: string): string | null {
  if (verdict === 'sound') return `Sounded right ✓ — written ${correct.trim()}`;
  if (verdict === 'dropped') return `Right ✓ — one small word wasn’t caught: ${correct.trim()}`;
  if (verdict === 'close') return 'Close — the tones are off';
  return null;
}

/** Sentence punctuation (and whitespace) a recogniser leaves at the end of what it heard. */
const TRAILING_SENTENCE_PUNCTUATION = /[\s。．.！!？?，,、；;：:…~～]+$/;

/** The marks a recogniser writes where the learner paused. */
const PAUSE_MARKS = /[。．.！!？?，,、；;：:…~～]/;
/** Quote marks: double / corner / book-title kinds, and apostrophe kinds (kept inside a Latin word: don't). */
const DOUBLE_QUOTES = '"“”„‟«»‹›「」『』《》〈〉〝〞＂＇';
const APOSTROPHES = "'’‘`´";
const QUOTE_MARKS = new RegExp(`[${DOUBLE_QUOTES}${APOSTROPHES}]`);
/** A double quote between two Latin letters (with any spaces around it): one space (the pinyin line: hěn"fán). */
const QUOTE_BETWEEN_LATIN = new RegExp(`(?<=\\p{Script=Latin})\\s*[${DOUBLE_QUOTES}]+\\s*(?=\\p{Script=Latin})`, 'gu');
const DOUBLE_QUOTES_ALL = new RegExp(`[${DOUBLE_QUOTES}]`, 'g');
/** An apostrophe that isn't inside a Latin word. */
const LOOSE_APOSTROPHE = new RegExp(`(?<!\\p{Script=Latin})[${APOSTROPHES}]|[${APOSTROPHES}](?!\\p{Script=Latin})`, 'gu');

/** The recogniser's quote marks out of a transcript (or its pinyin line); spaces collapsed. */
export function stripSpokenQuotes(text: string): string {
  return text.replace(QUOTE_BETWEEN_LATIN, ' ').replace(DOUBLE_QUOTES_ALL, '').replace(LOOSE_APOSTROPHE, '').replace(/ {2,}/g, ' ').trim();
}
/** A pause between two Chinese characters: spaces and pause marks (the next character stays). */
const PAUSE_BETWEEN_HAN = /(\p{Script=Han})[\s。．.！!？?，,、；;：:…~～]+(?=\p{Script=Han})/gu;

/** CJK pause marks a recogniser writes (never part of what was said): full-width / small forms, ⋯, ～, dashes, ・. */
const SCRUB_CJK_MARKS = /[。．！？，、；：…⋯～〜·・—–―﹐﹑﹒﹔﹕﹖﹗]+/g;
/** ASCII pause marks — kept only between two digits (3.5). */
const SCRUB_ASCII_MARKS = /(?<![0-9])[.!?,;:~]+|[.!?,;:~]+(?![0-9])/g;
/** Spaces where the recogniser paused: between two Chinese characters, or a Chinese character and a digit. */
const SCRUB_SPACE_HAN = /(?<=\p{Script=Han})\s+(?=[\p{Script=Han}0-9])|(?<=[0-9])\s+(?=\p{Script=Han})/gu;
const HAS_HAN = /\p{Script=Han}/u;

/**
 * A SPOKEN answer as every check reads it (Jerome, Nov 2026: "the grammar injection from the transcription from me
 * pausing is causing issues… we should just scrub out the grammar"): the recogniser writes 。 ， ？ and spaces where
 * he PAUSED — 我不知道。 我妹妹有，不有新电脑。 is 我不知道我妹妹有不有新电脑. Every pause mark (。，、！？；：… and
 * their ASCII forms, a dot between two digits kept), the quote marks, and the spaces between Chinese characters go;
 * other spaces collapse to one. A transcript with no Chinese (an English meaning answer) is only trimmed. ONE helper
 * for what a model is sent, its cache key and the lessons' "You said" (docs/STUDY_SESSION.md "A pause is never
 * grammar"); typed answers keep their punctuation. Lab: `AnswerKey.scrubSpokenTranscript`, parity-tested.
 */
export function scrubSpokenTranscript(transcript: string): string {
  const text = (transcript ?? '').trim();
  if (!HAS_HAN.test(text)) return text;
  return stripSpokenQuotes(text)
    .replace(SCRUB_CJK_MARKS, ' ')
    .replace(SCRUB_ASCII_MARKS, ' ')
    .replace(SCRUB_SPACE_HAN, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The answer a check reads: spoken / edited-after-speaking → `scrubSpokenTranscript`, typed → as written (trimmed). */
export function spokenCheckAnswer(text: string, input: string | null | undefined): string {
  return input === 'spoken' || input === 'edited' ? scrubSpokenTranscript(text) : (text ?? '').trim();
}

/**
 * What was said, as shown and used as the answer: the recogniser ends a take with 。 (撤销。 /
 * chè xiāo。) — dropped when the card's answer itself doesn't end in punctuation (a word card); a
 * sentence card that ends in 。 / ？ keeps it. And a PAUSE is never a sentence break (Jerome: "it
 * interprets my pause as grammar"): when the answer has no punctuation inside it, the 。 / ， / spaces
 * the recogniser put between two Chinese characters go (虾饺我最喜欢的。 点心。 → 虾饺我最喜欢的点心。).
 * Works on the transcript's pinyin line too (only `correct` decides). The check ignores punctuation
 * either way (`punctuation_only`); this is so the review, "You said" and what Claude is sent read like
 * the card. Lab: `AnswerKey.tidySpokenTranscript`.
 */
export function tidySpokenTranscript(transcript: string, correct: string): string {
  let text = transcript.trim();
  const target = correct.trim();
  // The recogniser's quote marks (英语很"繁琐" — Jerome, Nov 2026): never said, so never shown — unless the card
  // has quotes itself. Between two Latin words (the pinyin line: hěn"fán suǒ") a quote becomes a space.
  if (!QUOTE_MARKS.test(target)) text = stripSpokenQuotes(text);
  if (!PAUSE_MARKS.test(target.replace(TRAILING_SENTENCE_PUNCTUATION, ''))) text = text.replace(PAUSE_BETWEEN_HAN, '$1');
  if (TRAILING_SENTENCE_PUNCTUATION.test(target)) return text;
  return text.replace(TRAILING_SENTENCE_PUNCTUATION, '');
}

// ============ Transcription slips: put the card's word back (docs/INSTANT_FEEDBACK.md "Transcription slips") ============

/** Where a restored word now stands in the text (code points) and what the recogniser had written there. */
export interface RestoredSwap {
  /** Code-point index of the word in the RESTORED text. */
  at: number;
  /** The word put back (the card's hanzi, or the alternative whose sound matched). */
  word: string;
  /** What the recogniser wrote there (the same syllables with the same tones). */
  heard: string;
}

export interface RestoredTranscript {
  /** The transcript with the word put back; the transcript as is when nothing was restored. */
  text: string;
  swap: RestoredSwap | null;
}

const HAN_RUN = /\p{Script=Han}+/gu;

/**
 * Each code point of a transcript with its syllable: `spokenSyllables` over each run of Chinese characters; null for
 * anything else, and for a run whose pinyin can't be lined up with its characters.
 */
function transcriptSyllables(chars: readonly string[]): (string | null)[] {
  const out: (string | null)[] = chars.map(() => null);
  const text = chars.join('');
  for (const m of text.matchAll(HAN_RUN)) {
    const start = [...text.slice(0, m.index)].length;
    const run = [...m[0]];
    const s = spokenSyllables(m[0]);
    if (s.length !== run.length) continue;
    s.forEach((x, i) => { out[start + i] = x; });
  }
  return out;
}

/**
 * Jerome said 煸 biān in a sentence; the recogniser wrote 先你需要编饭 (编 biān: the same syllable, the same tone) and
 * every grader then "corrected" 编 → 煸 — a mistake he never made. So before any grading the CARD'S word is put back:
 * when the transcript doesn't hold the word (or an accepted alternative) as written, the FIRST stretch of Chinese
 * characters whose toned syllables sound like it is replaced by it — the by-sound rule of `checkSpokenAnswer` /
 * `spokenAnswerWithin` (automatic pinyin + the 一 / 不 tone changes, tones compared, a neutral syllable of the word
 * matching any tone; the note's own written pinyin accepted too). Another tone is never restored (that may be his
 * slip). One swap at most; the transcript as is when there is nothing to restore. Lab: `AnswerKey.restoreTargetWord`,
 * parity-tested (parity/fixtures/restore-word.ts).
 */
export function restoreTargetWord(
  transcript: string,
  word: string,
  alternatives: readonly string[] = [],
  notePinyin = '',
): RestoredTranscript {
  const asIs: RestoredTranscript = { text: transcript, swap: null };
  const target = (word ?? '').trim();
  if (!transcript || !HAN.test(target) || !HAN.test(transcript)) return asIs;
  const forms = [target, ...alternatives.map((a) => a.trim()).filter((a) => HAN.test(a))];
  const heardKey = toSimplified(hanziAnswerKey(transcript));
  for (const f of forms) {
    const k = toSimplified(hanziAnswerKey(f));
    if (k && heardKey.includes(k)) return asIs;
  }
  const targets = forms.map((f) => spokenSyllables(f));
  const run = normalizeSpokenPinyin(notePinyin);
  if (!targets.some(allSyllables) && !run) return asIs;
  const chars = [...transcript];
  const syl = transcriptSyllables(chars);
  for (let i = 0; i < chars.length; i++) {
    for (let j = i + 1; j <= chars.length; j++) {
      const w = syl.slice(i, j);
      if (!allSyllables(w)) break;
      let put: string | null = null;
      for (let f = 0; f < forms.length && put === null; f++) {
        const t = targets[f];
        if (allSyllables(t) && syllablesMatch(w, t)) put = forms[f];
      }
      if (put === null && run && runMatches(w, run)) put = target;
      if (put === null) continue;
      const heard = chars.slice(i, j).join('');
      return { text: chars.slice(0, i).join('') + put + chars.slice(j).join(''), swap: { at: i, word: put, heard } };
    }
  }
  return asIs;
}

/** The subtle hint under a restored word: "heard as 编". Lab: `AnswerKey.restoredHint`. */
export function restoredHint(swap: Pick<RestoredSwap, 'heard'>): string {
  return `heard as ${swap.heard}`;
}

/** A target word in a sentence: used, and — found by sound only — the characters the recogniser wrote for it. */
export interface SpokenWordUse {
  used: boolean;
  /** "住的" when 住得 was found by sound; null when it is there as written (or not there). */
  heard: string | null;
}

/**
 * Is a target word in a SPOKEN sentence — as written, or as characters that SOUND like it (sentence_making's word chips;
 * docs/INSTANT_FEEDBACK.md "Transcription slips"). Jerome said 住得离 (Dec 2026, "where do you want to live"), the
 * recogniser wrote 我想住的里我爸爸妈妈很近… and both chips went ✗ red. A stretch of Chinese characters whose syllables
 * equal the word's — compared WITHOUT tones (里 lǐ for 离 lí: a recogniser picks the commoner character, and a tone heard
 * through a sentence is the least reliable thing in it) — counts as the word, with what was heard. Chips only: the
 * graders get the same tolerance in their own words (SENTENCE_TRANSCRIPT_RULES, Jev's target-word question). Typed
 * sentences are never read by sound. Lab: `AnswerKey.spokenWordUse`, parity-tested (parity/fixtures/sentence-instant.ts).
 */
export function spokenWordUse(sentence: string, word: string): SpokenWordUse {
  const none: SpokenWordUse = { used: false, heard: null };
  const target = (word ?? '').trim();
  if (!sentence || !HAN.test(target) || !HAN.test(sentence)) return none;
  const wk = toSimplified(hanziAnswerKey(target));
  if (wk && toSimplified(hanziAnswerKey(sentence)).includes(wk)) return { used: true, heard: null };
  const t = spokenSyllables(target);
  if (!allSyllables(t)) return none;
  const bare = t.map((x) => tonelessPinyin(x));
  const chars = [...sentence];
  const syl = transcriptSyllables(chars);
  for (let i = 0; i + bare.length <= chars.length; i++) {
    const w = syl.slice(i, i + bare.length);
    if (allSyllables(w) && w.every((h, k) => tonelessPinyin(h) === bare[k])) {
      return { used: true, heard: chars.slice(i, i + bare.length).join('') };
    }
  }
  return none;
}

/**
 * Do two sentences differ ONLY in characters that sound the same — the same syllable with the same tone (a neutral
 * syllable on either side matches any tone) — punctuation, spacing and numbers ignored? The same number of characters,
 * at least one different. A grader whose "correction" is only that changed nothing the learner said: it corrected the
 * speech recogniser (the sentence check's safety net, worker `services/sentence-making.ts`). Pure, tested; server-only.
 */
export function differsOnlyBySound(a: string, b: string): boolean {
  const ka = [...toSimplified(hanziAnswerKey(a ?? ''))];
  const kb = [...toSimplified(hanziAnswerKey(b ?? ''))];
  if (ka.length === 0 || ka.length !== kb.length || ka.join('') === kb.join('')) return false;
  const sa = spokenSyllables(a);
  const sb = spokenSyllables(b);
  if (sa.length !== ka.length || sb.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] === kb[i]) continue;
    const x = sa[i];
    const y = sb[i];
    if (!x || !y) return false;
    if (x === y) continue;
    const neutral = !hasToneMark(x) || !hasToneMark(y);
    if (!neutral || tonelessPinyin(x) !== tonelessPinyin(y)) return false;
  }
  return true;
}
