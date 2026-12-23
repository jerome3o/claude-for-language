/**
 * Half-width punctuation in Chinese text → full-width ("下雨了,她没带伞" → "下雨了，她没带伞"). A story writer sometimes
 * types ASCII commas; Chinese text, the word chips and the voice all expect the Chinese marks.
 *
 * One character for one character, so anything stored by position (word chips) still lines up. Only a mark that
 * touches Chinese changes: numbers (3,000 · 3.5 · 8:30), English words, links and ellipses stay as they are.
 */
const FULL: Record<string, string> = { ',': '，', '.': '。', '!': '！', '?': '？', ';': '；', ':': '：' };
const HAN = /\p{Script=Han}/u;
/** A closing quote / bracket or a Chinese mark: what is before it decides. */
const CLOSERS = /[”’"'」』）)》】]/;
const OPENERS = /[“‘"'「『（(《【]/;
const CHINESE_MARK = /[，。！？；：、…]/;
const WORDISH = /[A-Za-z0-9]/;

export function fullWidthPunctuation(text: string): string {
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const full = FULL[chars[i]];
    if (!full) continue;
    let b = i - 1;
    while (b >= 0 && CLOSERS.test(chars[b])) b--;
    let a = i + 1;
    while (a < chars.length && (OPENERS.test(chars[a]) || chars[a] === ' ')) a++;
    const before = chars[b] ?? '';
    const after = chars[a] ?? '';
    // "...": an ellipsis, not a full stop.
    if (chars[i] === '.' && (chars[i - 1] === '.' || chars[i + 1] === '.' || WORDISH.test(chars[i + 1] ?? ''))) continue;
    if (HAN.test(before) || CHINESE_MARK.test(before)) chars[i] = full;
    else if (HAN.test(after) && chars[i] !== '.' && !(WORDISH.test(before) && WORDISH.test(chars[i + 1] ?? ''))) chars[i] = full;
  }
  return chars.join('');
}

/** For text not stored anywhere yet: also drops the space an ASCII mark was followed by ("了, 她" → "了，她"). */
export function chinesePunctuation(text: string): string {
  return fullWidthPunctuation(text).replace(/([，。！？；：])[ \t]+(?=[\p{Script=Han}“‘「『（《])/gu, '$1');
}
