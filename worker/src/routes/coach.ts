/**
 * Sentence Coach conversations (page /coach). Mounted under /api after the auth middleware.
 *
 *   POST   /coach/conversations { text, action?, explanation?, background?, chat_message_id? }
 *          → 202 { conversation, messages: [user, pending analysis] } with background: true (the
 *            coach-reply-queue writes it — services/coach-replies.ts); 201 when the analysis is
 *            ready at once (Explain's cached breakdown, or "Open in Coach" from a chat message
 *            whose auto-check is about this text); 200 { …, reused: true } = that chat message's
 *            conversation again; without background: the answer inline (older clients)
 *   GET    /coach/conversations                → [{ …, message_count, pending_reply, failed_reply }]
 *   GET    /coach/conversations/:id            → { conversation, messages } (status: null | pending | failed)
 *   DELETE /coach/conversations/:id
 *   POST   /coach/conversations/:id/messages { message, background? } → 202 { messages: [user, pending] }
 *          (409 while a reply is pending); without background: the agent loop inline
 *   POST   /coach/conversations/:id/messages/:messageId/retry → 202 { conversation, messages }
 *   POST   /coach/conversations/:id/mistake-lesson → 202 { messages: [pending lesson] } ("🎯 Mini lesson on
 *          this mistake", services/mistake-lesson.ts; written by the coach-reply-queue); 200 { …, existing: true }
 *          when the conversation already has one (never written twice); 400 when the check found no mistake
 *   POST   /coach/conversations/:id/messages/:messageId/save-lesson { completion? }
 *          → { lesson_id, title, completed, message }: the lesson into "my mini lessons" (custom_lessons,
 *          source 'coach' — the normal create path, pinyin checker included), once; `completion` = he just
 *          did it in the preview: { id, correct, total, rating, completed_at?, attempt? } recorded like an
 *          offline completion (idempotent by id), so its rating schedules it ("revisit later")
 *
 *
 * "💬 Ask Claude" chats (docs/CHAT.md "Ask Claude chat"; kind 'ask', services/claude-chat.ts):
 *   POST   /coach/ask { message, language?: 'zh'|'en' } → 202 { conversation, messages: [user, pending] }
 *          (the reply's `answer_lang` = the turn's language: the choice, else the account's Ask Claude
 *          language, and "in English please" for one turn); follow-ups through …/messages above (always
 *          in the background, with `language`)
 *   POST   /coach/conversations/:id/messages/:messageId/translate → { translation, cached } (kept on the row)
 *   POST   /coach/conversations/:id/flashcards/propose { words?: string[] } → { cards } — "Make flashcards
 *          from this chat": the tapped / said-wrong words first; nothing saved (the app adds the kept
 *          ones with POST /decks/:id/notes/batch)
 *
 *   POST   /coach/quick-help { text, meaning?, pills?, input? } → { help: { explanation, hints[3], corrected,
 *          corrected_pinyin, ok, translation, literal_reading, literal_why }, cached } — ⚡ Quick check's on-demand help for one attempt (services/coach-quick-help.ts;
 *          Haiku, cached for everyone); 400 problems · 503 retryable (busy / no key) · 502 declined
 *
 * docs/CHAT.md "Chat ↔ Coach", "⚡ Quick check (beta)".
 */
