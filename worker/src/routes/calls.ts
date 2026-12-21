/**
 * Video calls (experimental). Mounted under /api in index.ts after the auth
 * middleware — except the WebSocket, which authenticates with a join ticket
 * and is registered before it (see mountCallSocket).
 *
 *   GET    /calls/ice-servers                         STUN (+ TURN when configured)
 *   GET    /calls?relationship_id=&live=1             my calls, newest first
 *   POST   /calls                                     { relationship_id?, title? } → 201 call
 *   GET    /calls/:id                                 call + participants + pieces + transcript + report
 *   GET    /calls/:id/recap?max_segments=             what a recap of the lesson needs (services/calls/recap.ts): transcript by speaker
 *                                                     with offsets, board, chat, report, the caller's lesson notes + homework around it
 *   DELETE /calls/:id                                 the creator deletes a call and its audio
 *   POST   /calls/:id/join                            → { ticket, ws_path, ice_servers }
 *   POST   /calls/:id/end                             end for everyone (idempotent)
 *   POST   /calls/:id/leave                           { client_id, token } — the pagehide beacon (no session; the room's leave token)
 *   POST   /calls/:id/pieces                          register a recording piece { id, piece_index, started_at, mime_type }
 *   PUT    /calls/:id/pieces/:pieceId/chunks/:idx     raw audio bytes
 *   POST   /calls/:id/pieces/:pieceId/close           { chunk_count, duration_ms }
 *   POST   /calls/:id/process                         "Process now": close stale pieces, retry failures, redo the report
 *   POST   /calls/:id/flashcards                      { deck_id? (or a source deck ref "source:practice") | deck_name?, words: [...] } → notes made from the report
 *   POST   /calls/:id/board-images                    raw picture bytes (JPEG / PNG / WebP, ≤ 5 MB; type sniffed) → { key, width, height } —
 *                                                     🖼 a picture for a board page (services/calls/board-images.ts; members, live call, never a guest)
 *   POST   /calls/:id/gloss                           { text, direction?: zh|en } → zh { pinyin, english } / en { chinese, pinyin } — the text board's tab-complete (cached)
 *   POST   /calls/:id/goals/check                     { name, line?, meaning?, fixed, sentence } → { ok, reason, cached } — 🎯 is the structure really
 *                                                     used in this sentence? (services/calls/goals.ts; cost guard `ai`)
 *   GET    /calls/:id/ws?ticket=                      WebSocket into the CallRoom
 */

import { forwardableHeaders } from '../services/http/trusted-headers';
import { mediaPathFor } from './media';
import { resolveFrontendUrl } from '../services/hosts';
import { Hono } from 'hono';
import type { Env } from '../types';
import * as content from '../services/content';
import { ContentError } from '../services/content';
import { mergeTranscript, sanitizeInstance, type BoardItem, type CallChatMessage, type CallDiagEntry } from '@shared/calls';
import {
  CallError,
  createCall,
  deleteCallRows,
  getParticipants,
  listCalls,
  markCallEnded,
  requireCall,
} from '../services/calls/store';
import { closePiece, forceClosePieces, listPieces, registerPiece, storeChunk } from '../services/calls/recording';
import { advanceCallProcessing, reprocessCall } from '../services/calls/processing';
import { listCallActivities } from '../services/calls/activities';
import { callStudentId, listGameBests } from '../services/calls/game-bests';
import { listGameFeedback, pickGameRound, recordGameRound } from '../services/calls/game-feedback';
import { checkStructureUse, lessonGoals } from '../services/calls/goals';
import { lessonPlanOf } from '../services/calls/lesson-plan';
import { matchStructure } from '@shared/calls';
import { lessonRecapMaterial } from '../services/calls/recap';
import { advanceLessonProcessing, afterCallDeleted, lessonMaterial, lessonProcessingStatus, reportIsCurrent } from '../services/calls/lessons';
import { createJoinTicket, verifyJoinTicket } from '../services/calls/ticket';
import { getIceServers } from '../services/calls/ice';
import { alertCallStarted } from '../services/calls/alerts';
import { roomPresence, withPresence } from '../services/calls/presence';
import { pickTranscriber } from '../services/calls/transcribe';
import type { CallReport, CallReportWord } from '../services/calls/report';
import { StructuredCallError } from '../services/structured-call';
import { cachedGloss, glossBoardText, glossEnglishText, glossInFlight, glossOnce, glossRetryAfterSeconds, rememberGloss, takeGlossToken, validBoardGlossText } from '../services/calls/gloss';
import { glossReadingSources } from '../services/calls/gloss-sources';
import { glossDirectionOf, glossStoreKey, type GlossDirection, BOARD_IMAGE_MAX_BYTES } from '@shared/calls';
import { boardImageErrorStatus, storeBoardImage } from '../services/calls/board-images';
import { readBodyCapped } from '../services/image-bytes';

