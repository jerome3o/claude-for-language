/**
 * The erhua 儿 is optional in a SPOKEN answer (docs/STUDY_SESSION.md "Say the answer" → "儿 is optional when
 * spoken"; Jerome, Nov 2026: he said 我妈妈做的菜有点儿偏淡 with the 儿, the recogniser wrote 有点 — recognisers
 * routinely drop the erhua — and the app said "✕ Missing 儿". 有点 is right too.)
 *
 * Which 儿 may come or go, both ways (the answer has it and the transcript doesn't, or the reverse):
 *
 * 1. A 儿 with no Chinese character right before it is a syllable of its own (儿 alone, 儿子 at the start) —
 *    REQUIRED. Erhua is an "r" on the syllable before.
 * 2. The answer's own pinyin, when it is given and says so for EVERY 儿 of the answer, in order
 *    (`erhuaPinyinSignals`): an "r" on a syllable (diǎnr, zhèr) = erhua → optional; a toned ér syllable
 *    (nǚ'ér, érzi, nǚér) = required. An untoned separate "er" (pinyin-pro writes 有点儿 "yǒu diǎn er", but also
 *    女儿 "nǚ'er" happens) can't tell — the dictionary decides that 儿.
 * 3. The word dictionary (shared/data/erhua/erhua-words.txt, CC-CEDICT's readings: 有点儿 yǒudiǎnr, 女儿 nǚ'ér —
 *    `npm run build:erhua-words`): the LONGEST listed word in the text that covers the 儿 decides (孙女儿 sūnnǚr
 *    over 女儿); a tie goes to the full syllable. A `#syllable` word (儿子, 女儿, 婴儿, 孤儿, 儿童, 幼儿 …) =
 *    required; an `#erhua` word (有点儿, 一会儿, 这儿, 哪儿, 玩儿, 小孩儿, 花儿 …) = optional.
 * 4. Otherwise (no listed word: 好好儿, 慢慢儿, 门口儿, 聊天儿) = optional — a 儿 after a character that no
 *    dictionary word reads as ér is the erhua suffix.
 *
 * Only 儿 itself is optional: 哪儿 ≡ 哪, never 哪里 (another word). Traditional 兒 counts as 儿.
 * SPOKEN answers only — a typed answer stays strict (his keyboard isn't the recogniser).
 *
 * Used by every spoken comparison through `withoutOptionalErhua`: `checkSpokenAnswer`, `spokenAnswerWithin`,
 * `droppedFunctionChar` (shared/cards/answer.ts — the typing cards, "You said", Say it again, Practise saying it,
 * the Sentence round, the sentence rows' 🎤, lesson spoken answers, clips), the read card's take
 * (shared/recordings/transcript.ts), the read-aloud judge behind the slim answer diff (shared/reader/readAloud.ts,
 * shared/cards/answer-diff.ts) and the call's 🎯 structures (shared/calls/goals.ts).
 * Lab port: core `Erhua.kt` (the same words file as a classpath resource), parity-tested
 * (android-lab/parity/fixtures/spoken-answer.ts → SpokenAnswerParityTest).
 */
import { toSimplified } from '../picture-hunt/match';
import { ERHUA_WORDS_TEXT } from './erhua-words';

export interface ErhuaWords {
  /** 儿 is its own syllable, ér: required. */
  syllable: string[];
  /** 儿 is the erhua r: optional. */
  erhua: string[];
}

/** The words file: `#syllable` then `#erhua` sections, one word per line; other `#` lines are comments. */
export function parseErhuaWords(text: string): ErhuaWords {
  const out: ErhuaWords = { syllable: [], erhua: [] };
  let section: keyof ErhuaWords | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#syllable')) { section = 'syllable'; continue; }
    if (line.startsWith('#erhua')) { section = 'erhua'; continue; }
    if (line.startsWith('#')) continue;
    if (section) out[section].push(line);
  }
  return out;
}

interface Entry { chars: string[]; at: number; required: boolean }

/** Every (word, position of a 儿 in it) pair, for the coverage lookup. */
function entriesOf(words: ErhuaWords): Entry[] {
  const out: Entry[] = [];
  const add = (w: string, required: boolean) => {
    const chars = [...w];
    chars.forEach((c, at) => { if (c === '儿') out.push({ chars, at, required }); });
  };
  for (const w of words.syllable) add(w, true);
  for (const w of words.erhua) add(w, false);
  return out;
}

const ENTRIES = entriesOf(parseErhuaWords(ERHUA_WORDS_TEXT));
const HAN = /\p{Script=Han}/u;

/** One character as the dictionary sees it: simplified, 兒 → 儿. */
const simp = (c: string) => (c === '兒' ? '儿' : toSimplified(c));

// ---------------------------------------------------------------------------------------- pinyin

