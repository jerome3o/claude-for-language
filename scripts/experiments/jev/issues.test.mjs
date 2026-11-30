import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ISSUE_SENTENCES, issueStats, renderIssueReport } from './issues.mjs';

const IDS = ['word_order', 'wrong_word', 'missing_word', 'extra_word', 'aspect', 'measure_word', 'de', 'negation', 'question_form', 'unnatural'];

test('every issue type has at least four sentences, and there are good ones', () => {
  for (const id of IDS) assert.ok(ISSUE_SENTENCES.filter(([, l]) => l.includes(id)).length >= 4, id);
  assert.ok(ISSUE_SENTENCES.filter(([, l]) => l.length === 0).length >= 15);
  for (const [, labels] of ISSUE_SENTENCES) for (const l of labels) assert.ok(IDS.includes(l), l);
});

test('precision / recall / false alarms on good sentences', () => {
  const rows = [
    { labels: ['word_order'], probs: { word_order: 0.9 } },
    { labels: ['word_order'], probs: { word_order: 0.4 } },
    { labels: [], probs: { word_order: 0.8 } },
    { labels: ['de'], probs: { word_order: 0.75 } },
    { labels: [], probs: {} },
  ];
  const s = issueStats(rows, ['word_order'], [0.7]).word_order[0];
  assert.deepEqual({ tp: s.tp, fp: s.fp, fn: s.fn, goodFired: s.goodFired, asked: s.asked }, { tp: 1, fp: 2, fn: 1, goodFired: 1, asked: 4 });
  assert.equal(s.precision, 1 / 3);
  assert.equal(s.recall, 0.5);
  const md = renderIssueReport({ stats: issueStats(rows, ['word_order'], [0.7]), thresholds: [0.7], appThresholds: { word_order: 0.7 }, meta: { sentences: 5, good: 2, answered: 5, failed: 0, p50: 90 } });
  assert.match(md, /\*\*33% \/ 50% \(1\)\*\*/);
});
