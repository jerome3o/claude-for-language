-- Checking a transcript's timing (docs/PODCASTS.md / docs/WATCH.md "Checking the timing"): an admin
-- job that re-transcribes a sample of a podcast episode's segments / a Watch video's lines at the
-- times the transcript gives and reports how alike the text is, where the words are actually
-- heard (offset) and whether that drifts over the episode. One row per run; the result is kept.
CREATE TABLE IF NOT EXISTS transcript_timing_checks (
  id TEXT PRIMARY KEY,
  -- 'podcast' (podcast_episodes.id) | 'video' (watch_videos.id)
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  samples INTEGER NOT NULL,
  -- queued | running | done | failed
  status TEXT NOT NULL DEFAULT 'queued',
  progress TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  -- JSON: { provider, file?, picked, samples: TimingSample[], summary? } — the checkpoint too.
  result_json TEXT,
  error TEXT,
  requested_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_transcript_timing_checks_target ON transcript_timing_checks (kind, target_id, created_at);
