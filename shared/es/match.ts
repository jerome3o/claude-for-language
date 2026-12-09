/**
 * Finding a Spanish note again (docs/SPANISH_APP.md "Search and duplicates"): the search the MCP
 * `es_search_notes` tool and `GET /api/es/notes?q=` use, and the duplicate check of
 * `POST /api/es/notes/batch`. Pure.
 *
 * Accents and case never matter (cita = Cita = cíta), nor ¿ ¡ and end punctuation, nor extra spaces.
 * For duplicates a leading article is ignored too, so "piso", "el piso" and "un piso" are the same
 * card; anything else (another word, a longer phrase) is a different card.
 */

/** Lower case, accents stripped (ñ stays a different letter), punctuation and extra spaces gone. */
export function esFold(text: string | null | undefined): string {
  return (text ?? '')
    .toLowerCase()
    .replace(/ñ/g, '\u0001') // keep ñ ≠ n: año is not ano
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\u0001/g, 'ñ')
    .replace(/[¿¡?!.,;:"'«»“”‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LEADING_ARTICLE = /^(el|la|los|las|un|una|unos|unas) (?=\S)/;

/** The key two notes share when they are the same card: folded, without a leading article. */
export function esDuplicateKey(spanish: string | null | undefined): string {
  return esFold(spanish).replace(LEADING_ARTICLE, '');
}

export interface EsSearchable {
  /** The Spanish text (the note's `hanzi` column). */
  hanzi: string;
  /** The Chinese meaning (the note's `english` column). */
  english?: string | null;
  english_gloss?: string | null;
}

/**
 * Does a note match the query? Every word of the query must appear in the Spanish, the Chinese
 * meaning or the English gloss (accent- and case-insensitive). An empty query matches everything.
 */
export function esNoteMatches(note: EsSearchable, query: string | null | undefined): boolean {
  const q = esFold(query);
  if (!q) return true;
  const haystack = [esFold(note.hanzi), esFold(note.english), esFold(note.english_gloss)].join(' | ');
  return q.split(' ').every((word) => haystack.includes(word));
}

/** How well a matching note fits: an exact Spanish match first, then a Spanish prefix, then the rest. */
export function esMatchRank(note: EsSearchable, query: string | null | undefined): number {
  const q = esFold(query);
  if (!q) return 2;
  const s = esFold(note.hanzi);
  if (s === q || esDuplicateKey(note.hanzi) === esDuplicateKey(query)) return 0;
  if (s.startsWith(q) || esDuplicateKey(note.hanzi).startsWith(q)) return 1;
  return 2;
}
