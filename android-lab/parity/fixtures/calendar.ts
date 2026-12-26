/**
 * The shared calendar's rules (shared/calendar): zones across every kind of clock change, weekly
 * hours, trips, dated entries, labels in two zones, grid blocks, lesson slots and the travel
 * question. Writes calendar.json; checked by core/…/calendar/CalendarParityTest.kt.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addDays, aheadText, answeredStill, canonicalZone, clockChanges, clockText, dateAt, dateEntrySpan, dateTextFrom, dayBlocks, dayRange, DAY_MS, freeSpans, groupWeekly, hasSaidWhen, instantAt,
  intersectSpans, isDateKey, lessonSlots, outsideOf, parseClock, pickSpan, pickTime, resolveWall, sameClock, spanAsEntry, spanAsWeekly, travelQuestion, tripText, twoTimes, wallAt, weekDates,
  weekdaysText, weekText, zoneCity, zoneInSpans, zoneSpans, type CalendarPerson, type Span,
} from '../../../shared/calendar';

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
const r = rng(20270103);
const int = (n: number) => Math.floor(r() * n);
const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];

const ZONES = ['Europe/London', 'America/New_York', 'Asia/Shanghai', 'Pacific/Auckland', 'Asia/Kathmandu', 'Australia/Lord_Howe', 'Asia/Tokyo', 'America/Los_Angeles', 'Europe/Lisbon', 'UTC', 'Asia/Jerusalem', 'Europe/Athens'];
/** Days around which some zone above changes its clocks, and plain ones. */
const DAYS = ['2027-03-14', '2027-03-28', '2027-04-04', '2027-09-26', '2027-10-03', '2027-10-31', '2027-11-07', '2027-01-05', '2026-12-31', '2028-02-29'];

const walls = ZONES.flatMap((zone) =>
  DAYS.flatMap((d) =>
    [-1, 0, 1].flatMap((n) => [0, 45, 90, 105, 125, 150, 180, 1439, 1440, 1530].map((minutes) => ({ zone, date: addDays(d, n), minutes, r: resolveWall(addDays(d, n), minutes, zone), back: wallAt(instantAt(addDays(d, n), minutes, zone), zone) })))
  )
);
const changes = ZONES.map((zone) => ({ zone, from: Date.parse('2027-01-01T00:00:00Z'), to: Date.parse('2028-01-01T00:00:00Z'), r: clockChanges(zone, Date.parse('2027-01-01T00:00:00Z'), Date.parse('2028-01-01T00:00:00Z')) }));

