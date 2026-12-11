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
 *   Fussy (THE DEFAULT) — a character whose TONE may be off, or ANY character under the Normal rule below, makes the
 *                         spoken answer ✗ even when the transcript matched. Azure gives no tone score for zh-CN, so
 *                         "the tone may be off" needs all of (Dec 2026 recalibration — `fussyToneIssue`):
 *                           · the expected syllable has a real tone (a neutral 的 了 吗 子 is NEVER a tone problem);
 *                           · the weakest phoneme of the syllable is its toned final (`tone_suspect`);
 *                           · the syllable scores under its tone line (`fussyToneLine`, by tone and what follows);
 *                           · and the final's own score is under FUSSY_FINAL_SCORE (when Azure gave phonemes).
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

/** Normal (and Fussy, for every character): the queue's "sounded off" line. */
export const NORMAL_CHAR_SCORE = WEAK_CHAR_SCORE;

/**
 * Fussy's tone lines — where these numbers come from:
 *
 * CALIBRATED (Dec 2026). The first Fussy rule (#911) failed a tone-suspect syllable under 90 on the claim "natives
 * score ≈ 90+"; Jerome's 牛舍是牛睡觉的地方。, said correctly, came back "Tones: 是 睡 觉 +1 more". The provisional
 * follow-up was a uniform 85 (+ a weak final under 75). Then `tone_check_calibrate` (admin MCP;
 * services/pronunciation/calibration.ts) scored 200 of our own MiniMax clips — native-like audio, 1,705 syllables —
 * through the same Azure path that grades spoken answers: 41% of those native clips failed the uniform 85. Each line
 * is now the 5th percentile of native syllable scores for that tone × what follows, floored, never under the Normal
 * line (`tone_check_stats` → `native.suggested`), so native audio almost never fails. Each array is the lines for
 * tones 1, 2, 3, 4.
 */
export type ToneContext = 'default' | 'before_4th' | 'before_neutral';
export const FUSSY_TONE_LINES: Readonly<Record<ToneContext, readonly [number, number, number, number]>> = {
  default: [80, 80, 82, 80],
  before_4th: [80, 87, 82, 80],
  before_neutral: [80, 80, 85, 80],
};
/** The line when the expected tone isn't known (no pinyin lines up, no phonemes) — not calibrated (no tone to look up). */
export const FUSSY_TONE_SCORE = 85;
/**
 * Fussy: the final's own phoneme score must ALSO be under this for a tone flag (the stronger evidence — a soft
 * syllable whose final held up is not a wrong tone). Calibrated with the lines: the 5th percentile of native finals
 * on toned syllables.
 */
export const FUSSY_FINAL_SCORE = 76;

/** What follows a syllable, for its line: a 4th tone, a neutral tone, or anything else / the end. */
export function toneContextOf(nextTone: number | null | undefined): ToneContext {
  return nextTone === 4 ? 'before_4th' : nextTone === 5 ? 'before_neutral' : 'default';
}

/** Fussy's tone line for a syllable of `tone` (1–4) before `nextTone`; FUSSY_TONE_SCORE when the tone is unknown. */
export function fussyToneLine(tone: number | null | undefined, nextTone: number | null | undefined): number {
  if (tone == null || tone < 1 || tone > 4) return FUSSY_TONE_SCORE;
  return FUSSY_TONE_LINES[toneContextOf(nextTone)][tone - 1];
}

/** The pass mark drawn on a character's bar: Fussy's tone line for a toned syllable, else the Normal line. */
export function toneCheckPassMark(mode: ToneCheckMode, tone: number | null | undefined, nextTone: number | null | undefined): number {
  return mode === 'fussy' && tone !== 5 ? fussyToneLine(tone, nextTone) : NORMAL_CHAR_SCORE;
}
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
  /** The pass mark under this mode (`toneCheckPassMark`) — the line on the character's bar. */
  line?: number;
  /** The tone expected (1–4, 5 = neutral), null = unknown. */
  tone?: number | null;
  /** Azure's phoneme scores (null = not given): the consonant and the vowel / tone part. */
  initial_score?: number | null;
  final_score?: number | null;
}

