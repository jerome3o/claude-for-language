/**
 * The sentence sync and the sentence-set prefetch against real SQLite with D1's limits (sqlite-d1.ts).
 * Regressions from Dec 2026's weekly health report:
 * - POST /api/sentences/prefetch answered 500 for a learner with 99+ upcoming notes: the web sends up to 120
 *   note ids and they went into ONE `IN (…)` ("too many SQL variables").
 * - GET /api/sentences/changes without a cursor (a fresh device, or one whose cursor an offline "clear this
 *   set" reset) asked for every sentence of a big collection in one answer — now paged by note
 *   (`getNoteSentencesPage`).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import * as q from '../../db/queries';

const D1 = (db: SqliteD1) => db as unknown as D1Database;
let db: SqliteD1;

const id = (i: number) => `note-${String(i).padStart(4, '0')}`;

beforeEach(async () => {
  db = await createSqliteD1();
  db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('stu', 's@x.test', 'Student', 'student')");
  db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('other', 'o@x.test', 'Other', 'student')");
  db.raw.run("INSERT INTO decks (id, user_id, name) VALUES ('d-stu', 'stu', 'Mine'), ('d-other', 'other', 'Theirs')");
});

function notes(n: number, deck = 'd-stu', prefix = ''): string[] {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const noteId = prefix + id(i);
    db.raw.run('INSERT INTO notes (id, deck_id, hanzi, pinyin, english) VALUES (?, ?, ?, ?, ?)', [noteId, deck, `银行${i}`, 'yínháng', `bank ${i}`]);
    ids.push(noteId);
  }
  return ids;
}

function rows(noteId: string, count: number, updatedAt = '2026-10-01T00:00:00.000Z') {
  for (let p = 0; p < count; p++) {
    db.raw.run('INSERT INTO note_sentences (id, note_id, position, hanzi, updated_at) VALUES (?, ?, ?, ?, ?)', [`${noteId}-s${p}`, noteId, p, `我去银行${p}。`, updatedAt]);
  }
}

describe('POST /api/sentences/prefetch: the study queue\'s note ids', () => {
  it('120 ids (past D1\'s 100 bound parameters) are read in chunks, in the caller\'s order', async () => {
    const ids = notes(130);
    const asked = ids.slice(0, 120).reverse();
    const picked = await q.getNotesNeedingSentenceSets(D1(db), 'stu', 100, asked);
    expect(picked).toHaveLength(100);
    expect(picked.map((n) => n.id)).toEqual(asked.slice(0, 100));
  });

  it('notes that already have a set, and other people\'s notes, are skipped', async () => {
    const ids = notes(110);
    const theirs = notes(3, 'd-other', 'x-');
    rows(ids[0], 2);
    const picked = await q.getNotesNeedingSentenceSets(D1(db), 'stu', 200, [...theirs, ...ids]);
    expect(picked.map((n) => n.id)).toEqual(ids.slice(1));
  });
});

describe('GET /api/sentences/changes?limit=: whole notes, page by page', () => {
  it('a full download comes in pages of whole notes, only notes with rows, and stops', async () => {
    const ids = notes(7);
    for (const [i, noteId] of ids.entries()) if (i !== 3) rows(noteId, i + 1);
    notes(2, 'd-other', 'x-').forEach((n) => rows(n, 2));

    const seen: string[] = [];
    let after: string | null = null;
    let pages = 0;
    for (;;) {
      const page = await q.getNoteSentencesPage(D1(db), 'stu', { since: null, after, limit: 2 });
      pages += 1;
      // Every row of a listed note is on its page.
      for (const noteId of page.noteIds) {
        expect(page.sentences.filter((s) => s.note_id === noteId)).toHaveLength(ids.indexOf(noteId) + 1);
      }
      seen.push(...page.noteIds);
      if (!page.next) break;
      after = page.next;
    }
    expect(seen).toEqual(ids.filter((_, i) => i !== 3));
    // 6 notes in pages of 2: the third page is full, so a fourth (empty) one says it is over.
    expect(pages).toBe(4);
  });

  it('a big page (more than 90 notes) reads its rows in chunks', async () => {
    const ids = notes(120);
    ids.forEach((n) => rows(n, 2));
    const page = await q.getNoteSentencesPage(D1(db), 'stu', { since: null, limit: 150 });
    expect(page.noteIds).toHaveLength(120);
    expect(page.sentences).toHaveLength(240);
    expect(page.next).toBeNull();
  });

  it('with a cursor: the notes whose rows or note changed since, a note with no rows left included', async () => {
    const ids = notes(4);
    ids.forEach((n) => rows(n, 2));
    db.raw.run("UPDATE notes SET updated_at = '2026-10-01 00:00:00'");
    const since = '2026-10-15T00:00:00.000Z';
    db.raw.run("UPDATE note_sentences SET updated_at = '2026-10-16T00:00:00.000Z' WHERE note_id = ?", [ids[2]]);
    db.raw.run('DELETE FROM note_sentences WHERE note_id = ?', [ids[0]]);
    db.raw.run("UPDATE notes SET updated_at = '2026-10-17 00:00:00' WHERE id = ?", [ids[0]]);

    const first = await q.getNoteSentencesPage(D1(db), 'stu', { since, limit: 1 });
    expect(first.noteIds).toEqual([ids[0]]);
    expect(first.sentences).toEqual([]);
    expect(first.next).toBe(ids[0]);
    const second = await q.getNoteSentencesPage(D1(db), 'stu', { since, after: first.next, limit: 1 });
    expect(second.noteIds).toEqual([ids[2]]);
    expect(second.sentences.map((s) => s.id)).toEqual([`${ids[2]}-s0`, `${ids[2]}-s1`]);
    const third = await q.getNoteSentencesPage(D1(db), 'stu', { since, after: second.next, limit: 1 });
    expect(third.noteIds).toEqual([]);
    expect(third.next).toBeNull();
  });
});
