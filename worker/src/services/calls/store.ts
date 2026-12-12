/**
 * Video calls — rows and access. A call belongs to a tutor relationship
 * (either party may join, see and process it) or, with no relationship, to
 * its creator alone (a solo test call).
 */

import { generateId } from '../cards';
import { verifyRelationshipAccess, getOtherUserId } from '../relationships';
import { openRelationshipConversation } from '../conversations';
import { markCallMessageEnded, postSystemMessage } from '../chat/system';
import type { BoardItem, CallChatMessage, CallDiagEntry } from '@shared/calls';
import { CLAUDE_AI_USER_ID } from '../../types';
import { lessonForNewCall, refreshLessonEnd } from './lessons';

export class CallError extends Error {
  constructor(public status: 400 | 403 | 404 | 409 | 503, message: string) {
    super(message);
  }
}

export type CallStatus = 'live' | 'ended';
export type ProcessingStatus = 'none' | 'waiting_uploads' | 'transcribing' | 'summarizing' | 'done' | 'failed';

export interface CallRow {
  id: string;
  relationship_id: string | null;
  created_by: string;
  title: string | null;
  status: CallStatus;
  processing_status: ProcessingStatus;
  processing_error: string | null;
  started_at: number | null;
  ended_at: number | null;
  board_json: string | null;
  /** The shared text board's plain text (migration 0081). */
  board_text?: string | null;
  diagnostics_json?: string | null;
  chat_json: string | null;
  summary_json: string | null;
  /** The lesson this call is part of (migration 0089; services/calls/lessons.ts). */
  lesson_id?: string | null;
  /** 📋 This lesson's checklist as JSON (migration 0170; services/calls/lesson-plan.ts). */
  lesson_plan_json?: string | null;
  created_at: string;
}

export interface CallParticipant {
  id: string;
  name: string | null;
  email: string;
  picture_url: string | null;
}

export async function getCall(db: D1Database, callId: string): Promise<CallRow | null> {
  return db.prepare('SELECT * FROM calls WHERE id = ?').bind(callId).first<CallRow>();
}

/** The user ids allowed into a call: both sides of the relationship, or the creator. */
export async function callMemberIds(db: D1Database, call: CallRow): Promise<string[]> {
  if (!call.relationship_id) return [call.created_by];
  const rel = await db
    .prepare('SELECT requester_id, recipient_id FROM tutor_relationships WHERE id = ?')
    .bind(call.relationship_id)
    .first<{ requester_id: string; recipient_id: string }>();
  return rel ? [rel.requester_id, rel.recipient_id] : [call.created_by];
}

/** Load a call the user may access, or throw 404 (never reveal someone else's call). */
export async function requireCall(db: D1Database, callId: string, userId: string): Promise<CallRow> {
  const call = await getCall(db, callId);
  if (!call) throw new CallError(404, 'Call not found');
  const members = await callMemberIds(db, call);
  if (!members.includes(userId)) throw new CallError(404, 'Call not found');
  return call;
}

