/**
 * ✗ Missed it / ✓ Got it under a checked lesson answer, by ONE rule (shared/lesson/selfAssess.ts; Lab `SelfAssess` in
 * ui/lessons/ExerciseKit.kt):
 * - clearly wrong (Claude `wrong`, or no verdict and "Quite different from the answer") → ✗ Missed it alone, filled, full
 *   width, and a quiet "I think I was right" link that asks first — no big ✓ Got it to hit by accident;
 * - otherwise the SUGGESTED one is the filled (primary) one (ringed as before); while Claude checks, neither is filled.
 */
import { useState } from 'react';
import {
  selfAssessView, SELF_ASSESS_DISPUTE, SELF_ASSESS_DISPUTE_ASK, SELF_ASSESS_DISPUTE_YES,
} from '@shared/lesson/selfAssess';
import type { AnswerCheckSuggestion, AnswerCheckVerdict } from '@shared/lesson/answerCheck';
import { TakeLockActions } from '../voice/TakeLock';
import { track } from '../../services/analytics';

export function SelfAssessButtons({ exerciseType, suggested, verdict, checking, far, missedLabel = '✗ Missed it', gotLabel = '✓ Got it', onMissed, onGot }: {
  exerciseType: string;
  suggested: AnswerCheckSuggestion | null;
  verdict: AnswerCheckVerdict | null;
  checking: boolean;
  /** The device's "Quite different from the answer" (`answerFarOff`). */
  far: boolean;
  missedLabel?: string;
  gotLabel?: string;
  onMissed: () => void;
  onGot: () => void;
}) {
  const view = selfAssessView({ suggested, verdict, checking, far });
  const [asking, setAsking] = useState(false);
  const cls = (which: 'got_it' | 'missed_it') =>
    `practice-btn${view.primary === which ? ' primary' : ''}${suggested === which ? ' suggested' : ''}`;
  if (!view.gotIt) {
    return (
      <>
        <TakeLockActions>
          <button className="practice-btn primary suggested" onClick={onMissed} data-testid="lesson-missed-it">{missedLabel}</button>
        </TakeLockActions>
        {!asking ? (
          <button
            type="button"
            className="self-assess-dispute"
            data-testid="lesson-dispute"
            onClick={() => { setAsking(true); track('lesson.self_assess_dispute', { exercise_type: exerciseType, step: 'asked' }); }}
          >
            {SELF_ASSESS_DISPUTE}
          </button>
        ) : (
          <div className="self-assess-dispute-ask" data-testid="lesson-dispute-ask">
            <span>{SELF_ASSESS_DISPUTE_ASK}</span>
            <button
              type="button"
              className="self-assess-dispute-yes"
              data-testid="lesson-dispute-yes"
              onClick={() => { track('lesson.self_assess_dispute', { exercise_type: exerciseType, step: 'confirmed' }); onGot(); }}
            >
              {SELF_ASSESS_DISPUTE_YES}
            </button>
          </div>
        )}
      </>
    );
  }
  return (
    <TakeLockActions>
      <button className={cls('missed_it')} onClick={onMissed} data-testid="lesson-missed-it">{missedLabel}</button>
      <button className={cls('got_it')} onClick={onGot} data-testid="lesson-got-it">{gotLabel}</button>
    </TakeLockActions>
  );
}
