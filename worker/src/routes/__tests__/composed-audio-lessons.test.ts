/**
 * Composed audio lessons (shared/audio-lesson/composed.ts, docs/AUDIO_LESSONS.md "Composed lessons")
 * and the recap material of a video lesson (GET /api/calls/:id/recap, services/calls/recap.ts),
 * against real SQLite with every migration:
 * - a dry run (dry_run or /composed/preview) stores nothing and answers the estimate, chapters,
 *   transcript preview and problems; no Claude key is needed;
 * - a real create stores the plan + compiled script and queues the render; a bad plan is a 400;
 * - `source` must be a call the caller was in (its label then shows in the list);
 * - the job records and renders it without any model call;
 * - the recap route is for the call's members only, and reads only the caller's own notes / homework.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import type { Env } from '../../types';
import { createSqliteD1, type SqliteD1 } from '../../services/__tests__/sqlite-d1';
import audioLessons from '../audio-lessons';
import callsRoutes from '../calls';
import * as q from '../../db/audio-lesson-queries';
import { runAudioLessonJob } from '../../services/audio-lessons/job';
import { fakeClip } from '../../services/audio-lessons/fake';
import { recapSourceLabel } from '../../services/calls/recap';
import { SAMPLE_COMPOSED_RECAP_PLAN, type AudioLessonScript } from '@shared/audio-lesson';
import { readFileSync } from 'fs';
import path from 'path';
import { checkClipFormat, parseMp3Frames } from '../../services/audio-lessons/mp3';
import { transcriptCues } from '../../services/podcast-transcript';

const TUTOR = 'tutor-1';
const STUDENT = 'student-1';
const STRANGER = 'stranger-1';
/** 21 Nov 2026, 10:00 UTC. */
const LESSON_START = Date.UTC(2026, 10, 21, 10, 0, 0);
const LESSON_END = LESSON_START + 50 * 60_000;

let db: SqliteD1;
let sent: unknown[];
let bucket: Map<string, Uint8Array>;
const exec = (sql: string, ...params: Array<string | number | null>) => db.raw.run(sql, params);

function fakeBucket(): R2Bucket {
  return {
    async put(key: string, value: Uint8Array) {
      bucket.set(key, value);
    },
    async get(key: string) {
      const v = bucket.get(key);
      return v ? { arrayBuffer: async () => v.slice().buffer, customMetadata: { provider: 'azure' }, size: v.length } : null;
    },
    async delete(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) bucket.delete(k);
    },
    async list(opts: { prefix?: string }) {
      return { objects: [...bucket.keys()].filter((k) => k.startsWith(opts.prefix ?? '')).map((key) => ({ key })), truncated: false };
    },
  } as unknown as R2Bucket;
}

function env(): Env {
  // No ANTHROPIC_API_KEY on purpose: a composed lesson needs none.
  return { DB: db, AUDIO_BUCKET: fakeBucket(), AUDIO_LESSON_QUEUE: { send: async (m: unknown) => void sent.push(m) } } as unknown as Env;
}

