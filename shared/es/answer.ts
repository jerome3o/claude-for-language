/**
 * The Spanish answer check (docs/SPANISH_APP.md "口语卡片"): what she said (a transcript, or typed) against the
 * card's Spanish, word by word — the Spanish app's speaking card shows the result as "听到你说的" with each word
 * marked. Deterministic, no model.
 *
 * Tolerant of what never matters when SPEAKING: capitals, punctuation (¿ ¡ « » , . … — a recogniser adds its
 * own), filler sounds (eh, mmm) and numbers / times written as digits ("tengo 32 años" = "tengo treinta y dos
 * años", "a las 10:30" = "a las diez y media"). A written accent that does NOT change the sound (que / qué,
 * tu / tú, el / él, donde / dónde …) is not an error: it is reported on its own (status `accent`). Every other
 * difference is a different word: ñ is its own letter (año ≠ ano), and an accent that moves the stress
 * (llegue / llegué, papa / papá, esta / está) is a different word.
 *
 * Ported to Kotlin (android-lab core `es/EsAnswer.kt`), parity-tested (parity/fixtures/es-answer.ts): change
 * both together.
 */

/** One word of the line: `ok` / `accent` (only a stress-neutral written accent differs) / `wrong` / `missing` / `extra`. */
export type EsWordStatus = 'ok' | 'accent' | 'wrong' | 'missing' | 'extra';

export interface EsAnswerWord {
  status: EsWordStatus;
  /** Her word as she said / wrote it (no punctuation; a number as its words); null for a `missing` word. */
  said: string | null;
  /** The card's word; null for an `extra` word. */
  expected: string | null;
}

/**
 * `right` — every word; `accent` — every word, some only without (or with) a stress-neutral accent; `close` — one
 * or two words off (at most a quarter, and at least half right); `wrong` — more than that; `empty` — nothing said.
 */
export type EsAnswerVerdict = 'right' | 'accent' | 'close' | 'wrong' | 'empty';

export interface EsAnswerCheck {
  verdict: EsAnswerVerdict;
  /** The card's words and hers lined up, in order. */
  words: EsAnswerWord[];
  /** The words whose written accent differs: { said: 'que', expected: 'qué' } (the "注意重音符号" note). */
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

/**
 * Words whose written accent never changes the sound (the diacritic accent of one-syllable words and the
 * question words), as accent-free forms: only these may differ by an accent and still be `accent`.
 */
export const ES_STRESS_NEUTRAL: readonly string[] = [
  'el', 'tu', 'mi', 'si', 'te', 'se', 'de', 'mas', 'aun', 'solo', 'que', 'quien', 'quienes', 'como', 'donde',
  'cuando', 'cuanto', 'cuanta', 'cuantos', 'cuantas', 'cual', 'cuales', 'adonde',
];

/** At most this many words of hers / the card's are lined up (a long take never stalls the screen). */
export const ES_MAX_WORDS = 200;

/** Single-word numbers (accent-free forms). */
const NUMBER_WORDS: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
  diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23,
  veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, mil: 1000,
};

const UNITS = [
  'cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece',
  'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós',
  'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve',
];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

const NOT_A_WORD = /[^\p{L}\p{N}]+/u;
/** Every combining mark but the tilde (U+0303): ñ stays ñ. */
const MARKS_BUT_TILDE = /(?!̃)\p{M}/gu;
const DIGITS = /^[0-9]{1,6}$/;
const TIME_IN_TEXT = /([0-9]{1,2}):([0-9]{2})/g;
const TIME_WORD = /^([0-9]{1,2})T([0-9]{2})$/;

/** The words of a line: letters and digits; every punctuation mark, ¿ ¡, quote and space separates. */
export function esWords(text: string): string[] {
  return (text ?? '').normalize('NFC').split(NOT_A_WORD).filter((w) => w.length > 0);
}

/** A word as compared: lower case (capitals never matter). */
export function esFold(word: string): string {
  return word.normalize('NFC').toLowerCase();
}

/** A word without its accents / diaeresis, ñ kept: está → esta, pingüino → pinguino, año → año. */
export function esBase(word: string): string {
  return esFold(word).normalize('NFD').replace(MARKS_BUT_TILDE, '').normalize('NFC');
}

/** A digits word's value, or a single number word's (accents ignored); null otherwise. */
export function esNumberValue(word: string): number | null {
  if (DIGITS.test(word)) return Number(word);
  const v = NUMBER_WORDS[esBase(word)];
  return v === undefined ? null : v;
}

/** `ok`, `accent` (a stress-neutral accent only) or null (another word). */
export function esWordMatch(said: string, expected: string): 'ok' | 'accent' | null {
  const s = esFold(said);
  const e = esFold(expected);
  if (s === e) return 'ok';
  if (DIGITS.test(said) !== DIGITS.test(expected)) {
    const a = esNumberValue(said);
    if (a !== null && a === esNumberValue(expected)) return 'ok';
  }
  const b = esBase(said);
  if (b === esBase(expected) && ES_STRESS_NEUTRAL.includes(b)) return 'accent';
  return null;
}

