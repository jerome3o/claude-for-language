/**
 * Rewrite the caller's card explanations (notes.fun_facts, shown as "Explanation") in plain
 * reference style — services/explanation-rewrite.ts. Mounted under /api in index.ts; cost guard
 * group `jobs`. MCP: rewrite_card_explanations.
 *
 *   POST /api/me/notes/rewrite-explanations { dry_run? = true, deck_id?, limit? (200, ≤ 1000), note_ids? }
 *     dry run → { dry_run: true, matched, selected, sample: [{ note_id, hanzi, before, after }] (≤ 10), estimate_usd }
 *     apply   → 202 { job, matched, existing } (200 with existing: true while a run of the caller's is going)
 *   GET  /api/me/notes/rewrite-explanations/:jobId → { job: { status, done, total, changed, skipped, cost_usd, … } }
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { RewriteError, getRewriteJob, rewriteDryRun, startRewriteJob, type RewriteSelection } from '../services/explanation-rewrite';

export const explanationRewriteRoutes = new Hono<{ Bindings: Env }>();

interface Body {
  dry_run?: unknown;
  deck_id?: unknown;
  limit?: unknown;
  note_ids?: unknown;
}

/** The request's selection, or the reason it is unusable. Pure; exported for tests. */
export function pickRewriteRequest(body: Body): { dryRun: boolean; sel: RewriteSelection } | { error: string } {
  if (body.dry_run !== undefined && typeof body.dry_run !== 'boolean') return { error: 'dry_run must be true or false' };
  if (body.deck_id !== undefined && body.deck_id !== null && typeof body.deck_id !== 'string') return { error: 'deck_id must be a string' };
  if (body.limit !== undefined && body.limit !== null && (typeof body.limit !== 'number' || !Number.isFinite(body.limit) || body.limit < 1)) {
    return { error: 'limit must be a positive number (at most 1000)' };
  }
  if (body.note_ids !== undefined && body.note_ids !== null) {
    if (!Array.isArray(body.note_ids) || body.note_ids.some((id) => typeof id !== 'string' || !id)) return { error: 'note_ids must be a list of note ids' };
    if (body.note_ids.length > 1000) return { error: 'at most 1000 note_ids' };
  }
  return {
    dryRun: body.dry_run !== false,
    sel: {
      deckId: (body.deck_id as string | undefined) || null,
      limit: (body.limit as number | undefined) ?? undefined,
      noteIds: (body.note_ids as string[] | undefined) ?? null,
    },
  };
}

explanationRewriteRoutes.post('/me/notes/rewrite-explanations', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<Body>().catch(() => ({} as Body));
  const req = pickRewriteRequest(body);
  if ('error' in req) return c.json({ error: req.error }, 400);
  try {
    if (req.dryRun) return c.json(await rewriteDryRun(c.env, userId, req.sel));
    const started = await startRewriteJob(c.env, userId, req.sel, c.executionCtx);
    return c.json(started, started.existing ? 200 : 202);
  } catch (err) {
    if (err instanceof RewriteError) return c.json({ error: err.message }, err.status);
    throw err;
  }
});

explanationRewriteRoutes.get('/me/notes/rewrite-explanations/:jobId', async (c) => {
  const job = await getRewriteJob(c.env.DB, c.get('user').id, c.req.param('jobId'));
  if (!job) return c.json({ error: 'Job not found' }, 404);
  return c.json({ job });
});
