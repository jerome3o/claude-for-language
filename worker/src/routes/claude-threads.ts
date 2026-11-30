/**
 * Claude threads — every conversation with Claude, one API (docs/CHAT.md "Claude threads"; the
 * unified-Claude-chats plan §7). Mounted under /api after the auth middleware; `/api/claude/*` POSTs
 * are in the cost guard's `ai` group. Storage + SQL: services/claude-agent/store.ts; a reply:
 * services/claude-agent/thread-turn.ts (inline start + lease + watchdog, streamed over ChatHub
 * `claude_turn` events); the older chats are copied in lazily (claude-agent/backfill.ts).
 *
 *   GET    /claude/threads?since=&limit=&context_kind=&note_id=&context_ref=&archived=
 *          → { threads: ClaudeThreadSummary[], deleted_ids, server_time } (the first call copies the older
 *            chats in; `since` = a previous server_time: threads changed since + the ids deleted since)
 *   POST   /claude/threads { client_id, context, intent?, text, message_client_id?, language?, title?, quick?, chat_message_id?, sentence_check? }
 *          (sentence_check = "Open in Coach" from a lesson's sentence_making check: { words, task?, input?, feedback?, instant?, pills? } —
 *          the thread starts with THAT check as its analysis, no Claude call)
 *          → 202 { thread, messages: [mine, pending reply] } (200 { …, existing: true } for a known client_id)
 *          A role-play (context { kind: practice, scenario?, ai_role?, user_role?, level?, note_id? }) may
 *          come with no text: Claude speaks first → 202 { thread, messages: [pending opener] }. The server
 *          picks the persona's voice (`practiceVoiceFor`) and keeps it on the thread's context.
 *   GET    /claude/threads/:id?since= → { thread, messages, server_time } (a reply being written comes
 *          with its text so far, `streaming: true`; the thread's unread count is cleared)
 *   POST   /claude/threads/:id/messages { client_id?, text, intent?, language?, quick?, typed? } → 202 { thread, messages }
 *          (200 for a known client_id; 409 while a reply is being written or for a read-only thread)
 *
 * A card thread (Ask Claude on a study card): my own Chinese question goes through the chat's
 * "check my Chinese" in the background (`checkAskQuestion`, the `chat_auto_check` switch) — its result
 * lands on my message as `auto_check` (a suggestion chip, `quick: true`, isn't checked); `typed`
 * ({ answer, correct } | null) is the answer typed on this showing of the card, kept on the thread's
 * context for Claude (null takes an older one out). The same way a reader thread takes `looked_up` /
 * `said_wrong` (the words he tapped / misread on that page in this reading) and an exercise thread
 * `answer` ({ text, verdict?, headline?, corrected?, tips? } | null — his answer and its check).
 *   POST   /claude/threads/:id/messages/:messageId/retry → 202 { thread, messages }
 *   PATCH  /claude/threads/:id { title?, archived?, read?, tutor_visible?, language? } → { thread }
 *   DELETE /claude/threads/:id → { deleted: true } (a tombstone the next `?since=` list reports)
 *   POST   /admin/claude-threads/backfill { user_id? } (admin) → { counts } — the copy again, idempotent
 *
 * Intents: `ask` (every context) is answered by the Claude agent harness, streamed; a general chat may
 * START with ✏️ check / 🔍 explain / translate — the Coach's structured first replies (coach-replies.ts,
 * not streamed); its later messages are the Coach's follow-ups. A translate start with `clarify: true` (the
 * app can show it) may be answered by "Which do you mean?" (an analysis `{ kind: 'clarify' }`,
 * shared/coach/clarify.ts); the next message sent while that question is the thread's last message is the
 * answer, and its reply is the translation for that reading (an analysis again, never a chat turn). The
 * retry takes `{ clarify: true }` too.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env } from '../types';
import * as db from '../db/queries';
import {
  CLAUDE_CONTEXT_KINDS,
  CLAUDE_TITLE_MAX,
  intentsFor,
  parseClaudeContext,
  parseExerciseAnswer,
  parseIntent,
  parseStoredContext,
  previewOf,
  titleFor,
  type ClaudeContextKind,
  type ClaudeContextSnapshot,
  type ClaudeIntent,
  type ClaudeThreadContext,
} from '@shared/claude/context';
import { practiceReplyLanguage, practiceSnapshot, practiceVoiceFor } from '@shared/claude/practice';
import { conversationAction, openClarification, resolveCoachAction } from '@shared/coach';
import { COACH_ASK_MAX_CHARS } from '@shared/coach/askChat';
import { parseAskLanguage, turnLanguage, type AskLanguage } from '@shared/study/askClaude';
import { askCheckContext, askSettings, checkAskQuestion } from '../services/ask-claude';
import { fakeAskChecker } from '../services/claude-agent/check-fake';
import { chatMessageCheckSeed, coachAvailable, enqueueCoachReply, lessonSentenceSeed, retryCoachReply, sweepStaleCoachReplies } from '../services/coach-replies';
import { loadDiscussedMessage } from '../services/claude-agent/contexts/chat_message';
import { exerciseAt } from '../services/claude-agent/contexts/exercise';
import { exerciseTypeInfo } from '@shared/lesson/registry';
import { ClaudeContextError } from '../services/claude-agent/types';
import { backfillClaudeThreads, ensureClaudeThreadsBackfilled, ensureLegacyPracticeThread } from '../services/claude-agent/backfill';
import { adminMiddleware } from '../middleware/auth';
import { startThreadTurn } from '../services/claude-agent/thread-turn';
import * as store from '../services/claude-agent/store';

const threads = new Hono<{ Bindings: Env }>();

const CLIENT_ID_MAX = 100;

function userIdOf(c: Context<{ Bindings: Env }>): string {
  return (c.get('user' as never) as { id: string }).id;
}

function waitUntilOf(c: Context<{ Bindings: Env }>): ((p: Promise<unknown>) => void) | undefined {
  try {
    const ctx = c.executionCtx;
    return (p) => ctx.waitUntil(p);
  } catch {
    return undefined;
  }
}

function clientIdOf(v: unknown): string | null {
  return typeof v === 'string' && v.trim() && v.length <= CLIENT_ID_MAX ? v.trim() : null;
}

const hasHan = (t: string) => /\p{Script=Han}/u.test(t);

/** The language of an ask turn: the request's choice, the thread's, the account's; "in English please" wins. */
async function askTurnLanguage(database: D1Database, userId: string, requested: unknown, thread: string | null | undefined, text: string): Promise<AskLanguage> {
  const setting = parseAskLanguage(requested) ?? parseAskLanguage(thread) ?? (await askSettings(database, userId)).language;
  return turnLanguage(setting, text);
}

