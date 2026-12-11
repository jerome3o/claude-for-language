import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './sqlite-d1';
import { findActivity, type ActivitySession, type ActivitySpec } from '@shared/call-activities';
import { IN_PERSON_GUEST, IN_PERSON_HOST, sessionForRecord } from '@shared/in-person';
import { partnerFirstName, recordGameBest } from '../calls/game-bests';
import { d1TimeMs, loadGameHistory, resolveGameFeedback } from '../calls/game-history';
import { pickGameRound, recordGameRound } from '../calls/game-feedback';
import type { Env } from '../../types';

let db: SqliteD1;
beforeEach(async () => {
  db = await createSqliteD1();
});

const spec = findActivity('bill-dinner') as ActivitySpec;
const session = (extra: Partial<ActivitySession> = {}): ActivitySession =>
  ({
    session_id: 's1',
    spec,
    roles: { a: 'student', b: 'tutor' },
    names: { student: 'Jerome Example', tutor: 'Li Wei' },
    host: 'tutor',
    phase: 'reveal',
    round: 0,
    results: [{ round: 0, correct: true, items_right: 3, items_total: 4 }],
    english: [],
    chinese_only: true,
    started_at: 1_000,
    updated_at: 2_000,
    ...extra,
  }) as unknown as ActivitySession;

describe('🕘 game history: plays', () => {
  it('a call play is kept for the student (never the tutor) with its stars and the partner’s first name; updated as results change', async () => {
    await recordGameBest(db, session(), 'tutor', 5_000, { source: 'call', sourceId: 'call-1' });
    expect(db.rows('SELECT user_id, session_id, activity_id, source, source_id, partner_name, stars, english_lost, played_at FROM game_plays')).toEqual([
      { user_id: 'student', session_id: 's1', activity_id: 'bill-dinner', source: 'call', source_id: 'call-1', partner_name: 'Li', stars: 2, english_lost: 0, played_at: 1_000 },
    ]);
    // English in the round costs a star; the play follows.
    await recordGameBest(db, session({ english: [{ id: 'en1', round: 0, by: 'student', text: 'how much', words: 2, at: 1 }] }), 'tutor', 6_000, { source: 'call', sourceId: 'call-1' });
    expect(db.rows('SELECT stars, english_lost FROM game_plays')).toEqual([{ stars: 1, english_lost: 1 }]);
    // Without `where` (older callers) no play is written.
    await recordGameBest(db, session({ session_id: 's2' }), 'tutor');
    expect(db.rows('SELECT COUNT(*) AS n FROM game_plays')).toEqual([{ n: 1 }]);
  });

  it('in person: the host’s play with the guest’s typed name', async () => {
    const s = session({ roles: { a: IN_PERSON_HOST, b: IN_PERSON_GUEST }, names: { [IN_PERSON_HOST]: 'Jerome', [IN_PERSON_GUEST]: 'Ana María' } });
    await recordGameBest(db, sessionForRecord(s, 'host-user'), IN_PERSON_GUEST, 5_000, { source: 'in_person', sourceId: 'g1' });
    expect(db.rows('SELECT user_id, source, source_id, partner_name FROM game_plays')).toEqual([{ user_id: 'host-user', source: 'in_person', source_id: 'g1', partner_name: 'Ana' }]);
  });

  it('partner names', () => {
    expect(partnerFirstName(session(), 'student')).toBe('Li');
    expect(partnerFirstName(session(), 'tutor')).toBe('Jerome');
    expect(partnerFirstName(session({ roles: { a: 'student', b: 'student' } }), 'student')).toBeNull();
    expect(partnerFirstName(session({ names: {} }), 'student')).toBeNull();
    expect(partnerFirstName(session(), 'nobody')).toBeNull();
  });
});

