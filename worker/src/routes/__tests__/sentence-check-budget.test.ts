import { describe, expect, it } from 'vitest';
import { SENTENCE_CHECK_JEV_BUDGET_MS, withinBudget } from '../lesson-attempts';

/** The sentence check never waits on a slow instant read (docs/INSTANT_FEEDBACK.md "Why the check is slow"). */
describe('withinBudget', () => {
  it('a read in time is used; a late one is dropped (undefined) without waiting for it', async () => {
    expect(await withinBudget(Promise.resolve('read'), 50)).toBe('read');
    const started = Date.now();
    const slow = new Promise<string>((r) => setTimeout(() => r('late'), 400));
    expect(await withinBudget(slow, 30)).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(300);
  });
  it('the budget is a second at most', () => {
    expect(SENTENCE_CHECK_JEV_BUDGET_MS).toBeLessThanOrEqual(1_000);
  });
});
