/**
 * The Spanish answer check (docs/SPANISH_APP.md "口语卡片"): what she said (a transcript, or typed) against the
 * card's Spanish, word by word — the Spanish app's speaking card shows the result as "你说的" with each word
 * marked. Deterministic, no model.
 *
 * Tolerant of what never matters when SPEAKING: capitals, punctuation (¿ ¡ « » , . … — a recogniser adds its
 * own), filler sounds (eh, mmm) and a number written as digits ("3 días" = "tres días"). An accent or ñ that
 * differs (esta / está, ano / año) is NOT an error: it is reported on its own (status `accent`, the
 * "缺少重音" note) — the recogniser writes the accents, so it is rarely her pronunciation, but she should know
 * the written form.
 *
 * Ported to Kotlin (android-lab core `es/EsAnswer.kt`), parity-tested (parity/fixtures/es-answer.ts): change
 * both together.
 */

/** One word of the line: `ok` / `accent` (only accents or ñ differ) / `wrong` (another word in its place) / `missing` / `extra`. */
export type EsWordStatus = 'ok' | 'accent' | 'wrong' | 'missing' | 'extra';

export interface EsAnswerWord {
  status: EsWordStatus;
  /** Her word as she said / wrote it (no punctuation); null for a `missing` word. */
  said: string | null;
  /** The card's word; null for an `extra` word. */
  expected: string | null;
}

/**
 * `right` — every word; `accent` — every word, some only without (or with other) accents; `close` — one or two
 * words off (at most a quarter, and at least half right); `wrong` — more than that; `empty` — nothing said.
 */
export type EsAnswerVerdict = 'right' | 'accent' | 'close' | 'wrong' | 'empty';

export interface EsAnswerCheck {
  verdict: EsAnswerVerdict;
  /** The card's words and hers lined up, in order (what "你说的" shows). */
  words: EsAnswerWord[];
  /** The words whose accents / ñ differ: { said: 'esta', expected: 'está' } (the "缺少重音" note). */
  accents: { said: string; expected: string }[];
  /** wrong + missing + extra. */
  errors: number;
  /** ok + accent. */
  matched: number;
  /** How many words the card's Spanish has. */
  expectedWords: number;
}

/** Sounds a recogniser writes for hesitation — never an extra word (unless the card itself has one). */
export const ES_FILLERS: readonly string[] = ['eh', 'ehm', 'em', 'eeh', 'mm', 'mmm', 'hmm', 'mhm', 'um', 'uh', 'ah'];

/** Single-word numbers a recogniser may write as digits (accent-free forms). */
const NUMBER_WORDS: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
  diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23,
  veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, mil: 1000,
};

const NOT_A_WORD = /[^\p{L}\p{N}]+/u;
const MARKS = /\p{M}+/gu;
const DIGITS = /^[0-9]{1,6}$/;

/** The words of a line: letters and digits; every punctuation mark, ¿ ¡, quote and space separates. */
export function esWords(text: string): string[] {
  return (text ?? '').normalize('NFC').split(NOT_A_WORD).filter((w) => w.length > 0);
}

/** A word as compared: lower case (capitals never matter). */
export function esFold(word: string): string {
  return word.normalize('NFC').toLowerCase();
}

/** A word without its accents / tilde / diaeresis: está → esta, año → ano, pingüino → pinguino. */
export function esBase(word: string): string {
  return esFold(word).normalize('NFD').replace(MARKS, '').normalize('NFC');
}

/** A digits word's value, or a number word's (accents ignored); null otherwise. */
export function esNumberValue(word: string): number | null {
  if (DIGITS.test(word)) return Number(word);
  const v = NUMBER_WORDS[esBase(word)];
  return v === undefined ? null : v;
}

/** `ok`, `accent` or null (another word). Digits match their number word ("3" = "tres"); two number WORDS compare as words. */
export function esWordMatch(said: string, expected: string): 'ok' | 'accent' | null {
  const s = esFold(said);
  const e = esFold(expected);
  if (s === e) return 'ok';
  if (DIGITS.test(said) !== DIGITS.test(expected)) {
    const a = esNumberValue(said);
    if (a !== null && a === esNumberValue(expected)) return 'ok';
  }
  if (esBase(said) === esBase(expected)) return 'accent';
  return null;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Two words a slip apart (duele / duelen, garganta / garganda): lined up against each other rather than as missing + extra. */
export function esSimilar(said: string, expected: string): boolean {
  const a = esBase(said);
  const b = esBase(expected);
  return levenshtein(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 3));
}

// Alignment costs (integers so both ports pick the same path): a slip costs less than a missing + an extra word.
const COST_GAP = 2;
const COST_SIMILAR = 2;
const COST_OTHER = 3;

/** Lines her words up with the card's (fewest changes; ties → same position, then missing, then extra). */
export function esAlign(said: string[], expected: string[]): EsAnswerWord[] {
  const n = expected.length;
  const m = said.length;
  const diag = (i: number, j: number) => (esWordMatch(said[j - 1], expected[i - 1]) !== null ? 0 : esSimilar(said[j - 1], expected[i - 1]) ? COST_SIMILAR : COST_OTHER);
  const cost: number[][] = [];
  for (let i = 0; i <= n; i++) {
    cost.push(new Array<number>(m + 1).fill(0));
    for (let j = 0; j <= m; j++) {
      if (i === 0) cost[i][j] = j * COST_GAP;
      else if (j === 0) cost[i][j] = i * COST_GAP;
      else cost[i][j] = Math.min(cost[i - 1][j - 1] + diag(i, j), cost[i - 1][j] + COST_GAP, cost[i][j - 1] + COST_GAP);
    }
  }
  const out: EsAnswerWord[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + diag(i, j)) {
      const match = esWordMatch(said[j - 1], expected[i - 1]);
      out.push({ status: match ?? 'wrong', said: said[j - 1], expected: expected[i - 1] });
      i--;
      j--;
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + COST_GAP) {
      out.push({ status: 'missing', said: null, expected: expected[i - 1] });
      i--;
    } else {
      out.push({ status: 'extra', said: said[j - 1], expected: null });
      j--;
    }
  }
  return out.reverse();
}

/** What she said against the card's Spanish. */
export function checkEsAnswer(said: string, expected: string): EsAnswerCheck {
  const exp = esWords(expected);
  const expBases = new Set(exp.map(esBase));
  const her = esWords(said).filter((w) => !(ES_FILLERS.includes(esFold(w)) && !expBases.has(esBase(w))));
  const words = esAlign(her, exp);
  const count = (s: EsWordStatus) => words.filter((w) => w.status === s).length;
  const errors = count('wrong') + count('missing') + count('extra');
  const matched = count('ok') + count('accent');
  const accents = words.filter((w) => w.status === 'accent').map((w) => ({ said: w.said as string, expected: w.expected as string }));
  const n = exp.length;
  let verdict: EsAnswerVerdict;
  if (her.length === 0) verdict = 'empty';
  else if (n === 0) verdict = 'wrong';
  else if (errors === 0) verdict = accents.length > 0 ? 'accent' : 'right';
  else if (errors <= Math.max(1, Math.floor(n / 4)) && matched * 2 >= n) verdict = 'close';
  else verdict = 'wrong';
  return { verdict, words, accents, errors, matched, expectedWords: n };
}

/** Said it (every word, accents aside). */
export function esAnswerMatches(said: string, expected: string): boolean {
  const v = checkEsAnswer(said, expected).verdict;
  return v === 'right' || v === 'accent';
}
