-- 🎧 Real voices (experimental, docs/REAL_VOICES.md): the real audio a learner has (transcribed
-- podcast episodes, Watch videos; later his own uploads and recorded lessons) indexed by word, so a
-- word can be heard said by real people. Sources are shared (one index per episode / video for
-- everyone); WHO may hear a source is decided at query time from the existing links
-- (podcast_episode_users, watch_video_users) or `owner_id`.

-- One indexed source. `rid` keeps the term rows small.
CREATE TABLE IF NOT EXISTS real_audio_sources (
  rid INTEGER PRIMARY KEY,
  -- `${kind}:${source_id}`
  ref TEXT NOT NULL UNIQUE,
  -- 'podcast' (podcast_episodes.id) | 'video' (watch_videos.id) | 'upload' | 'call'
  kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  -- A source only its owner hears (uploads); NULL = access through the link tables.
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  label TEXT,
  -- 'clip' (cut from audio_key by the server) | 'youtube'
  playable TEXT NOT NULL DEFAULT 'clip',
  audio_key TEXT,
  audio_mime TEXT,
  -- MP3 frame table (real_audio_frames): frame length and count; NULL = not cuttable.
  frame_ms REAL,
  frame_count INTEGER,
  segment_count INTEGER NOT NULL DEFAULT 0,
  term_count INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  -- 1 when word times come from the transcriber's token times, 0 = interpolated.
  token_times INTEGER NOT NULL DEFAULT 0,
  -- indexing | ready | failed
  status TEXT NOT NULL DEFAULT 'indexing',
  error TEXT,
  index_version INTEGER NOT NULL DEFAULT 1,
  indexed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_real_audio_sources_kind ON real_audio_sources (kind, source_id);
CREATE INDEX IF NOT EXISTS idx_real_audio_sources_owner ON real_audio_sources (owner_id);

-- One row per segment (sentence) of a source.
CREATE TABLE IF NOT EXISTS real_audio_segments (
  src INTEGER NOT NULL REFERENCES real_audio_sources(rid) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  text TEXT NOT NULL,
  pinyin TEXT,
  english TEXT,
  speaker TEXT,
  -- Token times per code point of `text`: JSON [s0, e0, s1, e1, …] in ms from start_ms (-1 = unknown); NULL = none.
  char_times TEXT,
  PRIMARY KEY (src, idx)
);

-- The inverted index: every word of a segment (the shared deterministic segmenter) and every Han
-- character, with where it starts in the segment's text (code points). WITHOUT ROWID with the term
-- first: all the rows of a term sit together, so a lookup is one range read of the table itself.
CREATE TABLE IF NOT EXISTS real_audio_terms (
  term TEXT NOT NULL,
  src INTEGER NOT NULL,
  idx INTEGER NOT NULL,
  char_start INTEGER NOT NULL,
  -- 1 = a word of the segmenter (or a one-character word); 0 = a character inside a longer word.
  word INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (term, src, idx, char_start)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_real_audio_terms_src ON real_audio_terms (src);

-- An MP3 source's frame table, cut into chunks: base64 of little-endian uint32 byte offsets, one per
-- audio frame (frame k of chunk c = frame c * 2048 + k). A clip = one indexed read + one R2 range read.
CREATE TABLE IF NOT EXISTS real_audio_frames (
  src INTEGER NOT NULL REFERENCES real_audio_sources(rid) ON DELETE CASCADE,
  chunk INTEGER NOT NULL,
  offsets TEXT NOT NULL,
  PRIMARY KEY (src, chunk)
);

-- Soniox's token times of a podcast episode, kept so a word can be clipped tightly (JSON
-- { t: string[], s: number[] (start, delta-coded), d: number[] (durations) }); NULL for episodes
-- transcribed before (their word times are interpolated).
ALTER TABLE podcast_episodes ADD COLUMN token_times_json TEXT;

-- Settings → "🎧 Real voices (experimental)": NULL = the default (on for admins), 0 / 1 = chosen.
ALTER TABLE users ADD COLUMN real_voices INTEGER;