const calls = new Hono<{ Bindings: Env }>();

/** `c.executionCtx` throws outside a real request (tests): then work is awaited inline. */
function bgContext(c: { executionCtx: { waitUntil(p: Promise<unknown>): void } }): { waitUntil(p: Promise<unknown>): void } | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

function errorResponse(c: { json: (body: unknown, status?: number) => Response }, error: unknown, fallback: string): Response {
  if (error instanceof CallError) return c.json({ error: error.message }, error.status);
  if (error instanceof ContentError) return c.json({ error: error.message, problems: error.problems }, error.status as 400);
  console.error('[calls]', error);
  return c.json({ error: fallback }, 500);
}


calls.get('/calls/ice-servers', async (c) => c.json(await getIceServers(c.env)));

calls.get('/calls', async (c) => {
  try {
    const liveOnly = c.req.query('live') === '1';
    const list = await listCalls(c.env.DB, c.get('user').id, {
      relationshipId: c.req.query('relationship_id') || undefined,
      liveOnly,
    });
    // Who is in each live call right now (the banners announce only a call someone is in);
    // asking also ends rooms whose time is up, so a stale "live" row never survives a poll.
    await withPresence(c.env, list, bgContext(c));
    return c.json({ calls: liveOnly ? list.filter((call) => call.status === 'live') : list });
  } catch (error) {
    return errorResponse(c, error, 'Failed to load calls');
  }
});

calls.post('/calls', async (c) => {
  try {
    if (!c.env.CALL_ROOM) throw new CallError(503, 'Video calls are not set up on this server');
    const body: { relationship_id?: string | null; title?: string | null } = await c.req.json<{ relationship_id?: string | null; title?: string | null }>().catch(() => ({}));
    // The caller's web app (either address, services/hosts.ts), never an unknown Origin.
    const origin = resolveFrontendUrl(c.req.raw, c.env);
    const userId = c.get('user').id;
    // Someone is already in a call of this relationship (the other person called first, or it's
    // still going): join that one instead of starting a second, empty call.
    if (body.relationship_id) {
      const live = await listCalls(c.env.DB, userId, { relationshipId: body.relationship_id, liveOnly: true, limit: 5 });
      await withPresence(c.env, live, bgContext(c));
      const busy = live.find((call) => call.status === 'live' && (call.present_user_ids?.length ?? 0) > 0);
      if (busy) {
        const existing = await requireCall(c.env.DB, busy.id, userId);
        return c.json({ call: existing, reused: true }, 200);
      }
    }
    const { reused, ...call } = await createCall(c.env.DB, userId, body, { joinUrl: (id) => `${origin}/calls/${id}` });
    if (reused) return c.json({ call, reused: true }, 200);
    // Ring the other person's devices (Web Push) — never holds up the call. Arm the room so a
    // call nobody ever enters still ends by itself.
    c.executionCtx.waitUntil(alertCallStarted(c.env, call, userId));
    c.executionCtx.waitUntil(roomPresence(c.env, call.id, call.created_at));
    return c.json({ call }, 201);
  } catch (error) {
    return errorResponse(c, error, 'Failed to start the call');
  }
});