/** The context checked against the caller (404 / 403) + its snapshot for the badge. */
async function checkedContext(c: Context<{ Bindings: Env }>, userId: string, ctx: ClaudeThreadContext): Promise<ClaudeContextSnapshot> {
  if (ctx.kind === 'card') {
    const note = await db.getNoteById(c.env.DB, ctx.note_id, userId);
    if (!note) throw new ClaudeContextError('Note not found', 404);
    const deck = await db.getDeckById(c.env.DB, note.deck_id, userId);
    return { label: note.hanzi.slice(0, 80), ...(deck?.name ? { sublabel: deck.name.slice(0, 80) } : {}) };
  }
  if (ctx.kind === 'chat_message') {
    const m = await loadDiscussedMessage(c.env, ctx.message_id, userId);
    const label = previewOf(m.content || '').slice(0, 40);
    return label ? { label } : {};
  }
  if (ctx.kind === 'reader') {
    const reader = await c.env.DB.prepare('SELECT user_id, title_chinese FROM graded_readers WHERE id = ?').bind(ctx.reader_id).first<{ user_id: string; title_chinese: string }>();
    if (!reader) throw new ClaudeContextError('Reader not found', 404);
    if (reader.user_id !== userId) throw new ClaudeContextError('Access denied', 403);
    if (ctx.page_id) {
      const page = await c.env.DB.prepare('SELECT page_number FROM reader_pages WHERE id = ? AND reader_id = ?').bind(ctx.page_id, ctx.reader_id).first<{ page_number: number }>();
      if (!page) throw new ClaudeContextError('Page not found', 404);
    }
    return { label: reader.title_chinese.slice(0, 80) };
  }
  if (ctx.kind === 'exercise') {
    const lesson = await c.env.DB.prepare('SELECT user_id, title, spec FROM custom_lessons WHERE id = ?').bind(ctx.lesson_id).first<{ user_id: string; title: string; spec: string }>();
    if (!lesson) throw new ClaudeContextError('Lesson not found', 404);
    if (lesson.user_id !== userId) throw new ClaudeContextError('Access denied', 403);
    const found = exerciseAt(lesson.spec, ctx.exercise_key);
    if (!found) throw new ClaudeContextError('Exercise not found', 404);
    const type = String(found.exercise.type);
    // The stored spec's type wins over what the app sent (the chips read it).
    (ctx as { exercise_type?: string }).exercise_type = type;
    return { label: (exerciseTypeInfo(type)?.name ?? type).slice(0, 80), ...(lesson.title ? { sublabel: lesson.title.slice(0, 80) } : {}) };
  }
  if (ctx.kind === 'practice') {
    // An old practice chat (copied in, read-only) can't be started again; a card's role-play: its card.
    if (ctx.conversation_id) throw new ClaudeContextError('Old practice chats can’t be started again — start a new role-play', 400);
    if (ctx.note_id) {
      const note = await db.getNoteById(c.env.DB, ctx.note_id, userId);
      if (!note) throw new ClaudeContextError('Note not found', 404);
      return { label: note.hanzi.slice(0, 80), ...(ctx.ai_role ? { sublabel: ctx.ai_role.slice(0, 80) } : {}) };
    }
    return practiceSnapshot(ctx);
  }
  return {};
}