const cases = Array.from({ length: 160 }, (_, k) => {
  const day = pick(DAYS);
  const now = Date.parse(`${addDays(day, int(5) - 3)}T00:00:00Z`) + int(1440) * 60_000;
  const near = (n: number) => addDays(day, int(n) - Math.floor(n / 2));
  const home = int(8) === 0 ? null : pick(ZONES);
  const trips: CalendarPerson['trips'][number][] = [];
  let from = near(12);
  for (let i = 0; i < int(3); i++) {
    const end = addDays(from, int(6));
    trips.push({ id: `t${i}`, time_zone: pick(ZONES), start_date: from, end_date: int(6) === 0 && i === 1 ? null : end, hours: pick(['clock', 'moment'] as const) });
    from = addDays(end, 1 + int(4));
  }
  const rel = () => (int(4) === 0 ? pick(['a', 'b']) : null);
  const person: CalendarPerson = {
    home_zone: home,
    trips,
    weekly: Array.from({ length: int(5) }, (_, i) => {
      const start = int(48) * 30;
      return { id: `w${i}`, weekday: 1 + int(7), start_min: start, end_min: start + 30 + int(20) * 30, time_zone: pick(ZONES), follows: int(4) !== 0, relationship_id: rel() };
    }),
    dates: Array.from({ length: int(4) }, (_, i) => {
      const start = near(8);
      const whole = int(2) === 0;
      const a = int(46) * 30;
      const exact = !whole && k % 3 === 0 ? Date.parse(`${start}T00:00:00Z`) + a * 60_000 : null;
      return {
        ...(exact === null ? {} : { starts_at: new Date(exact).toISOString(), ends_at: new Date(exact + 5_400_000).toISOString() }),
        id: `d${i}`, kind: pick(['free', 'busy'] as const), start_date: start, end_date: whole ? addDays(start, int(3)) : start,
        start_min: whole ? null : a, end_min: whole ? null : Math.min(1440, a + 60 + int(8) * 30), time_zone: pick(ZONES), relationship_id: rel(), set_at: `2027-01-0${1 + int(3)}T00:00:00.000Z`,
      };
    }),
  };
  const range = { from: now - 2 * DAY_MS, to: now + 9 * DAY_MS };
  const booked: Span[] = Array.from({ length: int(3) }, () => { const s = now + int(8 * 48) * 1_800_000; return { start: s, end: s + 3_600_000 }; });
  const free = freeSpans(person, 'a', range.from, range.to, booked);
  const zone = pick(ZONES);
  const theirs = zoneSpans(person, range.from, range.to);
  const date = dateAt(now, zone);
  const theirZone = pick([...ZONES, null]);
  const span = { start: now + int(400) * 900_000, end: 0 };
  span.end = span.start + (1 + int(8)) * 900_000;
  const f = int(47) * 30;
  const to = Math.min(1440, f + 30 + int(8) * 30);
  const picked = pickSpan(date, f, to, zone);
  return {
    k, f, to, now, person, booked, range, zone, theirZone, span, date,
    free, said: hasSaidWhen(person, 'a', day), today: day, zones: theirs, inZone: zoneInSpans(theirs, now),
    entries: person.dates.map((d) => dateEntrySpan(person, d)),
    blocks: weekDates(date).map((d) => dayBlocks(free, d, zone).map((b) => [b.from_min, b.to_min])),
    day: dayRange(date, zone),
    two: twoTimes(span.start, span.end, zone, theirZone, 'Ana', now),
    slots: lessonSlots(free, 60, zone, () => theirZone, now, 60),
    outside: outsideOf(span.start, span.end, { said: true, free }, { said: person.weekly.length > 0, free: booked }),
    both: intersectSpans(free, booked.map((b) => ({ start: b.start - 7_200_000, end: b.end + 7_200_000 }))),
    asWeekly: spanAsWeekly(person, span, zone),
    asEntry: spanAsEntry(span, zone),
    picked,
    time: pickTime(date, f, 60, zone),
    questionAnswered: travelQuestion(person, zone, now, [`${person.home_zone ?? ''}>${zone}`]),
    questionOpen: travelQuestion(person, zone, now, []),
    still: answeredStill(person, zone, now, ['x']),
    groups: groupWeekly(person.weekly).map((g) => [weekdaysText(g.map((w) => w.weekday)), g.map((w) => w.id).join(',')]),
    trips: person.trips.map((x) => tripText(x.start_date, x.end_date, date)),
    dayText: DAYS.map((d) => dateTextFrom(d, date)),
    week: weekText(weekDates(date)),
    ahead: theirZone ? aheadText(zone, theirZone, now) : null,
    same: ZONES.map((z) => sameClock(z, zone, now)),
  };
});

writeFileSync(
  join(OUT, 'calendar.json'),
  JSON.stringify({
    walls,
    changes,
    cases,
    clocks: ['9:05', '18:30', '24:00', '24:01', '9:60', '', '9am', ' 07:00 '].map((s) => ({ s, r: parseClock(s) })),
    clockTexts: [0, 5, 1439, 1440, 1500].map((m) => ({ m, r: clockText(m) })),
    // Two zones that change their clocks days apart, asked on every day of a year.
    same: Array.from({ length: 366 }, (_, i) => Date.parse('2026-12-20T03:00:00Z') + i * DAY_MS).map((at) => ({ at, r: [['Asia/Jerusalem', 'Europe/Athens'], ['Europe/Paris', 'Europe/Berlin'], ['Asia/Beirut', 'Europe/Athens']].map(([a, b]) => sameClock(a, b, at)) })),
    ends: ['9999-12-31', '9999-12-30', '1000-01-01'].map((d) => ({ d, r: [addDays(d, 1), addDays(d, -1)] })),
    dates: ['2027-02-29', '2028-02-29', '2027-1-05', '', '2027-13-01'].map((s) => ({ s, r: isDateKey(s) })),
    cities: ['Asia/Katmandu', 'Asia/Calcutta', 'America/Argentina/Buenos_Aires', 'Australia/Lord_Howe', 'UTC', 'Asia/Ho_Chi_Minh'].map((z) => ({ z, r: zoneCity(z) })),
    canonical: ['Europe/London', 'UTC', 'GMT', 'Etc/UTC', '+08:00', 'GMT+8', 'Etc/GMT-8', 'EST', 'Mars/Base', '', 'Asia/Kathmandu'].map((z) => ({ z, r: canonicalZone(z) !== null, utc: canonicalZone(z) === 'UTC' })),
  })
);
