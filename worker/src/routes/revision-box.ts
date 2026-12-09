/**
 * "Revision a day" (services/revision-box.ts). Mounted under /api after auth.
 *
 *   PUT /profile/revision-box { revision_box_minutes: 10 | 20 | 30 | 0 } → { revision_box_minutes }
 *
 * `/api/auth/me` and `/api/sync/changes` carry it as `revision_box_minutes` (0 = Off).
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { isRevisionBoxChoice } from '@shared/study/revisionPool';
import { setRevisionBoxMinutes } from '../services/revision-box';

const revisionBox = new Hono<{ Bindings: Env }>();

revisionBox.put('/profile/revision-box', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ revision_box_minutes?: unknown }>().catch(() => ({} as { revision_box_minutes?: unknown }));
  if (!isRevisionBoxChoice(body.revision_box_minutes)) return c.json({ error: 'revision_box_minutes must be 10, 20, 30 or 0 (Off)' }, 400);
  return c.json({ revision_box_minutes: await setRevisionBoxMinutes(c.env.DB, userId, body.revision_box_minutes) });
});

export default revisionBox;
