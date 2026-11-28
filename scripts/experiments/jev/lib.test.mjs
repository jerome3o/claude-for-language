// node --test scripts/experiments/jev/  (the experiment's pure part: label mapping, extraction, sampling, aggregates)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateProvider, cohenKappa, collapseProbabilities, describeSample, extractExamples, isCreditStop, mapAnswerVerdict,
  mapSentenceGrade, percentile, renderReport, sample, shapeOf, toLabel,
} from './lib.mjs';

test('verdicts and grades map to right / close / wrong', () => {
  assert.equal(mapAnswerVerdict('correct'), 'right');
  assert.equal(mapAnswerVerdict('acceptable'), 'right');
  assert.equal(mapAnswerVerdict('almost'), 'close');
  assert.equal(mapAnswerVerdict('wrong'), 'wrong');
  assert.equal(mapAnswerVerdict('nope'), null);
  assert.equal(mapSentenceGrade('right'), 'right');
  assert.equal(mapSentenceGrade('needs_work'), 'close');
  assert.equal(mapSentenceGrade('wrong'), 'wrong');
  assert.equal(toLabel('answer', 'close'), 'close');
  assert.equal(toLabel('answer', 'acceptable'), 'right');
  assert.equal(toLabel('sentence', 'needs_work'), 'close');
  assert.equal(toLabel('sentence', undefined), null);
});

test('production-label probabilities are summed into three', () => {
  assert.deepEqual(collapseProbabilities('answer', { correct: 0.5, acceptable: 0.25, almost: 0.2, wrong: 0.05 }), { right: 0.75, close: 0.2, wrong: 0.05 });
  assert.deepEqual(collapseProbabilities('sentence', { right: 0.1, needs_work: 0.6, wrong: 0.3 }), { right: 0.1, close: 0.6, wrong: 0.3 });
});

const translateSpec = JSON.stringify({ type: 'translate', english: 'I am busy.', reference_hanzi: '我很忙。', reference_pinyin: 'Wǒ hěn máng.' });
const deps = { exactHeadline: 'Exactly right — nice!', sentenceGradeOf: (f) => f.grade };

test('extraction: main answers and earlier tries, exact matches and duplicates left out', () => {
  const rows = [
    { title: 'Busy', spec_ex: translateSpec, ex: JSON.stringify({ type: 'translate', answer: { text: '我忙', input: 'spoken', check: { verdict: 'acceptable', headline: 'ok' }, tries: [{ text: '我是忙', check: { verdict: 'almost', headline: 'x' } }] } }) },
    { title: 'Busy', spec_ex: translateSpec, ex: JSON.stringify({ type: 'translate', answer: { text: '我很忙。', check: { verdict: 'correct', headline: 'Exactly right — nice!' } } }) },
    { title: 'Busy', spec_ex: translateSpec, ex: JSON.stringify({ type: 'translate', answer: { text: '我忙', input: 'spoken', check: { verdict: 'acceptable', headline: 'ok' } } }) },
    { title: 'S', spec_ex: JSON.stringify({ type: 'sentence_making', words: [{ hanzi: '本来' }], task: 'Plans' }), ex: JSON.stringify({ type: 'sentence_making', answer: { text: '我本来要去。', feedback: { grade: 'needs_work', verdict: 'minor', uses_all_words: true, comment: '' } } }) },
    { title: 'L', spec_ex: JSON.stringify({ type: 'listen_translate', audio: { hanzi: '她来了', english: 'She came' } }), ex: JSON.stringify({ type: 'listen_translate', answer: { text: '他来了', check: { verdict: 'wrong', headline: 'h' } } }) },
    { title: 'x', spec_ex: null, ex: '{bad' },
  ];
  const { examples, stats } = extractExamples(rows, deps);
  assert.equal(stats.exact_match_skipped, 1);
  assert.equal(stats.duplicates, 1);
  assert.equal(stats.unparsable, 1);
  assert.deepEqual(examples.map((e) => [e.exercise_type, e.reference, e.input]), [
    ['translate', 'right', 'spoken'],
    ['translate', 'close', 'typed'],
    ['sentence_making', 'close', 'typed'],
    ['listen_translate', 'wrong', 'typed'],
  ]);
  assert.equal(examples[0].prompt_en, 'I am busy.');
  assert.equal(examples[0].focus, 'Busy');
  assert.deepEqual(examples[2].words, ['本来']);
  assert.equal(examples[3].model_answer, '她来了');
});

