-- ✨ Make flashcards from a recording (docs/REAL_VOICES.md "Flashcards from a recording"): a whole 📺 Watch
-- video, 🎧 My audio upload or 🎙 podcast episode → suggested words / phrases / names from its transcript,
-- made into cards in a deck he picks.

-- Which recording a note was made from (the Real voices source ref: 'video:<id>' | 'upload:<id>' |
-- 'podcast:<id>'), the moment of the line it came from (ms into the recording) and the recording's title
-- when the card was made — the card shows "📺 From <title> · 12:34 ›", and Real voices plays THAT
-- recording's clips first on it (services/real-voices/search.ts `preferredForNote`, like source_call_id).
-- Provenance only: never copied to a student's / anyone else's copy (an upload is its owner's alone).
ALTER TABLE notes ADD COLUMN recording_ref TEXT;
ALTER TABLE notes ADD COLUMN recording_at_ms INTEGER;
ALTER TABLE notes ADD COLUMN recording_title TEXT;
CREATE INDEX IF NOT EXISTS idx_notes_recording_ref ON notes (recording_ref) WHERE recording_ref IS NOT NULL;

-- The suggestions for one recording (one Claude call on audio-lesson-queue; the apps poll the row).
CREATE TABLE IF NOT EXISTS recording_card_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The Real voices source ref of the recording ('video:<id>' | 'upload:<id>' | 'podcast:<id>').
  src TEXT NOT NULL,
  -- queued | running | ready | failed
  status TEXT NOT NULL DEFAULT 'queued',
  progress TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  -- { title, label, kind, default_deck_name, items: RecordingCardItem[] } (shared/recording-cards).
  result_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_recording_card_jobs_user ON recording_card_jobs (user_id, src, created_at);
