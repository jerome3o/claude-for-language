/** 🌍 Name It — the six languages: what the buttons say, what the browser needs, which articles exist. */
import { NAME_IT_LANGS, type NameItLang, type NameItName } from './types';

export interface NameItLangInfo {
  id: NameItLang;
  /** Its own name, on the button. */
  own: string;
  en: string;
  flag: string;
  /** BCP 47, for `lang=` and the browser's voices. */
  tag: string;
  placeholder: string;
  /** What may be typed, said once under the box. */
  how: string;
}

export const NAME_IT_LANGUAGES: Readonly<Record<NameItLang, NameItLangInfo>> = {
  ja: { id: 'ja', own: '日本語', en: 'Japanese', flag: '🇯🇵', tag: 'ja-JP', placeholder: 'What can you see?', how: 'Kanji, kana or romaji' },
  es: { id: 'es', own: 'Español', en: 'Spanish', flag: '🇪🇸', tag: 'es-ES', placeholder: 'What can you see?', how: 'Accents and el / la are optional' },
  de: { id: 'de', own: 'Deutsch', en: 'German', flag: '🇩🇪', tag: 'de-DE', placeholder: 'What can you see?', how: 'Umlauts and der / die / das are optional' },
  fr: { id: 'fr', own: 'Français', en: 'French', flag: '🇫🇷', tag: 'fr-FR', placeholder: 'What can you see?', how: 'Accents and le / la are optional' },
  zh: { id: 'zh', own: '中文', en: 'Chinese', flag: '🇨🇳', tag: 'zh-CN', placeholder: 'What can you see?', how: 'Characters or pinyin (tones optional)' },
  ko: { id: 'ko', own: '한국어', en: 'Korean', flag: '🇰🇷', tag: 'ko-KR', placeholder: 'What can you see?', how: '한글 or romanised' },
};

export function isNameItLang(x: unknown): x is NameItLang {
  return typeof x === 'string' && (NAME_IT_LANGS as readonly string[]).includes(x);
}

/** The articles a name may carry, per language (none = the language has none). */
export const NAME_IT_ARTICLES: Readonly<Partial<Record<NameItLang, readonly string[]>>> = {
  es: ['el', 'la', 'los', 'las'],
  de: ['der', 'die', 'das'],
  fr: ['le', 'la', "l'", 'les'],
};

/** "die Tasse", "l'assiette", "椅子". */
export function withArticle(name: Pick<NameItName, 'word' | 'article'>): string {
  if (!name.article) return name.word;
  return name.article.endsWith("'") ? `${name.article}${name.word}` : `${name.article} ${name.word}`;
}

/** The small line under the word: "いす · isu", "yǐzi", "uija"; null when the word is all there is. */
export function readingLine(name: NameItName): string | null {
  const parts = [name.reading && name.reading !== name.word ? name.reading : null, name.romaji].filter((x): x is string => !!x);
  return parts.length ? parts.join(' · ') : null;
}

/** The languages, the one played last first. */
export function languageOrder(last: NameItLang | null): NameItLang[] {
  return last ? [last, ...NAME_IT_LANGS.filter((l) => l !== last)] : [...NAME_IT_LANGS];
}
