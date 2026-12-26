/**
 * 🌍 Map quiz answers (docs/MAP_QUIZ.md "Answers"): typed names, checked as you type.
 *
 * `normalizeAnswer` makes the comparison forgiving: case, diacritics (São Paulo = Sao Paulo), spaces, hyphens,
 * apostrophes and dots are ignored and "&" reads "and" (Jammu & Kashmir). Chinese characters pass through, so 广东 /
 * 广东省 match the same way. Every accepted form of every region is in the data (`answers`); one key never names two
 * regions (shared/map-quiz/mapQuiz.test.ts checks every country).
 */
import type { MapQuizCountry, MapQuizRegion } from './types';

export function normalizeAnswer(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export interface AnswerIndex {
  /** normalised answer → region id */
  byKey: Map<string, string>;
  /** every (key, id) pair, for prefix checks */
  entries: Array<[string, string]>;
  /** region id → region */
  regions: Map<string, MapQuizRegion>;
  /** The optional extras (D.C.): never make a counted name wait. */
  optional: Set<string>;
}

export function buildAnswerIndex(country: Pick<MapQuizCountry, 'regions'>): AnswerIndex {
  const byKey = new Map<string, string>();
  const entries: Array<[string, string]> = [];
  const regions = new Map<string, MapQuizRegion>();
  const optional = new Set<string>();
  for (const r of country.regions) {
    regions.set(r.id, r);
    if (r.optional) optional.add(r.id);
    for (const a of r.answers) {
      const k = normalizeAnswer(a);
      if (!k || byKey.has(k)) continue;
      byKey.set(k, r.id);
      entries.push([k, r.id]);
    }
  }
  return { byKey, entries, regions, optional };
}

/** Pairs of regions that share an answer key (the data test wants none). */
export function answerCollisions(country: Pick<MapQuizCountry, 'regions'>): string[] {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const r of country.regions) {
    for (const a of r.answers) {
      const k = normalizeAnswer(a);
      const other = seen.get(k);
      if (other && other !== r.id) out.push(`${k}: ${other} / ${r.id}`);
      else seen.set(k, r.id);
    }
  }
  return out;
}

export type MatchResult =
  | { kind: 'empty' }
  /** A new region: fill it in now. */
  | { kind: 'match'; id: string }
  /**
   * A new region, but the text is also the start of another unnamed region's name (Pará / Paraná, Mato Grosso /
   * Mato Grosso do Sul, Sakha / Sakhalin): wait for Enter, so the longer one can still be typed. An optional extra
   * never makes a name wait ("Washington" fills in the state; "Washington, D.C." goes on to name D.C. with "DC").
   */
  | { kind: 'ambiguous'; id: string }
  | { kind: 'already'; id: string }
  /** The start of some unnamed region's name: keep typing. */
  | { kind: 'partial' }
  | { kind: 'none' };

/** Checks the box as it is now, against the regions not yet named. */
export function matchInput(index: AnswerIndex, input: string, named: ReadonlySet<string>): MatchResult {
  const key = normalizeAnswer(input);
  if (!key) return { kind: 'empty' };
  const id = index.byKey.get(key);
  const longerElsewhere = index.entries.some(
    ([k, other]) => other !== id && !named.has(other) && k.length > key.length && k.startsWith(key) && !(id && index.optional.has(other)),
  );
  if (id) {
    if (named.has(id)) return longerElsewhere ? { kind: 'partial' } : { kind: 'already', id };
    return longerElsewhere ? { kind: 'ambiguous', id } : { kind: 'match', id };
  }
  return longerElsewhere ? { kind: 'partial' } : { kind: 'none' };
}

/** The region a text names, if any (named or not) — the Daily's "that's Ohio, not this one". */
export function regionForInput(index: AnswerIndex, input: string): string | null {
  return index.byKey.get(normalizeAnswer(input)) ?? null;
}

export type HintScript = 'latin' | 'hanzi';

/** The word hints are cut from: 汉字 or pinyin for China (by the chosen script), the name elsewhere. */
function hintWord(region: MapQuizRegion, script: HintScript): string {
  if (script === 'hanzi' && region.hanzi) return region.hanzi;
  return region.pinyin ?? region.name;
}

/**
 * The hint's text: the first `level` letters of the name ("N…", "Ne…"), or for China its first characters ("广…") in
 * 汉字 / its pinyin's first letters ("Guǎ…"). Spaces and hyphens show as they are; the full name at the last level.
 */
export function hintText(region: MapQuizRegion, level: number, script: HintScript = 'latin'): string {
  const word = hintWord(region, script);
  const chars = Array.from(word);
  const n = Math.max(1, Math.min(level, chars.length));
  return n >= chars.length ? word : `${chars.slice(0, n).join('')}…`;
}

/** How many hint levels a region has (one per letter / character). */
export function hintLevels(region: MapQuizRegion, script: HintScript = 'latin'): number {
  return Array.from(hintWord(region, script)).length;
}

/** At this level the hint shows the whole name: in Name them all the region counts as missed, typed or not. */
export function hintShowsName(region: MapQuizRegion, level: number, script: HintScript = 'latin'): boolean {
  return level >= hintLevels(region, script);
}
