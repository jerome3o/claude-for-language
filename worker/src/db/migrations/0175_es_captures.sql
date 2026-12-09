-- 「我没说出口的话」What I couldn't say — the Spanish app (docs/SPANISH_APP.md "What I couldn't say").
-- One row per thing she noted (in her own words, usually Chinese) that she wanted to say and couldn't.
-- The es-jobs queue turns it into a natural Castilian Spanish sentence + a short Chinese explanation and a
-- Spanish note (content service) in her "我没说出口的话" deck, whose speaking card is bumped (study_bumps).
-- HER OWN WORDS: read and written only by her account's /api/es/captures routes; deleted with the account.
CREATE TABLE IF NOT EXISTS es_captures (
  -- The device's id (offline outbox): uploading the same capture twice is a no-op.
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- What she wanted to say, as she typed / said it.
  text TEXT NOT NULL,
  -- typed | spoken (said in Chinese, transcribed)
  source TEXT NOT NULL DEFAULT 'typed',
  -- When she noted it (ISO, the device's clock, never in the future).
  captured_at TEXT NOT NULL,
  -- pending (Claude is writing it) | ready | failed (the app offers 重试)
  status TEXT NOT NULL DEFAULT 'pending',
  -- Claude's answer: the Spanish sentence, the Chinese prompt of its speaking card, the short Chinese explanation.
  spanish TEXT,
  meaning TEXT,
  explanation TEXT,
  -- The Spanish note made from it (NULL until ready, or when she deleted the card).
  note_id TEXT REFERENCES notes(id) ON DELETE SET NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  -- A job run holds the row while it works (a duplicate message never makes a second note); released when the run
  -- ends, expires after 10 minutes (a run whose isolate died).
  claimed_at TEXT,
  error TEXT,
  -- ✓ 用上了: when she said she used it in a real conversation (ISO; NULL = not yet).
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_es_captures_user ON es_captures(user_id, captured_at);
-- Deleting a note (ON DELETE SET NULL) and account deletion look captures up by note.
CREATE INDEX IF NOT EXISTS idx_es_captures_note ON es_captures(note_id);
