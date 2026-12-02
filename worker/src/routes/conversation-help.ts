/**
 * 💬 Conversation helper (docs/CONVERSATION_HELPER.md). Mounted under /api after the auth middleware.
 *
 *   POST   /conversation-help/struggle        { trigger: { kind, target }, lines: [{ role, text }] }
 *                                             → { show, hanzi, pinyin, english, why }   (cost guard `ai`)
 *                                             400 bad request · 503 { retryable } · 502 declined
 *   POST   /conversation-sessions             a whole ConversationSession (shared/conversation/sessions.ts),
 *                                             idempotent by client ids → { session }
 *   GET    /conversation-sessions[?call_id=]  → { sessions: SessionSummary[] }
 *   GET    /conversation-sessions/call-words?call_id= → { words } (a call's popped words, once each: the review page)
 *   GET    /conversation-sessions/:id         → { session }
 *   DELETE /conversation-sessions/:id         → { deleted }
 *   DELETE /conversation-sessions/:id/words/:wordId → { deleted }
 *
 * The live transcription itself runs on the device (Soniox real-time with a temporary key from
 * POST /api/transcribe/live { purpose: 'call' }); no audio comes here.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { pickConversationSession } from '@shared/conversation';
import {
  callWords,
  ConversationSessionError,
  deleteSession,
  deleteWord,
  getSession,
  listSessions,
  parseStruggleRequest,
  saveSession,
  struggleCheck,
} from '../services/conversation-help';
import { StructuredCallError } from '../services/structured-call';
import { trackServer } from '../services/analytics/server-events';

const conversationHelp = new Hono<{ Bindings: Env }>();

conversationHelp.post('/conversation-help/struggle', async (c) => {
  const body = await c.req.json().catch(() => null);
  const req = parseStruggleRequest(body);
  if (typeof req === 'string') return c.json({ error: req }, 400);
  const fake = c.env.E2E_TEST_MODE === 'true';
  if (!fake && !c.env.ANTHROPIC_API_KEY) return c.json({ error: 'This needs Claude, which isn’t set up on this server.', retryable: false }, 503);
  try {
    return c.json(await struggleCheck(req, { apiKey: c.env.ANTHROPIC_API_KEY, fake }));
  } catch (error) {
    console.error('[conversation-help] struggle check failed:', error instanceof Error ? error.message : error);
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json({ error: 'No answer right now.', retryable }, retryable ? 503 : 502);
  }
});

conversationHelp.post('/conversation-sessions', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const parsed = pickConversationSession(await c.req.json().catch(() => null));
  if (typeof parsed === 'string') return c.json({ error: parsed }, 400);
  try {
    const before = await getSession(c.env.DB, user.id, parsed.id);
    const session = await saveSession(c.env.DB, user.id, parsed);
    if (!before && parsed.ended_at) {
      void trackServer('server.conversation_saved', { kind: parsed.kind, words: parsed.words.length, minutes: parsed.minutes }, { env: c.env, userId: user.id });
    }
    return c.json({ session });
  } catch (error) {
    if (error instanceof ConversationSessionError) return c.json({ error: error.message }, error.status as 404);
    throw error;
  }
});

conversationHelp.get('/conversation-sessions', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const callId = c.req.query('call_id') || null;
  return c.json({ sessions: await listSessions(c.env.DB, user.id, { callId, limit: Number(c.req.query('limit')) || 50 }) });
});

// Before /:id. The call review page's "🔔 Words that popped up": every word of my sessions in that call, once each.
conversationHelp.get('/conversation-sessions/call-words', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const callId = c.req.query('call_id') || '';
  if (!callId) return c.json({ error: 'call_id is required' }, 400);
  return c.json({ words: await callWords(c.env.DB, user.id, callId) });
});

conversationHelp.get('/conversation-sessions/:id', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const session = await getSession(c.env.DB, user.id, c.req.param('id'));
  if (!session) return c.json({ error: 'Conversation not found' }, 404);
  return c.json({ session });
});

conversationHelp.delete('/conversation-sessions/:id', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  return c.json({ deleted: await deleteSession(c.env.DB, user.id, c.req.param('id')) });
});

conversationHelp.delete('/conversation-sessions/:id/words/:wordId', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  return c.json({ deleted: await deleteWord(c.env.DB, user.id, c.req.param('id'), c.req.param('wordId')) });
});

export default conversationHelp;