/** The language of a role-play turn: a line is Chinese; help (💡 / 🆘 / ✏️, "how do I say") the account's. */
async function practiceTurnLanguage(database: D1Database, userId: string, requested: unknown, thread: string | null | undefined, text: string): Promise<AskLanguage> {
  return practiceReplyLanguage(text, await askTurnLanguage(database, userId, requested, thread, text));
}

function badRequest(c: Context<{ Bindings: Env }>, error: string) {
  return c.json({ error }, 400);
}

/** A card question's typed answer from the body: { answer, correct? }, null to clear, undefined = leave it. */
function typedOf(v: unknown): { answer: string; correct?: string } | null | undefined {
  if (v === null) return null;
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  const answer = typeof r.answer === 'string' ? r.answer.trim().slice(0, 400) : '';
  if (!answer) return null;
  const correct = typeof r.correct === 'string' && r.correct.trim() ? r.correct.trim().slice(0, 400) : undefined;
  return correct ? { answer, correct } : { answer };
}

/**
 * The fields of a reader / exercise context a follow-up may bring up to date: a reader's `looked_up` /
 * `said_wrong` (arrays; [] / null take them out), an exercise's `answer` (null takes it out).
 * Unset fields stay as they are; null when the body has none.
 */
function contextFieldsOf(kind: 'reader' | 'exercise', body: Record<string, unknown>): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  if (kind === 'reader') {
    for (const k of ['looked_up', 'said_wrong'] as const) {
      if (body[k] === undefined) continue;
      const parsed = parseClaudeContext({ kind: 'reader', reader_id: 'x', [k]: body[k] }) as Record<string, unknown> | null;
      out[k] = parsed?.[k] ?? null;
    }
  } else if (body.answer !== undefined) {
    out.answer = parseExerciseAnswer(body.answer) ?? null;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * A card thread: my question through the chat's "check my Chinese", in the background (never in the
 * reply's way). Stored on my message as `auto_check`. Never throws.
 */
async function checkCardQuestion(c: Context<{ Bindings: Env }>, userId: string, noteId: string, threadId: string, message: store.MessageRow): Promise<void> {
  const work = (async () => {
    const [settings, note, before] = await Promise.all([
      askSettings(c.env.DB, userId),
      db.getNoteById(c.env.DB, noteId, userId),
      store.getThreadMessages(c.env.DB, threadId),
    ]);
    if (!note) return;
    // The conversation so far (question / answer pairs before this message), as the check's context.
    const history: Array<{ question: string; answer: string }> = [];
    for (const m of before) {
      if (m.id === message.id) break;
      if (m.role === 'user') history.push({ question: m.content, answer: '' });
      else if (history.length && m.content_type === 'text' && !m.status) history[history.length - 1].answer = m.content;
    }
    const result = await checkAskQuestion(c.env, settings.autoCheck, message.content, askCheckContext(note, history), c.env.E2E_TEST_MODE === 'true' ? { check: fakeAskChecker } : {});
    if (result) await store.setMessageAutoCheck(c.env.DB, message.id, result);
  })().catch((err) => console.error('[claude-threads] question check failed', message.id, err instanceof Error ? err.message : err));
  const wait = waitUntilOf(c);
  if (wait) wait(work);
  else await work;
}

threads.get('/claude/threads', async (c) => {
  const userId = userIdOf(c);
  try {
    await ensureClaudeThreadsBackfilled(c.env.DB, userId);
  } catch (err) {
    // The list never fails on the copy; it runs again next time (nothing was stamped).
    console.error('[claude-threads] backfill failed', userId, err instanceof Error ? err.message : err);
  }
  await sweepStaleCoachReplies(c.env.DB, userId);
  const q = c.req.query();
  const contextKind = q.context_kind && (CLAUDE_CONTEXT_KINDS as readonly string[]).includes(q.context_kind) ? (q.context_kind as ClaudeContextKind) : null;
  if (q.context_kind && !contextKind) return badRequest(c, `context_kind must be one of ${CLAUDE_CONTEXT_KINDS.join(', ')}`);
  const since = q.since && !Number.isNaN(Date.parse(q.since)) ? new Date(q.since).toISOString() : null;
  if (q.since && !since) return badRequest(c, 'since must be an ISO time');
  const archived = q.archived === '1' || q.archived === 'true' ? true : q.archived === 'all' ? null : false;
  const limit = q.limit ? Number(q.limit) : undefined;
  const out = await store.listThreads(c.env.DB, userId, {
    since,
    limit: Number.isFinite(limit) ? limit : undefined,
    contextKind,
    noteId: q.note_id || null,
    contextRef: q.context_ref ? q.context_ref.slice(0, 220) : null,
    archived: since ? null : archived,
  });
  return c.json(out);
});

threads.post('/claude/threads', async (c) => {
  const userId = userIdOf(c);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  // A context without a kind is the general one: Lab v0.867–0.868 sent `context: {}` for a new
  // Chats-tab chat (its Json leaves `kind` out while it holds the default, "general").
  const rawContext = body.context && typeof body.context === 'object' && !('kind' in (body.context as object))
    ? { ...(body.context as Record<string, unknown>), kind: 'general' }
    : body.context;
  let context = parseClaudeContext(rawContext ?? { kind: 'general' });
  if (!context) return badRequest(c, 'context must be { kind: general } | { kind: card, note_id } | { kind: practice, scenario | note_id } | { kind: chat_message, message_id } | { kind: reader, reader_id, page_id? } | { kind: exercise, lesson_id, exercise_key }');
  const intent: ClaudeIntent | null = body.intent === undefined || body.intent === null ? 'ask' : parseIntent(body.intent);
  if (!intent) return badRequest(c, 'intent must be ask, check, explain or translate');
  if (!intentsFor(context.kind).includes(intent)) return badRequest(c, `A ${context.kind} chat takes ${intentsFor(context.kind).join(', ') || 'no messages'} here`);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  // A role-play may start with no message: Claude opens the scene.
  if (!text && context.kind !== 'practice') return badRequest(c, 'text is required');
  if (text.length > COACH_ASK_MAX_CHARS) return badRequest(c, `Keep a message under ${COACH_ASK_MAX_CHARS} characters`);
  if (intent !== 'ask') {
    const resolved = resolveCoachAction(text, intent);
    if (!resolved.ok) return badRequest(c, resolved.error);
  }
  const clientId = clientIdOf(body.client_id);
  const messageClientId = clientIdOf(body.message_client_id);
  // "Open in Coach" from a chat message (docs/CHAT.md "Chat ↔ Coach"): a check / explain of it in a new chat.
  const chatMessageId = typeof body.chat_message_id === 'string' && body.chat_message_id.trim() ? body.chat_message_id.trim().slice(0, 100) : null;
  if (chatMessageId && (context.kind !== 'general' || intent === 'ask')) return badRequest(c, 'chat_message_id goes with a check, explain or translate in a new chat');

  if (clientId) {
    const existing = await store.getThreadByClientId(c.env.DB, userId, clientId);
    if (existing) {
      const messages = await store.getThreadMessages(c.env.DB, existing.id);
      return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, existing.id), messages: messages.map(store.toThreadMessage), existing: true }, 200);
    }
  }
  const general = context.kind === 'general';
  const requestedTitle = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, CLAUDE_TITLE_MAX) : null;
  // A role-play is named after its situation ("Practice: 在饭店点菜"), not its first line.
  const titleContext = context;
  const titleOf = (snap: ClaudeContextSnapshot) => requestedTitle ?? titleFor({ ...titleContext, ...snap }, titleContext.kind === 'practice' ? '' : text);
  // The same message opened in the same way again: its chat, not a second one (the old Coach page did the same).
  if (chatMessageId) {
    const existing = await db.getCoachConversationBySource(c.env.DB, userId, chatMessageId);
    if (existing && conversationAction(existing) === intent && (existing.title === titleOf({}) || existing.title === text.slice(0, 120))) {
      await sweepStaleCoachReplies(c.env.DB, userId, existing.id);
      const messages = await store.getThreadMessages(c.env.DB, existing.id);
      return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, existing.id), messages: messages.map(store.toThreadMessage), existing: true }, 200);
    }
  }
  // My own message's stored auto-check IS the ✏️ Check analysis: shown at once, no Claude call. So is a lesson
  // sentence's check ("Open in Coach" under a sentence_making verdict — `sentence_check`: the same checker's answer).
  const sentenceCheck = body.sentence_check;
  if (sentenceCheck !== undefined && (context.kind !== 'general' || intent !== 'check')) return badRequest(c, 'sentence_check goes with a check in a new chat');
  const seeded = chatMessageId && intent !== 'ask'
    ? await chatMessageCheckSeed(c.env.DB, userId, chatMessageId, intent, text)
    : sentenceCheck !== undefined ? await lessonSentenceSeed(c.env.DB, sentenceCheck, text) : null;
  if (!seeded && !coachAvailable(c.env)) return c.json({ error: 'AI is not configured', retryable: false }, 503);

  let snapshot: ClaudeContextSnapshot;
  try {
    snapshot = await checkedContext(c, userId, context);
  } catch (err) {
    if (err instanceof ClaudeContextError) return c.json({ error: err.message }, err.status);
    throw err;
  }
  if (context.kind === 'practice') context = { ...context, voice_id: practiceVoiceFor(context) };
  const language =
    context.kind === 'practice'
      ? text
        ? await practiceTurnLanguage(c.env.DB, userId, body.language, null, text)
        : 'zh'
      : intent === 'ask' && context.kind !== 'chat_message'
        ? await askTurnLanguage(c.env.DB, userId, body.language, null, text)
        : null;
  const threadLanguage = parseAskLanguage(body.language);
  const { thread, created } = await store.createThread(c.env.DB, {
    userId,
    clientId,
    context,
    snapshot,
    title: titleOf(snapshot),
    sourceMessageId: chatMessageId,
    // Older apps list general chats on the Coach page by action / kind.
    action: general ? intent : null,
    kind: general && intent === 'ask' ? 'ask' : null,
    inputLanguage: hasHan(text) || context.kind === 'practice' ? 'zh' : 'en',
    language: threadLanguage,
    source: context.kind === 'practice' ? 'practice' : 'app',
  });
  if (!created) {
    const messages = await store.getThreadMessages(c.env.DB, thread.id);
    return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, thread.id), messages: messages.map(store.toThreadMessage), existing: true }, 200);
  }
  if (!text) {
    // Claude speaks first (a role-play's opener).
    const opener = await store.appendOpener(c.env.DB, thread.id, language);
    await startReply(c, opener);
    return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, thread.id), messages: [store.toThreadMessage(opener)] }, 202);
  }
  const turn = await store.appendTurn(
    c.env.DB,
    { threadId: thread.id, clientId: messageClientId, role: 'user', content: text, intent },
    { contentType: intent === 'ask' ? 'text' : 'analysis', answerLang: language },
  );
  if (turn.reply && seeded && turn.created) await store.finishTurn(c.env.DB, turn.reply.id, thread.id, JSON.stringify(seeded), null, null);
  // `clarify: true` = this app can show Translate's "Which do you mean?" (shared/coach/clarify.ts).
  else if (turn.reply) await startReply(c, turn.reply, { clarify: body.clarify === true && intent === 'translate' });
  if (context.kind === 'card' && intent === 'ask' && body.quick !== true) await checkCardQuestion(c, userId, context.note_id, thread.id, turn.user);
  const rows = seeded && turn.created ? await store.getThreadMessages(c.env.DB, thread.id) : [turn.user, turn.reply].filter((m): m is store.MessageRow => !!m);
  const messages = rows.map(store.toThreadMessage);
  return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, thread.id), messages }, seeded ? 201 : 202);
});

