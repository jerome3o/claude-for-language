/**
 * 🌍 Name It — is this the name of something in the picture? Pure, on the player's device, for all six languages.
 *
 * What is forgiven is what learners get wrong, not what makes it another word: capitals, accents (ano for año, Kuche or
 * Kueche for Küche, strasse for Straße), a missing or wrong article, a plural, a small slip in a longer word; Japanese in
 * kanji, kana or romaji (si / shi, long vowels); Korean in hangul or romanised; Chinese in simplified or traditional
 * characters or pinyin with or without tones. The right spelling is always shown after a find.
 *
 * A typed word is compared tier by tier, strictest first, and the first tier where it names ANYTHING decides — so a word
 * that is one thing's own name is never taken for another thing (found already → "already"). Within a tier a thing's own
 * name beats an accepted alternative. The two guessing tiers (a slip, a loose romanisation) must point at one thing only.
 */
import { hasHanzi, normalizeHanziAnswer, pinyinKey } from '../picture-hunt/match';
import { hasHangul, isKana, kanaToRomaji, koreanLooseKey, romajiKey, romanizeHangul, toHiragana } from './romanize';
import type { NameItLang, NameItName, NameItObject } from './types';

export type NameItMatch =
  | {
      kind: 'found';
      /** The things found: one, or every thing with that same name. */
      ids: string[];
      /** 'exact' its name · 'other' an accepted other word · 'spelling' close enough: show how it is written. */
      how: 'exact' | 'other' | 'spelling';
      /** The article typed was not the word's own ("das Tasse"). */
      wrongArticle?: boolean;
    }
  | { kind: 'already'; id: string }
  | { kind: 'empty' }
  | { kind: 'none' };

