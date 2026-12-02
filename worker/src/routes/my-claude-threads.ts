/**
 * The learner's OWN Claude chats, read-only (services/claude-agent/my-view.ts; docs/CHAT.md "Claude
 * threads"). Mounted under /api after the auth middleware. For the MCP tools list_my_claude_chats /
 * get_my_claude_thread: the apps read `/api/claude/threads` (which clears unread counts on open). No
 * model calls, so not in the cost guard. Only ever the caller's own chats — a tutor reads a student's
 * through `/relationships/:relId/claude-threads` (only what he lets her read).
 *
 *   GET /me/claude-threads?limit=&before=&kind=&note_id=&archived=
 *       → MyClaudeThreadsResponse { threads, tutor_visibility, total, next_cursor } — newest activity
 *         first; `kind` = a context kind (general | card | practice | chat_message | reader | exercise);
 *         `archived` = 1 (only) | 0 (not archived) | absent (both); `before` = a previous next_cursor
 *   GET /me/claude-threads/:id → MyClaudeThreadResponse { thread, messages } (finished messages in order);
 *       404 when missing, deleted or not the caller's. Never marks the chat read.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env } from '../types';
import { CLAUDE_CONTEXT_KINDS, type ClaudeContextKind } from '@shared/claude/context';
import { getMyThread, listMyThreads } from '../services/claude-agent/my-view';

const myThreads = new Hono<{ Bindings: Env }>();

function userIdOf(c: Context<{ Bindings: Env }>): string {
  return (c.get('user' as never) as { id: string }).id;
}

myThreads.get('/me/claude-threads', async (c) => {
  const q = c.req.query();
  const kind = q.kind && (CLAUDE_CONTEXT_KINDS as readonly string[]).includes(q.kind) ? (q.kind as ClaudeContextKind) : null;
  if (q.kind && !kind) return c.json({ error: `kind must be one of ${CLAUDE_CONTEXT_KINDS.join(', ')}` }, 400);
  if (q.before && Number.isNaN(Date.parse(q.before))) return c.json({ error: 'before must be an ISO time (a previous next_cursor)' }, 400);
  const limitRaw = Number(q.limit);
  const archived = q.archived === '1' || q.archived === 'true' ? true : q.archived === '0' || q.archived === 'false' ? false : null;
  try {
    return c.json(
      await listMyThreads(c.env.DB, userIdOf(c), {
        limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
        before: q.before || null,
        noteId: q.note_id || null,
        contextKind: kind,
        archived,
      }),
    );
  } catch (error) {
    console.error('[my-claude-threads]', error instanceof Error ? error.message : error);
    return c.json({ error: 'Failed to load your Claude chats' }, 500);
  }
});

myThreads.get('/me/claude-threads/:id', async (c) => {
  try {
    const res = await getMyThread(c.env.DB, userIdOf(c), c.req.param('id'));
    if (!res) return c.json({ error: 'Chat not found' }, 404);
    return c.json(res);
  } catch (error) {
    console.error('[my-claude-threads]', error instanceof Error ? error.message : error);
    return c.json({ error: 'Failed to load the chat' }, 500);
  }
});

export default myThreads;
