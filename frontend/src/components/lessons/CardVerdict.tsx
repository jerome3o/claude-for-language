/**
 * The card a lesson exercise sits on, told what it showed (shared/homework/stack.ts "The card turns round"; docs/HOMEWORK.md
 * "Homework stack" → "The card turns round"). Only the 📚 homework stack provides a sink: there the CARD turns round when
 * the exercise shows its answer side and wears the verdict (a small burst + the feel when right, a shake when wrong), so
 * the exercise's own pieces report to it instead of bursting / buzzing themselves. Everywhere else (the lesson player,
 * the editor preview…) there is no sink and every piece behaves as before.
 * Lab: `LocalCardVerdict` / `CardVerdict` in ui/lessons/LessonFeedbackViews.kt.
 */
import { createContext, useContext, useEffect } from 'react';
import type { StackCardSignal } from '@shared/homework/stack';

export type CardVerdictSink = (signal: StackCardSignal) => void;

export const CardVerdictContext = createContext<CardVerdictSink | null>(null);

/** The card's sink, or null outside the stack. */
export function useCardVerdict(): CardVerdictSink | null {
  return useContext(CardVerdictContext);
}

/** Tells the card [signal] when it appears (and when it changes); nothing outside the stack. Renders nothing. */
export function CardVerdict({ signal }: { signal: StackCardSignal | null }) {
  const sink = useContext(CardVerdictContext);
  useEffect(() => {
    if (signal && sink) sink(signal);
  }, [signal, sink]);
  return null;
}
