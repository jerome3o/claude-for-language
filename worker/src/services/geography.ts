/**
 * 🗺️ China map results on the server (migration 0197 `geography_results`; docs/GEOGRAPHY.md "Progress"): the devices
 * upload each finished round — and Round 3's learn sessions / recall rounds (kind facts_learn / facts_recall) —
 * through their offline outbox; this stores them idempotently by client id (a later version of the same id, e.g. a
 * learn session with more facts said, replaces the earlier) and hands them back so the web and the Lab app share one
 * progress. Pure D1; no model calls (not a costly path).
 */
import {
  GEO_RESULTS_MAX_PER_REQUEST, cleanGeoFactsResult, cleanGeoResult, geoRoundResult, type GeoFactsResult, type GeoRoundResult,
} from '../../../shared/geography';
import { geoCallFactsTally, type ActivitySession } from '../../../shared/call-activities';
import { getStudyDayUser, userStudyDayKey } from './study-day';

export { GEO_RESULTS_MAX_PER_REQUEST };
/** At most this many results come back (newest first) — years of daily rounds. */
export const GEO_RESULTS_LIST_MAX = 5000;
/** A device clock a day ahead is believable; more is junk. */
const FUTURE_SLACK_MS = 24 * 3600_000;

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

export interface GeoUploadResult {
  accepted: string[];
  stored: number;
  rejected: string[];
}

export async function addGeoResults(db: D1Database, userId: string, raw: unknown[], now = Date.now()): Promise<GeoUploadResult> {
  const rejected: string[] = [];
  const rows: Array<{ id: string; kind: string; scope: string; study_day: string; started_at: number; finished_at: number; payload: unknown; via: string; client: string }> = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const kind = item && typeof item === 'object' ? (item as { kind?: unknown }).kind : null;
    const facts = kind === 'facts_learn' || kind === 'facts_recall' ? cleanGeoFactsResult(item) : null;
    const round = facts ? null : cleanGeoResult(item);
    const r = facts ?? round;
    if (r && r.finished_at <= now + FUTURE_SLACK_MS) {
      if (!seen.has(r.id)) {
        const payload = facts
          ? { facts: facts.facts, claims: facts.claims, accurate: facts.accurate, inaccurate: facts.inaccurate }
          : { total: round!.total, unaided: round!.unaided, hinted: round!.hinted, missed: round!.missed, bonus: round!.bonus, hints: round!.hints, gave_up: round!.gave_up };
        rows.push({ id: r.id, kind: r.kind, scope: r.scope, study_day: r.study_day, started_at: r.started_at, finished_at: r.finished_at, payload, via: r.via, client: r.client });
      }
      seen.add(r.id);
    } else if (item && typeof (item as { id?: unknown }).id === 'string') {
      rejected.push(String((item as { id: string }).id).slice(0, 64));
    }
  }
  let stored = 0;
  for (const part of chunks(rows, 40)) {
    const results = await db.batch(part.map((r) =>
      db
        .prepare(
          `INSERT INTO geography_results (user_id, id, kind, scope, study_day, started_at, finished_at, payload_json, via, client)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id, id) DO UPDATE SET finished_at = excluded.finished_at, payload_json = excluded.payload_json
           WHERE excluded.finished_at > geography_results.finished_at AND excluded.kind = geography_results.kind`,
        )
        .bind(userId, r.id, r.kind, r.scope, r.study_day, r.started_at, r.finished_at, JSON.stringify(r.payload), r.via, r.client),
    ));
    for (const res of results) stored += res.meta?.changes ?? 0;
  }
  return { accepted: rows.map((r) => r.id), stored, rejected };
}

interface Row {
  id: string;
  kind: string;
  scope: string;
  study_day: string;
  started_at: number;
  finished_at: number;
  payload_json: string;
  via: string;
  client: string | null;
}

/** The user's own map rounds and Round 3 results, newest first (a row that no longer validates — a place renamed — is skipped). */
export async function listGeoAll(db: D1Database, userId: string): Promise<{ results: GeoRoundResult[]; facts: GeoFactsResult[] }> {
  const { results } = await db
    .prepare(
      `SELECT id, kind, scope, study_day, started_at, finished_at, payload_json, via, client
         FROM geography_results WHERE user_id = ? ORDER BY finished_at DESC, id LIMIT ?`,
    )
    .bind(userId, GEO_RESULTS_LIST_MAX)
    .all<Row>();
  const rounds: GeoRoundResult[] = [];
  const facts: GeoFactsResult[] = [];
  for (const row of results ?? []) {
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(row.payload_json) as Record<string, unknown>;
    } catch {
      continue;
    }
    const whole = { ...payload, id: row.id, kind: row.kind, scope: row.scope, study_day: row.study_day, started_at: row.started_at, finished_at: row.finished_at, via: row.via, client: row.client };
    if (row.kind === 'facts_learn' || row.kind === 'facts_recall') {
      const f = cleanGeoFactsResult(whole);
      if (f) facts.push(f);
    } else {
      const r = cleanGeoResult(whole);
      if (r) rounds.push(r);
    }
  }
  return { results: rounds, facts };
}

/** The user's own map rounds, newest first. */
export async function listGeoResults(db: D1Database, userId: string): Promise<GeoRoundResult[]> {
  return (await listGeoAll(db, userId)).results;
}

/**
 * 🗺️ A China map round just finished in a call (the CallRoom, when a round reaches its reveal): kept in the NAMER's
 * own progress (the student, role a) as a round played `via: 'call'` — the same row a solo round makes, so mastery,
 * unlocks and Round 3's progress count it. Idempotent per session + round. Returns whether a row was written.
 */
export async function recordCallGeoRound(db: D1Database, session: ActivitySession, now = Date.now()): Promise<boolean> {
  const geo = session.spec.kind === 'geography' ? session.data.geo : undefined;
  if (!geo || session.phase !== 'reveal') return false;
  const userId = session.roles.a;
  const studyDay = userStudyDayKey(await getStudyDayUser(db, userId), now);
  const id = `call-${session.session_id}-${session.round}`.slice(0, 64);
  let result: GeoRoundResult | GeoFactsResult;
  if (geo.mode === 'facts') {
    const t = geoCallFactsTally(geo);
    result = {
      id, kind: 'facts_recall', scope: geo.scope, study_day: studyDay, started_at: geo.started_at, finished_at: Math.max(now, geo.started_at),
      facts: t.facts, claims: t.claims, accurate: t.accurate, inaccurate: t.inaccurate, via: 'call', client: 'server',
    };
  } else {
    if (!geo.round) return false;
    result = geoRoundResult(geo.round, { id, studyDay, client: 'server', via: 'call' });
  }
  const out = await addGeoResults(db, userId, [result], now);
  return out.accepted.includes(id);
}
