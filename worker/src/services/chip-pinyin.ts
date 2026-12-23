/**
 * The pinyin of a reader page's word chips (docs/READERS.md "Word chips"). The model that splits the page also writes
 * pinyin, and got 不太 "búfàitài", 还 "háishi", 便宜 "piányí" on pages whose own line had them right — so a chip never
 * keeps the model's pinyin when the page says otherwise:
 *
 *   1. the page's own pinyin line (checked when it was saved), lined up character by syllable;
 *   2. a part of the page that doesn't line up, or a page without pinyin: the model's, if every syllable is a possible
 *      reading of its character;
 *   3. else the dictionary's.
 */
import type { ReaderWord } from '@shared/reader/words';
import { alignPinyin, authoredFits, checkAuthoredPinyin, contextReadings, impossibleSlots, pinyinSlots, type PinyinReadingSources } from './pinyin-check';

const HAN = /\p{Script=Han}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const isUpper = (s: string) => !!s && s[0] !== s[0].toLowerCase();
const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

/** One character's syllable on the page. '' = folded into the one before (the 儿 of nǎr). */
interface Syllable {
  text: string;
  /** Capital although no sentence starts here: a name. */
  name: boolean;
}

const CLAUSE_BREAK = /[，。！？；：、,.!?;:…\n]+/u;

function lineUp(han: readonly string[], pinyin: string): Syllable[] | null {
  const words = alignPinyin(han, pinyin, authoredFits(han));
  if (!words) return null;
  const out: Syllable[] = han.map(() => ({ text: '', name: false }));
  for (const slot of pinyinSlots(han, words)) {
    const word = words[slot.word];
    const lead = pinyin.slice(0, word.start).trimEnd();
    const startsSentence = lead === '' || /[.!?:;"“”'‘’…]$/.test(lead);
    out[slot.han] = { text: slot.syllable + (slot.erhua ? 'r' : ''), name: isUpper(slot.syllable) && (slot.index > 0 || !startsSentence) };
  }
  return out;
}

/** The page's syllable for each of its Han characters; null where they can't be told. */
function pageSyllables(text: string, pinyin: string): Array<Syllable | null> {
  const hanOf = (s: string) => Array.from(s).filter((c) => HAN.test(c));
  const all = hanOf(text);
  if (!pinyin.trim() || !all.length) return all.map(() => null);
  const whole = /[A-Za-z0-9]/.test(text) ? null : lineUp(all, pinyin);
  if (whole) return whole;
  // One odd clause (a number, an English word, a missing syllable) doesn't cost the rest of the page.
  const clauses = text.split(CLAUSE_BREAK).filter((c) => LETTER_OR_DIGIT.test(c));
  const lines = pinyin.split(CLAUSE_BREAK).filter((c) => LETTER_OR_DIGIT.test(c));
  if (clauses.length !== lines.length) return all.map(() => null);
  return clauses.flatMap((clause, i) => {
    const han = hanOf(clause);
    const line = /[A-Za-z0-9]/.test(clause) || !han.length ? null : lineUp(han, lines[i]);
    return line ?? han.map(() => null);
  });
}

/** Syllables as one word: xī + ān → xī'ān. */
function join(syllables: readonly string[]): string {
  return syllables.reduce((word, s) => word + (word && /^[aāáǎàoōóǒòeēéěè]/i.test(s) ? "'" : '') + s, '');
}

/** The model's pinyin can be right: one possible syllable per character. */
async function possible(han: readonly string[], pinyin: string, sources: PinyinReadingSources): Promise<boolean> {
  const fits = authoredFits(han);
  const words = alignPinyin(han, pinyin, fits);
  if (!words) return false;
  const odd = pinyinSlots(han, words).filter((s) => !fits(s.han, s.syllable));
  return (await impossibleSlots(odd, sources)).length === 0;
}

export interface ChipPinyinFix {
  index: number;
  text: string;
  before: string;
  after: string;
}

/** The chips of one page (`words` joined = its Chinese) with their pinyin settled. Never throws; the input is not touched. */
export async function settleChipPinyin(
  words: readonly ReaderWord[],
  pagePinyin: string | null | undefined,
  sources: PinyinReadingSources = {},
): Promise<{ words: ReaderWord[]; fixes: ChipPinyinFix[] }> {
  const text = words.map((w) => w.text).join('');
  const line = pagePinyin?.trim() ? (await checkAuthoredPinyin(text, pagePinyin, sources).catch(() => null))?.pinyin ?? pagePinyin : '';
  const page = pageSyllables(text, line);
  const context = contextReadings(Array.from(text).filter((c) => HAN.test(c)));
  const out: ReaderWord[] = [];
  let at = 0;
  for (const w of words) {
    const chars = Array.from(w.text);
    const han = chars.filter((c) => HAN.test(c));
    const from = at;
    at += han.length;
    if (!han.length) {
      out.push({ ...w });
      continue;
    }
    const own = page.slice(from, at);
    let pinyin: string | null = null;
    if (own.every((s) => s !== null) && own[0]!.text) {
      let h = 0;
      const pieces = chars.filter((c) => LETTER_OR_DIGIT.test(c)).map((c) => (HAN.test(c) ? lowerFirst(own[h++]!.text) : c)).filter(Boolean);
      // A capital belongs to a name, not to the word a sentence happens to start with.
      const name = own.some((s) => s!.name) || (isUpper(w.pinyin) && isUpper(w.gloss));
      const word = join(pieces);
      pinyin = name ? word[0].toUpperCase() + word.slice(1) : word;
    } else if (han.length !== chars.filter((c) => LETTER_OR_DIGIT.test(c)).length) {
      pinyin = w.pinyin; // T恤, 3个: nothing here can judge it
    } else if (w.pinyin.trim() && (await possible(han, w.pinyin, sources).catch(() => false))) {
      pinyin = w.pinyin;
    } else if (w.pinyin.trim() || w.gloss.trim()) {
      const known = han.length > 1 && sources.wordPinyin ? (await sources.wordPinyin([w.text]).catch(() => ({}) as Record<string, string>))[w.text] : undefined;
      pinyin = known?.replace(/\s+/g, '') || (context ? join(context.slice(from, at)) : '');
    }
    out.push({ ...w, pinyin: pinyin ?? '' });
  }
  const fixes = out.flatMap((w, index) => (w.pinyin !== words[index].pinyin ? [{ index, text: w.text, before: words[index].pinyin, after: w.pinyin }] : []));
  return { words: out, fixes };
}
