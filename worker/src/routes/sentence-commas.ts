/**
 * Admin: putting clause commas back into stored example sentences (services/sentence-commas/job.ts,
 * docs/AUDIO.md "Putting the commas back"). Behind adminMiddleware; cost guard group `jobs` (the POST starts a
 * Claude job). MCP: repair_sentence_commas / repair_sentence_commas_status.
 *
 *   POST /api/admin/sentence-commas/runs { scope: "<user id or email>" | "all", dry_run? = true, limit? }
 *     → 202 { run, existing: false } — or 200 { run, existing: true } while another run is still going.
 *       dry run: `limit` = how many Claude candidates go into the before / after sample (20, ≤ 50);
 *       real run: `limit` = at most this many sentences worked on (300, ≤ 5000).
 *   GET  /api/admin/sentence-commas/runs/:id → { run }
 *   GET  /api/admin/sentence-commas/runs → { runs } (the last 10)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { adminMiddleware } from '../middleware/auth';
import { resolveUserRef } from '../services/admin/inspect';
import { CommaRunError, getCommaRun, listCommaRuns, startCommaRun } from '../services/sentence-commas/job';

export const sentenceCommaRoutes = new Hono<{ Bindings: Env }>();

interface Body {
  scope?: unknown;
  dry_run?: unknown;
  limit?: unknown;
}

/** The request, or why it is unusable. Pure; exported for tests. */
export function pickCommaRunRequest(body: Body): { scope: string; dryRun: boolean; limit: number | undefined } | { error: string } {
  if (typeof body.scope !== 'string' || !body.scope.trim()) return { error: 'scope is required: a user id or email, or "all"' };
  if (body.dry_run !== undefined && typeof body.dry_run !== 'boolean') return { error: 'dry_run must be true or false' };
  if (body.limit !== undefined && body.limit !== null && (typeof body.limit !== 'number' || !Number.isFinite(body.limit) || body.limit < 1)) {
    return { error: 'limit must be a positive number' };
  }
  return { scope: body.scope.trim(), dryRun: body.dry_run !== false, limit: (body.limit as number | undefined) ?? undefined };
}

sentenceCommaRoutes.post('/admin/sentence-commas/runs', adminMiddleware, async (c) => {
  const body = await c.req.json<Body>().catch(() => ({} as Body));
  const req = pickCommaRunRequest(body);
  if ('error' in req) return c.json({ error: req.error }, 400);
  let scopeUserId: string | null = null;
  if (req.scope.toLowerCase() !== 'all') {
    const ref = await resolveUserRef(c.env.DB, req.scope);
    if (!ref) return c.json({ error: 'User not found' }, 404);
    scopeUserId = ref.id;
  }
  try {
    const started = await startCommaRun(c.env, c.get('user').id, { scopeUserId, dryRun: req.dryRun, limit: req.limit }, c.executionCtx);
    return c.json(started, started.existing ? 200 : 202);
  } catch (err) {
    if (err instanceof CommaRunError) return c.json({ error: err.message }, err.status);
    throw err;
  }
});

sentenceCommaRoutes.get('/admin/sentence-commas/runs', adminMiddleware, async (c) => {
  return c.json({ runs: await listCommaRuns(c.env.DB) });
});

sentenceCommaRoutes.get('/admin/sentence-commas/runs/:id', adminMiddleware, async (c) => {
  const run = await getCommaRun(c.env.DB, c.req.param('id') ?? '');
  if (!run) return c.json({ error: 'Run not found' }, 404);
  return c.json({ run });
});
