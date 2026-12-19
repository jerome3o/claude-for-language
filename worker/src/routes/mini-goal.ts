/**
 * 🎯 "Mini goal" (services/mini-goal.ts; shared/study/miniGoal.ts). Mounted under /api after auth.
 *
 *   PUT /profile/mini-goal { mini_goal: 0 | 10 | 20 | 30 } → { mini_goal }   (0 = Off)
 *
 * `/api/auth/me` and `/api/sync/changes` carry it as `mini_goal`.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { isMiniGoalChoice } from '@shared/study/miniGoal';
import { setMiniGoal } from '../services/mini-goal';

const miniGoal = new Hono<{ Bindings: Env }>();

miniGoal.put('/profile/mini-goal', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ mini_goal?: unknown }>().catch(() => ({} as { mini_goal?: unknown }));
  if (!isMiniGoalChoice(body.mini_goal)) return c.json({ error: 'mini_goal must be 0 (Off), 10, 20 or 30' }, 400);
  return c.json({ mini_goal: await setMiniGoal(c.env.DB, userId, body.mini_goal) });
});

export default miniGoal;
