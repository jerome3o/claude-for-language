-- 🎧 Real voices — "My audio" (docs/REAL_VOICES.md "My audio"): audio files a learner uploads (bought /
-- downloaded audio), kept privately in R2 `user-audio/<user>/<id>.<ext>`, transcribed like a podcast
-- episode (Soniox async: diarization + token times, sentence-sized segments, pinyin, English) and
-- indexed for Real voices (real_audio_sources kind 'upload', owner_id = the uploader).
CREATE TABLE IF NOT EXISTS user_audio (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  -- Optional series / source ("HSK Standard Course 3", "Audiobook").
  label TEXT,
  filename TEXT,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  audio_key TEXT NOT NULL,
  -- R2 multipart upload while uploading (resumable: the parts are in user_audio_parts).
  upload_id TEXT,
  part_size INTEGER NOT NULL,
  -- uploading | queued | transcribing | translating | ready | failed
  status TEXT NOT NULL DEFAULT 'uploading',
  progress TEXT,
  progress_done INTEGER,
  progress_total INTEGER,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  stt_job_id TEXT,
  stt_started_at TEXT,
  segments_json TEXT,
  token_times_json TEXT,
  usage_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_audio_user ON user_audio (user_id, created_at);

-- Real voices sources played by seeking a streamed file (`playable` 'seek', e.g. an .m4a upload): the
-- API path the apps stream it from (each kind's own owner-only route). NULL for clip / YouTube sources.
ALTER TABLE real_audio_sources ADD COLUMN media_path TEXT;

-- The parts uploaded so far (one row each: a part can be sent again after a lost connection).
CREATE TABLE IF NOT EXISTS user_audio_parts (
  audio_id TEXT NOT NULL REFERENCES user_audio(id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  etag TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  PRIMARY KEY (audio_id, n)
);
