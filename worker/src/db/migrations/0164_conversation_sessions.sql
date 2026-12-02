-- 💬 Conversation helper (docs/CONVERSATION_HELPER.md, shared/conversation): one row per conversation
-- the learner had with the helper listening — on the table ("I'm having a conversation") or in a video
-- call (🔔 Word pop-ups) — and the words it popped. Written whole by the device (POST
-- /api/conversation-sessions, idempotent by client ids). Never audio; the transcript only when he
-- turned on "Keep the transcript".
CREATE TABLE IF NOT EXISTS conversation_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  -- table | call
  kind TEXT NOT NULL,
  call_id TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  minutes INTEGER NOT NULL DEFAULT 0,
  -- JSON [{ role, text, at }] or NULL (the default: not kept).
  transcript_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversation_sessions_user ON conversation_sessions(user_id, started_at);
CREATE INDEX IF NOT EXISTS idx_conversation_sessions_call ON conversation_sessions(call_id);

CREATE TABLE IF NOT EXISTS conversation_words (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  hanzi TEXT NOT NULL,
  pinyin TEXT NOT NULL DEFAULT '',
  english TEXT NOT NULL DEFAULT '',
  -- The utterance it was heard in.
  sentence TEXT NOT NULL DEFAULT '',
  -- me | them | unknown
  speaker_role TEXT NOT NULL,
  -- unknown | asked | english_word
  reason TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversation_words_session ON conversation_words(session_id, at);
CREATE INDEX IF NOT EXISTS idx_conversation_words_user ON conversation_words(user_id);
