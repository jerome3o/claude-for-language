import { describe, it, expect } from 'vitest';
import {
  sentenceStats, sentenceHistoryKey, showHiddenLabel, freshTopUpCount,
  type SentencePracticeEvent,
} from './sentenceHistory';

let n = 0;
const ev = (e: Partial<SentencePracticeEvent> & Pick<SentencePracticeEvent, 'sentence_key' | 'kind'>): SentencePracticeEvent =>
  ({ id: `e${n++}`, note_id: 'n1', at: `2026-10-${String(10 + (n % 10)).padStart(2, '0')}T08:00:00.000Z`, ...e });
const attempt = (key: string, mode: 'read' | 'translate' | 'listen', result: 'right' | 'close' | 'wrong', at?: string) =>
  ev({ sentence_key: key, kind: 'attempt', mode, result, ...(at ? { at } : {}) });

describe('sentenceStats', () => {
  it('counts attempts / rights / misses per mode, dedupes ids, ignores other notes and junk', () => {
    const a = attempt('s1', 'read', 'right', '2026-10-01T00:00:00.000Z');
    const events = [a, a, attempt('s1', 'read', 'close', '2026-10-02T00:00:00.000Z'), attempt('s1', 'translate', 'wrong'),
      { ...attempt('s1', 'read', 'right'), note_id: 'other' }, { ...attempt('s1', 'read', 'right'), mode: 'x' as never }];
    const st = sentenceStats(events, 'n1').get('s1')!;
    expect(st.read).toEqual({ attempts: 2, rights: 1, misses: 1, last_at: '2026-10-02T00:00:00.000Z' });
    expect(st.translate.attempts).toBe(1);
    expect(st.translate.misses).toBe(1);
  });
  it('the last hide / unhide decides', () => {
    const events = [
      ev({ sentence_key: 'clue', kind: 'hide', reason: 'weird', at: '2026-10-01T00:00:00.000Z' }),
      ev({ sentence_key: 'clue', kind: 'unhide', at: '2026-10-02T00:00:00.000Z' }),
      ev({ sentence_key: 's2', kind: 'hide', reason: 'bogus' as never, at: '2026-10-03T00:00:00.000Z' }),
    ];
    const st = sentenceStats(events, 'n1');
    // The legacy `clue` key folds into the card row's (cardSentence.ts).
    expect(st.get('n1-card')!.hidden).toBeNull();
    expect(st.get('s2')!.hidden).toEqual({ at: '2026-10-03T00:00:00.000Z', reason: null });
  });
  it('an older build\'s clue row key maps to the card row id', () => {
    expect(sentenceHistoryKey('clue:n1')).toBe('n1-card');
    expect(sentenceHistoryKey('n1-card')).toBe('n1-card');
    expect(sentenceHistoryKey('abc')).toBe('abc');
    expect(showHiddenLabel(2)).toBe('Show hidden (2)');
  });
});

describe('sentence top-ups', () => {
  it('freshTopUpCount stays between 3 and 8', () => {
    expect([0, 1, 5, 6, 7, 20].map(freshTopUpCount)).toEqual([8, 7, 3, 3, 3, 3]);
  });
});

describe('listen (an older app\'s events) still folds', () => {
  it('on its own, beside read', () => {
    const st = sentenceStats([attempt('a', 'listen', 'right'), attempt('a', 'listen', 'close'), attempt('a', 'read', 'right')], 'n1');
    expect(st.get('a')!.listen).toMatchObject({ attempts: 2, rights: 1, misses: 1 });
    expect(st.get('a')!.read.attempts).toBe(1);
  });
});
