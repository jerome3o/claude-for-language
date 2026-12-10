/**
 * "📅 Next lesson: Thu 9:00" — on the student's Home and the tutor's student page
 * (docs/VIDEO_CALLS.md "Scheduled lessons"). From the device's last synced list, so it
 * shows offline too. Which lesson: `nextLesson` (shared/calls/scheduledLessons.ts).
 */

import { lessonStartMs, nextLesson } from '@shared/calls';
import { useNow, useScheduledLessons } from '../../hooks/useScheduledLessons';
import { formatLessonWhen } from './lessonFormat';
import './LessonBanner.css';

export function NextLessonLine({ relationshipId, role, variant = 'inline', showName = false }: { relationshipId?: string; role?: 'tutor' | 'student'; variant?: 'inline' | 'home'; showName?: boolean }) {
  const lessons = useScheduledLessons();
  const now = useNow(60_000);
  const mine = role ? lessons.filter((l) => l.my_role === role) : lessons;
  const next = nextLesson(mine, now, relationshipId);
  if (!next) return null;
  const name = showName ? next.other_user_name?.trim().split(/\s+/)[0] : null;
  return (
    <div className={`next-lesson-line next-lesson-line-${variant}`} data-testid="next-lesson-line">
      <span aria-hidden="true">📅</span>
      <span>
        Next lesson{name ? ` with ${name}` : ''}: <strong>{formatLessonWhen(lessonStartMs(next), now)}</strong>
      </span>
    </div>
  );
}
