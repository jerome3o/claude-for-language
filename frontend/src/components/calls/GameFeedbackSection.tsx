/**
 * 🎲 Game feedback on the call review page (docs/VIDEO_CALLS.md "Game feedback"; shared/call-activities/gameFeedback.ts):
 * what the student said in each game round (as his mic heard it) with a more natural way to say it and a short hint,
 * and each bit of English with how to say it in Chinese. Fine-as-said rounds are folded into one line. The student and
 * his tutor both see it; while the after-the-call job is still writing, a quiet line says so (the page polls).
 */
import { useEffect, useRef } from 'react';
import { gameFeedbackHeadline, gameFeedbackSummary, type GameFeedbackItem } from '@shared/call-activities';
import { useLessonSpeak } from '../editor/useLessonSpeak';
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
          <li key={it.id} className={`cr-gf-item ${it.kind}`} data-testid="game-feedback-item" data-kind={it.kind} data-status={it.status}>
            <div className="cr-gf-where">
              {it.activity_title} · round {it.round + 1}
              {it.kind === 'english' && <span className="cr-gf-tag">🇬🇧 English</span>}
            </div>
            <div className="cr-gf-heard">
              {it.kind === 'english' ? 'You said: ' : 'Heard as: '}
              <span lang={it.kind === 'english' ? 'en' : 'zh'}>“{it.heard}”</span>
            </div>
            {it.status === 'done' && it.better_hanzi ? (
              <div className="cr-gf-better" data-testid="game-feedback-better">
                <span className="cr-gf-label">{it.kind === 'english' ? 'In Chinese' : 'More natural'}</span>
                <span className="cr-gf-hanzi" lang="zh">{it.better_hanzi}</span>
                <button type="button" className="cr-gf-play" aria-label={`Play ${it.better_hanzi}`} onClick={() => speak(it.better_hanzi!)}>▶</button>
                {it.better_pinyin && <span className="cr-gf-pinyin">{it.better_pinyin}</span>}
                {it.better_english && <span className="cr-gf-english">{it.better_english}</span>}
              </div>
            ) : it.status === 'pending' || it.status === 'working' ? (
              <div className="cr-muted">Feedback is being written…</div>
            ) : it.status === 'failed' ? (
              <div className="cr-muted">Couldn’t write feedback for this one.</div>
            ) : null}
            {it.status === 'done' && it.hint && <div className="cr-gf-hint">💡 {it.hint}</div>}
          </li>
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
