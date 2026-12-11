/**
 * 🕘 A history per game (docs/VIDEO_CALLS.md "🕘 Game history"; services/calls/game-history.ts). Mounted under /api
 * after the auth middleware.
 *
 *   GET  /me/game-history → { plays, feedback, bests }  (his plays in calls and in person, his game-feedback items with
 *        their "✓ Got it" mark, his best per game)
 *   POST /me/game-feedback/:id/resolve { resolved?: boolean = true } → { ok, resolved }  (his own item; idempotent; 404)
 *   GET  /relationships/:relId/game-history → the same for the relationship's student, to the tutor only (read-only)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { loadGameHistory, resolveGameFeedback } from '../services/calls/game-history';
import { getMyRole, getOtherUserId, verifyRelationshipAccess } from '../services/relationships';

const gameHistory = new Hono<{ Bindings: Env }>();

gameHistory.get('/me/game-history', async (c) => {
  return c.json(await loadGameHistory(c.env.DB, c.get('user').id));
});

gameHistory.post('/me/game-feedback/:id/resolve', async (c) => {
  const body = await c.req.json<{ resolved?: unknown }>().catch(() => ({}) as { resolved?: unknown });
  const resolved = body?.resolved !== false;
  const ok = await resolveGameFeedback(c.env.DB, c.get('user').id, c.req.param('id'), resolved);
  if (!ok) return c.json({ error: 'Not found' }, 404);
  return c.json({ ok: true, resolved });
});

gameHistory.get('/relationships/:relId/game-history', async (c) => {
  const userId = c.get('user').id;
  let rel;
  try {
    rel = await verifyRelationshipAccess(c.env.DB, c.req.param('relId'), userId);
  } catch {
    return c.json({ error: 'Relationship not found or not active' }, 404);
  }
  if (getMyRole(rel, userId) !== 'tutor') return c.json({ error: 'Only the tutor can view this' }, 403);
  return c.json(await loadGameHistory(c.env.DB, getOtherUserId(rel, userId)));
});

export default gameHistory;
