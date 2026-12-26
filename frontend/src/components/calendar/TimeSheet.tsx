/**
 * What to do with a time: say I'm free (or not) then, book it, ask for it, suggest it, or move a
 * lesson to it. One sheet for all of these, with the time in both places at the top.
 */
import { useState } from 'react';
import { clockText, DAY_MINUTES, inNight, instantAt, isDateKey, parseClock, resolveWall, spanAsWeekly, wallAt, weekdayName, zoneTime, type Span } from '@shared/calendar';
import { DEFAULT_LESSON_MINUTES, MAX_LESSON_MINUTES, MAX_WEEKLY_REPEAT, MIN_LESSON_MINUTES } from '@shared/calls';
import { addDate, addWeekly, askForLesson, bookLesson, CalendarApiError, moveLesson, suggestTime, type LessonRequest, type OwnCalendar } from '../../api/calendar';
import { deviceTimeZone, type ScheduledLesson } from '../../api/scheduledLessons';
import { lessonLength } from '../lessons/lessonFormat';
import { Sheet } from './Sheet';
import { describe } from './WeekGrid';
import { checkTime, type PairModel } from './model';

export type TimeIntent = { kind: 'any' } | { kind: 'suggest'; request: LessonRequest } | { kind: 'move'; lesson: ScheduledLesson };

export function TwoTimesLines({ model, span, zone, size = 'md' }: { model: PairModel; span: Span; zone: string; size?: 'md' | 'lg' }) {
  const t = model.say(span, zone);
  return (
    <div className={`cal-two cal-two-${size}`} data-testid="calendar-two-times">
      <strong>{t.mine}</strong>
      {t.theirs ? <span>{t.theirs}</span> : <span>{model.name}’s time zone isn’t known yet</span>}
      {(t.their_night || t.day_shift !== 0) && (
        <span className="cal-flags">
          {t.their_night && <em className="cal-flag cal-flag-night">🌙 Night for {model.name}</em>}
          {t.day_shift !== 0 && <em className="cal-flag">{t.day_shift > 0 ? 'The next day' : 'The day before'} there</em>}
        </span>
      )}
    </div>
  );
}

