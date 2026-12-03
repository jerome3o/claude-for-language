/**
 * 🎧 Real voices — recorded lessons (docs/REAL_VOICES.md "Lessons"): a call piece as a source, its
 * transcript's epoch times mapped into the piece, access for the call's members only, clips cut out
 * of a WebM / Opus recording, and the lesson a card was made in heard first.
 * Every text and every byte of audio here is made up (a synthetic WebM with dummy Opus frames).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import { frequencyIndex, segmentDictionary } from '../../segmenter';
import { deleteCallRows } from '../../calls/store';
import { setNotesSourceCall } from '../../content/notes';
import { insertNoteCopy } from '../../../db/queries';
import { lessonGroupsForNote, searchRealVoices } from '../search';
import { clipResponse } from '../clip';
import { getSource, indexVersionFor, REAL_VOICES_INDEX_VERSION, sourceForUser } from '../store';
import { backfillTargets, fillCallTranslations, lessonDateLabel, pieceSegments, runRealVoicesIndex } from '../job';

import { cutWebm, parseWebm } from '../webm';
import { syntheticWebm } from '../webm-fixture';

function memBucket() {
  const objects = new Map<string, Uint8Array>();
  const bucket = {
    async put(key: string, bytes: Uint8Array) {
      objects.set(key, bytes);
    },
    async get(key: string) {
      const o = objects.get(key);
      if (!o) return null;
      return { body: new Blob([o]).stream(), arrayBuffer: async () => o.slice().buffer };
    },
  };
  return { bucket: bucket as unknown as R2Bucket, objects };
}

const search = (db: D1Database, user: string, q: string, preferGroups?: string[], includeOwn = true) =>
  searchRealVoices(db, user, q, { dict: segmentDictionary(), freq: frequencyIndex(), preferGroups, includeOwn });

// 3 Oct 2026, 10:00 UTC
const LESSON_AT = Date.UTC(2026, 9, 3, 10, 0, 0);

describe('webm cutting', () => {
  it('keeps the blocks of [from, to) as a standalone WebM starting at 0, without the Duration', () => {
    const parsed = parseWebm(syntheticWebm(20_000));
    expect(parsed.blocks).toHaveLength(1000);
    expect(parsed.blocks[260].ms).toBe(5200);
    const cut = cutWebm(parsed, 5000, 7000)!;
    expect(cut.from_ms).toBe(5000);
    const again = parseWebm(cut.bytes);
    expect(again.blocks).toHaveLength(100);
    expect(again.blocks[0].ms).toBe(0);
    expect(again.blocks[99].ms).toBe(1980);
    // The frames are copied as they were (an Opus silence frame each).
    expect(Array.from(again.blocks[0].data.slice(-3))).toEqual([0xf8, 0xff, 0xfe]);
    expect(Array.from(cut.bytes).join(',')).not.toContain('68,137'); // 0x44 0x89 Duration
    expect(cutWebm(parsed, 30_000, 31_000)).toBeNull();
  });
});

describe('lesson pieces as Real voices sources', () => {
  let db: SqliteD1;
  let store: ReturnType<typeof memBucket>;
  let env: { DB: D1Database; AUDIO_BUCKET: R2Bucket };

  async function seedPiece(id: string, callId: string, userId: string, lines: Array<[number, string]>, mime = 'audio/webm;codecs=opus') {
    const key = `calls/${callId}/${id}.webm`;
    await store.bucket.put(key, syntheticWebm(60_000) as never);
    const startedAt = LESSON_AT + 1000;
    db.raw.exec(
      `INSERT INTO call_recording_pieces (id, call_id, user_id, piece_index, started_at, duration_ms, mime_type, chunk_count, status, audio_key)
       VALUES ('${id}', '${callId}', '${userId}', 0, ${startedAt}, 60000, '${mime}', 6, 'done', '${key}')`,
    );
    lines.forEach(([offset, text], k) => {
      db.raw.exec(
        `INSERT INTO call_transcript_segments (id, call_id, piece_id, user_id, start_ms, end_ms, text, language, pinyin, translation)
         VALUES ('${id}-s${k}', '${callId}', '${id}', '${userId}', ${startedAt + offset}, ${startedAt + offset + 3000}, '${text}', 'zh', NULL, 'line ${k}')`,
      );
    });
  }

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.exec(`INSERT INTO users (id, email, name) VALUES
      ('minghui', 'm@example.com', 'Minghui Li'), ('jerome', 'j@example.com', 'Jerome S'), ('anna', 'a@example.com', 'Anna K'), ('stranger', 's@example.com', 'S')`);
    db.raw.exec(`INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES
      ('rel-j', 'minghui', 'jerome', 'tutor', 'active'), ('rel-a', 'minghui', 'anna', 'tutor', 'active')`);
    db.raw.exec(`INSERT INTO call_lessons (id, relationship_id, created_by, started_at) VALUES ('lesson-1', 'rel-j', 'minghui', ${LESSON_AT})`);
    db.raw.exec(`INSERT INTO calls (id, relationship_id, created_by, status, started_at, ended_at, lesson_id) VALUES
      ('call-j', 'rel-j', 'minghui', 'ended', ${LESSON_AT}, ${LESSON_AT + 3_600_000}, 'lesson-1'),
      ('call-j2', 'rel-j', 'jerome', 'ended', ${LESSON_AT + 3_700_000}, ${LESSON_AT + 3_800_000}, 'lesson-1'),
      ('call-old', 'rel-j', 'minghui', 'ended', ${LESSON_AT - 7 * 86_400_000}, ${LESSON_AT - 7 * 86_400_000 + 3_600_000}, NULL),
      ('call-a', 'rel-a', 'minghui', 'ended', ${LESSON_AT}, ${LESSON_AT + 3_600_000}, NULL)`);
    store = memBucket();
    env = { DB: db, AUDIO_BUCKET: store.bucket };
    await seedPiece('p-tutor', 'call-j', 'minghui', [[2000, '我们今天去银行吧'], [8000, '银行几点开门？']]);
    await seedPiece('p-student', 'call-j', 'jerome', [[5000, '我想去银行取钱']]);
    await seedPiece('p-tutor-old', 'call-old', 'minghui', [[1000, '那家银行很大']]);
    await seedPiece('p-anna', 'call-a', 'minghui', [[1000, '银行在哪里']]);
    for (const p of ['p-tutor', 'p-student', 'p-tutor-old', 'p-anna']) expect(await runRealVoicesIndex(env, 'call', p)).toMatchObject({ status: 'indexed' });
  });

  it("maps the transcript's epoch times into the piece", () => {
    const segs = pieceSegments({ started_at: 1_000_000 }, [
      { start_ms: 1_002_000, end_ms: 1_004_500, text: ' 你好 ', pinyin: 'nǐ hǎo', translation: 'hello' },
      { start_ms: 1_005_000, end_ms: 1_005_000, text: '', pinyin: null, translation: null },
      { start_ms: 999_000, end_ms: 1_001_000, text: '早', pinyin: null, translation: null },
    ], 'Minghui');
    expect(segs).toEqual([
      { i: 0, start_ms: 2000, end_ms: 4500, text: '你好', pinyin: 'nǐ hǎo', english: 'hello', speaker: 'Minghui', char_times: null },
      { i: 1, start_ms: 0, end_ms: 1000, text: '早', pinyin: null, english: null, speaker: 'Minghui', char_times: null },
    ]);
    expect(lessonDateLabel(LESSON_AT)).toBe('3 Oct');
  });

  it('gives a lesson line its English when the transcriber gave none, and writes it back', async () => {
    db.raw.exec("UPDATE call_transcript_segments SET translation = NULL WHERE piece_id = 'p-tutor'");
    db.raw.exec(`INSERT INTO call_transcript_segments (id, call_id, piece_id, user_id, start_ms, end_ms, text, language, pinyin, translation)
      VALUES ('p-tutor-en', 'call-j', 'p-tutor', 'minghui', ${LESSON_AT + 30_000}, ${LESSON_AT + 31_000}, 'OK, again', 'en', NULL, NULL)`);
    // The E2E stand-in translator (E2E_TEST_MODE) — the real one is Claude with the podcasts' prompt.
    await runRealVoicesIndex({ ...env, E2E_TEST_MODE: 'true' }, 'call', 'p-tutor');
    const m = (await search(db, 'jerome', '银行')).matches.find((x) => x.src === 'call:p-tutor')!;
    expect(m.segment.english).toBe('Segment 1 of the episode.');
    const rows = await db.prepare("SELECT id, translation FROM call_transcript_segments WHERE piece_id = 'p-tutor' ORDER BY start_ms").all<{ id: string; translation: string | null }>();
    expect(rows.results.map((r) => [r.id, r.translation])).toEqual([
      ['p-tutor-s0', 'Segment 1 of the episode.'],
      ['p-tutor-s1', 'Segment 2 of the episode.'],
      ['p-tutor-en', null],
    ]);
    // Lessons are indexed at their own version: the hourly backfill re-indexes old ones (and translates them).
    expect(indexVersionFor('call')).toBeGreaterThan(REAL_VOICES_INDEX_VERSION);
    expect(indexVersionFor('podcast')).toBe(REAL_VOICES_INDEX_VERSION);
    expect(await getSource(db, 'call:p-tutor')).toMatchObject({ index_version: indexVersionFor('call') });
  });

  it('keeps lines it could not translate, and leaves translated ones alone', async () => {
    const calls: number[] = [];
    const out = await fillCallTranslations(db, [
      { id: 'x1', start_ms: 0, end_ms: 1, text: '你好', pinyin: null, translation: 'hello' },
      { id: 'x2', start_ms: 1, end_ms: 2, text: '银行', pinyin: null, translation: null },
    ], async (req) => {
      calls.push(req.segments.length);
      throw new Error('down');
    }, { speaker: 'Minghui', date: '3 Oct' });
    expect(calls).toEqual([1]);
    expect(out.map((r) => r.translation)).toEqual(['hello', null]);
    expect(await fillCallTranslations(db, out, null, { speaker: 'M', date: null })).toEqual(out);
  });

  it('indexes a piece with its speaker, date and call', async () => {
    const src = await getSource(db, 'call:p-tutor');
    expect(src).toMatchObject({ kind: 'call', group_id: 'call-j', title: 'Minghui in your lesson', label: '3 Oct', playable: 'clip', segment_count: 2 });
    const r = await search(db, 'jerome', '银行');
    const m = r.matches.find((x) => x.src === 'call:p-tutor')!;
    expect(m.segment.start_ms).toBe(2000);
    expect(m.segment.speaker).toBe('Minghui');
    expect(m.group_id).toBe('call-j');
  });

  it("only the call's members hear it — never the tutor's other students or anyone else", async () => {
    const jerome = [...new Set((await search(db, 'jerome', '银行')).matches.map((m) => m.src))].sort();
    expect(jerome).toEqual(['call:p-student', 'call:p-tutor', 'call:p-tutor-old']);
    const anna = (await search(db, 'anna', '银行')).matches.map((m) => m.src);
    expect(anna).toEqual(['call:p-anna']);
    const minghui = [...new Set((await search(db, 'minghui', '银行')).matches.map((m) => m.src))].sort();
    expect(minghui).toEqual(['call:p-anna', 'call:p-student', 'call:p-tutor', 'call:p-tutor-old']);
    expect((await search(db, 'stranger', '银行')).matches).toEqual([]);
    expect(await sourceForUser(db, 'anna', 'call:p-tutor')).toBeNull();
    expect(await sourceForUser(db, 'stranger', 'call:p-student')).toBeNull();
    expect(await sourceForUser(db, 'jerome', 'call:p-tutor')).not.toBeNull();
  });

  it('cuts a clip out of the WebM piece, rebased to 0', async () => {
    const src = (await sourceForUser(db, 'jerome', 'call:p-tutor'))!;
    const res = await clipResponse(env, src, 1000, 7000);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('audio/webm');
    expect(res.headers.get('X-Clip-From-Ms')).toBe('1000');
    const clip = parseWebm(new Uint8Array(await res.arrayBuffer()));
    expect(clip.blocks).toHaveLength(300);
    expect(clip.blocks[0].ms).toBe(0);
  });

  it('plays a piece it cannot cut (Safari mp4) by seeking it through /api/audio', async () => {
    await seedPiece('p-mp4', 'call-j', 'minghui', [[1000, '银行卡']], 'audio/mp4');
    db.raw.exec("UPDATE call_recording_pieces SET audio_key = 'calls/call-j/p-mp4.m4a' WHERE id = 'p-mp4'");
    await runRealVoicesIndex(env, 'call', 'p-mp4');
    expect(await getSource(db, 'call:p-mp4')).toMatchObject({ playable: 'seek', media_path: '/api/audio/calls/call-j/p-mp4.m4a' });
  });

  it('puts the lesson a card was made in first, the learner\'s own voice last', async () => {
    db.raw.exec("INSERT INTO decks (id, user_id, name) VALUES ('deck-j', 'jerome', 'Lesson 3 Oct'), ('deck-a', 'anna', 'Mine')");
    db.raw.exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n-1', 'deck-j', '银行', 'yínháng', 'bank'), ('n-a', 'deck-a', '银行', 'yínháng', 'bank')");
    await setNotesSourceCall(db, ['n-1'], 'call-j2');
    // Every call of that lesson counts; someone else's note never does.
    const groups = await lessonGroupsForNote(db, 'jerome', 'n-1');
    expect(groups.sort()).toEqual(['call-j', 'call-j2']);
    expect(await lessonGroupsForNote(db, 'anna', 'n-1')).toEqual([]);
    expect(await lessonGroupsForNote(db, 'anna', 'n-a')).toEqual([]);

    const r = await search(db, 'jerome', '银行', groups);
    expect([r.matches[0].src, r.matches[0].preferred, r.matches[0].own_voice]).toEqual(['call:p-tutor', true, undefined]);
    const last = r.matches[r.matches.length - 1];
    expect([last.src, last.preferred, last.own_voice]).toEqual(['call:p-student', true, true]);
    expect(r.matches.find((m) => m.src === 'call:p-tutor-old')?.preferred).toBeUndefined();
    // His own lesson track is marked on EVERY search (no card), so no app plays it as a model.
    const plain = await search(db, 'jerome', '银行', []);
    expect(plain.matches.filter((m) => m.own_voice).map((m) => m.src)).toEqual(['call:p-student']);
    expect(plain.matches[plain.matches.length - 1].src).toBe('call:p-student');
    // The tutor hearing the same lesson: the student's track is not HER voice.
    const tutor = await search(db, 'minghui', '银行', []);
    expect(tutor.matches.filter((m) => m.own_voice).map((m) => m.src)).not.toContain('call:p-student');
  });

  it('leaves the learner\'s own voice out by default (the apps never ask for it)', async () => {
    const mine = [...new Set((await search(db, 'jerome', '银行', [], false)).matches.map((m) => m.src))].sort();
    expect(mine).toEqual(['call:p-tutor', 'call:p-tutor-old']);
    // Seen from the tutor's side, HER microphone is the one left out — the student's track stays.
    const hers = [...new Set((await search(db, 'minghui', '银行', [], false)).matches.map((m) => m.src))].sort();
    expect(hers).not.toContain('call:p-tutor');
    expect(hers).toContain('call:p-student');
  });

  it("a student's copy of a card keeps the lesson it was made in", async () => {
    db.raw.exec("INSERT INTO decks (id, user_id, name) VALUES ('deck-m', 'minghui', 'From the lesson'), ('deck-j', 'jerome', 'Copy')");
    db.raw.exec("INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES ('n-m', 'deck-m', '银行', 'yínháng', 'bank')");
    await setNotesSourceCall(db, ['n-m'], 'call-j');
    const note = await db.prepare("SELECT * FROM notes WHERE id = 'n-m'").first<Record<string, unknown>>();
    const copy = await insertNoteCopy(db, 'deck-j', note!);
    const row = await db.prepare('SELECT source_call_id FROM notes WHERE id = ?').bind(copy).first<{ source_call_id: string }>();
    expect(row?.source_call_id).toBe('call-j');
  });

  it('backfills pieces not indexed yet and drops a call\'s index with the call', async () => {
    db.raw.exec("DELETE FROM real_audio_sources WHERE ref = 'call:p-anna'");
    expect((await backfillTargets(db, 10)).call).toEqual(['p-anna']);
    await deleteCallRows(db, 'call-j');
    expect(await getSource(db, 'call:p-tutor')).toBeNull();
    expect(await getSource(db, 'call:p-student')).toBeNull();
    const left = await db.prepare("SELECT COUNT(*) AS n FROM real_audio_terms t JOIN real_audio_sources s ON s.rid = t.src WHERE s.group_id = 'call-j'").first<{ n: number }>();
    expect(left?.n).toBe(0);
    expect(await getSource(db, 'call:p-tutor-old')).not.toBeNull();
  });
});
