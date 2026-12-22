/**
 * 🗺️ China map — results, "known" and the review schedule (docs/GEOGRAPHY.md "Progress"). A finished round becomes a
 * `GeoRoundResult` (kept on the device, uploaded by the outbox to POST /api/me/geography/results, shared by the web
 * and the Lab app). NOTHING IS LOCKED: every stage is always open; the counts only say what can be skipped.
 *
 * - A stage (the provinces, a national stage, one province's cities) is **known** after GEO_KNOWN_DAYS perfect study
 *   days (every needed place named, none with a hint; several perfect rounds on one day count once).
 * - Then a review is due GEO_REVIEW_FIRST_DAYS after the day it became known; a perfect day on / after the due day
 *   doubles the interval (7 → 14 → 28 → 56 → 90, capped at GEO_REVIEW_MAX_DAYS); a day with rounds but none perfect
 *   brings it due again GEO_REVIEW_RETRY_DAYS later and halves the interval (never below 7).
 * - All of it is derived from the stored results alone (`geoStageStatus`), so the web, the Lab app and the server
 *   agree with no extra state. Lab port parity-tested (core/…/geography/Geography.kt).
 */
import { CHINA_MAP, geoCityRoundRegions, type ChinaMap } from './data';
import { GEO_SCOPE_CHINA, geoRoundSummary, type GeoRound, type GeoRoundKind } from './round';
import { GEO_NATIONAL_STAGE_IDS } from './stages';
import { addDayKeys } from '../study/studyDay';

/** Perfect study days that make a stage known (Jerome's own number). */
export const GEO_KNOWN_DAYS = 5;
/** The first review, this many days after the day it became known. */
export const GEO_REVIEW_FIRST_DAYS = 7;
/** The longest interval between reviews. */
export const GEO_REVIEW_MAX_DAYS = 90;
/** A day with rounds but none perfect: due again this many days later. */
export const GEO_REVIEW_RETRY_DAYS = 2;

export interface GeoRoundResult {
  /** A client UUID (the upload is idempotent by it). */
  id: string;
  kind: GeoRoundKind;
  /** 'china' (provinces), the national stage's id (major / tier2 / capitals) or the province's id (cities). */
  scope: string;
  /** The study day it was played on (YYYY-MM-DD, the account's rollover hour). */
  study_day: string;
  /** ms since the epoch. */
  started_at: number;
  finished_at: number;
  /** Needed places in the round. */
  total: number;
  unaided: string[];
  hinted: string[];
  missed: string[];
  bonus: string[];
  hints: number;
  gave_up: boolean;
  /** Where it was played: solo (the game page) or call (a lesson with the tutor). */
  via: 'solo' | 'call';
  client: 'web' | 'lab' | 'server';
}

export function geoRoundResult(
  round: GeoRound,
  info: { id: string; studyDay: string; client: GeoRoundResult['client']; via?: GeoRoundResult['via'] },
): GeoRoundResult {
  const s = geoRoundSummary(round);
  return {
    id: info.id,
    kind: round.kind,
    scope: round.scope,
    study_day: info.studyDay,
    started_at: round.startedAt,
    finished_at: round.endedAt ?? round.startedAt,
    total: s.total,
    unaided: s.unaided,
    hinted: s.hinted,
    missed: s.missed,
    bonus: s.bonus,
    hints: s.hints,
    gave_up: round.gaveUp,
    via: info.via ?? 'solo',
    client: info.client,
  };
}

/** Every needed place named, none with a hint. */
export function isPerfectGeoResult(r: GeoRoundResult): boolean {
  return r.total > 0 && r.missed.length === 0 && r.hinted.length === 0 && r.unaided.length >= r.total;
}


function scopeKey(kind: GeoRoundKind | string, scope: string): string {
  return kind === 'provinces' ? `provinces:${GEO_SCOPE_CHINA}` : `${kind}:${scope}`;
}

/** The distinct study days with a perfect round of this scope, oldest first. */
export function geoPerfectDays(results: GeoRoundResult[], kind: GeoRoundKind, scope: string): string[] {
  const key = scopeKey(kind, scope);
  const days = new Set<string>();
  for (const r of results) if (scopeKey(r.kind, r.scope) === key && isPerfectGeoResult(r)) days.add(r.study_day);
  return [...days].sort();
}

/** Whole days from `a` to `b` (YYYY-MM-DD keys; negative = b is before a). */
export function geoDaysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** new = never played · learning = not known yet · known = known, review not due · due = a review is due. */
export type GeoStageState = 'new' | 'learning' | 'known' | 'due';

export interface GeoStageStatus {
  kind: GeoRoundKind;
  scope: string;
  state: GeoStageState;
  /** Distinct perfect study days (all of them). */
  perfectDays: number;
  /** Rounds played. */
  played: number;
  /** The study day it became known (null = not yet). */
  knownOn: string | null;
  /** Days between reviews now (null = not known). */
  interval: number | null;
  /** The study day the next review is due (null = not known). */
  dueOn: string | null;
  /** Days from today to `dueOn` (≤ 0 = due; null = not known). */
  dueIn: number | null;
  /** A perfect round today (it counted for today: another one today adds nothing). */
  perfectToday: boolean;
  /** Today's best round (most unaided, then most named, then fewest hints). */
  today: GeoRoundResult | null;
  /** The last round played. */
  last: GeoRoundResult | null;
}

