/** The shared calendar's rules: zones across clock changes, weekly hours, trips, overlaps, the travel question. */
import { describe, expect, it } from 'vitest';
import {
  addDays, aheadText, answeredStill, canonicalZone, clockChanges, clockText, dateAt, dayBlocks, dayRange, edgeAt, freeSpans, fullTime, groupWeekly, HOUR_MS, hasSaidWhen, inNight, instantAt,
  intersectSpans, isDateKey, lessonSlots, MINUTE_MS, mergeSpans, offsetMs, outsideOf, overlappingTrip, parseClock, pickSpan, pickTime, resolveWall, sameClock, spanAsEntry, spanAsWeekly,
  subtractSpans, travelQuestion, tripEndsBefore, tripText, twoTimes, wallAt, weekDates, weekdayOf, weekdaysText, weeklySpans, weekText, zoneAt, zoneCity, zoneInSpans, zoneOn, zoneSpans,
  type CalendarPerson, type DateEntry, type Trip, type WeeklyHours,
} from './index';

const LONDON = 'Europe/London';
const NEW_YORK = 'America/New_York';
const SHANGHAI = 'Asia/Shanghai';
const AUCKLAND = 'Pacific/Auckland';
const KATHMANDU = 'Asia/Kathmandu';
const LORD_HOWE = 'Australia/Lord_Howe';
const TOKYO = 'Asia/Tokyo';

const iso = (ms: number) => new Date(ms).toISOString().replace(':00.000Z', 'Z');
const at = (s: string) => Date.parse(s);
const spans = (xs: { start: number; end: number }[]) => xs.map((s) => `${iso(s.start)}/${iso(s.end)}`);

const person = (p: Partial<CalendarPerson> = {}): CalendarPerson => ({ home_zone: LONDON, trips: [], weekly: [], dates: [], ...p });
const weekly = (w: Partial<WeeklyHours> = {}): WeeklyHours => ({ id: 'w', weekday: 2, start_min: 18 * 60, end_min: 21 * 60, time_zone: LONDON, follows: true, relationship_id: null, ...w });
const trip = (t: Partial<Trip> = {}): Trip => ({ id: 't', time_zone: TOKYO, start_date: '2027-01-03', end_date: '2027-01-10', hours: 'clock', ...t });
const dated = (d: Partial<DateEntry> = {}): DateEntry => ({ id: 'd', kind: 'free', start_date: '2027-01-09', end_date: '2027-01-09', start_min: 600, end_min: 720, time_zone: LONDON, relationship_id: null, set_at: '2027-01-01T00:00:00.000Z', ...d });