calls.get('/calls/:id', async (c) => {
  try {
    const call = await requireCall(c.env.DB, c.req.param('id'), c.get('user').id);
    // The review page shows the whole LESSON this call is part of (calls within two hours of each
    // other, shared/calls/lessons.ts): transcript, recordings, board, chat and the one report.
    const material = call.lesson_id ? await lessonMaterial(c.env.DB, call.lesson_id) : null;
    const lessonCallIds = material ? material.calls.map((x) => x.id) : [call.id];
    const [participants, pieces, segments, activities, goals, lessonPlan, gameFeedback] = await Promise.all([
      getParticipants(c.env.DB, call),
      listPieces(c.env.DB, ...lessonCallIds),
      material
        ? Promise.resolve({ results: material.segments })
        : c.env.DB
            .prepare('SELECT id, piece_id, user_id, start_ms, end_ms, text, language, pinyin, translation FROM call_transcript_segments WHERE call_id = ? ORDER BY start_ms')
            .bind(call.id)
            .all(),
      listCallActivities(c.env.DB, lessonCallIds).catch(() => []),
      lessonGoals(c.env.DB, lessonCallIds).catch(() => []),
      lessonPlanOf(c.env.DB, lessonCallIds).catch(() => null),
      listGameFeedback(c.env.DB, lessonCallIds).catch(() => []),
    ]);
    const { board_json, chat_json, summary_json, board_text, diagnostics_json, lesson_plan_json: _plan, ...rest } = call;
    const lessonReport = material?.lesson.summary_json ?? null;
    let processing = call.processing_status;
    if (material) {
      processing = lessonProcessingStatus(material.lesson, material.calls);
      // A lesson of several calls from before lessons existed gets its combined report on first view.
      if (material.lesson.processing_status === 'none' && material.calls.every((x) => x.status === 'ended') && !reportIsCurrent(material.lesson, material.calls)) {
        const kick = advanceLessonProcessing(c.env, material.lesson.id).catch((err) => console.error('[calls] lesson kick failed:', err));
        const bg = bgContext(c);
        if (bg) bg.waitUntil(kick);
        else await kick;
      }
    }
    return c.json({
      call: { ...rest, processing_status: processing },
      /** The lesson: its calls in order (one entry for a lesson of one call). */
      lesson: material
        ? {
            id: material.lesson.id,
            started_at: material.lesson.started_at,
            last_ended_at: material.lesson.last_ended_at,
            processing_status: processing,
            calls: material.calls.map((x) => ({ id: x.id, status: x.status, created_by: x.created_by, started_at: x.started_at, ended_at: x.ended_at, created_at: x.created_at })),
          }
        : null,
      participants,
      board: material ? material.board : board_json ? (JSON.parse(board_json) as BoardItem[]) : [],
      /** What was typed on the shared text board (the lesson's pages). */
      board_text: material ? material.boardText : board_text ?? '',
      chat: material ? material.chat : chat_json ? (JSON.parse(chat_json) as CallChatMessage[]) : [],
      /** Connection events both sides reported (ICE / socket changes, restarts, the route used) + the room's own lines. */
      diagnostics: material ? material.diagnostics : diagnostics_json ? (JSON.parse(diagnostics_json) as CallDiagEntry[]) : [],
      report: lessonReport ? (JSON.parse(lessonReport) as CallReport) : summary_json ? (JSON.parse(summary_json) as CallReport) : null,
      /** In-call activities played in the lesson (shared/call-activities), oldest first. */
      activities,
      /** 🎯 Structures the student aimed to use in the lesson (shared/calls/goals.ts), with what he said. */
      goals,
      /** 📋 This lesson's checklist (shared/calls/lessonPlan.ts; null = none): done in any call of the lesson = done. */
      lesson_plan: lessonPlan,
      /** 🎲 Game feedback for the lesson's in-call games (shared/call-activities/gameFeedback.ts), oldest first. */
      game_feedback: gameFeedback,
      pieces: await Promise.all(pieces.map(async (p) => ({
        id: p.id,
        call_id: p.call_id,
        user_id: p.user_id,
        piece_index: p.piece_index,
        started_at: p.started_at,
        duration_ms: p.duration_ms,
        status: p.status,
        error: p.error,
        provider: p.provider,
        // A signed link (6 h, a long review): call audio is private (shared/media/access.ts); requireCall checked the caller.
        audio_url: await mediaPathFor(c.env, p.audio_key, 6 * 3600),
      }))),
      transcript: mergeTranscript((segments.results ?? []) as Array<{ id: string; start_ms: number; end_ms: number }>),
      transcriber: pickTranscriber(c.env),
    });
  } catch (error) {
    return errorResponse(c, error, 'Failed to load the call');
  }
});