test('sampling is seeded, capped and spread across types', () => {
  const ex = [
    ...Array.from({ length: 10 }, (_, i) => ({ exercise_type: 'translate', i })),
    ...Array.from({ length: 2 }, (_, i) => ({ exercise_type: 'sentence_making', i })),
  ];
  const a = sample(ex, 6);
  assert.equal(a.length, 6);
  assert.equal(a.filter((e) => e.exercise_type === 'sentence_making').length, 2);
  assert.deepEqual(sample(ex, 6), a);
  assert.equal(sample(ex, 100).length, 12);
});

test('percentiles and kappa', () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90), 9);
  assert.equal(percentile([], 50), null);
  assert.equal(cohenKappa([['right', 'right'], ['wrong', 'wrong']]), 1);
  assert.equal(cohenKappa([]), null);
  const k = cohenKappa([['right', 'right'], ['right', 'wrong'], ['wrong', 'wrong'], ['wrong', 'right']]);
  assert.equal(k, 0);
});

test('aggregate: agreement, confusion, calibration, latency, errors', () => {
  const r = (reference, label, ms, confidence, extra = {}) => ({ reference, label, ms, confidence, ok: true, exercise_type: 'translate', input: 'typed', ...extra });
  const agg = aggregateProvider([
    r('right', 'right', 100, 0.95),
    r('right', 'close', 200, 0.6),
    r('close', 'close', 300, 0.8),
    r('wrong', 'right', 400, 0.3, { exercise_type: 'sentence_making' }),
    { reference: 'right', ok: false, error: 'http_429', exercise_type: 'translate', input: 'typed' },
  ]);
  assert.equal(agg.asked, 5);
  assert.equal(agg.answered, 4);
  assert.equal(agg.exact, 0.5);
  assert.equal(agg.binary, 0.5);
  assert.equal(agg.confusion.right.close, 1);
  assert.equal(agg.confusion.wrong.right, 1);
  assert.deepEqual(agg.errors, { http_429: 1 });
  assert.equal(agg.per_class.right.predicted, 2);
  assert.equal(agg.per_class.right.precision, 0.5);
  assert.equal(agg.by_type.sentence_making.n, 1);
  assert.equal(agg.latency.p50, 200);
  assert.equal(agg.latency.max, 400);
  assert.deepEqual(agg.calibration.map((b) => b.n), [1, 1, 1, 1]);
  const t9 = agg.thresholds.find((t) => t.t === 0.9);
  assert.equal(t9.coverage, 0.25);
  assert.equal(t9.right_precision, 1);
});

test('the report renders counts only, never example text', () => {
  const examples = [{ exercise_type: 'translate', reference: 'right', reference_raw: 'correct', input: 'typed', answer: '秘密的答案' }];
  const agg = aggregateProvider([{ reference: 'right', label: 'right', ms: 50, ok: true, exercise_type: 'translate', input: 'typed' }]);
  const md = renderReport({
    meta: { started_at: 'now' },
    extraction: { rows: 1, candidates: 1, exact_match_skipped: 0, duplicates: 0, unparsable: 0, no_spec: 0, no_label: 0 },
    sampleInfo: describeSample(examples),
    providers: [{ name: 'jev', agg, cost: '$0', note: 'n' }],
  });
  assert.match(md, /\| jev \| 1 \/ 1 \| 100\.0% \|/);
  assert.doesNotMatch(md, /秘密/);
});

test('credit stops and body shapes', () => {
  assert.equal(isCreditStop(402, ''), true);
  assert.equal(isCreditStop(400, '{"detail":"Insufficient credit"}'), true);
  assert.equal(isCreditStop(429, 'rate limited'), false);
  assert.equal(isCreditStop(500, 'credit'), false);
  assert.equal(shapeOf({ model: 'x', answers: {} }), '{model,answers}');
  assert.equal(shapeOf([1, 2]), 'array(2)');
});
