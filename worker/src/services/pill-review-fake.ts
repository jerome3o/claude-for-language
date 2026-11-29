/**
 * E2E_TEST_MODE / unit tests: the stand-in models' word on the instant pills (docs/INSTANT_FEEDBACK.md "Pills Claude
 * sees"). Reads the pill ids out of the prompt ("The learner is seeing these pills: … [id] …") and answers like a careful
 * checker would: a flag is agreed with when the stand-in's own grade is not right, a ✓-ish pill when it is.
 */
import { isFlagPill } from '@shared/instant-feedback';

const PILLS_LINE = /The learner is seeing these pills: (.+)/;

/** The pill ids named in a prompt ([] = none). */
export function pillIdsInPrompt(text: string): string[] {
  const line = text.match(PILLS_LINE)?.[1] ?? '';
  return [...line.matchAll(/\[([a-z_]+)\]/g)].map((m) => m[1]);
}

/** The stand-in's review. `overrule` = the pills it disagrees with whatever the grade (with their notes). */
export function fakePillReview(
  text: string, right: boolean, overrule: Record<string, string> = {}, notes: Record<string, string> = {},
): Array<{ id: string; agree: boolean; note: string }> {
  return pillIdsInPrompt(text).map((id) => {
    if (overrule[id] !== undefined) return { id, agree: false, note: overrule[id] };
    const agree = isFlagPill(id) ? !right : right;
    return { id, agree, note: notes[id] ?? (agree ? '' : isFlagPill(id) ? 'A native speaker would say it this way.' : 'There is a slip to fix.') };
  });
}
