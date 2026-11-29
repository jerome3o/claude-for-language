import { describe, expect, it } from 'vitest';
import {
  BUMP_PICKER_ORDER,
  bumpedTypesHint,
  bumpedTypesLabel,
  bumpPickerButtonLabel,
  bumpPickerChange,
  bumpPickerDefaults,
  bumpPickerHeading,
  bumpPickerRows,
  bumpPickerSavedMessage,
  bumpTypesProp,
  showBumpHoldHint,
} from './bump-picker';
import type { SiblingCardInput } from './sibling-status';

const CUTOFF = Date.parse('2026-11-18T03:59:59.999Z');
const DAY = 86_400_000;
const ctx = { cutoffMs: CUTOFF, today: '2026-11-17' };
const card = (id: string, card_type: string, extra: Partial<SiblingCardInput> = {}): SiblingCardInput => ({
  id, card_type, queue: 0, due_ms: null, stability: 0, lapses: 0, ...extra,
});
const THREE = [card('r', 'hanzi_to_meaning'), card('w', 'meaning_to_hanzi'), card('l', 'audio_to_hanzi')];

describe('bumpPickerRows — 哪有哪有 on the homework pass', () => {
  it('lists English → 中文 first, says what each trains, ticks what a tap would bump (the listening card)', () => {
    const rows = bumpPickerRows({ cards: THREE, inToday: null, tapTypes: ['audio_to_hanzi'], ctx });
    expect(rows.map(r => r.card_type)).toEqual([...BUMP_PICKER_ORDER]);
    expect(rows.map(r => r.title)).toEqual(['English → 中文', 'Listen → 中文', '中文 → meaning']);
    expect(rows[0].trains).toBe('Say it — production');
    expect(rows.map(r => r.state)).toEqual(['Not started', 'Not started', 'Not started']);
    expect(rows.map(r => r.checked)).toEqual([false, true, false]);
    expect(rows.every(r => !r.disabled && !r.in_today)).toBe(true);
  });

  it('an already bumped word ticks what is in today’s pocket and marks it', () => {
    const rows = bumpPickerRows({ cards: THREE, inToday: ['meaning_to_hanzi', 'audio_to_hanzi'], tapTypes: ['audio_to_hanzi'], ctx });
    expect(rows.map(r => [r.card_type, r.checked, r.in_today])).toEqual([
      ['meaning_to_hanzi', true, true], ['audio_to_hanzi', true, true], ['hanzi_to_meaning', false, false],
    ]);
  });

  it('shows each card’s state; a suspended card and a missing listening card cannot be chosen', () => {
    const cards = [
      card('r', 'hanzi_to_meaning', { queue: 2, stability: 40, due_ms: CUTOFF + 70 * DAY }),
      card('w', 'meaning_to_hanzi', { queue: 2, stability: 5, due_ms: CUTOFF - 3_600_000 }),
    ];
    const rows = bumpPickerRows({
      cards, inToday: null, tapTypes: null, ctx: { ...ctx, holds: new Map([['r', { kind: 'suspend' as const, until: null }]]) },
    });
    expect(rows.map(r => [r.card_type, r.state, r.disabled, r.checked])).toEqual([
      ['meaning_to_hanzi', 'Due today', false, true],
      ['audio_to_hanzi', 'No listening card (no audio)', true, false],
      ['hanzi_to_meaning', 'Suspended', true, false],
    ]);
  });

  it('a word not on the device yet: three new cards, the tap’s choice ticked', () => {
    const rows = bumpPickerRows({ cards: [], inToday: null, tapTypes: ['audio_to_hanzi'], ctx });
    expect(rows.map(r => [r.card_id, r.state, r.checked])).toEqual([[null, 'Not started', false], [null, 'Not started', true], [null, 'Not started', false]]);
  });

  it('a whole-note tap ticks every usable card', () => {
    expect(bumpPickerDefaults([{ card_type: 'meaning_to_hanzi', disabled: false }, { card_type: 'audio_to_hanzi', disabled: true }, { card_type: 'hanzi_to_meaning', disabled: false }], null, null))
      .toEqual(['hanzi_to_meaning', 'meaning_to_hanzi']);
  });
});

