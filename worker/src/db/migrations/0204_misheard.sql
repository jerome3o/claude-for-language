-- 👂 Things you misheard (docs/TONES.md "Things you misheard"): a sentence that was said and the one the learner heard
-- instead, and his answers to "which one is it?". Uploaded by the devices (POST /api/me/misheard): a pair is upserted by
-- (user, id), the newest updated_at wins, a removed one stays with deleted = 1 so every device drops it; answers are
-- append-only. Times are ms since the epoch (device clock). No foreign keys; account deletion removes the rows
-- (services/admin/delete-user.ts).
CREATE TABLE IF NOT EXISTS misheard_pairs (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  said TEXT NOT NULL,
  said_pinyin TEXT NOT NULL,
  said_english TEXT,
  heard TEXT NOT NULL,
  heard_pinyin TEXT NOT NULL,
  heard_english TEXT,
  note_id TEXT,
  sentence_id TEXT,
  voice TEXT,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS misheard_answers (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  pair_id TEXT NOT NULL,
  answered_at INTEGER NOT NULL,
  played TEXT NOT NULL,
  picked TEXT NOT NULL,
  replays INTEGER NOT NULL DEFAULT 0,
  place TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_misheard_answers_time ON misheard_answers(user_id, answered_at);
