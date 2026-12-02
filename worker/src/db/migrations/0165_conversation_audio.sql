-- 💬 Conversation helper — "🎙 Keep the audio" + flashcards from a conversation
-- (docs/CONVERSATION_HELPER.md "Kept audio and flashcards"). The kept recording of a table
-- conversation, private to its owner (R2 `conversation-audio/<user>/<session>.<ext>`; Real voices
-- source kind `conversation`, played by seeking `/api/conversation-audio/:id`), and the notes made
-- from a conversation's words, linked back to the session and where in its audio the word was said.
ALTER TABLE conversation_sessions ADD COLUMN audio_key TEXT;
ALTER TABLE conversation_sessions ADD COLUMN audio_mime TEXT;
ALTER TABLE conversation_sessions ADD COLUMN audio_bytes INTEGER;

CREATE TABLE IF NOT EXISTS conversation_note_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  -- The popped word the card was made from (conversation_words.id), when known.
  word_id TEXT,
  note_id TEXT NOT NULL,
  hanzi TEXT NOT NULL,
  -- Where in the kept audio the word's sentence was said (ms); NULL = no audio.
  start_ms INTEGER,
  end_ms INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversation_note_links_user ON conversation_note_links(user_id, hanzi);
CREATE INDEX IF NOT EXISTS idx_conversation_note_links_session ON conversation_note_links(session_id);
CREATE INDEX IF NOT EXISTS idx_conversation_note_links_note ON conversation_note_links(note_id);
