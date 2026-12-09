/**
 * 🎤 Say it in a sentence (the listening card's answer side; shared/study/saySentence.ts): the takes of this session,
 * in memory only — practice, never a review event, never uploaded, gone on a reload. `practisedNaturally(cardId)` is
 * what a later "lock Easy until you said it naturally" setting would read (not built; docs/STUDY_SESSION.md).
 */
import { practisedNaturally as anyClean, saySentenceAttempts, type SaySentenceOutcome, type SaySentenceTry } from '@shared/study/saySentence';

const tries: SaySentenceTry[] = [];

export function recordSaySentence(cardId: string, outcome: SaySentenceOutcome): number {
  tries.push({ cardId, outcome });
  return saySentenceAttempts(tries, cardId);
}

/** How many takes this card has had this session. */
export function saySentenceTries(cardId: string): number {
  return saySentenceAttempts(tries, cardId);
}

/** This card got a clean sentence in this session. */
export function practisedNaturally(cardId: string): boolean {
  return anyClean(tries, cardId);
}

/** Tests. */
export function resetSaySentenceLog(): void {
  tries.length = 0;
}
