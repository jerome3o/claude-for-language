/**
 * "Tone check" — a spoken answer judged by its TONES, not just by its transcript
 * (docs/STUDY_SESSION.md "Tone check"; docs/RECORDING_REVIEW.md "Live tone check").
 *
 * Jerome (Dec 2026): "Is the transcription trying to correct for errors? I would like it to be really fussy. If it
 * thinks I've pronounced the tone wrong, I would like it to be wrong." Speech recognisers autocorrect toward real
 * words, so a wrong tone usually comes back as the right characters. When he answers a card by voice, the take is
 * also sent to Azure Pronunciation Assessment (scripted, zh-CN; `POST /api/pronunciation/assess`) with the expected
 * hanzi as the reference, and each character comes back scored (0–100) and, when weak, marked TONE (the weakest part
 * of its syllable was the tone-carrying final) or SOUND (services/pronunciation/azure.ts `parseAzureResult`).
 *
 * This file is the ONE rule for what such a score means for the answer (both apps; Lab core `ToneCheck.kt`,
 * parity-tested by android-lab/parity/fixtures/tone-check.ts → `ToneCheckParityTest`):
 *
 *   Fussy (THE DEFAULT) — a character Azure marks `tone` scoring under FUSSY_TONE_SCORE (90 — native speakers score
 *                         ≈ 90+, so "not native-sounding"), or ANY character under the Normal rule below, makes the
 *                         spoken answer ✗ even when the transcript matched.
 *   Normal              — the "Needs your ear" queue's conservative rule (shared/recordings/queue.ts): a character
 *                         under WEAK_CHAR_SCORE (80), one Azure calls Mispronunciation, or one left out.
 *   Off                 — the transcript decides alone (the behaviour before the check; no call is made).
 *
 * Inserted extras are never held against him (he may say the word inside a sentence). A check that didn't run or
 * didn't recognise anything is "not checked" — the transcript decides, never a ✗ for the network's sake.
 */
import { WEAK_CHAR_SCORE, type CharScore } from '../recordings/queue';
import { applyYiBuToneChanges, pinyinSyllables, syllableTone } from '../pinyin/toneChange';
import { deviceSyllables, hanChars } from '../pinyin/wordSyllables';
import { isAcceptedVerdict, type AnswerVerdict } from '../cards/answer';

export type ToneCheckMode = 'fussy' | 'normal' | 'off';

export const TONE_CHECK_MODES: readonly ToneCheckMode[] = ['fussy', 'normal', 'off'] as const;

/** NULL / unset = this. */
export const DEFAULT_TONE_CHECK: ToneCheckMode = 'fussy';

/** Fussy: a character marked `tone` under this fails (natives ≈ 90+; a clearly wrong tone < 70). */
export const FUSSY_TONE_SCORE = 90;
/** Normal (and Fussy, for every character): the queue's "sounded off" line. */
export const NORMAL_CHAR_SCORE = WEAK_CHAR_SCORE;
/** The device waits this long for a check (from the end of the take), then the transcript decides. */
export const TONE_CHECK_TIMEOUT_MS = 4000;
/** Longest reference sent (characters): a card's word or one example sentence. */
export const TONE_CHECK_MAX_REFERENCE = 60;

export function isToneCheckMode(value: unknown): value is ToneCheckMode {
  return typeof value === 'string' && (TONE_CHECK_MODES as readonly string[]).includes(value);
}

/** The mode in effect for a stored value (NULL / unknown = the default). */
export function toneCheckModeOf(value: unknown): ToneCheckMode {
  return isToneCheckMode(value) ? value : DEFAULT_TONE_CHECK;
}

/** `PUT /api/profile/tone-check { tone_check }` — null = back to the default. */
export function pickToneCheckUpdate(body: unknown): { value: ToneCheckMode | null; problems: string[] } {
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>).tone_check : undefined;
  if (raw === null) return { value: null, problems: [] };
  if (raw === undefined) return { value: null, problems: ['tone_check is required (fussy, normal or off — or null for the default)'] };
  if (!isToneCheckMode(raw)) return { value: null, problems: ['tone_check must be fussy, normal or off'] };
  return { value: raw, problems: [] };
}

