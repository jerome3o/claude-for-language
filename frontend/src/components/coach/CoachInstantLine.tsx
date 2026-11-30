/**
 * ✏️ Check's instant read while Claude checks (docs/CHAT.md "Instant read on ✏️ Check"; rules `coachCheckingLine` in
 * shared/coach/quick.ts): Jev's ~0.1 s read of the same sentence, shown inside the pending check card —
 * the flags at once (≈ Could be more natural …) with "Claude is checking…", or "✓ Looks natural · Claude is
 * checking…", or nothing (unsure / offline / Jev down). Mounted only while the check is pending, so Claude's card
 * replaces it: no instant chip ever sits next to the grade of record. Lab: `CoachInstantLine` in ui/coach.
 */
import { useEffect, useRef } from 'react';
import { coachCheckingLine, coachInstantRequest } from '@shared/coach/quick';
import { useInstantFeedback } from '../instantFeedback/InstantFeedbackLine';
import { coachInstantTappedAt } from '../../services/coachQuick';
import { track } from '../../services/analytics';
import '../instantFeedback/InstantFeedbackLine.css';

export function CoachInstantLine({ text }: { text: string }) {
  const request = coachInstantRequest(text);
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const state = useInstantFeedback(request, online);
  const line = coachCheckingLine(state.status === 'done' ? state.response.result : null);
  const tracked = useRef(false);
  useEffect(() => {
    if (!line || tracked.current || state.status !== 'done') return;
    tracked.current = true;
    const at = coachInstantTappedAt(text);
    track('coach.instant_line', {
      outcome: line.kind,
      flags: state.response.result.flags.length,
      cached: state.response.cached,
      ...(at ? { ms: Date.now() - at } : {}),
    });
  }, [line, state, text]);
  if (!line) return null;
  if (line.kind === 'clean') {
    return (
      <div className="coach-instant-line" data-testid="coach-instant-line" data-kind="clean">
        <span className="instant-chip instant-chip--good">
          <span className="instant-chip-icon" aria-hidden="true">✓</span>
          {line.label}
        </span>
      </div>
    );
  }
  return (
    <div className="coach-instant-line" data-testid="coach-instant-line" data-kind="flagged">
      <span className="instant-chips">
        {line.chips.map((c) => (
          <span key={c.id} className="instant-chip instant-chip--flag" data-testid={`coach-instant-chip-${c.id}`}>
            <span className="instant-chip-icon" aria-hidden="true">≈</span>
            {c.label}
          </span>
        ))}
      </span>
      <span className="coach-instant-note">{line.note}</span>
    </div>
  );
}
