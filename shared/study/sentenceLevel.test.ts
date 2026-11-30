import { describe, expect, it } from 'vitest';
import {
  SENTENCE_LEVEL_LABELS,
  sentenceLevel,
  sentenceLevelLabel,
  sentenceLevelRank,
  simpleLevelMaxHan,
} from './sentenceLevel';
import {
  LISTEN_CONTEXT_MIN_SIMPLE,
  LISTEN_SIMPLE_TOPUP_COUNT,
  listenContextRows,
  listenMoreWant,
  listenNeedsSimple,
  listenRowsByLevel,
  listenSimpleCount,
  listenTopUpCounts,
  listenTopUpPlan,
  listenTopUpWant,
  pickListenRows,
  type ListenRow,
} from './listenContext';
import { sentenceStats, type SentencePracticeEvent } from './sentenceHistory';

const W = '银行';

describe('sentenceLevel', () => {
  it('simple: one clause, at most ten Han characters', () => {
    expect(sentenceLevel({ hanzi: '我去银行。' }, W)).toBe('simple');
    expect(sentenceLevel({ hanzi: '我明天去银行取钱。' }, W)).toBe('simple');
    expect(sentenceLevel({ hanzi: '银行几点开门？' }, W)).toBe('simple');
    // Ten characters is still simple; eleven is medium.
    expect(sentenceLevel({ hanzi: '我们明天早上去银行吧。' }, W)).toBe('simple');
    expect(sentenceLevel({ hanzi: '你知道附近哪里有银行吗？' }, W)).toBe('medium');
  });

  it('medium: two short halves, 11–16 characters, or tagged complex by the generator', () => {
    expect(sentenceLevel({ hanzi: '因为下雨，所以我没去银行。' }, W)).toBe('medium');
    expect(sentenceLevel({ hanzi: '下雨了，我不去银行。' }, W)).toBe('medium');
    expect(sentenceLevel({ hanzi: '我每天下班以后都去银行取钱。' }, W)).toBe('medium');
    expect(sentenceLevel({ hanzi: '我去银行。', focus: 'complex' }, W)).toBe('medium');
    expect(sentenceLevel({ hanzi: '我去银行。', focus: 'collocation' }, W)).toBe('simple');
  });

  it('complex: not a simple sentence (too long or more than one clause break)', () => {
    expect(sentenceLevel({ hanzi: '我们公司附近新开的那家银行周末也营业吗？' }, W)).toBe('complex');
    expect(sentenceLevel({ hanzi: '虽然今天下雨，但是我们还是去银行办事了，因为很急。' }, W)).toBe('complex');
    expect(sentenceLevel({ hanzi: '我去银行，你去超市，他回家。' }, W)).toBe('complex');
  });

  it('a long word (a sentence card) gets room', () => {
    const word = '一石二鸟的办法我们都喜欢';
    expect(simpleLevelMaxHan(word)).toBe(17);
    expect(simpleLevelMaxHan(W)).toBe(10);
    expect(simpleLevelMaxHan(null)).toBe(10);
    expect(sentenceLevel({ hanzi: '一石二鸟的办法我们都喜欢。' }, word)).toBe('simple');
    expect(sentenceLevel({ hanzi: '一石二鸟的办法我们都喜欢。' }, W)).toBe('medium');
  });

  it('labels and ranks', () => {
    expect(SENTENCE_LEVEL_LABELS).toEqual({ simple: 'Simple', medium: 'Medium', complex: 'Complex' });
    expect(sentenceLevelLabel({ hanzi: '我去银行。' }, W)).toBe('Simple');
    expect(['complex', 'simple', 'medium'].map((l) => sentenceLevelRank(l as never))).toEqual([2, 0, 1]);
  });
});

const NOTE = 'n1';
const SIMPLE = ['我去银行。', '银行在哪儿？', '这是银行。', '银行关门了。'];
const MEDIUM = ['你知道附近哪里有银行吗？', '因为下雨，所以我没去银行。', '我每天下班以后都去银行取钱。'];
const COMPLEX = ['我们公司附近新开的那家银行周末也营业吗？', '虽然今天下雨，但是我们还是去银行办事了，因为很急。', '他说银行的人很好，我们明天一起去，好不好？'];

function rows(simple: number, medium = MEDIUM.length, complex = COMPLEX.length): ListenRow[] {
  const texts = [...COMPLEX.slice(0, complex), ...MEDIUM.slice(0, medium), ...SIMPLE.slice(0, simple)];
  return listenContextRows(texts.map((hanzi, i) => ({ id: `s${i}`, hanzi, position: i, focus: 'core' })));
}

let ev = 0;
const heard = (key: string, at = '2026-11-01T00:00:00Z'): SentencePracticeEvent =>
  ({ id: `e${ev++}`, note_id: NOTE, sentence_key: key, kind: 'heard', mode: 'listen_context', at });
const keysOf = (r: readonly ListenRow[]) => r.map((x) => x.key);

