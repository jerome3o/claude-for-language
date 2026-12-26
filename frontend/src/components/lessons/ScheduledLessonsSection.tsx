/**
 * The tutor's "Lessons" section on a student's page: upcoming lesson slots, ＋ Add (date, time,
 * duration, repeat weekly × N) and delete. The calendar itself is one tap up (CalendarCard). A slot only decides when the "📞 Lesson with <name>
 * now · Join" banner shows (docs/VIDEO_CALLS.md "Scheduled lessons").
 */

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { instantAt, isDateKey, parseClock, twoTimes } from '@shared/calendar';
import { DEFAULT_LESSON_MINUTES, MAX_WEEKLY_REPEAT, lessonBannerOpen, lessonStartMs, upcomingLessons } from '@shared/calls';
import {
  deleteScheduledLesson,
  deviceTimeZone,
  LessonRefusedError,
  listRelationshipScheduledLessons,
  scheduleLessons,
  type ScheduledLesson,
} from '../../api/scheduledLessons';
import { SCHEDULED_LESSONS_KEY, useNow, useScheduledLessons } from '../../hooks/useScheduledLessons';
import { CALENDAR_KEY, useDeviceZone, useMyCalendar } from '../../hooks/useCalendar';
import { useNetwork } from '../../contexts/NetworkContext';
import { formatLessonWhen, lessonLength } from './lessonFormat';
import './LessonBanner.css';

const SHOW = 4;
const DURATIONS = [30, 45, 60, 90];