import { outcomeForUpload } from '../services/lesson-revision';
import { Hono } from 'hono';
import type { CoachAnalysis, CoachMessage, Env } from '../types';
import * as db from '../db/queries';
import { resolveCoachAction, conversationAction, coachMistakeLessonOffered, openClarification, parseMistakeLessonContent, MISTAKE_LESSON_CONTENT_TYPE } from '@shared/coach';
import { sanitizeAttemptData } from '@shared/lesson';
import { insertLessonAttempt } from '../db/lesson-attempt-queries';
import { createCustomLessonFromSpec } from '../services/custom-lesson';
import { parseClientBriefExplanation, toCoachBreakdown } from '../services/sentence-explain-brief';
import { checkBriefExplanationPinyin } from '../services/sentence-pinyin';
import { pinyinSources } from '../services/pinyin-check';
import { StructuredCallError } from '../services/structured-call';
import { pickQuickHelpInput, quickHelp } from '../services/coach-quick-help';
import { trackServer } from '../services/analytics/server-events';
import { askConversationTitle, conversationKind, COACH_ASK_ACTION, COACH_ASK_MAX_CHARS } from '@shared/coach/askChat';
import { parseAskLanguage, turnLanguage } from '@shared/study/askClaude';
import { askSettings } from '../services/ask-claude';
import { fakeCoachTranslate, proposeCoachAskFlashcards } from '../services/claude-chat';
import {
  assertCoachReplyComplete,
  buildCoachHistory,
  chatMessageCheckSeed,
  coachAvailable,
  deckListFor,
  defaultAnalyse,
  defaultApply,
  defaultChat,
  enqueueCoachReply,
  mistakeLessonInputOf,
  readOnlyResults,
  retryCoachReply,
  sweepStaleCoachReplies,
} from '../services/coach-replies';

const coach = new Hono<{ Bindings: Env }>();

/** waitUntil when there is an execution context (tests have none). */
function waitUntilOf(c: { executionCtx: ExecutionContext }): ((p: Promise<unknown>) => void) | undefined {
  try {
    const ctx = c.executionCtx;
    return (p) => ctx.waitUntil(p);
  } catch {
    return undefined;
  }
}

function bgCtx(c: { executionCtx: ExecutionContext }): ExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}


// Any Han character means the input is (at least partly) Chinese — treat it
// as a sentence to coach/explain. Pure English gets translated instead.
function containsChinese(text: string): boolean {
  return /[㐀-䶿一-鿿豈-﫿]/.test(text);
}

