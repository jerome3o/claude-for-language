/**
 * "⚡ Study it today" with a big pocket, against real SQLite with D1's 100-bound-parameter limit
 * (sqlite-d1.ts). Regression (Dec 2026, the first weekly health report): an account with ~35+ active
 * bumps (100+ cards) got a 500 from every POST /api/me/bumps — the reply's listActiveBumps read the
 * review spans of all the pocket's cards in ONE `IN (…)` ("too many SQL variables").
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { ensureSourceDeck } from '../content';
import { createNote } from '../../db/queries';
import { addBumps, clearBumps, listActiveBumps } from '../study-bumps';

let db: SqliteD1;

beforeEach(async () => {
  db = await createSqliteD1();
  db.raw.run("INSERT INTO users (id, email, name, role) VALUES ('u1', 'learner@example.com', 'Learner', 'student')");
});

const WORDS = ['苹果', '香蕉', '西瓜', '葡萄', '草莓', '桃子', '梨', '橙子', '柠檬', '芒果'];

async function notes(n: number): Promise<string[]> {
  const { deck } = await ensureSourceDeck(db, 'u1', 'explorer');
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const note = await createNote(db, deck.id, {
      hanzi: `${WORDS[i % WORDS.length]}${i}`,
      pinyin: 'píngguǒ',
      english: `word ${i}`,
      audio_url: '/api/audio/generated/a.mp3',
    });
    ids.push(note.id);
  }
  return ids;
}

describe('a pocket bigger than one D1 statement', () => {
  it('60 whole-note bumps (180 cards): adding, listing, adding again and clearing all work', async () => {
    const ids = await notes(60);
    // Whole-note bumps from the device (planned: true, no card_types) — every card of each note.
    const first = await addBumps(db, 'u1', { items: ids.slice(0, 40).map((note_id, i) => ({ id: `b${i}`, note_id, planned: true, source: 'explorer' })) });
    expect(first.added).toHaveLength(40);
    const second = await addBumps(db, 'u1', { items: ids.slice(40).map((note_id, i) => ({ id: `c${i}`, note_id, planned: true, source: 'explorer' })) });
    expect(second.added).toHaveLength(20);
    expect(second.bumps).toHaveLength(60);
    expect(await listActiveBumps(db, 'u1')).toHaveLength(60);

    // A batch of 50 server-planned bumps (Claude / MCP bump_cards) on notes already in the pocket.
    const again = await addBumps(db, 'u1', { noteIds: ids.slice(0, 50), source: 'mcp' });
    expect(again.added.length + again.already.length).toBe(50);

    // Card-level bumps (the study card's "Practise this word other ways…").
    const cardLevel = await addBumps(db, 'u1', { items: ids.slice(0, 50).map((note_id, i) => ({ id: `d${i}`, note_id, card_types: ['meaning_to_hanzi'] })) });
    expect(cardLevel.bumps).toHaveLength(60);

    expect(await clearBumps(db, 'u1', ids)).toBe(60);
    expect(await listActiveBumps(db, 'u1')).toHaveLength(0);
  });

  it('finishes 100+ reviewed bumps in one listing', async () => {
    const ids = await notes(110);
    const at = '2026-12-01T00:00:00.000Z';
    await addBumps(db, 'u1', { items: ids.slice(0, 50).map((note_id, i) => ({ id: `b${i}`, note_id, planned: true, created_at: at })) });
    await addBumps(db, 'u1', { items: ids.slice(50, 100).map((note_id, i) => ({ id: `c${i}`, note_id, planned: true, created_at: at })) });
    await addBumps(db, 'u1', { items: ids.slice(100).map((note_id, i) => ({ id: `d${i}`, note_id, planned: true, created_at: at })) });
    // Every card reviewed after the bump and scheduled for much later: every bump is done.
    db.raw.run(`UPDATE cards SET queue = 2, next_review_at = '2099-01-01T00:00:00Z'`);
    db.raw.run(
      `INSERT INTO review_events (id, card_id, user_id, rating, reviewed_at)
       SELECT 'e-' || id, id, 'u1', 2, '2026-12-02T00:00:00Z' FROM cards`
    );
    expect(await listActiveBumps(db, 'u1')).toHaveLength(0);
    expect(db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM study_bumps WHERE done_at IS NOT NULL')[0].n).toBe(110);
  });
});
