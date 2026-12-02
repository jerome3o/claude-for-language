import { describe, expect, it } from 'vitest';
import { answerFarOff, selfAssessView } from './selfAssess';

describe('selfAssessView (which buttons, which is filled)', () => {
  it('Claude says wrong → ✗ Missed it alone, primary, + the quiet link', () => {
    expect(selfAssessView({ suggested: 'missed_it', verdict: 'wrong', checking: false, far: false })).toEqual({ gotIt: false, primary: 'missed_it', dispute: true });
  });
  it('no verdict + "Quite different from the answer" → the same', () => {
    expect(selfAssessView({ suggested: null, verdict: null, checking: false, far: true })).toEqual({ gotIt: false, primary: 'missed_it', dispute: true });
  });
  it('a verdict that says otherwise wins over the device; the SUGGESTED one is filled', () => {
    expect(selfAssessView({ suggested: 'got_it', verdict: 'acceptable', checking: false, far: true })).toEqual({ gotIt: true, primary: 'got_it', dispute: false });
    expect(selfAssessView({ suggested: 'missed_it', verdict: 'almost', checking: false, far: true })).toEqual({ gotIt: true, primary: 'missed_it', dispute: false });
  });
  it('while Claude checks: both, neither filled; no check at all: Got it filled as before', () => {
    expect(selfAssessView({ suggested: null, verdict: null, checking: true, far: true })).toEqual({ gotIt: true, primary: null, dispute: false });
    expect(selfAssessView({ suggested: null, verdict: null, checking: false, far: false })).toEqual({ gotIt: true, primary: 'got_it', dispute: false });
  });
});

describe('answerFarOff', () => {
  const model = '再过十年，机器人可能就能给我们做饭了。';
  it("an answer with English words in it is quite different; the model itself or a close one is not", () => {
    expect(answerFarOff('再过十年，robots可能就能cook了。', model)).toBe(true);
    expect(answerFarOff(model, model)).toBe(false);
    expect(answerFarOff('再过十年机器人可能能给我们做饭', model)).toBe(false);
    expect(answerFarOff('', model)).toBe(false);
  });
});

