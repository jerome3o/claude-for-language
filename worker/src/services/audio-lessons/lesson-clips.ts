/**
 * A composed lesson's `clip` blocks (docs/AUDIO_LESSONS.md "Lesson clips"): each block names a moment
 * of a recorded video lesson in LESSON time (ms from the start, as get_lesson_for_recap gives them) and
 * whose microphone. Resolving it finds the recording piece of that person covering the moment, the
 * window in the piece's own time and what was said there (the speaker's transcript lines) — so the dry
 * run can show it and refuse a clip with no recording — and `cutLessonClip` makes it into a lesson-format
 * MP3 when the lesson is recorded (job.ts).
 *
 * Access: only a lesson the caller was in (`requireCall`: the two people of the relationship, or whoever
 * made a solo call), checked again when the clip is cut. Each person's piece holds only their own
 * microphone, so a clip of "me" never has the tutor's voice in it.
 */
import { defaultClipLabel, formatClock, type ComposedPlan, type LessonClipRef, type ResolvedComposedClip } from '@shared/audio-lesson';
import { mergeTranscript } from '@shared/calls';
import type { Env } from '../../types';
import { lessonTimeBase } from '../calls/recap';
import { lessonMaterial } from '../calls/lessons';
import { listPieces, getPiece, type PieceRow } from '../calls/recording';
import { callMemberIds, getCall, requireCall, type CallRow } from '../calls/store';
import { CLIP_MIN_AUDIO_MS, cutRecordingToMp3, recordingFormat, recordingPackets, RecordingClipError, windowAudioMs, type CutClip, type OpusStream, type RecordingFormat } from './recorded-clip';

/** A piece of unknown length is taken to last this long (pieces are cut every 5 minutes). */
const PIECE_FALLBACK_MS = 5 * 60_000 + 30_000;

interface LessonContext {
  call: CallRow;
  base: number;
  tutorId: string | null;
  members: string[];
  pieces: PieceRow[];
  segments: Array<{ user_id: string; piece_id: string; start_ms: number; end_ms: number; text: string; pinyin: string | null; translation: string | null }>;
}

async function loadLesson(db: D1Database, userId: string, callId: string): Promise<LessonContext | null> {
  let call: CallRow;
  try {
    call = await requireCall(db, callId, userId);
  } catch {
    return null;
  }
  const material = call.lesson_id ? await lessonMaterial(db, call.lesson_id) : null;
  const calls = material ? material.calls : [call];
  const segments = material
    ? material.segments
    : ((await db
        .prepare('SELECT id, call_id, piece_id, user_id, start_ms, end_ms, text, language, pinyin, translation FROM call_transcript_segments WHERE call_id = ? ORDER BY start_ms')
        .bind(call.id)
        .all()).results ?? []) as LessonContext['segments'];
  const merged = mergeTranscript(segments.map((s, i) => ({ ...s, id: String(i) })));
  const startedAt = material?.lesson.started_at ?? call.started_at ?? null;
  let tutorId: string | null = null;
  if (call.relationship_id) {
    const rel = await db
      .prepare('SELECT requester_id, recipient_id, requester_role FROM tutor_relationships WHERE id = ?')
      .bind(call.relationship_id)
      .first<{ requester_id: string; recipient_id: string; requester_role: string }>();
    if (rel) tutorId = rel.requester_role === 'tutor' ? rel.requester_id : rel.recipient_id;
  }
  return {
    call,
    base: lessonTimeBase(startedAt, merged),
    tutorId,
    members: await callMemberIds(db, call),
    pieces: await listPieces(db, ...calls.map((c) => c.id)),
    segments: merged,
  };
}

/** The user id a clip's `speaker` means in this lesson (null: nobody). */
function speakerUserId(ctx: LessonContext, userId: string, speaker: LessonClipRef['speaker']): string | null {
  if (speaker === 'me') return userId;
  if (speaker === 'tutor') return ctx.tutorId;
  return ctx.members.find((m) => m !== userId) ?? null;
}

const pieceEnd = (p: PieceRow) => p.started_at + (p.duration_ms && p.duration_ms > 0 ? p.duration_ms : PIECE_FALLBACK_MS);

