import { describe, expect, it } from 'vitest';
import { sentenceTakeFeel, STUDY_FEEL_VIBRATION } from './studyFeel';

describe('sentenceTakeFeel', () => {
  it('right, nearly and miss are felt; no take is not', () => {
    expect(sentenceTakeFeel('right')).toBe('round_right');
    expect(sentenceTakeFeel('close')).toBe('nearly');
    expect(sentenceTakeFeel('wrong')).toBe('miss');
    expect(sentenceTakeFeel('failed')).toBeNull();
    expect(sentenceTakeFeel('empty')).toBeNull();
  });
});

describe('STUDY_FEEL_VIBRATION', () => {
  it('a right answer buzzes long enough to be felt', () => {
    for (const feel of ['success', 'round_right', 'round_done'] as const) {
      for (const [i, ms] of STUDY_FEEL_VIBRATION[feel].entries()) if (i % 2 === 0) expect(ms).toBeGreaterThanOrEqual(35);
    }
  });
});
