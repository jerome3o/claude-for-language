/**
 * 🗺️ China map (docs/GEOGRAPHY.md):
 *
 *   POST /me/geography/results { results: GeoRoundResult[] } → { accepted, stored, rejected }   the devices' outbox
 *        (idempotent by client id, at most GEO_RESULTS_MAX_PER_REQUEST; services/geography.ts)
 *   GET  /me/geography/results → { results (newest first), day_rollover_hour }   both apps' shared progress
 *
 * Only ever the signed-in user's own rows. Not a costly path (no model / TTS).
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { GEO_RESULTS_MAX_PER_REQUEST, addGeoResults, listGeoResults } from '../services/geography';
import { trackServer } from '../services/analytics/server-events';
import { dayRolloverHour } from '../../../shared/study/studyDay';

const geography = new Hono<{ Bindings: Env }>();

geography.post('/me/geography/results', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ results?: unknown }>().catch(() => null);
  const results = Array.isArray(body?.results) ? body!.results : null;
  if (!results || results.length === 0) return c.json({ error: 'Send results' }, 400);
  if (results.length > GEO_RESULTS_MAX_PER_REQUEST) return c.json({ error: `At most ${GEO_RESULTS_MAX_PER_REQUEST} results at a time` }, 400);
  const out = await addGeoResults(c.env.DB, userId, results);
  if (out.stored > 0) {
    void trackServer('geography.results_uploaded', { count: out.stored, rejected: out.rejected.length }, { env: c.env, userId }).catch(() => undefined);
  }
  return c.json(out);
});

geography.get('/me/geography/results', async (c) => {
  const userId = c.get('user').id;
  const results = await listGeoResults(c.env.DB, userId);
  const user = await c.env.DB.prepare('SELECT day_rollover_hour FROM users WHERE id = ?').bind(userId).first<{ day_rollover_hour: number | null }>().catch(() => null);
  return c.json({ results, day_rollover_hour: dayRolloverHour(user?.day_rollover_hour ?? null) });
});

export default geography;
