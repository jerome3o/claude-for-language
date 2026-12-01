-- Rewrite card explanations (notes.fun_facts, shown as "Explanation") in plain reference style
-- (services/explanation-rewrite.ts, POST /api/me/notes/rewrite-explanations, MCP
-- rewrite_card_explanations). One row per run over the caller's OWN notes, run on
-- card-check-queue ({ kind: 'explanations', jobId }) in batches; `done` is the cursor into
-- `note_ids`, saved after every batch, so a redelivery resumes where it stopped.
CREATE TABLE IF NOT EXISTS explanation_rewrite_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  -- queued | running | done | failed
  status TEXT NOT NULL DEFAULT 'queued',
  -- JSON string[]: the notes picked when the job started, in the order they are worked through.
  note_ids TEXT NOT NULL DEFAULT '[]',
  -- 1 = note_ids were given by the caller: rewritten even when the style check doesn't flag them.
  forced INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  changed INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_explanation_rewrite_jobs_user ON explanation_rewrite_jobs(user_id, created_at);
