import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LESSON_MINUTES,
  LESSON_BANNER_LEAD_MS,
  MAX_WEEKLY_REPEAT,
  clampLessonMinutes,
  lessonBannerOpen,
  lessonEndMs,
  lessonFirstName,
  nextLesson,
  pickLessonBanner,
  upcomingLessons,
  weeklyLessonStarts,
  zonedTimeToUtc,
  type ScheduledLessonLike,
} from './scheduledLessons';

const MIN = 60_000;
const at = (iso: string) => Date.parse(iso);
const slot = (id: string, starts_at: string, duration_minutes = 60, relationship_id = 'rel-1', other_user_name: string | null = 'Minghui Li'): ScheduledLessonLike => ({
  id,
  relationship_id,
  starts_at,
  duration_minutes,
  other_user_name,
});

describe('the banner window', () => {
  const l = slot('a', '2026-12-10T09:00:00.000Z', 45);

  it('opens 10 minutes before the start and closes at the end', () => {
    const start = at(l.starts_at);
    expect(lessonBannerOpen(l, start - LESSON_BANNER_LEAD_MS - 1)).toBe(false);
    expect(lessonBannerOpen(l, start - LESSON_BANNER_LEAD_MS)).toBe(true);
    expect(lessonBannerOpen(l, start)).toBe(true);
    expect(lessonBannerOpen(l, start + 45 * MIN - 1)).toBe(true);
    expect(lessonBannerOpen(l, start + 45 * MIN)).toBe(false);
  });

  it('a past lesson and a far-future one never show', () => {
    expect(lessonBannerOpen(l, at('2026-12-11T09:00:00Z'))).toBe(false);
    expect(lessonBannerOpen(l, at('2026-12-01T09:00:00Z'))).toBe(false);
  });

  it('an unreadable start never shows; an unusable duration is the default', () => {
    expect(lessonBannerOpen(slot('x', 'soon'), Date.now())).toBe(false);
    expect(lessonBannerOpen(slot('x', ''), Date.now())).toBe(false);
    expect(clampLessonMinutes(undefined)).toBe(DEFAULT_LESSON_MINUTES);
    expect(clampLessonMinutes('abc')).toBe(DEFAULT_LESSON_MINUTES);
    expect(clampLessonMinutes(NaN)).toBe(DEFAULT_LESSON_MINUTES);
    expect(clampLessonMinutes(1)).toBe(5);
    expect(clampLessonMinutes(9999)).toBe(240);
    expect(clampLessonMinutes('90')).toBe(90);
    expect(lessonEndMs(slot('x', '2026-12-10T09:00:00Z', -3))).toBe(at('2026-12-10T09:05:00Z'));
  });

  it('is DST-safe: a lesson across a clock change lasts its real duration', () => {
    // Europe/London falls back at 01:00Z on 25 Oct 2026: wall 01:30 happens twice; the window does not care.
    const dst = slot('d', '2026-10-25T00:30:00.000Z', 90);
    expect(lessonBannerOpen(dst, at('2026-10-25T00:20:00Z'))).toBe(true);
    expect(lessonBannerOpen(dst, at('2026-10-25T01:59:59Z'))).toBe(true);
    expect(lessonBannerOpen(dst, at('2026-10-25T02:00:00Z'))).toBe(false);
    expect(lessonEndMs(dst) - at(dst.starts_at)).toBe(90 * MIN);
  });
});

describe('pickLessonBanner', () => {
  const lessons = [
    slot('later', '2026-12-10T12:00:00.000Z'),
    slot('soon', '2026-12-10T09:00:00.000Z'),
    slot('other', '2026-12-10T09:05:00.000Z', 60, 'rel-2', '王老师'),
  ];

  it('soon: "in N min" from 10 minutes before; now: "now" until the end', () => {
    expect(pickLessonBanner(lessons, { now: at('2026-12-10T08:49:59Z') })).toBeNull();
    const soon = pickLessonBanner(lessons, { now: at('2026-12-10T08:55:30Z') });
    expect(soon).toMatchObject({ lesson_id: 'soon', relationship_id: 'rel-1', phase: 'soon', title: 'Lesson with Minghui in 5 min', name: 'Minghui' });
    const now = pickLessonBanner(lessons, { now: at('2026-12-10T09:30:00Z') });
    expect(now).toMatchObject({ lesson_id: 'soon', phase: 'now', title: 'Lesson with Minghui now' });
    expect(now!.end_ms).toBe(at('2026-12-10T10:00:00Z'));
  });

  it('dismissed lessons and hidden relationships are skipped; the next open one shows', () => {
    const t = at('2026-12-10T09:10:00Z');
    expect(pickLessonBanner(lessons, { now: t, dismissed: ['soon'] })).toMatchObject({ lesson_id: 'other', title: 'Lesson with 王老师 now' });
    expect(pickLessonBanner(lessons, { now: t, hiddenRelationshipIds: ['rel-1'] })?.lesson_id).toBe('other');
    expect(pickLessonBanner(lessons, { now: t, dismissed: ['soon', 'other'] })).toBeNull();
    expect(pickLessonBanner(lessons, { now: t, relationshipId: 'rel-2' })?.lesson_id).toBe('other');
  });

  it('after the end nothing shows; no name → "Lesson now"', () => {
    expect(pickLessonBanner(lessons, { now: at('2026-12-10T13:00:00Z') })).toBeNull();
    expect(pickLessonBanner([slot('n', '2026-12-10T09:00:00Z', 60, 'r', '  ')], { now: at('2026-12-10T09:00:00Z') })?.title).toBe('Lesson now');
  });

  it('a minute before the start says "in 1 min", never "in 0 min"', () => {
    expect(pickLessonBanner(lessons, { now: at('2026-12-10T08:59:59.500Z') })?.title).toBe('Lesson with Minghui in 1 min');
  });
});

