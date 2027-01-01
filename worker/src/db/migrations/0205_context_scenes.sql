-- 💬 Context mode on listening cards (an experiment; docs/STUDY_SESSION.md "Context mode"): one short conversation per
-- note in which its word is said, written ahead by services/context-scenes.ts. The picture is a lesson picture
-- (lesson_images, by prompt hash). `word` = the note's hanzi the scene was written for.
CREATE TABLE IF NOT EXISTS context_scenes (
  note_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  word TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  scene TEXT,
  image_prompt TEXT,
  image_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_context_scenes_user ON context_scenes(user_id, updated_at);

-- Whose cards get scenes, and until when (the trial costs about 5 to 10 cents a card, so nobody else's are written).
CREATE TABLE IF NOT EXISTS context_mode_trials (
  user_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ends_at TEXT NOT NULL
);
INSERT OR IGNORE INTO context_mode_trials (user_id, ends_at)
  SELECT id, datetime('now', '+6 days') FROM users WHERE is_admin = 1;