// A recap of the lesson (the MCP get_lesson_for_recap → a composed audio lesson): call members only (404).
/** 🎲 The call's student's best per game (the games menu's ★): to him, or to his tutor. */
calls.get('/calls/:id/game-bests', async (c) => {
  try {
    const me = c.get('user').id;
    const call = await requireCall(c.env.DB, c.req.param('id'), me);
    const studentId = await callStudentId(c.env.DB, call, me);
    return c.json({ student_id: studentId, bests: await listGameBests(c.env.DB, studentId) });
  } catch (error) {
    return errorResponse(c, error, 'Failed to load game scores');
  }
});

/**
 * 🎲 Game feedback (services/calls/game-feedback.ts): a finished game round from the student's device — what his mic
 * heard him say, his English stretches → { verdict: good | later | none, waiting }. Only the call's student (a member
 * who isn't the relationship's tutor; a solo call: the caller) — his tutor's speech is not checked.
 */
calls.post('/calls/:id/game-feedback', async (c) => {
  try {
    const me = c.get('user').id;
    const call = await requireCall(c.env.DB, c.req.param('id'), me);
    if ((await callStudentId(c.env.DB, call, me)) !== me) return c.json({ error: 'Only the student’s rounds get game feedback' }, 403);
    const picked = pickGameRound(await c.req.json().catch(() => null));
    if ('problem' in picked) return c.json({ error: picked.problem }, 400);
    return c.json(await recordGameRound(c.env, call, me, picked.round));
  } catch (error) {
    return errorResponse(c, error, 'Failed to check the round');
  }
});

calls.get('/calls/:id/recap', async (c) => {
  try {
    const max = Number(c.req.query('max_segments'));
    const recap = await lessonRecapMaterial(c.env.DB, c.req.param('id'), c.get('user').id, Number.isFinite(max) && max > 0 ? { maxSegments: Math.floor(max) } : {});
    return c.json({ recap });
  } catch (error) {
    return errorResponse(c, error, 'Failed to load the lesson');
  }
});

calls.delete('/calls/:id', async (c) => {
  try {
    const user = c.get('user');
    const call = await requireCall(c.env.DB, c.req.param('id'), user.id);
    if (call.created_by !== user.id) throw new CallError(403, 'Only the person who started the call can delete it');
    if (call.status === 'live' && c.env.CALL_ROOM) {
      await c.env.CALL_ROOM.get(c.env.CALL_ROOM.idFromName(call.id)).end(call.id, user.id, 'deleted the call');
    }
    const keys = await deleteCallRows(c.env.DB, call.id);
    await afterCallDeleted(c.env.DB, call.lesson_id);
    for (let i = 0; i < keys.length; i += 500) await c.env.AUDIO_BUCKET.delete(keys.slice(i, i + 500));
    return c.json({ ok: true });
  } catch (error) {
    return errorResponse(c, error, 'Failed to delete the call');
  }
});

calls.post('/calls/:id/join', async (c) => {
  try {
    const user = c.get('user');
    const call = await requireCall(c.env.DB, c.req.param('id'), user.id);
    if (call.status !== 'live') throw new CallError(409, 'This call has ended');
    const [ticket, ice] = await Promise.all([createJoinTicket(c.env, call.id, user.id), getIceServers(c.env)]);
    return c.json({ ticket, ws_path: `/api/calls/${call.id}/ws`, ice_servers: ice.iceServers, turn: ice.turn });
  } catch (error) {
    return errorResponse(c, error, 'Failed to join the call');
  }
});

