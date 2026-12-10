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
  FUSSY_TONE_SCORE,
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

const takes: Array<{ status: string; char_scores: CharScore[] }> = [
  { status: 'Success', char_scores: [{ char: '只', score: 84, error: 'None', tone_suspect: true }, { char: '有', score: 97, error: 'None', tone_suspect: true }] },
  { status: 'Success', char_scores: [{ char: '只', score: 72, error: 'None' }, { char: '有', score: null, error: 'Omission' }] },
  { status: 'Success', char_scores: [{ char: '我', score: 30, error: 'Insertion' }, { char: '好', score: 95, error: 'None', tone_suspect: true }] },
  { status: 'Success', char_scores: [{ char: '我', score: 30, error: 'Insertion' }] },
  { status: 'Success', char_scores: [] },
  { status: 'NoMatch', char_scores: [{ char: '只', score: null, error: 'Omission' }] },
  { status: 'InitialSilenceTimeout', char_scores: [] },
  { status: 'Success', char_scores: [{ char: '是', score: 92, error: 'Mispronunciation', tone_suspect: true }, { char: '的', score: 88, error: 'None' }] },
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
      normal_char_score: NORMAL_CHAR_SCORE,
      note: TONE_CHECK_NOTE,
      checking: TONES_CHECKING,
      not_checked: TONES_NOT_CHECKED,
      tones_label: TONES_LABEL,
      copy: TONE_CHECK_MODES.map((m) => ({ mode: m, label: TONE_CHECK_COPY[m].label, description: TONE_CHECK_COPY[m].description })),
      read: [null, '', 'fussy', 'normal', 'off', 'Fussy', 'strict'].map((v) => ({ v, is: isToneCheckMode(v), mode: toneCheckModeOf(v) })),
      chars: chars.flatMap((c) => TONE_CHECK_MODES.map((mode) => ({ c, mode, issue: toneCheckCharIssue(c, mode) }))),
      takes: takes.flatMap((t) => TONE_CHECK_MODES.map((mode) => ({ t, mode, result: judgeToneCheck(t, mode) }))),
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
