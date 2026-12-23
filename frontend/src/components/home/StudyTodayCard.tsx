import { settingsPath } from '@shared/nav/menu';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { QueueCounts } from '../../types';
import { describeDue, breakdownRows } from './studyEstimate';
import { bumpedLabel, pausedNewCardsLabel, PAUSED_NEW_CARDS_DETAIL, type ReviewLoadState } from '@shared/decks';

interface StudyTodayCardProps {
  counts: QueueCounts;
  totalDue: number;
  /** Counts are still loading and nothing is cached. */
  isLoading: boolean;
  /** A full sync has completed at least once on this device (undefined = unknown yet). */
  hasSyncedOnce: boolean | undefined;
  isSyncing: boolean;
  isOnline: boolean;
  hasDecks: boolean;
  hasMoreNew: boolean;
  onStudy: () => void;
  onMoreNew: () => void;
  /** "⚡ Study it today": bumped words in today's pocket (their cards are in the counts). */
  bumped?: number;
  /** "Pause new cards on heavy days" (shared/decks/review-load.ts): says why there are no new cards today. */
  reviewLoad?: ReviewLoadState | null;
}

/** "⏸ New cards paused — 124 cards reviewed or due today (limit 100)" + what else waits; nothing on a normal day. */
function PausedLine({ reviewLoad }: { reviewLoad?: ReviewLoadState | null }) {
  const label = pausedNewCardsLabel(reviewLoad);
  if (!label) return null;
  return (
    <div className="home-paused" data-testid="home-new-paused">
      <span className="home-paused-label"><span aria-hidden="true">⏸</span> {label}</span>
      <span className="home-paused-detail">
        {PAUSED_NEW_CARDS_DETAIL} <Link to={settingsPath('study', 'new-cards')}>Change</Link>
      </span>
    </div>
  );
}

/**
 * The one thing the home is for: a Study button with a plain-words subtitle.
 * The four-colour queue arithmetic lives behind the ⓘ (and in the session
 * header, untouched).
 */
export function StudyTodayCard({
  counts, totalDue, isLoading, hasSyncedOnce, isSyncing, isOnline, hasDecks, hasMoreNew, onStudy, onMoreNew, bumped = 0, reviewLoad,
}: StudyTodayCardProps) {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showBreakdown) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) setShowBreakdown(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowBreakdown(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('touchstart', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [showBreakdown]);

  if (isLoading) {
    return (
      <div className="card home-study-card" aria-busy="true">
        <div className="home-study-loading">
          <span className="spinner home-spinner" />
          <span className="text-light">Loading cards…</span>
        </div>
      </div>
    );
  }

  if (totalDue > 0) {
    const rows = breakdownRows(counts).filter(r => r.count > 0);
    return (
      <div className="card home-study-card">
        <button type="button" className="btn btn-primary btn-lg btn-block home-study-btn" onClick={onStudy}>
          Study today's cards
        </button>
        <div className="home-study-subtitle" ref={popoverRef}>
          <span>{describeDue(totalDue)}</span>
          <button
            type="button"
            className="home-info-btn"
            aria-label="What's in today's cards"
            aria-expanded={showBreakdown}
            onClick={() => setShowBreakdown(v => !v)}
          >
            ⓘ
          </button>
          {showBreakdown && (
            <div className="home-breakdown" role="dialog" aria-label="Today's cards">
              <ul>
                {bumped > 0 && (
                  <li key="bumped">
                    <span aria-hidden="true">⚡</span> <strong>{bumped}</strong> bumped {bumped === 1 ? 'word' : 'words'} — first in the session
                  </li>
                )}
                {rows.map(row => (
                  <li key={row.key}>
                    <span className="home-breakdown-dot" style={{ background: row.color }} aria-hidden="true" />
                    <strong>{row.count}</strong> {row.label}
                  </li>
                ))}
              </ul>
              <p className="home-breakdown-note">
                Same order as the session header. New words are limited per day; Again puts a card back into learning.
              </p>
            </div>
          )}
        </div>
        {bumped > 0 && (
          // Tappable (docs/CHAT.md "Tool lines you can tap" → the flow audit): the words are listed under Up next's "⚡ Today".
          <Link to="/up-next" className="home-bumped home-bumped-link" data-testid="home-bumped-link" aria-label={`${bumpedLabel(bumped)} — see them`}>
            <span data-testid="home-bumped">{bumpedLabel(bumped)}</span>
            <span aria-hidden="true">›</span>
          </Link>
        )}
        <PausedLine reviewLoad={reviewLoad} />
      </div>
    );
  }

  // Nothing due. Only claim "done" once this device has really synced —
  // an empty cache on a fresh phone is not a finished day.
  if (!hasSyncedOnce || (!hasDecks && isSyncing)) {
    return (
      <div className="card home-study-card">
        <div className="home-study-loading">
          {isOnline ? <span className="spinner home-spinner" /> : <span aria-hidden="true">📡</span>}
          <span className="text-light">
            {isOnline ? 'Getting your words…' : 'Connect to the internet once to download your words.'}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="card home-study-card">
      <button type="button" className="btn btn-secondary btn-lg btn-block home-study-btn" onClick={onStudy}>
        ✓ Flashcards done
      </button>
      <div className="home-study-subtitle">
        {hasMoreNew ? (
          <button type="button" className="btn-link home-more-link" onClick={onMoreNew}>
            Study 10 more new cards
          </button>
        ) : (
          <span>Nothing due right now — see you tomorrow.</span>
        )}
      </div>
      <PausedLine reviewLoad={reviewLoad} />
    </div>
  );
}