calls.post('/calls/:id/end', async (c) => {
  try {
    const user = c.get('user');
    const call = await requireCall(c.env.DB, c.req.param('id'), user.id);
    if (call.status === 'live') {
      if (c.env.CALL_ROOM) await c.env.CALL_ROOM.get(c.env.CALL_ROOM.idFromName(call.id)).end(call.id, user.id, 'End, sent over HTTP');
      else {
        await markCallEnded(c.env.DB, call.id);
        await advanceCallProcessing(c.env, call.id);
      }
    }
    return c.json({ ok: true });
  } catch (error) {
    return errorResponse(c, error, 'Failed to end the call');
  }
});

calls.post('/calls/:id/pieces', async (c) => {
  try {
    const user = c.get('user');
    const call = await requireCall(c.env.DB, c.req.param('id'), user.id);
    const piece = await registerPiece(c.env.DB, call, user.id, await c.req.json());
    return c.json({ piece: { id: piece.id, status: piece.status } });
  } catch (error) {
    return errorResponse(c, error, 'Failed to register the recording');
  }
});

calls.put('/calls/:id/pieces/:pieceId/chunks/:idx', async (c) => {
  try {
    const user = c.get('user');
    const call = await requireCall(c.env.DB, c.req.param('id'), user.id);
    const body = await c.req.arrayBuffer();
    const piece = await storeChunk(c.env, call, user.id, c.req.param('pieceId'), Number(c.req.param('idx')), body);
    if (piece.status === 'ready') c.executionCtx.waitUntil(advanceCallProcessing(c.env, call.id));
    return c.json({ ok: true, status: piece.status });
  } catch (error) {
    return errorResponse(c, error, 'Failed to upload the recording');
  }
});

calls.post('/calls/:id/pieces/:pieceId/close', async (c) => {
  try {
    const user = c.get('user');
    const call = await requireCall(c.env.DB, c.req.param('id'), user.id);
    const piece = await closePiece(c.env.DB, call, user.id, c.req.param('pieceId'), await c.req.json());
    c.executionCtx.waitUntil(advanceCallProcessing(c.env, call.id));
    return c.json({ ok: true, status: piece.status });
  } catch (error) {
    return errorResponse(c, error, 'Failed to close the recording');
  }
});

calls.post('/calls/:id/board-images', async (c) => {
  try {
    const user = c.get('user');
    const call = await requireCall(c.env.DB, c.req.param('id'), user.id);
    // Refuse a huge body before reading it.
    const declared = Number(c.req.header('Content-Length') ?? '0');
    if (Number.isFinite(declared) && declared > BOARD_IMAGE_MAX_BYTES) return c.json({ error: 'That picture is too big (5 MB at most)' }, 413);
    // A chunked body has no Content-Length: read it through a cap (never more than 5 MB + 1 byte held).
    const body = await readBodyCapped(c.req.raw.body, BOARD_IMAGE_MAX_BYTES);
    if (!body) return c.json({ error: 'That picture is too big (5 MB at most)' }, 413);
    const stored = await storeBoardImage(c.env, call, user.id, body);
    return c.json({ key: stored.key, width: stored.width, height: stored.height }, 201);
  } catch (error) {
    const known = boardImageErrorStatus(error);
    if (known) return c.json({ error: known.message }, known.status as 400);
    console.error('[calls] board image upload failed:', error);
    return c.json({ error: 'Couldn’t save the picture' }, 500);
  }
});

calls.post('/calls/:id/process', async (c) => {
  try {
    const user = c.get('user');
    const call = await requireCall(c.env.DB, c.req.param('id'), user.id);
    if (call.status === 'live') throw new CallError(409, 'End the call first');
    let closed = await forceClosePieces(c.env.DB, call.id);
    // The whole lesson: its other ended calls' stale pieces too.
    if (call.lesson_id) {
      const others = await c.env.DB.prepare(`SELECT id FROM calls WHERE lesson_id = ? AND id <> ? AND status = 'ended'`).bind(call.lesson_id, call.id).all<{ id: string }>();
      for (const o of others.results ?? []) closed += await forceClosePieces(c.env.DB, o.id);
    }
    await reprocessCall(c.env, call.id, { pieces: true, report: true });
    return c.json({ ok: true, closed });
  } catch (error) {
    return errorResponse(c, error, 'Failed to process the call');
  }
});

