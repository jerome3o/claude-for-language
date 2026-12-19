/**
 * 🗺️ China map results on the server (migration 0197 `geography_results`; docs/GEOGRAPHY.md "Progress"): the devices
 * upload each finished round through their offline outbox; this stores them idempotently by client id and hands them
 * back so the web and the Lab app share one progress. Pure D1; no model calls (not a costly path).
 */
import { GEO_RESULTS_MAX_PER_REQUEST, cleanGeoResult, type GeoRoundResult } from '../../../shared/geography';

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
  const clean: GeoRoundResult[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const r = cleanGeoResult(item);
    if (r && r.finished_at <= now + FUTURE_SLACK_MS) {
      if (!seen.has(r.id)) clean.push(r);
      seen.add(r.id);
    } else if (item && typeof (item as { id?: unknown }).id === 'string') {
      rejected.push(String((item as { id: string }).id).slice(0, 64));
    }
  }
  let stored = 0;
  for (const part of chunks(clean, 40)) {
    const results = await db.batch(part.map((r) =>
      db
        .prepare(
          `INSERT INTO geography_results (user_id, id, kind, scope, study_day, started_at, finished_at, payload_json, via, client)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id, id) DO NOTHING`,
        )
        .bind(
          userId, r.id, r.kind, r.scope, r.study_day, r.started_at, r.finished_at,
          JSON.stringify({ total: r.total, unaided: r.unaided, hinted: r.hinted, missed: r.missed, bonus: r.bonus, hints: r.hints, gave_up: r.gave_up }),
          r.via, r.client,
        ),
    ));
    for (const res of results) stored += res.meta?.changes ?? 0;
  }
  return { accepted: clean.map((r) => r.id), stored, rejected };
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

/** The user's own results, newest first (a row that no longer validates — a place renamed — is skipped). */
export async function listGeoResults(db: D1Database, userId: string): Promise<GeoRoundResult[]> {
  const { results } = await db
    .prepare(
      `SELECT id, kind, scope, study_day, started_at, finished_at, payload_json, via, client
         FROM geography_results WHERE user_id = ? ORDER BY finished_at DESC, id LIMIT ?`,
    )
    .bind(userId, GEO_RESULTS_LIST_MAX)
    .all<Row>();
  const out: GeoRoundResult[] = [];
  for (const row of results ?? []) {
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(row.payload_json) as Record<string, unknown>;
    } catch {
      continue;
    }
    const r = cleanGeoResult({ ...payload, id: row.id, kind: row.kind, scope: row.scope, study_day: row.study_day, started_at: row.started_at, finished_at: row.finished_at, via: row.via, client: row.client });
    if (r) out.push(r);
  }
  return out;
}
