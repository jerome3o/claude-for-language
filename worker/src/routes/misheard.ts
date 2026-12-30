/**
 * 👂 Things you misheard (docs/TONES.md "Things you misheard"). Mounted under /api after the auth middleware.
 *
 *   GET  /me/misheard → { pairs, answers }              the user's own (removed pairs with deleted: true)
 *   POST /me/misheard { pairs?, answers? } → { accepted, rejected }   the devices' upload; idempotent by client id
 *   POST /me/misheard/prepare { heard, said_english?, sentence_id?, only? } → { voice, english }   a new comparison: the
 *        voice of that sentence's clip and what the misheard one means (one small Haiku call; cost guard `ai`).
 *        only = 'voice' | 'english': just that one (the other is null), so the audio needn't wait for the English
 */
import { Hono } from 'hono';
import { MISHEARD_MAX_CHARS } from '../../../shared/misheard';
import { MISHEARD_MAX_PER_REQUEST, addMisheard, listMisheard, misheardEnglish, misheardVoice } from '../services/misheard';
import type { Env } from '../types';

const misheard = new Hono<{ Bindings: Env }>();

misheard.get('/me/misheard', async (c) => c.json(await listMisheard(c.env.DB, c.get('user').id)));

misheard.post('/me/misheard', async (c) => {
  const body = await c.req.json<{ pairs?: unknown; answers?: unknown }>().catch(() => null);
  const pairs = Array.isArray(body?.pairs) ? body!.pairs : [];
  const answers = Array.isArray(body?.answers) ? body!.answers : [];
  const count = pairs.length + answers.length;
  if (count === 0) return c.json({ error: 'Send pairs or answers' }, 400);
  if (count > MISHEARD_MAX_PER_REQUEST) return c.json({ error: `At most ${MISHEARD_MAX_PER_REQUEST} at a time` }, 400);
  return c.json(await addMisheard(c.env.DB, c.get('user').id, pairs, answers));
});

misheard.post('/me/misheard/prepare', async (c) => {
  const body = await c.req.json<{ heard?: unknown; said_english?: unknown; sentence_id?: unknown; only?: unknown }>().catch(() => null);
  const heard = typeof body?.heard === 'string' ? body.heard.trim() : '';
  if (!heard || Array.from(heard).length > MISHEARD_MAX_CHARS) return c.json({ error: 'heard is required' }, 400);
  const saidEnglish = typeof body?.said_english === 'string' ? body.said_english.trim().slice(0, 600) || null : null;
  const sentenceId = typeof body?.sentence_id === 'string' ? body.sentence_id : null;
  const [voice, english] = await Promise.all([
    body?.only === 'english' ? null : misheardVoice(c.env.DB, c.get('user').id, sentenceId),
    body?.only === 'voice' ? null : misheardEnglish(c.env, heard, saidEnglish),
  ]);
  return c.json({ voice, english });
});

export default misheard;