// Start a conversation from a sentence with the button the learner pressed
// (shared/coach): check → coachSentence (grade / correct what I wrote);
// explain → the brief Haiku breakdown (translation + word rows + construction,
// the same generator as "What's going on here?"); translate → translateSentence.
// No `action` (older clients) auto-detects: Chinese → check, English → translate.
// Explain may carry the breakdown the client already has cached, which is stored
// as is (validated) instead of asking Claude again.
coach.post('/coach/conversations', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ text: string; action?: unknown; explanation?: unknown; background?: unknown; chat_message_id?: unknown }>();
  const { text, action: requested, explanation: clientExplanation } = body;
  // New clients (web + Lab) ask for the reply in the background (docs/CHAT.md "Chat ↔ Coach");
  // older ones still get the answer inline.
  const inBackground = body.background === true;

  if (!text || typeof text !== 'string' || !text.trim()) {
    return c.json({ error: 'text is required' }, 400);
  }
  const input = text.trim();
  const resolved = resolveCoachAction(input, requested);
  // No action = an old client relying on auto-detect (the Coach page always sends one now).
  if (requested === undefined || requested === null) void trackServer('server.coach_auto_detect');
  if (!resolved.ok) {
    return c.json({ error: resolved.error }, 400);
  }
  const action = resolved.action;
  const isChinese = containsChinese(input);

  // "Open in Coach" from a chat message: the same conversation again, or one seeded with the
  // message's auto-check result (no second Claude call) when it is about this very text.
  const chatMessageId = typeof body.chat_message_id === 'string' && body.chat_message_id ? body.chat_message_id.slice(0, 100) : null;
  let seeded: CoachAnalysis | null = null;
  if (chatMessageId) {
    const existing = await db.getCoachConversationBySource(c.env.DB, userId, chatMessageId);
    if (existing && conversationAction(existing) === action && existing.title === input.slice(0, 120)) {
      await sweepStaleCoachReplies(c.env.DB, userId, existing.id);
      const messages = await db.getCoachMessages(c.env.DB, existing.id);
      return c.json({ conversation: existing, messages: messages.map(publicCoachMessage), reused: true }, 200);
    }
    seeded = await chatMessageCheckSeed(c.env.DB, userId, chatMessageId, action, input);
  }

  // A breakdown the device cached (maybe before the pinyin check existed): checked like a new one.
  const clientCached = action === 'explain' ? parseClientBriefExplanation(clientExplanation) : null;
  const cached = clientCached ? (await checkBriefExplanationPinyin(clientCached, pinyinSources(c.env))).explanation : null;
  const ready: CoachAnalysis | null = seeded ?? (cached ? { kind: 'explain', breakdown: toCoachBreakdown(input, cached) } : null);
  if (!ready && !coachAvailable(c.env)) {
    return c.json({ error: 'AI coaching is not configured' }, 500);
  }

  if (ready || inBackground) {
    const conversation = await db.createCoachConversation(c.env.DB, userId, input.slice(0, 120), isChinese ? 'zh' : 'en', action, chatMessageId);
    const userMsg = await db.addCoachMessage(c.env.DB, conversation.id, 'user', 'text', input);
    if (ready) {
      const assistantMsg = await db.addCoachMessage(c.env.DB, conversation.id, 'assistant', 'analysis', JSON.stringify(ready));
      return c.json({ conversation, messages: [userMsg, assistantMsg].map(publicCoachMessage) }, 201);
    }
    // The analysis is written by the coach-reply-queue consumer; the page polls until it is there.
    const pending = await db.addCoachMessage(c.env.DB, conversation.id, 'assistant', 'analysis', '', null, 'pending');
    await enqueueCoachReply(c.env, pending.id, waitUntilOf(c));
    return c.json({ conversation, messages: [userMsg, pending].map(publicCoachMessage) }, 202);
  }

  // Older clients: the answer inline (cancelled if they leave, as before).
  try {
    const analyse = defaultAnalyse(c.env)!;
    const analysis = await analyse(action, input);
    const conversation = await db.createCoachConversation(
      c.env.DB, userId, input.slice(0, 120), isChinese ? 'zh' : 'en', action, chatMessageId
    );
    const userMsg = await db.addCoachMessage(c.env.DB, conversation.id, 'user', 'text', input);
    const assistantMsg = await db.addCoachMessage(
      c.env.DB, conversation.id, 'assistant', 'analysis', JSON.stringify(analysis)
    );

    return c.json({ conversation, messages: [userMsg, assistantMsg].map(publicCoachMessage) });
  } catch (error) {
    console.error('Coach conversation start error:', error);
    // 503 = worth another try (the client retries once on its own); 502 = Claude refused / request rejected.
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json(
      { error: retryable ? 'Claude is busy right now — try again in a moment.' : 'Claude couldn’t answer this one — try rephrasing it.', retryable },
      retryable ? 503 : 502,
    );
  }
});

coach.get('/coach/conversations', async (c) => {
  const userId = c.get('user').id;
  await sweepStaleCoachReplies(c.env.DB, userId);
  const conversations = await db.getCoachConversations(c.env.DB, userId);
  return c.json(conversations.map((conv) => ({ ...conv, pending_reply: !!conv.pending_reply, failed_reply: !!conv.failed_reply })));
});

coach.get('/coach/conversations/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const conversation = await db.getCoachConversation(c.env.DB, id, userId);
  if (!conversation) {
    return c.json({ error: 'Conversation not found' }, 404);
  }
  await sweepStaleCoachReplies(c.env.DB, userId, id);
  const messages = await db.getCoachMessages(c.env.DB, id);
  return c.json({ conversation, messages: messages.map(publicCoachMessage) });
});

coach.delete('/coach/conversations/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const deleted = await db.deleteCoachConversation(c.env.DB, id, userId);
  if (!deleted) {
    return c.json({ error: 'Conversation not found' }, 404);
  }
  return c.json({ success: true });
});