describe('next lesson', () => {
  const lessons = [slot('b', '2026-12-17T09:00:00Z'), slot('a', '2026-12-10T09:00:00Z'), slot('c', '2026-12-12T09:00:00Z', 60, 'rel-2'), slot('bad', 'nope')];

  it('is the earliest that has not ended (an ongoing one counts)', () => {
    expect(nextLesson(lessons, at('2026-12-09T00:00:00Z'))?.id).toBe('a');
    expect(nextLesson(lessons, at('2026-12-10T09:59:00Z'))?.id).toBe('a');
    expect(nextLesson(lessons, at('2026-12-10T10:00:00Z'))?.id).toBe('c');
    expect(nextLesson(lessons, at('2026-12-10T10:00:00Z'), 'rel-1')?.id).toBe('b');
    expect(nextLesson(lessons, at('2026-12-20T00:00:00Z'))).toBeNull();
    expect(upcomingLessons(lessons, at('2026-12-09T00:00:00Z')).map((l) => l.id)).toEqual(['a', 'c', 'b']);
  });

  it('first names', () => {
    expect(lessonFirstName(' Minghui  Li ')).toBe('Minghui');
    expect(lessonFirstName('王老师')).toBe('王老师');
    expect(lessonFirstName(null)).toBeNull();
  });
});

describe('wall-clock time', () => {
  it('zonedTimeToUtc', () => {
    expect(zonedTimeToUtc('2026-12-10', '09:00', 'Asia/Shanghai')?.toISOString()).toBe('2026-12-10T01:00:00.000Z');
    expect(zonedTimeToUtc('2026-07-01', '09:00', 'Europe/London')?.toISOString()).toBe('2026-07-01T08:00:00.000Z');
    expect(zonedTimeToUtc('2026-12-01', '09:00', 'Europe/London')?.toISOString()).toBe('2026-12-01T09:00:00.000Z');
    expect(zonedTimeToUtc('2026-03-08', '21:30', 'America/New_York')?.toISOString()).toBe('2026-03-09T01:30:00.000Z');
    expect(zonedTimeToUtc('2026-12-10', '09:00', 'Mars/Base')).toBeNull();
    expect(zonedTimeToUtc('2026-13-10', '09:00', 'UTC')).toBeNull();
    expect(zonedTimeToUtc('2026-12-10', '9am', 'UTC')).toBeNull();
  });

  it('weekly repeats keep the wall-clock time across a DST change', () => {
    // 9:00 in London: BST (08:00Z) until 25 Oct, then GMT (09:00Z).
    const starts = weeklyLessonStarts('2026-10-15T08:00:00.000Z', 3, 'Europe/London');
    expect(starts).toEqual(['2026-10-15T08:00:00.000Z', '2026-10-22T08:00:00.000Z', '2026-10-29T09:00:00.000Z']);
    // Without a zone: exactly a week apart.
    expect(weeklyLessonStarts('2026-10-15T08:00:00.000Z', 3)).toEqual(['2026-10-15T08:00:00.000Z', '2026-10-22T08:00:00.000Z', '2026-10-29T08:00:00.000Z']);
  });

  it('weekly repeats are clamped and survive bad input', () => {
    expect(weeklyLessonStarts('2026-10-15T08:00:00Z', 0)).toHaveLength(1);
    expect(weeklyLessonStarts('2026-10-15T08:00:00Z', 500, 'UTC')).toHaveLength(MAX_WEEKLY_REPEAT);
    expect(weeklyLessonStarts('nope', 3)).toEqual([]);
    // Across a month / year end.
    expect(weeklyLessonStarts('2026-12-31T01:00:00.000Z', 2, 'Asia/Shanghai')).toEqual(['2026-12-31T01:00:00.000Z', '2027-01-07T01:00:00.000Z']);
  });
});
