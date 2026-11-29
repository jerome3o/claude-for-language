/**
 * Jev's instant read shown WHILE Claude's own check of the same answer runs (docs/INSTANT_FEEDBACK.md "Rollout"):
 * the reliable flags at once ("Hard to follow", "Something's off", "Could be more natural") or "Clear · checking…"
 * instead of a blank wait — chips only, never a verdict, never a button: Claude stays the grader of record and its card
 * replaces this line when it lands. `request` = the answer being checked (null = nothing); `checking` = Claude's check
 * is on its way. Lab: `InstantWhileChecking` in ui/study/InstantFeedbackViews.kt.
 */
import type { InstantSurface } from '@shared/instant-feedback';
import type { InstantRequest } from '../../api/instantFeedback';
import { InstantFeedbackLine, useInstantFeedback } from './InstantFeedbackLine';

/** The instant surface of a lesson answer check's exercise type (null = none: the device or another check decides). */
export function instantSurfaceForExercise(exerciseType: string): InstantSurface | null {
  if (exerciseType === 'translate' || exerciseType === 'listen_translate') return 'translate';
  if (exerciseType === 'oral_expression' || exerciseType === 'speak') return 'oral';
  if (exerciseType === 'sentence_making') return 'sentence_making';
  return null;
}

export function InstantWhileChecking({ request, checking, where = 'lesson', testId }: {
  request: InstantRequest | null;
  checking: boolean;
  where?: string;
  testId?: string;
}) {
  const state = useInstantFeedback(checking ? request : null, checking && typeof navigator !== 'undefined' && navigator.onLine !== false);
  if (!checking || !request || state.status !== 'done') return null;
  return (
    <div className="instant-while-checking" data-testid={testId ?? 'instant-while-checking'}>
      <InstantFeedbackLine surface={request.surface} state={state} sentence={request.answer} claudeChecking where={where} />
    </div>
  );
}
