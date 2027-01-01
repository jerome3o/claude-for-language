/**
 * Listening cards' sentence top-up (shared/study/listenContext.ts) against real SQLite with
 * every migration: which notes may be topped up (fewer than five in total — the card's own
 * sentence is one of the rows, a set row repeating it merged —, the caller's own, at most one job a day,
 * never one given up on) and appending rows that keeps the set's rows (ids, clips) and
 * touches them all, so `/api/sentences/changes` still hands the set out whole.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { appendNoteSentences, getNoteSentenceTexts, getNotesForFreshTopUp, getNotesForSentenceTopUp } from '../../db/queries';
import { listenTopUpCounts, listenTopUpPlan } from '@shared/study/listenContext';
import { syncCardSentences } from '../../db/card-sentence';

let db: SqliteD1;

/** A sentence is its hanzi, or `[hanzi, focus]`. */
async function addNote(id: string, user: string, clue: string | null, sentences: Array<string | [string, string]>) {
  db.raw.run('INSERT OR IGNORE INTO decks (id, user_id, name) VALUES (?, ?, ?)', [`d-${user}`, user, 'Deck']);
  db.raw.run('INSERT INTO notes (id, deck_id, hanzi, pinyin, english, sentence_clue) VALUES (?, ?, ?, ?, ?, ?)', [id, `d-${user}`, '银行', 'yínháng', 'bank', clue]);
  sentences.forEach((entry, i) => {
    const [hanzi, focus] = typeof entry === 'string' ? [entry, null] : entry;
    db.raw.run(
      `INSERT INTO note_sentences (id, note_id, position, hanzi, pinyin, translation, audio_url, focus, created_at, updated_at)
       VALUES (?, ?, ?, ?, '', '', ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      [`${id}-s${i}`, id, i, hanzi, `generated/${id}-${i}.mp3`, focus],
    );
  });
  // The card's own sentence is a row (migration 0154): made as every note write makes it.
  await syncCardSentences(db as unknown as D1Database, [id]);
}

beforeEach(async () => {
  db = await createSqliteD1();
  for (const u of ['u1', 'u2']) db.raw.run('INSERT INTO users (id, email, name, role, is_admin) VALUES (?, ?, ?, ?, 0)', [u, `${u}@example.com`, u, 'student']);
});

describe('getNotesForSentenceTopUp', () => {
  it('picks the caller\'s notes with fewer than five sentences in total', async () => {
    await addNote('few', 'u1', '这是银行。', ['我去银行。', '银行在哪儿？']); // 3
    await addNote('repeat', 'u1', '我去银行。', ['我去银行。', 'a', 'b', 'c']); // clue repeated → 4
    await addNote('enough', 'u1', '这是银行。', ['a', 'b', 'c', 'd']); // 5
    await addNote('bare', 'u1', null, []); // 0
    await addNote('theirs', 'u2', null, []);
    const got = await getNotesForSentenceTopUp(db, 'u1', ['few', 'repeat', 'enough', 'bare', 'theirs'], 5);
    expect(Object.fromEntries(got.map((r) => [r.id, r.total]))).toEqual({ few: 3, repeat: 4, bare: 0 });
  });

  // Sentences once written around a look-alike (shared/study/sentenceFocus.ts) never count as "enough".
  it('counts natural sentences only', async () => {
    await addNote('contrived', 'u1', '这是银行。', ['a', ['b', 'shared_character'], ['c', 'contrast'], ['d', 'collocation'], ['e', 'core']]); // 6 rows, 4 natural
    await addNote('natural', 'u1', '这是银行。', ['a', ['b', 'complex'], ['c', 'collocation'], ['d', 'core']]); // 5 natural
    const got = await getNotesForSentenceTopUp(db, 'u1', ['contrived', 'natural'], 5);
    expect(Object.fromEntries(got.map((r) => [r.id, r.total]))).toEqual({ contrived: 4 });
  });

  it('skips a note with a job in the last day or one given up on', async () => {
    await addNote('recent', 'u1', null, []);
    await addNote('old', 'u1', null, []);
    await addNote('failed', 'u1', null, []);
    db.raw.run("INSERT INTO note_sentence_jobs (note_id, status, attempts, updated_at) VALUES ('recent', 'done', 1, datetime('now', '-2 hours'))");
    db.raw.run("INSERT INTO note_sentence_jobs (note_id, status, attempts, updated_at) VALUES ('old', 'done', 1, datetime('now', '-3 days'))");
    db.raw.run("INSERT INTO note_sentence_jobs (note_id, status, attempts, updated_at) VALUES ('failed', 'error', 3, datetime('now', '-3 days'))");
    const got = await getNotesForSentenceTopUp(db, 'u1', ['recent', 'old', 'failed'], 5);
    expect(got.map((r) => r.id)).toEqual(['old']);
  });
});

describe('getNotesForFreshTopUp (a listening card short of fresh sentences)', () => {
  it('any total, the caller\'s own, no daily rule — only a job already in flight or given up on today is skipped', async () => {
    await addNote('big', 'u1', '这是银行。', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']); // 9: a listening top-up would skip it
    await addNote('done-today', 'u1', null, ['a', 'b', 'c', 'd', 'e', 'f']);
    await addNote('in-flight', 'u1', null, ['a']);
    await addNote('stale-queued', 'u1', null, ['a']);
    await addNote('failed', 'u1', null, ['a']);
    await addNote('theirs', 'u2', null, []);
    db.raw.run("INSERT INTO note_sentence_jobs (note_id, status, attempts, updated_at) VALUES ('done-today', 'done', 4, datetime('now', '-20 minutes'))");
    db.raw.run("INSERT INTO note_sentence_jobs (note_id, status, attempts, updated_at) VALUES ('in-flight', 'queued', 1, datetime('now', '-2 minutes'))");
    db.raw.run("INSERT INTO note_sentence_jobs (note_id, status, attempts, updated_at) VALUES ('stale-queued', 'queued', 1, datetime('now', '-1 hour'))");
    db.raw.run("INSERT INTO note_sentence_jobs (note_id, status, attempts, updated_at) VALUES ('failed', 'error', 3, datetime('now', '-1 hour'))");
    const got = await getNotesForFreshTopUp(db, 'u1', ['big', 'done-today', 'in-flight', 'stale-queued', 'failed', 'theirs']);
    expect(Object.fromEntries(got.map((r) => [r.id, r.total]))).toEqual({ big: 9, 'done-today': 6, 'stale-queued': 1 });
  });
});

describe('appendNoteSentences', () => {
  it('adds after the set, keeping its rows and touching them all', async () => {
    await addNote('n', 'u1', null, ['我去银行。', '银行在哪儿？']);
    const rows = await appendNoteSentences(db, 'n', [
      { hanzi: '银行几点开门？', pinyin: 'yínháng jǐ diǎn kāimén?', translation: 'When does the bank open?', audioUrl: null, focus: 'core', focusNote: null },
    ]);
    expect(rows.map((r) => [r.id, r.position, r.hanzi])).toEqual([
      ['n-s0', 0, '我去银行。'],
      ['n-s1', 1, '银行在哪儿？'],
      [rows[2].id, 2, '银行几点开门？'],
    ]);
    expect(rows[0].audio_url).toBe('generated/n-0.mp3');
    const stamps = new Set(rows.map((r) => r.updated_at));
    expect(stamps.size).toBe(1);
    expect([...stamps][0]).not.toBe('2026-01-01T00:00:00Z');
  });
});

describe('simple sentences in the listening top-up (getNoteSentenceTexts + listenTopUpPlan)', () => {
  it('a note with enough sentences but fewer than two simple ones gets three simple ones; others as before', async () => {
    const hard = ['你知道附近哪里有银行吗？', '因为下雨，所以我没去银行。', '我每天下班以后都去银行取钱。', '我们公司附近新开的那家银行周末也营业吗？'];
    await addNote('hard', 'u1', '我去银行。', hard); // 5 natural, 1 simple (the card's own)
    await addNote('easy', 'u1', '我去银行。', ['这是银行。', ...hard]); // 6 natural, 2 simple
    await addNote('few', 'u1', null, ['我去银行。', '这是银行。']); // 2 natural, 2 simple
    await addNote('few-hard', 'u1', null, hard.slice(0, 2)); // 2 natural, 0 simple
    const ids = ['hard', 'easy', 'few', 'few-hard'];
    const eligible = await getNotesForSentenceTopUp(db, 'u1', ids, Number.POSITIVE_INFINITY);
    expect(eligible.map((n) => n.id).sort()).toEqual([...ids].sort());
    const texts = await getNoteSentenceTexts(db, ids);
    expect(texts.get('hard')?.word).toBe('银行');
    const plans = Object.fromEntries(ids.map((id) => {
      const t = texts.get(id)!;
      return [id, listenTopUpPlan(listenTopUpCounts(t.rows, t.word))];
    }));
    expect(plans).toEqual({
      hard: { count: 3, want: 'simple' },
      easy: null,
      few: { count: 3 },
      'few-hard': { count: 3, want: 'simple' },
    });
  });
});
