/**
 * 🎲 The student's best per in-call game (`call_game_bests`, migration 0178; docs/VIDEO_CALLS.md
 * "The games menu & stars"). The CallRoom calls `recordGameBest` whenever a session's results change;
 * the picker reads them with `listGameBests` (GET /api/calls/:id/game-bests).
 */

import { englishStarsLost, menuGames, sessionBest, type ActivitySession, type GameBest, type GamePlaySource } from '@shared/call-activities';

let menuIds: Set<string> | null = null;
/** Only the menu's games keep a best (not a prepared one-off, not Review together). */
export function isMenuGame(activityId: string): boolean {
  menuIds ??= new Set(menuGames().map((g) => g.id));
  return menuIds.has(activityId);
}

/**
 * Who a session's best belongs to: every role holder but the tutor (a solo call: the one person).
 * Two people without a tutor both keep it.
 */
export function gameStudents(session: Pick<ActivitySession, 'roles'>, tutorId: string | null): string[] {
  return [...new Set([session.roles.a, session.roles.b])].filter((id) => id && id !== tutorId);
}

/** Where a session was played — its 🕘 history row (`game_plays`). */
export interface GamePlayWhere {
  source: GamePlaySource;
  /** The call id / the in-person game id. */
  sourceId: string;
}

/** The other player's first name as the session knows it (null: a solo session / no name). */
export function partnerFirstName(session: Pick<ActivitySession, 'roles' | 'names'>, userId: string): string | null {
  const other = session.roles.a === userId ? session.roles.b : session.roles.b === userId ? session.roles.a : null;
  if (!other || other === userId) return null;
  const name = (session.names?.[other] ?? '').trim().split(/\s+/)[0] ?? '';
  return name ? Array.from(name).slice(0, 30).join('') : null;
}

/**
 * Keep the session's best play for each student (idempotent: a session counts once in `plays`) and, given `where`, its
 * 🕘 history row (`game_plays`, one per student and session, replaced as the results change). Returns whether anything
 * was written.
 */
export async function recordGameBest(db: D1Database, session: ActivitySession, tutorId: string | null, now = Date.now(), where?: GamePlayWhere): Promise<boolean> {
  if (!isMenuGame(session.spec.id)) return false;
  const best = sessionBest(session);
  if (!best) return false;
  const users = gameStudents(session, tutorId);
  if (users.length === 0) return false;
  const sql = `INSERT INTO call_game_bests (user_id, activity_id, kind, best_stars, best_pct, plays, last_session_id, last_played_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(user_id, activity_id) DO UPDATE SET
       kind = excluded.kind,
       best_stars = MAX(call_game_bests.best_stars, excluded.best_stars),
       best_pct = MAX(call_game_bests.best_pct, excluded.best_pct),
       plays = call_game_bests.plays + (CASE WHEN call_game_bests.last_session_id IS excluded.last_session_id THEN 0 ELSE 1 END),
       last_session_id = excluded.last_session_id,
       last_played_at = excluded.last_played_at`;
  const stmts = users.map((u) => db.prepare(sql).bind(u, session.spec.id, session.spec.kind, best.stars, best.pct, session.session_id, now));
  if (where) {
    const lost = englishStarsLost(session);
    const playSql = `INSERT INTO game_plays (user_id, session_id, activity_id, kind, title, source, source_id, partner_name, stars, pct, english_lost, played_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, session_id) DO UPDATE SET stars = excluded.stars, pct = excluded.pct, english_lost = excluded.english_lost,
         partner_name = COALESCE(excluded.partner_name, game_plays.partner_name), updated_at = excluded.updated_at`;
    for (const u of users) {
      stmts.push(db.prepare(playSql).bind(u, session.session_id, session.spec.id, session.spec.kind, session.spec.title, where.source, where.sourceId, partnerFirstName(session, u), best.stars, best.pct, lost, session.started_at || now, now));
    }
  }
  await db.batch(stmts);
  return true;
}

/** One student's bests, keyed by game id. */
export async function listGameBests(db: D1Database, userId: string): Promise<GameBest[]> {
  const rows = await db
    .prepare('SELECT activity_id, best_stars, best_pct, plays, last_played_at FROM call_game_bests WHERE user_id = ? ORDER BY last_played_at DESC LIMIT 500')
    .bind(userId)
    .all<GameBest>();
  return rows.results ?? [];
}

/**
 * Whose bests the picker of this call shows: the student of the call's relationship (to him and to his
 * tutor); a solo call (no relationship): the caller's own.
 */
export async function callStudentId(db: D1Database, call: { relationship_id: string | null }, me: string): Promise<string> {
  if (!call.relationship_id) return me;
  const rel = await db
    .prepare('SELECT requester_id, recipient_id, requester_role FROM tutor_relationships WHERE id = ?')
    .bind(call.relationship_id)
    .first<{ requester_id: string; recipient_id: string; requester_role: string }>();
  if (!rel) return me;
  const student = rel.requester_role === 'tutor' ? rel.recipient_id : rel.requester_id;
  // Only someone in the relationship gets its student's bests (requireCall already checked membership).
  return student === me || rel.requester_id === me || rel.recipient_id === me ? student : me;
}
