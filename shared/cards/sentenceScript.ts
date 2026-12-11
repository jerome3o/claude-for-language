/**
 * Chinese sentences are written in Chinese characters — the ONE rule every generated example sentence passes
 * before it is stored (card sentence, sentence set, Tone ear, the cards Claude makes; docs/AUDIO.md "Stray
 * foreign words"). Dec 2026: a stored sentence read 她connais原谅你一次就不错了 — a French word inside the hanzi,
 * left out of the pinyin and read aloud by the voice.
 *
 * Allowed: Han characters, Chinese punctuation, digits (sparingly), and the real loan tokens Chinese writes in
 * Latin letters (`LOAN_TOKENS`: KTV, WiFi, T恤's T, …). Anything else with letters in it — Latin, accented Latin,
 * Cyrillic, Greek, kana, hangul … — is a stray foreign word. Letters that are part of the card's own word (卡拉OK)
 * are fine in its sentences.
 */

/**
 * Loan tokens written in Latin letters in everyday Chinese (matched whole; case-insensitive, except that a single
 * letter must be a capital). Single letters cover T恤, X光, B超, U盘, Q版, A股 …
 */
export const LOAN_TOKENS: readonly string[] = [
  'A', 'B', 'C', 'K', 'Q', 'T', 'U', 'X', 'A4', 'AA', 'AI', 'APP', 'AR', 'ATM', 'BBC', 'CD', 'CEO', 'CPU', 'DIY', 'DNA', 'DVD',
  'email', 'e-mail', 'GDP', 'GPS', 'ID', 'iPad', 'iPhone', 'IT', 'KTV', 'LED', 'MP3', 'MP4', 'NBA', 'OK', 'PK', 'PM2.5',
  'PPT', 'QQ', 'SIM', 'SUV', 'TV', 'USB', 'VIP', 'VR', 'WiFi', 'Wi-Fi', '3D', '4G', '5G',
];

const LOANS = new Set(LOAN_TOKENS.filter((t) => t.length > 1).map((t) => t.toLowerCase()));
/** A single letter is a loan only in capitals (T恤, X光); a lone "a" is a stray letter. */
const SINGLE = new Set(LOAN_TOKENS.filter((t) => t.length === 1));
const isLoan = (run: string) => (Array.from(run).length === 1 ? SINGLE.has(run) : LOANS.has(run.toLowerCase()));
const HAN = /\p{Script=Han}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{M}\p{N}]/u;
const LETTER = /[\p{L}\p{M}]/u;

/** Every run of non-Han letters / digits in a text ("MP3", "Wi-Fi", "connais"), in order, with digit-only runs left out. */
export function letterRuns(text: string): string[] {
  const out: string[] = [];
  const chars = Array.from(text ?? '');
  let run = '';
  const end = () => {
    const r = run.replace(/[.\-]+$/, '');
    if (r && Array.from(r).some((c) => LETTER.test(c))) out.push(r);
    run = '';
  };
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (!HAN.test(ch) && LETTER_OR_DIGIT.test(ch)) run += ch;
    else if ((ch === '-' || ch === '.') && run && chars[i + 1] !== undefined && !HAN.test(chars[i + 1]) && LETTER_OR_DIGIT.test(chars[i + 1])) run += ch;
    else end();
  }
  end();
  return out;
}

/** The stray foreign words of a Chinese sentence: letter runs that are no loan token and not in the card's own word. Pure. */
export function strayLetters(text: string | null | undefined, opts: { word?: string | null } = {}): string[] {
  const word = (opts.word ?? '').toLowerCase();
  return letterRuns(text ?? '').filter((r) => !isLoan(r) && !(word && word.includes(r.toLowerCase())));
}

/** Why this Chinese sentence can't be stored (a stray foreign word), or null. Pure. */
export function sentenceScriptProblem(text: string | null | undefined, opts: { word?: string | null } = {}): string | null {
  const stray = strayLetters(text, opts);
  if (!stray.length) return null;
  return `"${text}" has non-Chinese letters (${stray.map((s) => `"${s}"`).join(', ')}): write the whole sentence in Chinese characters — the voice reads the letters aloud and the pinyin leaves them out`;
}
