/**
 * A pinyin line never shows hanzi. Jerome's "A better way to say it" read "xiān nǐ xūyào煸fàn": a rare character's
 * syllable missing and the character itself glued into the line (a pinyin source that doesn't know a character hands it
 * back as is). Every automatic sentence line goes through this last: each Chinese character left in it becomes its
 * reading (`readingOf` — the worker: CC-CEDICT, `CHAR_DICT`) or, with none, is left out — never shown as hanzi.
 * Worker `appPinyin` / `appPinyinFull`, web `devicePinyinLine`; Lab `PinyinLine.withoutHanzi`, parity-tested
 * (parity/fixtures/restore-word.ts).
 */

const HAN = /\p{Script=Han}/u;
const HAN_ALL = /\p{Script=Han}/gu;

/** Does a pinyin line still hold a Chinese character? */
export function pinyinHasHanzi(line: string): boolean {
  return HAN.test(line ?? '');
}

/** The Chinese characters left in a pinyin line, each once, in order. */
export function hanziInPinyin(line: string): string[] {
  return [...new Set((line ?? '').match(HAN_ALL) ?? [])];
}

/**
 * Each Chinese character in `line` replaced by its reading (a word of its own: "xūyào煸fàn" → "xūyào biān fàn"), or
 * left out when there is none ("xūyào fàn"); spaces collapsed, none before punctuation. A line without hanzi comes
 * back as is.
 */
export function pinyinWithoutHanzi(line: string, readingOf?: (ch: string) => string | null | undefined): string {
  if (!line || !HAN.test(line)) return line ?? '';
  return line
    .replace(HAN_ALL, (ch) => {
      const r = (readingOf?.(ch) ?? '').trim();
      return r && !HAN.test(r) ? ` ${r} ` : ' ';
    })
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:，。！？、；：])/g, '$1')
    .trim();
}
