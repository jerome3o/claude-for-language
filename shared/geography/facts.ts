/**
 * 🗺️ China map — Round 3, the basics (docs/GEOGRAPHY.md "Round 3"): the facts per place
 * (shared/data/geography/china-facts.json, built from facts-source.ts), the fact check's shape and its rules, the
 * E2E stand-in, and fact progress. The Lab port (core/…/geography/GeographyFacts.kt) is parity-tested for the progress
 * and the summaries; the check itself runs on the server (worker/src/services/geography-facts.ts).
 *
 * - **Learn**: read a fact, hear it (practice TTS), say it back (the coach's 🎤 Practise saying it check) — a fact said
 *   back right counts as "said".
 * - **Recall**: "Say 3 things about 四川" in Chinese or English; Claude splits what he said into claims and judges each
 *   about THAT place on general knowledge (not only the list): accurate / inaccurate (+ a one-line correction) /
 *   unsure, matching a claim to a listed fact where it says the same thing (the fact is ticked off).
 * - **Mastery**: a recall round with at least GEO_RECALL_TARGET accurate claims on GEO_FACT_MASTERY_DAYS study days.
 */
import raw from '../data/geography/china-facts.json';
import { CHINA_MAP, type ChinaMap, type GeoRegion } from './data';
import type { FactTopic } from './facts-source';

export type { FactTopic };

export interface GeoFact {
  /** `<region>.<topic>[n]`, e.g. sichuan.capital, sichuan.food2. */
  id: string;
  topic: FactTopic;
  zh: string;
  pinyin: string;
  en: string;
}

const data = raw as unknown as { facts: Record<string, GeoFact[]>; cities: Record<string, GeoFact[]> };
export const GEO_FACTS: Record<string, GeoFact[]> = data.facts;
/** The big cities' own facts, for their place cards (city-facts-source.ts) — not a Round 3 place, so nothing to master. */
export const GEO_CITY_FACTS: Record<string, GeoFact[]> = data.cities;

/** Accurate claims a recall round asks for ("Say 3 things about 四川"). */
export const GEO_RECALL_TARGET = 3;
/** Study days with a good recall round (≥ GEO_RECALL_TARGET accurate) that make a place's basics mastered. */
export const GEO_FACT_MASTERY_DAYS = 3;
/** The most of his text the check reads (characters). */
export const GEO_FACT_TEXT_MAX = 600;
/** The most claims one check returns. */
export const GEO_FACT_CLAIMS_MAX = 8;

export const GEO_FACT_TOPIC_LABEL: Record<FactTopic, string> = {
  capital: 'Capital',
  abbr: '简称',
  language: 'Language',
  people: 'People',
  economy: 'Economy',
  history: 'History',
  food: 'Food',
  geography: 'Geography',
  culture: 'Culture',
};

/**
 * A "say it back" take that counts as said: the practise check's match, sounded right (homophones) or contains (a word
 * or two more around it). Close / wrong / nothing heard don't.
 */
export function isFactSaidRight(outcome: string): boolean {
  return outcome === 'match' || outcome === 'sound' || outcome === 'contains';
}

export function geoFactsOf(region: string): GeoFact[] {
  return GEO_FACTS[region] ?? [];
}

/** The places with facts, in fame order. */
export function geoFactRegions(map: ChinaMap = CHINA_MAP): GeoRegion[] {
  return [...map.regions].sort((a, b) => a.fame - b.fame).filter((r) => geoFactsOf(r.id).length > 0);
}

// ------------------------------------------------------------------------------------------- the check

export type GeoClaimVerdict = 'accurate' | 'inaccurate' | 'unsure';
export const GEO_CLAIM_VERDICTS: readonly GeoClaimVerdict[] = ['accurate', 'inaccurate', 'unsure'];

export interface GeoClaim {
  /** The claim in a short English sentence. */
  claim: string;
  /** The words he used for it (as transcribed). */
  quote: string;
  verdict: GeoClaimVerdict;
  /** One line, for an inaccurate claim (null otherwise). */
  correction: string | null;
  /** The listed fact it says the same as (null = none). */
  fact_id: string | null;
}

export interface GeoFactCheck {
  claims: GeoClaim[];
}

