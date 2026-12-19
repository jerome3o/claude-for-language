-- 🗺️ China map (docs/GEOGRAPHY.md "Progress"): one row per finished round — the provinces of China or one province's
-- cities — uploaded by the devices' offline outbox (web Dexie `geographyOutbox`, Lab outbox kind `geography-result`) to
-- POST /api/me/geography/results, and read back by GET so the web and the Lab app share one progress (mastery = every
-- place named without a hint on 3 different study days; shared/geography/progress.ts).
-- Append-only, idempotent by the client id (with the user). kind = provinces | cities; scope = 'china' or the
-- province id; study_day = YYYY-MM-DD stamped by the device (the account's rollover hour); times = ms since the epoch.
-- payload_json = the rest of shared/geography/progress.ts GeoRoundResult (total, unaided, hinted, missed, bonus,
-- hints, gave_up), as validated by cleanGeoResult. via = solo | call; client = web | lab | server.
-- No foreign keys; account deletion removes the rows (services/admin/delete-user.ts).
CREATE TABLE IF NOT EXISTS geography_results (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  scope TEXT NOT NULL,
  study_day TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  via TEXT NOT NULL DEFAULT 'solo',
  client TEXT,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_geography_results_scope ON geography_results(user_id, kind, scope);
