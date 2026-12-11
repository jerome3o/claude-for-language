/**
 * Golden vectors for "Tone check" (shared/pronunciation/toneCheck.ts): the modes and their words, what each Azure
 * character score means under each mode, a whole take's verdict, how it changes the answer's verdict, which reference
 * a check speaks for, the expected syllables and the why line. Writes tone-check.json; core ToneCheckParityTest
 * asserts ToneCheck.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CharScore } from '../../../shared/recordings/queue';
import type { AnswerVerdict } from '../../../shared/cards/answer';
import {
  DEFAULT_TONE_CHECK,
  FUSSY_FINAL_SCORE,
  FUSSY_TONE_LINES,
  FUSSY_TONE_SCORE,
  fussyToneLine,
  toneCheckBarFill,
  toneCheckCharA11y,
  toneCheckCharDetail,
  toneCheckPassMark,
  toneCheckTonesWire,
  toneContextOf,
  NORMAL_CHAR_SCORE,
  TONE_CHECK_COPY,
  TONE_CHECK_MODES,
  TONE_CHECK_NOTE,
  TONES_CHECKING,
  TONES_LABEL,
  TONES_NOT_CHECKED,
  isToneCheckMode,
  judgeToneCheck,
  toneCheckCharIssue,
  toneCheckedVerdict,
  toneCheckFits,
  toneCheckLabel,
  toneCheckModeOf,
  toneCheckOutcome,
  toneCheckReference,
  toneCheckSyllables,
  toneIssueLabel,
  toneName,
  type ToneCheckResult,
} from '../../../shared/pronunciation/toneCheck';


const OUT = process.argv[2];
if (!OUT) throw new Error('usage: tone-check <out-dir>');
mkdirSync(OUT, { recursive: true });

const ERRORS = ['None', 'Mispronunciation', 'Omission', 'Insertion'] as const;
const SCORES: Array<number | null> = [null, 0, 55.5, 69.9, 70, 79.9, 80, 84, 89.9, 90, 95, 100];
const chars: CharScore[] = [];
for (const error of ERRORS) for (const score of SCORES) for (const tone_suspect of [false, true]) chars.push({ char: '只', score, error, ...(tone_suspect ? { tone_suspect } : {}) });
// The recalibrated rule: the final's own score, Azure's lexicon tone (neutral = never a tone flag).
// The calibrated lines' edges (80 / 82 / 85 / 87) and the final's 76.
for (const score of [79.9, 80, 81, 81.9, 82, 84.9, 85, 86.9, 87, 88]) {
  for (const final_score of [undefined, 40, 74.9, 75, 75.9, 76, 80]) {
    for (const final_tone of [undefined, 3, 5]) {
      chars.push({ char: '是', score, error: 'None', tone_suspect: true, ...(final_score != null ? { final_score, initial_score: 95 } : {}), ...(final_tone != null ? { final_tone } : {}) });
    }
  }
}
/** Expected tone + what follows, as judgeToneCheck passes them (undefined = none given). */
const CONTEXTS: Array<{ tone?: number | null; nextTone?: number | null } | undefined> = [
  undefined, { tone: 4, nextTone: 4 }, { tone: 5 }, { tone: 3, nextTone: 5 }, { tone: null, nextTone: null },
  { tone: 2, nextTone: 4 }, { tone: 3, nextTone: null }, { tone: 1, nextTone: 5 },
];

