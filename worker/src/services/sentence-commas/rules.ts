/**
 * Putting the clause commas back (docs/AUDIO.md "Putting the commas back") — the pure rules.
 *
 * Until Dec 2026 the sentence prompts asked for "one clause / no comma", so many stored example sentences
 * run two clauses together (没有咖啡了他只好喝茶) and the voice pauses in the wrong place. The repair job
 * (./job.ts) looks at each stored sentence through these functions:
 *
 * - `classifySentence`: is it worth asking? A sentence that already has a clause mark (，、；：or a second
 *   sentence) never is. A TWIN — the same sentence with a comma elsewhere in the note (the card sentence and a set
 *   row saying the same words) — is fixed from it with no model call. Otherwise the deterministic pre-filter:
 *   at least MIN_HAN characters and a clause-join signal (了 / 吧 … before a pronoun, a linking word like
 *   所以 / 但是 / 然后 inside the sentence, an opener like 如果 / 虽然 / 因为, a time clause before a pronoun).
 * - `checkCommaFix`: the HARD check on what Claude (or a twin) proposes — with the punctuation taken out the
 *   characters are IDENTICAL, same order; only ， is inserted (between two characters, never next to another
 *   mark, at most MAX_COMMAS), plus at most one 。 / ？ / ！ at the end of a sentence that had none. Anything
 *   else is refused and the sentence keeps its text.
 * - `punctuatePinyin`: the stored pinyin gets the matching comma, placed by lining the pinyin up with the
 *   characters (`alignWordSyllables`) — no pinyin is ever regenerated. A comma that would land inside a pinyin
 *   word refuses the fix (the clause boundary is a word boundary).
 * - `fakeCommaFix`: the E2E stand-in's answer (a comma at the first signal that has a place).
 *
 * Stray foreign words (docs/AUDIO.md "Stray foreign words"): a sentence with non-Chinese letters in it
 * (她connais原谅你一次就不错了, `strayLetters`) is its own class, checked first — commas can't fix it. Claude
 * removes the word or puts the obvious Chinese in its place; `checkLettersFix` accepts only a sentence with no
 * stray letters left that keeps every character of the original in order (≤ 4 added per stray word) and the card's
 * word; the pinyin is then rebuilt by the app (job.ts). `fakeLettersFix` = the E2E stand-in (the word removed).
 */
import { alignWordSyllables, hanChars } from '@shared/pinyin/wordSyllables';
import { cardTextProblems } from '@shared/cards/standard';
import { sentenceScriptProblem, strayLetters } from '@shared/cards/sentenceScript';

/** A sentence shorter than this (in Han characters) is never sent to Claude. */
export const MIN_HAN = 8;
/** A twin fix needs at least this many Han characters. */
export const MIN_TWIN_HAN = 4;
/** At most this many commas may be inserted into one sentence. */
export const MAX_COMMAS = 3;

const PRONOUNS = ['我们', '你们', '他们', '她们', '它们', '咱们', '大家', '我', '你', '他', '她', '它', '您'];
const PRONOUN = `(?:${PRONOUNS.join('|')})`;
/** Linking words that start a second clause when they come inside the sentence. */
const CONJUNCTIONS = ['所以', '但是', '可是', '不过', '然后', '而且', '因此', '否则', '于是', '要不然'];
/** Words that open a fronted clause (如果…就, 虽然…但是, 因为…所以 …). */
const OPENERS = ['如果', '要是', '假如', '虽然', '尽管', '因为', '既然', '即使', '就算', '不管', '无论', '只要', '除非', '为了'];
const TIME_WORDS = ['的时候', '以后', '之后', '以前', '之前'];
const PARTICLES = '吧啊呀呢嘛';