const ARTICLE: Partial<Record<NameItLang, RegExp>> = {
  es: /^(el|la|los|las|un|una|unos|unas)\s+(?=\S)/i,
  de: /^(der|die|das|den|dem|ein|eine|einen)\s+(?=\S)/i,
  fr: /^(?:(le|la|les|un|une|des|du)\s+|(l)\s*'\s*)(?=\S)/i,
};
const DEFINITE: Partial<Record<NameItLang, ReadonlySet<string>>> = {
  es: new Set(['el', 'la', 'los', 'las']),
  de: new Set(['der', 'die', 'das']),
  fr: new Set(['le', 'la', "l'", 'les']),
};

const tidy = (s: string) => s.normalize('NFKC').replace(/[\u2018\u2019\u02bc`´]/g, "'").replace(/\s+/g, ' ').trim();

/** "die Tasse" → { article: 'die', rest: 'Tasse' }. A language without articles gives the text back. */
export function splitArticle(lang: NameItLang, text: string): { article: string | null; rest: string } {
  const s = tidy(text);
  const m = ARTICLE[lang]?.exec(s);
  if (!m) return { article: null, rest: s };
  return { article: (m[1] ?? "l'").toLowerCase(), rest: s.slice(m[0].length) };
}

/** Letters and digits only, lower case, accents kept. */
const bare = (s: string) => tidy(s).toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '');

/** …and without accents, the German and French double letters as one spelling. */
function fold(lang: NameItLang, s: string): string {
  let t = bare(s).replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ø/g, 'o');
  t = t.normalize('NFD').replace(/\p{M}+/gu, '');
  if (lang === 'de') t = t.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u').replace(/sz/g, 'ss');
  return t;
}

/** Simple plurals (and the singular of a word given in the plural): never the first choice, always its own tier. */
function numberForms(lang: NameItLang, folded: string): string[] {
  const out: string[] = [];
  const add = (s: string) => { if (s.length >= 3) out.push(s); };
  if (lang === 'es') {
    add(`${folded}s`);
    add(`${folded}es`);
    if (/z$/.test(folded)) add(`${folded.slice(0, -1)}ces`);
    if (/ces$/.test(folded)) add(`${folded.slice(0, -3)}z`);
    if (/[^aeiou]es$/.test(folded)) add(folded.slice(0, -2));
    if (/[aeiou]s$/.test(folded)) add(folded.slice(0, -1));
  } else if (lang === 'fr') {
    add(`${folded}s`);
    if (/(u|al|ail)$/.test(folded)) add(folded.endsWith('u') ? `${folded}x` : folded.replace(/(al|ail)$/, 'aux'));
    if (/[^s]s$/.test(folded)) add(folded.slice(0, -1));
    if (/ux$/.test(folded)) add(folded.slice(0, -1));
  } else if (lang === 'de') {
    for (const end of ['e', 'n', 'en', 'er', 's']) add(folded + end);
  }
  return out;
}

const hiraKey = (s: string) => toHiragana(s).toLowerCase().replace(/[\s・、。]/g, '');
/** お皿 → 皿, おはし → はし (kept when nothing much is left). */
const withoutO = (k: string) => (/^[お御]./.test(k) && (hasHanzi(k.slice(1)) || k.length >= 3) ? k.slice(1) : k);

interface Form {
  tier: number;
  key: string;
}

/** Tiers from here up are guesses: taken only when they point at one thing (one name). */
const GUESS_TIER = 8;
const TIER_SLIP = 9;

/** Every way one written form of a name can be matched. */
function formsOf(lang: NameItLang, text: string): Form[] {
  const out: Form[] = [];
  const add = (tier: number, key: string) => { if (key) out.push({ tier, key }); };
  switch (lang) {
    case 'es':
    case 'de':
    case 'fr': {
      const { rest } = splitArticle(lang, text);
      const f = fold(lang, rest);
      add(0, bare(rest));
      add(1, f);
      for (const n of numberForms(lang, f)) add(2, n);
      // One letter for two, or two for one (botela, Tase): as common as it is harmless — but a guess.
      if (f.length >= 4) add(GUESS_TIER, f.replace(/(.)\1/g, '$1'));
      add(TIER_SLIP, f);
      break;
    }
    case 'zh': {
      if (hasHanzi(text)) add(0, normalizeHanziAnswer(text));
      else {
        const k = pinyinKey(text);
        add(0, `${k.letters}|${k.tones}`);
        add(1, k.letters);
        add(2, k.letters.replace(/v/g, 'u'));
      }
      break;
    }
    case 'ja': {
      const h = hiraKey(text);
      add(0, h);
      add(1, withoutO(h));
      if (isKana(text)) {
        for (const kana of new Set([h, withoutO(h)])) {
          const r = kanaToRomaji(kana);
          if (!r) continue;
          add(2, romajiKey(r, true));
          add(3, romajiKey(r));
        }
      }
      break;
    }
    case 'ko': {
      add(0, bare(text).normalize('NFC'));
      if (hasHangul(text)) {
        for (const plain of [false, true]) {
          const r = romanizeHangul(text, plain).replace(/[^a-z0-9]/g, '');
          add(1, r);
          add(GUESS_TIER, koreanLooseKey(r));
        }
      }
      break;
    }
  }
  return out;
}

/** What was typed, as keys per tier. */
function typedForms(lang: NameItLang, typed: string): Form[] {
  if (lang === 'zh') {
    if (hasHanzi(typed)) return [{ tier: 0, key: normalizeHanziAnswer(typed) }];
    const k = pinyinKey(typed);
    if (!k.letters) return [];
    const letters = { tier: 1, key: k.letters };
    const loose = { tier: 2, key: k.letters.replace(/v/g, 'u') };
    return k.hasTones ? [{ tier: 0, key: `${k.letters}|${k.tones}` }, letters, loose] : [letters, loose];
  }
  if (lang === 'ja' && /[a-z]/i.test(typed) && !/[^\x00-\x7fāīūēōâîûêô'’\s-]/i.test(typed)) {
    return [{ tier: 0, key: hiraKey(typed) }, { tier: 2, key: romajiKey(typed, true) }, { tier: 3, key: romajiKey(typed) }].filter((f) => f.key);
  }
  if (lang === 'ko' && !hasHangul(typed)) {
    const letters = typed.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return [{ tier: 0, key: bare(typed) }, { tier: 1, key: letters }, { tier: GUESS_TIER, key: koreanLooseKey(typed) }].filter((f) => f.key);
  }
  const forms = formsOf(lang, typed);
  // A plural is made from the thing's word, never from what was typed (or "Tisch" + e would be tried twice over).
  return lang === 'es' || lang === 'de' || lang === 'fr' ? forms.flatMap((f) => (f.tier === 2 ? [] : f.tier === 1 ? [f, { tier: 2, key: f.key }] : [f])) : forms;
}

/** Slips allowed in a word this long: none in a short one (Tisch / Fisch, casa / cama, Tische / Tasche are other words). */
export function slipsAllowed(length: number): number {
  return length >= 11 ? 2 : length >= 7 ? 1 : 0;
}

/** Edit distance with swapped neighbours as one slip; Infinity once it is over `max`. */
export function slipDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return Infinity;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      row.push(d);
    }
    prev2 = prev;
    prev = row;
  }
  return prev[b.length] <= max ? prev[b.length] : Infinity;
}

/** The written forms of a name: its own (word, reading), then the accepted others. */
function ownForms(lang: NameItLang, name: NameItName): Form[] {
  // A Korean reading comes from the hangul itself; a kana or pinyin reading is another way to write the word.
  const reading = name.reading && lang !== 'ko' ? formsOf(lang, name.reading) : [];
  return [...formsOf(lang, name.word), ...reading];
}

/** Two things with the very same name in this language: naming one names both. */
export function sameName(lang: NameItLang, a: NameItName, b: NameItName): boolean {
  const key = (n: NameItName) => formsOf(lang, n.word).find((f) => f.tier === 0)?.key;
  return key(a) === key(b);
}

export function matchNameItAnswer(typed: string, lang: NameItLang, objects: readonly NameItObject[], foundIds: Iterable<string>): NameItMatch {
  const text = tidy(typed);
  if (!bare(text)) return { kind: 'empty' };
  const found = new Set(foundIds);
  const wanted = typedForms(lang, text);
  if (!wanted.length) return { kind: 'none' };
  const things = objects.map((o) => ({ o, own: ownForms(lang, o.names[lang]), other: o.names[lang].accept.flatMap((a) => formsOf(lang, a)) }));
  const tiers = Array.from(new Set(wanted.map((w) => w.tier))).sort((a, b) => a - b);

  const settle = (hits: NameItObject[], tier: number, own: boolean): NameItMatch | null => {
    if (!hits.length) return null;
    if (tier >= GUESS_TIER && hits.some((h) => !sameName(lang, h.names[lang], hits[0].names[lang]))) return { kind: 'none' };
    const open = hits.filter((h) => !found.has(h.id));
    if (!open.length) return { kind: 'already', id: hits[0].id };
    const first = open[0];
    const ids = own
      ? objects.filter((o) => !found.has(o.id) && (o === first || sameName(lang, o.names[lang], first.names[lang]))).map((o) => o.id)
      : [first.id];
    const { article } = splitArticle(lang, text);
    const right = first.names[lang].article;
    const wrongArticle = own && !!article && !!right && !!DEFINITE[lang]?.has(article) && article !== right.toLowerCase();
    // Without tones is a fair way to type pinyin; with the wrong ones, show the right ones.
    const sloppy = lang === 'zh' ? tier > 0 && pinyinKey(text).hasTones : lang === 'ja' ? tier > 2 : tier > 0 && !(lang === 'ko' && tier === 1);
    return { kind: 'found', ids, how: sloppy ? 'spelling' : own ? 'exact' : 'other', ...(wrongArticle ? { wrongArticle } : {}) };
  };

  for (const tier of tiers) {
    const keys = new Set(wanted.filter((w) => w.tier === tier).map((w) => w.key));
    if (tier === TIER_SLIP) {
      const [key] = keys;
      const max = slipsAllowed(key.length);
      if (!max) continue;
      let best = Infinity;
      let hits: NameItObject[] = [];
      let own = false;
      for (const t of things) {
        for (const [forms, mine] of [[t.own, true], [t.other, false]] as const) {
          for (const f of forms) {
            if (f.tier !== TIER_SLIP || f.key[0] !== key[0]) continue;
            const d = slipDistance(key, f.key, Math.min(max, slipsAllowed(f.key.length)));
            if (d === Infinity || d > best) continue;
            if (d < best) hits = [];
            if (!hits.includes(t.o)) hits.push(t.o);
            own = d < best ? mine : own || mine;
            best = d;
          }
        }
      }
      const r = settle(hits, tier, own);
      if (r) return r;
      continue;
    }
    for (const own of [true, false]) {
      const hits = things.filter((t) => (own ? t.own : t.other).some((f) => f.tier === tier && keys.has(f.key))).map((t) => t.o);
      const r = settle(hits, tier, own);
      if (r) return r;
    }
  }
  return { kind: 'none' };
}

/** The strict ways to write a name (no plurals, no guesses): two names sharing one of these are the same answer. */
export function strictKeys(lang: NameItLang, text: string): string[] {
  return formsOf(lang, text).filter((f) => f.tier <= 1).map((f) => f.key);
}
