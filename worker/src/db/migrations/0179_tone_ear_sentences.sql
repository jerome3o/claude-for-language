-- 🎧 Tone ear (docs/TONES.md "In a sentence"): Claude's sentence frames for one of the learner's exact tone-mate
-- groups (shared/tones `toneMates`) — a slot where either word fits (我想___一个手机 for 买 / 卖), filled with each
-- word, pinyin joined by word. Made once per (user, group), lazily: POST /api/tone-ear/sentences queues the groups
-- without a row, at most TONE_SENTENCE_DAILY_CAP a day (worker/src/services/tone-ear.ts; the sentence-set queue
-- runs the Claude call). `group_key` = the group's hanzi, sorted, "买|卖" (`toneGroupKey`).
-- status: pending (queued) · ready (sentences_json = ToneSentence[]) · failed (error; retried a few times).
-- No foreign keys; account deletion removes the rows (services/admin/delete-user.ts).
CREATE TABLE IF NOT EXISTS tone_ear_sentences (
  user_id TEXT NOT NULL,
  group_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  words_json TEXT NOT NULL,
  sentences_json TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  queued_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, group_key)
);

CREATE INDEX IF NOT EXISTS idx_tone_ear_sentences_queued ON tone_ear_sentences(user_id, queued_at);
