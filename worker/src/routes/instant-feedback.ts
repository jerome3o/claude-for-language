/**
 * Instant feedback (docs/INSTANT_FEEDBACK.md): Jev's ~0.1 s read of something the learner said / wrote.
 *
 *   POST /api/instant-feedback  { surface, answer, input?, words?, task?, prompt_en?, model_answer?, model_pinyin?,
 *                                 exercise_type?, focus?, hints? }
 *     → 200 { result: { route, flags, signals } | null, cached, ms, reason? }   (null = no key / Jev failed: show nothing extra)
 *     → 400 { error, problems }
 *
 * Mounted after the auth middleware; cost guard group `ai` (middleware/cost-guard.ts).
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { instantFeedback, pickInstantInput } from '../services/instant-feedback';
import { trackServer } from '../services/analytics/server-events';

type AppEnv = { Bindings: Env };
const instant = new Hono<AppEnv>();

instant.post('/instant-feedback', async (c) => {
  const picked = pickInstantInput(await c.req.json().catch(() => ({})));
  if ('problems' in picked) return c.json({ error: picked.problems.join('; '), problems: picked.problems }, 400);
  const out = await instantFeedback(c.env, picked.input);
  // ids / enums / counts only (docs/ANALYTICS.md): never the answer.
  void trackServer('server.instant_feedback', {
    surface: picked.input.surface,
    outcome: out.result?.route ?? 'none',
    flags: out.result?.flags.length ?? 0,
    cached: out.cached,
    ms: out.ms,
    ...(out.reason ? { reason: out.reason } : {}),
  }).catch(() => undefined);
  return c.json({ result: out.result, cached: out.cached, ms: out.ms, ...(out.reason ? { reason: out.reason } : {}) });
});

export default instant;
