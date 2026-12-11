/**
 * 🎧 Tone ear (docs/TONES.md). Mounted under /api after the auth middleware. Everything else about the drill runs
 * on the device (his notes and clips, the round, his answers); this only serves the In a sentence frames.
 *
 *   GET  /tone-ear/sentences → { sets: ToneSentenceSet[], pending }   every ready group's sentences
 *   POST /tone-ear/sentences → { sets, pending, queued }               opening Tone ear: queue the groups without
 *        sentences (at most TONE_SENTENCE_DAILY_CAP a day; cost guard `ai`), then the same answer
 *
 *   POST /me/tone-ear/answers { answers: ToneEarAnswer[] } → { accepted, stored, rejected }   the devices' outbox
 *        (idempotent by client id, at most TONE_ANSWERS_MAX_PER_REQUEST; services/tone-ear-answers.ts)
 *   GET  /me/tone-ear/answers?since=&limit=&mode=&kind= → { answers (newest first), more, day_rollover_hour }
 *        (the MCP tool get_my_tone_ear_results; since = ms or an ISO time; limit ≤ TONE_ANSWERS_PAGE_MAX)
 *
 * E2E_TEST_MODE: the queued groups are written at once by the stand-in (services/tone-ear.ts), checked first.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { planToneSentences, runToneSentenceJob, toneSentenceRows, toneSentenceSets } from '../services/tone-ear';
import { trackServer } from '../services/analytics/server-events';
import { TONE_ANSWERS_MAX_PER_REQUEST, addToneAnswers, listToneAnswers, parseSince } from '../services/tone-ear-answers';
import { dayRolloverHour } from '../../../shared/study/studyDay';

const toneEar = new Hono<{ Bindings: Env }>();

toneEar.get('/tone-ear/sentences', async (c) => {
  const userId = c.get('user').id;
  return c.json(toneSentenceSets(await toneSentenceRows(c.env.DB, userId)));
});

toneEar.post('/tone-ear/sentences', async (c) => {
  const userId = c.get('user').id;
  const e2e = c.env.E2E_TEST_MODE === 'true';
  let queued: string[] = [];
  try {
    queued = await planToneSentences(c.env, userId, Date.now(), e2e ? async (msg) => void (await runToneSentenceJob(c.env, msg)) : undefined);
  } catch (error) {
    // The sentences are a bonus: the drill works without them.
    console.error('[tone-ear] plan failed', error instanceof Error ? error.message : error);
  }
  if (queued.length) void trackServer('tone_ear.sentences_queued', { count: queued.length }, { env: c.env }).catch(() => undefined);
  return c.json({ ...toneSentenceSets(await toneSentenceRows(c.env.DB, userId)), queued: queued.length });
});

toneEar.post('/me/tone-ear/answers', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ answers?: unknown }>().catch(() => null);
  const answers = Array.isArray(body?.answers) ? body!.answers : null;
  if (!answers || answers.length === 0) return c.json({ error: 'Send answers' }, 400);
  if (answers.length > TONE_ANSWERS_MAX_PER_REQUEST) return c.json({ error: `At most ${TONE_ANSWERS_MAX_PER_REQUEST} answers at a time` }, 400);
  const result = await addToneAnswers(c.env.DB, userId, answers);
  if (result.stored > 0) {
    void trackServer('tone_ear.answers_uploaded', { count: result.stored, rejected: result.rejected.length }, { env: c.env, userId }).catch(() => undefined);
  }
  return c.json(result);
});

toneEar.get('/me/tone-ear/answers', async (c) => {
  const userId = c.get('user').id;
  const rawSince = c.req.query('since');
  const since = parseSince(rawSince);
  if (rawSince && since === null) return c.json({ error: 'since must be ms since the epoch or an ISO time' }, 400);
  const limitRaw = c.req.query('limit');
  const limit = limitRaw ? Number(limitRaw) : undefined;
  if (limit !== undefined && !Number.isFinite(limit)) return c.json({ error: 'limit must be a number' }, 400);
  const page = await listToneAnswers(c.env.DB, userId, { since, limit, mode: c.req.query('mode') || null, kind: c.req.query('kind') || null });
  const user = await c.env.DB.prepare('SELECT day_rollover_hour FROM users WHERE id = ?').bind(userId).first<{ day_rollover_hour: number | null }>().catch(() => null);
  return c.json({ ...page, day_rollover_hour: dayRolloverHour(user?.day_rollover_hour ?? null) });
});

export default toneEar;