calls.post('/calls/:id/flashcards', async (c) => {
  try {
    const user = c.get('user');
    const call = await requireCall(c.env.DB, c.req.param('id'), user.id);
    const body = await c.req.json<{ deck_id?: string; deck_name?: string; words?: CallReportWord[] }>();
    const words = (body.words ?? []).filter((w) => w && w.hanzi && w.pinyin && w.english).slice(0, 100);
    if (words.length === 0) throw new CallError(400, 'Pick at least one word');
    let deckId = body.deck_id;
    let deckName: string | null = null;
    let sourceKey: string | null = null;
    if (deckId && content.parseSourceDeckRef(deckId)) {
      // A source deck ref ("source:practice" — the apps since Nov 2026): made on first use.
      const { deck } = await content.ensureSourceDeck(c.env.DB, user.id, content.parseSourceDeckRef(deckId)!);
      deckId = deck.id;
      deckName = deck.name;
      sourceKey = deck.source_key ?? null;
    } else if (deckId) {
      const deck = await c.env.DB.prepare('SELECT id, name FROM decks WHERE id = ? AND user_id = ?').bind(deckId, user.id).first<{ id: string; name: string }>();
      if (!deck) throw new CallError(404, 'Deck not found');
      deckName = deck.name;
    } else {
      const date = new Date(call.started_at ?? Date.now()).toISOString().slice(0, 10);
      const name = (body.deck_name || '').trim().slice(0, 120) || `Lesson ${date}`;
      deckId = (await content.createDeck(c.env.DB, user.id, { name, description: call.title ? `From the video lesson "${call.title}"` : 'From a video lesson' })).id;
      deckName = name;
    }
    const made = await content.createNotes(
      c.env,
      user.id,
      deckId,
      words.map((w) => ({
        hanzi: w.hanzi,
        pinyin: w.pinyin,
        english: w.english,
        fun_facts: w.fun_facts,
        sentence_clue: w.sentence_clue,
        sentence_clue_pinyin: w.sentence_clue_pinyin,
        sentence_clue_translation: w.sentence_clue_translation,
      })),
      { audio: 'background', sentences: true, bg: c.executionCtx },
    );
    await content.setNotesSourceCall(c.env.DB, made.created.map((n) => n.id), call.id);
    return c.json({ deck_id: deckId, deck_name: deckName, source_key: sourceKey, note_ids: made.created.map((n) => n.id), created: made.created.length, failed: made.failed }, 201);
  } catch (error) {
    return errorResponse(c, error, 'Failed to make the flashcards');
  }
});

/**
 * The text board's tab-complete: pinyin + a short meaning for the Chinese just typed
 * (direction 'zh'), or the Chinese + its pinyin for English just typed ('en'; when the body has
 * no direction it follows the text: any Chinese character → zh). Only the call's members may ask
 * (the same 404 as every call route): the endpoint spends Claude credits, and scoping it to a
 * call keeps it from becoming a general translation API. The membership check is remembered for
 * a few minutes per isolate so a lesson's worth of pauses costs one lookup. Failures are quiet
 * for the board: 503 when no key / Claude is down, 429 (+ Retry-After) when this user makes too
 * many model calls, 400 for text that isn't a short run of Chinese / English. The model call is
 * shared by concurrent asks for the same text and finishes (and is cached) even when the board
 * stops waiting for it.
 */
