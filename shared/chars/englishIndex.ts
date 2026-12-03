/**
 * English → Chinese, only where the word dictionary is CLEAR (docs/CONVERSATION_HELPER.md "Finding the word"):
 * "rocket" → 火箭, "passport" → 护照 — the conversation helper answers "how do you say rocket" from it without a
 * model call. Built from the word dictionary's shards by scripts/build-english-index.ts into
 * `worker/char-dict/words/en-index.dat` (gzipped JSON { key: hanzi }), read by the worker only.
 *
 * Only each word's FIRST sense is indexed (游戏's "play" is a later sense); a gloss after the first in it ("to run"
 * in 经营's "to engage in; to run; to operate", "subway" in 地铁's "underground railway; subway") counts as
 * ENGLISH_LATER_PART_PENALTY times rarer. Single characters are included (狗 "dog", 跑 "to run", from the
 * character dictionary with their word-frequency rank). A key is kept only when
 * one word clearly owns it: the only candidate, or the most frequent one at least ENGLISH_CLEAR_RATIO times
 * more frequent (by rank) than the next and within ENGLISH_CLEAR_MAX_RANK ("receipt" — 发票 10,799 vs 凭证
 * 11,290 — is not clear: the context decides, so the model does).
 */
import type { WordRecord } from './types';

export const ENGLISH_INDEX_FILE = 'words/en-index.dat';
export const ENGLISH_CLEAR_RATIO = 3;
export const ENGLISH_CLEAR_MAX_RANK = 30_000;
/** Longest key, in words. */
export const ENGLISH_KEY_MAX_WORDS = 3;
/** A gloss after the first part of the sense counts as this many times rarer. */
export const ENGLISH_LATER_PART_PENALTY = 4;

/** "To Rocket (into space)" → "rocket"; null when it isn't a short plain English phrase. */
export function englishIndexKey(text: string): string | null {
  let s = text.replace(/\([^)]*\)/g, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
  s = s.replace(/^(a|an|the) /, '');
  if (!/^[a-z][a-z' -]*$/.test(s)) return null;
  s = s.trim();
  if (!s || s.split(' ').length > ENGLISH_KEY_MAX_WORDS) return null;
  return s;
}

/** A word (or character), its first sense's glosses in order, and its word-frequency rank (null = not ranked). */
export interface EnglishIndexEntry {
  hanzi: string;
  glosses: string[];
  rank: number | null;
}

/** The glosses of a word record's first sense ("invoice; receipt or bill" → ["invoice", "receipt or bill"]). */
export function firstSenseGlosses(r: Pick<WordRecord, 'senses' | 'english'>): string[] {
  return (r.senses[0] ?? r.english ?? '').split(';').map((x) => x.trim()).filter(Boolean);
}

/** The index: key → the one word that clearly owns it. */
export function buildEnglishIndex(entries: Iterable<EnglishIndexEntry>): Record<string, string> {
  const cands = new Map<string, Map<string, number>>();
  for (const r of entries) {
    r.glosses.forEach((gloss, i) => {
      const key = englishIndexKey(gloss);
      if (!key) return;
      const m = cands.get(key) ?? new Map<string, number>();
      const base = r.rank ?? 10_000_000;
      const rank = i === 0 ? base : base * ENGLISH_LATER_PART_PENALTY;
      if (!m.has(r.hanzi) || m.get(r.hanzi)! > rank) m.set(r.hanzi, rank);
      cands.set(key, m);
    });
  }
  const out: Record<string, string> = {};
  for (const key of [...cands.keys()].sort()) {
    const sorted = [...cands.get(key)!.entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
    const [best, second] = sorted;
    if (!second) {
      out[key] = best[0];
      continue;
    }
    if (best[1] <= ENGLISH_CLEAR_MAX_RANK && second[1] >= best[1] * ENGLISH_CLEAR_RATIO) out[key] = best[0];
  }
  return out;
}
