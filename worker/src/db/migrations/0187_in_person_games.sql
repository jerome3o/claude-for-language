-- 🤝 In-person games (docs/IN_PERSON_GAMES.md): a game of the in-call games menu played on two phones
-- side by side, no video call. The learner (host) makes one; the other person opens a public guest page
-- with the link's secret token. One row per game.
--   token_hash   SHA-256 (hex) of the guest link's 256-bit token — the token itself is never stored.
--   guest_name   what the guest typed (optional, ≤ 30 characters).
--   status       waiting (made) → playing (the guest pressed Ready) → ended (the host ended it / it expired).
--   expires_at   epoch ms; the link stops working after it (4 h after it was made) or once the game ended.
--   record       1 = the host's phone records the audio (the guest is told before Ready).
--   summary_json the session's ActivitySummary (shared/call-activities), written as rounds are scored.
--   best_stars   the session's best play (0–3), NULL while nothing is scored.
--   audio_*      the recording: R2 `in-person-audio/<user>/<game>.<ext>`, private to the host
--                (GET /api/in-person-audio/:id, his media token or session).
-- No foreign keys, like the other call tables (account deletion removes the rows and the audio).
CREATE TABLE IF NOT EXISTS in_person_games (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  guest_name TEXT,
  status TEXT NOT NULL DEFAULT 'waiting',
  record INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  ended_at INTEGER,
  expires_at INTEGER NOT NULL,
  session_id TEXT,
  summary_json TEXT,
  best_stars INTEGER,
  audio_key TEXT,
  audio_mime TEXT,
  audio_bytes INTEGER,
  audio_ms INTEGER
);

CREATE INDEX IF NOT EXISTS idx_in_person_games_host ON in_person_games (host_id, created_at DESC);
