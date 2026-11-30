import { describe, expect, it } from 'vitest';
import { describeScrambleDiff, quotesExpectedDifference, scrambleDiffHeadline, scrambleOrderDiff } from '../scramble-diff';

describe('scrambleOrderDiff — what the learner did differently', () => {
  // Jerome (Nov 2026): "The food is almost ready; you all sit down first."
  const expected = ['饭', '快', '做好', '了', '你们', '先', '坐吧'];
  const learner = ['饭', '快', '做好', '了', '先', '你们', '坐吧'];

  it('先 before the subject: 先 moved (not 你们), it belongs AFTER 你们', () => {
    const diff = scrambleOrderDiff(learner, expected)!;
    expect(diff.moves).toHaveLength(1);
    const [m] = diff.moves;
    expect(m.tile).toBe('先');
    expect(m.crossed.map((c) => [c.tile, c.belongs])).toEqual([['你们', 'after']]);
    expect(m.learnerFragment).toBe('先你们坐吧');
    expect(m.expectedFragment).toBe('你们先坐吧');
    expect(scrambleDiffHeadline(diff)).toBe('先 goes after 你们: 你们先坐吧, not 先你们坐吧.');
    expect(describeScrambleDiff(diff, learner, expected)).toBe(
      "- 先: in the learner's order it comes BEFORE 你们 (饭 快 做好 了 [先] 你们 坐吧); in the expected order it comes AFTER 你们 (饭 快 做好 了 你们 [先] 坐吧). Theirs: 先你们坐吧 — expected: 你们先坐吧.",
    );
  });

  it('two neighbours swapped: the shorter tile is the one that moved', () => {
    const diff = scrambleOrderDiff(['我', '吃', '喜欢', '苹果'], ['我', '喜欢', '吃', '苹果'])!;
    expect(diff.moves.map((m) => m.tile)).toEqual(['吃']);
    expect(scrambleDiffHeadline(diff)).toBe('吃 goes after 喜欢: 喜欢吃苹果, not 吃喜欢苹果.');
  });

  it('a time phrase put before the subject: the subject belongs BEFORE it', () => {
    const learnerOrder = ['每天早上', '我', '跑步'];
    const expectedOrder = ['我', '每天早上', '跑步'];
    const diff = scrambleOrderDiff(learnerOrder, expectedOrder)!;
    expect(diff.moves.map((m) => [m.tile, m.crossed.map((c) => [c.tile, c.belongs])])).toEqual([['我', [['每天早上', 'before']]]]);
    expect(scrambleDiffHeadline(diff)).toBe('我 goes before 每天早上: 我每天早上跑步, not 每天早上我跑步.');
    expect(describeScrambleDiff(diff, learnerOrder, expectedOrder)).toContain("in the learner's order it comes AFTER 每天早上");
    expect(describeScrambleDiff(diff, learnerOrder, expectedOrder)).toContain('in the expected order it comes BEFORE 每天早上');
  });

  it('a tile moved across several: the nearest one it crossed names the place', () => {
    const diff = scrambleOrderDiff(['就', '孩子', '一看见', '蛋糕', '高兴起来了'], ['孩子', '一看见', '蛋糕', '就', '高兴起来了'])!;
    expect(diff.moves.map((m) => m.tile)).toEqual(['就']);
    expect(diff.moves[0].crossed.map((c) => c.tile)).toEqual(['蛋糕', '一看见', '孩子']);
    expect(scrambleDiffHeadline(diff)).toBe('就 goes after 蛋糕: 蛋糕就高兴起来了, not 就孩子一看见蛋糕.');
  });

  it('repeated tiles are matched in turn; the same order has no moves; other tiles → null', () => {
    expect(scrambleOrderDiff(['我', '的', '书', '的'], ['我', '的', '书', '的'])!.moves).toEqual([]);
    expect(scrambleOrderDiff(['的', '我', '的', '书'], ['我', '的', '书', '的'])!.moves.length).toBeGreaterThan(0);
    expect(scrambleOrderDiff(['我', '书'], ['我', '的'])).toBeNull();
    expect(scrambleOrderDiff(['我'], ['我', '的'])).toBeNull();
  });
});

describe('quotesExpectedDifference — does a reason quote where the tile belongs?', () => {
  const expected = ['饭', '快', '做好', '了', '你们', '先', '坐吧'];
  const learner = ['饭', '快', '做好', '了', '先', '你们', '坐吧'];
  const q = (line: string) => quotesExpectedDifference(line, learner, expected);

  it('the backwards reason quotes nothing of the expected order', () => {
    expect(q('先 must come before the subject, not after the verb phrase.')).toBe(false);
  });
  it('his own order quoted as the target is not the expected order', () => {
    expect(q('先 comes before the subject: 先你们坐吧.')).toBe(false);
  });
  it('a quote of the expected order where it differs counts, with or without spaces / punctuation', () => {
    expect(q('先 goes after the subject: 你们先坐吧, not 先你们坐吧.')).toBe(true);
    expect(q('Subject first: 你们 先 坐吧。')).toBe(true);
  });
});
