import { Link } from 'react-router-dom';
import { dueLabel, shortDay, type HomeworkDetails } from '@shared/homework';
import { studyToday } from '../../services/studyDay';
import { DueChip } from './HomeworkRow';
import './homework.css';

/**
 * Voice-only homework for the student (docs/HOMEWORK.md §13): the tutor's audio lesson, copied into his own
 * audio lessons. This page says what to do and opens it in the audio-lesson player (hands-free: it stops at each
 * 🎤 turn and listens); the player marks the homework done at the end of the lesson — or once every turn is done
 * — with the turns' result for the tutor.
 */
export function AudioLessonPass({
  targetId,
  title,
  details,
  dueDate,
  tutorName,
  complete,
  note,
  topbar,
}: {
  targetId: string;
  title: string;
  details: HomeworkDetails | null | undefined;
  dueDate: string | null;
  tutorName: string | null | undefined;
  complete: boolean;
  note: string | null;
  topbar: React.ReactNode;
}) {
  const turns = details?.say_points ?? 0;
  const tutor = tutorName || 'your tutor';
  return (
    <div className="study-fullscreen hw-pass hw-link-pass" data-testid="audio-lesson-pass">
      {topbar}
      <div className="hw-link-body">
        <h1 lang="zh">{title}</h1>
        <div className="hw-link-meta">
          <span>🎧 Audio lesson{turns ? ` · ${turns} turn${turns === 1 ? '' : 's'} to say` : ''}</span>
          {dueDate ? <DueChip due={dueLabel(dueDate, studyToday())} done={complete} /> : complete ? <DueChip due={dueLabel(null, studyToday())} done /> : null}
          {dueDate && !complete && <span className="hw-muted">{shortDay(dueDate)}</span>}
        </div>
        <section className="hw-link-instructions">
          <h2>What to do</h2>
          <p>
            {turns
              ? `Listen — no need to look. At each 🎤 turn the lesson stops: say the sentence, and it carries on once you've said it right. Keep the screen on in the browser, or use the Lab app with the phone locked. It's done when you reach the end.`
              : `Listen to it to the end. It's done when you reach the end.`}
          </p>
        </section>
        <Link to={`/audio-lessons/${encodeURIComponent(targetId)}`} className="btn btn-primary hw-link-done-btn" data-testid="audio-lesson-pass-open">
          {complete ? '▶ Listen again' : '▶ Open the lesson'}
        </Link>
        {complete && (
          <section className="hw-link-done" data-testid="audio-lesson-pass-done">
            <p>✅ Done{note ? ` — ${tutor} sees:` : '!'}</p>
            {note && <blockquote>{note}</blockquote>}
          </section>
        )}
      </div>
    </div>
  );
}
