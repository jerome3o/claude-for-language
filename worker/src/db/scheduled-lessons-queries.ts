/**
 * All SQL for scheduled lessons (migration 0183, routes/scheduled-lessons.ts,
 * docs/VIDEO_CALLS.md "Scheduled lessons").
 */

export interface ScheduledLessonRow {
  id: string;
  relationship_id: string;
  tutor_id: string;
  student_id: string;
  starts_at: string;
  duration_minutes: number;
  ends_at: string;
  note: string | null;
  series_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/** A row as one side of the relationship sees it. */
export interface ScheduledLessonView extends ScheduledLessonRow {
  my_role: 'tutor' | 'student';
  other_user_id: string;
  other_user_name: string | null;
}

const COLS = `s.id, s.relationship_id, s.tutor_id, s.student_id, s.starts_at, s.duration_minutes, s.ends_at, s.note, s.series_id, s.created_by, s.created_at, s.updated_at`;

interface JoinedRow extends ScheduledLessonRow {
  tutor_name: string | null;
  tutor_email: string | null;
  student_name: string | null;
  student_email: string | null;
}

const JOIN = `FROM scheduled_lessons s
  JOIN tutor_relationships r ON r.id = s.relationship_id AND r.status = 'active'
  LEFT JOIN users tu ON tu.id = s.tutor_id
  LEFT JOIN users su ON su.id = s.student_id`;
const NAMES = `tu.name AS tutor_name, tu.email AS tutor_email, su.name AS student_name, su.email AS student_email`;

function displayName(name: string | null, email: string | null): string | null {
  return name?.trim() || email?.split('@')[0] || null;
}

export function viewFor(row: JoinedRow, me: string): ScheduledLessonView {
  const iAmTutor = row.tutor_id === me;
  const { tutor_name, tutor_email, student_name, student_email, ...rest } = row;
  return {
    ...rest,
    my_role: iAmTutor ? 'tutor' : 'student',
    other_user_id: iAmTutor ? row.student_id : row.tutor_id,
    other_user_name: iAmTutor ? displayName(student_name, student_email) : displayName(tutor_name, tutor_email),
  };
}

/** My lessons (either side) in active relationships that end after `endsAfter`, earliest first. */
export async function listMyScheduledLessons(db: D1Database, userId: string, endsAfter: string, limit = 200): Promise<ScheduledLessonView[]> {
  const res = await db
    .prepare(
      `SELECT ${COLS}, ${NAMES} ${JOIN}
       WHERE (s.tutor_id = ?1 OR s.student_id = ?1) AND s.ends_at > ?2
       ORDER BY s.starts_at ASC, s.id ASC LIMIT ?3`
    )
    .bind(userId, endsAfter, limit)
    .all<JoinedRow>();
  return (res.results ?? []).map((r) => viewFor(r, userId));
}

/** One relationship's lessons that end after `endsAfter`, earliest first. */
export async function listRelationshipScheduledLessons(db: D1Database, relationshipId: string, viewerId: string, endsAfter: string, limit = 200): Promise<ScheduledLessonView[]> {
  const res = await db
    .prepare(
      `SELECT ${COLS}, ${NAMES} ${JOIN}
       WHERE s.relationship_id = ?1 AND s.ends_at > ?2
       ORDER BY s.starts_at ASC, s.id ASC LIMIT ?3`
    )
    .bind(relationshipId, endsAfter, limit)
    .all<JoinedRow>();
  return (res.results ?? []).map((r) => viewFor(r, viewerId));
}

export async function getScheduledLesson(db: D1Database, id: string, viewerId: string): Promise<ScheduledLessonView | null> {
  const row = await db
    .prepare(`SELECT ${COLS}, ${NAMES} ${JOIN} WHERE s.id = ?1 AND (s.tutor_id = ?2 OR s.student_id = ?2)`)
    .bind(id, viewerId)
    .first<JoinedRow>();
  return row ? viewFor(row, viewerId) : null;
}

export interface NewScheduledLesson {
  relationship_id: string;
  tutor_id: string;
  student_id: string;
  starts_at: string;
  duration_minutes: number;
  ends_at: string;
  note: string | null;
  series_id: string | null;
  created_by: string;
}

/** Insert the rows in one batch; returns their ids in order. */
export async function insertScheduledLessons(db: D1Database, rows: NewScheduledLesson[]): Promise<string[]> {
  const ids = rows.map(() => crypto.randomUUID());
  if (!rows.length) return ids;
  await db.batch(
    rows.map((r, i) =>
      db
        .prepare(
          `INSERT INTO scheduled_lessons (id, relationship_id, tutor_id, student_id, starts_at, duration_minutes, ends_at, note, series_id, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(ids[i], r.relationship_id, r.tutor_id, r.student_id, r.starts_at, r.duration_minutes, r.ends_at, r.note, r.series_id, r.created_by)
    )
  );
  return ids;
}

export async function updateScheduledLesson(
  db: D1Database,
  id: string,
  fields: { starts_at: string; duration_minutes: number; ends_at: string; note: string | null }
): Promise<void> {
  await db
    .prepare(`UPDATE scheduled_lessons SET starts_at = ?, duration_minutes = ?, ends_at = ?, note = ?, updated_at = datetime('now') WHERE id = ?`)
    .bind(fields.starts_at, fields.duration_minutes, fields.ends_at, fields.note, id)
    .run();
}

export async function deleteScheduledLesson(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare(`DELETE FROM scheduled_lessons WHERE id = ?`).bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}