/** The Settings words: a name and one line each. */
export const TONE_CHECK_COPY: Record<ToneCheckMode, { label: string; description: string }> = {
  fussy: {
    label: 'Fussy',
    description: 'A tone that doesn’t sound native makes a spoken answer wrong — even when the words came through right.',
  },
  normal: {
    label: 'Normal',
    description: 'Only a clearly wrong tone or sound makes a spoken answer wrong.',
  },
  off: {
    label: 'Off',
    description: 'Spoken answers are checked from what was heard only.',
  },
};

/** The note under the choices. */
export const TONE_CHECK_NOTE = 'Needs a connection — offline, or when the check is slow, what was heard decides.';

/** The small notes in the "You said" area. */
export const TONES_CHECKING = 'Checking tones…';
export const TONES_NOT_CHECKED = 'Tones not checked';
export const TONES_LABEL = 'Tones';

export type ToneIssue = 'tone' | 'sound' | 'missing';

export interface ToneCheckChar {
  char: string;
  /** 0–100, null when Azure gave none (left out). */
  score: number | null;
  /** null = fine under this mode. */
  issue: ToneIssue | null;
}

export interface ToneCheckResult {
  /** No character flagged. */
  pass: boolean;
  /** The reference's characters in order (extras left out). */
  chars: ToneCheckChar[];
}

/** What came back from Azure for one take (the endpoint's `status` + `char_scores`). */
export interface ToneCheckInput {
  status: string;
  char_scores: CharScore[];
}

/** One character under a mode (null = fine; `off` flags nothing). */
export function toneCheckCharIssue(s: CharScore, mode: ToneCheckMode): ToneIssue | null {
  if (mode === 'off' || s.error === 'Insertion') return null;
  if (s.error === 'Omission') return 'missing';
  const kind: ToneIssue = s.tone_suspect ? 'tone' : 'sound';
  if (s.error === 'Mispronunciation') return kind;
  if (s.score != null && s.score < NORMAL_CHAR_SCORE) return kind;
  if (mode === 'fussy' && s.tone_suspect && s.score != null && s.score < FUSSY_TONE_SCORE) return 'tone';
  return null;
}

/**
 * The take judged under `mode`: null when there is nothing to judge (Off, nothing recognised, no reference
 * characters) — "not checked", the transcript decides.
 */
export function judgeToneCheck(input: ToneCheckInput | null | undefined, mode: ToneCheckMode): ToneCheckResult | null {
  if (!input || mode === 'off' || input.status !== 'Success') return null;
  const chars: ToneCheckChar[] = [];
  for (const s of input.char_scores ?? []) {
    if (s.error === 'Insertion') continue;
    chars.push({ char: s.char, score: s.score, issue: toneCheckCharIssue(s, mode) });
  }
  if (chars.length === 0) return null;
  return { pass: chars.every((c) => c.issue === null), chars };
}

/**
 * The answer's verdict with the tone check: a failed check turns an accepted spoken answer wrong — `close` when only
 * tones were off (the "≈ tones off" verdict), else `wrong`. Not checked / passed / already wrong: unchanged.
 */
export function toneCheckedVerdict(verdict: AnswerVerdict, result: ToneCheckResult | null | undefined): AnswerVerdict {
  if (!result || result.pass || !isAcceptedVerdict(verdict)) return verdict;
  return result.chars.every((c) => c.issue === null || c.issue === 'tone') ? 'close' : 'wrong';
}

/** The reference a take is assessed against: the example he picked ("Or say a sentence"), else the card's word. */
export function toneCheckReference(word: string, exampleHanzi?: string | null): string {
  const ex = (exampleHanzi ?? '').trim();
  return ex || word.trim();
}

/**
 * Does a check made against `reference` speak for this answer? Against a picked example: unless he simply said the
 * word (an accepted verdict other than `contains` — the "You said" target is then the word, shared/study/
 * productionSentence.ts). Against the word: unless he said a sentence of his own (no known text to compare with).
 */