/** Where a stage stands today: known or not, and when its next review is due — from its results (up to today) alone. */
export function geoStageStatus(results: GeoRoundResult[], kind: GeoRoundKind, scope: string, today: string): GeoStageStatus {
  const key = scopeKey(kind, scope);
  // As of today: a round stamped with a later study day (another device's clock) counts from that day on.
  const mine = results.filter((r) => scopeKey(r.kind, r.scope) === key && r.study_day <= today).sort((a, b) => a.finished_at - b.finished_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const byDay = new Map<string, boolean>();
  for (const r of mine) byDay.set(r.study_day, (byDay.get(r.study_day) ?? false) || isPerfectGeoResult(r));
  let perfect = 0;
  let knownOn: string | null = null;
  let interval: number | null = null;
  let dueOn: string | null = null;
  for (const day of [...byDay.keys()].sort()) {
    const ok = byDay.get(day) === true;
    if (ok) perfect++;
    if (knownOn === null || interval === null || dueOn === null) {
      if (ok && perfect >= GEO_KNOWN_DAYS) {
        knownOn = day;
        interval = GEO_REVIEW_FIRST_DAYS;
        dueOn = addDayKeys(day, interval);
      }
    } else if (ok) {
      // A perfect day before the review is due changes nothing; on / after it, the interval doubles.
      if (day >= dueOn) {
        interval = Math.min(GEO_REVIEW_MAX_DAYS, interval * 2);
        dueOn = addDayKeys(day, interval);
      }
    } else {
      interval = Math.max(GEO_REVIEW_FIRST_DAYS, Math.floor(interval / 2));
      dueOn = addDayKeys(day, GEO_REVIEW_RETRY_DAYS);
    }
  }
  let best: GeoRoundResult | null = null;
  for (const r of mine) if (r.study_day === today && isBetterGeoResult(r, best)) best = r;
  const dueIn = dueOn === null ? null : geoDaysBetween(today, dueOn);
  const state: GeoStageState = mine.length === 0 ? 'new' : dueIn === null ? 'learning' : dueIn <= 0 ? 'due' : 'known';
  return {
    kind,
    scope: kind === 'provinces' ? GEO_SCOPE_CHINA : scope,
    state,
    perfectDays: perfect,
    played: mine.length,
    knownOn,
    interval,
    dueOn,
    dueIn,
    perfectToday: byDay.get(today) === true,
    today: best,
    last: mine[mine.length - 1] ?? null,
  };
}

/** The national stages in the hub's order: the provinces, the major cities, the second tier, the other capitals. */
export const GEO_STAGE_ORDER: ReadonlyArray<{ kind: GeoRoundKind; scope: string }> = [
  { kind: 'provinces', scope: GEO_SCOPE_CHINA },
  ...GEO_NATIONAL_STAGE_IDS.map((id) => ({ kind: 'national' as const, scope: id })),
];

/** Every stage: the national ones, then each province's cities (fame order — all always open). */
export function geoAllStages(map: ChinaMap = CHINA_MAP): Array<{ kind: GeoRoundKind; scope: string }> {
  return [...GEO_STAGE_ORDER, ...geoCityRoundRegions(map).map((r) => ({ kind: 'cities' as const, scope: r.id }))];
}

/** Each province's city round (fame order) and where it stands. */
export function geoProvinceRounds(results: GeoRoundResult[], today: string, map: ChinaMap = CHINA_MAP): GeoStageStatus[] {
  return geoCityRoundRegions(map).map((r) => geoStageStatus(results, 'cities', r.id, today));
}

/** Worth playing now: a review is due, or it isn't known yet and hasn't had its perfect round today. */
export function isGeoStageSuggested(s: GeoStageStatus): boolean {
  return s.state === 'due' || ((s.state === 'new' || s.state === 'learning') && !s.perfectToday);
}

/**
 * What to play now: the first stage in order (the provinces, the major cities, the second tier, the other capitals,
 * then each province's cities by fame) that is due for review or not known yet (and not perfect today already).
 * Null = nothing left for today.
 */
export function geoSuggestedStage(results: GeoRoundResult[], today: string, map: ChinaMap = CHINA_MAP): GeoStageStatus | null {
  for (const st of geoAllStages(map)) {
    const s = geoStageStatus(results, st.kind, st.scope, today);
    if (isGeoStageSuggested(s)) return s;
  }
  return null;
}

/** Better = more named without a hint, then more named at all, then fewer hints. */
export function isBetterGeoResult(a: GeoRoundResult, b: GeoRoundResult | null): boolean {
  if (!b) return true;
  if (a.unaided.length !== b.unaided.length) return a.unaided.length > b.unaided.length;
  const an = a.unaided.length + a.hinted.length;
  const bn = b.unaided.length + b.hinted.length;
  if (an !== bn) return an > bn;
  return a.hints < b.hints;
}

/** Merges result lists by id (the device's and the server's), newest first. */
export function mergeGeoResults(...lists: GeoRoundResult[][]): GeoRoundResult[] {
  const byId = new Map<string, GeoRoundResult>();
  for (const list of lists) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => b.finished_at - a.finished_at || (a.id < b.id ? -1 : 1));
}