// Follow-up message in a coach conversation (agent loop with tools). `background: true`
// (web + Lab) → 202 with the learner's message and a pending reply, written by the
// coach-reply-queue consumer; older clients get the answer inline.
coach.post('/coach/conversations/:id/messages', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const { message, background: bgFlag, language } = await c.req.json<{ message: string; background?: unknown; language?: unknown }>();

  if (!message || typeof message !== 'string' || !message.trim()) {
    return c.json({ error: 'message is required' }, 400);
  }
  if (!coachAvailable(c.env)) {
    return c.json({ error: 'AI coaching is not configured' }, 500);
  }

  const conversation = await db.getCoachConversation(c.env.DB, id, userId);
  if (!conversation) {
    return c.json({ error: 'Conversation not found' }, 404);
  }

  const isAsk = conversationKind(conversation) === 'ask';
  if (isAsk && message.trim().length > COACH_ASK_MAX_CHARS) return c.json({ error: `Keep a message under ${COACH_ASK_MAX_CHARS} characters` }, 400);
  // An Ask Claude chat is always answered in the background.
  if (bgFlag === true || isAsk) {
    await sweepStaleCoachReplies(c.env.DB, userId, id);
    const stored = await db.getCoachMessages(c.env.DB, id);
    // A mini lesson being written doesn't hold up the chat.
    if (stored.some((m) => m.status === 'pending' && m.content_type !== MISTAKE_LESSON_CONTENT_TYPE)) {
      return c.json({ error: 'Claude is still answering your last message.' }, 409);
    }
    // An answer to Translate's "Which do you mean?" (a thread started in a newer app): its reply is the translation.
    const answersClarify = !isAsk && !!openClarification(stored);
    const userMsg = await db.addCoachMessage(c.env.DB, id, 'user', 'text', message.trim());
    const pending = await db.addCoachMessage(c.env.DB, id, 'assistant', answersClarify ? 'analysis' : 'text', '', null, 'pending');
    if (isAsk) pending.answer_lang = await setTurnLanguage(c.env.DB, userId, pending.id, language, message);
    await enqueueCoachReply(c.env, pending.id, waitUntilOf(c));
    return c.json({ messages: [userMsg, pending].map(publicCoachMessage), toolResults: [] }, 202);
  }

  try {
    const stored = await db.getCoachMessages(c.env.DB, id);
    const history = buildCoachHistory(stored, await deckListFor(c.env.DB, userId));
    const last = history[history.length - 1];
    if (last && last.role === 'user') last.content = `${last.content}\n\n${message.trim()}`;
    else history.push({ role: 'user', content: message.trim() });

    const chat = defaultChat(c.env)!;
    const { answer, toolActions, readOnlyToolCalls } = await chat(history, { db: c.env.DB, userId });
    assertCoachReplyComplete(answer);

    const toolResults = readOnlyResults(readOnlyToolCalls);
    const apply = defaultApply(c.env, bgCtx(c));
    for (const action of toolActions) toolResults.push(await apply(userId, action));

    const userMsg = await db.addCoachMessage(c.env.DB, id, 'user', 'text', message.trim());
    const assistantMsg = await db.addCoachMessage(
      c.env.DB, id, 'assistant', 'text', answer,
      toolResults.length > 0 ? JSON.stringify(toolResults) : null
    );

    return c.json({ messages: [userMsg, assistantMsg].map(publicCoachMessage), toolResults });
  } catch (error) {
    console.error('Coach conversation message error:', error);
    return c.json({ error: 'Failed to get a response' }, 500);
  }
});

/** The language of one Ask Claude turn, written on its pending reply: the choice, else the account's, and "in English please". */
async function setTurnLanguage(database: D1Database, userId: string, replyId: string, requested: unknown, message: string): Promise<'zh' | 'en'> {
  const setting = parseAskLanguage(requested) ?? (await askSettings(database, userId)).language;
  const language = turnLanguage(setting, message);
  await database.prepare('UPDATE coach_messages SET answer_lang = ? WHERE id = ?').bind(language, replyId).run();
  return language;
}