const glossMembers = new Map<string, number>();
calls.post('/calls/:id/gloss', async (c) => {
  try {
    const user = c.get('user');
    if (!user) return c.json({ error: 'Unauthorized' }, 401);
    const callId = c.req.param('id');
    const memberKey = `${callId}:${user.id}`;
    if ((glossMembers.get(memberKey) ?? 0) < Date.now()) {
      await requireCall(c.env.DB, callId, user.id);
      glossMembers.set(memberKey, Date.now() + 5 * 60_000);
      if (glossMembers.size > 5_000) glossMembers.delete(glossMembers.keys().next().value as string);
    }
    const body = await c.req.json<{ text?: unknown; direction?: unknown }>().catch(() => ({ text: undefined, direction: undefined }));
    if (body.direction !== undefined && body.direction !== 'zh' && body.direction !== 'en') return c.json({ error: 'direction is zh or en' }, 400);
    const direction: GlossDirection = (body.direction as GlossDirection | undefined) ?? (typeof body.text === 'string' ? glossDirectionOf(body.text) : 'zh');
    const text = validBoardGlossText(body.text, direction);
    if (!text) return c.json({ error: direction === 'en' ? 'Send a short English word or phrase' : 'Send a short run of Chinese' }, 400);
    const hit = cachedGloss(text, direction);
    if (hit) return c.json({ text, direction, ...hit, cached: true });
    if (!c.env.ANTHROPIC_API_KEY) return c.json({ error: 'Suggestions are not configured' }, 503);
    const apiKey = c.env.ANTHROPIC_API_KEY;
    const key = glossStoreKey(text, direction);
    // The same text already being glossed (a re-ask after a remote edit, both typing it): share that call.
    if (!glossInFlight(key) && !takeGlossToken(user.id)) {
      const retryAfter = glossRetryAfterSeconds(user.id);
      console.warn(`[call-gloss] rate limited (${direction}), retry in ${retryAfter}s`);
      c.header('Retry-After', String(retryAfter));
      return c.json({ error: 'Too many suggestions — slow down a little', retry_after: retryAfter }, 429);
    }
    const started = Date.now();
    const opts = { sources: glossReadingSources(c.env.CHAR_DICT) };
    const { promise } = glossOnce(key, async () => {
      const gloss = direction === 'en' ? await glossEnglishText(apiKey, text, opts) : await glossBoardText(apiKey, text, opts);
      rememberGloss(text, gloss, direction);
      return gloss;
    });
    // Finished and cached even when the board stops waiting (the typist moved on): the next ask is instant.
    try {
      c.executionCtx.waitUntil(promise.catch(() => undefined));
    } catch {
      /* no execution context (tests) */
    }
    try {
      const gloss = await promise;
      return c.json({ text, direction, ...gloss, cached: false });
    } catch (error) {
      // Counts and enums only: the board's text never goes into the logs.
      const retryable = error instanceof StructuredCallError ? error.retryable : true;
      console.warn(`[call-gloss] failed (${direction}, ${Array.from(text).length} chars) after ${Date.now() - started} ms, retryable=${retryable}: ${error instanceof Error ? error.message.slice(0, 160) : String(error)}`);
      throw error;
    }
  } catch (error) {
    if (error instanceof StructuredCallError) return c.json({ error: 'No suggestion right now' }, error.retryable ? 503 : 502);
    return errorResponse(c, error, 'No suggestion right now');
  }
});

/**
 * 🎯 Structures to use (shared/calls/goals.ts): the student's device heard a structure's fixed words in
 * order in what he said; one small model call says whether he really used the structure in its sense.
 * Members of the call only (remembered per isolate like the gloss); the words must match (no general
 * Chinese checker); cached per structure + sentence. 503 when no model can answer — the device then
 * counts the words' match.
 */
