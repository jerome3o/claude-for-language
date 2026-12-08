-- 📺 Watch — his own video files (docs/WATCH.md "Video files"). A video file is a 🎧 My audio row
-- (user_audio) with media 'video' and an id starting `uv_`: the same private R2 upload in parts
-- (`user-audio/<user>/<id>.<ext>`), the same Soniox transcription, English, Real voices index and
-- ✨ cards — listed and played in 📺 Watch, never in My audio.
ALTER TABLE user_audio ADD COLUMN media TEXT NOT NULL DEFAULT 'audio'; -- audio | video

-- The audio track the device pulled out of the video without re-encoding (AAC → .aac / .m4a, Opus /
-- Vorbis → .webm): what Soniox transcribes and what Real voices plays by seeking, so a 2 GB video is
-- never sent to the transcriber. NULL = none (the video itself is transcribed).
-- `user-audio/<user>/<id>.track.<ext>`, an R2 multipart upload of its own while uploading.
ALTER TABLE user_audio ADD COLUMN track_key TEXT;
ALTER TABLE user_audio ADD COLUMN track_mime TEXT;
ALTER TABLE user_audio ADD COLUMN track_bytes INTEGER;
ALTER TABLE user_audio ADD COLUMN track_upload_id TEXT;

-- Watch's resume point and "most recently opened first" (a YouTube video keeps these in watch_video_users).
ALTER TABLE user_audio ADD COLUMN position_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_audio ADD COLUMN last_opened_at TEXT;

-- The audio track's parts uploaded so far (like user_audio_parts for the file itself).
CREATE TABLE IF NOT EXISTS user_audio_track_parts (
  audio_id TEXT NOT NULL REFERENCES user_audio(id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  etag TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  PRIMARY KEY (audio_id, n)
);

CREATE INDEX IF NOT EXISTS idx_user_audio_media ON user_audio (user_id, media, created_at);
