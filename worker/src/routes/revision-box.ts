/**
 * "Revision a day" (services/revision-box.ts). Mounted under /api after auth.
 *
 *   PUT /profile/revision-box { revision_box_minutes: 10 | 20 | 30 | 0 } → { revision_box_minutes }
 *   PUT /profile/stack-revisions { stack_revisions_a_day: 0…50 } → { stack_revisions_a_day }
 *       ("Revisions in the homework stack a day", shared/homework/stack.ts; 0 = Off)
 *
 * `/api/auth/me` and `/api/sync/changes` carry them as `revision_box_minutes` (0 = Off) and
 * `stack_revisions_a_day`.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { isRevisionBoxChoice } from '@shared/study/revisionPool';
import { isStackRevisionsChoice, STACK_REVISIONS_MAX } from '@shared/homework/stack';
import { setRevisionBoxMinutes, setStackRevisions } from '../services/revision-box';

const revisionBox = new Hono<{ Bindings: Env }>();

revisionBox.put('/profile/revision-box', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ revision_box_minutes?: unknown }>().catch(() => ({} as { revision_box_minutes?: unknown }));
  if (!isRevisionBoxChoice(body.revision_box_minutes)) return c.json({ error: 'revision_box_minutes must be 10, 20, 30 or 0 (Off)' }, 400);
  return c.json({ revision_box_minutes: await setRevisionBoxMinutes(c.env.DB, userId, body.revision_box_minutes) });
});

revisionBox.put('/profile/stack-revisions', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ stack_revisions_a_day?: unknown }>().catch(() => ({} as { stack_revisions_a_day?: unknown }));
  if (!isStackRevisionsChoice(body.stack_revisions_a_day)) return c.json({ error: `stack_revisions_a_day must be a whole number from 0 (Off) to ${STACK_REVISIONS_MAX}` }, 400);
  return c.json({ stack_revisions_a_day: await setStackRevisions(c.env.DB, userId, body.stack_revisions_a_day) });
});

export default revisionBox;
