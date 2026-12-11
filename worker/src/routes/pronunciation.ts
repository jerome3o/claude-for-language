/**
 * The live tone check of a spoken answer (shared/pronunciation/toneCheck.ts; docs/STUDY_SESSION.md "Tone check").
 * Mounted under /api after auth.
 *
 *   POST /pronunciation/assess   multipart: `file` (the take, ≤ 2 MB), `reference` (the expected hanzi: the card's
 *                                word or the example he picked, ≤ 60 characters), `mode` (fussy | normal; else the
 *                                account's setting), `tones` (optional: the expected tone per Han character, "4 4 5",
 *                                0 = unknown — from the card's pinyin; neutral tones are never a tone problem)
 *                                → `{ checked: true, status, score, char_scores, mode, result: { pass, chars: [{ char,
 *                                score, issue, line, tone, initial_score, final_score }] } | null }` (char_scores carry
 *                                `initial_score` / `final_score` / `final_tone` when Azure gave phonemes) or
 *                                `{ checked: false, reason }`. Signed-in only; the result is the caller's own (no
 *                                one else's take can be named). Cost guard: `ai`.
 *   PUT  /profile/tone-check     { tone_check: 'fussy' | 'normal' | 'off' | null } → { tone_check, is_default }
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { isToneCheckMode, parseToneCheckTones, pickToneCheckUpdate, TONE_CHECK_MAX_REFERENCE } from '@shared/pronunciation/toneCheck';
import { hanChars } from '@shared/pinyin/wordSyllables';
import { liveAssess, type LiveAssessDeps } from '../services/pronunciation/live-assess';
import { getToneCheckMode, setToneCheckMode } from '../services/pronunciation/setting';
import { trackServer } from '../services/analytics/server-events';

/** A spoken answer is a few seconds: 2 MB is a minute of the Lab's 16 kHz WAV. */
export const MAX_ASSESS_BYTES = 2 * 1024 * 1024;

export function pronunciationRoutes(deps: LiveAssessDeps = {}) {
  const pronunciation = new Hono<{ Bindings: Env }>();

  pronunciation.post('/pronunciation/assess', async (c) => {
    const user = c.get('user');
    if (!user) return c.json({ error: 'Unauthorized' }, 401);
    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ error: 'multipart form expected' }, 400);
    const file = form.get('file') as unknown;
    if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) return c.json({ error: 'file is required' }, 400);
    const reference = String(form.get('reference') ?? '').trim();
    if (!reference || hanChars(reference).length === 0) return c.json({ error: 'reference (Chinese) is required' }, 400);
    if (Array.from(reference).length > TONE_CHECK_MAX_REFERENCE) return c.json({ error: 'reference is too long' }, 400);
    const bytes = new Uint8Array(await (file as Blob).arrayBuffer());
    if (bytes.byteLength === 0) return c.json({ error: 'The recording is empty' }, 400);
    if (bytes.byteLength > MAX_ASSESS_BYTES) return c.json({ error: 'The recording is too long' }, 413);
    const tones = parseToneCheckTones(form.get('tones'), hanChars(reference).length);
    const asked = form.get('mode');
    const mode = isToneCheckMode(asked) ? asked : await getToneCheckMode(c.env.DB, user.id).catch(() => 'fussy' as const);

    try {
      const { response, audioMs, callMs } = await liveAssess(c.env, user.id, bytes, reference, mode, deps, tones);
      if (c.env.E2E_TEST_MODE !== 'true') {
        void trackServer(
          'server.pronunciation_assess',
          { result: response.checked ? 'scored' : response.reason, audio_ms: audioMs, ms: callMs, chars_n: hanChars(reference).length },
          { env: c.env, userId: user.id }
        ).catch(() => undefined);
      }
      c.header('Cache-Control', 'no-store');
      return c.json(response);
    } catch (err) {
      console.error('[pronunciation/assess]', err instanceof Error ? err.message : String(err));
      return c.json({ checked: false, reason: 'failed' }, 200);
    }
  });

  pronunciation.put('/profile/tone-check', async (c) => {
    const userId = c.get('user').id;
    const body = await c.req.json().catch(() => ({}));
    const { value, problems } = pickToneCheckUpdate(body);
    if (problems.length > 0) return c.json({ error: problems[0], problems }, 400);
    const mode = await setToneCheckMode(c.env.DB, userId, value);
    return c.json({ tone_check: mode, is_default: value === null });
  });

  return pronunciation;
}

export default pronunciationRoutes();
