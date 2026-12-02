import { describe, expect, it } from 'vitest';
import { EMPTY_RESULT_FRESH_MS, RESULT_FRESH_MS, resultFreshMs } from './realVoices';

describe('Real voices: how long a kept search counts as fresh', () => {
  it('keeps an answer with matches for hours', () => {
    expect(resultFreshMs({ matches: [{}] })).toBe(RESULT_FRESH_MS);
  });
  it('asks again soon after an empty answer (the index fills in later)', () => {
    expect(resultFreshMs({ matches: [] })).toBe(EMPTY_RESULT_FRESH_MS);
    expect(EMPTY_RESULT_FRESH_MS).toBeLessThan(RESULT_FRESH_MS);
  });
});
