-- 🎲 In-call games: the STUDENT's best per game (docs/VIDEO_CALLS.md "The games menu & stars").
-- One row per (student, game), upserted by the CallRoom when a scored round ends
-- (worker/src/services/calls/game-bests.ts): best stars (0–3), best % right, how many
-- sessions he played it in (a new session id bumps `plays`), and when. The picker reads them
-- (GET /api/calls/:id/game-bests) for the call's student — him, or his tutor.
-- No foreign keys, like the other call tables (account deletion removes them).
CREATE TABLE IF NOT EXISTS call_game_bests (
  user_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  best_stars INTEGER NOT NULL DEFAULT 0,
  best_pct INTEGER NOT NULL DEFAULT 0,
  plays INTEGER NOT NULL DEFAULT 0,
  last_session_id TEXT,
  last_played_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, activity_id)
);
