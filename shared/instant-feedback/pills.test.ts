import { describe, expect, it } from 'vitest';
import { instantRoute, type InstantSignals } from './instant';
import {
  normalizePillReview, pillCacheTag, pillRow, pillsPromptBlock, reconcileWithPills, reviewPillIds, PILL_CLEARED_NOTE,
} from './pills';

const clean: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 };
const garbled = instantRoute({ ...clean, understandable: 1, errors: 'serious', natural: 1, p_better: 0.97 });
const awkward = instantRoute({ ...clean, natural: 2, p_better: 0.85 });
const slip = instantRoute({ ...clean, errors: 'minor', p_better: 0.3 });

describe('the target-word flags (sentence_making)', () => {
  it('missing first, misused after the sentence flags', () => {
    expect(instantRoute({ ...clean, target: 'missing' }).flags).toEqual(['word_missing']);
    expect(instantRoute({ ...clean, target: 'misused', understandable: 2 }).flags).toEqual(['hard_to_follow', 'word_misused']);
    expect(instantRoute({ ...clean, target: 'correct' }).route).toBe('clean');
  });
});

describe('the pills Claude reviews', () => {
  it('the shown chips, then every other flag', () => {
    // A quiet read (nothing wrong) has no pill: Claude's card is the word (docs/INSTANT_FEEDBACK.md "Quiet when clear").
    expect(reviewPillIds(instantRoute(clean))).toEqual([]);
    expect(pillCacheTag(instantRoute(clean))).toBe('pills:none');
    expect(pillsPromptBlock(instantRoute(clean), { review: true })).toBe('');
    expect(reviewPillIds(slip)).toEqual(['mostly_clear']);
    expect(reviewPillIds(garbled)).toEqual(['hard_to_follow', 'something_off', 'more_natural']);
    expect(reviewPillIds(null)).toEqual([]);
    expect(pillCacheTag(garbled)).toBe('pills:hard_to_follow,something_off,more_natural');
    expect(pillCacheTag(null)).toBe('');
  });
  it('the prompt names the signals and the pills, and asks for a review only from a check', () => {
    const b = pillsPromptBlock(awkward, { review: true });
    expect(b).toMatch(/natural 2\/4/);
    expect(b).toMatch(/"Could be more natural" \[more_natural\]/);
    expect(b).toMatch(/you are the more capable judge/);
    expect(b).toMatch(/one entry for EACH pill id \(more_natural\)/);
    expect(pillsPromptBlock(awkward)).not.toMatch(/EACH pill/);
    expect(pillsPromptBlock(null, { review: true })).toBe('');
  });
  it('a review keeps only the asked pills, once each, in order', () => {
    expect(normalizePillReview([
      { id: 'more_natural', agree: false, note: '  Topic first is   natural. ' }, { id: 'bogus', agree: true }, { id: 'more_natural', agree: true }, { id: 'clear' },
    ], ['clear', 'more_natural'])).toEqual([{ id: 'more_natural', agree: false, note: 'Topic first is natural.' }]);
    expect(normalizePillReview('x', ['clear'])).toEqual([]);
  });
});

describe('a strong flag is never silently ignored', () => {
  it('Claude agrees with "Hard to follow" but says right → not right, with its note', () => {
    const r = reconcileWithPills('right', garbled, [{ id: 'hard_to_follow', agree: true, note: '乱 makes the end unreadable' }, { id: 'something_off', agree: false, note: 'fine' }]);
    expect(r).toMatchObject({ state: 'close', vetoed: ['hard_to_follow'], checked_again: ['something_off'], headline: '乱 makes the end unreadable' });
  });
  it('never reviewed → not right ("worth a second look")', () => {
    expect(reconcileWithPills('right', garbled, [])).toMatchObject({ state: 'close', vetoed: ['hard_to_follow', 'something_off'], unreviewed: ['hard_to_follow', 'something_off'], headline: 'Hard to follow — worth a second look' });
  });
  it('Claude disagrees with every strong flag → the ✓ stands, "checked again"', () => {
    expect(reconcileWithPills('right', garbled, [{ id: 'hard_to_follow', agree: false, note: '' }, { id: 'something_off', agree: false, note: '' }]))
      .toMatchObject({ state: 'right', vetoed: [], checked_again: ['hard_to_follow', 'something_off'] });
  });
  it('soft flags never change the grade; a not-right grade is untouched', () => {
    expect(reconcileWithPills('right', awkward, [{ id: 'more_natural', agree: true, note: '' }]).state).toBe('right');
    expect(reconcileWithPills('close', garbled, []).state).toBe('close');
  });
});

describe('the pill row', () => {
  it('while Claude checks: Jev\'s chips, not tappable', () => {
    expect(pillRow(slip, { checking: true })).toEqual([{ id: 'mostly_clear', label: 'Mostly clear · checking…', tone: 'neutral', state: 'checking', note: '', tappable: false }]);
    expect(pillRow(instantRoute(clean), { checking: true })).toEqual([]);
  });
  it('after: kept, Claude\'s word on each', () => {
    expect(pillRow(awkward, { checking: false, review: [{ id: 'more_natural', agree: false, note: '' }] })[0])
      .toMatchObject({ label: 'Could be more natural', state: 'cleared', tone: 'neutral', note: PILL_CLEARED_NOTE, tappable: true });
    expect(pillRow(awkward, { checking: false, review: [{ id: 'more_natural', agree: true, note: 'x' }] })[0]).toMatchObject({ state: 'agreed', tone: 'flag', note: '' });
    expect(pillRow(slip, { checking: false, review: [{ id: 'mostly_clear', agree: false, note: '了 is missing' }] })[0])
      .toMatchObject({ label: 'Mostly clear', state: 'flagged', tone: 'flag', note: 'Claude: 了 is missing' });
    expect(pillRow(garbled, { checking: false, review: [{ id: 'hard_to_follow', agree: false, note: 'reads fine' }], checkedAgain: ['hard_to_follow'] })[0])
      .toMatchObject({ state: 'checked_again', note: 'Checked again: fine — reads fine' });
    expect(pillRow(slip, { checking: false })[0]).toMatchObject({ label: 'Mostly clear', state: 'plain', tappable: true });
    expect(pillRow(instantRoute(clean), { checking: false, review: [{ id: 'clear', agree: false, note: 'x' }] })).toEqual([]);
  });
});
