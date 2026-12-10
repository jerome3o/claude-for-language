/**
 * How a scheduled lesson's time reads in the viewer's own time zone ("Today 9:00",
 * "Tomorrow 18:30", "Thu 9:00", "Thu 24 Dec 9:00"). The time rules themselves are
 * shared/calls/scheduledLessons.ts.
 */

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** The clock part in the viewer's locale ("9:00", "9:00 AM"). */
export function lessonClock(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** "Today 9:00" / "Tomorrow 9:00" / "Thu 9:00" (this week) / "Thu 24 Dec 9:00". */
export function formatLessonWhen(startMs: number, now: number): string {
  const d = new Date(startMs);
  const today = new Date(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const clock = lessonClock(startMs);
  if (dayKey(d) === dayKey(today)) return `Today ${clock}`;
  if (dayKey(d) === dayKey(tomorrow)) return `Tomorrow ${clock}`;
  const weekday = d.toLocaleDateString(undefined, { weekday: 'short' });
  if (startMs > now && startMs - now < 6 * 86_400_000) return `${weekday} ${clock}`;
  const date = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `${weekday} ${date} ${clock}`;
}

/** "45 min" / "1 h" / "1 h 30". */
export function lessonLength(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}
