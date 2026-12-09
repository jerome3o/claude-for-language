/**
 * 情景对话 — the Spanish app's voice role-play (docs/SPANISH_APP.md "情景对话 voice role-play").
 * Mounted at /api/es/roleplay by routes/es/index.ts, behind its es-only gate (a zh session never gets
 * here). Every thread is the caller's own (store.ts `getEsRolePlayThread` scopes by user).
 *
 *   GET    /api/es/roleplay              → { conversations: [{ id, title, scenario_id, level, custom?,
 *                                             created_at, last_message_at, turns, ended }] } newest first
 *   POST   /api/es/roleplay              { scenario_id, level?: 'A2' | 'B1', custom?, client_id? }
 *                                          → 201 { conversation, line: { id, text }, audio } — Claude opens
 *                                          the scene (idempotent by client_id: a resend gets the same one)
 *   GET    /api/es/roleplay/:id          → { conversation, messages: [{ id, role, text }], summary | null }
 *   POST   /api/es/roleplay/:id/turns    { text, client_id?, unsure?: string[] } → { said: { id, text }, line: { id, text }, audio }
 *                                          — her transcribed line (+ the spans the recognizer was unsure of),
 *                                          Claude's answer in role and its clip;
 *                                          a resend (same client_id) gets the stored answer again
 *   POST   /api/es/roleplay/:id/end      → { summary: { overall, corrections: [{ said, better, meaning,
 *                                          why }] } } — "结束": the corrections (structuredCall), stored;
 *                                          the conversation is then closed (idempotent)
 *   DELETE /api/es/roleplay/:id          → { ok: true }
 *
 * `audio` = `{ mime, base64, voice }` — Claude's line in HER es-ES voice (GET /api/es/me `voice`), made
 * at interactive priority and sent with the line so it plays at once — or null (`audio_error`: busy |
 * unavailable | failed): the line still shows, the app says the voice is not available right now.
 *
 * Errors: 400 { code } bad input, 404 not hers, 409 { code: 'ended' | 'too_long' }, 503 { retryable }
 * when Claude is busy / not set up, 502 when it refused. Costly POSTs are in the `ai` cost group.
 */
import { Hono, type Context } from 'hono';
import type { Env, User } from '../../types';
import {
  cleanEsRolePlayText,
  cleanEsRolePlayUnsure,
  esRolePlayTitle,
  parseEsRolePlayStart,
  parseStoredEsRolePlay,
  parseStoredEsRolePlaySummary,
  ES_ROLEPLAY_MAX_TURNS,
  ES_ROLEPLAY_TEXT_MAX,
  type EsRolePlayContext,
  type EsRolePlaySummary,
} from '@shared/es/roleplay';
import * as store from '../../services/claude-agent/store';
import { ClaudeContextError } from '../../services/claude-agent';
import { StructuredCallError } from '../../services/structured-call';
import { esRolePlayClient, nextEsRolePlayLine, type StoredLine } from '../../services/es/roleplay/turn';
import { speakEsRolePlayLine, type EsRolePlaySpeech } from '../../services/es/roleplay/speech';
import { summarizeEsRolePlay } from '../../services/es/roleplay/summary';

type Ctx = Context<{ Bindings: Env }>;

const roleplay = new Hono<{ Bindings: Env }>();

const CLIENT_ID_MAX = 100;

function clientIdOf(v: unknown): string | null {
  return typeof v === 'string' && v.trim() && v.length <= CLIENT_ID_MAX ? v.trim() : null;
}

function conversationOf(row: Pick<store.ThreadRow, 'id' | 'title' | 'context_json' | 'created_at' | 'last_message_at' | 'read_only'>, turns: number) {
  const ctx = parseStoredEsRolePlay(row.context_json);
  return {
    id: row.id,
    title: row.title,
    scenario_id: ctx.scenario_id,
    level: ctx.level,
    ...(ctx.custom ? { custom: ctx.custom } : {}),
    created_at: row.created_at,
    last_message_at: row.last_message_at,
    turns,
    ended: !!row.read_only,
  };
}

function audioBody(speech: EsRolePlaySpeech) {
  return speech.ok ? { audio: { mime: speech.mime, base64: speech.base64, voice: speech.voice } } : { audio: null, audio_error: speech.reason };
}

