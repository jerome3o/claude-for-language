/**
 * 🗺️ China map — results, mastery and unlocks (docs/GEOGRAPHY.md "Progress"). A finished round becomes a
 * `GeoRoundResult` (kept on the device, uploaded by the outbox to POST /api/me/geography/results, shared by the web
 * and the Lab app). Mastery is per scope: every needed place named without a hint on GEO_MASTERY_DAYS different study
 * days (shared/study/studyDay.ts — the device stamps the day it was played). Mastering the provinces opens the first
 * city round in fame order; mastering a province's cities opens the next one. Lab port parity-tested.
 */
import { CHINA_MAP, geoCityRoundRegions, type ChinaMap } from './data';
import { GEO_SCOPE_CHINA, geoRoundSummary, type GeoRound, type GeoRoundKind } from './round';

export const GEO_MASTERY_DAYS = 3;

export interface GeoRoundResult {
  /** A client UUID (the upload is idempotent by it). */
  id: string;
  kind: GeoRoundKind;
  /** 'china' or the province's id. */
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

function scopeKey(kind: GeoRoundKind, scope: string): string {
  return kind === 'provinces' ? `provinces:${GEO_SCOPE_CHINA}` : `cities:${scope}`;
}

/** The distinct study days with a perfect round of this scope, oldest first. */
export function geoPerfectDays(results: GeoRoundResult[], kind: GeoRoundKind, scope: string): string[] {
  const key = scopeKey(kind, scope);
  const days = new Set<string>();
  for (const r of results) if (scopeKey(r.kind, r.scope) === key && isPerfectGeoResult(r)) days.add(r.study_day);
  return [...days].sort();
}

export function isGeoScopeMastered(results: GeoRoundResult[], kind: GeoRoundKind, scope: string): boolean {
  return geoPerfectDays(results, kind, scope).length >= GEO_MASTERY_DAYS;
}

export type GeoUnlock = 'locked' | 'open' | 'mastered';

export interface GeoCityRoundStatus {
  region: string;
  status: GeoUnlock;
  /** Perfect days so far (towards GEO_MASTERY_DAYS). */
  perfectDays: number;
  /** Rounds played. */
  played: number;
}

/**
 * The city rounds in unlock (fame) order. All locked until the provinces are mastered; then the mastered ones, the
 * first not yet mastered (open) and any played before (open: a tutor may have picked it in a lesson); the rest locked.
 */
export function geoCityRounds(results: GeoRoundResult[], map: ChinaMap = CHINA_MAP): GeoCityRoundStatus[] {
  const provincesDone = isGeoScopeMastered(results, 'provinces', GEO_SCOPE_CHINA);
  let openedNext = false;
  return geoCityRoundRegions(map).map((r) => {
    const perfectDays = geoPerfectDays(results, 'cities', r.id).length;
    const played = results.filter((x) => x.kind === 'cities' && x.scope === r.id).length;
    let status: GeoUnlock;
    if (perfectDays >= GEO_MASTERY_DAYS) status = 'mastered';
    else if (played > 0) status = 'open';
    else if (provincesDone && !openedNext) status = 'open';
    else status = 'locked';
    if (status === 'open' && perfectDays < GEO_MASTERY_DAYS && provincesDone) openedNext = true;
    return { region: r.id, status, perfectDays, played };
  });
}

export interface GeoScopeProgress {
  perfectDays: number;
  mastered: boolean;
  played: number;
  /** Today's best: most named unaided, then fewest hints. */
  today: GeoRoundResult | null;
  /** The last round played. */
  last: GeoRoundResult | null;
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

export function geoScopeProgress(results: GeoRoundResult[], kind: GeoRoundKind, scope: string, today: string): GeoScopeProgress {
  const key = scopeKey(kind, scope);
  const mine = results.filter((r) => scopeKey(r.kind, r.scope) === key).sort((a, b) => a.finished_at - b.finished_at);
  let best: GeoRoundResult | null = null;
  for (const r of mine) if (r.study_day === today && isBetterGeoResult(r, best)) best = r;
  const perfectDays = geoPerfectDays(results, kind, scope).length;
  return { perfectDays, mastered: perfectDays >= GEO_MASTERY_DAYS, played: mine.length, today: best, last: mine[mine.length - 1] ?? null };
}

/** Merges result lists by id (the device's and the server's), newest first. */
export function mergeGeoResults(...lists: GeoRoundResult[][]): GeoRoundResult[] {
  const byId = new Map<string, GeoRoundResult>();
  for (const list of lists) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => b.finished_at - a.finished_at || (a.id < b.id ? -1 : 1));
}
