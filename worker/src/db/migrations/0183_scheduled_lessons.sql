-- Scheduled lessons: when to show the "📞 Lesson with <name> now · Join" banner
-- (docs/VIDEO_CALLS.md "Scheduled lessons"). A tutor plans slots for a relationship;
-- both people see the banner from 10 minutes before the start until the end.
-- Nothing else hangs off a slot: no reminders, attendance or billing.
--
-- Not the lesson log (tutor_lesson_log): that records lessons that HAPPENED and its
-- newest row anchors "since last lesson" in Insights, so future rows can't go there.
--
-- starts_at / ends_at are UTC ISO strings ("2026-12-10T09:00:00.000Z"); ends_at is
-- starts_at + duration_minutes, stored so "not ended yet" is an indexed range.
-- series_id groups the rows one "repeat weekly × N" created (informational only).

CREATE TABLE IF NOT EXISTS scheduled_lessons (
  id TEXT PRIMARY KEY,
  relationship_id TEXT NOT NULL,
  tutor_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  ends_at TEXT NOT NULL,
  note TEXT,
  series_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (relationship_id) REFERENCES tutor_relationships(id) ON DELETE CASCADE,
  FOREIGN KEY (tutor_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_scheduled_lessons_rel ON scheduled_lessons(relationship_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_lessons_student ON scheduled_lessons(student_id, ends_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_lessons_tutor ON scheduled_lessons(tutor_id, ends_at);