function app(userId: string) {
  const a = new Hono<{ Bindings: Env }>();
  a.use('*', async (c, next) => {
    c.set('user', { id: userId } as never);
    await next();
  });
  a.route('/api', audioLessons);
  a.route('/api', callsRoutes);
  const e = env();
  const ctx = { waitUntil: (p: Promise<unknown>) => void p.catch(() => {}), passThroughOnException: () => {} } as unknown as ExecutionContext;
  return async (method: string, path: string, body?: unknown) => {
    const res = await a.request(path, { method, headers: { 'Content-Type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }, e, ctx);
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
}

const count = () => db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM audio_lessons')[0].n;

beforeEach(async () => {
  db = await createSqliteD1();
  sent = [];
  bucket = new Map();
  for (const [id, email, name] of [[TUTOR, 't@example.com', 'Laoshi'], [STUDENT, 's@example.com', 'Learner'], [STRANGER, 'z@example.com', 'Other']]) {
    exec('INSERT INTO users (id, email, name) VALUES (?, ?, ?)', id, email, name);
  }
  exec("UPDATE users SET time_zone = 'Europe/London' WHERE id = ?", STUDENT);
  exec("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel-1', ?, ?, 'tutor', 'active')", TUTOR, STUDENT);
  exec(
    "INSERT INTO call_lessons (id, relationship_id, created_by, started_at, last_ended_at, processing_status, summary_json, created_at) VALUES ('lesson-1', 'rel-1', ?, ?, ?, 'done', ?, '2026-11-21T10:00:00.000Z')",
    TUTOR,
    LESSON_START,
    LESSON_END,
    JSON.stringify({ summary: 'Weekend plans.', topics: ['weekend'], vocabulary: [{ hanzi: '爬山', pinyin: 'páshān', english: 'to hike' }], corrections: [], follow_ups: [], model: 'm', generated_at: 'x' }),
  );
  exec(
    "INSERT INTO calls (id, relationship_id, created_by, status, started_at, ended_at, lesson_id, chat_json, board_text, created_at) VALUES ('call-1', 'rel-1', ?, 'ended', ?, ?, 'lesson-1', ?, '周末 zhōumò weekend', '2026-11-21T10:00:00.000Z')",
    TUTOR,
    LESSON_START,
    LESSON_END,
    JSON.stringify([{ id: 'm1', user_id: TUTOR, name: 'Laoshi', text: '爬山', at: LESSON_START + 60_000 }]),
  );
  const seg = (id: string, user: string, at: number, text: string, pinyin: string, translation: string) =>
    exec("INSERT INTO call_transcript_segments (id, call_id, piece_id, user_id, start_ms, end_ms, text, pinyin, translation) VALUES (?, 'call-1', 'p', ?, ?, ?, ?, ?, ?)", id, user, at, at + 2000, text, pinyin, translation);
  seg('s2', STUDENT, LESSON_START + 65_000, '我打算去爬山。', 'wǒ dǎsuàn qù páshān.', "I'm planning to go hiking.");
  seg('s1', TUTOR, LESSON_START + 60_000, '你周末打算做什么？', 'nǐ zhōumò dǎsuàn zuò shénme?', 'What are you planning to do at the weekend?');
});

describe('composed audio lessons — POST /api/audio-lessons', () => {
  it('a dry run stores nothing and answers the preview (no Claude key needed)', async () => {
    const call = app(STUDENT);
    const res = await call('POST', '/api/audio-lessons', { format: 'composed', plan: SAMPLE_COMPOSED_RECAP_PLAN, dry_run: true });
    expect(res.status).toBe(200);
    expect(res.body.dry_run).toBe(true);
    expect(res.body.problems).toEqual([]);
    expect(res.body.estimate_minutes).toBeGreaterThan(3);
    expect(res.body.chapters[0]).toEqual({ title: 'What we talked about', at: '0:00' });
    expect(res.body.transcript_preview.some((r: { repeat?: string }) => r.repeat === '×3 +2')).toBe(true);
    expect(res.body.clips).toBeGreaterThan(10);
    expect(res.body.script).toBeUndefined();
    expect(count()).toBe(0);
    expect(sent).toEqual([]);

    // The preview route: the same, even without dry_run, and problems come back in a 200.
    const bad = await call('POST', '/api/audio-lessons/composed/preview', { plan: { title: 'x', blocks: [{ type: 'clip' }, { type: 'zh', hanzi: 'hello' }] } });
    expect(bad.status).toBe(200);
    expect(bad.body.problems[0]).toMatch(/blocks\[0\]\.from_ms/);
    expect(bad.body.problems.some((p: string) => /Chinese characters are required/.test(p))).toBe(true);
    expect(count()).toBe(0);
  });

  it('impossible pinyin is corrected in the preview (the pinyin check)', async () => {
    const res = await app(STUDENT)('POST', '/api/audio-lessons/composed/preview', {
      plan: { title: 'T', blocks: [{ type: 'drill', hanzi: '扶梯', pinyin: 'fúqī', english: 'escalator' }] },
    });
    expect(res.body.problems).toEqual([]);
    expect(res.body.pinyin_fixes[0]).toMatchObject({ before: 'fúqī', after: 'fútī' });
    expect(res.body.transcript_preview[0].pinyin).toBe('fútī');
  });

  it('a create stores the plan + compiled script and queues the render; the job records it with no model', async () => {
    const call = app(STUDENT);
    const res = await call('POST', '/api/audio-lessons', { format: 'composed', plan: SAMPLE_COMPOSED_RECAP_PLAN, title: 'My recap' });
    expect(res.status).toBe(202);
    expect(res.body.lesson).toMatchObject({ format: 'composed', title: 'My recap', status: 'queued', source_label: null });
    expect(res.body.estimate_minutes).toBeGreaterThan(3);
    const id = res.body.lesson.id as string;
    expect(sent).toEqual([{ lessonId: id }]);
    const row = (await q.getAudioLesson(db, id))!;
    const script = JSON.parse(row.script_json!) as AudioLessonScript;
    expect(script.format).toBe('composed');
    expect(script.title).toBe('My recap');
    expect(JSON.parse(row.plan_json!).title).toBe('My recap');
    expect(row.progress_total).toBeGreaterThan(10);

    // The job: speaking + rendering only.
    const e = env();
    const speak = async (clip: { text: string; rate: number; lang: string }) => ({ ok: true as const, bytes: fakeClip(clip.text, clip.rate), provider: 'azure' as const, voice: 'v' });
    expect(await runAudioLessonJob(e, id, { speak: speak as never, requeue: async () => {} })).toBe('done');
    const detail = q.lessonDetail((await q.getAudioLesson(db, id))!);
    expect(detail.status).toBe('ready');
    expect(detail.usage).toMatchObject({ model: 'none', claude_usd: 0, rounds: 0 });
    expect(detail.chapters.map((c) => c.title)).toContain('打算 — to plan to');
    expect(detail.chapters.find((c) => c.title === '打算 — to plan to')?.pinyin).toBe('dǎsuàn');
    expect(detail.transcript.length).toBeGreaterThan(20);
    expect(detail.words.map((w) => w.hanzi)).toEqual(['打算', '爬山']);
  });

  it('a bad plan is a 400 with the problems, nothing stored', async () => {
    const res = await app(STUDENT)('POST', '/api/audio-lessons', { format: 'composed', plan: { title: 'T', blocks: [{ type: 'song' }] } });
    expect(res.status).toBe(400);
    expect(res.body.problems[0]).toMatch(/unknown block type "song"/);
    expect(count()).toBe(0);
    const none = await app(STUDENT)('POST', '/api/audio-lessons', { format: 'composed' });
    expect(none.status).toBe(400);
    expect(none.body.error).toMatch(/plan/);
  });

  it('source: a call the caller was in gives the label; anyone else\'s is refused', async () => {
    const ok = await app(STUDENT)('POST', '/api/audio-lessons', { format: 'composed', plan: SAMPLE_COMPOSED_RECAP_PLAN, source: { lesson_id: 'lesson-1' } });
    expect(ok.status).toBe(202);
    expect(ok.body.lesson.source_label).toBe('Recap of the 21 Nov lesson');
    const list = await app(STUDENT)('GET', '/api/audio-lessons');
    expect(list.body.lessons[0].source_label).toBe('Recap of the 21 Nov lesson');
    const row = (await q.getAudioLesson(db, ok.body.lesson.id))!;
    expect(JSON.parse(row.input_json!).source).toEqual({ call_id: 'call-1', lesson_id: 'lesson-1', label: 'Recap of the 21 Nov lesson' });

    const dry = await app(STUDENT)('POST', '/api/audio-lessons', { format: 'composed', plan: SAMPLE_COMPOSED_RECAP_PLAN, source: { call_id: 'call-1', label: 'Before Thursday' }, dry_run: true });
    expect(dry.body.source).toEqual({ call_id: 'call-1', lesson_id: 'lesson-1', label: 'Before Thursday' });

    const before = count();
    const refused = await app(STRANGER)('POST', '/api/audio-lessons', { format: 'composed', plan: SAMPLE_COMPOSED_RECAP_PLAN, source: { call_id: 'call-1' } });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe('source.call_id is not one of your lessons');
    expect(count()).toBe(before);
  });

  it('the label follows the learner\'s time zone', () => {
    // 23:30 UTC on the 21st is the 22nd in Shanghai.
    expect(recapSourceLabel(Date.UTC(2026, 10, 21, 23, 30), 'Asia/Shanghai')).toBe('Recap of the 22 Nov lesson');
    expect(recapSourceLabel(Date.UTC(2026, 10, 21, 23, 30), null)).toBe('Recap of the 21 Nov lesson');
    expect(recapSourceLabel(null, null)).toBe('Recap of a video lesson');
  });
});

describe('GET /api/calls/:id/recap', () => {
  beforeEach(() => {
    // The tutor's logged notes, copied into the student's lesson notes; one from long before.
    exec("INSERT INTO lesson_notes (id, user_id, raw_text, given_at, created_at) VALUES ('n1', ?, '[From tutor Laoshi, 21 Nov] 打算, 爬山, 要是…就…', NULL, '2026-11-21 11:00:00')", STUDENT);
    exec("INSERT INTO lesson_notes (id, user_id, raw_text, given_at, created_at) VALUES ('n0', ?, 'old notes', NULL, '2026-10-01 11:00:00')", STUDENT);
    // Homework: a deck made from this lesson (its session-notes job), and an unrelated one a month later.
    exec("INSERT INTO decks (id, user_id, name) VALUES ('copy-1', ?, 'Weekend')", STUDENT);
    exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('nt1', 'copy-1', '打算', 'dǎsuàn', 'to plan to')");
    exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('nt2', 'copy-1', '爬山', 'páshān', 'to hike')");
    exec("INSERT INTO tutor_note_jobs (id, relationship_id, tutor_id, student_id, notes, status, source_call_id) VALUES ('job-1', 'rel-1', ?, ?, 'x', 'done', 'call-1')", TUTOR, STUDENT);
    exec(
      "INSERT INTO assignments (id, relationship_id, tutor_id, student_id, batch_id, kind, target_id, title, mode, item_count, created_at) VALUES ('a1', 'rel-1', ?, ?, 'job-1', 'deck', 'copy-1', 'Weekend', 'both', 2, '2026-11-29T09:00:00.000Z')",
      TUTOR,
      STUDENT,
    );
    exec(
      "INSERT INTO assignments (id, relationship_id, tutor_id, student_id, kind, target_id, title, mode, item_count, created_at) VALUES ('a2', 'rel-1', ?, ?, 'reader', 'r1', 'A story', 'one_off', 0, '2026-12-25T09:00:00.000Z')",
      TUTOR,
      STUDENT,
    );
  });

  it('the learner gets the transcript by speaker with offsets, board, chat, report, their notes and the homework from it', async () => {
    const res = await app(STUDENT)('GET', '/api/calls/call-1/recap');
    expect(res.status).toBe(200);
    const r = res.body.recap;
    expect(r).toMatchObject({ call_id: 'call-1', lesson_id: 'lesson-1', my_role: 'student', duration_minutes: 50, board_text: '周末 zhōumò weekend', transcript_lines_total: 2 });
    expect(r.transcript).toEqual([
      { at: '1:00', ms: 60_000, end_ms: 62_000, speaker: 'Laoshi (tutor)', me: false, text: '你周末打算做什么？', pinyin: 'nǐ zhōumò dǎsuàn zuò shénme?', english: 'What are you planning to do at the weekend?' },
      { at: '1:05', ms: 65_000, end_ms: 67_000, speaker: 'Learner (student)', me: true, text: '我打算去爬山。', pinyin: 'wǒ dǎsuàn qù páshān.', english: "I'm planning to go hiking." },
    ]);
    expect(r.chat).toEqual([{ from: 'Laoshi', text: '爬山', at: '1:00' }]);
    expect(r.report.summary).toBe('Weekend plans.');
    expect(r.report.vocabulary[0].hanzi).toBe('爬山');
    expect(r.lesson_notes.map((n: { text: string }) => n.text)).toEqual(['[From tutor Laoshi, 21 Nov] 打算, 爬山, 要是…就…']);
    expect(r.homework).toEqual([
      expect.objectContaining({ id: 'a1', kind: 'deck', from_this_lesson: true, word_count: 2, words: [
        { hanzi: '打算', pinyin: 'dǎsuàn', english: 'to plan to' },
        { hanzi: '爬山', pinyin: 'páshān', english: 'to hike' },
      ] }),
    ]);
    // No e-mail anywhere in it.
    expect(JSON.stringify(r)).not.toContain('@example.com');
    const capped = await app(STUDENT)('GET', '/api/calls/call-1/recap?max_segments=1');
    expect(capped.body.recap.transcript).toHaveLength(1);
    expect(capped.body.recap.transcript_lines_total).toBe(2);
  });

  it('the tutor sees the lesson but not the student\'s notes or homework', async () => {
    const res = await app(TUTOR)('GET', '/api/calls/call-1/recap');
    expect(res.status).toBe(200);
    expect(res.body.recap.my_role).toBe('tutor');
    expect(res.body.recap.homework).toEqual([]);
    expect(res.body.recap.lesson_notes).toEqual([]);
  });

  it('anyone who was not in the call gets 404', async () => {
    const res = await app(STRANGER)('GET', '/api/calls/call-1/recap');
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain('爬山');
    expect((await app(STUDENT)('GET', '/api/calls/nope/recap')).status).toBe(404);
  });
});

/**
 * Lesson clips (docs/AUDIO_LESSONS.md "Lesson clips"): a clip block names a moment of the recorded lesson
 * (lesson time) and whose microphone; the dry run resolves it to that person's recording piece and shows
 * what was said; the job cuts it (real Opus decode + MP3 encode) into the lesson. The pieces are
 * SYNTHETIC tones (services/__tests__/fixtures), nobody's voice.
 */
describe('composed audio lessons — clip blocks', () => {
  const fixture = (name: string) => new Uint8Array(readFileSync(path.join(__dirname, '../../services/__tests__/fixtures', name)));
  const piece = (id: string, user: string, startedAt: number, mime: string, key: string, duration = 3000) =>
    exec(
      "INSERT INTO call_recording_pieces (id, call_id, user_id, piece_index, started_at, duration_ms, mime_type, status, audio_key) VALUES (?, 'call-1', ?, 0, ?, ?, ?, 'done', ?)",
      id,
      user,
      startedAt,
      duration,
      mime,
      key,
    );
  beforeEach(() => {
    // His microphone from 1:04 (his line "我打算去爬山。" is 1:05–1:07), hers (Ogg, like the Lab app) from 0:59.
    piece('p-s', STUDENT, LESSON_START + 64_000, 'audio/webm;codecs=opus', 'calls/call-1/p-s.webm');
    piece('p-t', TUTOR, LESSON_START + 59_500, 'audio/ogg', 'calls/call-1/p-t.ogg');
    bucket.set('calls/call-1/p-s.webm', fixture('tone-440hz-3s.webm'));
    bucket.set('calls/call-1/p-t.ogg', fixture('tone-440hz-3s.ogg'));
  });
  const clipPlan = (blocks: unknown[]) => ({ title: 'Your mistakes', blocks: [{ type: 'zh', hanzi: '你说了：' }, ...blocks, { type: 'zh', hanzi: '我打算去爬山。' }] });

  it('the dry run finds his own microphone and shows the line said there', async () => {
    const res = await app(STUDENT)('POST', '/api/audio-lessons/composed/preview', {
      plan: clipPlan([{ type: 'clip', from_ms: 64_800, to_ms: 66_800 }, { type: 'clip', speaker: 'tutor', from_ms: 59_800, to_ms: 62_100, label: '老师说' }]),
      source: { lesson_id: 'lesson-1' },
    });
    expect(res.body.problems).toEqual([]);
    const clips = res.body.transcript_preview.filter((r: { clip?: string }) => r.clip);
    expect(clips).toEqual([
      expect.objectContaining({ clip: '🎙 你在课上说的', text: '我打算去爬山。', english: "I'm planning to go hiking." }),
      expect.objectContaining({ clip: '🎙 老师说', text: '你周末打算做什么？' }),
    ]);
    expect(res.body.tts_chars.zh).toBe([...'你说了：我打算去爬山。'].length);
  });

  it('refuses a clip with no source, no recording there, across a piece end, or in someone else\'s lesson', async () => {
    const noSource = await app(STUDENT)('POST', '/api/audio-lessons/composed/preview', { plan: clipPlan([{ type: 'clip', from_ms: 64_800, to_ms: 66_800 }]) });
    expect(noSource.body.problems[0]).toMatch(/blocks\[1\]: a clip needs the lesson it comes from/);
    const nothing = await app(STUDENT)('POST', '/api/audio-lessons/composed/preview', { plan: clipPlan([{ type: 'clip', from_ms: 600_000, to_ms: 602_000 }]), source: { lesson_id: 'lesson-1' } });
    expect(nothing.body.problems[0]).toMatch(/blocks\[1\]: no recording of your microphone at 10:00/);
    const across = await app(STUDENT)('POST', '/api/audio-lessons/composed/preview', { plan: clipPlan([{ type: 'clip', from_ms: 66_000, to_ms: 69_000 }]), source: { lesson_id: 'lesson-1' } });
    expect(across.body.problems[0]).toMatch(/crosses the end of a 5-minute recording piece/);
    const stranger = await app(STRANGER)('POST', '/api/audio-lessons/composed/preview', { plan: clipPlan([{ type: 'clip', call_id: 'call-1', from_ms: 64_800, to_ms: 66_800 }]) });
    expect(stranger.body.problems[0]).toMatch(/call_id is not one of your lessons/);
    expect(stranger.body.transcript_preview.some((r: { clip?: string }) => r.clip)).toBe(false);
    // Safari's pieces (mp4 / AAC) can't be cut yet.
    exec("UPDATE call_recording_pieces SET mime_type = 'audio/mp4', audio_key = 'calls/call-1/p-s.m4a' WHERE id = 'p-s'");
    const mp4 = await app(STUDENT)('POST', '/api/audio-lessons/composed/preview', { plan: clipPlan([{ type: 'clip', from_ms: 64_800, to_ms: 66_800 }]), source: { lesson_id: 'lesson-1' } });
    expect(mp4.body.problems[0]).toMatch(/can't be cut yet/);
    // A create with a problem is a 400 and stores nothing.
    const made = await app(STUDENT)('POST', '/api/audio-lessons', { format: 'composed', plan: clipPlan([{ type: 'clip', from_ms: 600_000, to_ms: 602_000 }]), source: { lesson_id: 'lesson-1' } });
    expect(made.status).toBe(400);
    expect(count()).toBe(0);
  });

  it('the dry run refuses every clip whose window has no audio (as the render would), in one answer', async () => {
    // His piece says it runs 5 minutes, but it only holds 3 s of audio (the microphone went silent / stopped).
    exec("UPDATE call_recording_pieces SET duration_ms = 300000 WHERE id = 'p-s'");
    const res = await app(STUDENT)('POST', '/api/audio-lessons/composed/preview', {
      plan: clipPlan([
        { type: 'clip', from_ms: 64_800, to_ms: 66_800 },
        { type: 'clip', from_ms: 80_000, to_ms: 82_000 },
        { type: 'clip', from_ms: 120_000, to_ms: 125_000 },
      ]),
      source: { lesson_id: 'lesson-1' },
    });
    expect(res.body.problems).toEqual([
      expect.stringMatching(/^blocks\[2\]: the recording has no audio at 1:20–1:22/),
      expect.stringMatching(/^blocks\[3\]: the recording has no audio at 2:00–2:05/),
    ]);
    // The good one still shows.
    expect(res.body.transcript_preview.filter((r: { clip?: string }) => r.clip)).toHaveLength(1);
    // A recording gone from storage is refused at the dry run too.
    bucket.delete('calls/call-1/p-s.webm');
    const gone = await app(STUDENT)('POST', '/api/audio-lessons/composed/preview', { plan: clipPlan([{ type: 'clip', from_ms: 64_800, to_ms: 66_800 }]), source: { lesson_id: 'lesson-1' } });
    expect(gone.body.problems).toEqual([expect.stringMatching(/^blocks\[1\]: the recording at 1:04 can't be read \(the recording is gone\)/)]);
  });

  it('the job cuts the clip from his recording into the lesson MP3; the transcript carries its label', async () => {
    const res = await app(STUDENT)('POST', '/api/audio-lessons', {
      format: 'composed',
      plan: clipPlan([{ type: 'clip', from_ms: 64_800, to_ms: 66_800 }, { type: 'pause', ms: 500 }, { type: 'clip', from_ms: 64_800, to_ms: 66_800 }]),
      source: { lesson_id: 'lesson-1' },
    });
    expect(res.status).toBe(202);
    const id = res.body.lesson.id as string;
    const row = (await q.getAudioLesson(db, id))!;
    const script = JSON.parse(row.script_json!) as AudioLessonScript;
    const clipSeg = script.segments.find((s) => s.kind === 'speech' && s.voice === 'recording');
    expect(clipSeg).toMatchObject({ clip: { call_id: 'call-1', piece_id: 'p-s', from_ms: 800, to_ms: 2800, speaker: 'me', label: '你在课上说的' } });
    // Two TTS lines + ONE clip (played twice).
    expect(row.progress_total).toBe(3);

    const spoken: string[] = [];
    const speak = async (clip: { text: string; rate: number; lang: string }) => {
      spoken.push(clip.text);
      return { ok: true as const, bytes: fakeClip(clip.text, clip.rate), provider: 'azure' as const, voice: 'v' };
    };
    expect(await runAudioLessonJob(env(), id, { speak: speak as never, requeue: async () => {} })).toBe('done');
    expect(spoken).toEqual(['你说了：', '我打算去爬山。']);
    const detail = q.lessonDetail((await q.getAudioLesson(db, id))!);
    expect(detail.status).toBe('ready');
    const lines = detail.transcript.filter((l) => l.label);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ voice: 'recording', text: '我打算去爬山。', label: '你在课上说的' });
    // The file is one valid lesson-format MP3, with ~2 s of his audio in it twice.
    const file = bucket.get((await q.getAudioLesson(db, id))!.audio_key!)!;
    expect(checkClipFormat(parseMp3Frames(file))).toBeNull();
    expect(detail.duration_ms!).toBeGreaterThan(4000 + 500 + 2 * 1200);
    // The podcast transcript names it.
    const cues = transcriptCues({ format: 'composed', speakers: [], transcript: detail.transcript } as never);
    expect(cues.find((c) => c.text === '我打算去爬山。' && c.speaker)?.speaker).toBe('🎙 你在课上说的');
  });

  it('a recording gone by the time it is made fails the lesson with a reason', async () => {
    const res = await app(STUDENT)('POST', '/api/audio-lessons', { format: 'composed', plan: clipPlan([{ type: 'clip', from_ms: 64_800, to_ms: 66_800 }]), source: { lesson_id: 'lesson-1' } });
    const id = res.body.lesson.id as string;
    bucket.delete('calls/call-1/p-s.webm');
    const speak = async (clip: { text: string; rate: number }) => ({ ok: true as const, bytes: fakeClip(clip.text, clip.rate), provider: 'azure' as const, voice: 'v' });
    expect(await runAudioLessonJob(env(), id, { speak: speak as never, requeue: async () => {} })).toBe('failed');
    expect((await q.getAudioLesson(db, id))!.error).toMatch(/Couldn't cut the lesson clip .*the lesson recording is gone/);
  });
});

describe('composed audio lessons — say blocks (docs/AUDIO_LESSONS.md "Say it back")', () => {
  const SAY_PLAN = {
    version: 1,
    title: '跟我说',
    blocks: [
      { type: 'drill', hanzi: '我打算去爬山。', english: "I'm planning to go hiking." },
      { type: 'say', hanzi: '我打算去爬山。', english: "I'm planning to go hiking.", times: 3 },
      { type: 'en', text: 'How would you say: what are you doing at the weekend?' },
      { type: 'say', hanzi: '你周末做什么？', english: 'What are you doing at the weekend?', model_before: false, prompt: '你应该说：' },
    ],
  };

  it('the dry run lists the turns with their times', async () => {
    const res = await app(STUDENT)('POST', '/api/audio-lessons/composed/preview', { plan: SAY_PLAN });
    expect(res.body.problems).toEqual([]);
    expect(res.body.say_points).toHaveLength(2);
    expect(res.body.say_points[0]).toMatchObject({ hanzi: '我打算去爬山。', times: 3, max_tries: 6, listen_ms: 6000, check: 'repeat', model: 'before' });
    expect(res.body.say_points[1]).toMatchObject({ model: 'after' });
    // The chime is not TTS and not in the transcript.
    expect(res.body.transcript_preview.map((r: { text: string }) => r.text)).not.toContain('🔔');
  });

  it('the job makes the chime itself (never TTS) and the detail carries the turns, timed on the file', async () => {
    const res = await app(STUDENT)('POST', '/api/audio-lessons', { format: 'composed', plan: SAY_PLAN });
    expect(res.status).toBe(202);
    const id = res.body.lesson.id as string;
    const spoken: string[] = [];
    const speak = async (clip: { text: string; rate: number; lang: string }) => {
      spoken.push(clip.text);
      return { ok: true as const, bytes: fakeClip(clip.text, clip.rate), provider: 'azure' as const, voice: 'v' };
    };
    expect(await runAudioLessonJob(env(), id, { speak: speak as never, requeue: async () => {} })).toBe('done');
    expect(spoken).not.toContain('🔔');
    expect(spoken.filter((t) => t === '你来说：')).toHaveLength(1);
    const row = (await q.getAudioLesson(db, id))!;
    const detail = q.lessonDetail(row);
    expect(detail.status).toBe('ready');
    const pts = detail.say_points!;
    expect(pts).toHaveLength(2);
    expect(pts[0]).toMatchObject({ index: 0, hanzi: '我打算去爬山。', times: 3, check: 'repeat' });
    expect(pts[0].model_end_ms).toBe(pts[0].at_ms);
    expect(pts[1].model_start_ms).toBe(pts[1].resume_ms);
    for (const p of pts) expect(p.resume_ms).toBeGreaterThan(p.at_ms);
    expect(pts[1].at_ms).toBeLessThan(detail.duration_ms!);
    // The file is valid lesson MP3 throughout (the chime encoded like a lesson clip).
    const file = bucket.get(row.audio_key!)!;
    const frames = parseMp3Frames(file).frames;
    expect(frames.length).toBeGreaterThan(10);
    expect(Math.abs(frames.length * 24 - detail.duration_ms!)).toBeLessThanOrEqual(48);
    // The list marks it interactive ("🎤 Interactive · 2 turns"): `say_count` from the timeline, cheaply in SQL.
    expect(detail.say_count).toBe(2);
    const list = await app(STUDENT)('GET', '/api/audio-lessons');
    const listed = (list.body.lessons as Array<{ id: string; say_count?: number; format: string }>);
    expect(listed.find((l) => l.id === id)?.say_count).toBe(2);
    // A lesson without turns carries no count (a plain listen).
    expect(listed.filter((l) => l.id !== id).every((l) => l.say_count === undefined)).toBe(true);
  });
});
