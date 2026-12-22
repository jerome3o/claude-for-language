/**
 * 🗺️ China map — a round result on the wire (POST /api/me/geography/results; migration 0197 `geography_results`).
 * `cleanGeoResult` is the server's gate: a malformed result is rejected (the device drops it), never half-stored.
 */
import { CHINA_MAP, type ChinaMap } from './data';
import { GEO_SCOPE_CHINA, geoRoundPlaces } from './round';
import { isGeoNationalStage } from './stages';
import type { GeoRoundResult } from './progress';

export const GEO_RESULTS_MAX_PER_REQUEST = 200;

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function idList(raw: unknown, allowed: Set<string>): string[] | null {
  if (!Array.isArray(raw) || raw.length > allowed.size) return null;
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string' || !allowed.has(v) || out.includes(v)) return null;
    out.push(v);
  }
  return out;
}

function ms(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 1_500_000_000_000 && raw < 4_000_000_000_000 ? Math.round(raw) : null;
}

/** The result if it is well formed (known kind, scope and places; sane times), else null. */
export function cleanGeoResult(raw: unknown, map: ChinaMap = CHINA_MAP): GeoRoundResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !ID_RE.test(r.id)) return null;
  // provinces / cities since the start; national (the national-dots stages) since Dec 2026 — old rows stay valid.
  if (r.kind !== 'provinces' && r.kind !== 'cities' && r.kind !== 'national') return null;
  const scope = r.kind === 'provinces' ? GEO_SCOPE_CHINA : r.scope;
  if (typeof scope !== 'string' || (r.kind === 'provinces' && r.scope !== GEO_SCOPE_CHINA)) return null;
  if (r.kind === 'national' && !isGeoNationalStage(scope)) return null;
  let places;
  try {
    places = geoRoundPlaces(r.kind, scope, map);
  } catch {
    return null;
  }
  if (places.length === 0) return null;
  const allowed = new Set(places.map((p) => p.id));
  const required = places.filter((p) => !p.bonus).length;
  if (typeof r.study_day !== 'string' || !DAY_RE.test(r.study_day)) return null;
  const started = ms(r.started_at);
  const finished = ms(r.finished_at);
  if (started === null || finished === null || finished < started) return null;
  const unaided = idList(r.unaided, allowed);
  const hinted = idList(r.hinted, allowed);
  const missed = idList(r.missed, allowed);
  const bonus = idList(r.bonus, allowed);
  if (!unaided || !hinted || !missed || !bonus) return null;
  const hints = typeof r.hints === 'number' && Number.isInteger(r.hints) && r.hints >= 0 && r.hints <= 10_000 ? r.hints : null;
  if (hints === null || typeof r.gave_up !== 'boolean') return null;
  const via = r.via === 'call' ? 'call' : 'solo';
  const client = r.client === 'lab' ? 'lab' : r.client === 'server' ? 'server' : 'web';
  return {
    id: r.id,
    kind: r.kind,
    scope,
    study_day: r.study_day,
    started_at: started,
    finished_at: finished,
    total: required,
    unaided,
    hinted,
    missed,
    bonus,
    hints,
    gave_up: r.gave_up,
    via,
    client,
  };
}
