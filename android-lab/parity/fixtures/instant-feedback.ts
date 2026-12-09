/**
 * Instant feedback (shared/instant-feedback, docs/INSTANT_FEEDBACK.md): the flags and route a set of signals raises,
 * the line a surface shows (chips, the automatic better version, the Coach link, final, the first chip's glyph), the fix's problem line, a stored result read
 * back, the read card's "used it in a sentence" rule and the task line. Writes instant-feedback.json;
 * core InstantFeedbackParityTest asserts InstantFeedback.kt matches exactly.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  INSTANT_CHIP_LABEL, INSTANT_COACH_LABEL, INSTANT_BETTER_LABEL, INSTANT_BETTER_READY_GLYPH, INSTANT_USED_IN_SENTENCE,
  instantChipLead, type InstantBetterStatus, type InstantChipTone,
  instantFixProblem, instantRoute, instantView, isQuietInstant, isSentenceAttempt, parseInstantResult, readSentenceTask,
  sentenceTone, sentenceToneChip, sentenceWordPill, SENTENCE_TONE_ICON,
  type InstantSignals,
  normalizePillReview, pillRow, reconcileWithPills, reviewPillIds, instantSurfaceForExercise, STRONG_FLAGS,
  PILL_CLEARED_NOTE, PILL_CHECKED_AGAIN_NOTE, PILL_FLAGGED_NOTE, PILL_REASON_LOADING, PILL_REASON_OFFLINE, PILL_REASON_FAILED, PILL_SECOND_LOOK,
  type PillReview,
} from '../../../shared/instant-feedback';
import { matchedExampleSentence } from '../../../shared/instant-feedback/exampleMatch';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: instant-feedback <out-dir>');
mkdirSync(OUT, { recursive: true });

const MEANINGS = ['yes', 'partly', 'no'] as const;
const LEVELS = [1, 2, 3, 4] as const;
const ERRORS = ['none', 'minor', 'serious'] as const;
const P_BETTER = [0, 0.1, 0.19999, 0.2, 0.35, 0.49999, 0.5, 0.9, 1];

const routes = [] as unknown[];
for (const meaning of MEANINGS) for (const understandable of LEVELS) for (const natural of LEVELS) for (const errors of ERRORS) for (const p_better of P_BETTER) {
  const signals: InstantSignals = { meaning, p_meaning_yes: meaning === 'yes' ? 0.9 : 0.2, understandable, natural, errors, p_better };
  const result = instantRoute(signals);
  const views = [] as unknown[];
  for (const claudeChecking of [false, true]) for (const allowFinal of [false, true]) {
    views.push({ claudeChecking, allowFinal, view: instantView(result, { claudeChecking, allowFinal }) });
  }
  const tones = [] as unknown[];
  for (const exampleMatch of [false, true]) for (const reading of [false, true]) tones.push({ exampleMatch, reading, tone: sentenceTone({ exampleMatch, result, reading }) });
  routes.push({ signals, result, views, quiet: isQuietInstant(result), tones, problem: instantFixProblem(result) });
}

const parsed = [
  { signals: { meaning: 'yes', p_meaning_yes: 0.9, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 } },
  { route: 'clean', signals: { meaning: 'yes', p_meaning_yes: 1.5, understandable: 4, natural: 4, errors: 'none', p_better: -1 } },
  { signals: { meaning: 'maybe', p_meaning_yes: 0.9, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 } },
  { signals: { meaning: 'yes', p_meaning_yes: 0.9, understandable: 5, natural: 4, errors: 'none', p_better: 0.05 } },
  { signals: { meaning: 'yes', p_meaning_yes: 0.9, understandable: 4, natural: 4, errors: 'tiny', p_better: 0.05 } },
  { signals: { meaning: 'yes', p_meaning_yes: 0.9, understandable: 4, natural: 4, errors: 'none' } },
  { signals: null },
  {},
].map((raw) => ({ raw, result: parseInstantResult(raw) }));

const HANZI = ['银行', '好', '学中文', '我去银行。', '一二三四五', '𠮷野家', 'ABC', ''];
const TRANSCRIPTS = ['银行', '银行。', '去银行', '我去银行', '我去银行取钱。', '好好好', '我很好', 'hello 银行 ok', '昨天我去银行了', '我学中文很久了', '𠮷野家很好吃', ''];
const CARD_TYPES = ['hanzi_to_meaning', 'meaning_to_hanzi'];
const TAKES = [
  { isMatch: false, containsExpected: true },
  { isMatch: true, containsExpected: false },
  { isMatch: false, containsExpected: false },
  null,
];
const attempts = [] as unknown[];
for (const cardType of CARD_TYPES) for (const hanzi of HANZI) for (const transcript of TRANSCRIPTS) for (const comparison of TAKES) {
  attempts.push({ cardType, hanzi, transcript, comparison, attempt: isSentenceAttempt({ cardType, hanzi, transcript, comparison }) });
}

const tasks = [['银行', 'bank'], [' 银行 ', ' bank '], ['银行', ''], ['银行', null], ['学中文', 'to study Chinese']]
  .map(([hanzi, english]) => ({ hanzi, english, task: readSentenceTask(hanzi as string, english) }));

// Nov 2026: the per-target-word flags (sentence_making) and the pills Claude sees (shared/instant-feedback/pills.ts).
const BASES: InstantSignals[] = [
  { meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 },
  { meaning: 'yes', p_meaning_yes: 0.8, understandable: 3, natural: 3, errors: 'minor', p_better: 0.3 },
  { meaning: 'partly', p_meaning_yes: 0.3, understandable: 1, natural: 1, errors: 'serious', p_better: 0.97 },
  { meaning: 'no', p_meaning_yes: 0.05, understandable: 2, natural: 2, errors: 'serious', p_better: 0.9 },
  { meaning: 'yes', p_meaning_yes: 0.9, understandable: 4, natural: 2, errors: 'none', p_better: 0.85 },
];
const targetRoutes = BASES.flatMap((b) => (['correct', 'misused', 'missing'] as const).map((target) => {
  const signals: InstantSignals = { ...b, target };
  const result = instantRoute(signals);
  return { signals, result, checking: instantView(result, { claudeChecking: true }), problem: instantFixProblem(result) };
}));
const REVIEWS = (ids: string[]): PillReview[][] => [
  [],
  ids.map((id) => ({ id: id as PillReview['id'], agree: true, note: '' })),
  ids.map((id) => ({ id: id as PillReview['id'], agree: false, note: `Claude on ${id}` })),
  ids.map((id, i) => ({ id: id as PillReview['id'], agree: i % 2 === 0, note: i % 2 === 0 ? 'yes, that is it' : '' })),
];
const pills = BASES.flatMap((b) => [undefined, 'missing', 'misused'].map((target) => {
  const result = instantRoute(target ? { ...b, target: target as InstantSignals['target'] } : b);
  const ids = reviewPillIds(result);
  return {
    signals: result.signals, ids,
    checkingRow: pillRow(result, { checking: true }),
    cases: REVIEWS(ids).flatMap((review) => [[] as string[], ids.filter((id) => (STRONG_FLAGS as readonly string[]).includes(id))].map((checkedAgain) => ({
      review, checkedAgain,
      row: pillRow(result, { checking: false, review, checkedAgain }),
      reconcile: (['right', 'close', 'wrong'] as const).map((state) => ({ state, out: reconcileWithPills(state, result, review) })),
    }))),
  };
}));
const reviews = [
  { raw: [{ id: 'more_natural', agree: false, note: '  Topic first is   natural. ' }, { id: 'bogus', agree: true }, { id: 'more_natural', agree: true }, { id: 'clear', agree: true, note: 'x'.repeat(100) }], ids: ['clear', 'more_natural'] },
  { raw: [{ id: 'clear', agree: true }], ids: [] },
  { raw: [], ids: ['clear'] },
].map((c) => ({ ...c, out: normalizePillReview(c.raw, c.ids as never) }));
const surfaces = ['translate', 'listen_translate', 'oral_expression', 'speak', 'sentence_making', 'read_aloud', 'scramble'].map((t) => ({ type: t, surface: instantSurfaceForExercise(t) }));

// Saying one of the note's example sentences (shared/instant-feedback/exampleMatch.ts): no instant read.
const EXAMPLE_SETS: string[][] = [
  ['他是一个内心强大的人。', '我们的国家越来越强大。'],
  ['他在学习方面很聪明。', '在这方面，我们还要努力。'],
  ['我有三本书。'],
];
const EXAMPLE_TAKES = [
  '他是一个内心强大的人', '她是一个内心强大的人', '它是一个内心强大的人', '他一个内心强大的人', '我们的国家 越来越强大！',
  '我觉得他是一个内心强大的人', '学习方面他很聪明', '他在学习方面很聪明', '他再学习方面很聪明', '在这方面我们还要努力',
  '我有3本书', '我有三本树', '', 'hello', '我有三本书儿',
];
const exampleMatches = EXAMPLE_SETS.flatMap((examples) => EXAMPLE_TAKES.map((take) => ({ take, examples, match: matchedExampleSentence(take, examples) })));

writeFileSync(join(OUT, 'instant-feedback.json'), JSON.stringify({
  targetRoutes, pills, reviews, surfaces,
  pillCopy: { cleared: PILL_CLEARED_NOTE, checkedAgain: PILL_CHECKED_AGAIN_NOTE, flagged: PILL_FLAGGED_NOTE, loading: PILL_REASON_LOADING, offline: PILL_REASON_OFFLINE, failed: PILL_REASON_FAILED, secondLook: PILL_SECOND_LOOK },
  labels: { chips: INSTANT_CHIP_LABEL, coach: INSTANT_COACH_LABEL, better: INSTANT_BETTER_LABEL, betterReady: INSTANT_BETTER_READY_GLYPH, usedInSentence: INSTANT_USED_IN_SENTENCE },
  chipLeads: (['good', 'flag', 'neutral'] as InstantChipTone[]).flatMap((tone) => (['none', 'loading', 'ready', 'same', 'failed'] as InstantBetterStatus[]).flatMap((better) => [false, true].map((first) => ({
    tone, better, first, lead: instantChipLead(tone, better, first),
  })))),
  sentenceTones: (['right', 'close', 'wrong', 'checking', 'unknown'] as const).flatMap((tone) => [false, true].map((example) => ({
    tone, example, chip: sentenceToneChip(tone, example), icon: SENTENCE_TONE_ICON[tone],
  }))),
  noToneRead: [false, true].flatMap((exampleMatch) => [false, true].map((reading) => ({ exampleMatch, reading, tone: sentenceTone({ exampleMatch, result: null, reading }) }))),
  wordPills: ['方面', ' 银行 ', ''].map((word) => ({ word, pill: sentenceWordPill(word) })),
  exampleMatches,
  routes, parsed, attempts, tasks,
}));
