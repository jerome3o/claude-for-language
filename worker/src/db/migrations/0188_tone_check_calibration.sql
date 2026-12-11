-- Tone check calibration (docs/STUDY_SESSION.md "Tone check" → "Calibration"; services/pronunciation/calibration.ts).
-- Azure scores no tones for zh-CN, so Fussy's tone lines are set from how NATIVE-LIKE audio scores: an admin job
-- scores a sample of our own MiniMax clips through the same Azure path as a live take, and `tone_check_stats`
-- compares those scores with real takes, per tone, position and what follows.

-- Where a row came from: NULL = a learner's live take (live-assess.ts), 'native' = a calibration clip.
ALTER TABLE pronunciation_assessments ADD COLUMN source TEXT;
-- The tone expected on each Han character of `reference`, space separated (1–4, 5 = neutral, 0 = unknown) — from
-- the card's pinyin (sent by the device with a live take; the note's pinyin for a clip). NULL = not known.
ALTER TABLE pronunciation_assessments ADD COLUMN expected_tones TEXT;
-- A calibration clip's run and kind (word | sentence).
ALTER TABLE pronunciation_assessments ADD COLUMN calibration_run_id TEXT;
ALTER TABLE pronunciation_assessments ADD COLUMN clip_kind TEXT;

CREATE INDEX IF NOT EXISTS idx_pronunciation_assessments_source ON pronunciation_assessments(source, status);

-- One calibration run: the sample (picked when it starts) and how far it got. The queue consumer
-- (recording-check-queue, kind 'tone_calibration') works through `sample` paced by the shared F0 guards.
CREATE TABLE IF NOT EXISTS tone_calibration_runs (
  id TEXT PRIMARY KEY,
  created_by TEXT NOT NULL,
  -- queued | running | done | stopped (budget) | failed
  status TEXT NOT NULL DEFAULT 'queued',
  -- JSON CalibrationClip[] (services/pronunciation/calibration.ts)
  sample TEXT NOT NULL,
  -- index of the next clip to score
  next_index INTEGER NOT NULL DEFAULT 0,
  scored_n INTEGER NOT NULL DEFAULT 0,
  failed_n INTEGER NOT NULL DEFAULT 0,
  -- why it stopped early (over the run's share of the month, TTS / Azure failing)
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
