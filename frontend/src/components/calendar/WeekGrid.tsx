/**
 * The week (or one day on a phone) as a grid: my free times on the left of each day, theirs on the
 * right, and where they meet one band across both. Two rulers: my clock and theirs.
 *
 * Choosing a time: click or tap (an hour), drag with a mouse, press-and-hold then drag on a touch
 * screen (a plain swipe scrolls), or the keyboard: arrows move, Shift + ↓ / ↑ makes it longer or
 * shorter, Enter chooses.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  clockChanges, clockText, DAY_MINUTES, dateText, dayBlocks, dayMonth, dayRange, instantAt, NIGHT_END_MIN, NIGHT_START_MIN, overlapsSpan, pickSpan, rangeClock, wallAt, weekdayName, weekdayOf, zoneCity,
  type Span,
} from '@shared/calendar';
import type { LessonRequest } from '../../api/calendar';
import type { ScheduledLesson } from '../../api/scheduledLessons';
import type { PairModel } from './model';

export const HOUR_PX = 48;
const STEP = 30;
const HOLD_MS = 350;
const px = (min: number) => (min / 60) * HOUR_PX;

interface Selection {
  date: string;
  from: number;
  to: number;
}

export function WeekGrid({ model, days, zone, now, chosen, onChoose, onLesson, onRequest, readOnly }: {
  model: PairModel;
  days: string[];
  zone: string;
  now: number;
  /** The time the open sheet is about. */
  chosen: Span | null;
  onChoose: (span: Span) => void;
  onLesson: (lesson: ScheduledLesson) => void;
  onRequest: (request: LessonRequest) => void;
  readOnly: boolean;
}) {
  const [drag, setDrag] = useState<Selection | null>(null);
  const [cursor, setCursor] = useState<Selection>({ date: days[0], from: 18 * 60, to: 19 * 60 });
  const [focused, setFocused] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: number; date: string; anchor: number; x: number; y: number; column: HTMLElement; timer: number; dragging: boolean; touch: boolean } | null>(null);
  const today = wallAt(now, zone);
  const { name } = model;

  // Open on what there is to see: the earliest free time or lesson of these days, else the morning.
  const firstKey = `${days[0]}:${days.length}:${zone}`;
  const scrolledFor = useRef('');
  useLayoutEffect(() => {
    if (scrolledFor.current === firstKey || !scroller.current) return;
    scrolledFor.current = firstKey;
    const starts = days.flatMap((d) => dayBlocks([...model.both, ...model.lessons, ...model.requests], d, zone).map((b) => b.from_min));
    const any = starts.length ? starts : days.flatMap((d) => dayBlocks([...model.mine, ...model.theirs], d, zone).map((b) => b.from_min));
    scroller.current.scrollTop = px(Math.max(0, (any.length ? Math.min(...any) : 8 * 60) - 60));
    setCursor((c) => ({ ...c, date: days.includes(today.date) ? today.date : days[0] }));
  }, [firstKey, days, zone, model, today.date]);

  // Holding then dragging must not scroll the page away under the finger.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const stop = (e: TouchEvent) => {
      if (press.current?.dragging) e.preventDefault();
    };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);

  const choose = (s: Selection) => {
    const span = pickSpan(s.date, s.from, s.to, zone);
    if (span) onChoose(span);
  };
  const minuteAt = (column: HTMLElement, clientY: number) => Math.max(0, Math.min(DAY_MINUTES - STEP, Math.floor((((clientY - column.getBoundingClientRect().top) / HOUR_PX) * 60) / STEP) * STEP));
  const selectionTo = (p: NonNullable<typeof press.current>, y: number): Selection => {
    const m = minuteAt(p.column, y);
    return { date: p.date, from: Math.min(p.anchor, m), to: Math.max(p.anchor, m) + STEP };
  };
  const onDown = (e: React.PointerEvent<HTMLDivElement>, date: string) => {
    if (readOnly || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const column = e.currentTarget;
    const p = { id: e.pointerId, date, anchor: minuteAt(column, e.clientY), x: e.clientX, y: e.clientY, column, timer: 0, dragging: false, touch: e.pointerType !== 'mouse' };
    if (p.touch) {
      p.timer = window.setTimeout(() => {
        p.dragging = true;
        navigator.vibrate?.(12);
        setDrag({ date, from: p.anchor, to: p.anchor + STEP });
      }, HOLD_MS);
    }
    press.current = p;
  };
  const onMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.dragging) {
      if (Math.abs(e.clientY - p.y) < 6 && Math.abs(e.clientX - p.x) < 6) return;
      if (p.touch) return cancel();
      p.dragging = true;
      p.column.setPointerCapture(p.id);
    }
    setDrag(selectionTo(p, e.clientY));
  };
  const onUp = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    window.clearTimeout(p.timer);
    press.current = null;
    setDrag(null);
    if (p.dragging) choose(selectionTo(p, e.clientY));
    else choose({ date: p.date, from: Math.min(p.anchor, DAY_MINUTES - 60), to: Math.min(p.anchor, DAY_MINUTES - 60) + 60 });
  };
  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
    setDrag(null);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    setFocused(true);
    const i = Math.max(0, days.indexOf(cursor.date));
    const move = (by: number) => setCursor((c) => (c.from + by < 0 || c.to + by > DAY_MINUTES ? c : { ...c, from: c.from + by, to: c.to + by }));
    if (e.key === 'ArrowDown' && e.shiftKey) setCursor((c) => ({ ...c, to: Math.min(DAY_MINUTES, c.to + STEP) }));
    else if (e.key === 'ArrowUp' && e.shiftKey) setCursor((c) => ({ ...c, to: Math.max(c.from + STEP, c.to - STEP) }));
    else if (e.key === 'ArrowDown') move(STEP);
    else if (e.key === 'ArrowUp') move(-STEP);
    else if (e.key === 'ArrowRight') setCursor((c) => ({ ...c, date: days[Math.min(days.length - 1, i + 1)] }));
    else if (e.key === 'ArrowLeft') setCursor((c) => ({ ...c, date: days[Math.max(0, i - 1)] }));
    else if ((e.key === 'Enter' || e.key === ' ') && !readOnly) choose({ ...cursor, date: days[i] });
    else return;
    e.preventDefault();
  };
  // Keep the keyboard's place in view.
  useEffect(() => {
    const el = scroller.current;
    if (!focused || !el) return;
    if (px(cursor.from) < el.scrollTop) el.scrollTop = px(cursor.from) - 12;
    else if (px(cursor.to) > el.scrollTop + el.clientHeight - 60) el.scrollTop = px(cursor.to) - el.clientHeight + 72;
  }, [cursor, focused]);
  const cursorDate = days.includes(cursor.date) ? cursor.date : days[0];
  const cursorSpan = pickSpan(cursorDate, cursor.from, cursor.to, zone);
  const cursorSays = cursorSpan ? `${model.say(cursorSpan, zone, now).mine}. ${model.say(cursorSpan, zone, now).theirs ?? ''}. ${describe(model, cursorSpan)}` : 'The clocks skip this time';

  // Their ruler is read off the middle of these days; a change of the difference in between is said above the grid.
  const middle = days[Math.floor(days.length / 2)];
  const rulers = useMemo(
    () =>
      Array.from({ length: 24 }, (_, h) => {
        const at = instantAt(middle, h * 60, zone);
        const theirs = model.theirZone(at);
        const w = theirs ? wallAt(at, theirs) : null;
        return { h, theirs: w && { text: clockText(w.minutes), night: w.minutes >= NIGHT_START_MIN || w.minutes < NIGHT_END_MIN, day: w.date !== middle ? weekdayName(weekdayOf(w.date)) : null } };
      }),
    [middle, zone, model]
  );

  return (
    <div className={`cal-grid ${days.length === 1 ? 'cal-grid-day' : ''}`}>
      <div className="cal-scroll" ref={scroller}>
        <div className="cal-head" aria-hidden={days.length === 1}>
          <div className="cal-ruler-head">
            <span>You</span>
            <span title={name}>{name}</span>
          </div>
          {days.length > 1 &&
            days.map((d) => (
              <div key={d} className={`cal-day-head ${d === today.date ? 'cal-today' : ''}`}>
                <span>{weekdayName(weekdayOf(d))}</span>
                <strong>{d.slice(8).replace(/^0/, '')}</strong>
              </div>
            ))}
        </div>
        <div
          className="cal-body"
          style={{ height: px(DAY_MINUTES) }}
          tabIndex={0}
          role="group"
          aria-label={`Calendar, ${days.length === 1 ? dateText(days[0]) : `${dayMonth(days[0])} to ${dayMonth(days[6])}`}, ${zoneCity(zone)} time. Arrow keys move, Shift with up or down changes the length, Enter chooses.`}
          onKeyDown={onKey}
          onFocus={(e) => setFocused(e.target === e.currentTarget && e.currentTarget.matches(':focus-visible'))}
          onBlur={() => setFocused(false)}
          data-testid="calendar-grid"
        >
          <span className="cal-sr" aria-live="polite">{focused ? cursorSays : ''}</span>
          <div className="cal-ruler" aria-hidden="true">
            {rulers.map(({ h, theirs }) => (
              <div key={h} className="cal-ruler-hour" style={{ top: px(h * 60) }}>
                <span>{h === 0 ? '' : clockText(h * 60)}</span>
                <span className={theirs?.night ? 'cal-ruler-night' : ''}>
                  {h === 0 ? '' : theirs?.text}
                  {theirs?.day && theirs.text < '01:00' && h > 0 && <em>{theirs.day}</em>}
                </span>
              </div>
            ))}
          </div>
          {days.map((d) => {
            const day = dayRange(d, zone);
            const change = clockChanges(zone, day.start, day.end)[0];
            const sel = drag?.date === d ? drag : null;
            const isToday = d === today.date;
            return (
              <div
                key={d}
                className={`cal-col ${isToday ? 'cal-col-today' : ''} ${readOnly ? 'cal-col-ro' : ''}`}
                onPointerDown={(e) => onDown(e, d)}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={cancel}
                onContextMenu={(e) => press.current?.touch && e.preventDefault()}
                data-testid={`calendar-day-${d}`}
              >
                <div className="cal-night" style={{ top: 0, height: px(NIGHT_END_MIN) }} />
                <div className="cal-night" style={{ top: px(NIGHT_START_MIN), bottom: 0 }} />
                {dayBlocks(model.mine, d, zone).map((b) => (
                  <Lane key={`m${b.start}`} who="me" from={b.from_min} to={b.to_min} label="You" />
                ))}
                {dayBlocks(model.theirs, d, zone).map((b) => (
                  <Lane key={`t${b.start}`} who="them" from={b.from_min} to={b.to_min} label={name} />
                ))}
                {dayBlocks(model.both, d, zone).map((b) => (
                  <div key={`b${b.start}`} className="cal-block cal-both" style={{ top: px(b.from_min), height: px(b.to_min - b.from_min) }} data-testid="calendar-both">
                    <strong>Both free</strong>
                    <span>{rangeClock(b.start, b.end, zone)}</span>
                  </div>
                ))}
                {d < today.date && <div className="cal-past" style={{ height: '100%' }} />}
                {isToday && <div className="cal-past" style={{ height: px(today.minutes) }} />}
                {change && change.minutes > 0 && (
                  <div className="cal-gap" style={{ top: px(wallAt(change.at, zone).minutes - change.minutes), height: px(change.minutes) }} title="The clocks skip this time">
                    clocks go forward
                  </div>
                )}
                {dayBlocks(model.others, d, zone).map((b) => (
                  <div key={`o${b.start}`} className="cal-block cal-other" style={{ top: px(b.from_min), height: px(b.to_min - b.from_min) }}>
                    <strong>{b.source.name}</strong>
                    {days.length === 1 && <span>{rangeClock(b.source.start, b.source.end, zone)}</span>}
                  </div>
                ))}
                {dayBlocks(model.requests, d, zone).map((b) => (
                  <button key={`r${b.source.request.id}`} type="button" className="cal-block cal-request" style={{ top: px(b.from_min), height: px(b.to_min - b.from_min) }} onClick={() => onRequest(b.source.request)}>
                    <strong>{b.source.request.awaiting_me ? `${name} asks` : 'You asked'}</strong>
                    <span>{rangeClock(b.source.start, b.source.end, zone)}</span>
                  </button>
                ))}
                {dayBlocks(model.lessons, d, zone).map((b) => (
                  <button
                    key={`l${b.source.lesson.id}`}
                    type="button"
                    className="cal-block cal-lesson"
                    style={{ top: px(b.from_min), height: px(b.to_min - b.from_min) }}
                    onClick={() => onLesson(b.source.lesson)}
                    aria-label={`Lesson with ${name}, ${model.say(b.source, zone, now).mine}`}
                    data-testid="calendar-lesson"
                  >
                    <strong>Lesson</strong>
                    <span>{rangeClock(b.source.start, b.source.end, zone)}</span>
                  </button>
                ))}
                {chosen && dayBlocks([chosen], d, zone).map((b) => <div key="chosen" className="cal-block cal-chosen" style={{ top: px(b.from_min), height: px(b.to_min - b.from_min) }} />)}
                {sel && (
                  <div className="cal-block cal-chosen cal-dragging" style={{ top: px(sel.from), height: px(sel.to - sel.from) }}>
                    <strong>{`${clockText(sel.from)}–${sel.to === DAY_MINUTES ? '24:00' : clockText(sel.to)}`}</strong>
                  </div>
                )}
                {focused && cursorDate === d && <div className="cal-block cal-cursor" style={{ top: px(cursor.from), height: px(cursor.to - cursor.from) }} data-testid="calendar-cursor" />}
                {isToday && <div className="cal-now" style={{ top: px(today.minutes) }} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Lane({ who, from, to, label }: { who: 'me' | 'them'; from: number; to: number; label: string }) {
  return (
    <div className={`cal-block cal-free cal-free-${who}`} style={{ top: px(from), height: px(to - from) }} data-testid={`calendar-free-${who}`}>
      {to - from >= 30 && <span>{label}</span>}
    </div>
  );
}

/** "You are both free", for whoever can't see the colours. */
export function describe(m: PairModel, s: Span): string {
  const lesson = m.lessons.some((l) => overlapsSpan([l], s.start, s.end));
  if (lesson) return 'There is a lesson then';
  const inside = (spans: Span[]) => spans.some((f) => f.start <= s.start && f.end >= s.end);
  const [me, them] = [inside(m.mine), inside(m.theirs)];
  if (me && them) return 'You are both free';
  if (!me && !them && m.data.me.said && m.data.them.said) return 'Neither of you is free for all of it';
  const theirs = m.data.them.said ? (them ? `${m.name} is free` : `${m.name} isn’t free`) : `${m.name} hasn’t shared free times yet`;
  return `${me ? 'You are free' : m.data.me.said ? 'You aren’t free' : 'You haven’t shared free times yet'}; ${theirs}`;
}
