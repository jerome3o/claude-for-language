/** "You're in Tokyo now": asked once when the device is somewhere the calendar didn't expect (shared/calendar/travel.ts). */
import { useState } from 'react';
import { dateAt, zoneCity, type HoursMode, type TravelQuestion } from '@shared/calendar';
import { arrived, setHomeZone, type OwnCalendar } from '../../api/calendar';
import { useTravelQuestion } from '../../hooks/useCalendar';
import { track } from '../../services/analytics';
import { useSave } from './MyTimes';
import './calendar.css';

export function TravelCard({ own, onDone, disabled }: { own: OwnCalendar; onDone: (said: string) => void; disabled: boolean }) {
  const [question, close] = useTravelQuestion(own);
  return question ? <Question key={question.key} q={question} own={own} close={() => close(question.key)} onDone={onDone} disabled={disabled} /> : null;
}

function Question({ q, own, close, onDone, disabled }: { q: TravelQuestion; own: OwnCalendar; close: () => void; onDone: (said: string) => void; disabled: boolean }) {
  const [until, setUntil] = useState('');
  const { busy, error, save } = useSave((said) => {
    close();
    onDone(said);
  });
  const here = zoneCity(q.zone);
  const off = busy || disabled;
  const said = (answer: string) => track('calendar.travel_answer', { kind: q.kind, choice: answer, dated: !!until });
  const go = (hours?: HoursMode) => {
    said(hours ?? 'yes');
    void save(() => arrived({ time_zone: q.zone, hours, end_date: until || null }), q.kind === 'back' ? 'Welcome back' : `Your calendar is in ${here} now`);
  };
  const notNow = () => {
    said('not_now');
    close();
  };
  return (
    <section className="cal-travel" aria-label="Where you are" data-testid="travel-question">
      {q.kind === 'home' && (
        <>
          <h2>Is {here} home?</h2>
          <p>Then the people you have lessons with see your local time beside every lesson.</p>
          <div className="cal-choices">
            <button type="button" className="btn btn-primary" disabled={off} onClick={() => { said('yes'); void save(() => setHomeZone(q.zone, 'clock'), `Home is ${here}`); }} data-testid="travel-yes">Yes, {here}</button>
            <button type="button" className="btn btn-secondary" disabled={off} onClick={notNow}>Not now</button>
          </div>
        </>
      )}
      {(q.kind === 'back' || q.kind === 'early') && (
        <>
          <h2>{q.kind === 'back' ? `Back in ${here}?` : `In ${here} already?`}</h2>
          <p>{q.kind === 'back' ? `Your calendar still has you in ${zoneCity(q.expected!)}. Your weekly hours go back to ${here} time.` : `Your trip there starts later in your calendar. It can start today.`}</p>
          <div className="cal-choices">
            <button type="button" className="btn btn-primary" disabled={off} onClick={() => go()} data-testid="travel-yes">{q.kind === 'back' ? 'Yes, I’m back' : 'Yes, start it today'}</button>
            <button type="button" className="btn btn-secondary" disabled={off} onClick={notNow}>No, just this device</button>
          </div>
        </>
      )}
      {q.kind === 'moved' && (
        <>
          <h2>You’re in {here} now</h2>
          {q.example ? (
            <>
              <p>Your calendar has you in {zoneCity(q.expected!)}. What should your weekly hours do, like {q.example.before}?</p>
              <div className="cal-travel-options">
                <button type="button" disabled={off} onClick={() => go('clock')} data-testid="travel-clock"><strong>Same clock time here</strong><span>{q.example.clock}, {here} time</span></button>
                <button type="button" disabled={off} onClick={() => go('moment')} data-testid="travel-moment"><strong>Same moment as before</strong><span>{q.example.moment}, {here} time</span></button>
              </div>
            </>
          ) : (
            <>
              <p>Your calendar has you in {zoneCity(q.expected!)}. The people you have lessons with see your local time from there.</p>
              <div className="cal-choices"><button type="button" className="btn btn-primary" disabled={off} onClick={() => go('clock')} data-testid="travel-yes">Show {here} time</button></div>
            </>
          )}
          <div className="cal-travel-more">
            <label>Last day here <input type="date" className="form-input" min={dateAt(Date.now(), q.zone)} value={until} onChange={(e) => setUntil(e.target.value)} aria-label={`Last day in ${here}, if you know it`} /></label>
            <button type="button" className="btn-link" disabled={off} onClick={notNow}>No, just this device</button>
          </div>
          <p className="cal-hint">Booked lessons don’t move. Home stays {own.home_zone ? zoneCity(own.home_zone) : 'as it is'}.</p>
        </>
      )}
      {error && <div className="td-error" role="alert">{error}</div>}
      {disabled && <p className="cal-hint">Saving this needs a connection.</p>}
    </section>
  );
}