/** `un` (apocopated: un año, veintiún días), `uno` (counting), `una` (una hermana, doscientas personas). */
export type EsNumberForm = 'apoc' | 'masc' | 'fem';

function unitWord(n: number, form: EsNumberForm): string {
  if (n === 1) return form === 'apoc' ? 'un' : form === 'fem' ? 'una' : 'uno';
  if (n === 21) return form === 'apoc' ? 'veintiún' : form === 'fem' ? 'veintiuna' : 'veintiuno';
  return UNITS[n];
}

function below100(n: number, form: EsNumberForm): string[] {
  if (n < 30) return [unitWord(n, form)];
  const u = n % 10;
  const t = TENS[Math.floor(n / 10)];
  return u === 0 ? [t] : [t, 'y', unitWord(u, form)];
}

function below1000(n: number, form: EsNumberForm): string[] {
  if (n < 100) return below100(n, form);
  if (n === 100) return ['cien'];
  const h = Math.floor(n / 100);
  const r = n % 100;
  const hw = form === 'fem' && h >= 2 ? HUNDREDS[h].replace(/os$/, 'as') : HUNDREDS[h];
  return r === 0 ? [hw] : [hw, ...below100(r, form)];
}

/** A number 0–999 999 in Spanish words: 32 → treinta y dos, 250 → doscientos cincuenta, 2026 → dos mil veintiséis. */
export function esNumberWords(n: number, form: EsNumberForm = 'masc'): string[] {
  if (!Number.isInteger(n) || n < 0 || n > 999999) return [String(n)];
  if (n < 1000) return below1000(n, form);
  const th = Math.floor(n / 1000);
  const r = n % 1000;
  const thw = th === 1 ? [] : below1000(th, form === 'fem' ? 'fem' : 'apoc');
  return [...thw, 'mil', ...(r === 0 ? [] : below1000(r, form))];
}

function uniqueLists(lists: string[][]): string[][] {
  const seen = new Set<string>();
  return lists.filter((l) => {
    const k = l.join(' ');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** How a number written as digits may be said, in this order. */
export function esNumberReadings(n: number): string[][] {
  return uniqueLists((['apoc', 'masc', 'fem'] as const).map((f) => esNumberWords(n, f)));
}

/** How a time "h:mm" may be said (la una y media, las diez treinta, las tres menos cuarto …); [] when not a time. */
export function esTimeReadings(h: number, m: number): string[][] {
  if (h > 24 || m > 59) return [];
  const hour = esNumberWords(h, 'fem');
  const out: string[][] = [];
  if (m === 0) out.push(hour, [...hour, 'en', 'punto']);
  if (m === 15) out.push([...hour, 'y', 'cuarto']);
  if (m === 30) out.push([...hour, 'y', 'media']);
  if (m === 45) out.push([...esNumberWords((h % 12) + 1, 'fem'), 'menos', 'cuarto']);
  if (m > 0) {
    const min = esNumberWords(m, 'masc');
    out.push([...hour, 'y', ...min], [...hour, ...min]);
  }
  return uniqueLists(out);
}

/** The words of an answer to line up: times kept whole ("10:30" → one word to read out). */
function answerWords(text: string): string[] {
  return esWords((text ?? '').normalize('NFC').replace(TIME_IN_TEXT, '$1T$2'));
}

/**
 * Digits and times as the words they are said with — of the readings, the one that best fits [other]
 * (the other side's words, accent-free: hits minus misses), the first on a tie.
 */
export function esExpandNumbers(words: string[], other: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const pick = (readings: string[][]) => {
    let best = readings[0];
    let score = Number.NEGATIVE_INFINITY;
    for (const r of readings) {
      const hits = r.filter((w) => other.has(esBase(w))).length;
      const s = hits * 2 - r.length; // words in the other side count, words not in it count against
      if (s > score) {
        best = r;
        score = s;
      }
    }
    return best;
  };
  for (const w of words) {
    const t = TIME_WORD.exec(w);
    if (t) {
      const readings = esTimeReadings(Number(t[1]), Number(t[2]));
      if (readings.length > 0) out.push(...pick(readings));
      else out.push(...pick(esNumberReadings(Number(t[1]))), ...pick(esNumberReadings(Number(t[2]))));
    } else if (DIGITS.test(w)) {
      out.push(...pick(esNumberReadings(Number(w))));
    } else {
      out.push(w);
    }
  }
  return out;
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
  const expRaw = answerWords(expected).slice(0, ES_MAX_WORDS);
  const expRawBases = new Set(expRaw.map(esBase));
  const herRaw = answerWords(said).filter((w) => !(ES_FILLERS.includes(esFold(w)) && !expRawBases.has(esBase(w))));
  const her = esExpandNumbers(herRaw, expRawBases).slice(0, ES_MAX_WORDS);
  const exp = esExpandNumbers(expRaw, new Set(her.map(esBase))).slice(0, ES_MAX_WORDS);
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

/** Said it (every word, stress-neutral accents aside). */
export function esAnswerMatches(said: string, expected: string): boolean {
  const v = checkEsAnswer(said, expected).verdict;
  return v === 'right' || v === 'accent';
}