const goalMembers = new Map<string, number>();
calls.post('/calls/:id/goals/check', async (c) => {
  try {
    const user = c.get('user');
    if (!user) return c.json({ error: 'Unauthorized' }, 401);
    const callId = c.req.param('id');
    const memberKey = `${callId}:${user.id}`;
    if ((goalMembers.get(memberKey) ?? 0) < Date.now()) {
      await requireCall(c.env.DB, callId, user.id);
      goalMembers.set(memberKey, Date.now() + 5 * 60_000);
      if (goalMembers.size > 5_000) goalMembers.delete(goalMembers.keys().next().value as string);
    }
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
    const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
    const name = str(body.name, 60);
    const sentence = str(body.sentence, 160);
    const fixed = Array.isArray(body.fixed) ? body.fixed.filter((w): w is string => typeof w === 'string' && w.trim() !== '').map((w) => w.trim().slice(0, 12)).slice(0, 6) : [];
    if (!name || !sentence || fixed.length === 0) return c.json({ error: 'Send the structure (name, fixed words) and the sentence' }, 400);
    if (!matchStructure(sentence, fixed)) return c.json({ ok: false, reason: 'The structure’s words aren’t all in the sentence.', cached: false });
    if (!c.env.ANTHROPIC_API_KEY && c.env.E2E_TEST_MODE !== 'true') return c.json({ error: 'Checks are not configured' }, 503);
    const result = await checkStructureUse(c.env, { name, line: str(body.line, 200) || null, meaning: str(body.meaning, 200) || null, fixed, sentence });
    return c.json(result);
  } catch (error) {
    if (error instanceof StructuredCallError) return c.json({ error: 'No answer right now' }, error.retryable ? 503 : 502);
    return errorResponse(c, error, 'No answer right now');
  }
});

export default calls;

/** The WebSocket route — registered BEFORE the auth middleware (it uses a join ticket instead). */
export function mountCallSocket(app: Hono<{ Bindings: Env }>): void {
  // The call page's pagehide beacon: `navigator.sendBeacon` can't send the session header, so it
  // carries the socket's client id + the leave token the room gave that socket in `welcome`.
  // Text body (a CORS-simple request, no preflight); always 204 — a beacon never reads the answer.
  app.post('/api/calls/:id/leave', async (c) => {
    try {
      if (!c.env.CALL_ROOM) return c.body(null, 204);
      const raw = await c.req.text();
      if (raw.length > 1000) return c.body(null, 204);
      const body = JSON.parse(raw || '{}') as { client_id?: unknown; token?: unknown };
      const callId = c.req.param('id');
      if (typeof body.client_id !== 'string' || typeof body.token !== 'string' || !/^[\w-]{1,64}$/.test(callId)) return c.body(null, 204);
      await c.env.CALL_ROOM.get(c.env.CALL_ROOM.idFromName(callId)).leave(body.client_id.slice(0, 64), body.token.slice(0, 64));
    } catch (err) {
      console.error('[calls] leave beacon failed:', err);
    }
    return c.body(null, 204);
  });

  app.get('/api/calls/:id/ws', async (c) => {
    if (c.req.header('Upgrade') !== 'websocket') return c.json({ error: 'Expected a WebSocket' }, 426);
    if (!c.env.CALL_ROOM) return c.json({ error: 'Video calls are not set up on this server' }, 503);
    const callId = c.req.param('id');
    const claims = await verifyJoinTicket(c.env, c.req.query('ticket'), callId);
    if (!claims) return c.json({ error: 'Unauthorized' }, 401);
    const user = await c.env.DB
      .prepare('SELECT id, name, email, picture_url FROM users WHERE id = ?')
      .bind(claims.userId)
      .first<{ id: string; name: string | null; email: string; picture_url: string | null }>();
    if (!user) return c.json({ error: 'Unauthorized' }, 401);
    const headers = forwardableHeaders(c.req.raw.headers);
    headers.set('X-Call-Id', callId);
    headers.set('X-User-Id', user.id);
    headers.set('X-User-Name', encodeURIComponent(user.name || user.email.split('@')[0]));
    if (user.picture_url) headers.set('X-User-Picture', user.picture_url);
    // One per page load / app session: a socket that comes back with it keeps its WebRTC link.
    const instance = sanitizeInstance(c.req.query('instance'));
    if (instance) headers.set('X-Instance', instance);
    const stub = c.env.CALL_ROOM.get(c.env.CALL_ROOM.idFromName(callId));
    return stub.fetch(new Request(c.req.raw.url, { headers }));
  });
}