// "💬 Ask Claude": a new chat with Claude — my question and a pending reply written by the coach-reply-queue.
coach.post('/coach/ask', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ message?: unknown; language?: unknown }>().catch(() => ({} as { message?: unknown; language?: unknown }));
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) return c.json({ error: 'message is required' }, 400);
  if (message.length > COACH_ASK_MAX_CHARS) return c.json({ error: `Keep a message under ${COACH_ASK_MAX_CHARS} characters` }, 400);
  if (!coachAvailable(c.env)) return c.json({ error: 'AI coaching is not configured', retryable: false }, 503);
  const conversation = await db.createCoachConversation(c.env.DB, userId, askConversationTitle(message), containsChinese(message) ? 'zh' : 'en', COACH_ASK_ACTION, null, 'ask');
  const userMsg = await db.addCoachMessage(c.env.DB, conversation.id, 'user', 'text', message);
  const pending = await db.addCoachMessage(c.env.DB, conversation.id, 'assistant', 'text', '', null, 'pending');
  pending.answer_lang = await setTurnLanguage(c.env.DB, userId, pending.id, body.language, message);
  await enqueueCoachReply(c.env, pending.id, waitUntilOf(c));
  return c.json({ conversation, messages: [userMsg, pending].map(publicCoachMessage) }, 202);
});

// The English of one Chinese message (Claude's reply or mine), kept on the row.
coach.post('/coach/conversations/:id/messages/:messageId/translate', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const conversation = await db.getCoachConversation(c.env.DB, id, userId);
  if (!conversation) return c.json({ error: 'Conversation not found' }, 404);
  const row = await c.env.DB
    .prepare('SELECT id, content, content_type, status, translation FROM coach_messages WHERE id = ? AND conversation_id = ?')
    .bind(c.req.param('messageId'), id)
    .first<{ id: string; content: string; content_type: string; status: string | null; translation: string | null }>();
  if (!row) return c.json({ error: 'Message not found' }, 404);
  if (row.translation) return c.json({ translation: row.translation, cached: true });
  if (row.status || row.content_type !== 'text' || !containsChinese(row.content)) return c.json({ error: 'There is no Chinese to translate' }, 400);
  let translation: string;
  try {
    if (c.env.E2E_TEST_MODE === 'true') translation = await fakeCoachTranslate(row.content);
    else {
      if (!c.env.ANTHROPIC_API_KEY) return c.json({ error: 'AI is not configured', retryable: false }, 503);
      const { translateChineseText } = await import('../services/translation');
      translation = await translateChineseText(c.env.ANTHROPIC_API_KEY, row.content);
    }
  } catch (err) {
    console.error('[coach] translate failed', row.id, err instanceof Error ? err.message : err);
    const retryable = !(err instanceof StructuredCallError) || err.retryable;
    return c.json({ error: "Couldn't translate that just now — try again", retryable }, retryable ? 503 : 502);
  }
  await c.env.DB.prepare("UPDATE coach_messages SET translation = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").bind(translation, row.id).run();
  return c.json({ translation, cached: false });
});

// "Make flashcards from this chat": proposals only (the tapped / said-wrong words first).
coach.post('/coach/conversations/:id/flashcards/propose', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const conversation = await db.getCoachConversation(c.env.DB, id, userId);
  if (!conversation) return c.json({ error: 'Conversation not found' }, 404);
  const body = await c.req.json<{ words?: unknown }>().catch(() => ({} as { words?: unknown }));
  if (body.words !== undefined && body.words !== null && (!Array.isArray(body.words) || body.words.some((w) => typeof w !== 'string' || w.length > 40))) {
    return c.json({ error: 'words must be a list of short strings' }, 400);
  }
  const words = Array.isArray(body.words) ? (body.words as string[]) : [];
  try {
    const stored = await db.getCoachMessages(c.env.DB, id);
    return c.json(await proposeCoachAskFlashcards(c.env, userId, stored, words));
  } catch (err) {
    console.error('[coach] propose flashcards failed', id, err instanceof Error ? err.message : err);
    const retryable = !(err instanceof StructuredCallError) || err.retryable;
    const message = err instanceof StructuredCallError && !retryable ? err.message : "Claude couldn't make cards from this chat — try again.";
    return c.json({ error: message, retryable }, retryable ? 503 : 400);
  }
});