describe('🕘 game history: the read and Got it', () => {
  const env = () => ({ DB: db, E2E_TEST_MODE: 'true', CALL_QUEUE: { send: async () => undefined } }) as unknown as Env;
  const sendRound = async (userId: string, sessionId: string, heard: string, english: string[] = []) => {
    const r = pickGameRound({ session_id: sessionId, activity_id: 'bill-dinner', activity_title: 'Fight to pay the bill', round: 0, heard, english });
    if (!('round' in r)) throw new Error('bad');
    await recordGameRound(env(), { id: 'call-1', lesson_id: null }, userId, r.round);
  };

  it('his plays, his items (with a play made for a session that has none), his bests — nobody else’s', async () => {
    await recordGameBest(db, session(), 'tutor', 5_000, { source: 'call', sourceId: 'call-1' });
    await sendRound('student', 's1', '我们乱去吃饭', ['how much']);
    await sendRound('student', 'old', '这个太贵了吧');
    await sendRound('someone-else', 'x', '你好吧');
    const h = await loadGameHistory(db, 'student');
    expect(h.plays.map((p) => [p.session_id, p.source, p.stars])).toEqual([['s1', 'call', 2], ['old', 'call', null]]);
    expect(h.plays[1].played_at).toBeGreaterThan(0);
    expect(h.feedback.map((i) => [i.session_id, i.kind, i.resolved]).sort()).toEqual([['old', 'speech', false], ['s1', 'english', false], ['s1', 'speech', false]]);
    expect(h.bests.map((b) => b.activity_id)).toEqual(['bill-dinner']);
  });

  it('Got it marks his own item, undo clears it, another person’s item is refused, a re-sent item is to go over again', async () => {
    await sendRound('student', 's1', '我们乱去吃饭');
    await sendRound('other', 's9', '我们乱去吃饭');
    const [mine] = db.rows<{ id: string }>("SELECT id FROM call_game_feedback WHERE user_id = 'student'");
    const [theirs] = db.rows<{ id: string }>("SELECT id FROM call_game_feedback WHERE user_id = 'other'");
    expect(await resolveGameFeedback(db, 'student', mine.id, true, 123)).toBe(true);
    expect(await resolveGameFeedback(db, 'student', mine.id, true, 456)).toBe(true);
    expect(db.rows('SELECT resolved_at FROM call_game_feedback WHERE id = ?', [mine.id])).toEqual([{ resolved_at: 123 }]);
    expect((await loadGameHistory(db, 'student')).feedback[0].resolved).toBe(true);
    expect(await resolveGameFeedback(db, 'student', theirs.id, true)).toBe(false);
    expect(await resolveGameFeedback(db, 'student', 'nope', true)).toBe(false);
    expect(await resolveGameFeedback(db, 'student', mine.id, false)).toBe(true);
    expect(db.rows('SELECT resolved_at FROM call_game_feedback WHERE id = ?', [mine.id])).toEqual([{ resolved_at: null }]);
    await resolveGameFeedback(db, 'student', mine.id, true);
    await sendRound('student', 's1', '我们乱去吃饭吧');
    expect(db.rows('SELECT resolved_at FROM call_game_feedback WHERE id = ?', [mine.id])).toEqual([{ resolved_at: null }]);
  });

  it('D1 times', () => {
    expect(d1TimeMs('2026-12-11 10:00:00')).toBe(Date.UTC(2026, 11, 11, 10));
    expect(d1TimeMs('nonsense')).toBe(0);
  });
});

describe('🕘 migration 0190: the plays from before', () => {
  it('backfills in-person games with their stars and call games that kept a best (stars unknown)', async () => {
    const { applyMigrationsFrom } = await import('./sqlite-d1');
    const old = await createSqliteD1({ stopBefore: '0190_game_history.sql' });
    old.raw.run('PRAGMA foreign_keys = OFF');
    old.raw.run("INSERT INTO tutor_relationships (id, requester_id, recipient_id, requester_role, status) VALUES ('rel', 'tutor', 'student', 'tutor', 'active')");
    old.raw.run(`INSERT INTO call_activities (id, call_id, lesson_id, relationship_id, activity_id, kind, title, started_by, started_at, updated_at, summary_json) VALUES
      ('sa', 'call-1', NULL, 'rel', 'bill-dinner', 'bill', 'Fight to pay', 'tutor', 100, 200, '{}'),
      ('sb', 'call-1', NULL, 'rel', 'roleplay-restaurant', 'roleplay', 'Role-play', 'tutor', 100, 200, '{}'),
      ('sc', 'call-2', NULL, NULL, 'haggle-night-market', 'haggle', 'Haggle', 'solo', 300, 400, '{}'),
      ('sd', 'call-3', NULL, NULL, 'quiz-x', 'quiz', 'Prepared', 'solo', 300, 400, '{}')`);
    old.raw.run(`INSERT INTO call_game_bests (user_id, activity_id, kind, best_stars, best_pct, plays, last_session_id, last_played_at) VALUES
      ('student', 'bill-dinner', 'bill', 2, 70, 1, 'sa', 200), ('solo', 'haggle-night-market', 'haggle', 1, 33, 1, 'sc', 400)`);
    old.raw.run(`INSERT INTO in_person_games (id, host_id, activity_id, kind, token_hash, guest_name, status, record, created_at, started_at, ended_at, expires_at, session_id, summary_json, best_stars) VALUES
      ('g1', 'host', 'bill-dinner', 'bill', 'h1', 'Ana', 'ended', 1, 10, 20, 30, 99, 'sg', '{"title":"Fight to pay","english":{"stars_lost":1}}', 2),
      ('g2', 'host', 'bill-dinner', 'bill', 'h2', NULL, 'waiting', 1, 10, NULL, NULL, 99, NULL, NULL, NULL)`);
    applyMigrationsFrom(old, '0190_game_history.sql');
    expect(old.rows('SELECT user_id, session_id, source, source_id, partner_name, stars, english_lost, played_at, title FROM game_plays ORDER BY session_id')).toEqual([
      { user_id: 'student', session_id: 'sa', source: 'call', source_id: 'call-1', partner_name: null, stars: null, english_lost: 0, played_at: 100, title: 'Fight to pay' },
      { user_id: 'solo', session_id: 'sc', source: 'call', source_id: 'call-2', partner_name: null, stars: null, english_lost: 0, played_at: 300, title: 'Haggle' },
      { user_id: 'host', session_id: 'sg', source: 'in_person', source_id: 'g1', partner_name: 'Ana', stars: 2, english_lost: 1, played_at: 20, title: 'Fight to pay' },
    ]);
  });
});
