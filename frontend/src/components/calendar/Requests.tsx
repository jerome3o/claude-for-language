/** Lesson times someone has asked for: whose turn it is, and the answers. */
import { useState } from 'react';
import { rangeClock } from '@shared/calendar';
import { answerRequest, askForLesson, cancelLesson, type LessonRequest } from '../../api/calendar';
import type { ScheduledLesson } from '../../api/scheduledLessons';
import { lessonLength } from '../lessons/lessonFormat';
import { Sheet } from './Sheet';
import { TwoTimesLines } from './TimeSheet';
import { checkTime, type PairModel } from './model';
import { useSave } from './MyTimes';

function askText(r: LessonRequest, name: string): string {
  const suggested = r.rev > 1;
  if (r.awaiting_me) {
    if (suggested) return `${name} suggests another time`;
    return r.kind === 'cancel' ? `${name} asks to cancel this lesson` : r.kind === 'move' ? `${name} asks to move a lesson to` : `${name} asks for a lesson`;
  }
  if (suggested) return `You suggested another time`;
  return r.kind === 'cancel' ? 'You asked to cancel this lesson' : r.kind === 'move' ? 'You asked to move a lesson to' : 'You asked for a lesson';
}

export function RequestCard({ request: r, model, zone, disabled, onSuggest, onDone }: { request: LessonRequest; model: PairModel; zone: string; disabled: boolean; onSuggest: (r: LessonRequest) => void; onDone: (said: string) => void }) {
  const { busy, error, save } = useSave(onDone);
  const span = { start: Date.parse(r.starts_at), end: Date.parse(r.ends_at) };
  const was = r.kind === 'move' && r.lesson_starts_at && r.lesson_ends_at ? { start: Date.parse(r.lesson_starts_at), end: Date.parse(r.lesson_ends_at) } : null;
  const check = r.kind === 'cancel' ? null : checkTime(model, span, Date.now(), r.lesson_id);
  const off = busy || disabled;
  const { name } = model;
  const yes = r.kind === 'cancel' ? 'Yes, cancel it' : r.kind === 'move' ? 'Yes, move it' : 'Yes, book it';
  const yesSaid = r.kind === 'cancel' ? 'Cancelled' : r.kind === 'move' ? 'Moved' : 'Booked';
  return (
    <article className={`cal-req ${r.awaiting_me ? 'cal-req-mine' : ''}`} data-testid="lesson-request">
      <h3>{askText(r, name)}</h3>
      <TwoTimesLines model={model} span={span} zone={zone} />
      {was && <p className="cal-hint">It is {model.say(was, zone).mine} now.</p>}
      {r.note && <p className="cal-note">“{r.note}”</p>}
      {r.awaiting_me && check && (check.taken || check.outside.includes('me')) && <p className="cal-warn-line">{check.taken ? 'You already have a lesson then.' : 'Outside the free times you shared.'}</p>}
      {error && <div className="td-error" role="alert">{error}</div>}
      <div className="cal-choices">
        {r.awaiting_me ? (
          <>
            <button type="button" className="btn btn-primary" disabled={off || check?.taken} onClick={() => void save(() => answerRequest(r, 'accept'), `${yesSaid}. ${name} has been told`)} data-testid="request-accept">{yes}</button>
            {r.kind !== 'cancel' && <button type="button" className="btn btn-secondary" disabled={off} onClick={() => onSuggest(r)} data-testid="request-suggest">Another time</button>}
            <button type="button" className="btn btn-secondary" disabled={off} onClick={() => void save(() => answerRequest(r, 'decline'), `${name} has been told`)} data-testid="request-decline">No</button>
          </>
        ) : (
          <>
            <span className="cal-waiting">Waiting for {name}</span>
            <button type="button" className="btn btn-secondary" disabled={off} onClick={() => void save(() => answerRequest(r, 'withdraw'), 'Taken back')} data-testid="request-withdraw">Take it back</button>
          </>
        )}
      </div>
    </article>
  );
}

/** One booked lesson: the tutor changes it, the student asks to. */
export function LessonSheet({ lesson, model, zone, disabled, onMove, onClose, onDone }: { lesson: ScheduledLesson; model: PairModel; zone: string; disabled: boolean; onMove: (l: ScheduledLesson) => void; onClose: () => void; onDone: (said: string) => void }) {
  const { busy, error, save } = useSave(onDone);
  const [sure, setSure] = useState(false);
  const span = { start: Date.parse(lesson.starts_at), end: Date.parse(lesson.ends_at) };
  const over = span.end <= Date.now();
  const asked = model.data.requests.find((r) => r.lesson_id === lesson.id);
  const tutor = model.role === 'tutor';
  const { name } = model;
  const off = busy || disabled;
  return (
    <Sheet title={`Lesson with ${name}`} onClose={onClose} busy={busy} testId="lesson-sheet">
      <TwoTimesLines model={model} span={span} zone={zone} size="lg" />
      <p className="cal-hint">{lessonLength(lesson.duration_minutes)}{lesson.series_id ? ' · one of a weekly series' : ''}</p>
      {lesson.note && <p className="cal-note">{lesson.note}</p>}
      {asked && <p className="cal-warn-line">{askText(asked, name)}{asked.kind === 'move' ? ` ${rangeClock(Date.parse(asked.starts_at), Date.parse(asked.ends_at), zone)}` : ''}</p>}
      {error && <div className="td-error" role="alert">{error}</div>}
      {disabled && <p className="cal-hint">Changing a lesson needs a connection.</p>}
      {!over && (tutor || !asked) && (
        <div className="modal-actions sheet-footer">
          {sure ? (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setSure(false)} disabled={busy}>Keep it</button>
              <button type="button" className="btn btn-primary" disabled={off} onClick={() => void (tutor ? save(() => cancelLesson(lesson.id), `Cancelled. ${name} has been told`) : save(() => askForLesson(model.relId, { kind: 'cancel', lesson_id: lesson.id }), `Asked ${name}`))} data-testid="lesson-cancel-yes">
                {tutor ? 'Yes, cancel it' : `Yes, ask ${name}`}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-secondary cal-remove" disabled={off} onClick={() => setSure(true)} data-testid="lesson-cancel">{tutor ? 'Cancel the lesson' : 'Ask to cancel'}</button>
              <button type="button" className="btn btn-primary" disabled={off} onClick={() => onMove(lesson)} data-testid="lesson-move">{tutor ? 'Move it' : 'Ask to move it'}</button>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

