/**
 * "Listening speed" (services/listening-speed.ts, shared/study/listeningSpeed.ts). Mounted under /api after auth.
 *
 *   PUT /profile/listening-speed { listening_speed: { rate, ramp?, ramp_max?, ramp_from? } | null }
 *     → { listening_speed, is_default }
 *
 * null = back to the default (1×). `/api/auth/me` and `/api/sync/changes` carry the setting as `listening_speed`, so
 * both apps follow a change on the next sync. The ramp's steps are computed on the devices, never stored.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { pickListeningSpeedUpdate } from '../../../shared/study/listeningSpeed';
import { setListeningSpeed } from '../services/listening-speed';

const listeningSpeed = new Hono<{ Bindings: Env }>();

listeningSpeed.put('/profile/listening-speed', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json().catch(() => ({}));
  const { value, problems } = pickListeningSpeedUpdate(body);
  if (problems.length > 0) return c.json({ error: problems[0], problems }, 400);
  const setting = await setListeningSpeed(c.env.DB, userId, value);
  return c.json({ listening_speed: setting, is_default: value === null });
});

export default listeningSpeed;