/** Where the expected tone of each judged character comes from: the card's syllables, else Azure's lexicon. */
export interface ToneCheckCharContext {
  tone?: number | null;
  nextTone?: number | null;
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

/** The expected tone of a character: the context's (from the card's pinyin), else Azure's lexicon, else null. */
function expectedTone(s: CharScore, ctx?: ToneCheckCharContext): number | null {
  const t = ctx?.tone ?? s.final_tone ?? null;
  return t != null && t >= 1 && t <= 5 ? t : null;
}

/** Fussy's extra rule: may this character's tone be off (it is not flagged under the Normal rule)? */
export function fussyToneIssue(s: CharScore, ctx?: ToneCheckCharContext): boolean {
  const tone = expectedTone(s, ctx);
  if (tone === 5 || !s.tone_suspect || s.score == null) return false;
  if (s.score >= fussyToneLine(tone, ctx?.nextTone ?? null)) return false;
  return s.final_score == null || s.final_score < FUSSY_FINAL_SCORE;
}

/**
 * One character under a mode (null = fine; `off` flags nothing). A neutral-tone syllable (the card's pinyin, else
 * Azure's lexicon) is never a `tone` problem — only a sound / a missed one under the Normal rule.
 */
export function toneCheckCharIssue(s: CharScore, mode: ToneCheckMode, ctx?: ToneCheckCharContext): ToneIssue | null {
  if (mode === 'off' || s.error === 'Insertion') return null;
  if (s.error === 'Omission') return 'missing';
  const kind: ToneIssue = s.tone_suspect && expectedTone(s, ctx) !== 5 ? 'tone' : 'sound';
  if (s.error === 'Mispronunciation') return kind;
  if (s.score != null && s.score < NORMAL_CHAR_SCORE) return kind;
  if (mode === 'fussy' && fussyToneIssue(s, ctx)) return 'tone';
  return null;
}

/**
 * The take judged under `mode`: null when there is nothing to judge (Off, nothing recognised, no reference
 * characters) — "not checked", the transcript decides. `syllables` (from `toneCheckSyllables`, one per Han character
 * of the reference — or the tones themselves, 1–5, 0 = unknown) give each character's expected tone; without them (or when they don't line up) Azure's own
 * lexicon tone is used.
 */
export function judgeToneCheck(
  input: ToneCheckInput | null | undefined,
  mode: ToneCheckMode,
  syllables?: ReadonlyArray<string | number | null> | null
): ToneCheckResult | null {
  if (!input || mode === 'off' || input.status !== 'Success') return null;
  const kept = (input.char_scores ?? []).filter((s) => s.error !== 'Insertion');
  if (kept.length === 0) return null;
  const aligned = syllables && syllables.length === kept.length ? syllables : null;
  const tones = kept.map((s, i) => {
    const syl = aligned?.[i];
    const tone = typeof syl === 'number' ? syl : syl ? syllableTone(syl) : null;
    return expectedTone(s, tone ? { tone } : undefined);
  });
  const chars: ToneCheckChar[] = kept.map((s, i) => {
    const ctx: ToneCheckCharContext = { tone: tones[i], nextTone: tones[i + 1] ?? null };
    return {
      char: s.char,
      score: s.score,
      issue: toneCheckCharIssue(s, mode, ctx),
      line: toneCheckPassMark(mode, tones[i], ctx.nextTone),
      tone: tones[i],
      initial_score: s.initial_score ?? null,
      final_score: s.final_score ?? null,
    };
  });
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

/**
 * The expected tones as the device sends them with a take (`tones` on POST /api/pronunciation/assess) and the
 * server stores them (`expected_tones`): one digit per Han character, space separated, 0 = unknown. "" when none known.
 */
export function toneCheckTonesWire(syllables: ReadonlyArray<string | null>): string {
  if (!syllables.some((x) => x)) return '';
  return syllables.map((x) => (x ? syllableTone(x) : 0)).join(' ');
}

/** The wire form back: one tone per character (0 = unknown), null when malformed or not `n` long. */
export function parseToneCheckTones(raw: unknown, n: number): number[] | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const parts = raw.trim().split(/\s+/);
  if (parts.length !== n || !parts.every((p) => /^[0-5]$/.test(p))) return null;
  return parts.map(Number);
}

/** "1st" … "4th", "neutral". */
export function toneName(syllable: string): string {
  const t = syllableTone(syllable);
  return t === 1 ? '1st' : t === 2 ? '2nd' : t === 3 ? '3rd' : t === 4 ? '4th' : 'neutral';
}

/** At most this many characters are named in the verdict line ("+2 more"). */
export const TONE_CHECK_LABEL_MAX = 3;

/**
 * The verdict line of a failed check, the why — honest that a tone flag is a guess (Azure scores no tones):
 * "Tones: 是 may be off — should be shì (4th)"; "Tones may be off: 是 shì (4th), 睡 shuì (4th)"; "Sound: 是 should be
 * shì"; "Missed: 了 (le)"; groups joined by " · ". `syllables` from `toneCheckSyllables` (Han characters in order).
 * "" when it passed.
 */
export function toneCheckLabel(result: ToneCheckResult | null | undefined, syllables: ReadonlyArray<string | null> = []): string {
  if (!result || result.pass) return '';
  const flagged = result.chars.map((c, i) => ({ c, syl: syllables[i] ?? null })).filter((x) => x.c.issue !== null);
  const shown = flagged.slice(0, TONE_CHECK_LABEL_MAX);
  const groups: string[] = [];
  const of = (kind: ToneIssue) => shown.filter((x) => x.c.issue === kind);
  const tones = of('tone');
  if (tones.length === 1) {
    const { c, syl } = tones[0];
    groups.push(`Tones: ${c.char} may be off${syl ? ` — should be ${syl} (${toneName(syl)})` : ''}`);
  } else if (tones.length > 1) {
    groups.push(`Tones may be off: ${tones.map(({ c, syl }) => (syl ? `${c.char} ${syl} (${toneName(syl)})` : c.char)).join(', ')}`);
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

/** The small label under a flagged character ("tone?" — a guess, see above). */
export function toneIssueLabel(issue: ToneIssue): string {
  return issue === 'tone' ? 'tone?' : issue === 'sound' ? 'sound' : 'missed';
}

/** A character's score as its bar fills (0–100; a missed one is empty). */
export function toneCheckBarFill(c: Pick<ToneCheckChar, 'score' | 'issue'>): number {
  if (c.issue === 'missing' || c.score == null) return 0;
  return Math.max(0, Math.min(100, Math.round(c.score)));
}

function verdictWords(issue: ToneIssue | null): string {
  return issue === 'tone' ? 'the tone may be off' : issue === 'sound' ? 'the sound was off' : issue === 'missing' ? 'not heard' : 'sounded fine';
}

/** The bar's accessible label: "是 82 of 100, needs 85 — the tone may be off"; "了 not heard". */
export function toneCheckCharA11y(c: ToneCheckChar): string {
  if (c.issue === 'missing' || c.score == null) return `${c.char} not heard`;
  const line = c.line ?? NORMAL_CHAR_SCORE;
  return `${c.char} ${Math.round(c.score)} of 100, needs ${line} — ${verdictWords(c.issue)}`;
}

/** One phoneme part in the tap-for-numbers sheet. */
export interface ToneCheckPart {
  part: 'initial' | 'final';
  /** "the consonant" / "the vowel / tone part". */
  label: string;
  score: number;
  /** The weaker of the two. */
  weakest: boolean;
}

/** What the tap-for-numbers sheet shows for one character (both apps draw these words). */
export interface ToneCheckCharDetail {
  char: string;
  /** "82 of 100" / "Not heard". */
  score: string;
  /** "Needs 85". */
  needs: string;
  /** "The tone may be off" / "Sounded fine" … */
  verdict: string;
  /** Consonant + vowel/tone part scores (empty when Azure gave no phonemes, or it was missed). */
  parts: ToneCheckPart[];
  /** "Should be shì (4th)", null when no pinyin lines up. */
  expected: string | null;
}

export function toneCheckCharDetail(c: ToneCheckChar, syllable?: string | null): ToneCheckCharDetail {
  const missed = c.issue === 'missing' || c.score == null;
  const parts: ToneCheckPart[] = [];
  if (!missed) {
    if (c.initial_score != null) parts.push({ part: 'initial', label: 'the consonant', score: Math.round(c.initial_score), weakest: false });
    if (c.final_score != null) parts.push({ part: 'final', label: 'the vowel / tone part', score: Math.round(c.final_score), weakest: false });
    if (parts.length) {
      const low = parts.reduce((a, b) => (b.score < a.score ? b : a));
      low.weakest = true;
    }
  }
  const v = verdictWords(c.issue);
  return {
    char: c.char,
    score: missed ? 'Not heard' : `${Math.round(c.score as number)} of 100`,
    needs: `Needs ${c.line ?? NORMAL_CHAR_SCORE}`,
    verdict: v.charAt(0).toUpperCase() + v.slice(1),
    parts,
    expected: syllable ? `Should be ${syllable} (${toneName(syllable)})` : null,
  };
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