/** The unsure spans stored on her message (meta JSON). */
function unsureOf(meta: string | null): string[] {
  try {
    const v = meta ? (JSON.parse(meta) as { unsure?: unknown }) : null;
    return Array.isArray(v?.unsure) ? v!.unsure.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Text lines of the thread, in order (what the model and the app see). */
function linesOf(rows: readonly store.MessageRow[]): StoredLine[] {
  return rows
    .filter((m) => !m.status && m.content_type === 'text')
    .map((m) => {
      const unsure = m.role === 'user' ? unsureOf(m.meta) : [];
      return { role: m.role, content: m.content, content_type: m.content_type, status: m.status, ...(unsure.length ? { unsure } : {}) };
    });
}

/** A model failure as the app reads it: 503 retryable (busy, timeout) or 502 (refused). */
function modelFailure(c: Ctx, err: unknown) {
  if (err instanceof ClaudeContextError) return c.json({ error: err.message }, err.status);
  const retryable = !(err instanceof StructuredCallError) || err.retryable;
  console.error('[es_roleplay] model failed:', err instanceof Error ? err.message : err);
  return c.json({ error: 'Claude could not answer right now — try again', code: 'model_failed', retryable }, retryable ? 503 : 502);
}

roleplay.get('/', async (c) => {
  const user = c.get('user') as User;
  const rows = await store.listEsRolePlayThreads(c.env.DB, user.id);
  return c.json({ conversations: rows.map((r) => conversationOf({ ...r, read_only: r.ended }, Number(r.turns) || 0)) });
});

roleplay.post('/', async (c) => {
  const user = c.get('user') as User;
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) return c.json({ error: 'A JSON body is required', code: 'bad_request' }, 400);
  const parsed = parseEsRolePlayStart(body);
  if (!parsed.ok) return c.json({ error: `Cannot start this role-play: ${parsed.problem}`, code: parsed.problem }, 400);
  const client = esRolePlayClient(c.env);
  if (!client) return c.json({ error: 'Claude is not set up on this server', code: 'no_ai', retryable: false }, 503);

  const ctx: EsRolePlayContext = parsed.context;
  const { thread } = await store.createEsRolePlayThread(c.env.DB, { userId: user.id, clientId: clientIdOf(body.client_id), context: ctx, title: esRolePlayTitle(ctx) });
  const stored = (await store.getThreadMessages(c.env.DB, thread.id)).filter((m) => m.content_type === 'text' && !m.status);
  // A resend of a start whose opening line is already there: the same line (and its clip) again.
  const opened = stored.find((m) => m.role === 'assistant');
  if (opened) {
    const speech = await speakEsRolePlayLine(c.env, opened.content, user.es_voice, ctx.level);
    return c.json({ conversation: conversationOf(thread, 0), line: { id: opened.id, text: opened.content }, ...audioBody(speech) }, 201);
  }
  let line: string;
  try {
    line = await nextEsRolePlayLine(c.env, user.id, thread.id, ctx, [], null, client);
  } catch (err) {
    return modelFailure(c, err);
  }
  const [speech, ids] = await Promise.all([speakEsRolePlayLine(c.env, line, user.es_voice, ctx.level), store.appendEsRolePlayExchange(c.env.DB, thread.id, null, line)]);
  return c.json({ conversation: conversationOf(thread, 0), line: { id: ids.replyId, text: line }, ...audioBody(speech) }, 201);
});

roleplay.get('/:id', async (c) => {
  const user = c.get('user') as User;
  const thread = await store.getEsRolePlayThread(c.env.DB, user.id, c.req.param('id'));
  if (!thread) return c.json({ error: 'Not found' }, 404);
  const rows = await store.getThreadMessages(c.env.DB, thread.id);
  const messages = rows
    .filter((m) => m.content_type === 'text' && !m.status)
    .map((m) => {
      const unsure = m.role === 'user' ? unsureOf(m.meta) : [];
      return { id: m.id, role: m.role, text: m.content, ...(unsure.length ? { unsure } : {}) };
    });
  const summaryRow = rows.find((m) => m.content_type === store.ES_ROLEPLAY_SUMMARY_TYPE);
  return c.json({
    conversation: conversationOf(thread, messages.filter((m) => m.role === 'user').length),
    messages,
    summary: summaryRow ? parseStoredEsRolePlaySummary(summaryRow.content) : null,
  });
});

roleplay.post('/:id/turns', async (c) => {
  const user = c.get('user') as User;
  const thread = await store.getEsRolePlayThread(c.env.DB, user.id, c.req.param('id'));
  if (!thread) return c.json({ error: 'Not found' }, 404);
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  const text = cleanEsRolePlayText(body?.text);
  if (!text) return c.json({ error: 'Say something first', code: 'empty' }, 400);
  if (text.length > ES_ROLEPLAY_TEXT_MAX) return c.json({ error: 'That turn is too long', code: 'too_long_text' }, 400);
  const ctx = parseStoredEsRolePlay(thread.context_json);
  const clientId = clientIdOf(body?.client_id);

  // A resend of a turn that already got its answer: the same answer (the clip made again).
  if (clientId) {
    const done = await store.findEsRolePlayTurn(c.env.DB, thread.id, clientId);
    if (done?.reply) {
      const speech = await speakEsRolePlayLine(c.env, done.reply.content, user.es_voice, ctx.level);
      return c.json({ said: { id: done.user.id, text: done.user.content }, line: { id: done.reply.id, text: done.reply.content }, ...audioBody(speech) });
    }
  }
  if (thread.read_only) return c.json({ error: 'This conversation has ended', code: 'ended' }, 409);
  const stored = linesOf(await store.getThreadMessages(c.env.DB, thread.id));
  if (stored.filter((m) => m.role === 'user').length >= ES_ROLEPLAY_MAX_TURNS) return c.json({ error: 'This conversation is long enough — end it to see your feedback', code: 'too_long' }, 409);
  const client = esRolePlayClient(c.env);
  if (!client) return c.json({ error: 'Claude is not set up on this server', code: 'no_ai', retryable: false }, 503);

  let line: string;
  try {
    line = await nextEsRolePlayLine(c.env, user.id, thread.id, ctx, stored, text, client);
  } catch (err) {
    return modelFailure(c, err);
  }
  const [speech, ids] = await Promise.all([
    speakEsRolePlayLine(c.env, line, user.es_voice, ctx.level),
    store.appendEsRolePlayExchange(c.env.DB, thread.id, { content: text, clientId, unsure: cleanEsRolePlayUnsure(body?.unsure, text) }, line),
  ]);
  return c.json({ said: { id: ids.userId, text }, line: { id: ids.replyId, text: line }, ...audioBody(speech) });
});

/** What "结束" says when she never spoke: nothing to correct, no model call. */
export const ES_ROLEPLAY_SILENT_SUMMARY: EsRolePlaySummary = { overall: '这次还没有开口说话。下次试着说一两句，说错也没关系！', corrections: [] };

roleplay.post('/:id/end', async (c) => {
  const user = c.get('user') as User;
  const thread = await store.getEsRolePlayThread(c.env.DB, user.id, c.req.param('id'));
  if (!thread) return c.json({ error: 'Not found' }, 404);
  const existing = parseStoredEsRolePlaySummary(await store.getEsRolePlaySummary(c.env.DB, thread.id));
  if (existing) return c.json({ summary: existing });

  const ctx = parseStoredEsRolePlay(thread.context_json);
  const stored = linesOf(await store.getThreadMessages(c.env.DB, thread.id));
  let summary: EsRolePlaySummary;
  if (!stored.some((m) => m.role === 'user')) {
    summary = ES_ROLEPLAY_SILENT_SUMMARY;
  } else {
    if (c.env.E2E_TEST_MODE !== 'true' && !c.env.ANTHROPIC_API_KEY) return c.json({ error: 'Claude is not set up on this server', code: 'no_ai', retryable: false }, 503);
    try {
      summary = await summarizeEsRolePlay(c.env, ctx, stored);
    } catch (err) {
      return modelFailure(c, err);
    }
  }
  await store.saveEsRolePlaySummary(c.env.DB, user.id, thread.id, JSON.stringify(summary));
  // A double tap that raced this one: the first stored summary wins (deterministic id).
  const kept = parseStoredEsRolePlaySummary(await store.getEsRolePlaySummary(c.env.DB, thread.id)) ?? summary;
  return c.json({ summary: kept });
});

roleplay.delete('/:id', async (c) => {
  const user = c.get('user') as User;
  const thread = await store.getEsRolePlayThread(c.env.DB, user.id, c.req.param('id'));
  if (!thread) return c.json({ error: 'Not found' }, 404);
  await store.deleteThread(c.env.DB, user.id, thread.id);
  return c.json({ ok: true });
});

export default roleplay;