// Retry a reply that failed (or was swept as stuck): back on the queue, finished tool actions kept.
coach.post('/coach/conversations/:id/messages/:messageId/retry', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const messageId = c.req.param('messageId');
  const conversation = await db.getCoachConversation(c.env.DB, id, userId);
  if (!conversation) return c.json({ error: 'Conversation not found' }, 404);
  if (!coachAvailable(c.env)) return c.json({ error: 'AI coaching is not configured' }, 500);
  await sweepStaleCoachReplies(c.env.DB, userId, id);
  const owned = await c.env.DB.prepare('SELECT id FROM coach_messages WHERE id = ? AND conversation_id = ?').bind(messageId, id).first();
  if (!owned) return c.json({ error: 'Message not found' }, 404);
  if (!(await retryCoachReply(c.env.DB, messageId))) {
    return c.json({ error: 'That reply is not waiting for a retry' }, 409);
  }
  await enqueueCoachReply(c.env, messageId, waitUntilOf(c));
  const messages = await db.getCoachMessages(c.env.DB, id);
  return c.json({ conversation, messages: messages.map(publicCoachMessage) }, 202);
});

// "🎯 Mini lesson on this mistake": one lesson per conversation, written in the background.
coach.post('/coach/conversations/:id/mistake-lesson', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const conversation = await db.getCoachConversation(c.env.DB, id, userId);
  if (!conversation) return c.json({ error: 'Conversation not found' }, 404);
  await sweepStaleCoachReplies(c.env.DB, userId, id);
  const stored = await db.getCoachMessages(c.env.DB, id);
  const existing = stored.find((m) => m.content_type === MISTAKE_LESSON_CONTENT_TYPE);
  if (existing && existing.status !== 'failed') {
    return c.json({ conversation, messages: [publicCoachMessage(existing)], existing: true }, 200);
  }
  const input = mistakeLessonInputOf(stored);
  if (!input || !coachMistakeLessonOffered({ originalInput: input.original, isCorrect: input.coach.isCorrect === true, corrected: input.coach.corrected })) {
    return c.json({ error: 'There is no mistake in this sentence to make a lesson about.' }, 400);
  }
  if (!coachAvailable(c.env)) return c.json({ error: 'AI coaching is not configured' }, 500);
  if (existing) {
    // A failed one goes back on the queue (same row).
    await retryCoachReply(c.env.DB, existing.id);
    await enqueueCoachReply(c.env, existing.id, waitUntilOf(c));
    const again = (await db.getCoachMessages(c.env.DB, id)).find((m) => m.id === existing.id)!;
    return c.json({ conversation, messages: [publicCoachMessage(again)] }, 202);
  }
  const pending = await db.addCoachMessage(c.env.DB, id, 'assistant', MISTAKE_LESSON_CONTENT_TYPE, '', null, 'pending');
  await enqueueCoachReply(c.env, pending.id, waitUntilOf(c));
  return c.json({ conversation, messages: [publicCoachMessage(pending)] }, 202);
});

