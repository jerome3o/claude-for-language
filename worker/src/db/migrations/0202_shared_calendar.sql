-- The shared calendar of a tutor-student pair (docs/CALENDAR.md). Availability belongs to a PERSON
-- and shows in every pair they are in; relationship_id narrows one entry to a single pair. Booked
-- lessons stay in scheduled_lessons (0183); the home zone is users.time_zone (0076).
--
-- Clock times are stored as clock times with their zone and expanded per date
-- (shared/calendar): no fixed offsets anywhere.

-- Weekly hours: a weekday (1 = Monday … 7 = Sunday, the day it starts on) and minutes since
-- midnight; end_min may run past 1440 (1560 = 02:00 the next morning). follows = 1: the person's
-- own clock, wherever they are that day (trip, else home zone); 0: always time_zone.
CREATE TABLE IF NOT EXISTS calendar_weekly (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  relationship_id TEXT,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1439),
  end_min INTEGER NOT NULL,
  time_zone TEXT NOT NULL,
  follows INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  CHECK (end_min > start_min AND end_min <= start_min + 1440),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (relationship_id) REFERENCES tutor_relationships(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_calendar_weekly_user ON calendar_weekly(user_id);

-- One stretch of dates: extra free time, or not free. start_min / end_min NULL = whole days.
-- set_at (ISO, ms): where two overlap, the later statement counts.
CREATE TABLE IF NOT EXISTS calendar_dates (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  relationship_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('free', 'busy')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  start_min INTEGER,
  end_min INTEGER,
  time_zone TEXT NOT NULL,
  set_at TEXT NOT NULL,
  -- UTC ISO, when it was given as moments (a drag on the calendar): kept, because a clock time that
  -- happens twice doesn't say which of the two was meant.
  starts_at TEXT,
  ends_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (relationship_id) REFERENCES tutor_relationships(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_calendar_dates_user ON calendar_dates(user_id, end_date);

-- Where the person is away from home: first and last day there (end_date NULL = until they say so).
-- hours 'clock': weekly hours keep their clock time there; 'moment': they stay on home time.
CREATE TABLE IF NOT EXISTS calendar_trips (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  time_zone TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  hours TEXT NOT NULL DEFAULT 'clock' CHECK (hours IN ('clock', 'moment')),
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_calendar_trips_user ON calendar_trips(user_id, start_date);

-- "Can we have a lesson then?": a proposal waiting for one of the two (awaiting_id). kind 'book'
-- makes a lesson, 'move' / 'cancel' change lesson_id. A suggestion replaces the proposed time and
-- hands the turn over; rev counts them, so nobody accepts a time they haven't seen.
-- starts_at / ends_at are UTC ISO like scheduled_lessons (a cancel carries the lesson's own).
CREATE TABLE IF NOT EXISTS lesson_time_requests (
  id TEXT PRIMARY KEY,
  relationship_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('book', 'move', 'cancel')),
  lesson_id TEXT,
  asked_by TEXT NOT NULL,
  proposed_by TEXT NOT NULL,
  awaiting_id TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  note TEXT,
  rev INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn', 'closed')),
  -- Written once by the statement that accepts, so the ones after it in the batch know it was theirs.
  answer_token TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (relationship_id) REFERENCES tutor_relationships(id) ON DELETE CASCADE,
  FOREIGN KEY (asked_by) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_lesson_time_requests_rel ON lesson_time_requests(relationship_id, status, starts_at);