describe('bumpPickerChange + the button', () => {
  it('not bumped: the ticked types, or nothing to do', () => {
    expect(bumpPickerChange(null, ['meaning_to_hanzi'])).toEqual({ action: 'set', card_types: ['meaning_to_hanzi'] });
    expect(bumpPickerButtonLabel(null, ['meaning_to_hanzi'])).toBe('⚡ Study English → 中文 today');
    expect(bumpPickerButtonLabel(null, ['audio_to_hanzi', 'meaning_to_hanzi'])).toBe('⚡ Study 2 cards today');
    expect(bumpPickerChange(null, [])).toEqual({ action: 'none' });
    expect(bumpPickerButtonLabel(null, [])).toBe('Choose a card');
  });

  it('bumped: add / remove types, untick all = take it out, the same = Done', () => {
    expect(bumpPickerChange(['audio_to_hanzi'], ['meaning_to_hanzi', 'audio_to_hanzi'])).toEqual({ action: 'set', card_types: ['meaning_to_hanzi', 'audio_to_hanzi'] });
    expect(bumpPickerChange(['meaning_to_hanzi', 'audio_to_hanzi'], ['audio_to_hanzi'])).toEqual({ action: 'set', card_types: ['audio_to_hanzi'] });
    expect(bumpPickerChange(['audio_to_hanzi'], [])).toEqual({ action: 'clear' });
    expect(bumpPickerButtonLabel(['audio_to_hanzi'], [])).toBe('Take it out of today');
    expect(bumpPickerChange(['audio_to_hanzi'], ['audio_to_hanzi'])).toEqual({ action: 'none' });
    expect(bumpPickerButtonLabel(['audio_to_hanzi'], ['audio_to_hanzi'])).toBe('Done');
    // A whole-note bump (its open cards listed) narrowed to one card.
    expect(bumpPickerChange(['hanzi_to_meaning', 'meaning_to_hanzi'], ['meaning_to_hanzi'])).toEqual({ action: 'set', card_types: ['meaning_to_hanzi'] });
  });
});

describe('the ⚡ button once on', () => {
  it('names what is in today', () => {
    expect(bumpedTypesLabel(['audio_to_hanzi'])).toBe('⚡ Listening card today ✓');
    expect(bumpedTypesLabel(['meaning_to_hanzi'])).toBe('⚡ English → 中文 today ✓');
    expect(bumpedTypesLabel(['hanzi_to_meaning'])).toBe('⚡ 中文 → meaning today ✓');
    expect(bumpedTypesLabel(['meaning_to_hanzi', 'audio_to_hanzi'])).toBe('⚡ 2 cards today ✓');
    expect(bumpedTypesLabel(null)).toBe('⚡ Today ✓');
  });

  it('the hint under it stays true', () => {
    const all = ['hanzi_to_meaning', 'meaning_to_hanzi', 'audio_to_hanzi'];
    expect(bumpedTypesHint(['meaning_to_hanzi'], all, false)).toBe('Its other cards come later, with your daily new cards.');
    expect(bumpedTypesHint(['meaning_to_hanzi', 'audio_to_hanzi'], all, false)).toBe('Its other card comes later, with your daily new cards.');
    expect(bumpedTypesHint(all, all, false)).toBe('');
    expect(bumpedTypesHint(['meaning_to_hanzi'], all, true)).toBe('');
    expect(bumpedTypesHint(null, all, false)).toBe('');
    expect(bumpedTypesHint(['meaning_to_hanzi'], ['hanzi_to_meaning', 'meaning_to_hanzi'], false)).toBe('Its other card comes later, with your daily new cards.');
  });
});

describe('small rules', () => {
  it('the hold hint: the first five app sessions, until the picker was opened once', () => {
    expect(showBumpHoldHint(0, false)).toBe(true);
    expect(showBumpHoldHint(4, false)).toBe(true);
    expect(showBumpHoldHint(5, false)).toBe(false);
    expect(showBumpHoldHint(0, true)).toBe(false);
  });
  it('the toast after saving', () => {
    expect(bumpPickerSavedMessage(['meaning_to_hanzi'], ['哪有哪有'], 1, 0)).toBe('⚡ English → 中文 of 哪有哪有 added to today');
    expect(bumpPickerSavedMessage(['audio_to_hanzi'], ['银行'], 1, 0)).toBe('⚡ Listening card of 银行 added to today');
    expect(bumpPickerSavedMessage(['audio_to_hanzi', 'meaning_to_hanzi'], ['哪有哪有'], 1, 0)).toBe('⚡ 2 cards of 哪有哪有 added to today');
    expect(bumpPickerSavedMessage(['meaning_to_hanzi'], ['银行', '学生', '老师'], 3, 0)).toBe('⚡ English → 中文 of 3 words added to today');
    expect(bumpPickerSavedMessage([], [], 0, 1)).toBe('Taken out of today');
    expect(bumpPickerSavedMessage([], [], 0, 2)).toBe('2 words taken out of today');
    expect(bumpPickerSavedMessage(['meaning_to_hanzi'], [], 0, 0)).toBe('');
  });
  it('heading + analytics token', () => {
    expect(bumpPickerHeading('哪有哪有')).toBe('Study 哪有哪有 today');
    expect(bumpPickerHeading('', 3)).toBe('Study 3 words today');
    expect(bumpTypesProp(['audio_to_hanzi', 'meaning_to_hanzi'])).toBe('meaning_to_hanzi/audio_to_hanzi');
    expect(bumpTypesProp(null)).toBe('whole');
  });
});
