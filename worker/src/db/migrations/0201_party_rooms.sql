-- 🎉 Party games with family (docs/PARTY_GAMES.md): one row per room. The learner (host, signed in) makes it; up to
-- seven guests join on a public page with the link's secret token. The game itself — names, commands, guesses, votes,
-- what he said — lives only in the room's Durable Object (PartyRoom) and is deleted when the room closes: NOTHING a
-- guest typed is ever in D1.
--   token_hash  SHA-256 (hex) of the link's 256-bit token — the token itself is never stored.
--   expires_at  epoch ms (6 h after it was made); ended_at = he closed it (or it expired).
CREATE TABLE IF NOT EXISTS party_rooms (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ended_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_party_rooms_host ON party_rooms (host_id, created_at DESC);
