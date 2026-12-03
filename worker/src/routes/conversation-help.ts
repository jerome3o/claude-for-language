/**
 * 💬 Conversation helper (docs/CONVERSATION_HELPER.md). Mounted under /api after the auth middleware.
 *
 *   POST   /conversation-help/struggle        { trigger: { kind, target }, lines: [{ role, text }] }
 *                                             → { show, hanzi, pinyin, english, why }   (cost guard `ai`)
 *                                             400 bad request · 503 { retryable } · 502 declined
 *   POST   /conversation-help/searching      { lines: [{ role, text }] } (≤ 6) → { outcome: yes | partly | no | null,
 *                                             p_yes, ms, reason? } — ONE Jev question, a router (cost guard `ai`)
 *   POST   /conversation-help/find-word      { trigger: { kind: how_say | what_means | searching, target }, lines }
 *                                             → { found, hanzi, pinyin, english, confidence, source: dictionary | model | none }
 *                                             (the dictionary first, else one small model call; cost guard `ai`)
 *   POST   /conversation-sessions             a whole ConversationSession (shared/conversation/sessions.ts),
 *                                             idempotent by client ids → { session }
 *   GET    /conversation-sessions[?call_id=]  → { sessions: SessionSummary[] }
 *   GET    /conversation-sessions/call-words?call_id= → { words } (a call's popped words, once each: the review page)
 *   GET    /conversation-sessions/:id         → { session }
 *   DELETE /conversation-sessions/:id         → { deleted }
 *   DELETE /conversation-sessions/:id/words/:wordId → { deleted }
 *   PUT    /conversation-sessions/:id/audio   raw webm / ogg / m4a / wav ("🎙 Keep the audio"; ≤ 60 MB, the session
 *                                             posted first) → { session } — kept privately, indexed for Real voices
 *   POST   /conversation-sessions/flashcards/propose { session_id | call_id, word_ids? }
 *                                             → { cards: [FlashcardItem + { already_have, source_message_id = word id }] }
 *                                             (nothing saved: the chat's review sheet adds them; cost guard `ai`)
 *   POST   /conversation-sessions/links       { links: [{ note_id, word_id }] } → { linked } (notes made from the words)
 *
 * The live transcription itself runs on the device (Soniox real-time with a temporary key from
 * POST /api/transcribe/live { purpose: 'call' }). Audio comes here only with "🎙 Keep the audio"; the
 * owner-only player route is conversationAudioPublic (`GET|HEAD /api/conversation-audio/:id`, before auth).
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
import { findWord, parseFindWordRequest, parseSearchingRequest, searchingCheck } from '../services/conversation-word';
import { assetsShardLoader } from '../services/char-dict';
import { jevDeps } from '../services/jev/client';
import { trackServer } from '../services/analytics/server-events';
import {
  conversationAudioFor,
  deleteConversationAudio,
  linkConversationNotes,
  parseConversationPropose,
  parseLinks,
  proposeConversationFlashcards,
  storeConversationAudio,
} from '../services/conversation-kept-audio';
import { enqueueRealVoicesIndex } from '../services/real-voices/job';
import { verifyMediaToken } from '../services/media-signing';
import { getSessionWithUser } from '../services/auth';
import { serveAudio } from './podcasts';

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

// "Is he searching for a word?" — one Jev question (docs/CONVERSATION_HELPER.md "Finding the word"). Never an error
// for a Jev failure: { outcome: null, reason } and the device carries on.
conversationHelp.post('/conversation-help/searching', async (c) => {
  const req = parseSearchingRequest(await c.req.json().catch(() => null));
  if (typeof req === 'string') return c.json({ error: req }, 400);
  return c.json(await searchingCheck(req, { fake: c.env.E2E_TEST_MODE === 'true', jev: jevDeps(c.env) }));
});

// The word he is looking for: the dictionary first, else one small model call with the transcript.
conversationHelp.post('/conversation-help/find-word', async (c) => {
  const req = parseFindWordRequest(await c.req.json().catch(() => null));
  if (typeof req === 'string') return c.json({ error: req }, 400);
  const fake = c.env.E2E_TEST_MODE === 'true';
  try {
    return c.json(await findWord(req, { fake, apiKey: c.env.ANTHROPIC_API_KEY, loader: assetsShardLoader(c.env.CHAR_DICT) }));
  } catch (error) {
    if (error instanceof Error && error.message === 'AI is not configured') return c.json({ error: 'This needs Claude, which isn’t set up on this server.', retryable: false }, 503);
    console.error('[conversation-help] find-word failed:', error instanceof Error ? error.message : error);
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

// "Make flashcards from this conversation": the chat's propose → review sheet → batch path, for popped words.
conversationHelp.post('/conversation-sessions/flashcards/propose', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const req = parseConversationPropose(await c.req.json().catch(() => null));
  if (typeof req === 'string') return c.json({ error: req }, 400);
  try {
    return c.json(await proposeConversationFlashcards(c.env, user.id, req, { fake: c.env.E2E_TEST_MODE === 'true' }));
  } catch (error) {
    if (error instanceof ConversationSessionError) return c.json({ error: error.message }, error.status as 400);
    if (error instanceof StructuredCallError) {
      console.error('[conversation-help] propose failed:', error.message);
      return c.json(
        { error: error.retryable ? 'Claude is busy right now — try again' : 'Claude could not make cards from these words', retryable: error.retryable },
        error.retryable ? 503 : 502,
      );
    }
    throw error;
  }
});

conversationHelp.post('/conversation-sessions/links', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const links = parseLinks(await c.req.json().catch(() => null));
  if (typeof links === 'string') return c.json({ error: links }, 400);
  return c.json({ linked: await linkConversationNotes(c.env.DB, user.id, links) });
});

conversationHelp.put('/conversation-sessions/:id/audio', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const id = c.req.param('id');
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  try {
    const stored = await storeConversationAudio(c.env, user.id, id, bytes);
    await enqueueRealVoicesIndex(c.env, 'conversation', id).catch((err) => console.error('[conversation-help] index enqueue failed:', err));
    void trackServer('server.conversation_audio_kept', { bytes: stored.bytes }, { env: c.env, userId: user.id });
    return c.json({ session: await getSession(c.env.DB, user.id, id) });
  } catch (error) {
    if (error instanceof ConversationSessionError) return c.json({ error: error.message }, error.status as 404);
    throw error;
  }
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
  await deleteConversationAudio(c.env, user.id, c.req.param('id'));
  return c.json({ deleted: await deleteSession(c.env.DB, user.id, c.req.param('id')) });
});

conversationHelp.delete('/conversation-sessions/:id/words/:wordId', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  return c.json({ deleted: await deleteWord(c.env.DB, user.id, c.req.param('id'), c.req.param('wordId')) });
});

/**
 * The kept recording, to its owner only (the media token `?mt=` or Bearer; Range): what a Real voices
 * `seek` source of kind `conversation` plays. Mounted before the auth middleware.
 */
export const conversationAudioPublic = new Hono<{ Bindings: Env }>();
conversationAudioPublic.on(['GET', 'HEAD'], '/:id', async (c) => {
  let userId = await verifyMediaToken(c.env, c.req.query('mt'));
  if (!userId) {
    const bearer = (c.req.header('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (bearer) userId = (await getSessionWithUser(c.env.DB, bearer))?.user.id ?? null;
  }
  const audio = userId ? await conversationAudioFor(c.env.DB, userId, c.req.param('id')) : null;
  if (!audio) return new Response('Not found', { status: 404 });
  return serveAudio(c, audio.key, audio.mime, audio.key.split('/').pop() ?? 'audio');
});

export default conversationHelp;