const takes: Array<{ status: string; char_scores: CharScore[] }> = [
  { status: 'Success', char_scores: [{ char: '只', score: 84, error: 'None', tone_suspect: true }, { char: '有', score: 97, error: 'None', tone_suspect: true }] },
  { status: 'Success', char_scores: [{ char: '只', score: 72, error: 'None' }, { char: '有', score: null, error: 'Omission' }] },
  { status: 'Success', char_scores: [{ char: '我', score: 30, error: 'Insertion' }, { char: '好', score: 95, error: 'None', tone_suspect: true }] },
  { status: 'Success', char_scores: [{ char: '我', score: 30, error: 'Insertion' }] },
  { status: 'Success', char_scores: [] },
  { status: 'NoMatch', char_scores: [{ char: '只', score: null, error: 'Omission' }] },
  { status: 'InitialSilenceTimeout', char_scores: [] },
  { status: 'Success', char_scores: [{ char: '是', score: 92, error: 'Mispronunciation', tone_suspect: true }, { char: '的', score: 88, error: 'None' }] },
  // 牛舍是牛睡觉的地方。 said right: a run of 4th tones into a neutral 的, 80–88 with the finals weakest.
  {
    status: 'Success',
    char_scores: [
      { char: '牛', score: 94, error: 'None', initial_score: 96, final_score: 93, final_tone: 2 },
      { char: '舍', score: 90, error: 'None', tone_suspect: true, initial_score: 95, final_score: 88, final_tone: 4 },
      { char: '是', score: 84, error: 'None', tone_suspect: true, initial_score: 93, final_score: 79, final_tone: 4 },
      { char: '牛', score: 93, error: 'None', tone_suspect: true, initial_score: 95, final_score: 92, final_tone: 2 },
      { char: '睡', score: 82, error: 'None', tone_suspect: true, initial_score: 92, final_score: 77, final_tone: 4 },
      { char: '觉', score: 85, error: 'None', tone_suspect: true, initial_score: 94, final_score: 80, final_tone: 4 },
      { char: '的', score: 80, error: 'None', initial_score: 92, final_score: 72, final_tone: 5 },
      { char: '地', score: 88, error: 'None', tone_suspect: true, initial_score: 93, final_score: 85, final_tone: 4 },
      { char: '方', score: 86, error: 'None', initial_score: 90, final_score: 84, final_tone: 5 },
    ],
  },
  // …with 睡 clearly wrong (its final ≈ 40), and 是 a near miss.
  {
    status: 'Success',
    char_scores: [
      { char: '是', score: 83, error: 'None', tone_suspect: true, initial_score: 95, final_score: 70, final_tone: 4 },
      { char: '睡', score: 64, error: 'None', tone_suspect: true, initial_score: 95, final_score: 40, final_tone: 4 },
      { char: '觉', score: 85, error: 'None', tone_suspect: true, initial_score: 94, final_score: 80, final_tone: 4 },
      { char: '的', score: 70, error: 'None', tone_suspect: true, initial_score: 92, final_score: 60 },
    ],
  },
];
/** What judgeToneCheck may be given per take: nothing, the card's syllables, or tones (0 = unknown). */
const takeSyllables: Array<{ syllables?: Array<string | null>; tones?: number[] } | null> = [
  null,
  { syllables: ['niú', 'shè', 'shì', 'niú', 'shuì', 'jiào', 'de', 'dì', 'fang'] },
  { syllables: ['shì', 'shuì', 'jiào', 'de'] },
  { tones: [4, 4, 4, 5] },
  { tones: [0, 0, 4, 5] },
  { syllables: ['zhi', 'yǒu'] },
];

const VERDICTS: AnswerVerdict[] = ['exact', 'punctuation_only', 'equivalent', 'alternative', 'sound', 'contains', 'dropped', 'close', 'wrong'];
const results: Array<ToneCheckResult | null> = [
  null,
  { pass: true, chars: [{ char: '只', score: 95, issue: null }] },
  { pass: false, chars: [{ char: '只', score: 60, issue: 'tone' }, { char: '有', score: 95, issue: null }] },
  { pass: false, chars: [{ char: '只', score: 60, issue: 'sound' }] },
  { pass: false, chars: [{ char: '只', score: 60, issue: 'tone' }, { char: '有', score: null, issue: 'missing' }] },
];

const AUTO: Record<string, string> = { 银行: 'yín háng', 一个: 'yī gè', 不是: 'bù shì', 只有: 'zhǐ yǒu', 我去银行取钱: 'wǒ qù yín háng qǔ qián', 好: 'hǎo' };
const auto = (t: string) => AUTO[t] ?? '';
const syllableCases: Array<{ reference: string; pinyin: string | null; auto: boolean }> = [
  { reference: '只有', pinyin: 'zhǐyǒu', auto: false },
  { reference: '只有', pinyin: 'zhǐ yǒu', auto: true },
  { reference: '一个', pinyin: 'yī gè', auto: false },
  { reference: '一个', pinyin: null, auto: true },
  { reference: '不是', pinyin: null, auto: true },
  { reference: '银行', pinyin: 'yin2 hang2', auto: true },
  { reference: '银行', pinyin: null, auto: false },
  { reference: '我去银行取钱。', pinyin: 'Wǒ qù yínháng qǔ qián.', auto: true },
  { reference: '我去银行取钱。', pinyin: null, auto: true },
  { reference: '好', pinyin: 'hǎo', auto: false },
];

const labelCases: Array<{ result: ToneCheckResult | null; syllables: Array<string | null> }> = [
  { result: null, syllables: [] },
  { result: { pass: false, chars: [{ char: '是', score: 70, issue: 'tone' }, { char: '睡', score: 70, issue: 'tone' }] }, syllables: ['shì', 'shuì'] },
  { result: { pass: false, chars: [{ char: '是', score: 70, issue: 'tone' }, { char: '睡', score: 70, issue: 'tone' }] }, syllables: [null, 'shuì'] },
  { result: results[1], syllables: ['zhǐ'] },
  { result: results[2], syllables: ['zhǐ', 'yǒu'] },
  { result: results[2], syllables: [null, null] },
  { result: results[3], syllables: ['zhǐ'] },
  { result: results[4], syllables: ['zhǐ', 'yǒu'] },
  { result: results[4], syllables: [] },
  {
    result: {
      pass: false,
      chars: [
        { char: '我', score: 50, issue: 'sound' },
        { char: '是', score: 70, issue: 'tone' },
        { char: '学', score: null, issue: 'missing' },
        { char: '生', score: 60, issue: 'tone' },
        { char: '了', score: 60, issue: 'tone' },
      ],
    },
    syllables: ['wǒ', 'shì', 'xué', 'shēng', 'le'],
  },
];

