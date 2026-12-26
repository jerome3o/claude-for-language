/** The way into the calendar from a student's / tutor's page and from Home. */
import { Link } from 'react-router-dom';
import { clockAt, dateAt, dateTextFrom, travelQuestion } from '@shared/calendar';
import { useDeviceZone, useMyCalendar, useRefreshCalendar } from '../../hooks/useCalendar';
import { useNow } from '../../hooks/useScheduledLessons';
import { useNetwork } from '../../contexts/NetworkContext';
import { Toast, useToast } from '../Toast';
import { TravelCard } from './TravelCard';
import './calendar.css';

/** On one person's page: their time now, and whether something waits for an answer. */
export function CalendarCard({ relId, name }: { relId: string; name: string }) {
  const { data } = useMyCalendar();
  const now = useNow(60_000);
  const pair = data?.pairs.find((p) => p.relationship_id === relId);
  const first = name.trim().split(/\s+/)[0];
  const line = pair?.awaiting_me
    ? `${pair.awaiting_me === 1 ? 'A lesson time' : `${pair.awaiting_me} lesson times`} to answer`
    : data && !data.me.weekly.length && !data.me.dates.length
      ? 'Say when you’re free for lessons'
      : pair?.zone
        ? `When you’re both free. ${clockAt(now, pair.zone)} there now`
        : 'When you’re both free';
  return (
    <Link to={`/calendar/${relId}`} className={`cal-link ${pair?.awaiting_me ? 'cal-link-hot' : ''}`} data-testid="calendar-link">
      <span aria-hidden="true">🗓️</span>
      <span>
        <strong>Calendar with {first}</strong>
        <small>{line}</small>
      </span>
      <i aria-hidden="true">›</i>
    </Link>
  );
}

/**
 * On Home and on the teacher's Students page (where their app opens), only when there is something to do: a lesson time to answer, or "You're in Tokyo now"
 * for someone who uses the calendar. Nothing otherwise.
 */
export function CalendarHomeCards() {
  const { data } = useMyCalendar();
  const { isOnline } = useNetwork();
  const zone = useDeviceZone();
  const refresh = useRefreshCalendar();
  const [toast, showToast] = useToast(4000);
  if (!data) return null;
  const now = Date.now();
  const uses = data.me.weekly.length > 0 || data.me.dates.length > 0 || data.me.trips.length > 0 || data.pairs.some((p) => p.next_lesson_at);
  const waiting = data.pairs.filter((p) => p.awaiting_me > 0);
  // Where home is can wait until they open the calendar.
  const asks = uses && !!data.me.home_zone && !!travelQuestion(data.me, zone, now, []);
  if (!waiting.length && !asks && !toast) return null;
  return (
    <>
      {asks && <TravelCard own={data.me} disabled={!isOnline} onDone={(said) => { showToast(said); void refresh(); }} />}
      {waiting.map((p) => (
        <Link key={p.relationship_id} to={`/calendar/${p.relationship_id}`} className="cal-link cal-link-hot" data-testid="calendar-home-request">
          <span aria-hidden="true">🗓️</span>
          <span>
            <strong>{p.name.split(/\s+/)[0]} asks about a lesson time</strong>
            <small>{p.next_lesson_at ? `Next lesson ${dateTextFrom(dateAt(Date.parse(p.next_lesson_at), zone), dateAt(now, zone))} ${clockAt(Date.parse(p.next_lesson_at), zone)}` : 'Tap to answer'}</small>
          </span>
          <i aria-hidden="true">›</i>
        </Link>
      ))}
      <Toast message={toast} />
    </>
  );
}