/** Each clip block of the plan resolved (by block index), and the problems of those that can't be. */
export async function resolveComposedClips(
  db: D1Database,
  userId: string,
  plan: ComposedPlan | null,
  source: { call_id?: string } | null,
  /**
   * The recordings' bucket: each clip's window is checked for audio the way the render does (packets read,
   * nothing decoded — `windowAudioMs`), so a silent moment is refused at the dry run, every one in one answer.
   */
  bucket?: R2Bucket,
): Promise<{ resolved: Map<number, ResolvedComposedClip>; problems: string[] }> {
  const resolved = new Map<number, ResolvedComposedClip>();
  const problems: string[] = [];
  if (!plan || !Array.isArray(plan.blocks)) return { resolved, problems };
  const lessons = new Map<string, LessonContext | null>();
  const streams = new Map<string, OpusStream | string>();
  for (let i = 0; i < plan.blocks.length; i++) {
    const b = plan.blocks[i];
    if (!b || b.type !== 'clip') continue;
    const where = `blocks[${i}]`;
    const callId = (typeof b.call_id === 'string' && b.call_id.trim()) || source?.call_id || null;
    if (!callId) {
      problems.push(`${where}: a clip needs the lesson it comes from — pass source: { lesson_id } (or the block's call_id)`);
      continue;
    }
    if (!lessons.has(callId)) lessons.set(callId, await loadLesson(db, userId, callId));
    const ctx = lessons.get(callId);
    if (!ctx) {
      problems.push(`${where}: call_id is not one of your lessons`);
      continue;
    }
    if (!(Number.isInteger(b.from_ms) && Number.isInteger(b.to_ms) && b.to_ms > b.from_ms)) continue; // the shape check says why
    const speaker = b.speaker ?? 'me';
    const who = speakerUserId(ctx, userId, speaker);
    const at = formatClock(b.from_ms);
    if (!who) {
      problems.push(`${where}: nobody is "${speaker}" in that lesson`);
      continue;
    }
    const from = ctx.base + b.from_ms;
    const to = ctx.base + b.to_ms;
    const mine = ctx.pieces.filter((p) => p.user_id === who && p.audio_key);
    const piece = mine.find((p) => p.started_at <= from && from < pieceEnd(p));
    if (!piece) {
      problems.push(`${where}: no recording of ${speaker === 'me' ? 'your' : `the ${speaker}'s`} microphone at ${at} — check from_ms against get_lesson_for_recap (times: true)`);
      continue;
    }
    if (to > pieceEnd(piece) + 50) {
      problems.push(`${where}: crosses the end of a 5-minute recording piece (at ${formatClock(pieceEnd(piece) - ctx.base)}) — end the clip before it or start it after`);
      continue;
    }
    if (recordingFormat(piece.mime_type, piece.audio_key) === 'unsupported') {
      problems.push(`${where}: that part was recorded as ${piece.mime_type} (Safari), which can't be cut yet — only WebM / Ogg Opus pieces (Chrome, the Android apps)`);
      continue;
    }
    if (bucket) {
      if (!streams.has(piece.id)) streams.set(piece.id, await readPacketsOrReason(bucket, piece));
      const stream = streams.get(piece.id)!;
      if (typeof stream === 'string') {
        problems.push(`${where}: the recording at ${at} can't be read (${stream})`);
        continue;
      }
      if (windowAudioMs(stream, Math.max(0, from - piece.started_at), to - piece.started_at) < CLIP_MIN_AUDIO_MS) {
        problems.push(`${where}: the recording has no audio at ${at}–${formatClock(b.to_ms)} (the microphone was silent or not recording then) — pick another moment from get_lesson_for_recap`);
        continue;
      }
    }
    // What was said: that speaker's lines mostly inside the window.
    const lines = ctx.segments.filter((s) => {
      if (s.user_id !== who) return false;
      const overlap = Math.min(s.end_ms, to) - Math.max(s.start_ms, from);
      return overlap > 0 && overlap >= 0.5 * Math.max(1, s.end_ms - s.start_ms);
    });
    const text = lines.map((l) => l.text.trim()).filter(Boolean).join(' ');
    const pinyin = lines.map((l) => (l.pinyin ?? '').trim()).filter(Boolean).join(' ');
    const english = lines.map((l) => (l.translation ?? '').trim()).filter(Boolean).join(' ');
    const label = (typeof b.label === 'string' && b.label.trim()) || defaultClipLabel(speaker === 'other' && who === ctx.tutorId ? 'tutor' : speaker);
    resolved.set(i, {
      ref: { call_id: piece.call_id, piece_id: piece.id, from_ms: from - piece.started_at, to_ms: to - piece.started_at, speaker, label: label.slice(0, 40) },
      text,
      ...(pinyin ? { pinyin } : {}),
      ...(english ? { english } : {}),
    });
  }
  return { resolved, problems };
}

/** A piece's Opus packets (no decoding), or why it can't be read. */
async function readPacketsOrReason(bucket: R2Bucket, piece: PieceRow): Promise<OpusStream | string> {
  const obj = piece.audio_key ? await bucket.get(piece.audio_key) : null;
  if (!obj) return 'the recording is gone';
  try {
    return recordingPackets(new Uint8Array(await obj.arrayBuffer()), recordingFormat(piece.mime_type, piece.audio_key));
  } catch (err) {
    if (err instanceof RecordingClipError) return err.message;
    throw err;
  }
}

export class LessonClipError extends Error {}

/** Recording pieces read in one job delivery, by piece id. */
export type RecordingCache = Map<string, { bytes: Uint8Array; format: RecordingFormat }>;

/**
 * Cut one lesson clip for the lesson owner `userId` (job.ts "speaking"): the piece must still exist,
 * belong to the clip's call, and the owner must still be a member of that call.
 */
export async function cutLessonClip(
  env: Pick<Env, 'DB' | 'AUDIO_BUCKET'>,
  userId: string,
  ref: LessonClipRef,
  /** Pieces already read in this delivery (several clips usually come from one 5-minute piece). */
  cache: RecordingCache = new Map(),
): Promise<CutClip> {
  let got = cache.get(ref.piece_id);
  if (!got) {
    const piece = await getPiece(env.DB, ref.piece_id);
    if (!piece || piece.call_id !== ref.call_id || !piece.audio_key) throw new LessonClipError('the lesson recording is gone');
    const call = await getCall(env.DB, piece.call_id);
    if (!call || !(await callMemberIds(env.DB, call)).includes(userId)) throw new LessonClipError('the lesson recording is gone');
    const obj = await env.AUDIO_BUCKET.get(piece.audio_key);
    if (!obj) throw new LessonClipError('the lesson recording is gone');
    got = { bytes: new Uint8Array(await obj.arrayBuffer()), format: recordingFormat(piece.mime_type, piece.audio_key) };
    cache.set(ref.piece_id, got);
  }
  return cutRecordingToMp3(got.bytes, got.format, ref.from_ms, ref.to_ms);
}
