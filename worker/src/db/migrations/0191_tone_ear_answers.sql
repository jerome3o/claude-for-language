-- 🎧 Tone ear answers (docs/TONES.md "Answers on the server"): every answer the learner gives in Tone ear, uploaded
-- by the devices' background sync (web Dexie `toneEarOutbox`, Lab outbox) to POST /api/me/tone-ear/answers so Claude
-- can read them (MCP `get_my_tone_ear_results`). Append-only; the client id is the key (with the user), so uploading
-- the same answer twice is a no-op. The answers kept on a device before this existed are uploaded once (`legacy` = 1:
-- no mode, choices or timings; their id is the stored one, or `legacy-<hash of the content>`).
-- answered_at = ms since the epoch (device clock, never later than when it arrived). is_right / retry / slow /
-- legacy are 0/1. choices_json = [{ note_id, hanzi, pinyin }] in the order offered.
-- No foreign keys; account deletion removes the rows (services/admin/delete-user.ts).
CREATE TABLE IF NOT EXISTS tone_ear_answers (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  answered_at INTEGER NOT NULL,
  mode TEXT,
  kind TEXT NOT NULL,
  item_key TEXT NOT NULL,
  note_id TEXT,
  group_key TEXT,
  strength TEXT,
  hanzi TEXT,
  pinyin TEXT NOT NULL,
  english TEXT,
  sentence TEXT,
  sentence_pinyin TEXT,
  choices_json TEXT,
  picked_pinyin TEXT NOT NULL,
  picked_hanzi TEXT,
  picked_note_id TEXT,
  is_right INTEGER NOT NULL,
  retry INTEGER,
  replays INTEGER,
  slow INTEGER,
  ms_to_answer INTEGER,
  round_id TEXT,
  seed INTEGER,
  tz_offset_min INTEGER,
  client TEXT,
  legacy INTEGER NOT NULL DEFAULT 0,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_tone_ear_answers_time ON tone_ear_answers(user_id, answered_at);