/** The marks that may end a sentence (the one Claude may add is one of 。？！). */
export const FINAL_MARKS = '。？！';
const FINAL_RUN = /[。？！.?!…～~]+$/u;
/** A body (the sentence without its final marks) with any of these already has its pauses, or is two sentences. */
const CLAUSE_MARK = /[，,、；;：:。.？?！!]/u;
/** Never next to an inserted comma. */
const NO_NEIGHBOUR = /[\s，,、；;：:。.？?！!…～~]/u;
const OPENING = /[“「『（《(‘"']/u;
const CLOSING = /[”」』）》)’"']/u;
const PINYIN_LETTER = /[a-zA-ZüÜvVāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛ'’-]/u;

export type CommaSignal = 'le_pronoun' | 'particle_pronoun' | 'conjunction' | 'opener' | 'time_clause';
export const COMMA_SIGNALS: readonly CommaSignal[] = ['le_pronoun', 'particle_pronoun', 'conjunction', 'opener', 'time_clause'];

export interface SignalHit {
  signal: CommaSignal;
  /** The code-point index a comma would go before (−1 = no one place, e.g. an opener). */
  at: number;
}

const cps = (s: string) => Array.from(s);
const cpIndex = (s: string, utf16: number) => Array.from(s.slice(0, utf16)).length;

/** The sentence without surrounding space and its final marks. */
export function sentenceBody(text: string): string {
  return text.trim().replace(FINAL_RUN, '');
}

/** How many Han characters a text has. */
export function hanCount(text: string): number {
  return hanChars(text).length;
}

/** The text with every punctuation mark, symbol and space taken out. */
export function withoutMarks(text: string): string {
  return text.replace(/[\p{P}\p{S}\s]/gu, '');
}

/** The clause-join signals in a sentence's body, in order. Pure. */
export function commaSignals(text: string): SignalHit[] {
  const body = sentenceBody(text);
  const hits: SignalHit[] = [];
  const len = cps(body).length;
  const push = (signal: CommaSignal, at: number) => {
    if (at === -1 || (at > 0 && at < len)) hits.push({ signal, at });
  };
  for (const m of body.matchAll(new RegExp(`了(?=${PRONOUN})`, 'gu'))) {
    const i = cpIndex(body, m.index!);
    if (i >= 2) push('le_pronoun', i + 1);
  }
  for (const m of body.matchAll(new RegExp(`[${PARTICLES}](?=${PRONOUN})`, 'gu'))) {
    const i = cpIndex(body, m.index!);
    if (i >= 1) push('particle_pronoun', i + 1);
  }
  for (const word of CONJUNCTIONS) {
    for (let from = 0; ; ) {
      const k = body.indexOf(word, from);
      if (k < 0) break;
      from = k + word.length;
      const i = cpIndex(body, k);
      // 之所以 is not a second clause; 要不然 has its own entry.
      if (i < 2 || (word === '所以' && body[k - 1] === '之')) continue;
      push('conjunction', i);
    }
  }
  for (const word of OPENERS) {
    const k = body.indexOf(word);
    if (k >= 0 && hanCount(body.slice(k + word.length)) >= 4) push('opener', -1);
  }
  for (const m of body.matchAll(new RegExp(`(?:${TIME_WORDS.join('|')})(?=${PRONOUN})`, 'gu'))) {
    const i = cpIndex(body, m.index!);
    if (i >= 1) push('time_clause', i + cps(m[0]).length);
  }
  return hits.sort((a, b) => (a.at === -1 ? 1 : b.at === -1 ? -1 : a.at - b.at));
}

export type CommaClass =
  | { kind: 'letters'; stray: string[] }
  | { kind: 'twin'; twin: string; fix: AppliedCommaFix }
  | { kind: 'model'; signals: CommaSignal[] }
  | null;

/**
 * Should this stored sentence be looked at, and how? A stray foreign word first (`word` = the card's word, whose
 * own letters are fine). `twins` = the note's other sentences (card sentence / set rows) — one saying the same
 * words WITH its comma fixes this one directly. Pure.
 */
export function classifySentence(text: string | null | undefined, twins: readonly string[] = [], word?: string | null): CommaClass {
  const t = (text ?? '').trim();
  if (!t) return null;
  const stray = strayLetters(t, { word });
  if (stray.length) return { kind: 'letters', stray };
  const body = sentenceBody(t);
  if (CLAUSE_MARK.test(body)) return null;
  const n = hanCount(body);
  if (n >= MIN_TWIN_HAN) {
    const twin = twinFix(t, twins);
    if (twin) return { kind: 'twin', twin: twin.twin, fix: twin.fix };
  }
  if (n < MIN_HAN) return null;
  const signals = [...new Set(commaSignals(t).map((h) => h.signal))];
  return signals.length ? { kind: 'model', signals } : null;
}

export interface AppliedCommaFix {
  /** The new text (the proposal, trimmed). */
  text: string;
  /** Code-point indexes in the ORIGINAL (trimmed) text that a comma now comes before. */
  commaAt: number[];
  /** The final mark added, if any. */
  final: string | null;
}

export type CommaFixCheck = { ok: true; changed: false } | ({ ok: true; changed: true } & AppliedCommaFix) | { ok: false; reason: string };

/**
 * The HARD check (pure): `proposed` may differ from `original` only by inserted ， (≤ MAX_COMMAS, each between
 * two characters and next to no other mark) and one 。/？/！ at the end when the original had no final mark.
 * The same characters in the same order, nothing removed or replaced. Adding only a final mark = unchanged.
 */
export function checkCommaFix(original: string, proposed: string): CommaFixCheck {
  const o = cps(original.trim());
  const p = cps(proposed.trim());
  const commaAt: number[] = [];
  let final: string | null = null;
  let i = 0;
  for (let j = 0; j < p.length; j++) {
    const ch = p[j];
    if (i < o.length && o[i] === ch) {
      i++;
      continue;
    }
    if (ch === '，') {
      commaAt.push(i);
      continue;
    }
    if (i === o.length && j === p.length - 1 && FINAL_MARKS.includes(ch)) {
      final = ch;
      continue;
    }
    return { ok: false, reason: i < o.length ? `changes the text at “${o[i]}”` : 'adds text at the end' };
  }
  if (i < o.length) return { ok: false, reason: 'leaves characters out' };
  if (final && FINAL_RUN.test(o.join(''))) return { ok: false, reason: 'adds a second final mark' };
  if (!commaAt.length) return { ok: true, changed: false };
  if (commaAt.length > MAX_COMMAS) return { ok: false, reason: `adds more than ${MAX_COMMAS} commas` };
  if (new Set(commaAt).size !== commaAt.length) return { ok: false, reason: 'puts two commas together' };
  for (const at of commaAt) {
    const prev = o[at - 1];
    const next = o[at];
    if (at === 0 || at >= o.length || prev === undefined || next === undefined) return { ok: false, reason: 'puts a comma at the start or end' };
    if (NO_NEIGHBOUR.test(prev) || NO_NEIGHBOUR.test(next)) return { ok: false, reason: 'puts a comma next to another mark' };
    if (OPENING.test(prev) || CLOSING.test(next)) return { ok: false, reason: 'puts a comma inside quotes or brackets' };
  }
  return { ok: true, changed: true, text: p.join(''), commaAt: [...commaAt].sort((a, b) => a - b), final };
}

/** The first twin saying the same words with a comma that passes `checkCommaFix`, or null. Pure. */
export function twinFix(original: string, twins: readonly string[]): { twin: string; fix: AppliedCommaFix } | null {
  const key = withoutMarks(original);
  if (!key) return null;
  for (const twin of twins) {
    if (!twin || !twin.includes('，') || withoutMarks(twin) !== key) continue;
    const r = checkCommaFix(original, twin);
    if (r.ok && r.changed) return { twin: twin.trim(), fix: { text: r.text, commaAt: r.commaAt, final: r.final } };
  }
  return null;
}

const PINYIN_FINAL: Record<string, string> = { '。': '.', '？': '?', '！': '!' };

export type PinyinCommaResult =
  /** The pinyin with its matching commas (may equal the input when it already had them). */
  | { pinyin: string }
  /** No pinyin stored, or it can't be lined up with the characters (tone numbers, digits …): left as it is. */
  | { kept: 'no_pinyin' | 'not_aligned' }
  /** The comma would split a pinyin word: the whole fix is refused. */
  | { reject: string };

/**
 * The stored pinyin with the commas of `fix` (and its final mark) — placed after the syllable of the character
 * before each comma, found by lining the pinyin up with the original's characters. Pure; never re-writes words.
 */
export function punctuatePinyin(original: string, pinyin: string | null | undefined, fix: Pick<AppliedCommaFix, 'commaAt' | 'final'>): PinyinCommaResult {
  if (!pinyin || !pinyin.trim()) return { kept: 'no_pinyin' };
  const o = cps(original.trim());
  const chars = hanChars(o.join(''));
  const aligned = alignWordSyllables(chars, pinyin);
  if (!aligned) return { kept: 'not_aligned' };
  let p = pinyin.normalize('NFC');
  const positions: number[] = [];
  for (const at of fix.commaAt) {
    const k = hanCount(o.slice(0, at).join(''));
    if (k === 0 || k >= chars.length) return { kept: 'not_aligned' };
    const pos = aligned.spans[k - 1][1];
    const next = p[pos];
    if (next !== undefined && PINYIN_LETTER.test(next)) return { reject: 'the comma would split a pinyin word' };
    let q = pos;
    while (q < p.length && /\s/.test(p[q])) q++;
    if (q < p.length && /[,，;；.。!！?？:：]/.test(p[q])) continue; // the pinyin already has its pause there
    positions.push(pos);
  }
  for (const pos of positions.sort((a, b) => b - a)) {
    const after = p.slice(pos);
    p = `${p.slice(0, pos)},${after && !/^\s/.test(after) ? ' ' : ''}${after}`;
  }
  if (fix.final && !/[.?!。？！…]["'”’)）]*\s*$/u.test(p)) p = `${p.trimEnd()}${PINYIN_FINAL[fix.final] ?? '.'}`;
  return { pinyin: p };
}

/**
 * The E2E stand-in's answer for one sentence: a comma at the first signal that has a place (and 。 when the
 * sentence had no final mark), else the sentence unchanged. Deterministic.
 */
export function fakeCommaFix(text: string): string {
  const t = text.trim();
  const hit = commaSignals(t).find((h) => h.at > 0);
  if (!hit) return t;
  const chars = cps(t);
  const out = [...chars.slice(0, hit.at), '，', ...chars.slice(hit.at)].join('');
  return FINAL_RUN.test(out) ? out : `${out}。`;
}

/** At most this many Chinese characters may be added in place of each stray foreign word. */
export const MAX_ADDED_PER_STRAY = 4;

/**
 * The check on a sentence rewritten without its stray foreign word (pure): Chinese characters only now, the card
 * standard's HARD rules, the card's word still in it (when it was), and every Han character of the original kept
 * in order with at most MAX_ADDED_PER_STRAY added per stray word (the obvious Chinese for it).
 */
export function checkLettersFix(original: string, proposed: string | null | undefined, word?: string | null): { ok: true; text: string } | { ok: false; reason: string } {
  const p = (proposed ?? '').trim();
  const o = original.trim();
  if (!p || p === o) return { ok: false, reason: 'no rewrite' };
  const script = sentenceScriptProblem(p, { word });
  if (script) return { ok: false, reason: 'still has non-Chinese letters' };
  if (cardTextProblems({ sentence_clue: p }).length) return { ok: false, reason: 'breaks the card standard' };
  const w = withoutMarks(word ?? '');
  if (w && withoutMarks(o).includes(w) && !withoutMarks(p).includes(w)) return { ok: false, reason: 'lost the card\'s word' };
  const before = hanChars(o);
  const after = hanChars(p);
  let i = 0;
  for (const ch of after) if (i < before.length && before[i] === ch) i++;
  if (i < before.length) return { ok: false, reason: 'changes the Chinese around the foreign word' };
  const stray = Math.max(1, strayLetters(o, { word }).length);
  if (after.length - before.length > MAX_ADDED_PER_STRAY * stray) return { ok: false, reason: 'adds too much' };
  return { ok: true, text: p };
}

/** The E2E stand-in's rewrite: the stray foreign words taken out (and any space around them). Deterministic. */
export function fakeLettersFix(text: string, word?: string | null): string {
  let out = text.trim();
  for (const run of strayLetters(out, { word })) out = out.replace(run, '');
  return out.replace(/\s+/g, '');
}
