-- 🔗 Guest links for video calls (docs/VIDEO_CALLS.md "Guest links"): the host lets someone WITHOUT an account
-- into one of his own solo calls. One row per link; one row per person who used it (the lobby).
--
-- call_guest_links
--   token_hash      SHA-256 (hex) of the link's 256-bit token — the token itself is never stored or logged.
--   max_guests      how many people the link may let in (1–4; one at a time — the call holds two people).
--   admitted_count  seats taken (claimed atomically: admitted_count < max_guests).
--   expires_at      epoch ms, 2 h after created_at; revoked_at epoch ms (the host turned it off) or NULL.
--   No foreign keys, like the other call tables (deleting the call / the account removes the rows).
CREATE TABLE IF NOT EXISTS call_guest_links (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  max_guests INTEGER NOT NULL DEFAULT 1,
  admitted_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_call_guest_links_call ON call_guest_links (call_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_guest_links_host ON call_guest_links (host_id);
-- At most ONE link per call that isn't turned off (an expired one is turned off when the next is made, in the same
-- transaction): two links can never both be live.
CREATE UNIQUE INDEX IF NOT EXISTS idx_call_guest_links_one_on ON call_guest_links (call_id) WHERE revoked_at IS NULL;

-- call_guests: one person who opened a link and typed a name (only what the call log needs).
--   display_name     what they typed (plain text, ≤ 40 characters, shown as text only).
--   credential_hash  SHA-256 (hex) of their short-lived guest credential (scoped to this call; dies with the link).
--   status           waiting → admitted | declined; admitted → removed.
--   invite_id        an app invite the host made for them (invites.id), shown on their page; NULL = none.
CREATE TABLE IF NOT EXISTS call_guests (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL,
  call_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  credential_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'admitted', 'declined', 'removed')),
  created_at INTEGER NOT NULL,
  admitted_at INTEGER,
  invite_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_call_guests_link ON call_guests (link_id);
CREATE INDEX IF NOT EXISTS idx_call_guests_call ON call_guests (call_id);
