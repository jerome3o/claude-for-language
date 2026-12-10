-- 🎲 Game feedback (docs/VIDEO_CALLS.md "Game feedback"): what the student said in each in-call game round (his own
-- mic's live transcript) and his English stretches, Jev's instant route, and the later feedback (one batched Claude
-- call per call, the call queue's `game_feedback` job). Kept with the call / lesson; shown on the call review page.
CREATE TABLE IF NOT EXISTS call_game_feedback (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  lesson_id TEXT,
  user_id TEXT NOT NULL,
  -- speech: "<session>:<round>:speech"; english: "<session>:<round>:en:<n>" — one row per item, re-sent = replaced.
  item_key TEXT NOT NULL,
  session_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  activity_title TEXT NOT NULL DEFAULT '',
  round INTEGER NOT NULL,
  round_title TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  heard TEXT NOT NULL,
  route TEXT,
  status TEXT NOT NULL,
  claim TEXT,
  natural INTEGER,
  better_hanzi TEXT,
  better_pinyin TEXT,
  better_english TEXT,
  hint TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, item_key)
);
CREATE INDEX IF NOT EXISTS idx_call_game_feedback_call ON call_game_feedback (call_id, status);
CREATE INDEX IF NOT EXISTS idx_call_game_feedback_lesson ON call_game_feedback (lesson_id);
