-- 🎲 A history per game (docs/VIDEO_CALLS.md "🕘 Game history"): one row per time a student played a menu game —
-- in a call or in person — with its stars, and a "✓ Got it" mark on each game-feedback item.
--   game_plays     written by recordGameBest (services/calls/game-bests.ts) as the session's results change, for the same
--                  people who keep a best (never the relationship's tutor; in person, only the host).
--     source       'call' | 'in_person'; source_id = the call id / the in-person game id.
--     partner_name the other player's first name as the game knew it (the tutor in a call, the guest's typed name).
--     stars / pct  the session's best play after the English penalty (NULL: not scored / from before this table).
--     english_lost stars the 🇨🇳 Chinese-only check cost in the session.
--   call_game_feedback.resolved_at  epoch ms when he tapped "✓ Got it" (NULL = still to go over).
-- No foreign keys, like the other call tables (account deletion removes the rows).
CREATE TABLE IF NOT EXISTS game_plays (
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  partner_name TEXT,
  stars INTEGER,
  pct INTEGER,
  english_lost INTEGER NOT NULL DEFAULT 0,
  played_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, session_id)
);
CREATE INDEX IF NOT EXISTS idx_game_plays_user ON game_plays (user_id, played_at DESC);

ALTER TABLE call_game_feedback ADD COLUMN resolved_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_call_game_feedback_user ON call_game_feedback (user_id, created_at);

-- The plays from before this table: in-person games (they kept their best stars) …
INSERT OR IGNORE INTO game_plays (user_id, session_id, activity_id, kind, title, source, source_id, partner_name, stars, pct, english_lost, played_at, updated_at)
SELECT g.host_id, g.session_id, g.activity_id, g.kind, COALESCE(json_extract(g.summary_json, '$.title'), ''), 'in_person', g.id,
       NULLIF(g.guest_name, ''), g.best_stars, NULL, COALESCE(json_extract(g.summary_json, '$.english.stars_lost'), 0),
       COALESCE(g.started_at, g.created_at), COALESCE(g.ended_at, g.created_at)
  FROM in_person_games g
 WHERE g.session_id IS NOT NULL AND g.best_stars IS NOT NULL;

-- … and call games that kept a best (stars unknown: shown as "—"): the student of the call's relationship, or the
-- one who started it in a solo call.
INSERT OR IGNORE INTO game_plays (user_id, session_id, activity_id, kind, title, source, source_id, partner_name, stars, pct, english_lost, played_at, updated_at)
SELECT u, id, activity_id, kind, title, 'call', call_id, NULL, NULL, NULL, 0, started_at, updated_at FROM (
  SELECT ca.id, ca.activity_id, ca.kind, ca.title, ca.call_id, ca.started_at, ca.updated_at,
         CASE WHEN tr.id IS NULL THEN ca.started_by WHEN tr.requester_role = 'tutor' THEN tr.recipient_id ELSE tr.requester_id END AS u
    FROM call_activities ca LEFT JOIN tutor_relationships tr ON tr.id = ca.relationship_id
   WHERE ca.kind NOT IN ('review', 'roleplay')
) x
WHERE u IS NOT NULL AND EXISTS (SELECT 1 FROM call_game_bests b WHERE b.user_id = x.u AND b.activity_id = x.activity_id);