export async function getParticipants(db: D1Database, call: CallRow): Promise<CallParticipant[]> {
  const ids = await callMemberIds(db, call);
  const rows = await db
    .prepare(`SELECT id, name, email, picture_url FROM users WHERE id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids)
    .all<CallParticipant>();
  return rows.results ?? [];
}

export interface CreateCallInput {
  relationship_id?: string | null;
  title?: string | null;
}

/** A live call in the relationship younger than this is joined instead of starting a second one. */
export const REUSE_LIVE_CALL_MINUTES = 10;

/**
 * Start a call. With a relationship, a line goes into its chat so the other
 * side sees a Join link (and the usual unread badge / notification fires).
 * When the relationship already has a call that started in the last
 * REUSE_LIVE_CALL_MINUTES (the other person pressed "call" at the same time),
 * that call is returned with `reused: true` and nothing is posted.
 */
export async function createCall(
  db: D1Database,
  userId: string,
  input: CreateCallInput,
  opts: { joinUrl?: (callId: string) => string } = {},
): Promise<CallRow & { reused?: boolean }> {
  const relId = input.relationship_id || null;
  if (relId) {
    try {
      const rel = await verifyRelationshipAccess(db, relId, userId);
      if (getOtherUserId(rel, userId) === CLAUDE_AI_USER_ID) throw new CallError(400, "Claude can't take video calls (yet)");
    } catch (err) {
      if (err instanceof CallError) throw err;
      throw new CallError(404, 'Relationship not found or not active');
    }
  }
  const id = generateId();
  const title = (input.title || '').trim().slice(0, 120) || null;
  // Within two hours (LESSON_GAP_MS) of the last call between these people: the same lesson.
  const lessonId = await lessonForNewCall(db, relId, userId);
  if (relId) {
    // Both people pressing "Video call" at the same moment used to make two calls: each joined
    // one, and the other stayed "live" with nobody in it. One statement, so the check and the
    // insert can't interleave: a live call in this relationship started in the last few minutes
    // is returned instead (both end up in the same room).
    const res = await db
      .prepare(
        `INSERT INTO calls (id, relationship_id, created_by, title, status, lesson_id)
         SELECT ?, ?, ?, ?, 'live', ?
          WHERE NOT EXISTS (SELECT 1 FROM calls WHERE relationship_id = ? AND status = 'live' AND created_at >= datetime('now', ?))`,
      )
      .bind(id, relId, userId, title, lessonId, relId, `-${REUSE_LIVE_CALL_MINUTES} minutes`)
      .run();
    if ((res.meta?.changes ?? 0) === 0) {
      const existing = await db
        .prepare(`SELECT * FROM calls WHERE relationship_id = ? AND status = 'live' ORDER BY created_at DESC LIMIT 1`)
        .bind(relId)
        .first<CallRow>();
      if (existing) return Object.assign(existing, { reused: true });
      // It ended in between: make a new one after all.
      await db.prepare(`INSERT INTO calls (id, relationship_id, created_by, title, status, lesson_id) VALUES (?, ?, ?, ?, 'live', ?)`).bind(id, relId, userId, title, lessonId).run();
    }
  } else {
    await db
      .prepare(`INSERT INTO calls (id, relationship_id, created_by, title, status, lesson_id) VALUES (?, ?, ?, ?, 'live', ?)`)
      .bind(id, relId, userId, title, lessonId)
      .run();
  }
  if (relId && opts.joinUrl) {
    try {
      const conversationId = (await openRelationshipConversation(db, relId, userId)).conversation.id;
      // A system message on the caller's behalf (docs/CHAT.md "System messages"): "Minghui started a video call · Join".
      await postSystemMessage(db, conversationId, userId, 'call_started', { call_id: id }, { url: opts.joinUrl(id) });
    } catch (err) {
      console.error('[calls] chat notice failed:', err);
    }
  }
  return (await getCall(db, id))!;
}

export interface CallListItem {
  id: string;
  relationship_id: string | null;
  created_by: string;
  title: string | null;
  status: CallStatus;
  processing_status: ProcessingStatus;
  started_at: number | null;
  ended_at: number | null;
  created_at: string;
  /** The lesson it is part of: the Past calls list shows one entry per lesson (groupCallsByLesson). */
  lesson_id: string | null;
  /** The lesson has a report (the lesson's, or this call's from before lessons). */
  lesson_has_summary?: boolean;
  other_user_name: string | null;
  segment_count: number;
  has_summary: boolean;
  /** Who is connected to the room right now (live calls only; from the room, see services/calls/presence.ts). */
  present_user_ids?: string[];
}

/** Calls the user is part of, newest first (optionally one relationship's, or only live ones). */
export async function listCalls(
  db: D1Database,
  userId: string,
  opts: { relationshipId?: string; liveOnly?: boolean; limit?: number } = {},
): Promise<CallListItem[]> {
  const where: string[] = [
    `(c.created_by = ? OR c.relationship_id IN (
        SELECT id FROM tutor_relationships WHERE (requester_id = ? OR recipient_id = ?)))`,
  ];
  const whereParams: unknown[] = [userId, userId, userId];
  if (opts.relationshipId) {
    where.push('c.relationship_id = ?');
    whereParams.push(opts.relationshipId);
  }
  if (opts.liveOnly) where.push(`c.status = 'live'`);
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const rows = await db
    .prepare(
      `SELECT c.id, c.relationship_id, c.created_by, c.title, c.status, c.processing_status, c.started_at, c.ended_at, c.created_at, c.lesson_id,
              (c.summary_json IS NOT NULL OR EXISTS (SELECT 1 FROM call_lessons l WHERE l.id = c.lesson_id AND l.summary_json IS NOT NULL)) AS has_summary,
              (SELECT COUNT(*) FROM call_transcript_segments s WHERE s.call_id = c.id) AS segment_count,
              (SELECT COALESCE(u.name, u.email) FROM tutor_relationships r
                 JOIN users u ON u.id = CASE WHEN r.requester_id = ? THEN r.recipient_id ELSE r.requester_id END
                WHERE r.id = c.relationship_id) AS other_user_name
         FROM calls c
        WHERE ${where.join(' AND ')}
        ORDER BY c.created_at DESC
        LIMIT ?`,
    )
    // Placeholders in text order: the CASE in the select list, the WHERE, the LIMIT.
    .bind(userId, ...whereParams, limit)
    .all<Omit<CallListItem, 'has_summary'> & { has_summary: number }>();
  return (rows.results ?? []).map((r) => ({ ...r, has_summary: Boolean(r.has_summary) }));
}

/** Room snapshot → D1 (the Durable Object calls this when people leave and when the call ends). */
export async function saveRoomSnapshot(
  db: D1Database,
  callId: string,
  snapshot: { board: BoardItem[]; chat: CallChatMessage[]; startedAt: number | null; text?: string; diagnostics?: CallDiagEntry[] },
): Promise<void> {
  await db
    .prepare(
      `UPDATE calls SET board_json = ?, chat_json = ?, board_text = ?, diagnostics_json = COALESCE(?, diagnostics_json), started_at = COALESCE(started_at, ?) WHERE id = ?`,
    )
    .bind(
      JSON.stringify(snapshot.board),
      JSON.stringify(snapshot.chat),
      snapshot.text ?? null,
      snapshot.diagnostics && snapshot.diagnostics.length ? JSON.stringify(snapshot.diagnostics) : null,
      snapshot.startedAt,
      callId,
    )
    .run();
}

/** Mark the call ended (idempotent). Returns true when this call did the transition. */
export async function markCallEnded(db: D1Database, callId: string, endedAt = Date.now()): Promise<boolean> {
  const res = await db
    .prepare(`UPDATE calls SET status = 'ended', ended_at = ? WHERE id = ? AND status = 'live'`)
    .bind(endedAt, callId)
    .run();
  const changed = (res.meta?.changes ?? 0) > 0;
  if (changed) {
    const row = await db.prepare('SELECT lesson_id FROM calls WHERE id = ?').bind(callId).first<{ lesson_id: string | null }>();
    if (row?.lesson_id) await refreshLessonEnd(db, row.lesson_id);
    // The chat's "started a video call" line becomes "Video call ended" (docs/CHAT.md "System messages").
    await markCallMessageEnded(db, callId).catch((err) => console.error('[calls] chat line update failed:', err));
  }
  return changed;
}

export async function deleteCallRows(db: D1Database, callId: string): Promise<string[]> {
  const keys: string[] = [];
  const pieces = await db.prepare('SELECT id, audio_key FROM call_recording_pieces WHERE call_id = ?').bind(callId).all<{ id: string; audio_key: string | null }>();
  for (const p of pieces.results ?? []) {
    if (p.audio_key) keys.push(p.audio_key);
    const chunks = await db.prepare('SELECT r2_key FROM call_recording_chunks WHERE piece_id = ?').bind(p.id).all<{ r2_key: string }>();
    for (const c of chunks.results ?? []) keys.push(c.r2_key);
  }
  const ids = (pieces.results ?? []).map((p) => p.id);
  // 🎧 Real voices: the pieces' index (sources 'call:<piece id>').
  const rv = (table: string) =>
    db.prepare(`DELETE FROM ${table} WHERE src IN (SELECT rid FROM real_audio_sources WHERE kind = 'call' AND group_id = ?)`).bind(callId);
  const stmts = [
    rv('real_audio_terms'),
    rv('real_audio_segments'),
    rv('real_audio_frames'),
    db.prepare("DELETE FROM real_audio_sources WHERE kind = 'call' AND group_id = ?").bind(callId),
    db.prepare('DELETE FROM call_transcript_segments WHERE call_id = ?').bind(callId),
    db.prepare('DELETE FROM call_recording_pieces WHERE call_id = ?').bind(callId),
    db.prepare('DELETE FROM call_activities WHERE call_id = ?').bind(callId),
    // 🎲 / 🕘 The call's game feedback and the plays it holds in each player's game history.
    db.prepare('DELETE FROM call_game_feedback WHERE call_id = ?').bind(callId),
    db.prepare("DELETE FROM game_plays WHERE source = 'call' AND source_id = ?").bind(callId),
    db.prepare('DELETE FROM call_goals WHERE call_id = ?').bind(callId),
    // 🔗 Its guest links and the names of the guests who used them.
    db.prepare('DELETE FROM call_guests WHERE call_id = ?').bind(callId),
    db.prepare('DELETE FROM call_guest_links WHERE call_id = ?').bind(callId),
    db.prepare('DELETE FROM calls WHERE id = ?').bind(callId),
  ];
  for (const id of ids) stmts.push(db.prepare('DELETE FROM call_recording_chunks WHERE piece_id = ?').bind(id));
  await db.batch(stmts);
  return keys;
}
