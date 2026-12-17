import { describe, expect, it } from 'vitest';
import { noteMatchRank, noteMatches, searchNotes, stripTones } from './search';

const notes = [
  { hanzi: '往后走', pinyin: 'wǎng hòu zǒu', english: 'to walk backwards', sentence_clue: '请往后走一步。' },
  { hanzi: '走一步看一步', pinyin: 'zǒu yí bù kàn yí bù', english: 'to take it one step at a time', sentence_clue: null },
  { hanzi: '走', pinyin: 'zǒu', english: 'to walk; to go' },
  { hanzi: '银行', pinyin: 'yínháng', english: 'bank', sentence_clue: '我去银行取钱。' },
  { hanzi: '一步一步', pinyin: 'yí bù yí bù', english: 'step by step' },
];

describe('card search ranking', () => {
  it('puts the card he is looking for first: 走一步 → 走一步看一步 before the sentence hit', () => {
    const { results, total } = searchNotes(notes, '走一步');
    expect(total).toBe(2);
    expect(results.map((n) => n.hanzi)).toEqual(['走一步看一步', '往后走']);
  });

  it('exact hanzi beats a prefix, a prefix beats containing', () => {
    expect(searchNotes(notes, '走').results.map((n) => n.hanzi)).toEqual(['走', '走一步看一步', '往后走']);
    expect(noteMatchRank(notes[2], '走')).toBe(0);
    expect(noteMatchRank(notes[1], '走')).toBe(1);
    expect(noteMatchRank(notes[0], '走')).toBe(3);
  });

  it('finds pinyin typed without spaces', () => {
    expect(searchNotes(notes, 'zouyibu').results.map((n) => n.hanzi)).toEqual(['走一步看一步']);
    expect(searchNotes(notes, "yi bu").total).toBe(2);
  });

  it('pinyin without tones or spaces, and an English sense, rank as exact', () => {
    expect(noteMatchRank(notes[1], 'zouyibukanyibu')).toBe(2);
    expect(noteMatchRank(notes[1], 'zǒu yí bù kàn yí bù')).toBe(2);
    expect(noteMatchRank(notes[3], 'bank')).toBe(2);
    expect(noteMatchRank(notes[2], 'go')).toBe(2);
    expect(noteMatchRank(notes[2], 'to go')).toBe(2);
    expect(noteMatchRank(notes[3], 'yin')).toBe(4);
    expect(noteMatchRank(notes[3], 'ban')).toBe(4);
    expect(noteMatchRank(notes[3], '取钱')).toBe(5);
  });

  it('no match is -1 and agrees with noteMatches', () => {
    for (const q of ['zz', '走一步', 'bank', 'yi bu', '']) {
      for (const n of notes) expect(noteMatchRank(n, q, stripTones(q)) >= 0).toBe(noteMatches(n, q, stripTones(q)));
    }
  });

  it('caps the list but counts every match; ties keep the input order', () => {
    const { results, total } = searchNotes(notes, 'bu', 1);
    expect(total).toBe(2);
    expect(results.map((n) => n.hanzi)).toEqual(['走一步看一步']);
    expect(searchNotes(notes, '   ').total).toBe(0);
  });
});
