/**
 * Admin: calibrating the tone check (docs/STUDY_SESSION.md "Tone check" → "Calibration";
 * services/pronunciation/calibration.ts). Behind adminMiddleware (403 for anyone else); the MCP tools
 * `tone_check_calibrate` and `tone_check_stats` call these.
 *
 * - POST /api/admin/tone-check/calibrate { sample?, dry_run? } → { plan, run_id, sample_preview }
 *     picks ~200 (≤ 300) of our MiniMax clips spread across tone patterns and queues them for Azure scoring
 *     (recording-check-queue, paced by the shared F0 guards); refused with `plan.skipped` when the run would take
 *     the month's Azure audio past 60% of the budget. dry_run = plan only, nothing sent.
 * - GET  /api/admin/tone-check/calibrate/:runId               → { run } progress
 * - GET  /api/admin/tone-check/stats?since=&user=&run=          → native-clip vs real-take score distributions per
 *     tone / position / what follows, the current lines, the suggested ones and each side's Fussy fail rate.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { adminMiddleware } from '../middleware/auth';
import { resolveUserRef } from '../services/admin/inspect';
import { calibrationRunView, DEFAULT_CALIBRATION_SAMPLE, MAX_CALIBRATION_SAMPLE, startCalibration, toneCheckStats } from '../services/pronunciation/calibration';

const routes = new Hono<{ Bindings: Env }>();
routes.use('/admin/tone-check/*', adminMiddleware);

routes.post('/admin/tone-check/calibrate', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { sample?: unknown; dry_run?: unknown };
  const n = body.sample == null ? DEFAULT_CALIBRATION_SAMPLE : Number(body.sample);
  if (!Number.isFinite(n) || n < 1) return c.json({ error: `sample must be 1–${MAX_CALIBRATION_SAMPLE}` }, 400);
  const out = await startCalibration(c.env, c.get('user').id, { sample: Math.min(MAX_CALIBRATION_SAMPLE, n), dryRun: body.dry_run === true });
  return c.json({ dry_run: body.dry_run === true, ...out }, out.run_id ? 202 : 200);
});

routes.get('/admin/tone-check/calibrate/:runId', async (c) => {
  const run = await calibrationRunView(c.env.DB, c.req.param('runId'));
  if (!run) return c.json({ error: 'No such run' }, 404);
  return c.json({ run });
});

routes.get('/admin/tone-check/stats', async (c) => {
  const userRef = (c.req.query('user') || '').trim();
  let userId: string | null = null;
  if (userRef) {
    const u = await resolveUserRef(c.env.DB, userRef);
    if (!u) return c.json({ error: 'No such user' }, 404);
    userId = u.id;
  }
  const sinceRaw = (c.req.query('since') || '').trim();
  let since: string | null = null;
  if (sinceRaw) {
    const days = /^(\d+)d$/.exec(sinceRaw);
    const t = days ? Date.now() - Number(days[1]) * 86_400_000 : Date.parse(sinceRaw);
    if (!Number.isFinite(t)) return c.json({ error: 'since must be a date or "Nd"' }, 400);
    since = new Date(t).toISOString();
  }
  c.header('Cache-Control', 'no-store');
  return c.json(await toneCheckStats(c.env.DB, { since, userId, runId: (c.req.query('run') || '').trim() || null }));
});

export default routes;
