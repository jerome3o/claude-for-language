/**
 * 🎬 Bad subtitles (docs/PARTY_GAMES.md) — is a typed guess right? Forgiving, because they race on a phone keyboard:
 * case, accents, punctuation, "a / the / is it…", plurals, spaces ("ice cream" = "icecream") and typos ("elefant",
 * "girafe") don't matter. A typo never turns ANOTHER real word into the answer: "house" is not "horse"
 * (`isWord` — the words the glosses and the other secrets know).
 */

const FILLERS = new Set(['a', 'an', 'the', 'is', 'it', 'its', 'some', 'my', 'your', 'um', 'uh', 'maybe', 'er', 'oh', 'like', 'i', 'think', 'thats', 'that', 'this', 'sort', 'kind', 'of', 'type']);

/** Lower case, no accents, letters / digits / spaces only. */
export function normalGuess(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** One word without its plural ("foxes" → "fox", "puppies" → "puppy", "dogs" → "dog"). */
export function singular(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (/(?:s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) return w.slice(0, -1);
  return w;
}

/** The guess's words that matter, singular; `of` stays when it is all there is between two words ("statue of liberty"). */
function core(s: string): string[] {
  const words = normalGuess(s).split(' ').filter(Boolean);
  const kept = words.filter((w) => !FILLERS.has(w));
  return (kept.length ? kept : words).map(singular);
}

/** Damerau–Levenshtein (swapped neighbours count once), stopping early past `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Typos allowed for an answer this long. */
export function typosAllowed(length: number): number {
  return length <= 3 ? 0 : length <= 6 ? 1 : 2;
}

export function guessIsRight(guess: string, answers: readonly string[], isWord: (w: string) => boolean = () => false): boolean {
  const g = core(guess);
  if (!g.length) return false;
  const joined = g.join('');
  for (const answer of answers) {
    const a = core(answer);
    const want = a.join('');
    if (joined === want) return true;
    const allowed = typosAllowed(want.length);
    if (allowed === 0 || joined.length < 3) continue;
    if (editDistance(joined, want, allowed) > allowed) continue;
    // A near miss that is itself a word ("house" for "horse", "beer" for "bear") is a guess of its own.
    if (isWord(joined)) continue;
    if (g.length === a.length && g.some((w, i) => w !== a[i] && isWord(w) && editDistance(w, a[i], 1) <= 1 && w[0] !== a[i][0])) continue;
    return true;
  }
  return false;
}

/** 🔥 Not it, but it has a word of the answer in it ("polar bear" for "bear cub"). */
export function guessIsWarm(guess: string, answers: readonly string[]): boolean {
  const g = core(guess);
  return answers.some((a) => core(a).some((w) => w.length > 2 && g.includes(w)));
}

export const MAX_GUESS = 40;

/** A guess as untrusted text: one line, at most MAX_GUESS characters. */
export function cleanGuess(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const flat = raw.slice(0, 300).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(flat).slice(0, MAX_GUESS).join('').trim();
}
