// node --test scripts/experiments/jev/  (part 2: the rubric's questions, signals, rules, gates, per-question stats, CV)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CV_GATE_THRESHOLDS, GATES, QUESTIONS, RULES, SINGLE_GATES, auc, crossValidatedLabels, crossValidatedProbs, fitLogistic, modeAgreement, gateStats, questionStats, readHaikuRubric,
  readJevRubric, renderRubricReport, rubricQuestions, rubricSystemText, rubricToolSchema,
} from './rubric.mjs';
import { aggregateProvider } from './lib.mjs';

test('the rubric asks five questions (six for sentence_making) of the right types', () => {
  const a = rubricQuestions('answer');
  assert.deepEqual(Object.keys(a), ['meaning', 'understandable', 'natural', 'errors', 'better']);
  assert.deepEqual(Object.values(a).map((q) => q.type), ['choice', 'score', 'score', 'score', 'noul']);
  assert.equal(a.understandable.criteria.length, 4);
  assert.equal(a.errors.criteria.length, 3);
  assert.deepEqual(Object.keys(a.meaning.criteria), ['yes', 'partly', 'no']);
  assert.ok(a.better.criteria.true && a.better.criteria.false);
  const s = rubricQuestions('sentence');
  assert.deepEqual(Object.keys(s), ['meaning', 'understandable', 'natural', 'errors', 'better', 'words']);
  assert.match(s.meaning.instructions.context, /target words/);
  assert.match(rubricSystemText('sentence'), /words_ok/);
  assert.deepEqual(rubricToolSchema('answer').required, ['meaning', 'understandable', 'natural', 'errors', 'better_way']);
});

const jevAnswers = ({ meaning = 'yes', pm = { yes: 0.9, partly: 0.08, no: 0.02 }, conf = 0.9, u = 3, n = 3, e = 2, eProbs, better = 0.1, words } = {}) => ({
  meaning: { type: 'choice', choice: meaning, probabilities: pm, confidence: conf },
  understandable: { type: 'score', score: u, confidence: 0.9, probabilities: { 0: 0, 1: 0, 2: 0, 3: 1 } },
  natural: { type: 'score', score: n, confidence: 0.9, probabilities: {} },
  errors: { type: 'score', score: e, confidence: conf, probabilities: eProbs ?? { 0: 0, 1: 0.05, 2: 0.95 } },
  better: { type: 'noul', noul: better },
  ...(words == null ? {} : { words: { type: 'noul', noul: words } }),
});

test('Jev answers → signals; a Score\'s level is its rounded score', () => {
  const s = readJevRubric('answer', jevAnswers({ u: 2.4, n: 1.6, e: 1.5 }));
  assert.equal(s.understandable.level, 3);
  assert.equal(s.natural.level, 3);
  assert.equal(s.errors.level, 'none');
  assert.equal(s.errors.p_none, 0.95);
  assert.equal(s.words, null);
  assert.equal(readJevRubric('answer', { ...jevAnswers(), better: undefined }), null);
  assert.equal(readJevRubric('sentence', jevAnswers()), null);
  assert.equal(readJevRubric('sentence', jevAnswers({ words: 0.8 })).words.p, 0.8);
  assert.equal(readJevRubric('answer', { ...jevAnswers(), meaning: { choice: 'maybe' } }), null);
});

test('Haiku rubric → the same signals', () => {
  const s = readHaikuRubric('sentence', { meaning: 'partly', understandable: 3, natural: 2, errors: 'minor', better_way: true, words_ok: true });
  assert.equal(s.meaning.p.partly, 1);
  assert.equal(s.understandable.level, 3);
  assert.equal(s.errors.score, 1);
  assert.equal(s.better.p, 1);
  assert.equal(s.words.p, 1);
  assert.equal(readHaikuRubric('sentence', { meaning: 'yes', understandable: 4, natural: 4, errors: 'none', better_way: false }), null);
  assert.equal(readHaikuRubric('answer', { meaning: 'yes', understandable: 5, natural: 4, errors: 'none', better_way: false }), null);
});

