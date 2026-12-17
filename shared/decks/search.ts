/**
 * The Decks tab card search: which notes match a query. Pure, so the same
 * rule is unit-tested and shared by the web results list and the Lab app
 * (android-lab core `NoteSearch`, parity-tested against this file).
 */

export interface SearchableNote {
  hanzi: string | null | undefined;
  pinyin: string | null | undefined;
  english: string | null | undefined;
  sentence_clue?: string | null;
}

/** Lower-case and drop tone marks, so "yinhang" finds "yínháng". */
export function stripTones(str: string): string {
  return str.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Pinyin without spaces, apostrophes, middle dots or hyphens, so "zouyibu" finds "zǒu yí bù". */
export function barePinyin(str: string): string {
  return str.replace(/[\s'’·-]+/g, '');
}

/**
 * Hanzi, English and the card sentence by substring; pinyin with or without
 * tone marks, with or without the spaces between syllables. `q` is the trimmed lower-case query, `qStripped` its tone-free
 * form. Null-safe: a note with a missing field never throws (one bad row
 * must not take the whole list down).
 */
export function noteMatches(note: SearchableNote, q: string, qStripped: string = stripTones(q)): boolean {
  if (!q) return false;
  if ((note.hanzi || '').toLowerCase().includes(q)) return true;
  if ((note.english || '').toLowerCase().includes(q)) return true;
  const pinyin = (note.pinyin || '').toLowerCase();
  if (pinyin.includes(q)) return true;
  if (qStripped && stripTones(pinyin).includes(qStripped)) return true;
  const qBare = barePinyin(qStripped);
  if (qBare && barePinyin(stripTones(pinyin)).includes(qBare)) return true;
  if (note.sentence_clue && note.sentence_clue.toLowerCase().includes(q)) return true;
  return false;
}

/**
 * How well a note matches (lower = better; -1 = no match), so "Find a card" and the Decks search
 * list the card he is looking for first — 走一步看一步 above 往后走 (whose sentence has 走一步):
 *   0 the hanzi IS the query · 1 the hanzi starts with it · 2 the pinyin is the query (with or
 *   without tones and spaces) or an English sense is · 3 the hanzi contains it · 4 the pinyin or
 *   the English starts with it · 5 any other match (inside the pinyin / English / the sentence).
 */
export function noteMatchRank(note: SearchableNote, q: string, qStripped: string = stripTones(q)): number {
  if (!noteMatches(note, q, qStripped)) return -1;
  const hanzi = (note.hanzi || '').toLowerCase();
  if (hanzi === q) return 0;
  if (hanzi.startsWith(q)) return 1;
  const pinyin = stripTones((note.pinyin || '').toLowerCase());
  const english = (note.english || '').toLowerCase();
  const senses = english.split(/[;,/]|\(|\)/).map((s) => s.trim().replace(/^to /, '')).filter(Boolean);
  const qBare = barePinyin(qStripped);
  if ((qBare && barePinyin(pinyin) === qBare) || english === q || senses.includes(q.replace(/^to /, ''))) return 2;
  if (hanzi.includes(q)) return 3;
  if ((qStripped && pinyin.startsWith(qStripped)) || english.startsWith(q)) return 4;
  return 5;
}

/**
 * The search itself: every matching note, best match first (`noteMatchRank`; ties keep the
 * input order), the first `max` of them, and how many matched in all. `raw` is the text as typed.
 */
export function searchNotes<T extends SearchableNote>(notes: readonly T[], raw: string, max = Infinity): { results: T[]; total: number } {
  const q = raw.trim().toLowerCase();
  if (!q) return { results: [], total: 0 };
  const qStripped = stripTones(q);
  const ranked: Array<{ note: T; rank: number; i: number }> = [];
  notes.forEach((note, i) => {
    const rank = noteMatchRank(note, q, qStripped);
    if (rank >= 0) ranked.push({ note, rank, i });
  });
  ranked.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return { results: ranked.slice(0, max).map((r) => r.note), total: ranked.length };
}