/** The reply starts: a structured Coach reply on its queue, an ask turn inline (+ the watchdog). */
async function startReply(c: Context<{ Bindings: Env }>, reply: store.MessageRow, opts: { clarify?: boolean } = {}): Promise<void> {
  if (reply.content_type === 'text') await startThreadTurn(c.env, reply.id, { waitUntil: waitUntilOf(c) });
  else await enqueueCoachReply(c.env, reply.id, waitUntilOf(c), opts);
}

/**
 * Translate asked "Which do you mean?" and nothing came after it (shared/coach/clarify.ts `openClarification`):
 * the message being sent answers it, so its reply is the translation for that reading (an analysis on the
 * coach-reply-queue), not a follow-up chat turn.
 */
async function answersClarification(database: D1Database, threadId: string): Promise<boolean> {
  const last = await database
    .prepare('SELECT role, content_type, content, status FROM coach_messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
    .bind(threadId)
    .first<{ role: string; content_type: string; content: string; status: string | null }>();
  return !!last && !!openClarification([last]);
}

threads.get('/claude/threads/:id', async (c) => {
  const userId = userIdOf(c);
  const id = c.req.param('id');
  let thread = await store.getThreadRow(c.env.DB, userId, id);
  // An old Claude practice chat opened by its link (`/connections/:relId/chat/:convId` → `pc-<id>`)
  // before the lazy copy reached it: copied now (docs/CHAT.md "Practice with Claude").
  if (!thread && id.startsWith('pc-') && (await ensureLegacyPracticeThread(c.env.DB, userId, id.slice(3)))) {
    thread = await store.getThreadRow(c.env.DB, userId, id);
  }
  if (!thread) return c.json({ error: 'Chat not found' }, 404);
  const sinceRaw = c.req.query('since');
  const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw).toISOString() : null;
  if (sinceRaw && !since) return badRequest(c, 'since must be an ISO time');
  await sweepStaleCoachReplies(c.env.DB, userId, id);
  const serverTime = await store.serverNowIso(c.env.DB);
  const messages = await store.getThreadMessages(c.env.DB, id, since);
  if (thread.unread > 0) await store.markThreadRead(c.env.DB, userId, id);
  return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, id), messages: messages.map(store.toThreadMessage), server_time: serverTime });
});