test('the declared rules', () => {
  const clean = readJevRubric('answer', jevAnswers());
  assert.equal(RULES.all(clean), 'right');
  assert.equal(RULES.strict(clean), 'right');
  assert.equal(RULES.core(clean), 'right');
  assert.equal(RULES.prob(clean), 'right');
  const flagged = readJevRubric('answer', jevAnswers({ better: 0.8 }));
  assert.equal(RULES.all(flagged), 'right');
  assert.equal(RULES.strict(flagged), 'close');
  assert.equal(RULES.prob(flagged), 'close');
  const stiff = readJevRubric('answer', jevAnswers({ n: 1 }));
  assert.equal(RULES.all(stiff), 'close');
  assert.equal(RULES.core(stiff), 'right');
  const minor = readJevRubric('answer', jevAnswers({ e: 1, eProbs: { 0: 0.1, 1: 0.8, 2: 0.1 } }));
  assert.equal(RULES.all(minor), 'close');
  assert.equal(RULES.prob(minor), 'close');
  const garbled = readJevRubric('answer', jevAnswers({ u: 1 }));
  assert.equal(RULES.all(garbled), 'wrong');
  assert.equal(RULES.core(garbled), 'right');
  assert.equal(RULES.prob(garbled), 'wrong');
  const off = readJevRubric('answer', jevAnswers({ meaning: 'no', pm: { yes: 0.1, partly: 0.2, no: 0.7 } }));
  assert.equal(RULES.all(off), 'wrong');
  assert.equal(RULES.prob(off), 'wrong');
  const badWords = readJevRubric('sentence', jevAnswers({ words: 0.2 }));
  assert.equal(RULES.all(badWords), 'wrong');
  assert.equal(RULES.prob(badWords), 'wrong');
});

test('gates', () => {
  const clean = readJevRubric('answer', jevAnswers({ u: 3, n: 3, better: 0.05, pm: { yes: 0.95, partly: 0.04, no: 0.01 } }));
  assert.equal(GATES.clean(clean), true);
  assert.equal(GATES.very_clean(clean), true);
  assert.equal(GATES.no_flag(clean), true);
  assert.equal(GATES.clean_and_single(clean, { label: 'right' }), true);
  assert.equal(GATES.clean_and_single(clean, { label: 'close' }), false);
  assert.equal(GATES.clean_and_single(clean, null), false);
  const unsure = readJevRubric('answer', jevAnswers({ conf: 0.5, n: 2 }));
  assert.equal(GATES.clean(unsure), false);
  assert.equal(GATES.very_clean(unsure), false);
  assert.equal(SINGLE_GATES.single_conf_0_8({ label: 'right', confidence: 0.85 }), true);
  assert.equal(SINGLE_GATES.single_conf_0_9({ label: 'right', confidence: 0.85 }), false);
  const g = gateStats([{ reference: 'right', ok: 1 }, { reference: 'close', ok: 1 }, { reference: 'right', ok: 0 }, { reference: 'wrong', ok: 0 }], (r) => r.ok);
  assert.deepEqual([g.skipped, g.coverage, g.precision, g.recall_of_right], [2, 0.5, 0.5, 0.5]);
});

