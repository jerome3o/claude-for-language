/**
 * 🌍 Name It — is a name good enough to be public? The model proposes (worker services/name-it/names.ts), this decides:
 * the right script for the language, one clean word, an article that exists, a reading that is one. A thing with a bad
 * name in any language gets one more try and is then left out of the game — junk is never published.
 */
import { NAME_IT_ARTICLES } from './languages';
import { sameName, splitArticle, strictKeys } from './match';
import { hasHangul, isKana, kanaToRomaji, romanizeHangul } from './romanize';
import type { NameItLang, NameItName, NameItNames } from './types';

/** What the model gives for one thing in one language. Everything is optional here: it is checked, not trusted. */
export interface RawName {
  word?: unknown;
  article?: unknown;
  /** ja: the whole word in kana. */
  kana?: unknown;
  /** es / de / fr. */
  plural?: unknown;
  accept?: unknown;
}

const JUNK = /^(n\/?a|none|null|undefined|unknown|unnamed|object|thing|\?+|-+|\.+)$/i;
const NOT_ONE_WORD = /[/\\|()[\]{}<>（）［］【】「」…_;,:!?=+*#@"“”„«»、。；，：！？]|\.\.|\p{Extended_Pictographic}/u;
const JAPANESE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々・A-Za-z0-9\s-]+$/u;
const HAS_JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const KOREAN = /^[가-힣A-Za-z0-9\s-]+$/;
const LATIN = /^[\p{Script=Latin}\p{M}'\s-]+$/u;
const HAS_HAN = /\p{Script=Han}/u;
const CHINESE = /^[\p{Script=Han}A-Za-z0-9]+$/u;
const ABBREVIATION = /^[A-Z0-9]{1,5}$/;
const MAX_LENGTH: Record<NameItLang, number> = { ja: 16, es: 34, de: 34, fr: 34, zh: 10, ko: 16 };
const MAX_ACCEPT = 12;

const clean = (x: unknown): string => (typeof x === 'string' ? x.normalize('NFC').replace(/[\u2018\u2019\u02bc`´]/g, "'").replace(/\s+/g, ' ').trim() : '');

/** Why this can't be a word of that language (null = it can). */
export function wordProblem(lang: NameItLang, word: string): string | null {
  if (!word || JUNK.test(word)) return 'is missing';
  if (NOT_ONE_WORD.test(word)) return 'must be ONE plain word or phrase: no slashes, brackets, commas, blanks or notes';
  if (Array.from(word).length > MAX_LENGTH[lang]) return 'is too long for the name of a thing';
  switch (lang) {
    case 'ja': return JAPANESE.test(word) && HAS_JAPANESE.test(word) ? null : 'must be written in Japanese (kanji / kana)';
    case 'ko': return KOREAN.test(word) && hasHangul(word) ? null : 'must be written in hangul';
    case 'zh': return CHINESE.test(word) && HAS_HAN.test(word) ? null : 'must be written in Chinese characters';
    default:
      if (!LATIN.test(word) || !/\p{L}{2}/u.test(word)) return 'must be a word in the Latin alphabet';
      return word.split(' ').length > 5 ? 'is a description, not a name' : null;
  }
}

/** "Taza" → "taza" (es / fr), "tasse" → "Tasse" (de). A word with capitals inside (DVD, T-Shirt) is left alone. */
function caseWord(lang: NameItLang, word: string): string {
  const first = word.charAt(0);
  const rest = word.slice(1);
  if (lang === 'de') return /\p{Lu}/u.test(word) ? word : first.toUpperCase() + rest;
  if ((lang === 'es' || lang === 'fr') && !/\p{Lu}/u.test(rest) && word.length > 1) return first.toLowerCase() + rest;
  return word;
}

/** The accepted others: each checked on its own, bad ones simply dropped. */
function cleanAccept(lang: NameItLang, word: string, extra: unknown[]): string[] {
  const seen = new Set(strictKeys(lang, word));
  const out: string[] = [];
  for (const raw of extra) {
    const text = lang === 'es' || lang === 'de' || lang === 'fr' ? splitArticle(lang, clean(raw)).rest : clean(raw);
    if (!text) continue;
    if (wordProblem(lang, text) && !((lang === 'ja' || lang === 'ko') && ABBREVIATION.test(text))) continue;
    const keys = strictKeys(lang, text);
    if (!keys.length || keys.every((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(text);
    if (out.length >= MAX_ACCEPT) break;
  }
  return out;
}

/** One language's name from what the model gave, or why not. (Chinese comes from the hunt itself: `chineseName`.) */
export function cleanName(lang: Exclude<NameItLang, 'zh'>, raw: RawName | null | undefined): { name: NameItName } | { problem: string } {
  const r = raw && typeof raw === 'object' ? raw : {};
  const accept = Array.isArray(r.accept) ? r.accept : [];
  let word = clean(r.word);
  let article = clean(r.article).toLowerCase();
  if (lang === 'es' || lang === 'de' || lang === 'fr') {
    const split = splitArticle(lang, word);
    if (split.article) {
      word = split.rest;
      if (!article) article = split.article;
    }
    word = caseWord(lang, word);
  }
  const bad = wordProblem(lang, word);
  if (bad) return { problem: `"${word}" ${bad}` };

  if (lang === 'ja') {
    const kana = isKana(word) ? word : clean(r.kana).replace(/\s/g, '');
    const romaji = kana && isKana(kana) ? kanaToRomaji(kana, true) : null;
    if (!romaji) return { problem: `"${word}" needs its whole reading in kana` };
    return { name: { word, ...(kana !== word ? { reading: kana } : {}), romaji, accept: cleanAccept('ja', word, accept) } };
  }
  if (lang === 'ko') return { name: { word, reading: romanizeHangul(word), accept: cleanAccept('ko', word, accept) } };

  if (lang === 'fr') {
    if (article === 'l' || article === 'l’') article = "l'";
    // le / la before a vowel is l' (a silent h too — that one the model has to know).
    if ((article === 'le' || article === 'la') && /^[aeiouâàéèêëîïôûùüœæ]/i.test(word)) article = "l'";
  }
  if (!NAME_IT_ARTICLES[lang]!.includes(article)) return { problem: `"${word}" needs its definite article (${NAME_IT_ARTICLES[lang]!.join(' / ')})` };
  return { name: { word, article, accept: cleanAccept(lang, word, [r.plural, ...accept]) } };
}

/**
 * An answer that is another thing's own name is never kept as an "also accepted" for this one: "Stuhl" is the chair's,
 * whatever the armchair's list says.
 */
export function settleAccepts(names: NameItNames[]): NameItNames[] {
  return names.map((mine, i) => {
    const out = {} as NameItNames;
    for (const lang of Object.keys(mine) as NameItLang[]) {
      const name = mine[lang];
      const others = names.filter((o, j) => j !== i && !sameName(lang, o[lang], name)).map((o) => o[lang]);
      const taken = new Set(others.flatMap((o) => [o.word, ...(o.reading && lang !== 'ko' ? [o.reading] : [])]).flatMap((w) => strictKeys(lang, w)));
      out[lang] = { ...name, accept: name.accept.filter((a) => !strictKeys(lang, a).some((k) => taken.has(k))) };
    }
    return out;
  });
}
