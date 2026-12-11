-- Putting the clause commas back (docs/AUDIO.md "Putting the commas back"): an admin job that finds stored
-- example sentences (card sentences = notes.sentence_clue, sentence sets = note_sentences) that run two clauses
-- together with no comma (没有咖啡了他只好喝茶), asks Claude where the comma goes (characters checked identical in
-- code), writes the fixed text through the content service and queues a new clip.
--
-- sentence_comma_runs: one row per run (dry run or real). Progress lives here so a run resumes where it stopped.
--   scope_user_id  the account whose sentences are looked at; NULL = every account.
--   dry_run        1 = count + a sample of before / after pairs, nothing written.
--   max_items      the cap: sentences worked on (real run) / sent to Claude for the sample (dry run).
--   phase          clue (notes.sentence_clue) → sentence (note_sentences set rows) → done.
--   cursor         the last id looked at in the current phase (rows are walked in id order).
--   counts         JSON counters (scanned, candidates, fixed, unchanged, rejected, …).
--   sample         JSON list of { kind, id, before, after, outcome, reason? } (≤ 50 from Claude + ≤ 10 twins).
CREATE TABLE IF NOT EXISTS sentence_comma_runs (
  id TEXT PRIMARY KEY,
  started_by TEXT NOT NULL,
  scope_user_id TEXT,
  dry_run INTEGER NOT NULL DEFAULT 1,
  max_items INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  phase TEXT NOT NULL DEFAULT 'clue',
  cursor TEXT NOT NULL DEFAULT '',
  counts TEXT NOT NULL DEFAULT '{}',
  sample TEXT NOT NULL DEFAULT '[]',
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_sentence_comma_runs_created ON sentence_comma_runs(created_at);

-- sentence_comma_checks: a sentence a REAL run has already decided on, so the next run doesn't pay for it again
-- (idempotent). One row per (kind, target): kind 'clue' → target_id = the note id; 'sentence' → the
-- note_sentences id. text_hash = a hash of the text the decision was about (a sentence edited since is looked at
-- again); no sentence text is copied here. outcome: fixed | unchanged | rejected.
CREATE TABLE IF NOT EXISTS sentence_comma_checks (
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  note_id TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  outcome TEXT NOT NULL,
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (kind, target_id)
);

CREATE INDEX IF NOT EXISTS idx_sentence_comma_checks_note ON sentence_comma_checks(note_id);
