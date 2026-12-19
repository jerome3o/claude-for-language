/**
 * 🗺️ China map (docs/GEOGRAPHY.md):
 *
 *   POST /me/geography/results { results: GeoRoundResult[] } → { accepted, stored, rejected }   the devices' outbox
 *        (idempotent by client id, at most GEO_RESULTS_MAX_PER_REQUEST; services/geography.ts)
 *   GET  /me/geography/results → { results (map rounds, newest first), facts (Round 3), day_rollover_hour }   both apps'
 *        shared progress (an older app reads `results` only)
 *   POST /geography/fact-check { region, text } → { claims, summary }   Round 3's recall check (one model call; cost
 *        guard `ai`; services/geography-facts.ts) · 400 bad request · 503 { retryable } busy / not configured · 502 declined
 *
 * Only ever the signed-in user's own rows. The results paths are not costly (no model / TTS).
 * E2E_TEST_MODE: the fact check's deterministic stand-in, checked first.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { GEO_RESULTS_MAX_PER_REQUEST, addGeoResults, listGeoAll } from '../services/geography';
import { GeoFactCheckInputError, checkGeoFacts } from '../services/geography-facts';
import { StructuredCallError } from '../services/structured-call';
import { geoFactCheckSummary } from '../../../shared/geography';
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
  const { results, facts } = await listGeoAll(c.env.DB, userId);
  const user = await c.env.DB.prepare('SELECT day_rollover_hour FROM users WHERE id = ?').bind(userId).first<{ day_rollover_hour: number | null }>().catch(() => null);
  return c.json({ results, facts, day_rollover_hour: dayRolloverHour(user?.day_rollover_hour ?? null) });
});

geography.post('/geography/fact-check', async (c) => {
  const body = await c.req.json<{ region?: unknown; text?: unknown }>().catch(() => null);
  const region = typeof body?.region === 'string' ? body.region : '';
  const text = typeof body?.text === 'string' ? body.text : '';
  if (!region || !text.trim()) return c.json({ error: 'Send region and text' }, 400);
  const fake = c.env.E2E_TEST_MODE === 'true';
  if (!fake && !c.env.ANTHROPIC_API_KEY) return c.json({ error: 'The fact check needs Claude, which isn’t set up on this server.', retryable: false }, 503);
  try {
    const check = await checkGeoFacts(c.env, region, text);
    return c.json({ ...check, summary: geoFactCheckSummary([check]) });
  } catch (error) {
    if (error instanceof GeoFactCheckInputError) return c.json({ error: error.message }, 400);
    console.error('[geography] fact check failed:', error instanceof Error ? error.message : error);
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json({ error: retryable ? 'Couldn’t check that right now — try again in a moment.' : 'Couldn’t check that one.', retryable }, retryable ? 503 : 502);
  }
});

export default geography;
