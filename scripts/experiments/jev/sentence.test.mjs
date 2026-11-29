// node --test scripts/experiments/jev/sentence.test.mjs  (part 3: sentence_making — lesson vs Coach vs Jev, aggregates only)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyseSentence, coachVerdict, vetoConflicts, flagAcceptance, pairAgreement, readTargets, renderSentenceReport, sentenceFlags, sentenceQuestions, targetWordQuestion,
} from './sentence.mjs';

const base = { context: 'ctx', rules: ['r'] };
const clean = { meaning: 'yes', p_meaning_yes: 0.9, understandable: 4, natural: 4, errors: 'none', p_better: 0.1 };

test('one question per target word, naming the word, the production rubric kept', () => {
  const q = sentenceQuestions({ meaning: { type: 'choice' } }, ['定下来', '还没'], base);
  assert.deepEqual(Object.keys(q), ['meaning', 'target_0', 'target_1']);
  assert.equal(q.target_1.type, 'choice');
  assert.match(q.target_1.instructions.question, /还没/);
  assert.equal(q.target_1.instructions.context, 'ctx');
  assert.deepEqual(Object.keys(targetWordQuestion('x', base).criteria), ['correct', 'misused', 'missing']);
});

test('per-word answers are read, and a missing one fails the read', () => {
  const answers = { target_0: { choice: 'misused', probabilities: { correct: 0.2, misused: 0.7, missing: 0.1 } } };
  assert.deepEqual(readTargets(answers, 1), [{ choice: 'misused', p: { correct: 0.2, misused: 0.7, missing: 0.1 } }]);
  assert.equal(readTargets(answers, 2), null);
  assert.equal(readTargets({ target_0: { choice: 'maybe' } }, 1), null);
});

test('flags: garbled = the sentence is broken; strong adds a target word missing / misused', () => {
  assert.equal(sentenceFlags(clean, [{ choice: 'correct' }]).strong, false);
  const hard = sentenceFlags({ ...clean, understandable: 2 }, [{ choice: 'correct' }]);
  assert.equal(hard.garbled, true);
  assert.equal(hard.strong, true);
  const missing = sentenceFlags(clean, [{ choice: 'correct' }, { choice: 'missing' }]);
  assert.equal(missing.garbled, false);
  assert.equal(missing.target_missing, true);
  assert.equal(missing.strong, true);
  assert.equal(sentenceFlags({ ...clean, p_better: 0.6 }, []).soft, true);
  assert.equal(sentenceFlags({ ...clean, errors: 'serious' }, []).serious_error, true);
});

test('the Coach verdict: isCorrect, and whether its "correction" is the sentence itself', () => {
  const key = (s) => s.replace(/[\p{P}\s]/gu, '');
  assert.deepEqual(coachVerdict({ isCorrect: false, corrected: { hanzi: '我好。' } }, '我好', key), { right: false, unchanged: true });
  assert.deepEqual(coachVerdict({ isCorrect: true, corrected: { hanzi: '你好' } }, '我好', key), { right: true, unchanged: false });
  assert.equal(coachVerdict(null, '', key), null);
});

const rows = [
  { stored: 'right', input: 'spoken', lesson: { ok: true, label: 'right', right: true, ms: 1000 }, coach_ctx: { ok: true, right: true, ms: 3000 }, jev: { ok: true, flags: sentenceFlags(clean, [{ choice: 'correct' }]), targets: [{ choice: 'correct' }], ms: 90 } },
  { stored: 'close', input: 'spoken', lesson: { ok: true, label: 'close', right: false, ms: 1200 }, coach_ctx: { ok: true, right: true, ms: 3100 }, jev: { ok: true, flags: sentenceFlags(clean, [{ choice: 'correct' }]), targets: [{ choice: 'correct' }], ms: 80 } },
  { stored: 'right', input: 'typed', lesson: { ok: true, label: 'right', right: true, uses_all_words: true, ms: 900 }, coach_ctx: { ok: true, right: false, ms: 2900 }, jev: { ok: true, flags: sentenceFlags({ ...clean, understandable: 1 }, [{ choice: 'misused' }]), targets: [{ choice: 'misused' }], ms: 100 } },
  { stored: 'wrong', input: 'spoken', lesson: { ok: false, error: 'budget' }, coach_ctx: { ok: true, right: false, ms: 3000 }, jev: { ok: false, error: 'http_500' } },
];

test('pair agreement counts both disagreement directions', () => {
  const p = pairAgreement(rows, 'lesson', 'coach_ctx');
  assert.equal(p.n, 3);
  assert.equal(p.agree, 1 / 3);
  assert.equal(p.a_right_b_not, 1);
  assert.equal(p.a_not_b_right, 1);
  assert.equal(pairAgreement(rows, 'stored', 'coach_ctx').n, 4);
});

test('garbled accepted: right grades among the flagged answers', () => {
  const f = flagAcceptance(rows, 'garbled', ['stored', 'lesson', 'coach_ctx']);
  assert.equal(f.n, 1);
  assert.equal(f.of, 3);
  assert.deepEqual(f.lesson, { n: 1, right: 1, rate: 1 });
  assert.deepEqual(f.coach_ctx, { n: 1, right: 0, rate: 0 });
});

test('the report holds numbers only, never text from the rows', () => {
  const a = analyseSentence(rows);
  assert.equal(a.n, 4);
  assert.equal(a.stored_vs_lesson.n, 3);
  assert.equal(a.latency.jev.n, 3);
  assert.equal(a.errors.lesson.budget, 1);
  const md = renderSentenceReport(a, { started_at: 't', cost: '$0' });
  assert.match(md, /Garbled accepted/);
  assert.match(md, /\| lesson \| coach_ctx \| 3 \|/);
});

test('veto conflicts: lesson-right answers Jev flags, and who else calls them right', () => {
  const v = vetoConflicts(rows, 'garbled', ['stored', 'coach_ctx']);
  assert.equal(v.n, 1);
  assert.deepEqual(v.stored, { n: 1, right: 1 });
  assert.deepEqual(v.coach_ctx, { n: 1, right: 0 });
});
