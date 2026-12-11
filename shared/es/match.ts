/**
 * Finding a Spanish note again (docs/SPANISH_APP.md "Search and duplicates"): the search the MCP
 * `es_search_notes` tool and `GET /api/es/notes?q=` use, and the duplicate check of
 * `POST /api/es/notes/batch`. Pure.
 *
 * Accents and case never matter (cita = Cita = cíta), nor ¿ ¡ and end punctuation, nor extra spaces.
 * For duplicates a leading article counts only by gender and number, so "piso", "el piso" and "un piso"
 * are the same card, but "el capital" and "la capital" are not; another word or a longer phrase is a
 * different card.
 */

/** Lower case, accents stripped (ñ stays a different letter), punctuation and extra spaces gone. */
export function esSearchFold(text: string | null | undefined): string {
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

/** A leading article → its gender / number: el = un, la = una, los = unos, las = unas. */
const ARTICLE_CLASS: Record<string, string> = { el: 'm', un: 'm', la: 'f', una: 'f', los: 'mp', unos: 'mp', las: 'fp', unas: 'fp' };
const LEADING_ARTICLE = /^(el|la|los|las|un|una|unos|unas) (?=\S)/;

/** The folded text split into its leading article's gender / number (null = none) and the rest. */
export function esArticleSplit(spanish: string | null | undefined): { article: string | null; stem: string } {
  const folded = esSearchFold(spanish);
  const m = folded.match(LEADING_ARTICLE);
  return m ? { article: ARTICLE_CLASS[m[1]], stem: folded.slice(m[0].length) } : { article: null, stem: folded };
}

/**
 * The key two notes share when they are the same card: folded, the article reduced to its gender and
 * number — "el piso" = "un piso" = "El Piso", but "el capital" ≠ "la capital" and "el cometa" ≠ "la cometa"
 * (different words). A note written without an article is matched by `EsDuplicateIndex` against any.
 */
export function esDuplicateKey(spanish: string | null | undefined): string {
  const { article, stem } = esArticleSplit(spanish);
  return article ? `${article}:${stem}` : stem;
}

/**
 * Her notes indexed for the duplicate check: `find` = a note that is the same card — the same article
 * gender / number and words, or the same words where either side has no article ("piso" = "el piso").
 */
export class EsDuplicateIndex<T> {
  private byKey = new Map<string, T>();
  /** stem → the first note with those words, whatever its article. */
  private byStem = new Map<string, T>();
  /** stem → the first note with those words and NO article. */
  private bare = new Map<string, T>();

  add(spanish: string | null | undefined, item: T): void {
    const { article, stem } = esArticleSplit(spanish);
    if (!stem) return;
    const key = article ? `${article}:${stem}` : stem;
    if (!this.byKey.has(key)) this.byKey.set(key, item);
    if (!this.byStem.has(stem)) this.byStem.set(stem, item);
    if (!article && !this.bare.has(stem)) this.bare.set(stem, item);
  }

  find(spanish: string | null | undefined): T | undefined {
    const { article, stem } = esArticleSplit(spanish);
    if (!stem) return undefined;
    if (!article) return this.byStem.get(stem);
    return this.byKey.get(`${article}:${stem}`) ?? this.bare.get(stem);
  }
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
  const q = esSearchFold(query);
  if (!q) return true;
  const haystack = [esSearchFold(note.hanzi), esSearchFold(note.english), esSearchFold(note.english_gloss)].join(' | ');
  return q.split(' ').every((word) => haystack.includes(word));
}

/** How well a matching note fits: an exact Spanish match first, then a Spanish prefix, then the rest. */
export function esMatchRank(note: EsSearchable, query: string | null | undefined): number {
  const q = esSearchFold(query);
  if (!q) return 2;
  const s = esSearchFold(note.hanzi);
  const stem = esArticleSplit(note.hanzi).stem;
  if (s === q || stem === esArticleSplit(query).stem) return 0;
  if (s.startsWith(q) || stem.startsWith(q)) return 1;
  return 2;
}
