/**
 * 🎧 Tone ear (docs/TONES.md). Mounted under /api after the auth middleware. Everything else about the drill runs
 * on the device (his notes and clips, the round, his answers); this only serves the In a sentence frames.
 *
 *   GET  /tone-ear/sentences → { sets: ToneSentenceSet[], pending }   every ready group's sentences
 *   POST /tone-ear/sentences → { sets, pending, queued }               opening Tone ear: queue the groups without
 *        sentences (at most TONE_SENTENCE_DAILY_CAP a day; cost guard `ai`), then the same answer
 *
 * E2E_TEST_MODE: the queued groups are written at once by the stand-in (services/tone-ear.ts), checked first.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { planToneSentences, runToneSentenceJob, toneSentenceRows, toneSentenceSets } from '../services/tone-ear';
import { trackServer } from '../services/analytics/server-events';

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

export default toneEar;