test('AUC and per-question stats', () => {
  assert.equal(auc([{ positive: true, value: 1 }, { positive: false, value: 0 }]), 1);
  assert.equal(auc([{ positive: true, value: 0 }, { positive: false, value: 0 }]), 0.5);
  assert.equal(auc([{ positive: true, value: 1 }]), null);
  const rows = [
    { reference: 'right', signals: readJevRubric('answer', jevAnswers()) },
    { reference: 'close', signals: readJevRubric('answer', jevAnswers({ e: 1, better: 0.9 })) },
    { reference: 'wrong', signals: readJevRubric('answer', jevAnswers({ meaning: 'no', u: 0, e: 0, pm: { yes: 0, partly: 0, no: 1 } })) },
    { reference: 'right', signals: null },
  ];
  const q = questionStats(rows);
  assert.equal(q.errors.n, 3);
  assert.equal(q.errors.auc_right, 1);
  assert.deepEqual(q.meaning.dist.no, { right: 0, close: 0, wrong: 1 });
  assert.equal(q.better.exact, 2 / 3);
  assert.equal(q.words, undefined);
  assert.equal(QUESTIONS.words.level(rows[0].signals), null);
});

test('logistic regression and cross-validated labels', () => {
  const X = [[0], [0.1], [0.2], [0.8], [0.9], [1]];
  const p = fitLogistic(X, [0, 0, 0, 1, 1, 1]);
  assert.ok(p([1]) > 0.7 && p([0]) < 0.3);
  const mk = (reference, kind) => ({ reference, signals: readJevRubric('answer', kind === 'good' ? jevAnswers() : kind === 'mid' ? jevAnswers({ e: 1, better: 0.9, n: 2 }) : jevAnswers({ meaning: 'no', u: 0, e: 0, pm: { yes: 0, partly: 0, no: 1 }, better: 1 })) });
  const rows = [];
  for (let i = 0; i < 10; i++) rows.push(mk('right', 'good'), mk('close', 'mid'), mk('wrong', 'bad'));
  const labels = crossValidatedLabels(rows);
  assert.equal(labels.length, 30);
  assert.ok(labels.filter((l, i) => l === rows[i].reference).length >= 27);
});

test('cross-validated probabilities (with an extra feature) and mode agreement', () => {
  const good = readJevRubric('answer', jevAnswers());
  const bad = readJevRubric('answer', jevAnswers({ meaning: 'no', u: 0, e: 0, pm: { yes: 0, partly: 0, no: 1 }, better: 1 }));
  const rows = [];
  for (let i = 0; i < 10; i++) rows.push({ reference: 'right', signals: good, extra: [0.9] }, { reference: 'wrong', signals: bad, extra: [0.1] });
  const { pRight, pWrong } = crossValidatedProbs(rows);
  assert.equal(pRight.length, 20);
  assert.ok(pRight[0] > 0.5 && pRight[1] < 0.5 && pWrong[1] > 0.5);
  const m = modeAgreement([[good, good], [good, bad], [null, good]]);
  assert.equal(m.meaning.n, 2);
  assert.equal(m.meaning.same, 0.5);
  assert.equal(m.rule_all.same, 0.5);
  assert.deepEqual(CV_GATE_THRESHOLDS, [0.6, 0.7, 0.8, 0.9]);
});

test('the rubric report renders numbers only', () => {
  const agg = aggregateProvider([{ reference: 'right', label: 'right', ms: 60, ok: true, exercise_type: 'translate', input: 'spoken' }]);
  const rows = [{ reference: 'right', signals: readJevRubric('answer', jevAnswers()) }];
  const md = renderRubricReport({
    common: 1, asked: 1,
    rows: [{ name: 'jev_rubric · rule all', agg, cost_per_answer: 0.0002, latency: { p50: 60, p90: 70 } }],
    sources: [{ name: 'jev_rubric', answered: 1, asked: 1, errors: {}, latency: { p50: 60, p90: 70, max: 80 }, latency_clean: { n: 1, p50: 60, p90: 70 }, cost_per_answer: 0.0002, questions: questionStats(rows), gates: { clean: gateStats(rows, () => true) } }],
    single_gates: { single_conf_0_8: gateStats(rows, () => false) },
  });
  assert.match(md, /\| jev_rubric · rule all \| 100\.0% \|/);
  assert.match(md, /\| clean \| 1 \| 100\.0% \| 100\.0% \|/);
  assert.doesNotMatch(md, /undefined|NaN/);
});
