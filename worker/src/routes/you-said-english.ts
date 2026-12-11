/**
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"; shared/study/youSaidEnglish.ts).
 *
 *   POST /api/you-said/english  { text }  — what was heard in a spoken take (a sentence)
 *     → 200 { translation, alternative: string | null, cached }
 *     → 400 { error }                       (no text / no Chinese)
 *     → 429 { error, code: 'rate_limited', retry_after }   (YOU_SAID_EN_PER_HOUR model calls an hour)
 *     → 503 { error, retryable: true } (busy / no key) · 502 { error, retryable: false } (declined)
 *
 * The E2E stand-in is checked FIRST (E2E_TEST_MODE), then the shared cache (a sentence anyone said before answers at
 * once and costs nothing), then the per-user hourly cap, then one small model call (services/you-said-english.ts).
 * Mounted after the auth middleware; cost guard group `ai` (middleware/cost-guard.ts).
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { allowYouSaidEnglish } from '../middleware/cost-guard';
import { trackServer } from '../services/analytics/server-events';
import { StructuredCallError } from '../services/structured-call';
import { cachedYouSaidEnglish, fakeYouSaidEnglish, pickYouSaidText, translateYouSaid } from '../services/you-said-english';

type AppEnv = { Bindings: Env };
const app = new Hono<AppEnv>();

app.post('/you-said/english', async (c) => {
  const picked = pickYouSaidText(await c.req.json().catch(() => ({})));
  if ('problem' in picked) return c.json({ error: picked.problem }, 400);
  const started = Date.now();
  // ids / enums / counts only (docs/ANALYTICS.md): never the text.
  const report = (outcome: 'shown' | 'failed' | 'rate_limited', cached: boolean, alternative = false) =>
    void trackServer('server.you_said_english', { outcome, cached, alternative, ms: Date.now() - started }).catch(() => undefined);

  if (c.env.E2E_TEST_MODE === 'true') {
    const out = fakeYouSaidEnglish(picked.text);
    report('shown', false, !!out.alternative);
    return c.json({ ...out, cached: false });
  }
  const hit = await cachedYouSaidEnglish(c.env.DB, picked.text);
  if (hit) {
    report('shown', true, !!hit.alternative);
    return c.json({ ...hit, cached: true });
  }
  if (!c.env.ANTHROPIC_API_KEY) return c.json({ error: 'Claude isn’t set up on this server.', retryable: false }, 503);
  const user = c.get('user') as { id: string };
  const now = Date.now();
  if (!(await allowYouSaidEnglish(c.env, user.id, now))) {
    report('rate_limited', false);
    const retryAfter = 3600 - Math.floor((now % 3_600_000) / 1000);
    c.header('Retry-After', String(retryAfter));
    return c.json({ error: 'Lots of translations this hour — try again a little later.', code: 'rate_limited', retry_after: retryAfter }, 429);
  }
  try {
    const out = await translateYouSaid(c.env.DB, picked.text, { apiKey: c.env.ANTHROPIC_API_KEY });
    report('shown', false, !!out.alternative);
    return c.json({ ...out, cached: false });
  } catch (error) {
    console.error('[you-said-en] translation failed:', error instanceof Error ? error.message : error);
    report('failed', false);
    if (error instanceof StructuredCallError && !error.retryable) return c.json({ error: 'Claude couldn’t translate this one.', retryable: false }, 502);
    return c.json({ error: 'Translation is busy right now — try again in a moment.', retryable: true }, 503);
  }
});

export default app;
