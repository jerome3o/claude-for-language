-- E-mail one-time-code sign-in (docs/AUTH.md "Sign in with an e-mail code"): the alternative to Google
-- sign-in (blocked in mainland China). Same invite-only gate, same PKCE code exchange afterwards.
--
-- email_login_codes: the ONE live code per (address, app). A new start replaces the row, so the previous
-- code dies. Only an HMAC of the code is kept (key = SESSION_SECRET, input = a random per-row salt + the
-- address + the app + the app's PKCE challenge + the code); 10-minute expiry; at most 5 wrong tries (the
-- counter moves atomically before the compare, and the row is deleted on the 5th); deleted on success
-- (single use). `invite_id` is the /join link the sign-in started from, bound here at start so verify
-- can't swap it.
CREATE TABLE IF NOT EXISTS email_login_codes (
  email TEXT NOT NULL,
  app TEXT NOT NULL DEFAULT 'zh',
  code_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  challenge TEXT NOT NULL,
  invite_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (email, app)
);
CREATE INDEX IF NOT EXISTS idx_email_login_codes_expires ON email_login_codes(expires_at);

-- auth_rate_limits: fixed-window counters for the public sign-in endpoints (no user id to key on):
-- per address (hashed, never the address itself), per IP, and global. `window_start` is the window's
-- start in epoch ms; a row is overwritten in place when its window has passed and pruned by the daily cron.
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_window ON auth_rate_limits(window_start);

-- An access request made by TYPING an address into the e-mail-code form (never proven): the admin page
-- says so. Such a request only bumps `attempts`; it never turns an approved request back to pending.
ALTER TABLE access_requests ADD COLUMN email_unverified INTEGER NOT NULL DEFAULT 0;

-- findUserByEmail (zh): `lower(email) = ? AND app = 'zh'` — an index on exactly that expression.
CREATE INDEX IF NOT EXISTS idx_users_lower_email_zh ON users(lower(email)) WHERE app = 'zh';
