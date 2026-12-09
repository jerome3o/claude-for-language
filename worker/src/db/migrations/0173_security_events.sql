-- The security log (docs/ANALYTICS.md "Security log & weekly report"; shared/security/log.ts).
-- ADMIN ONLY: it holds IPs and e-mails (never codes, tokens, cookies, request bodies or full
-- user agents) and is kept 90 days (the daily cron deletes older days).
--
-- Every row is an aggregate: one per (UTC day, kind, ip, path_class, subject = e-mail or user
-- id), keyed by agg_key, with a running `count` — a scanner's thousands of hits are one row.
-- At most 5,000 rows a day (counted by the day's 'log.rows' row); past that only the day's
-- 'log.overflow' row counts.
CREATE TABLE IF NOT EXISTS security_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agg_key TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL,                 -- YYYY-MM-DD (UTC)
  kind TEXT NOT NULL,                -- shared/security/log.ts SECURITY_KINDS
  ip TEXT NOT NULL DEFAULT '',       -- CF-Connecting-IP ('' for the health counters)
  path_class TEXT NOT NULL DEFAULT '', -- route pattern, scanner family, reason… (per kind)
  count INTEGER NOT NULL DEFAULT 1,
  occurred_at TEXT NOT NULL,         -- first hit (ISO)
  last_at TEXT NOT NULL,             -- latest hit (ISO)
  country TEXT,                      -- request.cf.country
  asn INTEGER,                       -- request.cf.asn
  as_org TEXT,                       -- request.cf.asOrganization
  user_agent TEXT,                   -- truncated to 160 characters
  method TEXT,
  path TEXT,                         -- latest path, no query string, ids / tokens redacted
  status INTEGER,
  user_id TEXT,
  email TEXT,                        -- e.g. a refused sign-in's address (admin only, 90 days)
  app TEXT,                          -- 'zh' | 'es'
  detail TEXT                        -- small JSON (primitives only)
);

CREATE INDEX IF NOT EXISTS idx_security_events_day_kind ON security_events(day, kind);
CREATE INDEX IF NOT EXISTS idx_security_events_ip_day ON security_events(ip, day);
CREATE INDEX IF NOT EXISTS idx_security_events_user ON security_events(user_id);
CREATE INDEX IF NOT EXISTS idx_security_events_email ON security_events(email);
