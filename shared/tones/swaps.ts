/**
 * "Which tones?" distractors (docs/TONES.md): the same syllables with other tones, written as tone-marked pinyin.
 * Lab: core/…/tones/ToneEar.kt (parity-tested).
 */
import { joinWordSyllables } from '../pinyin/wordSyllables';
import { pinyinSyllables } from '../pinyin/toneChange';
import { toneNumbersToMarks } from '../import/pinyin';
import { toneWord } from './mates';

/**
 * The tones a learner most often hears instead of each tone, most likely first (1st ↔ 4th both start high, 2nd ↔ 3rd
 * both rise, a neutral is heard as a full tone).
 */
export const TONE_CONFUSABLE: Record<number, readonly number[]> = {
  1: [4, 2, 3],
  2: [3, 1, 4],
  3: [2, 4, 1],
  4: [1, 3, 2],
  5: [1, 4, 3],
};

/** One syllable with a tone mark ("hao", 3 → "hǎo"; tone 5 = no mark). */
export function markTone(syllable: string, tone: number): string {
  if (tone < 1 || tone > 4) return syllable;
  return toneNumbersToMarks(`${syllable}${tone}`);
}

/** How many syllables each space-separated word of `pinyin` has ("shí jiān" → [1, 1]; "shíjiān" → [2]). */
function wordSizes(pinyin: string): number[] {
  return pinyin
    .normalize('NFC')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .map((w) => pinyinSyllables(w)?.length ?? 0)
    .filter((n) => n > 0);
}

/**
 * Syllables + tones as pinyin, grouped into words like `like` ("shí jiān" stays two words, "shíjiān" one), lower
 * case, an apostrophe before a/o/e inside a word (Xī'ān).
 */
export function tonePinyin(syllables: readonly string[], tones: readonly number[], like = ''): string {
  const marked = syllables.map((s, i) => markTone(s, tones[i] ?? 5));
  let sizes = wordSizes(like);
  if (sizes.reduce((a, b) => a + b, 0) !== marked.length) sizes = [marked.length];
  const words: string[] = [];
  let at = 0;
  for (const n of sizes) {
    words.push(joinWordSyllables(marked.slice(at, at + n)));
    at += n;
  }
  return words.join(' ');
}

/** A word's pinyin written the way Which tones? writes its choices (lower case, tones as marks), or '' if it isn't pinyin. */
export function toneLine(pinyin: string): string {
  const w = toneWord(pinyin);
  return w ? tonePinyin(w.syllables, w.tones, pinyin) : '';
}

/** The tones a syllable at position `i` (of `n`) may be swapped to, most plausible first. */
function swapsFor(tone: number, i: number): number[] {
  const alts = [...(TONE_CONFUSABLE[tone] ?? TONE_CONFUSABLE[1])];
  // A later syllable may also lose its tone (dōngxī → dōngxi); a first one never does.
  if (i > 0 && tone !== 5) alts.push(5);
  return alts;
}

/**
 * Up to `count` "Which tones?" distractors for any word: the same syllables with other tones, as valid tone-marked
 * pinyin (`tonePinyin`, grouped like the original). Plausible first — each syllable's most-confused tone, then the
 * next — and one syllable changed at a time (a 2-syllable word gets one-syllable changes: shíjiān → shíjiàn ·
 * shǐjiān · shíjián). They needn't be real words. [] when the pinyin isn't tone-marked pinyin.
 */
export function toneSwaps(pinyin: string, count = 3): string[] {
  const w = toneWord(pinyin);
  if (!w) return [];
  const original = tonePinyin(w.syllables, w.tones, pinyin);
  const out: string[] = [];
  const options = w.tones.map((t, i) => swapsFor(t, i));
  const deepest = Math.max(...options.map((o) => o.length));
  for (let rank = 0; rank < deepest && out.length < count; rank++) {
    for (let i = w.tones.length - 1; i >= 0 && out.length < count; i--) {
      const alt = options[i][rank];
      if (alt === undefined) continue;
      const tones = w.tones.map((t, j) => (j === i ? alt : t));
      const line = tonePinyin(w.syllables, tones, pinyin);
      if (line !== original && !out.includes(line)) out.push(line);
    }
  }
  return out;
}
