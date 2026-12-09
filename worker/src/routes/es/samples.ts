/**
 * GET /api/es-voice-samples/<voice>.mp3 — the Spanish app's voice samples (docs/SPANISH_APP.md
 * "Audio"): one fixed Spain-life line per es-ES voice, so the admin can play them or pass the link
 * on. Public (mounted before the auth middleware): nobody's data, only the three voice ids, made by
 * GET /api/es/voices/samples (admin). Not served by /api/audio/* (its allowlist stays as it was).
 */
import { Hono } from 'hono';
import type { Env } from '../../types';
import { parseEsVoice } from '@shared/es/voices';
import { esVoiceSampleKey } from '../../services/es/tts';
import { applyStoredFileHeaders } from '../../services/stored-file-headers';

const samples = new Hono<{ Bindings: Env }>();

samples.get('/:file', async (c) => {
  const m = /^(.+)\.mp3$/.exec(c.req.param('file'));
  const voice = m ? parseEsVoice(m[1]) : null;
  if (!voice) return c.json({ error: 'Not found' }, 404);
  const obj = await c.env.AUDIO_BUCKET.get(esVoiceSampleKey(voice));
  if (!obj) return c.json({ error: 'Not made yet (GET /api/es/voices/samples as an admin)' }, 404);
  const headers = new Headers();
  applyStoredFileHeaders(headers, { contentType: 'audio/mpeg' });
  headers.set('Cache-Control', 'public, max-age=3600');
  return new Response(obj.body, { headers });
});

export default samples;
