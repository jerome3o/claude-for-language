import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { planView, type PlanView } from '@shared/study/dailyPlan';
import { sessionCountsNewer, totalAfterSession } from '@shared/study/homeCounts';
import { allocateQueueCounts, sumQueueCounts } from '../../db/database';
import { useRawQueueCounts } from '../../hooks/useOfflineData';
import { useDailyPlan, usePlanDay } from '../../services/dailyPlan';
import { getDueReaders } from '../../services/reader-study';
import { useSessionCounts } from '../../services/sessionCounts';
import { studyToday } from '../../services/studyDay';
import { readBonus } from '../../utils/bonusNewCards';
import { useHomeworkStackSummary } from '../homework/HomeworkStackEntry';

/** Flashcards left today as Home counts them (the session's own numbers while they are newer); null = not known yet. */
function useCardsLeft(): number | null {
  const { byDeck, isLoading, stamp } = useRawQueueCounts();
  const session = useSessionCounts();
  return useMemo(() => {
    const perDeck = allocateQueueCounts(byDeck, readBonus(undefined));
    const base = isLoading ? null : sumQueueCounts(perDeck.values());
    const total = session && sessionCountsNewer(session, isLoading ? null : stamp, studyToday())
      ? totalAfterSession(base, Object.fromEntries(perDeck), session) : base;
    return total ? total.new + total.secondaryNew + total.learning + total.review : null;
  }, [byDeck, isLoading, stamp, session]);
}

/** Today's plan as it stands. `cardsLeft` = a screen that knows better than the count (the session's end: 0). */
export function usePlanView(cardsLeft?: number | null): PlanView {
  const plan = useDailyPlan();
  const day = usePlanDay();
  const counted = useCardsLeft();
  const exercises = useHomeworkStackSummary()?.count;
  const story = useLiveQuery(async () => (await getDueReaders().catch(() => []))[0] ?? null, []);
  return useMemo(() => planView(plan.steps, day, {
    cardsLeft: cardsLeft !== undefined ? cardsLeft : counted,
    exercises: exercises ?? null,
    reader: story ? { title: story.title_english || story.title_chinese, to: `/readers/${story.id}` } : null,
    app: 'web',
  }), [plan, day, cardsLeft, counted, exercises, story]);
}
