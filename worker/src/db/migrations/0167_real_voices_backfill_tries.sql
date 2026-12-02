-- 🎧 Real voices — the automatic backfill (docs/REAL_VOICES.md "Backfill"): the hourly cron queues a few
-- ready sources with no current index each run. A source it queued is not queued again for 6 hours, and
-- after 5 tries at one index version it is left to the admin backfill — so a source that never indexes
-- (no segments, a broken file) is not re-queued forever. One row per source ref ('podcast:<id>', …);
-- no user ids.
CREATE TABLE IF NOT EXISTS real_voices_backfill_tries (
  ref TEXT PRIMARY KEY,
  -- The REAL_VOICES_INDEX_VERSION the attempts count for (a bump starts them again).
  index_version INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  -- epoch ms of the last time the cron queued it
  last_tried_at INTEGER NOT NULL
);
