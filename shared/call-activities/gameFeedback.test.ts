import { describe, expect, it } from 'vitest';
import { findActivity } from './catalogue';
import { gameFeedbackHeadline, gameFeedbackSummary, gameRoundToSend, gameRoundVerdict, type GameFeedbackItem } from './gameFeedback';
import type { ActivitySpec } from './types';

describe('🎲 game feedback', () => {
  it('the round chip: clean speech → good; English or anything else → later; nothing said → none', () => {
    expect(gameRoundVerdict('clean', true, 0)).toBe('good');
    expect(gameRoundVerdict('flagged', true, 0)).toBe('later');
    expect(gameRoundVerdict('unsure', true, 0)).toBe('later');
    expect(gameRoundVerdict(null, true, 0)).toBe('later');
    expect(gameRoundVerdict('clean', true, 1)).toBe('later');
    expect(gameRoundVerdict(null, false, 2)).toBe('later');
    expect(gameRoundVerdict(null, false, 0)).toBe('none');
  });

  it('what a finished round sends: his speech, his typed dictation answer, his kept English of that round', () => {
    const dictation = findActivity('dictation-everyday-1') as ActivitySpec;
    const s = {
      spec: dictation,
      results: [{ round: 0, correct: true, answer: '你好', by: 's' }, { round: 1, correct: null, skipped: true }],
      english: [
        { id: 'e1', round: 0, by: 's', text: 'how much', words: 2, at: 1 },
        { id: 'e2', round: 0, by: 't', text: 'tutor english', words: 2, at: 2 },
        { id: 'e3', round: 0, by: 's', text: 'not english', words: 2, at: 3, dismissed_by: 't' },
      ],
    };
    expect(gameRoundToSend(s, 0, 's', [' 我想说 ', ''])).toEqual({ heard: '我想说 你好', english: ['how much'] });
    expect(gameRoundToSend(s, 0, 't', [])).toEqual({ heard: '', english: ['tutor english'] });
    expect(gameRoundToSend(s, 1, 's', ['我'])).toBeNull(); // skipped
    expect(gameRoundToSend(s, 2, 's', ['我'])).toBeNull(); // no result
    const bill = { ...s, spec: findActivity('bill-dinner') as ActivitySpec, english: [] };
    expect(gameRoundToSend(bill, 0, 's', [])).toBeNull(); // a typed answer only counts in dictation
  });

  it('the review page headline', () => {
    const it0 = (status: GameFeedbackItem['status'], kind: GameFeedbackItem['kind'] = 'speech', natural: boolean | null = null) => ({ status, kind, natural });
    expect(gameFeedbackHeadline([])).toBeNull();
    expect(gameFeedbackHeadline([it0('pending'), it0('done', 'speech', false)])).toBe('Game feedback is being written…');
    expect(gameFeedbackHeadline([it0('clean'), it0('done', 'speech', true)])).toBe('Game feedback ready · all good');
    expect(gameFeedbackHeadline([it0('done', 'english'), it0('done', 'speech', false), it0('clean')])).toBe('Game feedback ready · 2 to look at');
    expect(gameFeedbackSummary([it0('failed'), it0('working')])).toEqual({ total: 2, ready: 0, waiting: 1, good: 0, to_review: 0 });
  });
});
