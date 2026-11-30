import { describe, it, expect } from 'vitest';
import {
  FRESH_GAP_CARDS,
  FRESH_MAX_WAIT_MS,
  freshNotes,
  freshStatus,
  isFreshWaiting,
  latestMarks,
  pruneFreshReviews,
  splitFreshCards,
  type FreshReview,
} from './fresh-cards';

const T = 1_800_000_000_000;
const reviews = (n: number, note = 'other', from = T + 1000): FreshReview[] =>
  Array.from({ length: n }, (_, i) => ({ note_id: `${note}${i}`, at_ms: from + i * 1000 }));

describe('freshStatus — a word just seen waits for 8 other cards or 5 minutes', () => {
  const mark = { note_id: 'w', since_ms: T };

  it('is fresh right after the mark', () => {
    expect(freshStatus(mark, [], T)).toEqual({ fresh: true, waited: 0, why: null });
  });

  it('counts only OTHER notes rated at or after the mark', () => {
    const rs: FreshReview[] = [
      { note_id: 'a', at_ms: T - 1 }, // before the mark
      { note_id: 'w', at_ms: T + 10 }, // the word itself (the card on screen when bumped)
      { note_id: 'b', at_ms: T }, // at the mark
      { note_id: 'c', at_ms: T + 20 },
    ];
    expect(freshStatus(mark, rs, T + 30_000)).toEqual({ fresh: true, waited: 2, why: null });
  });

  it(`is no longer fresh after ${FRESH_GAP_CARDS} other cards`, () => {
    expect(freshStatus(mark, reviews(FRESH_GAP_CARDS - 1), T + 60_000).fresh).toBe(true);
    expect(freshStatus(mark, reviews(FRESH_GAP_CARDS), T + 60_000)).toEqual({ fresh: false, waited: FRESH_GAP_CARDS, why: 'gap' });
    // A card rated twice (a learning card) counts twice: each rating is a card done.
    const twice = [...reviews(4), ...reviews(4)];
    expect(freshStatus(mark, twice, T + 60_000).why).toBe('gap');
  });

  it('time alone is enough after 5 minutes', () => {
    expect(freshStatus(mark, reviews(2), T + FRESH_MAX_WAIT_MS - 1).fresh).toBe(true);
    expect(freshStatus(mark, reviews(2), T + FRESH_MAX_WAIT_MS)).toEqual({ fresh: false, waited: 2, why: 'time' });
  });

  it('an old bump (yesterday, the tutor an hour ago) is never fresh', () => {
    expect(freshStatus({ note_id: 'w', since_ms: T - 86_400_000 }, [], T).fresh).toBe(false);
  });

  it('a mark a little in the future (clock skew) counts from now until the clock reaches it', () => {
    const skewed = { note_id: 'w', since_ms: T + 120_000 };
    expect(freshStatus(skewed, [], T).fresh).toBe(true);
    expect(freshStatus(skewed, reviews(FRESH_GAP_CARDS, 'x', T), T + 10_000).fresh).toBe(true);
    expect(freshStatus(skewed, reviews(FRESH_GAP_CARDS, 'x', T + 120_000), T + 130_000).why).toBe('gap');
    expect(freshStatus(skewed, [], T + 120_000 + FRESH_MAX_WAIT_MS).why).toBe('time');
    // Far in the future: ignored.
    expect(freshStatus({ note_id: 'w', since_ms: T + FRESH_MAX_WAIT_MS + 1 }, [], T).fresh).toBe(false);
  });
});

describe('freshNotes / latestMarks', () => {
  it('keeps the latest mark per note and drops the ones no longer fresh', () => {
    const marks = [
      { note_id: 'a', since_ms: T - 10 * 60_000 }, // re-bumped just now ↓
      { note_id: 'a', since_ms: T },
      { note_id: 'b', since_ms: T - 10 * 60_000 }, // old
      { note_id: 'c', since_ms: Number.NaN },
    ];
    expect([...latestMarks(marks)]).toEqual([['a', T], ['b', T - 10 * 60_000]]);
    expect([...freshNotes(marks, [], T + 1000)]).toEqual([['a', T]]);
  });
});

describe('splitFreshCards — fresh cards wait, oldest mark first', () => {
  const card = (id: string, note_id: string, queue: number) => ({ id, note_id, queue });
  const queue = [
    card('r1', 'n1', 2),
    card('w2-a', 'w2', 0),
    card('l', 'w1', 1), // a learning card keeps its own timer
    card('w1-a', 'w1', 0),
    card('w1-r', 'w1', 2),
    card('r2', 'n2', 2),
  ];
  const fresh = new Map([['w2', T + 5], ['w1', T]]);

  it('leaves the NEW / REVIEW cards of fresh notes out, learning cards in', () => {
    const { ready, waiting } = splitFreshCards(queue, fresh);
    expect(ready.map(c => c.id)).toEqual(['r1', 'l', 'r2']);
    expect(waiting.map(c => c.id)).toEqual(['w1-a', 'w1-r', 'w2-a']);
    expect(isFreshWaiting(card('x', 'w1', 3), fresh)).toBe(false);
    expect(isFreshWaiting(card('x', 'w1', 0), fresh)).toBe(true);
  });

  it('nothing fresh → everything ready', () => {
    expect(splitFreshCards(queue, new Map()).ready).toHaveLength(queue.length);
    expect(splitFreshCards(queue, null).waiting).toEqual([]);
  });
});

describe('pruneFreshReviews', () => {
  it('keeps the last 5 minutes only', () => {
    const rs = [{ note_id: 'a', at_ms: T - FRESH_MAX_WAIT_MS }, { note_id: 'b', at_ms: T - FRESH_MAX_WAIT_MS + 1 }];
    expect(pruneFreshReviews(rs, T).map(r => r.note_id)).toEqual(['b']);
  });
});
