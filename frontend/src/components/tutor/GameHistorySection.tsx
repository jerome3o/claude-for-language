/**
 * 🕘 The student's game history on the tutor's student page (docs/VIDEO_CALLS.md "🕘 Game history"), read-only: each game
 * the student played (in calls and in person) with each play's ★ and its game feedback, and whether it was gone over ("✓ Got
 * it" — the student's mark). Hidden until a game has been played.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { gameHistoryOf, isWorthALook, playStars, playWhere, playedGames, type GameHistory } from '@shared/call-activities';
import { getStudentGameHistory } from '../../api/calls';
import { useLessonSpeak } from '../editor/useLessonSpeak';
import { GameFeedbackItemCard } from '../calls/GameFeedbackItem';
import { track } from '../../services/analytics';
import '../calls/activities/activities.css';

function shortWhen(ms: number): string {
  return ms ? new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
}

function GameEntries({ history, activityId }: { history: GameHistory; activityId: string }) {
  const speak = useLessonSpeak();
  return (
    <>
      {gameHistoryOf(history, activityId).map(({ play, items }) => {
        const look = items.filter(isWorthALook);
        return (
          <div key={play.session_id} className="gm-play" data-testid="tutor-game-play">
            <div className="gm-play-head">
              <span className="gm-play-when">{shortWhen(play.played_at)}</span>
              <span className="gm-play-where">{playWhere(play)}</span>
              <span className="gm-play-stars">{playStars(play)}</span>
            </div>
            {look.length > 0 && (
              <ul className="cr-gf-list">
                {look.map((it) => (
                  <GameFeedbackItemCard
                    key={it.id}
                    it={it}
                    speak={speak}
                    resolved={it.resolved}
                    where={<>Round {it.round + 1}{it.round_title ? ` · ${it.round_title}` : ''}</>}
                    action={it.resolved ? <span className="gm-play-note ok">✓ Gone over</span> : null}
                  />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </>
  );
}

export function GameHistorySection({ relId, studentName }: { relId: string; studentName: string }) {
  const q = useQuery({ queryKey: ['student-game-history', relId], queryFn: () => getStudentGameHistory(relId), staleTime: 60_000, retry: 1 });
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const history = q.data;
  if (!history || history.plays.length === 0) return null;
  const games = playedGames(history);
  const left = games.reduce((n, g) => n + g.to_go_over, 0);
  return (
    <section className="detail-section" id="games" data-testid="tutor-game-history">
      <h2>🎲 Games</h2>
      <p className="gm-tutor-blurb">
        The games {studentName} played with you and in person, with the feedback on what they said
        {left > 0 ? ` — ${left} item${left === 1 ? '' : 's'} not gone over yet` : ''}.
      </p>
      {games.map((g) => (
        <details
          key={g.activity_id}
          className="gm-tutor-game"
          data-testid="tutor-game"
          onToggle={(e) => {
            if (!(e.currentTarget as HTMLDetailsElement).open || opened.has(g.activity_id)) return;
            setOpened(new Set(opened).add(g.activity_id));
            track('call.game_history_open', { view: 'student_page', plays: g.plays, to_go_over: g.to_go_over });
          }}
        >
          <summary>
            <span className="gm-tutor-title">{g.title}</span>
            <span className="gm-tutor-meta">
              played ×{g.plays}
              {g.to_go_over > 0 && <span className="gm-dot" aria-label={`${g.to_go_over} to go over`}>{g.to_go_over}</span>}
            </span>
          </summary>
          {opened.has(g.activity_id) && <GameEntries history={history} activityId={g.activity_id} />}
        </details>
      ))}
    </section>
  );
}