threads.post('/claude/threads/:id/messages', async (c) => {
  const userId = userIdOf(c);
  const id = c.req.param('id');
  const thread = await store.getThreadRow(c.env.DB, userId, id);
  if (!thread) return c.json({ error: 'Chat not found' }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return badRequest(c, 'text is required');
  if (text.length > COACH_ASK_MAX_CHARS) return badRequest(c, `Keep a message under ${COACH_ASK_MAX_CHARS} characters`);
  const intent = body.intent === undefined || body.intent === null ? 'ask' : parseIntent(body.intent);
  // ✏️ Check / 🔍 Explain / Translate start a chat; inside one, every message is a question.
  if (intent !== 'ask') return badRequest(c, 'Check, Explain and Translate start a new chat — send this as a question');
  const clientId = clientIdOf(body.client_id);

  if (clientId) {
    const existing = await c.env.DB.prepare('SELECT id FROM coach_messages WHERE conversation_id = ? AND client_id = ?').bind(id, clientId).first<{ id: string }>();
    if (existing) {
      const turn = await store.appendTurn(c.env.DB, { threadId: id, clientId, role: 'user', content: text, intent: 'ask' }, { contentType: 'text' });
      const messages = [turn.user, turn.reply].filter((m): m is store.MessageRow => !!m).map(store.toThreadMessage);
      return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, id), messages, existing: true }, 200);
    }
  }
  if (thread.read_only) return c.json({ error: 'This chat can’t continue here yet' }, 409);
  if (!coachAvailable(c.env)) return c.json({ error: 'AI is not configured', retryable: false }, 503);
  await sweepStaleCoachReplies(c.env.DB, userId, id);
  const busy = await c.env.DB
    .prepare("SELECT 1 FROM coach_messages WHERE conversation_id = ? AND status = 'pending' AND content_type != 'mistake_lesson' LIMIT 1")
    .bind(id)
    .first();
  if (busy) return c.json({ error: 'Claude is still answering your last message.' }, 409);

  const kind = thread.context_kind ?? 'general';
  // A card question asked on a later showing of the card: its typed answer (or none) for Claude.
  const typed = kind === 'card' ? typedOf(body.typed) : undefined;
  if (typed !== undefined) await store.setCardTyped(c.env.DB, userId, id, typed);
  // A reader page's looked-up words / an exercise's answer, as they stand on this showing.
  if (kind === 'reader' || kind === 'exercise') {
    const fields = contextFieldsOf(kind, body);
    if (fields) await store.setContextFields(c.env.DB, userId, id, kind, fields);
  }
  const coachFollowUp = kind === 'general' && !!(await c.env.DB.prepare("SELECT 1 FROM coach_messages WHERE conversation_id = ? AND content_type = 'analysis' LIMIT 1").bind(id).first());
  // An answer to Translate's "Which do you mean?": the reply is the translation (an analysis), never a chat turn.
  const clarifyAnswer = coachFollowUp && (await answersClarification(c.env.DB, id));
  const language =
    kind === 'chat_message' || coachFollowUp
      ? null
      : kind === 'practice'
        ? await practiceTurnLanguage(c.env.DB, userId, body.language, thread.language, text)
        : await askTurnLanguage(c.env.DB, userId, body.language, thread.language, text);
  const turn = await store.appendTurn(c.env.DB, { threadId: id, clientId, role: 'user', content: text, intent: 'ask' }, { contentType: clarifyAnswer ? 'analysis' : 'text', answerLang: language });
  if (turn.reply && turn.created) await startReply(c, turn.reply);
  if (turn.created && kind === 'card' && body.quick !== true) {
    const ctx = parseStoredContext(thread.context_kind, thread.context_json);
    if (ctx.kind === 'card') await checkCardQuestion(c, userId, ctx.note_id, id, turn.user);
  }
  const messages = [turn.user, turn.reply].filter((m): m is store.MessageRow => !!m).map(store.toThreadMessage);
  return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, id), messages }, turn.created ? 202 : 200);
});

