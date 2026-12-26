/**
 * /calendar and /calendar/:relId: the calendar I share with a tutor or student (docs/CALENDAR.md).
 * With one person it opens at once; with several, a list of them and my own times.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  subtractSpans, addDays, aheadText, clockAt, clockChanges, clockText, dateAt, dateTextFrom, DAY_MS, dayRange, edgeAt, lessonSlots, minutesAhead, MINUTE_MS, spanText, tripAt, wallAt, weekDates, weekdayName, weekdayOf, weekText, zoneAt, zoneCity, zoneTime, dayMonth, sameClock,
  type Span,
} from '@shared/calendar';
import { DEFAULT_LESSON_MINUTES } from '@shared/calls';
import type { LessonRequest } from '../api/calendar';
import type { ScheduledLesson } from '../api/scheduledLessons';
import { useNetwork } from '../contexts/NetworkContext';
import { useCalendarPushes, useDeviceZone, useMyCalendar, usePairCalendar, useRefreshCalendar } from '../hooks/useCalendar';
import { useNow } from '../hooks/useScheduledLessons';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { Avatar } from '../components/tutor/StudentCard';
import { Loading } from '../components/Loading';
import { Toast, useToast } from '../components/Toast';
import { pairModel, type PairModel } from '../components/calendar/model';
import { WeekGrid } from '../components/calendar/WeekGrid';
import { TimeSheet, type TimeIntent } from '../components/calendar/TimeSheet';
import { LessonSheet, RequestCard } from '../components/calendar/Requests';
import { MyTimes } from '../components/calendar/MyTimes';
import { TravelCard } from '../components/calendar/TravelCard';
import { track } from '../services/analytics';
import '../components/tutor/tutor-dashboard.css';
import '../components/calendar/calendar.css';

export function CalendarPage() {
  const { relId } = useParams<{ relId: string }>();
  const { data, error } = useMyCalendar();
  const { isOnline } = useNetwork();
  if (relId) return <PairCalendarPage key={relId} relId={relId} />;
  if (!data) {
    return (
      <Shell title="Lesson calendar">
        {error || !isOnline ? <p className="cal-hint">{isOnline ? error?.message : 'Your calendar opens here once it has loaded with a connection.'}</p> : <Loading />}
      </Shell>
    );
  }
  if (data.pairs.length === 1) return <Navigate to={`/calendar/${data.pairs[0].relationship_id}`} replace />;
  return <Everyone />;
}

function Shell({ title, back, children }: { title: string; back?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="page cal-page">
      <div className="container">
        {back}
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}

/** Several tutors / students: whose calendar? And my own times, which count for all of them. */
function Everyone() {
  const { data } = useMyCalendar();
  const { isOnline } = useNetwork();
  const zone = useDeviceZone();
  const now = useNow(60_000);
  const refresh = useRefreshCalendar();
  const [toast, showToast] = useToast(4000);
  const done = (said: string) => {
    showToast(said);
    void refresh();
  };
  if (!data) return null;
  const today = dateAt(now, zone);
  return (
    <Shell title="Lesson calendar">
      <TravelCard own={data.me} onDone={done} disabled={!isOnline} />
      {data.pairs.length === 0 ? (
        <section className="cal-card">
          <h2>Nobody to plan with yet</h2>
          <p className="cal-hint">A calendar opens for you and each tutor or student you’re connected with.</p>
          <Link to="/connections" className="btn btn-primary">Tutors & connections</Link>
        </section>
      ) : (
        <ul className="cal-people" data-testid="calendar-people">
          {data.pairs.map((p) => {
            const at = p.next_lesson_at ? Date.parse(p.next_lesson_at) : null;
            return (
              <li key={p.relationship_id}>
                <Link to={`/calendar/${p.relationship_id}`}>
                  <Avatar name={p.name} email={null} picture_url={p.picture_url} />
                  <span>
                    <strong>{p.name}</strong>
                    <small>
                      {p.zone ? `${clockAt(now, p.zone)} there now` : p.my_role === 'tutor' ? 'Your student' : 'Your tutor'}
                      {at ? ` · next lesson ${dateTextFrom(dateAt(at, zone), today)} ${clockAt(at, zone)}` : ''}
                    </small>
                  </span>
                  {p.awaiting_me > 0 && <em className="cal-badge">{p.awaiting_me} to answer</em>}
                  <i aria-hidden="true">›</i>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <MyTimes own={data.me} pairs={data.pairs} deviceZone={zone} disabled={!isOnline} onDone={done} />
      <Toast message={toast} />
    </Shell>
  );
}

type OpenSheet = { kind: 'time'; span: Span; intent: TimeIntent } | { kind: 'lesson'; lesson: ScheduledLesson } | null;

function PairCalendarPage({ relId }: { relId: string }) {
  const navigate = useNavigate();
  const { isOnline } = useNetwork();
  const deviceZone = useDeviceZone();
  const wide = useMediaQuery('(min-width: 900px)');
  const now = useNow(60_000);
  const own = useMyCalendar().data;
  const refresh = useRefreshCalendar();
  useCalendarPushes();
  /** Looking at a trip's weeks on the clock there instead of on the device's. */
  const [otherZone, setOtherZone] = useState<string | null>(null);
  const zone = otherZone ?? deviceZone;
  const today = dateAt(now, zone);
  const [day, setDay] = useState(today);
  const week = weekDates(day);
  const thisMonday = weekDates(today)[0];
  const { data, error, loading } = usePairCalendar(relId, week[0], thisMonday, deviceZone);
  const model = useMemo(() => (data ? pairModel(data) : null), [data]);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  /** The next tap on the grid answers this. */
  const [picking, setPicking] = useState<TimeIntent | null>(null);
  const [toast, showToast] = useToast(4000);

  const opened = !!model;
  const role = model?.role;
  useEffect(() => {
    if (opened) track('calendar.open', { role, layout: wide ? 'week' : 'day', offline: !isOnline });
    // Once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const several = (own?.pairs.length ?? 0) > 1;
  const back = several ? <Link to="/calendar" className="back-link">‹ Everyone</Link> : <button type="button" className="back-link back-link-button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/more/lessons'))}>‹ Back</button>;
  if (!model) {
    const gone = error?.status === 404;
    return (
      <Shell title="Lesson calendar" back={back}>
        {gone ? (
          <section className="cal-card" data-testid="calendar-gone">
            <h2>This calendar isn’t there</h2>
            <p className="cal-hint">It belongs to two people who are connected. When that ends, so does the calendar.</p>
            <Link to="/calendar" className="btn btn-secondary">Lesson calendar</Link>
          </section>
        ) : loading ? <Loading /> : (
          <p className="cal-hint">{isOnline ? error?.message ?? 'Could not load the calendar.' : 'No connection, and this week isn’t kept on this device.'}</p>
        )}
      </Shell>
    );
  }

  const readOnly = !isOnline;
  const done = (said: string) => {
    setSheet(null);
    setPicking(null);
    showToast(said);
    void refresh();
  };
  const weekSpan: Span = { start: dayRange(week[0], zone).start, end: dayRange(week[6], zone).end };
  const choose = (span: Span) => {
    // Answering or moving keeps the lesson's length wherever it is dropped.
    const length = picking?.kind === 'suggest' ? picking.request.duration_minutes : picking?.kind === 'move' ? picking.lesson.duration_minutes : null;
    setSheet({ kind: 'time', span: length ? { start: span.start, end: span.start + length * MINUTE_MS } : span, intent: picking ?? { kind: 'any' } });
  };
  const suggest = (request: LessonRequest) => setSheet({ kind: 'time', span: { start: Date.parse(request.starts_at), end: Date.parse(request.ends_at) }, intent: { kind: 'suggest', request } });
  const move = (lesson: ScheduledLesson) => setSheet({ kind: 'time', span: { start: Date.parse(lesson.starts_at), end: Date.parse(lesson.ends_at) }, intent: { kind: 'move', lesson } });
  const onDayStrip = (d: string) => setDay(d);
  const requests = [...model.data.requests].sort((a, b) => Number(b.awaiting_me) - Number(a.awaiting_me));

  return (
    <div className="page cal-page">
      <div className="container cal-container">
        {back}
        <header className="cal-top">
          <Avatar name={model.data.them.name} email={null} picture_url={model.data.them.picture_url} />
          <div>
            <h1>You and {model.name}</h1>
            <ZoneLine model={model} zone={zone} now={now} />
          </div>
        </header>
        {readOnly && <p className="cal-offline" role="status">No connection. This is the last copy; changing anything needs one.</p>}
        {own && <TravelCard own={own.me} onDone={done} disabled={readOnly} />}

        <div className="cal-layout">
          <div className="cal-main">
            {requests.length > 0 && !wide && <RequestList {...{ requests, model, zone, readOnly, suggest, done }} />}
            {!wide && <SuitsBoth model={model} span={weekSpan} zone={zone} now={now} onPick={(s) => choose(s)} readOnly={readOnly} few />}
            {picking && (
              <div className="cal-picking" role="status">
                <span>Tap the new time on the calendar.</span>
                <button type="button" className="btn-link" onClick={() => setPicking(null)}>Stop</button>
              </div>
            )}
            <div className="cal-bar">
              <button type="button" onClick={() => setDay(addDays(day, -7))} aria-label="The week before" data-testid="week-back">‹</button>
              <strong aria-live="polite">{weekText(week)}</strong>
              <button type="button" onClick={() => setDay(addDays(day, 7))} aria-label="The week after" data-testid="week-next">›</button>
              {!week.includes(today) && <button type="button" className="cal-bar-today" onClick={() => setDay(today)}>Today</button>}
              <Legend name={model.name} />
            </div>
            <WeekNotes model={model} span={weekSpan} zone={zone} deviceZone={deviceZone} trips={own?.me} otherZone={otherZone} setOtherZone={setOtherZone} />
            {!wide && <DayStrip days={week} day={day} today={today} model={model} zone={zone} onDay={onDayStrip} />}
            <WeekGrid
              model={model}
              days={wide ? week : [day]}
              zone={zone}
              now={now}
              chosen={sheet?.kind === 'time' ? sheet.span : null}
              onChoose={choose}
              onLesson={(lesson) => setSheet({ kind: 'lesson', lesson })}
              onRequest={(r) => document.getElementById(`request-${r.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })}
              readOnly={readOnly}
            />
            {!readOnly && <p className="cal-hint cal-how">{wide ? 'Click or drag to choose a time.' : 'Tap a time, or hold and drag for a longer one.'}</p>}
          </div>
          <aside className="cal-side">
            {wide && requests.length > 0 && <RequestList {...{ requests, model, zone, readOnly, suggest, done }} />}
            {wide && <SuitsBoth model={model} span={weekSpan} zone={zone} now={now} onPick={(s) => choose(s)} readOnly={readOnly} />}
            {own && <MyTimes own={own.me} pairs={own.pairs} deviceZone={deviceZone} disabled={readOnly} onDone={done} />}
          </aside>
        </div>
      </div>

      {sheet?.kind === 'time' && own && (
        <TimeSheet
          key={`${sheet.span.start}:${sheet.intent.kind}`}
          model={model}
          own={own.me}
          pairCount={own.pairs.length}
          initial={sheet.span}
          intent={sheet.intent}
          zone={zone}
          onClose={() => setSheet(null)}
          onPickOnGrid={sheet.intent.kind === 'any' ? undefined : () => { setPicking(sheet.intent); setSheet(null); }}
          onDone={done}
        />
      )}
      {sheet?.kind === 'lesson' && <LessonSheet lesson={sheet.lesson} model={model} zone={zone} disabled={readOnly} onMove={move} onClose={() => setSheet(null)} onDone={done} />}
      <Toast message={toast} />
    </div>
  );
}

function RequestList({ requests, model, zone, readOnly, suggest, done }: { requests: LessonRequest[]; model: PairModel; zone: string; readOnly: boolean; suggest: (r: LessonRequest) => void; done: (said: string) => void }) {
  return (
    <section className="cal-reqs" aria-label="Lesson times to agree on">
      {requests.map((r) => (
        <div key={`${r.id}:${r.rev}`} id={`request-${r.id}`}>
          <RequestCard request={r} model={model} zone={zone} disabled={readOnly} onSuggest={suggest} onDone={done} />
        </div>
      ))}
    </section>
  );
}

/** "Times are in London time. Ana is in Shanghai: 03:12 now, 8 h ahead of you." */
function ZoneLine({ model, zone, now }: { model: PairModel; zone: string; now: number }) {
  const theirs = model.theirZone(now);
  return (
    <p className="cal-zone" data-testid="calendar-zone-line">
      Shown in <strong>{zoneTime(zone)}</strong>.{' '}
      {theirs ? (sameClock(theirs, zone, now) ? `${model.name} has the same time.` : `${model.name}: ${clockAt(now, theirs)} now in ${zoneCity(theirs)}, ${aheadText(zone, theirs, now)}.`) : `${model.name}’s time zone isn’t known yet.`}
    </p>
  );
}

function Legend({ name }: { name: string }) {
  return (
    <span className="cal-legend" aria-hidden="true">
      <i className="cal-key cal-key-me" /> You
      <i className="cal-key cal-key-them" /> {name}
      <i className="cal-key cal-key-both" /> Both
    </span>
  );
}

/** What is different this week: a clock change on either side, a trip. */
function WeekNotes({ model, span, zone, deviceZone, trips, otherZone, setOtherZone }: { model: PairModel; span: Span; zone: string; deviceZone: string; trips: Parameters<typeof zoneAt>[0] | undefined; otherZone: string | null; setOtherZone: (z: string | null) => void }) {
  const notes: string[] = [];
  const day = (ms: number, z: string) => `${weekdayName(weekdayOf(dateAt(ms, z)))} ${dayMonth(dateAt(ms, z))}`;
  for (const c of clockChanges(zone, span.start, span.end)) notes.push(`Your clocks go ${c.minutes > 0 ? 'forward' : 'back'} ${spanText(c.minutes)} on ${day(c.at, zone)}.`);
  const theirs = model.theirZone(span.start);
  if (theirs && theirs !== zone) for (const c of clockChanges(theirs, span.start, span.end)) {
    const gap = minutesAhead(zone, theirs, c.at + MINUTE_MS);
    notes.push(`${model.name}’s clocks go ${c.minutes > 0 ? 'forward' : 'back'} ${spanText(c.minutes)} on ${day(c.at, theirs)}${gap ? `: ${spanText(gap)} ${gap > 0 ? 'ahead of' : 'behind'} you from then` : ''}.`);
  }
  // A trip of theirs: said for the weeks it touches. The day is the later one of the two places.
  const thereNow = model.theirZone(Date.now());
  const lastDay = dateAt(span.end - 1, zone);
  const moves = model.theirZones.flatMap((z, i) => {
    if (!i || !z.zone || z.start <= span.start || z.start >= span.end) return [];
    const [a, b] = [dateAt(z.start, model.theirZones[i - 1].zone ?? z.zone), dateAt(z.start, z.zone)];
    const date = a > b ? a : b;
    // A flight home in the week's last hours is next week's news.
    return date > lastDay ? [] : [{ zone: z.zone, date }];
  });
  if (theirs && thereNow && theirs !== thereNow) notes.push(`${model.name} is in ${zoneCity(theirs)} ${moves.length ? 'at first' : 'this week'}.`);
  for (const m of moves) notes.push(`${model.name} is in ${zoneCity(m.zone)} from ${weekdayName(weekdayOf(m.date))} ${dayMonth(m.date)}.`);
  // Where I plan to be in the middle of the week, when that isn't where this device is.
  const middle = (span.start + span.end) / 2;
  const there = trips && tripAt(trips.trips, middle)?.time_zone;
  const elsewhere = there && !sameClock(there, deviceZone, middle) ? there : null;
  useEffect(() => {
    if (otherZone && otherZone !== elsewhere) setOtherZone(null);
  }, [otherZone, elsewhere, setOtherZone]);
  if (!notes.length && !elsewhere) return null;
  return (
    <div className="cal-notes" data-testid="calendar-notes">
      {notes.map((n) => <p key={n}>🕑 {n}</p>)}
      {elsewhere && (
        <p>
          ✈ You’ll be in {zoneCity(elsewhere)}. Times below are in {zoneTime(zone)}.{' '}
          <button type="button" className="btn-link" onClick={() => setOtherZone(otherZone ? null : elsewhere)} data-testid="calendar-switch-zone">Show {zoneTime(otherZone ? deviceZone : elsewhere)}</button>
        </p>
      )}
    </div>
  );
}

/** The week on a phone: a day each, with a mark for time you share and for a lesson. */
function DayStrip({ days, day, today, model, zone, onDay }: { days: string[]; day: string; today: string; model: PairModel; zone: string; onDay: (d: string) => void }) {
  return (
    <div className="cal-strip" role="group" aria-label="Days">
      {days.map((d) => {
        const r = { start: edgeAt(d, 0, zone), end: edgeAt(d, 1440, zone) };
        const has = (s: Span[]) => s.some((x) => x.start < r.end && x.end > r.start);
        const [lesson, both, mine] = [has(model.lessons), has(model.both), has(model.mine)];
        return (
          <button key={d} type="button" aria-pressed={d === day} className={d === today ? 'cal-today' : ''} onClick={() => onDay(d)} aria-label={`${weekdayName(weekdayOf(d), true)} ${dayMonth(d)}${lesson ? ', lesson' : ''}${both ? ', both free' : mine ? ', you are free' : ''}`} data-testid={`day-${d}`}>
            <span>{weekdayName(weekdayOf(d))}</span>
            <strong>{Number(d.slice(8))}</strong>
            <i className={lesson ? 'cal-dot-lesson' : both ? 'cal-dot-both' : mine ? 'cal-dot-me' : ''} />
          </button>
        );
      })}
    </div>
  );
}

/** The quickest way to a lesson: this week's times that are free for both, out of anyone's night. */
function SuitsBoth({ model, span, zone, now, onPick, readOnly, few = false }: { model: PairModel; span: Span; zone: string; now: number; onPick: (s: Span) => void; readOnly: boolean; few?: boolean }) {
  const [all, setAll] = useState(false);
  // This week means the next seven days: on a Saturday the useful times are after the weekend.
  const thisWeek = now >= span.start && now < span.end;
  const until = thisWeek ? now + 7 * DAY_MS : span.end;
  // A time already asked about is answered above, not offered again.
  const inWeek = subtractSpans(model.both, model.requests).map((s) => ({ start: Math.max(s.start, span.start), end: Math.min(s.end, until) })).filter((s) => s.end > s.start);
  const slots = lessonSlots(inWeek, DEFAULT_LESSON_MINUTES, zone, model.theirZone, now);
  // One a stretch first: the starts half an hour apart are for whoever opens the list.
  const byDay = new Map<string, typeof slots>();
  for (const s of slots) byDay.set(dateAt(s.start, zone), [...(byDay.get(dateAt(s.start, zone)) ?? []), s]);
  const verb = model.role === 'tutor' ? 'Book' : 'Ask for';
  if (!slots.length) {
    const missing = !model.data.me.said ? 'Say when you’re free: choose a time on the calendar, or add your weekly hours.' : !model.data.them.said ? `${model.name} hasn’t shared free times yet. You can still ${model.role === 'tutor' ? 'book' : 'ask for'} any time.` : `No hour ${thisWeek ? 'in the next seven days' : 'this week'} when you’re both free.`;
    return <section className="cal-card cal-suits"><h2>Times that suit you both</h2><p className="cal-hint" data-testid="suits-none">{missing}</p></section>;
  }
  const days = [...byDay.entries()];
  return (
    <section className="cal-card cal-suits" data-testid="suits-both">
      <h2>Times that suit you both</h2>
      {days.slice(0, all ? 7 : few ? 2 : 3).map(([d, list]) => (
        <div key={d} className="cal-suits-day">
          <strong>{dateTextFrom(d, dateAt(now, zone))}</strong>
          <div>
            {(all ? list : list.filter((_, i) => i % 2 === 0).slice(0, few ? 3 : 4)).map((s) => {
              const theirs = model.theirZone(s.start);
              return (
                <button key={s.start} type="button" disabled={readOnly} onClick={() => onPick(s)} aria-label={`${verb} ${model.say(s, zone, now).mine}, ${model.say(s, zone, now).theirs ?? ''}${s.night ? ', in the night' : ''}`} data-testid="suits-slot">
                  <strong>{clockText(wallAt(s.start, zone).minutes)}</strong>
                  {theirs && !sameClock(theirs, zone, s.start) && <span>{clockAt(s.start, theirs)}{s.night ? ' 🌙' : ''}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {(all || days.length > (few ? 2 : 3) || days.some(([, l]) => l.length > 1)) && <button type="button" className="btn-link" onClick={() => setAll(!all)}>{all ? 'Fewer' : 'All of them'}</button>}
    </section>
  );
}

