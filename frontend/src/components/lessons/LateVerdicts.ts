/**
 * A Claude check that outlives its exercise (docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first"): a "Make a
 * sentence" continued on Jev's instant ✓ hands its still-running check to the lesson player, which applies the verdict
 * when it lands (shared/study/lessonRun.ts `applyLateVerdict`: agreed → nothing changes; overturned → the retry round,
 * or missed first time once the run is through). Lab: `LateChecks` in ui/lessons/LessonPlayer.kt.
 */
import { createContext, useContext } from 'react';
import type { SentenceFeedback } from '@shared/lesson';

/** Claude's verdict on the sentence: `right` = sentenceCheckView(…).right. */
export interface LateSentenceVerdict {
  right: boolean;
  feedback: SentenceFeedback;
}

/** The check handed off on Continue: resolves to the verdict, or null when none comes (offline, a failure). */
export interface LateCheck {
  promise: Promise<LateSentenceVerdict | null>;
  /** When Check was tapped (ms) — analytics' wait. */
  started: number;
  input: 'spoken' | 'edited' | 'typed';
}

export interface LateVerdictSink {
  /** Called right BEFORE `onNext(true, …)`: the next answer the player records carries this check. */
  handOff(check: LateCheck): void;
}

const LateVerdictContext = createContext<LateVerdictSink | null>(null);

export const LateVerdictProvider = LateVerdictContext.Provider;

/** The player's sink (null outside a lesson player — the editor preview: the instant ✓ then simply stands). */
export function useLateVerdicts(): LateVerdictSink | null {
  return useContext(LateVerdictContext);
}