export function ScheduledLessonsSection({ relId, studentName }: { relId: string; studentName: string }) {
  const queryClient = useQueryClient();
  const { isOnline } = useNetwork();
  const cached = useScheduledLessons();
  const now = useNow(60_000);
  const [adding, setAdding] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: [...SCHEDULED_LESSONS_KEY, 'rel', relId],
    queryFn: () => listRelationshipScheduledLessons(relId),
    enabled: isOnline,
    retry: 1,
  });
  const all = upcomingLessons(query.data ?? cached.filter((l) => l.relationship_id === relId), now);
  const shown = showAll ? all : all.slice(0, SHOW);

  const remove = useMutation({
    mutationFn: (id: string) => deleteScheduledLesson(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CALENDAR_KEY });
      return queryClient.invalidateQueries({ queryKey: SCHEDULED_LESSONS_KEY });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not cancel the lesson'),
  });

  const onDelete = (l: ScheduledLesson) => {
    if (!window.confirm(`Cancel the lesson on ${formatLessonWhen(lessonStartMs(l), now)}?`)) return;
    setError(null);
    remove.mutate(l.id);
  };

  return (
    <section className="detail-section" id="lessons" data-testid="scheduled-lessons">
      <h2>Lessons</h2>
      {all.length === 0 ? (
        <p className="sl-empty">No lessons planned. Add one and you both get a “Join” banner when it’s time.</p>
      ) : (
        <ul className="sl-list">
          {shown.map((l) => {
            const live = lessonBannerOpen(l, now);
            return (
              <li key={l.id} className="sl-row" data-testid="scheduled-lesson-row">
                <div className="sl-row-main">
                  <div className="sl-row-when">{formatLessonWhen(lessonStartMs(l), now)}</div>
                  <div className="sl-row-meta">
                    {live && <span className="sl-row-now">On now · </span>}
                    {lessonLength(l.duration_minutes)}
                    {l.note ? ` · ${l.note}` : ''}
                  </div>
                </div>
                <button type="button" className="sl-delete" aria-label="Cancel this lesson" onClick={() => onDelete(l)} disabled={remove.isPending || !isOnline}>
                  🗑
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {all.length > SHOW && (
        <button type="button" className="sl-more" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show fewer' : `Show all ${all.length}`}
        </button>
      )}
      {error && <div className="td-error">{error}</div>}
      <button type="button" className="btn btn-secondary sl-add" onClick={() => setAdding(true)} disabled={!isOnline} data-testid="add-lesson">
        ＋ Add
      </button>
      {!isOnline && <p className="sl-hint">Planning a lesson needs the network.</p>}
      {adding && <AddLessonSheet relId={relId} studentName={studentName} onClose={() => setAdding(false)} />}
    </section>
  );
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

/** Tomorrow at the next whole hour from now's clock — a starting point the tutor changes. */
function defaultStart(now: number): { date: string; time: string } {
  const d = new Date(now + 86_400_000);
  d.setMinutes(0, 0, 0);
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:00` };
}

export function AddLessonSheet({ relId, studentName, onClose, initial }: { relId: string; studentName: string; onClose: () => void; initial?: { date: string; time: string } }) {
  const queryClient = useQueryClient();
  const start = initial ?? defaultStart(Date.now());
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [minutes, setMinutes] = useState(DEFAULT_LESSON_MINUTES);
  const [repeat, setRepeat] = useState(1);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** The server's warning: outside the free times the two have shared (docs/CALENDAR.md "Booking"). */
  const [outside, setOutside] = useState<string | null>(null);
  const zone = useDeviceZone();
  const theirZone = useMyCalendar().data?.pairs.find((p) => p.relationship_id === relId)?.zone ?? null;
  const minute = parseClock(time);
  const at = isDateKey(date) && minute !== null ? instantAt(date, minute, zone) : null;
  const theirs = at !== null && theirZone ? twoTimes(at, at + minutes * 60_000, zone, theirZone, studentName.split(/\s+/)[0], Date.now()) : null;
  useEffect(() => { setOutside(null); }, [date, time, minutes, repeat]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = useMutation({
    mutationFn: () => {
      if (at === null) throw new Error('Pick a date and a time.');
      return scheduleLessons(relId, {
        starts_at: new Date(at).toISOString(),
        duration_minutes: minutes,
        repeat_weekly_count: repeat,
        time_zone: deviceTimeZone(),
        device_zone: deviceTimeZone(),
        note: note.trim() || null,
        ...(outside ? { outside_ok: true } : {}),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: SCHEDULED_LESSONS_KEY });
      void queryClient.invalidateQueries({ queryKey: CALENDAR_KEY });
      onClose();
    },
    onError: (err) => (err instanceof LessonRefusedError && err.code === 'outside_free_times' ? setOutside(err.message.replace(/ Send outside_ok.*$/, '')) : setError(err instanceof Error ? err.message : 'Could not save the lesson')),
  });

  return (
    <div className="modal-overlay" role="presentation" onClick={() => !save.isPending && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="sl-add-title" onClick={(e) => e.stopPropagation()} data-testid="add-lesson-sheet">
        <div className="modal-header">
          <h2 className="modal-title" id="sl-add-title">Plan a lesson with {studentName}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="sl-form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="sl-date">Date</label>
            <input id="sl-date" className="form-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sl-time">Time</label>
            <input id="sl-time" className="form-input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <div className="form-group">
          <span className="form-label">Length</span>
          <div className="sl-chips" role="group" aria-label="Length">
            {DURATIONS.map((m) => (
              <button key={m} type="button" className="sl-chip" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>
                {lessonLength(m)}
              </button>
            ))}
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="sl-repeat">Repeat weekly</label>
          <select id="sl-repeat" className="form-input" value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>
            <option value={1}>Just this once</option>
            {[2, 4, 6, 8, 12, MAX_WEEKLY_REPEAT].map((n) => (
              <option key={n} value={n}>
                Every week × {n}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="sl-note">Note (optional)</label>
          <input id="sl-note" className="form-input" type="text" maxLength={500} value={note} placeholder="e.g. Chapter 8 + homework check" onChange={(e) => setNote(e.target.value)} />
        </div>
        {theirs?.theirs && <p className="sl-theirs" data-testid="lesson-their-time">{theirs.theirs}{theirs.their_night ? ' · 🌙 night there' : ''}</p>}
        <p className="sl-hint">In your time ({deviceTimeZone() ?? 'this device'}). {studentName} sees it in theirs. You both get a “Join” banner from 10 minutes before.</p>
        {error && <div className="td-error" role="alert">{error}</div>}
        {outside && <div className="sl-outside" role="alert" data-testid="lesson-outside">{outside} Book it only if you two agreed on it.</div>}
        <div className="modal-actions sheet-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={save.isPending}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={() => { setError(null); save.mutate(); }} disabled={save.isPending} data-testid="save-lesson">
            {save.isPending ? 'Saving…' : outside ? 'Book it anyway' : repeat > 1 ? `Add ${repeat} lessons` : 'Add lesson'}
          </button>
        </div>
      </div>
    </div>
  );
}
