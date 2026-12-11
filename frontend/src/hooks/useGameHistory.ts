/**
 * 🕘 My game history (docs/VIDEO_CALLS.md "🕘 Game history"; services/gameHistory.ts): the cached history at once (works
 * offline), refreshed from the server when online; "✓ Got it" changes it at once and is sent when there is a connection.
 */
import { useCallback, useEffect, useState } from 'react';
import { withResolved, type GameHistory, type GameHistoryItem } from '@shared/call-activities';
import { useNetwork } from '../contexts/NetworkContext';
import { cachedGameHistory, markGameFeedback, refreshGameHistory } from '../services/gameHistory';
import { track } from '../services/analytics';

export interface GameHistoryState {
  history: GameHistory | null;
  loading: boolean;
  onResolve: (item: Pick<GameHistoryItem, 'id' | 'kind'>, resolved: boolean) => void;
}

export function useGameHistory(enabled = true): GameHistoryState {
  const { isOnline } = useNetwork();
  const [history, setHistory] = useState<GameHistory | null>(null);
  const [loading, setLoading] = useState(enabled);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void cachedGameHistory().then((h) => {
      if (live && h) setHistory((cur) => cur ?? h);
    });
    if (isOnline) {
      refreshGameHistory()
        .then((h) => live && setHistory(h))
        .catch(() => undefined)
        .finally(() => live && setLoading(false));
    } else setLoading(false);
    return () => {
      live = false;
    };
  }, [enabled, isOnline]);
  const onResolve = useCallback(
    (item: Pick<GameHistoryItem, 'id' | 'kind'>, resolved: boolean) => {
      setHistory((cur) => (cur ? { ...cur, feedback: withResolved(cur.feedback, { [item.id]: resolved }) } : cur));
      track('call.game_feedback_resolve', { kind: item.kind, resolved, offline: !isOnline });
      void markGameFeedback(item.id, resolved, isOnline);
    },
    [isOnline],
  );
  return { history, loading, onResolve };
}
