/**
 * The words he has (services/noteWords.ts) for "A word you haven't studied": built from EVERY note on the device
 * (any deck, any state), kept for the session, and a note that arrives later counts at once.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { hasNoteWord, noteWordsOf } from '@shared/study/unseenWords';
import { db } from '../db/database';
import { loadNoteWords, noteWordsAdded, peekNoteWords, primeNoteWords, resetNoteWordsForTests } from './noteWords';

const note = (id: string, hanzi: string) => ({ id, deck_id: 'd1', hanzi, pinyin: '', english: '', created_at: '2026-12-01', updated_at: '2026-12-01' }) as never;

beforeEach(async () => {
  resetNoteWordsForTests();
  await db.notes.clear();
});

describe('note words', () => {
  it('are built once from every note on the device — started or not', async () => {
    await db.notes.bulkPut([note('n1', '银行卡'), note('n2', '我们明天去公园散步。')]);
    expect(peekNoteWords()).toBeNull();
    const have = await loadNoteWords();
    expect(have).not.toBeNull();
    expect(hasNoteWord('银行', have!)).toBe(true); // inside 银行卡
    expect(hasNoteWord('散步', have!)).toBe(true); // inside a sentence note
    expect(hasNoteWord('钥匙', have!)).toBe(false);
    expect(peekNoteWords()).toBe(have);
  });

  it('a note that arrives (a sync, one he just added) counts at once; before the load nothing is built', async () => {
    noteWordsAdded(['钥匙']); // not loaded yet: nothing to update (the load will read it from IndexedDB)
    expect(peekNoteWords()).toBeNull();
    const have = await loadNoteWords();
    expect(hasNoteWord('钥匙', have!)).toBe(false);
    noteWordsAdded(['钥匙']);
    expect(hasNoteWord('钥匙', have!)).toBe(true);
  });

  it('the study queue primes them (no second read)', async () => {
    const primed = noteWordsOf(['婚礼']);
    primeNoteWords(primed);
    expect(await loadNoteWords()).toBe(primed);
  });
});
