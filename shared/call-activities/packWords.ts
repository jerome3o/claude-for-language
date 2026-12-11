/**
 * The word check every new game pack runs (👉 Show me, ❓ Twenty questions…): all three parts, hanzi without
 * `/ ( ) [ ] | … _`, pinyin with tone marks (never tone numbers). Lab: `PackWords` in `ShowMe.kt` (parity-tested
 * through the catalogue's `validate`).
 */

const BAD_HANZI = /[/()（）[\]【】|…_]/;
const TONE_NUMBER = /[a-zü][1-5](\s|$|[,.?!])/i;

/** Problems with one word of a pack (empty = fine). */
export function wordProblems(w: { hanzi?: string; pinyin?: string; english?: string } | undefined, where: string): string[] {
  const p: string[] = [];
  if (!w || !w.hanzi || !w.pinyin || !w.english) return [`${where}: needs hanzi, pinyin and English`];
  if (BAD_HANZI.test(w.hanzi)) p.push(`${where}: hanzi "${w.hanzi}" has a slash, bracket, pipe, ellipsis or blank`);
  if (TONE_NUMBER.test(w.pinyin)) p.push(`${where}: pinyin "${w.pinyin}" uses tone numbers`);
  return p;
}

