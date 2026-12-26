/**
 * My own side of the calendar: weekly hours, single dates, and where I'll be. It counts for
 * everyone I have lessons with, unless an entry is for one person only.
 */
import { useState } from 'react';
import { addDays, clockText, dateAt, dateText, DAY_MINUTES, groupWeekly, parseClock, rangeClock, tripText, weekdayName, weekdaysText, weeklyOn, weeklyText, weekdayOf, zoneCity, zoneOn, zoneTime, type DateEntry, type HoursMode, type Trip, type WeeklyHours } from '@shared/calendar';
import { addDate, addTrip, addWeekly, changeDate, changeTrip, removeEntry, setHomeZone, type CalendarPair, type OwnCalendar } from '../../api/calendar';
import { Sheet } from './Sheet';
import { ZonePicker } from './ZonePicker';

type Open = { kind: 'weekly'; entries: WeeklyHours[] } | { kind: 'date'; entry: DateEntry | null } | { kind: 'trip'; entry: Trip | null } | { kind: 'home' } | null;

export function dateEntryText(d: DateEntry): string {
  const days = d.start_date === d.end_date ? dateText(d.start_date) : `${dateText(d.start_date)} – ${dateText(d.end_date)}`;
  if (d.start_min === null || d.end_min === null) return days;
  const end = d.end_min === DAY_MINUTES ? '24:00' : clockText(d.end_min);
  // Past midnight reads as one evening, not as two days.
  return addDays(d.start_date, 1) === d.end_date && d.end_min <= d.start_min ? `${dateText(d.start_date)}, ${clockText(d.start_min)}–${end}` : d.start_date === d.end_date ? `${days}, ${clockText(d.start_min)}–${end}` : `${dateText(d.start_date)} ${clockText(d.start_min)} – ${dateText(d.end_date)} ${end}`;
}

