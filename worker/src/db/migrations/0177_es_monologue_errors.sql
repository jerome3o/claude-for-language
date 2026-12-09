-- The Spanish app (docs/SPANISH_APP.md): 一分钟独白 the one-minute monologue, and 我的常见错误 error tracking.
-- HER OWN WORDS AND VOICE: read and written only by her account's /api/es/monologue and /api/es/errors routes;
-- deleted with the account (delete-user.ts, which also removes the recordings from R2).

-- One row per monologue she recorded: the recording (kept in R2 `es-monologue/<user>/<id>.wav`, owner only, so
-- she can hear last week against today), what was heard, the fluency indicator (computed, never by a model) and
-- Claude's feedback.
CREATE TABLE IF NOT EXISTS es_monologues (
  -- The phone's id: uploading the same recording twice is a no-op.
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The day's topic (shared/es/monologue.ts ES_MONOLOGUE_TOPICS) and her study day ('YYYY-MM-DD').
  topic_id TEXT NOT NULL,
  study_day TEXT NOT NULL,
  -- When she recorded it (ISO, the phone's clock, never in the future) and how long it was.
  recorded_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  -- The recording in R2 (NULL until stored).
  audio_key TEXT,
  audio_mime TEXT,
  -- What speech recognition heard (live on the phone, or transcribed here) + the spans it was unsure of (JSON array).
  transcript TEXT,
  unsure_json TEXT,
  -- shared/es/monologue.ts EsFluency (JSON): words, words per minute, pauses, fillers.
  fluency_json TEXT,
  -- Claude's feedback (JSON: overall + corrections, each with its error tag).
  feedback_json TEXT,
  -- pending (being analysed) | ready | failed (the app offers 重试)
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  -- An analysis holds the row while it runs (a double upload never asks Claude twice); expires after 5 minutes
  -- (longer than the worst model call). Its results are written only while it still holds the claim (claim_token).
  claimed_at TEXT,
  claim_token TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_es_monologues_user ON es_monologues(user_id, recorded_at);

-- Every correction Claude gave her (a role-play's "结束" summary, a monologue's feedback), with its error tag
-- (shared/es/errors.ts). `counted` = one of HER mistakes (her words were there and it is not a maybe-misheard
-- "我们听到的是…" item): 我的常见错误 counts those by tag over time. A correction made into a speaking card keeps
-- its note (专项练习 bumps those cards to today).
CREATE TABLE IF NOT EXISTS es_corrections (
  -- '<source>:<source_id>:<index>' — recording the same summary twice is a no-op.
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- roleplay (a coach_conversations thread) | monologue (an es_monologues row)
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  item_index INTEGER NOT NULL,
  tag TEXT NOT NULL DEFAULT 'other',
  counted INTEGER NOT NULL DEFAULT 1,
  said TEXT NOT NULL DEFAULT '',
  better TEXT NOT NULL,
  meaning TEXT NOT NULL DEFAULT '',
  why TEXT NOT NULL DEFAULT '',
  -- The speaking card made from it (her note; not a foreign key: a deleted card simply isn't practised again).
  note_id TEXT,
  -- "＋ 加成口语卡片" / 专项练习 claim it while the note is made (a double tap never makes two); expires after 2 minutes.
  card_claimed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_es_corrections_user_tag ON es_corrections(user_id, tag, created_at);
CREATE INDEX IF NOT EXISTS idx_es_corrections_source ON es_corrections(source_id);
