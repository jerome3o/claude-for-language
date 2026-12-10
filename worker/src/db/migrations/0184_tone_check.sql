-- "Tone check" (shared/pronunciation/toneCheck.ts; docs/STUDY_SESSION.md "Tone check"): a spoken answer in study is
-- also scored by Azure Pronunciation Assessment while he waits (POST /api/pronunciation/assess), so a wrong tone the
-- transcriber "autocorrected" is still marked wrong.

-- Settings → Study → "Tone check": fussy | normal | off; NULL = fussy (the default).
ALTER TABLE users ADD COLUMN tone_check TEXT;

-- One live assessment of one take (services/pronunciation/live-assess.ts). Counts against the SAME Azure free-tier
-- guards as the background "Needs your ear" check (requests a minute, audio a month: services/pronunciation/
-- budget.ts sums both tables). When the take is later uploaded with its review, the background check finds the
-- result here by the take's SHA-256 + reference and reuses it instead of paying twice (services/recording-checks.ts).
CREATE TABLE IF NOT EXISTS pronunciation_assessments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  -- hex SHA-256 of the take's bytes as sent (the same bytes the review upload stores in R2)
  audio_sha256 TEXT NOT NULL,
  reference TEXT NOT NULL,
  -- scoring (the call in flight) | done | failed
  status TEXT NOT NULL DEFAULT 'scoring',
  -- Azure's RecognitionStatus (Success, NoMatch, …)
  recognition TEXT,
  score REAL,
  fluency REAL,
  completeness REAL,
  -- shared/recordings/queue.ts CharScore[] (JSON)
  char_scores TEXT,
  -- audio sent to Azure (the monthly budget) and when (the per-minute guard); NULL scored_at = nothing sent
  audio_ms INTEGER,
  scored_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_pronunciation_assessments_take ON pronunciation_assessments(user_id, audio_sha256);
CREATE INDEX IF NOT EXISTS idx_pronunciation_assessments_scored ON pronunciation_assessments(scored_at);