threads.post('/claude/threads/:id/messages/:messageId/retry', async (c) => {
  const userId = userIdOf(c);
  const id = c.req.param('id');
  const messageId = c.req.param('messageId');
  const thread = await store.getThreadRow(c.env.DB, userId, id);
  if (!thread) return c.json({ error: 'Chat not found' }, 404);
  if (thread.read_only) return c.json({ error: 'This chat can’t continue here yet' }, 409);
  if (!coachAvailable(c.env)) return c.json({ error: 'AI is not configured', retryable: false }, 503);
  await sweepStaleCoachReplies(c.env.DB, userId, id);
  const row = await c.env.DB.prepare('SELECT * FROM coach_messages WHERE id = ? AND conversation_id = ?').bind(messageId, id).first<store.MessageRow>();
  if (!row) return c.json({ error: 'Message not found' }, 404);
  const reopened = row.content_type === 'text' ? await store.reopenTurn(c.env.DB, messageId) : await retryCoachReply(c.env.DB, messageId);
  if (!reopened) return c.json({ error: 'That reply is not waiting for a retry' }, 409);
  const retryBody = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  await startReply(c, row, { clarify: retryBody.clarify === true });
  const messages = await store.getThreadMessages(c.env.DB, id);
  return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, id), messages: messages.map(store.toThreadMessage) }, 202);
});

