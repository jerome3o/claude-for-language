/**
 * 🎲 The call's student's best per in-call game (GET /api/calls/:id/game-bests; docs/VIDEO_CALLS.md
 * "The games menu & stars"), keyed by game id. Needs the internet: offline it is simply empty (the menu
 * shows no ★, nothing breaks).
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { GameBest } from '@shared/call-activities';
import { getGameBests } from '../api/calls';

export function useGameBests(callId: string | null | undefined) {
  const query = useQuery({
    queryKey: ['call-game-bests', callId],
    queryFn: () => getGameBests(callId!),
    enabled: !!callId,
    staleTime: 10_000,
    retry: 1,
  });
  const bests = useMemo(() => {
    const out: Record<string, GameBest> = {};
    for (const b of query.data?.bests ?? []) out[b.activity_id] = b;
    return out;
  }, [query.data]);
  return { bests, loaded: query.isSuccess, refetch: query.refetch };
}
