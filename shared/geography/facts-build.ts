/**
 * 🗺️ China map facts — the build's pure helpers (scripts/build-china-facts.ts; tested in geography-facts.test.ts).
 */
import { isPinyinSyllable } from '../pinyin/toneChange';

/** Ids: `<region>.<topic>`, numbered from the second of a topic (`sichuan.food`, `sichuan.food2`). */
export function factIds(region: string, topics: string[]): string[] {
  const seen = new Map<string, number>();
  return topics.map((t) => {
    const n = (seen.get(t) ?? 0) + 1;
    seen.set(t, n);
    return `${region}.${t}${n > 1 ? n : ''}`;
  });
}

/** Capitalises the words of `line` that are proper nouns (`proper`: lower-case joined pinyin → its written form). */
export function factPinyinCapitalised(line: string, proper: ReadonlyMap<string, string>): string {
  return line.split(' ').map((token) => {
    const m = /^([^\p{L}]*)([\p{L}\p{M}'’]+)([^\p{L}]*)$/u.exec(token);
    if (!m) return token;
    const hit = proper.get(m[2].toLowerCase());
    if (!hit) return token;
    return m[1] + hit + m[3];
  }).join(' ');
}


const DIGIT_SYLLABLE = '(?:líng|yī|èr|sān|sì|wǔ|liù|qī|bā|jiǔ)';
const YEAR = new RegExp(`(${DIGIT_SYLLABLE}{4})nián`, 'giu');

const TONED = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/gi;
const VOWEL_START = /^[aāáǎàoōóǒòeēéěè]/i;

/** One syllable: a valid toneless syllable carrying at most one tone mark (and "r" only alone). */
function oneSyllable(s: string): boolean {
  return s.length > 0 && s.toLowerCase() !== 'r' && (s.match(TONED)?.length ?? 0) <= 1 && isPinyinSyllable(s);
}

/** Every way to cut a word into syllables (small words only). */
function cuts(word: string, from = 0, acc: string[] = [], out: string[][] = []): string[][] {
  if (out.length > 64) return out;
  if (from === word.length) {
    out.push([...acc]);
    return out;
  }
  for (let end = Math.min(word.length, from + 6); end > from; end--) {
    const piece = word.slice(from, end);
    if (oneSyllable(piece)) cuts(word, end, [...acc, piece], out);
  }
  return out;
}

/**
 * The word's syllables written the card standard's way: an apostrophe before a syllable that starts with a / o / e
 * inside a word — only where the word can't be read without one (Xī'ān, Hā'ěrbīn, Yán'ān; Húnán, Jǐnán, xīnán stay as
 * they are: a reading with no vowel-initial syllable wins).
 */
export function factWordApostrophes(word: string): string {
  const all = cuts(word.normalize('NFC'));
  if (all.length === 0) return word;
  const plain = all.find((c) => c.slice(1).every((s) => !VOWEL_START.test(s)));
  if (plain) return word;
  const best = all.sort((a, b) => a.length - b.length)[0];
  return best.map((s, i) => (i > 0 && VOWEL_START.test(s) ? `'${s}` : s)).join('');
}

/**
 * The card standard's finishing touches on an automatic line: the apostrophes ([factWordApostrophes]) and a year read
 * digit by digit kept apart from 年 (yījiǔjiǔqī nián).
 */
export function factPinyinTidied(line: string): string {
  const withYears = line.replace(YEAR, (_m, digits: string) => `${digits} nián`);
  return withYears.split(' ').map((token) => {
    const m = /^([^\p{L}]*)([\p{L}\p{M}]+)([^\p{L}]*)$/u.exec(token);
    if (!m) return token;
    return m[1] + factWordApostrophes(m[2]) + m[3];
  }).join(' ');
}

/**
 * A line whose `names` (汉字 → its pinyin as written) are put in by hand and the rest read automatically by `auto`
 * (longest name first at each point) — so "昆曲起源于苏州的昆山" keeps its proper nouns whole and capitalised, and a word the
 * automatic reading gets wrong (古都 gǔdū) is right.
 */
export function factPinyinWithNames(zh: string, names: ReadonlyMap<string, string>, auto: (text: string) => string): string {
  const keys = [...names.keys()].sort((a, b) => b.length - a.length);
  const parts: string[] = [];
  let rest = '';
  const flush = () => {
    if (!rest) return;
    // Punctuation at the start belongs to the word before it.
    const lead = /^[，。、？！；：]+/u.exec(rest)?.[0] ?? '';
    if (lead && parts.length) parts[parts.length - 1] += lead.replace(/[，、]/gu, ',').replace(/。/gu, '.');
    const body = rest.slice(lead.length);
    if (body) {
      const line = auto(body).replace(/[.。]$/, '') + (body.endsWith('。') ? '.' : '');
      // A stretch in the middle isn't a sentence: no capital.
      const first = line.split(' ')[0];
      parts.push(parts.length === 0 || first.length === 0 ? line : line.charAt(0).toLowerCase() + line.slice(1));
    }
    rest = '';
  };
  for (let i = 0; i < zh.length;) {
    const name = keys.find((k) => zh.startsWith(k, i));
    if (name) {
      flush();
      parts.push(names.get(name)!);
      i += name.length;
    } else {
      rest += zh[i];
      i++;
    }
  }
  flush();
  const line = parts.join(' ').replace(/([《]) /g, '$1').replace(/ ([》,.])/g, '$1').replace(/[《》]/g, '').trim();
  return line.charAt(0).toUpperCase() + line.slice(1);
}