export function MyTimes({ own, pairs, deviceZone, disabled, onDone }: { own: OwnCalendar; pairs: CalendarPair[]; deviceZone: string; disabled: boolean; onDone: (said: string) => void }) {
  const [open, setOpen] = useState<Open>(null);
  const now = Date.now();
  const today = dateAt(now, deviceZone);
  const only = (id: string | null) => (id ? pairs.find((p) => p.relationship_id === id)?.name.split(/\s+/)[0] : null);
  const close = () => setOpen(null);
  const done = (said: string) => {
    close();
    onDone(said);
  };
  const dates = own.dates.filter((d) => d.end_date >= addDays(today, -1));
  const trips = own.trips.filter((t) => t.end_date === null || t.end_date >= addDays(today, -1));

  return (
    <div className="cal-mine">
      <section className="cal-card" data-testid="my-weekly-hours">
        <h2>My weekly hours</h2>
        {own.weekly.length === 0 && <p className="cal-hint">When could you have lessons, most weeks?</p>}
        <ul className="cal-list">
          {groupWeekly(own.weekly).map(([w, ...rest]) => (
            <li key={w.id}>
              <button type="button" onClick={() => setOpen({ kind: 'weekly', entries: [w, ...rest] })} disabled={disabled} data-testid="weekly-row">
                <span>
                  <strong>{weekdaysText([w, ...rest].map((x) => x.weekday))}</strong> {weeklyText(w)}
                  {(!w.follows || only(w.relationship_id)) && <small>{[!w.follows && `always ${zoneTime(w.time_zone)}`, only(w.relationship_id) && `only for ${only(w.relationship_id)}`].filter(Boolean).join(' · ')}</small>}
                </span>
                <i aria-hidden="true">›</i>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary cal-add" onClick={() => setOpen({ kind: 'weekly', entries: [] })} disabled={disabled} data-testid="add-weekly">＋ Weekly hours</button>
      </section>

      <section className="cal-card" data-testid="my-dates">
        <h2>Single dates</h2>
        {dates.length > 0 && (
          <ul className="cal-list">
            {dates.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => setOpen({ kind: 'date', entry: d })} disabled={disabled} data-testid="date-row">
                  <span>
                    <strong className={d.kind === 'free' ? 'cal-word-free' : 'cal-word-busy'}>{d.kind === 'free' ? '✓ Free' : '✕ Not free'}</strong> {dateEntryText(d)}
                    {only(d.relationship_id) && <small>only for {only(d.relationship_id)}</small>}
                  </span>
                  <i aria-hidden="true">›</i>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn btn-secondary cal-add" onClick={() => setOpen({ kind: 'date', entry: null })} disabled={disabled} data-testid="add-date">＋ Free or not free</button>
      </section>

      <section className="cal-card" data-testid="my-travel">
        <h2>Where I am</h2>
        <ul className="cal-list">
          <li>
            <button type="button" onClick={() => setOpen({ kind: 'home' })} disabled={disabled} data-testid="home-zone-row">
              <span><strong>Home</strong> {own.home_zone ? zoneTime(own.home_zone) : 'not set yet'}</span>
              <i aria-hidden="true">›</i>
            </button>
          </li>
          {trips.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => setOpen({ kind: 'trip', entry: t })} disabled={disabled} data-testid="trip-row">
                <span>
                  <strong>✈ {zoneCity(t.time_zone)}</strong> {tripText(t.start_date, t.end_date, today)}
                  {own.weekly.some((w) => w.follows) && <small>{t.hours === 'clock' ? 'weekly hours on the clock there' : 'weekly hours stay on home time'}</small>}
                </span>
                <i aria-hidden="true">›</i>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary cal-add" onClick={() => setOpen({ kind: 'trip', entry: null })} disabled={disabled || !own.home_zone} data-testid="add-trip">✈ Plan a trip</button>
      </section>

      {open?.kind === 'weekly' && <WeeklySheet entries={open.entries} own={own} pairs={pairs} deviceZone={deviceZone} onClose={close} onDone={done} />}
      {open?.kind === 'date' && <DateSheet entry={open.entry} own={own} pairs={pairs} deviceZone={deviceZone} onClose={close} onDone={done} />}
      {open?.kind === 'trip' && <TripSheet entry={open.entry} own={own} deviceZone={deviceZone} onClose={close} onDone={done} />}
      {open?.kind === 'home' && <HomeSheet own={own} deviceZone={deviceZone} onClose={close} onDone={done} />}
    </div>
  );
}

/** Saving, with the server's reason when it can't. */
export function useSave(onDone: (said: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (fn: () => Promise<unknown>, said: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone(said);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.');
      setBusy(false);
    }
  };
  return { busy, error, save };
}

function Footer({ busy, error, onSave, onRemove, canSave, label = 'Save' }: { busy: boolean; error: string | null; onSave: () => void; onRemove?: () => void; canSave: boolean; label?: string }) {
  return (
    <>
      {error && <div className="td-error" role="alert">{error}</div>}
      <div className="modal-actions sheet-footer">
        {onRemove && <button type="button" className="btn btn-secondary cal-remove" onClick={onRemove} disabled={busy} data-testid="entry-remove">Remove</button>}
        <button type="button" className="btn btn-primary" onClick={onSave} disabled={busy || !canSave} data-testid="entry-save">{busy ? 'Saving…' : label}</button>
      </div>
    </>
  );
}

function ForWhom({ pairs, value, onChange }: { pairs: CalendarPair[]; value: string | null; onChange: (v: string | null) => void }) {
  if (pairs.length < 2 && !value) return null;
  return (
    <label className="cal-field">
      <span>Who sees it</span>
      <select className="form-input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Everyone I have lessons with</option>
        {pairs.map((p) => <option key={p.relationship_id} value={p.relationship_id}>Only {p.name}</option>)}
      </select>
    </label>
  );
}

function WeeklySheet({ entries, own, pairs, deviceZone, onClose, onDone }: { entries: WeeklyHours[]; own: OwnCalendar; pairs: CalendarPair[]; deviceZone: string; onClose: () => void; onDone: (said: string) => void }) {
  const home = own.home_zone ?? deviceZone;
  const entry = entries[0] ?? null;
  const [days, setDays] = useState<number[]>(entries.map((e) => e.weekday));
  const [from, setFrom] = useState(clockText(entry?.start_min ?? 18 * 60));
  const [to, setTo] = useState(clockText(entry?.end_min ?? 21 * 60));
  const [follows, setFollows] = useState(entry?.follows ?? true);
  const [who, setWho] = useState(entry?.relationship_id ?? null);
  const { busy, error, save } = useSave(onDone);
  const [f, t] = [parseClock(from), parseClock(to)];
  const ok = days.length > 0 && f !== null && t !== null && f !== t;
  const zone = follows ? home : entry && !entry.follows ? entry.time_zone : home;

  // What it comes to for the next lesson partner, the next time it happens.
  const first = [...days].sort()[0];
  const preview = (() => {
    if (!ok || !first) return null;
    const today = dateAt(Date.now(), deviceZone);
    const date = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).find((d) => weekdayOf(d) === first)!;
    const s = weeklyOn(own, { id: '', weekday: first, start_min: f!, end_min: t! > f! ? t! : t! + DAY_MINUTES, time_zone: zone, follows, relationship_id: null }, date);
    const p = pairs.find((x) => x.relationship_id === who) ?? (pairs.length === 1 ? pairs[0] : null);
    if (!s || !p?.zone) return null;
    const there = dateAt(s.start, p.zone);
    return `Next ${weekdayName(first)} that is ${rangeClock(s.start, s.end, p.zone)}${there !== date ? ` ${weekdayName(weekdayOf(there))}` : ''} for ${p.name.split(/\s+/)[0]}.`;
  })();

  const body = { start: from, end: to === '00:00' ? '24:00' : to, time_zone: zone, follows, relationship_id: who };
  return (
    <Sheet title={entry ? 'Weekly hours' : 'When are you free, most weeks?'} onClose={onClose} busy={busy} testId="weekly-sheet">
      <div className="cal-days" role="group" aria-label="Days">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <button key={d} type="button" aria-pressed={days.includes(d)} aria-label={weekdayName(d, true)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>
            {weekdayName(d)}
          </button>
        ))}
      </div>
      <div className="cal-when">
        <label><span>From</span><input type="time" step={300} className="form-input" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="weekly-from" /></label>
        <label><span>To</span><input type="time" step={300} className="form-input" value={to} onChange={(e) => setTo(e.target.value)} data-testid="weekly-to" /></label>
      </div>
      <p className="cal-hint">
        {zoneTime(zone)}{ok && t! <= f! && t !== 0 ? ', until the next morning' : ''}. {preview}
        {!own.home_zone && ` ${zoneCity(home)} is saved as your home time zone.`}
      </p>
      <fieldset className="cal-radios">
        <legend>When you travel</legend>
        <label><input type="radio" name="follows" checked={follows} onChange={() => setFollows(true)} /><span>They come along: {from} on the clock wherever I am</span></label>
        <label><input type="radio" name="follows" checked={!follows} onChange={() => setFollows(false)} /><span>They stay on {zoneTime(entry && !entry.follows ? entry.time_zone : home)}</span></label>
      </fieldset>
      <ForWhom pairs={pairs} value={who} onChange={setWho} />
      <Footer
        busy={busy}
        error={error}
        canSave={ok}
        onSave={() => void save(() => addWeekly({ ...body, weekdays: days, ...(entry ? { replace_ids: entries.map((e) => e.id) } : {}) }), 'Your weekly hours are saved')}
        onRemove={entry ? () => void save(async () => { for (const e of entries) await removeEntry('weekly', e.id); }, 'Removed') : undefined}
      />
    </Sheet>
  );
}

function DateSheet({ entry, own, pairs, deviceZone, onClose, onDone }: { entry: DateEntry | null; own: OwnCalendar; pairs: CalendarPair[]; deviceZone: string; onClose: () => void; onDone: (said: string) => void }) {
  const today = dateAt(Date.now(), deviceZone);
  const [kind, setKind] = useState<'free' | 'busy'>(entry?.kind ?? 'busy');
  const [first, setFirst] = useState(entry?.start_date ?? addDays(today, 1));
  const [last, setLast] = useState(entry && entry.start_min === null ? entry.end_date : '');
  const [allDay, setAllDay] = useState(entry ? entry.start_min === null : true);
  const [from, setFrom] = useState(clockText(entry?.start_min ?? 10 * 60));
  const [to, setTo] = useState(clockText(entry?.end_min ?? 12 * 60));
  const [who, setWho] = useState(entry?.relationship_id ?? null);
  const { busy, error, save } = useSave(onDone);
  const zone = entry && !allDay ? entry.time_zone : zoneOn(own, first) ?? deviceZone;
  const ok = !!first && (allDay ? !last || last >= first : parseClock(from) !== null && parseClock(to) !== null && from !== to);
  const body = { kind, relationship_id: who, time_zone: zone, date: first, end_date: allDay ? last || first : null, start: allDay ? null : from, end: allDay ? null : to === '00:00' ? '24:00' : to };
  return (
    <Sheet title={entry ? 'This date' : 'One date, or a few'} onClose={onClose} busy={busy} testId="date-sheet">
      <div className="cal-days cal-days-2" role="group" aria-label="Free or not">
        <button type="button" aria-pressed={kind === 'busy'} onClick={() => setKind('busy')}>✕ Not free</button>
        <button type="button" aria-pressed={kind === 'free'} onClick={() => setKind('free')}>✓ Free</button>
      </div>
      <div className="cal-when">
        <label><span>{allDay ? 'First day' : 'Date'}</span><input type="date" className="form-input" value={first} onChange={(e) => setFirst(e.target.value)} data-testid="date-first" /></label>
        {allDay && <label><span>Last day</span><input type="date" className="form-input" min={first} value={last || first} onChange={(e) => setLast(e.target.value)} data-testid="date-last" /></label>}
      </div>
      <label className="cal-check"><input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /><span>All day</span></label>
      {!allDay && (
        <div className="cal-when">
          <label><span>From</span><input type="time" step={300} className="form-input" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label><span>To</span><input type="time" step={300} className="form-input" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      )}
      <p className="cal-hint">{zoneTime(zone)}{zone !== deviceZone && zoneOn(own, first) === zone ? ', where you’ll be then' : ''}. This counts over your weekly hours.</p>
      <ForWhom pairs={pairs} value={who} onChange={setWho} />
      <Footer busy={busy} error={error} canSave={ok} onSave={() => void save(() => (entry ? changeDate(entry.id, body) : addDate(body)), kind === 'free' ? 'Free time added' : 'You’re not free then')} onRemove={entry ? () => void save(() => removeEntry('dates', entry.id), 'Removed') : undefined} />
    </Sheet>
  );
}

/** The two things weekly hours can do in another zone. */
export function HoursChoice({ zone, home, value, onChange, own }: { zone: string; home: string; value: HoursMode; onChange: (m: HoursMode) => void; own: OwnCalendar }) {
  const w = own.weekly.find((x) => x.follows);
  if (!w) return null;
  return (
    <fieldset className="cal-radios">
      <legend>My weekly hours there</legend>
      <label><input type="radio" name="hours" checked={value === 'clock'} onChange={() => onChange('clock')} /><span>Same clock time: {weeklyText(w)} in {zoneCity(zone)}</span></label>
      <label><input type="radio" name="hours" checked={value === 'moment'} onChange={() => onChange('moment')} /><span>Same moment as before: {weeklyText(w)} {zoneTime(home)}</span></label>
    </fieldset>
  );
}

function TripSheet({ entry, own, deviceZone, onClose, onDone }: { entry: Trip | null; own: OwnCalendar; deviceZone: string; onClose: () => void; onDone: (said: string) => void }) {
  const [zone, setZone] = useState<string | null>(entry?.time_zone ?? null);
  const today = dateAt(Date.now(), deviceZone);
  const [first, setFirst] = useState(entry?.start_date ?? addDays(today, 7));
  const [last, setLast] = useState(entry ? entry.end_date ?? '' : addDays(today, 13));
  const [hours, setHours] = useState<HoursMode>(entry?.hours ?? 'clock');
  const { busy, error, save } = useSave(onDone);
  const ok = !!zone && !!first && (!last || last >= first);
  return (
    <Sheet title={entry ? `Trip to ${zoneCity(entry.time_zone)}` : 'Plan a trip'} onClose={onClose} busy={busy} testId="trip-sheet">
      <ZonePicker label="Where" value={zone} onChange={setZone} suggestions={own.trips.map((t) => t.time_zone)} />
      <div className="cal-when">
        <label><span>First day there</span><input type="date" className="form-input" value={first} onChange={(e) => setFirst(e.target.value)} data-testid="trip-first" /></label>
        <label><span>Last day there</span><input type="date" className="form-input" min={first} value={last} onChange={(e) => setLast(e.target.value)} data-testid="trip-last" /></label>
      </div>
      {!last && <p className="cal-hint">No last day: until you say you’re back.</p>}
      {zone && own.home_zone && <HoursChoice zone={zone} home={own.home_zone} value={hours} onChange={setHours} own={own} />}
      <p className="cal-hint">Booked lessons never move. The people you have lessons with see your local time for those days.</p>
      <Footer
        busy={busy}
        error={error}
        canSave={ok}
        onSave={() => void save(() => (entry ? changeTrip(entry.id, { time_zone: zone!, start_date: first, end_date: last || null, hours }) : addTrip({ time_zone: zone!, start_date: first, end_date: last || null, hours })), `${zoneCity(zone!)} is in your calendar`)}
        onRemove={entry ? () => void save(() => removeEntry('trips', entry.id), 'Trip removed') : undefined}
      />
    </Sheet>
  );
}

function HomeSheet({ own, deviceZone, onClose, onDone }: { own: OwnCalendar; deviceZone: string; onClose: () => void; onDone: (said: string) => void }) {
  const [zone, setZone] = useState(own.home_zone ?? deviceZone);
  const [hours, setHours] = useState<HoursMode>('clock');
  const { busy, error, save } = useSave(onDone);
  return (
    <Sheet title="Home time zone" onClose={onClose} busy={busy} testId="home-sheet">
      <ZonePicker label="Where you live" value={zone} onChange={setZone} suggestions={[own.home_zone, deviceZone]} />
      {own.home_zone && zone !== own.home_zone && <HoursChoice zone={zone} home={own.home_zone} value={hours} onChange={setHours} own={own} />}
      <p className="cal-hint">For a visit, plan a trip instead. This is also the time zone on your profile.</p>
      <Footer busy={busy} error={error} canSave={zone !== own.home_zone} onSave={() => void save(() => setHomeZone(zone, hours), `Home is ${zoneCity(zone)}`)} />
    </Sheet>
  );
}
