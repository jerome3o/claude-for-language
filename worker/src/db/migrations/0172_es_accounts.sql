-- The Spanish app (docs/SPANISH_APP.md "Accounts"): an account is (e-mail, app).
--
-- users.app: 'zh' = the Chinese app (web, Lab, MCP) — every existing row; 'es' = the Spanish app.
-- The same Google account signing in to the Spanish app gets a SEPARATE 'es' row.
--
-- Why es accounts keep their address in users.app_email (and users.email NULL) instead of a
-- UNIQUE (email, app) index: users.email carries a UNIQUE *column constraint* from 0001, an
-- automatic index SQLite cannot drop without rebuilding the users table — and on D1 dropping
-- users fires every `REFERENCES users(id) ON DELETE CASCADE` (deferring foreign keys does not
-- stop cascades), which would delete the decks, notes and reviews of every account. So the zh
-- row and its column stay exactly as they are; an es row has email NULL (which UNIQUE allows
-- any number of times, and which no existing `WHERE email = ?` lookup can ever match) and its
-- sign-in address in app_email, unique per app.
ALTER TABLE users ADD COLUMN app TEXT NOT NULL DEFAULT 'zh';
ALTER TABLE users ADD COLUMN app_email TEXT;
-- What the account studies and in which language it is explained (GET /api/es/me):
-- es accounts 'es' / 'zh'; NULL on zh rows (= the Chinese app's own 'zh' / 'en').
ALTER TABLE users ADD COLUMN study_lang TEXT;
ALTER TABLE users ADD COLUMN support_lang TEXT;
-- The es-ES voice this account's cards are read in (shared/es/voices.ts; NULL = the default).
ALTER TABLE users ADD COLUMN es_voice TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_app_email ON users(app_email, app) WHERE app_email IS NOT NULL;
-- The rows of the other apps (few): the "skip es accounts" clauses of background jobs.
CREATE INDEX IF NOT EXISTS idx_users_app_other ON users(app) WHERE app != 'zh';

-- One Google account = one row PER APP. The old index (0003) was UNIQUE (google_id); it is a
-- named index, so it can be replaced in place. Both statements run in the migration's one
-- transaction, so uniqueness is never off for a committed moment.
DROP INDEX IF EXISTS idx_users_google_id;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id_app ON users(google_id, app);

-- An invite admits an account of ONE app (existing invites: the Chinese app).
ALTER TABLE invites ADD COLUMN app TEXT NOT NULL DEFAULT 'zh';

-- Uninvited sign-in attempts are per (e-mail, app). access_requests had UNIQUE (email) as a
-- column constraint too; nothing references this table, so it is rebuilt (same columns + app).
CREATE TABLE access_requests_new (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  app TEXT NOT NULL DEFAULT 'zh',
  name TEXT,
  picture_url TEXT,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  attempts INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'dismissed')),
  UNIQUE (email, app)
);

INSERT INTO access_requests_new (id, email, app, name, picture_url, first_seen_at, last_seen_at, attempts, status)
  SELECT id, email, 'zh', name, picture_url, first_seen_at, last_seen_at, attempts, status FROM access_requests;

DROP TABLE access_requests;

ALTER TABLE access_requests_new RENAME TO access_requests;

CREATE INDEX IF NOT EXISTS idx_access_requests_status ON access_requests(status);