export function TimeSheet({ model, own, pairCount, initial, intent, zone, onClose, onPickOnGrid, onDone }: {
  model: PairModel;
  own: OwnCalendar;
  pairCount: number;
  initial: Span;
  intent: TimeIntent;
  zone: string;
  onClose: () => void;
  /** Close, and let the next tap on the grid fill this in. */
  onPickOnGrid?: () => void;
  onDone: (said: string) => void;
}) {
  const start0 = wallAt(initial.start, zone);
  const [date, setDate] = useState(start0.date);
  const [from, setFrom] = useState(clockText(start0.minutes));
  const [to, setTo] = useState(clockText(wallAt(initial.end, zone).minutes));
  const [note, setNote] = useState('');
  const [repeat, setRepeat] = useState(1);
  const [onlyPair, setOnlyPair] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The server says it is outside our free times (the copy here was old). */
  const [serverOutside, setServerOutside] = useState(false);

  const now = Date.now();
  const [f, t] = [parseClock(from), parseClock(to)];
  const valid = isDateKey(date) && f !== null && t !== null && f < DAY_MINUTES;
  const wall = valid ? resolveWall(date, f, zone) : null;
  const span: Span | null = valid && wall ? { start: wall.at, end: instantAt(date, t > f ? t : t + DAY_MINUTES, zone) } : null;
  const minutes = span ? Math.round((span.end - span.start) / 60_000) : 0;
  const lessonOk = minutes >= MIN_LESSON_MINUTES && minutes <= MAX_LESSON_MINUTES;
  const except = intent.kind === 'move' ? intent.lesson.id : intent.kind === 'suggest' ? intent.request.lesson_id : null;
  const check = span ? checkTime(model, span, now, except) : null;
  const outside = !!check && (check.outside.length > 0 || serverOutside);
  const { name, role } = model;
  const iAmFree = !!span && model.mine.some((s) => s.start <= span.start && s.end >= span.end);

  const act = async (fn: () => Promise<unknown>, said: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone(said);
    } catch (err) {
      if (err instanceof CalendarApiError && err.code === 'outside_free_times') setServerOutside(true);
      else setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  };
  const lessonBody = (s: Span) => ({ starts_at: new Date(s.start).toISOString(), duration_minutes: minutes, note: note.trim() || null, time_zone: zone, device_zone: deviceTimeZone(), ...(outside ? { outside_ok: true } : {}) });
  const goLesson = () => {
    if (!span) return;
    if (intent.kind === 'suggest') return act(() => suggestTime(intent.request, { ...lessonBody(span), note: note.trim() || intent.request.note }), `Suggested to ${name}`);
    if (intent.kind === 'move' && role === 'tutor') return act(() => moveLesson(intent.lesson.id, { starts_at: new Date(span.start).toISOString(), duration_minutes: minutes, ...(outside ? { outside_ok: true } : {}) }), `Moved. ${name} has been told`);
    if (intent.kind === 'move') return act(() => askForLesson(model.relId, { kind: 'move', lesson_id: intent.lesson.id, ...lessonBody(span) }), `Asked ${name}`);
    if (role === 'tutor') return act(() => bookLesson(model.relId, { ...lessonBody(span), repeat_weekly_count: repeat }), repeat > 1 ? `Booked ${repeat} lessons. ${name} has been told` : `Booked. ${name} has been told`);
    return act(() => askForLesson(model.relId, { kind: 'book', ...lessonBody(span) }), `Asked ${name}`);
  };
  const verb = intent.kind === 'suggest' ? 'Suggest this time' : intent.kind === 'move' ? (role === 'tutor' ? 'Move the lesson here' : 'Ask to move it here') : role === 'tutor' ? (repeat > 1 ? `Book ${repeat} lessons` : 'Book a lesson') : 'Ask for this time';
  const title = intent.kind === 'suggest' ? 'Suggest another time' : intent.kind === 'move' ? (role === 'tutor' ? 'Move the lesson' : 'Ask to move the lesson') : 'This time';

  const weekly = span ? spanAsWeekly(own, span, zone) : null;
  const relationship_id = onlyPair ? model.relId : null;
  const saveDate = (kind: 'free' | 'busy') => span && act(() => addDate({ kind, starts_at: new Date(span.start).toISOString(), ends_at: new Date(span.end).toISOString(), time_zone: zone, relationship_id }), kind === 'free' ? 'You’re free then' : 'You’re not free then');
  const saveWeekly = () =>
    weekly && act(() => addWeekly({ weekdays: [weekly.weekday], start: clockText(weekly.start_min), end: weekly.end_min === DAY_MINUTES ? '24:00' : clockText(weekly.end_min), time_zone: own.home_zone ?? zone, relationship_id }), `Free every ${weekdayName(weekly.weekday, true)}`);

  return (
    <Sheet title={title} onClose={onClose} busy={busy} testId="calendar-time-sheet">
      {span ? <TwoTimesLines model={model} span={span} zone={zone} size="lg" /> : <p className="cal-hint">Choose a date and two times.</p>}
      <div className="cal-when cal-when-3">
        <label>
          <span>Date</span>
          <input type="date" className="form-input" value={date} onChange={(e) => setDate(e.target.value)} data-testid="calendar-date" />
        </label>
        <label>
          <span>From</span>
          <input type="time" className="form-input" step={300} value={from} onChange={(e) => {
            // The length stays when the start moves.
            const next = parseClock(e.target.value);
            if (next !== null && f !== null && t !== null) setTo(clockText(next + (t > f ? t - f : t + DAY_MINUTES - f || DEFAULT_LESSON_MINUTES)));
            setFrom(e.target.value);
          }} data-testid="calendar-from" />
        </label>
        <label>
          <span>To</span>
          <input type="time" className="form-input" step={300} value={to} onChange={(e) => setTo(e.target.value)} data-testid="calendar-to" />
        </label>
      </div>
      <p className="cal-hint">
        {zoneTime(zone)}{span ? ` · ${lessonLength(minutes)}` : ''}
        {wall?.kind === 'skipped' && <> · <strong>The clocks skip {from} that day, so it starts at {clockText(wallAt(wall.at, zone).minutes)}.</strong></>}
        {wall?.kind === 'twice' && <> · <strong>{from} comes twice that day; this is the first.</strong></>}
      </p>

      {span && check && (
        <div className={`cal-status ${check.taken || check.past ? 'cal-status-no' : outside ? 'cal-status-warn' : 'cal-status-ok'}`} role="status" data-testid="calendar-status">
          {check.past ? 'This time has passed.' : check.taken ? 'You already have a lesson then.' : outside ? (
            <>
              <strong>{serverOutside && !check.outside.length ? 'Outside your shared free times.' : `${describe(model, span)}.`}</strong> You can still {intent.kind === 'any' && role === 'tutor' ? 'book it' : 'ask'} if you two agreed on it.
            </>
          ) : `${describe(model, span)}.`}
        </div>
      )}

      {intent.kind === 'any' && (
        <section className="cal-sheet-part">
          <h3>My free time</h3>
          <div className="cal-choices">
            {!iAmFree && <button type="button" className="btn btn-secondary" onClick={() => void saveDate('free')} disabled={busy || !span || check?.past} data-testid="calendar-free-once">✓ I’m free then</button>}
            {!iAmFree && weekly && <button type="button" className="btn btn-secondary" onClick={() => void saveWeekly()} disabled={busy} data-testid="calendar-free-weekly">↻ Free every {weekdayName(weekly.weekday, true)}</button>}
            {(iAmFree || !model.data.me.said) && <button type="button" className="btn btn-secondary" onClick={() => void saveDate('busy')} disabled={busy || !span || check?.past} data-testid="calendar-not-free">✕ I’m not free then</button>}
          </div>
          {pairCount > 1 && (
            <label className="cal-check">
              <input type="checkbox" checked={onlyPair} onChange={(e) => setOnlyPair(e.target.checked)} />
              <span>Only for {name}. Otherwise everyone you have lessons with sees it</span>
            </label>
          )}
        </section>
      )}

      {intent.kind === 'any' && role === 'tutor' && (
        <label className="cal-field">
          <span>Repeat</span>
          <select className="form-input" value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>
            <option value={1}>Just this once</option>
            {[2, 4, 6, 8, 12, MAX_WEEKLY_REPEAT].map((n) => <option key={n} value={n}>Every week, {n} lessons</option>)}
          </select>
        </label>
      )}
      {!(intent.kind === 'move' && role === 'tutor') && (
        <label className="cal-field">
          <span>Note for {name} (optional)</span>
          <input type="text" className="form-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={intent.kind === 'any' ? 'e.g. Chapter 8 and homework check' : 'e.g. I have a meeting then'} />
        </label>
      )}
      {error && <div className="td-error" role="alert">{error}</div>}
      {span && !lessonOk && <p className="cal-hint">A lesson is between {MIN_LESSON_MINUTES} minutes and {MAX_LESSON_MINUTES / 60} hours long.</p>}
      <div className="modal-actions sheet-footer">
        {onPickOnGrid && <button type="button" className="btn btn-secondary" onClick={onPickOnGrid} disabled={busy}>Pick on the calendar</button>}
        <button type="button" className={`btn btn-primary ${outside ? 'cal-anyway' : ''}`} onClick={() => void goLesson()} disabled={busy || !span || !lessonOk || !!check?.taken || !!check?.past} data-testid="calendar-lesson-go">
          {busy ? 'Saving…' : outside ? `${verb} anyway` : verb}
        </button>
      </div>
    </Sheet>
  );
}

/** Flags for a stretch in a list ("🌙 Night for Ana"). */
export const nightFor = (model: PairModel, s: Span): boolean => {
  const z = model.theirZone(s.start);
  return !!z && inNight(s.start, s.end, z);
};