function line(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** The model's answer made safe (throws on a shape to ask again for). `factIds` = the place's listed facts. */
export function cleanGeoFactCheck(input: unknown, factIds: readonly string[]): GeoFactCheck {
  if (!input || typeof input !== 'object' || !Array.isArray((input as { claims?: unknown }).claims)) throw new Error('claims must be a list');
  const known = new Set(factIds);
  const claims: GeoClaim[] = [];
  const usedFacts = new Set<string>();
  for (const c of (input as { claims: unknown[] }).claims.slice(0, GEO_FACT_CLAIMS_MAX)) {
    if (!c || typeof c !== 'object') continue;
    const o = c as Record<string, unknown>;
    const claim = line(o.claim, 200);
    if (!claim) continue;
    const verdict = GEO_CLAIM_VERDICTS.includes(o.verdict as GeoClaimVerdict) ? (o.verdict as GeoClaimVerdict) : null;
    if (!verdict) throw new Error(`verdict must be one of ${GEO_CLAIM_VERDICTS.join(', ')}`);
    let correction = verdict === 'inaccurate' ? line(o.correction, 200) || null : null;
    if (verdict === 'inaccurate' && !correction) throw new Error('an inaccurate claim needs a one-line correction');
    // A listed fact only for an accurate claim, each fact once.
    let fact = typeof o.fact_id === 'string' && known.has(o.fact_id) && verdict === 'accurate' ? o.fact_id : null;
    if (fact && usedFacts.has(fact)) fact = null;
    if (fact) usedFacts.add(fact);
    if (verdict !== 'inaccurate') correction = null;
    claims.push({ claim, quote: line(o.quote, 200), verdict, correction, fact_id: fact });
  }
  return { claims };
}

export interface GeoFactCheckSummary {
  claims: number;
  accurate: number;
  inaccurate: number;
  unsure: number;
  /** Listed facts ticked off. */
  facts: string[];
}

export function geoFactCheckSummary(checks: GeoFactCheck[]): GeoFactCheckSummary {
  const all = checks.flatMap((c) => c.claims);
  const facts: string[] = [];
  for (const c of all) if (c.fact_id && !facts.includes(c.fact_id)) facts.push(c.fact_id);
  return {
    claims: all.length,
    accurate: all.filter((c) => c.verdict === 'accurate').length,
    inaccurate: all.filter((c) => c.verdict === 'inaccurate').length,
    unsure: all.filter((c) => c.verdict === 'unsure').length,
    facts,
  };
}

/**
 * The E2E stand-in (E2E_TEST_MODE, checked first on the server): deterministic, no model. His text is cut at sentence
 * marks (。！？；.!?;, and "and" / 和 / 还有 between clauses are kept); a piece containing a listed fact's distinctive
 * Chinese word (the fact minus the place's name and common words — or its English) is accurate and ticks it off; a piece
 * saying 不是 / "not" is inaccurate with a correction; anything else is unsure.
 */
export function fakeGeoFactCheck(region: string, text: string): GeoFactCheck {
  const facts = geoFactsOf(region);
  const r = CHINA_MAP.regions.find((x) => x.id === region);
  const pieces = text.split(/[。！？；.!?;\n]+/).map((s) => s.trim()).filter(Boolean).slice(0, GEO_FACT_CLAIMS_MAX);
  const claims: GeoClaim[] = pieces.map((p) => {
    if (/不是|\bnot\b/i.test(p)) {
      return { claim: p, quote: p, verdict: 'inaccurate', correction: `That isn't right about ${r?.hanzi ?? region}.`, fact_id: null };
    }
    const hit = facts.find((f) => {
      const keyZh = f.zh.split(r?.hanzi ?? '\u0000').join('').replace(/[的是在有很人说。，、]/g, '');
      const zhHit = keyZh.length >= 2 && [...Array(keyZh.length - 1).keys()].some((i) => p.includes(keyZh.slice(i, i + 2)) && !/^[省会首府简称]+$/.test(keyZh.slice(i, i + 2)));
      const enWords = f.en.toLowerCase().match(/[a-z']{5,}/g) ?? [];
      const enHit = enWords.some((w) => !['capital', 'province', 'famous', 'people', 'speak', 'region'].includes(w) && p.toLowerCase().includes(w));
      return zhHit || enHit;
    });
    if (hit) return { claim: hit.en, quote: p, verdict: 'accurate', correction: null, fact_id: hit.id };
    return { claim: p, quote: p, verdict: 'unsure', correction: null, fact_id: null };
  });
  return cleanGeoFactCheck({ claims }, facts.map((f) => f.id));
}

// ------------------------------------------------------------------------------------------- results + progress

export type GeoFactsKind = 'facts_learn' | 'facts_recall';

/** A learn session or a recall round (POST /api/me/geography/results, kept apart from the map rounds). */
export interface GeoFactsResult {
  id: string;
  kind: GeoFactsKind;
  /** The place's id. */
  scope: string;
  study_day: string;
  started_at: number;
  finished_at: number;
  /** Learn: the facts said back right. Recall: the listed facts ticked off. */
  facts: string[];
  /** Recall only (0 for learn). */
  claims: number;
  accurate: number;
  inaccurate: number;
  via: 'solo' | 'call';
  client: 'web' | 'lab' | 'server';
}

export interface GeoFactsProgress {
  total: number;
  /** Facts said back right, ever (in list order). */
  said: string[];
  /** Facts ticked off in a recall round, ever (in list order). */
  recalled: string[];
  /** Study days with a good recall round (≥ GEO_RECALL_TARGET accurate). */
  goodDays: string[];
  mastered: boolean;
  recallRounds: number;
}

export function isGoodRecall(r: GeoFactsResult): boolean {
  return r.kind === 'facts_recall' && r.accurate >= GEO_RECALL_TARGET;
}

export function geoFactsProgress(results: GeoFactsResult[], region: string): GeoFactsProgress {
  const facts = geoFactsOf(region);
  const mine = results.filter((r) => r.scope === region);
  const saidSet = new Set(mine.filter((r) => r.kind === 'facts_learn').flatMap((r) => r.facts));
  const recalledSet = new Set(mine.filter((r) => r.kind === 'facts_recall').flatMap((r) => r.facts));
  const goodDays = [...new Set(mine.filter(isGoodRecall).map((r) => r.study_day))].sort();
  return {
    total: facts.length,
    said: facts.filter((f) => saidSet.has(f.id)).map((f) => f.id),
    recalled: facts.filter((f) => recalledSet.has(f.id)).map((f) => f.id),
    goodDays,
    mastered: goodDays.length >= GEO_FACT_MASTERY_DAYS,
    recallRounds: mine.filter((r) => r.kind === 'facts_recall').length,
  };
}

/** Merges by id; a later version of the same session (more facts said) replaces the earlier. Newest first. */
export function mergeGeoFactsResults(...lists: GeoFactsResult[][]): GeoFactsResult[] {
  const byId = new Map<string, GeoFactsResult>();
  for (const list of lists) {
    for (const r of list) {
      const had = byId.get(r.id);
      if (!had || r.finished_at > had.finished_at || (r.finished_at === had.finished_at && r.facts.length > had.facts.length)) byId.set(r.id, r);
    }
  }
  return [...byId.values()].sort((a, b) => b.finished_at - a.finished_at || (a.id < b.id ? -1 : 1));
}

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function ms(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 1_500_000_000_000 && v < 4_000_000_000_000 ? Math.round(v) : null;
}

function count(v: unknown, max: number): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : null;
}

/** The server's gate for a facts result (null = malformed). */
export function cleanGeoFactsResult(input: unknown): GeoFactsResult | null {
  if (!input || typeof input !== 'object') return null;
  const r = input as Record<string, unknown>;
  if (typeof r.id !== 'string' || !ID_RE.test(r.id)) return null;
  if (r.kind !== 'facts_learn' && r.kind !== 'facts_recall') return null;
  if (typeof r.scope !== 'string') return null;
  const facts = geoFactsOf(r.scope);
  if (facts.length === 0) return null;
  if (typeof r.study_day !== 'string' || !DAY_RE.test(r.study_day)) return null;
  const started = ms(r.started_at);
  const finished = ms(r.finished_at);
  if (started === null || finished === null || finished < started) return null;
  if (!Array.isArray(r.facts) || r.facts.length > facts.length) return null;
  const known = new Set(facts.map((f) => f.id));
  const ids: string[] = [];
  for (const f of r.facts) {
    if (typeof f !== 'string' || !known.has(f) || ids.includes(f)) return null;
    ids.push(f);
  }
  const claims = count(r.claims, 200);
  const accurate = count(r.accurate, 200);
  const inaccurate = count(r.inaccurate, 200);
  if (claims === null || accurate === null || inaccurate === null || accurate + inaccurate > claims) return null;
  if (r.kind === 'facts_learn' && claims !== 0) return null;
  return {
    id: r.id,
    kind: r.kind,
    scope: r.scope,
    study_day: r.study_day,
    started_at: started,
    finished_at: finished,
    facts: ids,
    claims,
    accurate,
    inaccurate,
    via: r.via === 'call' ? 'call' : 'solo',
    client: r.client === 'lab' ? 'lab' : r.client === 'server' ? 'server' : 'web',
  };
}