const TONED_E = 'ēéěè';
const TONE_MARKED = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/;
const TONES = 'āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ';
const BARE = 'aaaaeeeeiiiioooouuuuüüüü';
const bareOf = (s: string) => [...s].map((c) => { const i = TONES.indexOf(c); return i >= 0 ? BARE[i] : c; }).join('');
/** Pinyin "words": runs of letters (spaces, apostrophes, hyphens, digits, punctuation split them). */
const PINYIN_WORD = /[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+/g;

/** What the pinyin says about one 儿: `erhua` (an r on a syllable), `syllable` (a toned ér), null (can't tell). */
export type ErhuaSignal = 'erhua' | 'syllable' | null;

/**
 * The pinyin's word for every 儿 it spells, in order: a word that is "er" alone (ér = syllable; untoned = can't
 * tell), that starts with "er" (érzi — erhua can't start a word), or ends in "r" — an r after a toned ér that
 * follows another toned syllable is the syllable ér (nǚér; untoned nǚer can't tell), any other r is erhua
 * (diǎnr, zhèr, gēr).
 */
export function erhuaPinyinSignals(pinyin: string): ErhuaSignal[] {
  const out: ErhuaSignal[] = [];
  const p = (pinyin ?? '').normalize('NFC').toLowerCase();
  for (const w of p.match(PINYIN_WORD) ?? []) {
    const bare = bareOf(w);
    if (bare === 'er') { out.push(TONE_MARKED.test(w) ? 'syllable' : null); continue; }
    if (bare.startsWith('er')) out.push('syllable');
    if (bare.length > 2 && bare.endsWith('r')) {
      if (bare.endsWith('er')) {
        const e = [...w][[...w].length - 2];
        const before = [...w].slice(0, -2).join('');
        if (TONE_MARKED.test(before)) out.push(TONED_E.includes(e) ? 'syllable' : null);
        else out.push(TONE_MARKED.test(e) ? 'erhua' : null);
      } else {
        out.push('erhua');
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------- the rule

/**
 * For each code point of `text`: true where it is a 儿 / 兒 that may be left out when spoken (see the file
 * comment for the rule). `pinyin` = the text's own pinyin (the card's), '' when there is none (a transcript).
 */
export function optionalErhuaMask(text: string, pinyin = ''): boolean[] {
  const cps = [...(text ?? '')];
  const mask = cps.map(() => false);
  const at = cps.map((c, i) => (simp(c) === '儿' ? i : -1)).filter((i) => i >= 0);
  if (at.length === 0) return mask;
  const s = cps.map(simp);
  const signals = pinyin ? erhuaPinyinSignals(pinyin) : [];
  const bySignal = signals.length === at.length;
  at.forEach((i, n) => {
    if (i === 0 || !HAN.test(cps[i - 1])) return; // no syllable before it to carry an r: ér itself
    const signal = bySignal ? signals[n] : null;
    if (signal === 'erhua') { mask[i] = true; return; }
    if (signal === 'syllable') return;
    let best: Entry | null = null;
    for (const e of ENTRIES) {
      const start = i - e.at;
      if (start < 0 || start + e.chars.length > s.length) continue;
      let hit = true;
      for (let k = 0; k < e.chars.length && hit; k++) if (s[start + k] !== e.chars[k]) hit = false;
      if (!hit) continue;
      if (!best || e.chars.length > best.chars.length || (e.chars.length === best.chars.length && e.required && !best.required)) best = e;
    }
    mask[i] = !best || !best.required;
  });
  return mask;
}

/** The text with every optional erhua 儿 taken out (有点儿偏淡 → 有点偏淡; 女儿 stays). */
export function withoutOptionalErhua(text: string, pinyin = ''): string {
  const cps = [...(text ?? '')];
  const mask = optionalErhuaMask(text, pinyin);
  return cps.filter((_, i) => !mask[i]).join('');
}

/** Does the text have a 儿 a speaker may leave out? */
export function hasOptionalErhua(text: string, pinyin = ''): boolean {
  return optionalErhuaMask(text, pinyin).some(Boolean);
}

/**
 * The text's pinyin without the erhua of the 儿s `withoutOptionalErhua` takes out (yǒudiǎnr → yǒudiǎn, "yǒu diǎn er"
 * → "yǒu diǎn"), so the card's own pinyin still describes the answer without them. null when the pinyin can't be
 * lined up with the text's 儿s (then the caller leaves the card's pinyin out of that comparison). Unchanged when
 * nothing is optional.
 */
export function withoutOptionalErhuaPinyin(text: string, pinyin: string): string | null {
  const p = (pinyin ?? '').normalize('NFC');
  const mask = optionalErhuaMask(text, pinyin);
  const cps = [...(text ?? '')];
  const ers = cps.map((c, i) => (simp(c) === '儿' ? i : -1)).filter((i) => i >= 0);
  if (!ers.some((i) => mask[i])) return pinyin;
  // Walk the pinyin's words the way `erhuaPinyinSignals` does, cutting the spelling of each optional 儿.
  const lower = p.toLowerCase();
  if (lower.length !== p.length) return null;
  const cuts: [number, number][] = [];
  let n = 0;
  for (const m of lower.matchAll(PINYIN_WORD)) {
    const w = m[0];
    const start = m.index ?? 0;
    const bare = bareOf(w);
    const take = (from: number, to: number) => {
      const idx = ers[n++];
      if (idx !== undefined && mask[idx]) cuts.push([from, to]);
    };
    if (bare === 'er') { take(start, start + w.length); continue; }
    if (bare.startsWith('er')) take(start, start + 2);
    if (bare.length > 2 && bare.endsWith('r')) {
      if (bare.endsWith('er') && TONE_MARKED.test(w.slice(0, -2))) take(start + w.length - 2, start + w.length);
      else take(start + w.length - 1, start + w.length);
    }
  }
  if (n !== ers.length) return null;
  let out = '';
  let pos = 0;
  for (const [a, b] of cuts) { out += p.slice(pos, a); pos = b; }
  out += p.slice(pos);
  return out.replace(/\s+/g, ' ').trim();
}