const fitsCases = [
  { reference: '我去银行取钱。', word: '银行', exampleHanzi: '我去银行取钱。', sentenceAttempt: true },
  { reference: '我去银行取钱。', word: '银行', exampleHanzi: '我去银行取钱。', sentenceAttempt: false },
  { reference: '银行', word: '银行', exampleHanzi: null, sentenceAttempt: false },
  { reference: '银行', word: '银行', exampleHanzi: null, sentenceAttempt: true },
  { reference: '银行', word: '银行', exampleHanzi: '我去银行取钱。', sentenceAttempt: false },
  { reference: '银', word: '银行', exampleHanzi: null, sentenceAttempt: false },
  { reference: '银行', word: ' 银行 ', exampleHanzi: '  ', sentenceAttempt: false },
];

writeFileSync(
  join(OUT, 'tone-check.json'),
  JSON.stringify(
    {
      modes: TONE_CHECK_MODES,
      default: DEFAULT_TONE_CHECK,
      fussy_tone_score: FUSSY_TONE_SCORE,
      fussy_final_score: FUSSY_FINAL_SCORE,
      fussy_tone_lines: FUSSY_TONE_LINES,
      lines: [null, 1, 2, 3, 4, 5].flatMap((tone) => [null, 1, 4, 5].map((next) => ({
        tone, next, context: toneContextOf(next), line: fussyToneLine(tone, next),
        marks: TONE_CHECK_MODES.map((m) => toneCheckPassMark(m, tone, next)),
      }))),
      normal_char_score: NORMAL_CHAR_SCORE,
      note: TONE_CHECK_NOTE,
      checking: TONES_CHECKING,
      not_checked: TONES_NOT_CHECKED,
      tones_label: TONES_LABEL,
      copy: TONE_CHECK_MODES.map((m) => ({ mode: m, label: TONE_CHECK_COPY[m].label, description: TONE_CHECK_COPY[m].description })),
      read: [null, '', 'fussy', 'normal', 'off', 'Fussy', 'strict'].map((v) => ({ v, is: isToneCheckMode(v), mode: toneCheckModeOf(v) })),
      chars: chars.flatMap((c) => TONE_CHECK_MODES.flatMap((mode) => CONTEXTS.map((ctx) => ({ c, mode, ctx: ctx ?? null, issue: toneCheckCharIssue(c, mode, ctx) })))),
      takes: takes.flatMap((t) =>
        TONE_CHECK_MODES.flatMap((mode) =>
          takeSyllables.map((given) => ({ t, mode, given, result: judgeToneCheck(t, mode, given?.syllables ?? given?.tones ?? undefined) }))
        )
      ),
      wires: [[], [null, null], ['shì', null, 'de'], ['niú', 'shè']].map((syl) => ({ syl, out: toneCheckTonesWire(syl) })),
      details: takes.flatMap((t) => {
        const r = judgeToneCheck(t, 'fussy');
        return (r?.chars ?? []).flatMap((c) => [null, 'shì', 'de'].map((syl) => ({ c, syl, fill: toneCheckBarFill(c), a11y: toneCheckCharA11y(c), detail: toneCheckCharDetail(c, syl) })));
      }),
      verdicts: VERDICTS.flatMap((v) => results.map((r) => ({ v, r, out: toneCheckedVerdict(v, r), outcome: toneCheckOutcome(r) }))),
      references: [['银行', '我去银行取钱。'], ['银行', null], ['银行', '  '], [' 银行 ', null]].map(([w, e]) => ({ w, e, out: toneCheckReference(w as string, e) })),
      fits: fitsCases.flatMap((f) => VERDICTS.map((v) => ({ ...f, v, out: toneCheckFits({ ...f, verdict: v }) }))),
      auto: AUTO,
      syllables: syllableCases.map((c) => ({ ...c, out: toneCheckSyllables(c.reference, c.pinyin, c.auto ? auto : undefined) })),
      tone_names: ['mā', 'má', 'mǎ', 'mà', 'ma', 'lǜ'].map((s) => ({ s, name: toneName(s) })),
      issue_labels: (['tone', 'sound', 'missing'] as const).map((i) => ({ i, label: toneIssueLabel(i) })),
      labels: labelCases.map((c) => ({ ...c, out: toneCheckLabel(c.result, c.syllables) })),
    },
    null,
    2
  )
);
