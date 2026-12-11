/**
 * 🎲 One game-feedback item (shared/call-activities/gameFeedback.ts): where it was said, what the mic heard (or the
 * English he used), a more natural way / how to say it in Chinese with ▶, pinyin and English, and the 💡 hint. Used by
 * the call review page's Game feedback and 🕘 the game history in the games menu (which adds "✓ Got it").
 */
import type { ReactNode } from 'react';
import type { GameFeedbackItem } from '@shared/call-activities';
import './gameFeedback.css';

export function GameFeedbackItemCard({
  it,
  speak,
  where,
  action,
  resolved = false,
}: {
  it: GameFeedbackItem;
  speak: (text: string) => void;
  /** The line above (default "<game> · round N"). */
  where?: ReactNode;
  /** A control at the end (the history's "✓ Got it"). */
  action?: ReactNode;
  /** Marked "Got it": shown quieter. */
  resolved?: boolean;
}) {
  return (
    <li className={`cr-gf-item ${it.kind}${resolved ? ' resolved' : ''}`} data-testid="game-feedback-item" data-kind={it.kind} data-status={it.status} data-resolved={resolved ? '1' : '0'}>
      <div className="cr-gf-where">
        {where ?? <>{it.activity_title} · round {it.round + 1}</>}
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
      {action && <div className="cr-gf-actions">{action}</div>}
    </li>
  );
}
