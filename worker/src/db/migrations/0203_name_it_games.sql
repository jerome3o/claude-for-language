-- 🌍 Name It (docs/NAME_IT.md): a picture hunt its owner made public as a game for friends, who play without an account
-- in one of six languages. One row per hunt. While the link is on, `payload` holds the whole public copy (NameItGame
-- JSON: geometry + names, nothing about the maker) and `image_key` the public picture (R2 name-it/…, its own copy with
-- every kind of metadata taken out). Turning the link off clears both and `public_id`: that link never works again, and
-- making the game public again gives a new one.
--   names      JSON { <hunt object id>: NameItNames } — made once by Claude, kept (privately) so making it public again
--              costs nothing. Cleared with the hunt.
--   status     making (picture-hunt-queue) | ready (live) | error (nothing public) | off
CREATE TABLE IF NOT EXISTS name_it_games (
  hunt_id TEXT PRIMARY KEY REFERENCES picture_hunts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Random and unguessable; NULL = no link.
  public_id TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('making', 'ready', 'error', 'off')),
  progress TEXT,
  error TEXT,
  -- JSON array: the hunt's object ids the maker kept.
  kept_ids TEXT NOT NULL DEFAULT '[]',
  names TEXT,
  payload TEXT,
  image_key TEXT,
  object_count INTEGER NOT NULL DEFAULT 0,
  left_out INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_name_it_games_user ON name_it_games(user_id);