describe('zones', () => {
  it('offsets, including the half and quarter hours', () => {
    const jan = at('2027-01-15T12:00:00Z');
    const jul = at('2027-07-15T12:00:00Z');
    const h = (z: string, t: number) => offsetMs(t, z) / HOUR_MS;
    expect([h(LONDON, jan), h(LONDON, jul)]).toEqual([0, 1]);
    expect([h(NEW_YORK, jan), h(NEW_YORK, jul)]).toEqual([-5, -4]);
    expect([h(SHANGHAI, jan), h(SHANGHAI, jul)]).toEqual([8, 8]);
    expect([h(AUCKLAND, jan), h(AUCKLAND, jul)]).toEqual([13, 12]);
    expect([h(KATHMANDU, jan), h(KATHMANDU, jul)]).toEqual([5.75, 5.75]);
    expect([h(LORD_HOWE, jan), h(LORD_HOWE, jul)]).toEqual([11, 10.5]);
  });

  it('a clock time is the same clock time on either side of a change, everywhere', () => {
    const changes: [string, string][] = [
      [LONDON, '2027-03-28'], [LONDON, '2027-10-31'],
      [NEW_YORK, '2027-03-14'], [NEW_YORK, '2027-11-07'],
      [AUCKLAND, '2027-04-04'], [AUCKLAND, '2027-09-26'],
      [LORD_HOWE, '2027-04-04'], [LORD_HOWE, '2027-10-03'],
      [KATHMANDU, '2027-03-28'], [SHANGHAI, '2027-03-28'],
    ];
    for (const [zone, day] of changes) {
      for (let d = -3; d <= 3; d++) {
        const date = addDays(day, d);
        for (const m of [0, 30, 239, 540, 1140, 1439]) {
          const w = wallAt(instantAt(date, m, zone), zone);
          expect(`${w.date} ${w.minutes}`, `${zone} ${date} ${m}`).toBe(`${date} ${m}`);
        }
      }
    }
  });

  it('a skipped time moves forward; a range edge stops at the jump', () => {
    // London 28 Mar 2027: 01:00 → 02:00 at 01:00Z.
    const l = resolveWall('2027-03-28', 90, LONDON);
    expect([l.kind, iso(l.at), iso(l.edge)]).toEqual(['skipped', '2027-03-28T01:30Z', '2027-03-28T01:00Z']);
    expect(clockText(wallAt(l.at, LONDON).minutes)).toBe('02:30');
    // New York 14 Mar 2027: 02:00 → 03:00 at 07:00Z. West of Greenwich the naive guess lands an hour early.
    const n = resolveWall('2027-03-14', 150, NEW_YORK);
    expect([n.kind, iso(n.at), iso(n.edge)]).toEqual(['skipped', '2027-03-14T07:30Z', '2027-03-14T07:00Z']);
    expect(clockText(wallAt(n.at, NEW_YORK).minutes)).toBe('03:30');
    // Auckland 26 Sep 2027: 02:00 → 03:00 at 14:00Z the day before.
    const a = resolveWall('2027-09-26', 150, AUCKLAND);
    expect([a.kind, iso(a.at), iso(a.edge)]).toEqual(['skipped', '2027-09-25T14:30Z', '2027-09-25T14:00Z']);
    // Lord Howe 3 Oct 2027: 02:00 → 02:30, half an hour.
    const h = resolveWall('2027-10-03', 135, LORD_HOWE);
    expect([h.kind, iso(h.edge), clockText(wallAt(h.at, LORD_HOWE).minutes)]).toEqual(['skipped', '2027-10-02T15:30Z', '02:45']);
  });

  it('a time that happens twice is the first one, east and west', () => {
    expect([resolveWall('2027-10-31', 90, LONDON).kind, iso(instantAt('2027-10-31', 90, LONDON))]).toEqual(['twice', '2027-10-31T00:30Z']);
    expect(iso(resolveWall('2027-10-31', 90, LONDON).last)).toBe('2027-10-31T01:30Z');
    expect(iso(instantAt('2027-11-07', 90, NEW_YORK))).toBe('2027-11-07T05:30Z');
    expect(iso(instantAt('2027-04-04', 150, AUCKLAND))).toBe('2027-04-03T13:30Z');
    const h = resolveWall('2027-04-04', 105, LORD_HOWE);
    expect([h.kind, h.last - h.at]).toEqual(['twice', 30 * MINUTE_MS]);
  });

  it('days are 23, 24, 25, 23½ and 24½ hours long', () => {
    const hours = (d: string, z: string) => (dayRange(d, z).end - dayRange(d, z).start) / HOUR_MS;
    expect(hours('2027-03-28', LONDON)).toBe(23);
    expect(hours('2027-10-31', LONDON)).toBe(25);
    expect(hours('2027-10-03', LORD_HOWE)).toBe(23.5);
    expect(hours('2027-04-04', LORD_HOWE)).toBe(24.5);
    expect(hours('2027-03-28', KATHMANDU)).toBe(24);
  });

  it('finds the clock changes', () => {
    const c = clockChanges(LONDON, at('2027-03-22T00:00:00Z'), at('2027-03-29T00:00:00Z'));
    expect(c.map((x) => [iso(x.at), x.minutes])).toEqual([['2027-03-28T01:00Z', 60]]);
    expect(clockChanges(LORD_HOWE, at('2027-01-01T00:00:00Z'), at('2027-12-31T00:00:00Z')).map((x) => x.minutes)).toEqual([-30, 30]);
    expect(clockChanges(KATHMANDU, at('2027-01-01T00:00:00Z'), at('2027-12-31T00:00:00Z'))).toEqual([]);
  });

  it('keeps region names only, never a fixed offset', () => {
    expect(canonicalZone(' Europe/London ')).toBe(LONDON);
    expect(canonicalZone('europe/london')).toBe(LONDON);
    expect(canonicalZone('America/Argentina/Buenos_Aires')).toBe(canonicalZone('America/Buenos_Aires'));
    expect(canonicalZone('UTC')).toBe('UTC');
    expect(canonicalZone('Etc/UTC')).toBe('UTC');
    for (const bad of ['+08:00', 'Etc/GMT-8', 'EST', 'GMT+8', 'Mars/Base', '', null, 8]) expect(canonicalZone(bad), String(bad)).toBeNull();
  });

  it('knows zones that read the same', () => {
    const now = at('2027-01-15T12:00:00Z');
    expect(sameClock('Europe/Paris', 'Europe/Berlin', now)).toBe(true);
    expect(sameClock('Asia/Kathmandu', 'Asia/Katmandu', now)).toBe(true);
    expect(sameClock(LONDON, 'Africa/Abidjan', now)).toBe(false); // the same only in winter
  });

  it('zones that change their clocks a few days apart are never the same, whatever day it is asked', () => {
    // 2027: Jerusalem goes forward on Fri 26 March, Athens on Sun 28 March.
    const from = at('2026-12-20T03:00:00Z');
    const days = Array.from({ length: 60 }, (_, i) => from + i * 24 * HOUR_MS);
    expect(days.filter((t) => sameClock('Asia/Jerusalem', 'Europe/Athens', t))).toEqual([]);
    expect(days.every((t) => sameClock('Europe/Paris', 'Europe/Berlin', t))).toBe(true);
  });

  it('dates never run out: the last one stays the last', () => {
    expect([addDays('9999-12-31', 1), addDays('9999-12-30', 1), addDays('1000-01-01', -1)]).toEqual(['9999-12-31', '9999-12-31', '1000-01-01']);
    const p = person({ trips: [trip({ end_date: '9999-12-31' })] });
    expect(zoneSpans(p, at('2027-01-01T00:00:00Z'), at('2027-01-20T00:00:00Z')).map((z) => z.zone)).toEqual([LONDON, TOKYO]);
    const far = Date.parse('+010000-01-05T00:00:00Z');
    expect(weeklySpans(person(), weekly(), far, far + 24 * HOUR_MS).length).toBeLessThan(3); // ends at all
  });

  it('dates and clocks', () => {
    expect(isDateKey('2027-02-29')).toBe(false);
    expect(isDateKey('2028-02-29')).toBe(true);
    expect(weekdayOf('2027-01-03')).toBe(7);
    expect(weekDates('2027-01-03')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect([parseClock('24:00'), parseClock('9:05'), parseClock('24:01'), parseClock('9:60'), parseClock('9am')]).toEqual([1440, 545, null, null, null]);
  });
});

describe('a time given as moments', () => {
  it('stays exactly those moments in the hour that happens twice', () => {
    // London 31 Oct 2027: 01:00–02:00 comes twice, from 00:00Z and from 01:00Z.
    const second = { start: at('2027-10-31T01:00:00Z'), end: at('2027-10-31T01:30:00Z') };
    const e = dated({ time_zone: LONDON, ...spanAsEntry(second, LONDON), starts_at: new Date(second.start).toISOString(), ends_at: new Date(second.end).toISOString() });
    expect(freeSpans(person({ dates: [e] }), null, at('2027-10-30T00:00:00Z'), at('2027-11-02T00:00:00Z'))).toEqual([second]);
  });

  it('a person who gave single dates has said when, for every other week too, until those are over', () => {
    const p = person({ dates: [dated()] });
    expect(hasSaidWhen(p, null, '2027-01-09')).toBe(true);
    expect(hasSaidWhen(p, null, '2027-01-10')).toBe(false);
  });
});

describe('weekly hours', () => {
  it('stay at the same clock time through both changes', () => {
    const p = person();
    const s = weeklySpans(p, weekly(), at('2027-03-20T00:00:00Z'), at('2027-04-04T00:00:00Z'));
    expect(spans(s)).toEqual(['2027-03-23T18:00Z/2027-03-23T21:00Z', '2027-03-30T17:00Z/2027-03-30T20:00Z']);
    const ny = weeklySpans(person({ home_zone: NEW_YORK }), weekly({ time_zone: NEW_YORK }), at('2027-11-01T00:00:00Z'), at('2027-11-12T00:00:00Z'));
    expect(spans(ny)).toEqual(['2027-11-02T22:00Z/2027-11-03T01:00Z', '2027-11-09T23:00Z/2027-11-10T02:00Z']);
    const akl = weeklySpans(person({ home_zone: AUCKLAND }), weekly(), at('2027-03-29T00:00:00Z'), at('2027-04-09T00:00:00Z'));
    expect(spans(akl)).toEqual(['2027-03-30T05:00Z/2027-03-30T08:00Z', '2027-04-06T06:00Z/2027-04-06T09:00Z']);
  });

  it('cross midnight, also into a clock change', () => {
    // Saturday 22:00 → 02:00 London, the night the clocks go forward: an hour shorter.
    const night = weekly({ weekday: 6, start_min: 22 * 60, end_min: 26 * 60 });
    expect(spans(weeklySpans(person(), night, at('2027-03-27T12:00:00Z'), at('2027-03-28T12:00:00Z')))).toEqual(['2027-03-27T22:00Z/2027-03-28T01:00Z']);
    // Back: 02:00 comes after both of the two 01:00 hours, an hour longer.
    expect(spans(weeklySpans(person(), night, at('2027-10-30T12:00:00Z'), at('2027-10-31T12:00:00Z')))).toEqual(['2027-10-30T21:00Z/2027-10-31T02:00Z']);
    // An hour that doesn't exist is dropped, not moved.
    const gone = weekly({ weekday: 7, start_min: 75, end_min: 105 });
    expect(weeklySpans(person(), gone, at('2027-03-27T12:00:00Z'), at('2027-03-28T12:00:00Z'))).toEqual([]);
  });

  it('are found from any side of the range, at 14 hours from UTC too', () => {
    const p = person({ home_zone: 'Pacific/Kiritimati' });
    const w = weekly({ weekday: 1, start_min: 0, end_min: 60 });
    expect(spans(weeklySpans(p, w, at('2027-01-03T10:00:00Z'), at('2027-01-03T10:30:00Z')))).toEqual(['2027-01-03T10:00Z/2027-01-03T11:00Z']);
  });

  it('follow the person on a trip, or stay at the same moment, or stay tied to a zone', () => {
    const range: [number, number] = [at('2027-01-04T00:00:00Z'), at('2027-01-15T00:00:00Z')];
    const clock = person({ trips: [trip()] });
    expect(spans(weeklySpans(clock, weekly(), ...range))).toEqual(['2027-01-05T09:00Z/2027-01-05T12:00Z', '2027-01-12T18:00Z/2027-01-12T21:00Z']);
    const moment = person({ trips: [trip({ hours: 'moment' })] });
    expect(spans(weeklySpans(moment, weekly(), ...range))).toEqual(['2027-01-05T18:00Z/2027-01-05T21:00Z', '2027-01-12T18:00Z/2027-01-12T21:00Z']);
    expect(spans(weeklySpans(clock, weekly({ follows: false, time_zone: SHANGHAI }), ...range))).toEqual(['2027-01-05T10:00Z/2027-01-05T13:00Z', '2027-01-12T10:00Z/2027-01-12T13:00Z']);
    // Nobody ever set a home zone: the zone it was said in.
    expect(spans(weeklySpans(person({ home_zone: null }), weekly({ time_zone: KATHMANDU }), at('2027-01-05T00:00:00Z'), at('2027-01-06T00:00:00Z')))).toEqual(['2027-01-05T12:15Z/2027-01-05T15:15Z']);
  });
});

describe('where someone is', () => {
  const p = person({ trips: [trip(), trip({ id: 'open', time_zone: NEW_YORK, start_date: '2027-02-01', end_date: null })] });
  it('per date and per instant: a trip\'s days are days there', () => {
    expect([zoneOn(p, '2027-01-02'), zoneOn(p, '2027-01-03'), zoneOn(p, '2027-01-10'), zoneOn(p, '2027-01-11'), zoneOn(p, '2030-01-01')]).toEqual([LONDON, TOKYO, TOKYO, LONDON, NEW_YORK]);
    expect(zoneAt(p, at('2027-01-02T14:59:00Z'))).toBe(LONDON);
    expect(zoneAt(p, at('2027-01-02T15:00:00Z'))).toBe(TOKYO);
    expect(zoneAt(p, at('2027-01-10T14:59:00Z'))).toBe(TOKYO);
    expect(zoneAt(p, at('2027-01-10T15:00:00Z'))).toBe(LONDON);
  });
  it('as a list the other person can use', () => {
    const z = zoneSpans(p, at('2027-01-01T00:00:00Z'), at('2027-02-10T00:00:00Z'));
    expect(z.map((s) => [iso(s.start), s.zone])).toEqual([['2027-01-01T00:00Z', LONDON], ['2027-01-02T15:00Z', TOKYO], ['2027-01-10T15:00Z', LONDON], ['2027-02-01T05:00Z', NEW_YORK]]);
    expect(zoneInSpans(z, at('2027-01-05T00:00:00Z'))).toBe(TOKYO);
    expect(zoneInSpans(z, 0)).toBe(LONDON);
    expect(zoneInSpans([], 0)).toBeNull();
  });
});

describe('free times', () => {
  const day: [number, number] = [at('2027-01-09T00:00:00Z'), at('2027-01-10T00:00:00Z')];
  it('weekly + dated − not free − booked, the later statement counts', () => {
    const p = person({ weekly: [weekly({ weekday: 6, start_min: 540, end_min: 1020 })], dates: [dated({ id: 'b', kind: 'busy', start_min: 600, end_min: 720 })] });
    expect(spans(freeSpans(p, 'r', ...day))).toEqual(['2027-01-09T09:00Z/2027-01-09T10:00Z', '2027-01-09T12:00Z/2027-01-09T17:00Z']);
    const later = { ...p, dates: [...p.dates, dated({ id: 'a', start_min: 660, end_min: 720, set_at: '2027-01-02T00:00:00.000Z' })] };
    expect(spans(freeSpans(later, 'r', ...day))).toEqual(['2027-01-09T09:00Z/2027-01-09T10:00Z', '2027-01-09T11:00Z/2027-01-09T17:00Z']);
    expect(spans(freeSpans(later, 'r', ...day, [{ start: at('2027-01-09T13:00:00Z'), end: at('2027-01-09T14:00:00Z') }]))).toEqual([
      '2027-01-09T09:00Z/2027-01-09T10:00Z', '2027-01-09T11:00Z/2027-01-09T13:00Z', '2027-01-09T14:00Z/2027-01-09T17:00Z',
    ]);
  });
  it('an entry for one pair never shows in another', () => {
    const p = person({ weekly: [weekly({ weekday: 6, relationship_id: 'r1' })], dates: [dated({ relationship_id: 'r2' })] });
    expect(spans(freeSpans(p, 'r1', ...day))).toEqual(['2027-01-09T18:00Z/2027-01-09T21:00Z']);
    expect(spans(freeSpans(p, 'r2', ...day))).toEqual(['2027-01-09T10:00Z/2027-01-09T12:00Z']);
    expect(freeSpans(p, null, ...day)).toEqual([]);
    expect([hasSaidWhen(p, 'r1', '2027-01-01'), hasSaidWhen(p, 'r3', '2027-01-01')]).toEqual([true, false]);
  });
  it('whole days are days where they are then; times stay where they were said', () => {
    const p = person({ trips: [trip()], dates: [dated({ start_min: null, end_min: null, start_date: '2027-01-09', end_date: '2027-01-11' })] });
    // From the 9th in Tokyo to the end of the 11th in London.
    expect(spans(freeSpans(p, 'r', at('2027-01-08T00:00:00Z'), at('2027-01-13T00:00:00Z')))).toEqual(['2027-01-08T15:00Z/2027-01-12T00:00Z']);
    const timed = person({ trips: [trip()], dates: [dated()] });
    expect(spans(freeSpans(timed, 'r', at('2027-01-08T00:00:00Z'), at('2027-01-13T00:00:00Z')))).toEqual(['2027-01-09T10:00Z/2027-01-09T12:00Z']);
  });
  it('span arithmetic', () => {
    expect(mergeSpans([{ start: 5, end: 6 }, { start: 1, end: 3 }, { start: 3, end: 4 }, { start: 9, end: 9 }])).toEqual([{ start: 1, end: 4 }, { start: 5, end: 6 }]);
    expect(subtractSpans([{ start: 0, end: 10 }], [{ start: 2, end: 3 }, { start: 8, end: 12 }])).toEqual([{ start: 0, end: 2 }, { start: 3, end: 8 }]);
    expect(intersectSpans([{ start: 0, end: 4 }, { start: 6, end: 9 }], [{ start: 3, end: 7 }])).toEqual([{ start: 3, end: 4 }, { start: 6, end: 7 }]);
  });
});

describe('picking a time', () => {
  it('lessons and stretches across the changes', () => {
    const p = pickTime('2027-03-14', 150, 60, NEW_YORK);
    expect([iso(p.start), p.skipped, p.twice]).toEqual(['2027-03-14T07:30Z', true, false]);
    expect(pickTime('2027-11-07', 90, 60, NEW_YORK).twice).toBe(true);
    expect(spans([pickSpan('2027-03-28', 90, 180, LONDON)!])).toEqual(['2027-03-28T01:00Z/2027-03-28T02:00Z']);
    expect(pickSpan('2027-03-28', 65, 115, LONDON)).toBeNull();
    const s = pickSpan('2027-01-09', 1380, 1440, KATHMANDU)!;
    expect(spanAsEntry(s, KATHMANDU)).toEqual({ start_date: '2027-01-09', start_min: 1380, end_date: '2027-01-09', end_min: 1440 });
    expect(spanAsEntry(s, 'UTC')).toEqual({ start_date: '2027-01-09', start_min: 1035, end_date: '2027-01-09', end_min: 1095 });
  });
  it('a stretch as weekly hours is read on the person\'s own clock that day', () => {
    const s = { start: at('2027-01-05T18:00:00Z'), end: at('2027-01-05T21:00:00Z') };
    expect(spanAsWeekly(person(), s, LONDON)).toEqual({ weekday: 2, start_min: 1080, end_min: 1260 });
    // Shown in Tokyo time on a laptop, still London hours; on a trip in Tokyo, Tokyo hours past midnight.
    expect(spanAsWeekly(person(), s, TOKYO)).toEqual({ weekday: 2, start_min: 1080, end_min: 1260 });
    expect(spanAsWeekly(person({ trips: [trip()] }), { start: at('2027-01-05T14:00:00Z'), end: at('2027-01-05T16:00:00Z') }, LONDON)).toEqual({ weekday: 2, start_min: 1380, end_min: 1500 });
    expect(spanAsWeekly(person({ home_zone: null }), s, KATHMANDU)).toEqual({ weekday: 2, start_min: 1425, end_min: 1605 });
  });
  it('slots start on the half hours of the viewer\'s clock', () => {
    const both = [{ start: at('2027-01-09T10:15:00Z'), end: at('2027-01-09T12:15:00Z') }];
    const s = lessonSlots(both, 60, KATHMANDU, () => LONDON, 0);
    expect(s.map((x) => clockText(wallAt(x.start, KATHMANDU).minutes))).toEqual(['16:00', '16:30', '17:00']);
    // In London the stretch starts at a quarter past: that start, then the half hours; none in the past.
    expect(lessonSlots(both, 60, LONDON, () => null, 0).map((x) => clockText(wallAt(x.start, LONDON).minutes))).toEqual(['10:15', '10:30', '11:00']);
    expect(lessonSlots(both, 60, LONDON, () => null, at('2027-01-09T10:40:00Z')).map((x) => clockText(wallAt(x.start, LONDON).minutes))).toEqual(['11:00']);
    expect(lessonSlots(both, 60, LONDON, () => AUCKLAND, 0)[0].night).toBe(true);
  });
  it('outside whose times', () => {
    const free = [{ start: 0, end: 100 }];
    expect(outsideOf(10, 90, { said: true, free }, { said: true, free })).toEqual([]);
    expect(outsideOf(50, 150, { said: true, free }, { said: false, free: [] })).toEqual(['me']);
    expect(outsideOf(50, 150, { said: true, free }, { said: true, free })).toEqual(['me', 'them']);
  });
});

describe('labels', () => {
  const now = at('2027-01-05T08:00:00Z');
  it('both local times, the other date and the night', () => {
    const t = twoTimes(at('2027-01-05T19:00:00Z'), at('2027-01-05T20:00:00Z'), LONDON, SHANGHAI, 'Ana', now);
    expect(t).toEqual({ mine: 'Today, 19:00–20:00', theirs: '03:00–04:00 Wed for Ana', day_shift: 1, their_night: true, my_night: false });
    expect(twoTimes(at('2027-01-06T00:30:00Z'), at('2027-01-06T01:30:00Z'), SHANGHAI, NEW_YORK, 'Ana', now)).toMatchObject({ mine: 'Tomorrow, 08:30–09:30', theirs: '19:30–20:30 Tue for Ana', day_shift: -1 });
    expect(twoTimes(at('2027-01-09T19:00:00Z'), at('2027-01-09T20:00:00Z'), LONDON, 'Europe/Lisbon', 'Ana', now)).toMatchObject({ mine: 'Sat 9 Jan, 19:00–20:00', theirs: 'same time for Ana' });
    expect(twoTimes(now, now + HOUR_MS, LONDON, null, 'Ana', now).theirs).toBeNull();
    expect(fullTime(at('2027-01-05T19:00:00Z'), at('2027-01-05T20:00:00Z'), KATHMANDU)).toBe('Wed 6 Jan 2027, 00:45–01:45 Kathmandu time');
  });
  it('night', () => {
    const l = (s: string, e: string) => inNight(at(`2027-01-05T${s}:00Z`), at(`2027-01-05T${e}:00Z`), LONDON);
    expect([l('06:59', '08:00'), l('07:00', '08:00'), l('22:00', '23:00'), l('22:01', '23:01')]).toEqual([true, false, false, true]);
  });
  it('names, gaps, weeks, trips', () => {
    expect([zoneCity('Asia/Katmandu'), zoneCity('America/Argentina/Buenos_Aires'), zoneCity('Asia/Saigon')]).toEqual(['Kathmandu', 'Buenos Aires', 'Ho Chi Minh City']);
    expect([aheadText(LONDON, KATHMANDU, now), aheadText(SHANGHAI, NEW_YORK, now), aheadText(LONDON, LONDON, now)]).toEqual(['5 h 45 ahead of you', '13 h behind you', 'same time as you']);
    expect([weekText(weekDates('2027-01-06')), weekText(weekDates('2027-01-01'))]).toEqual(['4–10 Jan', '28 Dec – 3 Jan']);
    expect([tripText('2027-01-03', '2027-01-10', '2027-01-01'), tripText('2027-01-03', '2027-01-10', '2027-01-05'), tripText('2027-01-03', null, '2027-01-05')]).toEqual(['3 Jan – 10 Jan', 'until Sun 10 Jan', 'since 3 Jan']);
  });
  it('weekly hours that differ only in the day are one line', () => {
    const w = [weekly({ id: 'a', weekday: 4 }), weekly({ id: 'b', weekday: 2 }), weekly({ id: 'c', weekday: 2, relationship_id: 'r' }), weekly({ id: 'd', weekday: 3 })];
    expect(groupWeekly(w).map((g) => [weekdaysText(g.map((x) => x.weekday)), g.map((x) => x.id)])).toEqual([['Tue–Thu', ['b', 'd', 'a']], ['Tuesdays', ['c']]]);
    expect([weekdaysText([5, 1]), weekdaysText([1, 2]), weekdaysText([1, 2, 3, 4, 5, 6, 7])]).toEqual(['Mon, Fri', 'Mon, Tue', 'Every day']);
  });
  it('blocks on the grid: midnight, the short day, the hour that happens twice', () => {
    const b = (spansIn: { start: number; end: number }[], date: string, zone: string) => dayBlocks(spansIn, date, zone).map((x) => [x.from_min, x.to_min]);
    const over = [{ start: at('2027-01-05T22:00:00Z'), end: at('2027-01-06T02:00:00Z') }];
    expect([b(over, '2027-01-05', LONDON), b(over, '2027-01-06', LONDON), b(over, '2027-01-07', LONDON)]).toEqual([[[1320, 1440]], [[0, 120]], []]);
    const short = [{ start: edgeAt('2027-03-28', 0, LONDON), end: edgeAt('2027-03-28', 180, LONDON) }];
    expect(b(short, '2027-03-28', LONDON)).toEqual([[0, 180]]);
    // 01:45 (first) → 01:15 (second) lasts half an hour.
    const twice = [{ start: at('2027-10-31T00:45:00Z'), end: at('2027-10-31T01:15:00Z') }];
    expect(b(twice, '2027-10-31', LONDON)).toEqual([[105, 135]]);
  });
});

describe('the travel question', () => {
  const now = at('2027-01-04T09:00:00Z'); // a Monday
  const p = person({ weekly: [weekly()] });
  it('asks nothing at home, or somewhere with the same clock', () => {
    expect(travelQuestion(p, LONDON, now, [])).toBeNull();
    expect(travelQuestion(p, 'Europe/Lisbon', now, [])).toBeNull();
  });
  it('asks once, with what each answer means', () => {
    const q = travelQuestion(p, TOKYO, now, [])!;
    expect(q).toMatchObject({ kind: 'moved', zone: TOKYO, expected: LONDON, trip_id: null, key: 'Europe/London>Asia/Tokyo' });
    expect(q.example).toEqual({ before: 'Tue 18:00–21:00 London time', clock: 'Tue 18:00–21:00', moment: 'Wed 03:00–06:00' });
    expect(travelQuestion(p, TOKYO, now, [q.key])).toBeNull();
    expect(travelQuestion(p, SHANGHAI, now, [q.key])?.kind).toBe('moved');
    // Home again: forgotten, so the next flight to Tokyo is asked about.
    expect([answeredStill(p, TOKYO, now, [q.key]), answeredStill(p, LONDON, now, [q.key])]).toEqual([[q.key], []]);
  });
  it('a planned trip needs no question, except when they are early or already back', () => {
    const planned = { ...p, trips: [trip()] };
    expect(travelQuestion(planned, TOKYO, now, [])).toBeNull();
    expect(travelQuestion(planned, LONDON, now, [])).toMatchObject({ kind: 'back', trip_id: 't' });
    expect(travelQuestion(planned, TOKYO, at('2027-01-01T09:00:00Z'), [])).toMatchObject({ kind: 'early', trip_id: 't' });
    expect(travelQuestion(planned, NEW_YORK, now, [])).toMatchObject({ kind: 'moved', trip_id: 't' });
    expect(travelQuestion(person({ home_zone: null }), LONDON, now, [])).toMatchObject({ kind: 'home', expected: null });
  });
  it('a trip ends at once, whichever way they flew', () => {
    // Home in Tokyo, back from Los Angeles: it is still yesterday there.
    const la = { start_date: '2027-01-01', time_zone: 'America/Los_Angeles' };
    const t = at('2027-01-04T20:00:00Z');
    const end = tripEndsBefore(la, t)!;
    expect(end).toBe('2027-01-03');
    expect(zoneAt({ home_zone: TOKYO, trips: [trip({ ...la, end_date: end })] }, t)).toBe(TOKYO);
    expect(tripEndsBefore({ start_date: dateAt(t, TOKYO), time_zone: TOKYO }, t)).toBeNull();
    // From Tokyo (already the 5th) to Los Angeles (still the 4th): the days don't overlap.
    expect(tripEndsBefore({ start_date: '2027-01-01', time_zone: TOKYO }, t, '2027-01-04')).toBe('2027-01-03');
  });
  it('overlapping trips', () => {
    const ts = [trip(), trip({ id: 'open', start_date: '2027-02-01', end_date: null })];
    expect(overlappingTrip(ts, '2027-01-10', '2027-01-12')?.id).toBe('t');
    expect(overlappingTrip(ts, '2027-01-11', '2027-01-31')).toBeNull();
    expect(overlappingTrip(ts, '2027-01-11', null)?.id).toBe('open');
    expect(overlappingTrip(ts, '2027-01-05', '2027-01-06', 't')).toBeNull();
  });
});