export function toneCheckFits(input: {
  reference: string;
  word: string;
  exampleHanzi?: string | null;
  verdict: AnswerVerdict;
  sentenceAttempt: boolean;
}): boolean {
  const ex = (input.exampleHanzi ?? '').trim();
  if (ex && input.reference === ex) return !(isAcceptedVerdict(input.verdict) && input.verdict !== 'contains');
  if (input.reference !== input.word.trim()) return false;
  return !input.sentenceAttempt;
}

/**
 * The syllable he should have said for each Han character of `reference`: the written pinyin when it lines up one
 * syllable per character (the card's own, right for 多音字), else the device's (`auto`), with the 一 / 不 tone
 * changes, lower case; null where neither lines up.
 */
export function toneCheckSyllables(reference: string, pinyin?: string | null, auto?: (text: string) => string): Array<string | null> {
  const chars = hanChars(reference);
  const written = pinyin ? pinyinSyllables(applyYiBuToneChanges(reference, pinyin)) : null;
  if (written && written.length === chars.length) return written.map((x) => x.toLowerCase());
  const device = deviceSyllables(chars, auto);
  if (device && device.length === chars.length) {
    const changed = pinyinSyllables(applyYiBuToneChanges(chars.join(''), device.join(' ')));
    return changed && changed.length === chars.length ? changed : device;
  }
  return chars.map(() => null);
}

/** "1st" … "4th", "neutral". */
export function toneName(syllable: string): string {
  const t = syllableTone(syllable);
  return t === 1 ? '1st' : t === 2 ? '2nd' : t === 3 ? '3rd' : t === 4 ? '4th' : 'neutral';
}

/** At most this many characters are named in the verdict line ("+2 more"). */
export const TONE_CHECK_LABEL_MAX = 3;

/**
 * The verdict line of a failed check, the why ("Tones: 只 should be zhǐ (3rd)"; "Sound: 是 should be shì";
 * "Missed: 了 (le)"), groups joined by " · ". `syllables` from `toneCheckSyllables` (Han characters in order).
 * "" when it passed.
 */
export function toneCheckLabel(result: ToneCheckResult | null | undefined, syllables: ReadonlyArray<string | null> = []): string {
  if (!result || result.pass) return '';
  const flagged = result.chars.map((c, i) => ({ c, syl: syllables[i] ?? null })).filter((x) => x.c.issue !== null);
  const shown = flagged.slice(0, TONE_CHECK_LABEL_MAX);
  const groups: string[] = [];
  const of = (kind: ToneIssue) => shown.filter((x) => x.c.issue === kind);
  const tones = of('tone');
  if (tones.length) {
    groups.push(`Tones: ${tones.map(({ c, syl }) => (syl ? `${c.char} should be ${syl} (${toneName(syl)})` : `${c.char} was off`)).join(', ')}`);
  }
  const sounds = of('sound');
  if (sounds.length) {
    groups.push(`Sound: ${sounds.map(({ c, syl }) => (syl ? `${c.char} should be ${syl}` : `${c.char} was off`)).join(', ')}`);
  }
  const missing = of('missing');
  if (missing.length) groups.push(`Missed: ${missing.map(({ c, syl }) => (syl ? `${c.char} (${syl})` : c.char)).join(', ')}`);
  const more = flagged.length - shown.length;
  return groups.join(' · ') + (more > 0 ? ` +${more} more` : '');
}

/** The small label under a flagged character. */
export function toneIssueLabel(issue: ToneIssue): string {
  return issue === 'tone' ? 'tone' : issue === 'sound' ? 'sound' : 'missed';
}

/** Why a check gave no verdict (analytics `reason`; the endpoint's `reason`). */
export type ToneCheckUnchecked =
  | 'offline'
  | 'timeout'
  | 'over_budget'
  | 'busy'
  | 'unsupported_audio'
  | 'not_configured'
  | 'nothing_heard'
  | 'failed';

/** `study.tone_check` `verdict`: pass, a ✗ by tone / by sound (missing counts as sound), or not checked. */
export type ToneCheckOutcome = 'pass' | 'tone' | 'sound' | 'unchecked';

export function toneCheckOutcome(result: ToneCheckResult | null | undefined): ToneCheckOutcome {
  if (!result) return 'unchecked';
  if (result.pass) return 'pass';
  return result.chars.every((c) => c.issue === null || c.issue === 'tone') ? 'tone' : 'sound';
}
