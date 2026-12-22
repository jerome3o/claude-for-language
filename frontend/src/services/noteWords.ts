/**
 * The words he HAS — every note on the device, any deck, any state, started or not (shared/study/unseenWords.ts
 * `NoteWords`: the "New words first" StudiedIndex over every note's hanzi + the one-character notes). The word rule
 * of "A word you haven't studied" (docs/STUDY_SESSION.md) reads it: a word that is in none of his notes is flagged
 * "not in your cards".
 *
 * Kept in memory for the session: `getStudyQueue` primes it from the note text it already loaded (db/database.ts),
 * else it is built once from IndexedDB; a sync that brings notes (one he just added) adds them — a few set inserts.
 * Not loaded is never "has nothing": until it has loaded the unseen-words kit isn't ready and nothing is flagged.
 */
import { addNoteWords, noteWordsOf, type NoteWords } from '@shared/study/unseenWords';
import { db } from '../db/database';

let words: NoteWords | null = null;
let loading: Promise<NoteWords | null> | null = null;

/** The study queue loaded every note's hanzi: keep their words for the session. */
export function primeNoteWords(w: NoteWords): void {
  words = w;
  loading = null;
}

/** The words, built from IndexedDB the first time; null when they couldn't be had (tried again next time). */
export function loadNoteWords(): Promise<NoteWords | null> {
  if (words) return Promise.resolve(words);
  if (!loading) {
    loading = (async () => {
      const notes = await db.notes.toArray();
      const built = noteWordsOf(notes.map((n) => n.hanzi ?? ''));
      if (!words) words = built;
      return words;
    })().catch((err) => {
      console.warn('[noteWords] unavailable', err);
      loading = null;
      return null;
    });
  }
  return loading;
}

/** The words if already in memory. */
export function peekNoteWords(): NoteWords | null {
  return words;
}

/** Notes arrived on the device (a sync, a note he just added): their words count from the next sentence on. */
export function noteWordsAdded(hanzi: Iterable<string>): void {
  if (!words) return; // built from IndexedDB on first use: they'll be in it
  for (const h of hanzi) addNoteWords(words, h ?? '');
}

/** Tests only. */
export function resetNoteWordsForTests(): void {
  words = null;
  loading = null;
}