threads.patch('/claude/threads/:id', async (c) => {
  const userId = userIdOf(c);
  const id = c.req.param('id');
  const thread = await store.getThreadRow(c.env.DB, userId, id);
  if (!thread) return c.json({ error: 'Chat not found' }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const patch: store.ThreadPatch = {};
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim()) return badRequest(c, 'title must be a non-empty string');
    patch.title = body.title.trim().slice(0, CLAUDE_TITLE_MAX);
  }
  if (body.archived !== undefined) {
    if (typeof body.archived !== 'boolean') return badRequest(c, 'archived must be true or false');
    patch.archived = body.archived;
  }
  if (body.read !== undefined) {
    if (body.read !== true) return badRequest(c, 'read must be true');
    patch.read = true;
  }
  if (body.tutor_visible !== undefined) {
    if (body.tutor_visible !== null && typeof body.tutor_visible !== 'boolean') return badRequest(c, 'tutor_visible must be true, false or null');
    patch.tutor_visible = body.tutor_visible as boolean | null;
  }
  if (body.language !== undefined) {
    const language = body.language === null ? null : parseAskLanguage(body.language);
    if (body.language !== null && !language) return badRequest(c, "language must be 'zh', 'en' or null");
    patch.language = language;
  }
  await store.patchThread(c.env.DB, userId, id, patch);
  return c.json({ thread: await store.getThreadSummary(c.env.DB, userId, id) });
});

threads.delete('/claude/threads/:id', async (c) => {
  const userId = userIdOf(c);
  const deleted = await store.deleteThread(c.env.DB, userId, c.req.param('id'));
  if (!deleted) return c.json({ error: 'Chat not found' }, 404);
  return c.json({ deleted: true });
});

// Admin: run the copy again (idempotent) for one account — `user_id` (default: the caller).
threads.post('/admin/claude-threads/backfill', adminMiddleware, async (c) => {
  const user = c.get('user' as never) as { id: string };
  const body = await c.req.json<{ user_id?: unknown }>().catch(() => ({} as { user_id?: unknown }));
  const target = typeof body.user_id === 'string' && body.user_id ? body.user_id : user.id;
  const exists = await c.env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(target).first();
  if (!exists) return c.json({ error: 'User not found' }, 404);
  return c.json({ user_id: target, counts: await backfillClaudeThreads(c.env.DB, target) });
});

export default threads;
