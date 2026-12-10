/**
 * Tone mates (docs/TONES.md "Finding the pairs"): the learner's words that differ only — or mainly — by tone.
 * Pure; reuses the app's pinyin syllable cutter (shared/pinyin/toneChange.ts). Lab: core/…/tones/ToneEar.kt.
 */
import { pinyinSyllables, syllableTone, toneless } from '../pinyin/toneChange';
import type { ToneGroup, ToneMember, ToneNote, ToneWord } from './types';

/** Notes longer than this many syllables are sentences, not words — left out. */
export const TONE_MAX_SYLLABLES = 4;
/** At most this many near pairs (a big vocabulary rhymes a lot). */
export const TONE_NEAR_MAX = 300;

/**
 * A pinyin's syllables without tones and their tones (1–4, 5 = neutral), or null when it isn't tone-marked
 * pinyin. Case, spaces and apostrophes are ignored; v is ü ("lv" = "lü").
 */
export function toneWord(pinyin: string): ToneWord | null {
  const syls = pinyinSyllables(pinyin.normalize('NFC'));
  if (!syls || syls.length === 0) return null;
  return { syllables: syls.map((s) => toneless(s)), tones: syls.map((s) => syllableTone(s)) };
}

function memberOf(n: ToneNote, w: ToneWord): ToneMember {
  return { noteId: n.id, hanzi: n.hanzi.trim(), pinyin: n.pinyin, english: n.english, syllables: w.syllables, tones: w.tones };
}

/** The notes the tone tools use: a word (1–4 syllables of tone-marked pinyin), the first note of each hanzi. */
export function toneEligible(notes: readonly ToneNote[]): ToneMember[] {
  const seen = new Set<string>();
  const out: ToneMember[] = [];
  for (const n of notes) {
    const hanzi = n.hanzi.trim();
    if (!hanzi || seen.has(hanzi)) continue;
    const w = toneWord(n.pinyin);
    if (!w || w.syllables.length > TONE_MAX_SYLLABLES) continue;
    seen.add(hanzi);
    out.push(memberOf(n, w));
  }
  return out;
}

/** A group's tone pattern of one member ("31"). */
export function tonePattern(m: { tones: readonly number[] }): string {
  return m.tones.join('');
}

/**
 * Groups of notes whose pinyin is the same without tones but whose tones differ: 买 mǎi / 卖 mài, 汤 tāng / 糖 táng,
 * 时间 shíjiān / 实践 shíjiàn. A group keeps every word of those syllables (是 shì and 事 shì both stay beside 时
 * shí; the drill never offers two words that sound the same), needs two tone patterns, and is listed in the order
 * its first note came. Identical hanzi count once; sentences (over TONE_MAX_SYLLABLES syllables) are ignored.
 */
export function toneMates(notes: readonly ToneNote[]): ToneGroup[] {
  const byKey = new Map<string, ToneMember[]>();
  for (const m of toneEligible(notes)) {
    const key = m.syllables.join(' ');
    const list = byKey.get(key);
    if (list) list.push(m);
    else byKey.set(key, [m]);
  }
  const out: ToneGroup[] = [];
  for (const [key, members] of byKey) {
    if (members.length < 2) continue;
    if (new Set(members.map(tonePattern)).size < 2) continue;
    out.push({ key, strength: 'exact', members });
  }
  return out;
}

const INITIAL = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])/;

/** A syllable's rhyme for "near": its final without the initial, -ng folded into -n (jian ~ xian, ming ~ min). */
export function toneRhyme(syllable: string): string {
  const fin = syllable.replace(INITIAL, '');
  return (fin || syllable).replace(/ng$/, 'n');
}

/**
 * Near collisions — weaker than exact mates: two words of the same length (2+ syllables) with the same toneless
 * syllables except ONE, where the two syllables still rhyme (`toneRhyme`): 时间 shíjiān / 时限 shíxiàn, 生词 shēngcí /
 * 生日 shēngrì. Tones may differ anywhere. Pairs in the order found, at most TONE_NEAR_MAX.
 */
export function nearTones(notes: readonly ToneNote[]): ToneGroup[] {
  const words = toneEligible(notes).filter((m) => m.syllables.length >= 2);
  const slots = new Map<string, ToneMember[]>();
  const seen = new Set<string>();
  const out: ToneGroup[] = [];
  for (const m of words) {
    for (let i = 0; i < m.syllables.length; i++) {
      const rest = m.syllables.map((s, j) => (j === i ? `*${toneRhyme(s)}` : s));
      const slot = `${m.syllables.length}:${i}:${rest.join(' ')}`;
      const earlier = slots.get(slot);
      if (earlier) {
        for (const e of earlier) {
          if (e.syllables[i] === m.syllables[i]) continue;
          const pair = [e.hanzi, m.hanzi].sort();
          const key = `${pair[0]}|${pair[1]}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ key, strength: 'near', members: [e, m] });
          if (out.length >= TONE_NEAR_MAX) return out;
        }
        earlier.push(m);
      } else {
        slots.set(slot, [m]);
      }
    }
  }
  return out;
}

/** The key the sentences of an exact group are stored under (D1, the device): its words' hanzi, sorted, "买|卖". */
export function toneGroupKey(group: { members: ReadonlyArray<{ hanzi: string }> }): string {
  return group.members.map((m) => m.hanzi).sort().join('|');
}