// "Save to my mini lessons": the lesson message → a custom lesson (once), + the completion when he just did it.
coach.post('/coach/conversations/:id/messages/:messageId/save-lesson', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const messageId = c.req.param('messageId');
  const conversation = await db.getCoachConversation(c.env.DB, id, userId);
  if (!conversation) return c.json({ error: 'Conversation not found' }, 404);
  const message = (await db.getCoachMessages(c.env.DB, id)).find((m) => m.id === messageId);
  if (!message || message.content_type !== MISTAKE_LESSON_CONTENT_TYPE) return c.json({ error: 'Lesson not found' }, 404);
  const content = message.status ? null : parseMistakeLessonContent(message.content);
  if (!content) return c.json({ error: 'That lesson isn’t ready yet' }, 409);
  const body = await c.req.json<{ completion?: unknown }>().catch(() => ({} as { completion?: unknown }));
  const completion = parseCompletion(body.completion);
  if (body.completion !== undefined && body.completion !== null && !completion) {
    return c.json({ error: 'completion needs id, correct and total (a rating 0–3 is optional)' }, 400);
  }

  let lessonId = content.lesson_id ?? null;
  let title = content.spec.title;
  if (lessonId && !(await db.getCustomLesson(c.env.DB, lessonId, userId))) lessonId = null; // deleted since: save again
  if (!lessonId) {
    const created = await createCustomLessonFromSpec(c.env, userId, content.spec, 'coach');
    if (!created.ok) return c.json({ error: 'This lesson couldn’t be saved', problems: created.errors }, 400);
    lessonId = created.lesson.id;
    title = created.lesson.title;
    content.spec = JSON.parse(created.lesson.spec);
    content.lesson_id = lessonId;
    content.saved_at = new Date().toISOString();
    content.completed = false;
  }
  if (completion) {
    const event = { ...completion, lesson_id: lessonId };
    const attempt = completion.attempt === undefined ? null : sanitizeAttemptData(completion.attempt);
    // The run's outcome decides done forever vs a revision (shared/study/lessonRevision.ts).
    await db.applyCustomLessonCompletion(c.env.DB, userId, event, outcomeForUpload(completion.outcome, attempt));
    if (attempt) await insertLessonAttempt(c.env.DB, userId, event, attempt);
    content.completed = true;
  }
  await c.env.DB.prepare("UPDATE coach_messages SET content = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").bind(JSON.stringify(content), messageId).run();
  const saved = (await db.getCoachMessages(c.env.DB, id)).find((m) => m.id === messageId)!;
  return c.json({ lesson_id: lessonId, title, completed: content.completed === true, message: publicCoachMessage(saved) });
});

function parseCompletion(raw: unknown): { id: string; correct: number; total: number; rating: number | null; completed_at: string; attempt?: unknown; outcome?: unknown } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
  const correct = num(r.correct);
  const total = num(r.total);
  // Lessons have no rating since Oct 2026 (revise until right first time); older apps still send one.
  const rating = r.rating === undefined || r.rating === null ? null : num(r.rating);
  if (typeof r.id !== 'string' || !r.id || r.id.length > 100 || correct === null || total === null) return null;
  if (r.rating !== undefined && r.rating !== null && (rating === null || rating > 3)) return null;
  const at = typeof r.completed_at === 'string' && !Number.isNaN(Date.parse(r.completed_at)) ? new Date(r.completed_at).toISOString() : new Date().toISOString();
  return { id: r.id, correct: Math.min(correct, total), total, rating, completed_at: at, attempt: r.attempt, outcome: r.outcome };
}

/** A coach message as the client sees it (no checkpoint / attempts bookkeeping). */
function publicCoachMessage(m: CoachMessage): CoachMessage {
  const { checkpoint: _cp, attempts: _a, started_at: _s, lease_until: _l, ...rest } = m as CoachMessage & { checkpoint?: unknown; attempts?: unknown; started_at?: unknown; lease_until?: unknown };
  return { ...rest, status: m.status ?? null, error: m.error ?? null };
}


coach.post('/coach/quick-help', async (c) => {
  const picked = pickQuickHelpInput(await c.req.json().catch(() => ({})));
  if ('problems' in picked) return c.json({ error: picked.problems.join('; '), problems: picked.problems }, 400);
  const fake = c.env.E2E_TEST_MODE === 'true';
  if (!fake && !c.env.ANTHROPIC_API_KEY) return c.json({ error: 'Claude isn’t set up on this server.', retryable: false }, 503);
  const started = Date.now();
  try {
    const { help, cached } = await quickHelp(c.env.DB, picked.input, { apiKey: c.env.ANTHROPIC_API_KEY ?? 'e2e', fake, pinyin: pinyinSources(c.env) });
    void trackServer('server.coach_quick_help', { cached, ok: help.ok, pills: picked.input.pills?.length ?? 0, ms: Date.now() - started }).catch(() => undefined);
    return c.json({ help, cached });
  } catch (error) {
    console.error('[coach] quick help failed:', error instanceof Error ? error.message : error);
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json({ error: retryable ? 'Claude is busy right now — try again in a moment.' : 'Claude couldn’t help with this one.', retryable }, retryable ? 503 : 502);
  }
});

export default coach;
