/**
 * Instant feedback (docs/INSTANT_FEEDBACK.md): Jev's ~0.1 s read of something the learner said / wrote.
 *
 *   POST /api/instant-feedback  { surface, answer, input?, words?, task?, prompt_en?, model_answer?, model_pinyin?,
 *                                 exercise_type?, focus?, hints? }
 *     → 200 { result: { route, flags, signals } | null, issues?, cached, ms, reason? }
 *       (`issues` on surface coach_check: P(yes) per issue type — shared/instant-feedback/issues.ts)   (null = no key / Jev failed: show nothing extra)
 *     → 400 { error, problems }
 *
 *   POST /api/instant-feedback/explain  { …the same request, pill, review?: { agree, note } }
 *     → 200 { reason, cached, ms }   a tapped pill's 1–2 line reason, specific to HIS answer (services/pill-reason.ts)
 *     → 400 { error, problems } · 503 { error, retryable: true } (busy / no key) · 502 { error, retryable: false }
 *
 * Mounted after the auth middleware; cost guard group `ai` (middleware/cost-guard.ts).
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { instantFeedback, pickInstantInput } from '../services/instant-feedback';
import { trackServer } from '../services/analytics/server-events';
import { explainPill, isPillId, pickPillReview } from '../services/pill-reason';
import { StructuredCallError } from '../services/structured-call';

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
  return c.json({ result: out.result, ...(out.issues ? { issues: out.issues } : {}), cached: out.cached, ms: out.ms, ...(out.reason ? { reason: out.reason } : {}) });
});

instant.post('/instant-feedback/explain', async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const picked = pickInstantInput(body);
  const problems = 'problems' in picked ? [...picked.problems] : [];
  if (!isPillId(body.pill)) problems.push('pill must be one of the instant pills');
  if (problems.length || 'problems' in picked || !isPillId(body.pill)) return c.json({ error: problems.join('; '), problems }, 400);
  const pill = body.pill;
  const fake = c.env.E2E_TEST_MODE === 'true';
  if (!fake && !c.env.ANTHROPIC_API_KEY) return c.json({ error: 'Claude isn’t set up on this server.', retryable: false }, 503);
  const started = Date.now();
  // The instant read he saw (cached for everyone — the pill's context): never a reason to fail.
  const read = await instantFeedback(c.env, picked.input).catch(() => null);
  const review = pickPillReview(body.review, pill);
  try {
    const { reason, cached } = await explainPill(c.env.DB, picked.input, read?.result ?? null, pill, review, { apiKey: c.env.ANTHROPIC_API_KEY ?? 'e2e', fake });
    void trackServer('server.pill_reason', { surface: picked.input.surface, pill, cached, ms: Date.now() - started, claude: review ? (review.agree ? 'agree' : 'disagree') : 'none' }).catch(() => undefined);
    return c.json({ reason, cached, ms: Date.now() - started });
  } catch (error) {
    console.error('[instant] pill reason failed:', error instanceof Error ? error.message : error);
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json({ error: retryable ? 'Claude is busy right now — try again in a moment.' : 'Claude couldn’t explain this one.', retryable }, retryable ? 503 : 502);
  }
});

export default instant;
