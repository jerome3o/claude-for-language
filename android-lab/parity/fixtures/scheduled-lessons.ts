/**
 * Scheduled lessons: the "📞 Lesson with <name> now · Join" banner window and "Next lesson"
 * (shared/calls/scheduledLessons.ts). Seeded lesson lists × sampled times × dismissed / hidden /
 * relationship filters through pickLessonBanner, nextLesson, upcomingLessons; plus the duration
 * clamp and first names. Writes scheduled-lessons.json; checked by
 * core/…/calls/ScheduledLessonsParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  LESSON_BANNER_LEAD_MS,
  DEFAULT_LESSON_MINUTES,
  MAX_WEEKLY_REPEAT,
  clampLessonMinutes,
  lessonBannerOpen,
  lessonFirstName,
  lessonStartMs,
  nextLesson,
  pickLessonBanner,
  upcomingLessons,
  type ScheduledLessonLike,
} from '../../../shared/calls/scheduledLessons';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261210);
const int = (n: number) => Math.floor(r() * n);
const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];

const BASE = Date.parse('2026-12-10T09:00:00.000Z');
const MIN = 60_000;
const names = ['Minghui Li', '王老师', '  ', null, 'Sam  Student ', 'Ana'];
const rels = ['rel-1', 'rel-2', 'rel-3'];
const durations = [60, 45, 30, 90, 1, 500, 59.5, 60.5, -10, 240];

function startIso(offsetMin: number, form: number): string {
  const ms = BASE + offsetMin * MIN;
  if (form === 0) return new Date(ms).toISOString();
  if (form === 1) return new Date(ms).toISOString().replace('.000Z', 'Z');
  // +08:00 offset form
  const d = new Date(ms + 8 * 60 * MIN).toISOString().slice(0, 19);
  return `${d}+08:00`;
}

const cases: unknown[] = [];
for (let k = 0; k < 300; k++) {
  const n = 1 + int(5);
  const lessons: ScheduledLessonLike[] = [];
  for (let i = 0; i < n; i++) {
    const bad = int(20) === 0;
    lessons.push({
      id: `l${k}-${i}${int(3) === 0 ? 'b' : ''}`,
      relationship_id: pick(rels),
      starts_at: bad ? pick(['soon', '2026-12-10Tnope', '']) : startIso(int(600) - 300, int(3)),
      duration_minutes: pick(durations),
      other_user_name: pick(names),
    });
  }
  const dismissed = lessons.filter(() => int(5) === 0).map((l) => l.id);
  const hidden = int(4) === 0 ? [pick(rels)] : [];
  const relationshipId = int(4) === 0 ? pick(rels) : null;
  const times = Array.from({ length: 6 }, () => BASE + (int(800) - 400) * MIN + int(60_000));
  for (const l of lessons) {
    const s = lessonStartMs(l);
    if (Number.isFinite(s)) times.push(s - LESSON_BANNER_LEAD_MS, s - LESSON_BANNER_LEAD_MS - 1, s, s - 1);
  }
  cases.push({
    lessons,
    dismissed,
    hidden,
    relationship_id: relationshipId,
    at: times.map((now) => ({
      now,
      banner: pickLessonBanner(lessons, { now, dismissed, hiddenRelationshipIds: hidden, relationshipId }),
      next: nextLesson(lessons, now, relationshipId)?.id ?? null,
      upcoming: upcomingLessons(lessons, now).map((l) => l.id),
      open: lessons.map((l) => lessonBannerOpen(l, now)),
    })),
  });
}

writeFileSync(
  join(OUT, 'scheduled-lessons.json'),
  JSON.stringify({
    constants: { LESSON_BANNER_LEAD_MS, DEFAULT_LESSON_MINUTES, MAX_WEEKLY_REPEAT },
    clamp: [null, 0, 1, 4.4, 4.5, 5, 59.5, 60.4, 60.5, 239.5, 240, 241, 9999, -3, -2.5].map((v) => ({ v, r: clampLessonMinutes(v) })),
    names: ['Minghui Li', ' 王老师 ', '', '   ', null, 'a  b c'].map((n) => ({ n, r: lessonFirstName(n) })),
    cases,
  }),
);
