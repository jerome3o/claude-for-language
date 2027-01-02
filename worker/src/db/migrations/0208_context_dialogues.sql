-- 💬 Context mode (docs/STUDY_SESSION.md "Context mode"): up to three conversations per note, a different one each day the
-- card comes up. Replaces context_scenes (one per note), whose rows are copied; that table is no longer read or written.
-- `id` = the note's id for its first conversation, `<note id>~2`, `<note id>~3` for the others (shared/context-scene sceneId).
CREATE TABLE IF NOT EXISTS context_dialogues (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 1,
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
CREATE INDEX IF NOT EXISTS idx_context_dialogues_user ON context_dialogues(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_context_dialogues_note ON context_dialogues(note_id);

INSERT OR IGNORE INTO context_dialogues (id, note_id, n, user_id, word, status, scene, image_prompt, image_hash, attempts, error, created_at, updated_at)
  SELECT note_id, note_id, 1, user_id, word, status, scene, image_prompt, image_hash, attempts, error, created_at, updated_at FROM context_scenes;