describe('pickListenRows — always some simple ones, easy → hard', () => {
  it('reserves two simple sentences even when the hard ones are fresher', () => {
    const all = rows(3);
    const simpleKeys = all.filter((r) => sentenceLevel(r, W) === 'simple').map((r) => r.key);
    // Every simple one heard three times, nothing else heard: freshness alone would pick none of them.
    const stats = sentenceStats(simpleKeys.flatMap((k) => [heard(k), heard(k), heard(k)]), NOTE);
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const pick = pickListenRows(all, stats, { seed, word: W });
      expect(pick.rows).toHaveLength(4);
      expect(pick.levels.filter((l) => l === 'simple')).toHaveLength(LISTEN_CONTEXT_MIN_SIMPLE);
      expect(pick.simpleAvailable).toBe(3);
    }
  });

  it('one simple sentence when the note has only one; none when it has none', () => {
    expect(pickListenRows(rows(1), new Map(), { seed: 's', word: W }).levels.filter((l) => l === 'simple')).toHaveLength(1);
    const none = pickListenRows(rows(0), new Map(), { seed: 's', word: W });
    expect(none.levels).not.toContain('simple');
    expect(none.simpleAvailable).toBe(0);
  });

  it('lists simple, then medium, then complex, shuffled only within a level', () => {
    const all = rows(4);
    const stats = sentenceStats(keysOf(all).filter((_, i) => i % 2 === 0).map((k) => heard(k)), NOTE);
    const orders = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const pick = pickListenRows(all, stats, { seed: `showing-${i}`, word: W, count: 4 });
      const ranks = pick.levels.map((l) => sentenceLevelRank(l));
      expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
      expect(pick.levels).toEqual(pick.rows.map((r) => sentenceLevel(r, W)));
      orders.add(keysOf(pick.rows).join(','));
    }
    // Still a new order across showings (within the levels).
    expect(orders.size).toBeGreaterThan(3);
  });

  it('keeps the simple ones fresh: never heard simple ones first, the least heard next', () => {
    const all = rows(4);
    const [a, b, c, d] = all.filter((r) => sentenceLevel(r, W) === 'simple').map((r) => r.key);
    const stats = sentenceStats([heard(a), heard(a), heard(b), heard(c, '2026-11-03T00:00:00Z')], NOTE);
    const pick = pickListenRows(all, stats, { seed: 'x', word: W });
    const simple = pick.rows.filter((r) => sentenceLevel(r, W) === 'simple').map((r) => r.key);
    // d never heard; then b (heard once, longest ago) before c (heard once, later) and a (twice).
    expect(new Set(simple)).toEqual(new Set([d, b]));
  });

  it('never the same set twice, without dropping below two simple ones', () => {
    const all = rows(3, 1, 1); // 3 simple, 1 medium, 1 complex = 5 candidates
    const first = pickListenRows(all, new Map(), { seed: 'one', word: W });
    for (const seed of ['two', 'three', 'four', 'one']) {
      const next = pickListenRows(all, new Map(), { seed, word: W, previous: keysOf(first.rows) });
      expect(new Set(keysOf(next.rows))).not.toEqual(new Set(keysOf(first.rows)));
      expect(next.levels.filter((l) => l === 'simple').length).toBeGreaterThanOrEqual(2);
    }
    // Two simple + two hard showing, one other hard one left: the swap replaces a hard one, never a simple one.
    const tight = rows(2, 2, 1);
    const p1 = pickListenRows(tight, new Map(), { seed: 'one', word: W });
    const p2 = pickListenRows(tight, new Map(), { seed: 'two', word: W, previous: keysOf(p1.rows) });
    expect(new Set(keysOf(p2.rows))).not.toEqual(new Set(keysOf(p1.rows)));
    expect(p2.levels.filter((l) => l === 'simple')).toHaveLength(2);
  });

  it('rows added later go easy → hard too', () => {
    expect(listenRowsByLevel(rows(2), W).map((r) => sentenceLevel(r, W))).toEqual([
      'simple', 'simple', 'medium', 'medium', 'medium', 'complex', 'complex', 'complex',
    ]);
  });
});

describe('simple top-ups', () => {
  it('counts natural simple sentences only', () => {
    const all = listenContextRows([
      { id: 'a', hanzi: '我去银行。', position: 0, focus: 'core' },
      { id: 'b', hanzi: '银行在哪儿？', position: 1, focus: 'contrast' },
      { id: 'c', hanzi: '因为下雨，所以我没去银行。', position: 2, focus: 'core' },
    ]);
    expect(listenSimpleCount(all, W)).toBe(1);
    expect(listenMoreWant(all, W)).toBe('simple');
    expect(listenMoreWant(rows(2), W)).toBeNull();
    expect(listenTopUpCounts([{ id: 'n1-card', hanzi: '我去银行。', is_card: 1 }, { id: 's', hanzi: '这是银行。', focus: 'complex' }], W))
      .toEqual({ natural: 2, simple: 1 });
  });

  it('the fresh ask carries want simple when simple ones are short', () => {
    expect(listenTopUpWant({ unheardLeft: 1, simpleAvailable: 1 })).toEqual({ reason: 'fresh', count: 7, want: 'simple' });
    expect(listenTopUpWant({ unheardLeft: 1, simpleAvailable: 2 })).toEqual({ reason: 'fresh', count: 7 });
    expect(listenTopUpWant({ unheardLeft: 1 })).toEqual({ reason: 'fresh', count: 7 });
    expect(listenTopUpWant({ unheardLeft: 6, simpleAvailable: 0 })).toBeNull();
    expect(listenNeedsSimple({ simpleAvailable: 0 })).toBe(true);
    expect(listenNeedsSimple({ simpleAvailable: 2 })).toBe(false);
    expect(listenNeedsSimple({})).toBe(false);
  });

  it('the listening top-up plan: too few sentences, or too few simple ones', () => {
    expect(listenTopUpPlan({ natural: 2, simple: 2 })).toEqual({ count: 3 });
    expect(listenTopUpPlan({ natural: 2, simple: 0 })).toEqual({ count: 3, want: 'simple' });
    expect(listenTopUpPlan({ natural: 8, simple: 1 })).toEqual({ count: LISTEN_SIMPLE_TOPUP_COUNT, want: 'simple' });
    expect(listenTopUpPlan({ natural: 8, simple: 2 })).toBeNull();
  });
});
