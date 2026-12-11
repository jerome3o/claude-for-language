/**
 * 🎲 Game feedback on the call review page (docs/VIDEO_CALLS.md "Game feedback"; shared/call-activities/gameFeedback.ts):
 * what the student said in each game round (as his mic heard it) with a more natural way to say it and a short hint,
 * and each bit of English with how to say it in Chinese. Fine-as-said rounds are folded into one line. The student and
 * his tutor both see it; while the after-the-call job is still writing, a quiet line says so (the page polls).
 */
import { useEffect, useRef } from 'react';
import { gameFeedbackHeadline, gameFeedbackSummary, type GameFeedbackItem } from '@shared/call-activities';
import { useLessonSpeak } from '../editor/useLessonSpeak';
import { GameFeedbackItemCard } from './GameFeedbackItem';
import './gameFeedback.css';
import { track } from '../../services/analytics';

export function GameFeedbackSection({ items, role }: { items: GameFeedbackItem[]; role: 'student' | 'tutor' }) {
  const speak = useLessonSpeak();
  const headline = gameFeedbackHeadline(items);
  const sum = gameFeedbackSummary(items);
  const seen = useRef(false);
  useEffect(() => {
    if (seen.current || items.length === 0) return;
    seen.current = true;
    track('call.game_feedback_view', { items: sum.total, ready: sum.ready, waiting: sum.waiting, role });
  }, [items.length, sum.total, sum.ready, sum.waiting, role]);
  if (!headline) return null;
  const toLook = items.filter((it) => it.status !== 'clean' && !(it.status === 'done' && it.kind === 'speech' && it.natural === true));
  const fine = items.filter((it) => !toLook.includes(it));
  return (
    <section className="detail-section cr-section" data-testid="review-game-feedback">
      <h2>🎲 Game feedback</h2>
      <p className="cr-gf-headline" role="status" data-testid="game-feedback-headline" data-waiting={sum.waiting > 0 ? '1' : '0'}>
        {headline}
      </p>
      <p className="cr-muted">What you said in the games, as the microphone heard it — a slip may be the transcription, not you.</p>
      <ul className="cr-gf-list">
        {toLook.map((it) => (
          <GameFeedbackItemCard key={it.id} it={it} speak={speak} />
        ))}
      </ul>
      {fine.length > 0 && (
        <details className="cr-gf-fine" data-testid="game-feedback-fine">
          <summary>✓ {fine.length} said naturally</summary>
          <ul>
            {fine.map((it) => (
              <li key={it.id} lang="zh">{it.activity_title} · round {it.round + 1}: {it.heard}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
