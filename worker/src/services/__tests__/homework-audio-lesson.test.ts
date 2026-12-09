/**
 * Voice-only homework (docs/HOMEWORK.md §13): a tutor sends one of her READY audio lessons; the student gets
 * their own copy (row + MP3 in their R2 prefix, the say points kept), one assignment `kind: 'audio_lesson'`,
 * one-off; the done event's note carries the say turns' result, which the tutor's list shows. Real SQLite.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { assignHomework, parseAssignItems, recordEvents } from '../homework';
import * as q from '../../db/audio-lesson-queries';
import * as hw from '../../db/homework-queries';
import type { Env } from '../../types';

const TUTOR = 'tutor-1';
const STUDENT = 'student-1';
const TODAY = '2026-12-09';

function exec(db: SqliteD1, sql: string, ...params: unknown[]) {
  const stmt = db.raw.prepare(sql);
  stmt.run(params as never);
  stmt.free();
}

function fakeBucket(store: Map<string, Uint8Array>): R2Bucket {
  return {
    async put(key: string, value: Uint8Array) { store.set(key, value); },
    async get(key: string) {
      const v = store.get(key);
      return v ? { arrayBuffer: async () => v.slice().buffer } : null;
    },
    async delete(keys: string | string[]) { for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k); },
    async list() { return { objects: [], truncated: false }; },
  } as unknown as R2Bucket;
}

const SAY_POINTS = [
  { index: 0, at_ms: 9000, resume_ms: 13000, model_start_ms: 6500, model_end_ms: 9000, check: 'repeat', hanzi: '我打算去爬山。', times: 3, max_tries: 6, listen_ms: 6000, chapter: 0 },
  { index: 1, at_ms: 24000, resume_ms: 28000, model_start_ms: 21500, model_end_ms: 24000, check: 'repeat', hanzi: '周末快乐。', times: 3, max_tries: 6, listen_ms: 6000, chapter: 0 },
];

describe('voice-only homework (kind audio_lesson)', () => {
  let db: SqliteD1;
  let files: Map<string, Uint8Array>;
  let env: Env;
  let lessonId: string;

  beforeEach(async () => {
    db = await createSqliteD1();
    files = new Map();
    env = { DB: db, AUDIO_BUCKET: fakeBucket(files) } as unknown as Env;
    exec(db, "INSERT INTO users (id, email, name, role) VALUES (?, 't@x.com', 'Minghui', 'tutor')", TUTOR);
    exec(db, "INSERT INTO users (id, email, name) VALUES (?, 'a@x.com', 'Anna')", STUDENT);
    exec(db, "INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-1', ?, ?, 'tutor', 'active')", TUTOR, STUDENT);
    lessonId = await q.createAudioLesson(db, { userId: TUTOR, format: 'composed', title: '课上的错误：12月8日（跟我说）', input: {} });
    const key = q.audioLessonFileKey(TUTOR, lessonId, 'v1abc');
    files.set(key, new Uint8Array([1, 2, 3, 4]));
    await q.patchAudioLesson(db, lessonId, {
      status: 'ready',
      audio_key: key,
      duration_ms: 180_000,
      size_bytes: 4,
      timeline_json: { chapters: [{ title: '跟我说', start_ms: 0 }], transcript: [], say_points: SAY_POINTS },
      script_json: { version: 1, format: 'composed', title: 'x', chapters: [], segments: [], speakers: [], words: [] },
      words_json: [],
    });
  });

  it('parses as one-off whatever mode is asked for', () => {
    expect(parseAssignItems([{ kind: 'audio_lesson', source_id: 'x', mode: 'fsrs' }])[0]).toMatchObject({ kind: 'audio_lesson', mode: 'one_off' });
  });

  it('the student gets their own copy (row, MP3, say points); sending again reuses it; done + note reaches the tutor', async () => {
    const res = await assignHomework(env, { relationshipId: 'rel-1', tutorId: TUTOR, studentId: STUDENT, today: TODAY, items: parseAssignItems([{ kind: 'audio_lesson', source_id: lessonId, due_date: '2026-12-11' }]) });
    expect(res.errors).toEqual([]);
    const a = res.assignments[0];
    expect(a).toMatchObject({ kind: 'audio_lesson', mode: 'one_off', due_date: '2026-12-11', item_count: 1, source_id: lessonId, title: '课上的错误：12月8日（跟我说）', details: { say_points: 2 } });
    const copy = (await q.getAudioLesson(db, a.target_id, STUDENT))!;
    expect(copy).toBeTruthy();
    expect(copy.status).toBe('ready');
    expect(copy.audio_key).toBe(q.audioLessonFileKey(STUDENT, copy.id, 'v1abc'));
    expect(files.get(copy.audio_key!)).toEqual(new Uint8Array([1, 2, 3, 4]));
    const detail = q.lessonDetail(copy);
    expect(detail.say_points).toHaveLength(2);
    expect(detail.source_label).toBe('Homework from Minghui');
    expect(detail.for_relationship_id).toBeNull();
    // The tutor's own lesson is untouched.
    expect((await q.getAudioLesson(db, lessonId, TUTOR))!.audio_key).toBe(q.audioLessonFileKey(TUTOR, lessonId, 'v1abc'));

    // Again: the same copy, a new assignment.
    const again = await assignHomework(env, { relationshipId: 'rel-1', tutorId: TUTOR, studentId: STUDENT, today: TODAY, items: parseAssignItems([{ kind: 'audio_lesson', source_id: lessonId }]) });
    expect(again.assignments[0].target_id).toBe(a.target_id);

    // Done at the end of the lesson, with the turns' result.
    const done = await recordEvents(db, STUDENT, [{ id: 'e1', assignment_id: a.id, item_id: a.target_id, result: 'done', created_at: '2026-12-10T08:00:00Z', note: '🎧 Said back: 1 / 2 right first time' }]);
    expect(done.assignments[0]).toMatchObject({ status: 'done', done_count: 1 });
    expect(await hw.listEventNotes(db, [a.id])).toEqual({ [a.id]: '🎧 Said back: 1 / 2 right first time' });
  });

  it('refuses a lesson that is not ready, or not the tutor\'s', async () => {
    const other = await q.createAudioLesson(db, { userId: STUDENT, format: 'composed', title: 'mine', input: {} });
    const making = await q.createAudioLesson(db, { userId: TUTOR, format: 'composed', title: 'being made', input: {} });
    const res = await assignHomework(env, { relationshipId: 'rel-1', tutorId: TUTOR, studentId: STUDENT, today: TODAY, items: parseAssignItems([{ kind: 'audio_lesson', source_id: other }, { kind: 'audio_lesson', source_id: making }]) });
    expect(res.assignments).toEqual([]);
    expect(res.errors.map((e) => e.error)).toEqual(['Audio lesson not found in your account', 'That audio lesson is not ready yet — send it once it has been recorded']);
  });
});
