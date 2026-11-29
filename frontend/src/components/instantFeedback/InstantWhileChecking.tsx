/**
 * Jev's instant pills on a checked answer (docs/INSTANT_FEEDBACK.md "Rollout" + "Pills Claude sees"; Jerome says "GIF"):
 *
 * - WHILE Claude checks: the reliable flags at once ("Hard to follow", "Something's off", "Could be more natural") or
 *   "Clear · checking…" — chips only, never a verdict, never a button.
 * - AFTER Claude's check lands (`done`): the same pills KEPT as a compact row on Claude's result, each with Claude's word
 *   on it (the check was told the pills — `claude`): a flag Claude disagrees with is struck ("Claude: actually fine" /
 *   "Checked again: fine"), a ✓-ish pill it disagrees with turns into a flag with its note. Tapping a pill opens a 1–2
 *   line reason specific to HIS answer (`POST /api/instant-feedback/explain`), inline under the row.
 *
 * Claude stays the grader of record (shared/instant-feedback/pills.ts `reconcileWithPills`). Lab: `InstantWhileChecking`
 * in ui/study/InstantFeedbackViews.kt.
 */
import { useState } from 'react';
import {
  pillRow, PILL_REASON_FAILED, PILL_REASON_LOADING, PILL_REASON_OFFLINE,
  type ClaudePills, type InstantResult, type PillId, type PillView,
} from '@shared/instant-feedback';
import { explainPill, PillReasonUnavailable, type InstantRequest } from '../../api/instantFeedback';
import { InstantFeedbackLine, useInstantFeedback } from './InstantFeedbackLine';
import { track } from '../../services/analytics';
import './InstantFeedbackLine.css';

export { instantSurfaceForExercise } from '@shared/instant-feedback';

export function InstantWhileChecking({ request, checking, done = false, claude, where = 'lesson', testId }: {
  request: InstantRequest | null;
  checking: boolean;
  /** Claude's check of the same answer is in: keep the pills, with Claude's word on each. */
  done?: boolean;
  /** What that check said about the pills (its reply's `instant` + `pills`); absent = an older server / a device-cached check. */
  claude?: ClaudePills | null;
  where?: string;
  testId?: string;
}) {
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  // After Claude's check: the read it was told about (none to fetch); else the one this device asks for.
  const wanted = checking || (done && !claude?.instant);
  const state = useInstantFeedback(wanted ? request : null, wanted && online);
  if (!request) return null;
  if (checking) {
    if (state.status !== 'done') return null;
    return (
      <div className="instant-while-checking" data-testid={testId ?? 'instant-while-checking'}>
        <InstantFeedbackLine surface={request.surface} state={state} sentence={request.answer} claudeChecking where={where} />
      </div>
    );
  }
  if (!done) return null;
  // The pills Claude was told about first (what it reviewed); else the ones this device fetched.
  const result: InstantResult | null = claude?.instant ?? (state.status === 'done' ? state.response.result : null);
  if (!result) return null;
  return (
    <InstantPillRow
      request={request}
      result={result}
      claude={claude ?? null}
      where={where}
      testId={testId ? `${testId}-pills` : 'instant-pills'}
    />
  );
}

type Reason = { pill: PillId; status: 'loading' | 'done' | 'offline' | 'failed'; text?: string };

/** The kept pill row (after Claude's check): tappable, each with Claude's word. */
export function InstantPillRow({ request, result, claude, where, testId = 'instant-pills' }: {
  request: InstantRequest;
  result: InstantResult;
  claude: ClaudePills | null;
  where?: string;
  testId?: string;
}) {
  const [reason, setReason] = useState<Reason | null>(null);
  const pills = pillRow(result, { checking: false, review: claude?.pills.review ?? null, checkedAgain: claude?.pills.checked_again ?? [] });
  if (!pills.length) return null;
  const tap = (p: PillView) => {
    if (!p.tappable) return;
    if (reason?.pill === p.id) { setReason(null); return; }
    track('feedback.pill_tap', { surface: request.surface, pill: p.id, state: p.state, ...(where ? { where } : {}) });
    const review = claude?.pills.review.find((r) => r.id === p.id) ?? null;
    setReason({ pill: p.id, status: 'loading' });
    const began = Date.now();
    explainPill(request, p.id, review).then(
      (r) => {
        setReason((cur) => (cur?.pill === p.id ? { pill: p.id, status: 'done', text: r.reason } : cur));
        track('feedback.pill_reason', { surface: request.surface, pill: p.id, result: 'shown', cached: r.cached, ms: Date.now() - began, ...(where ? { where } : {}) });
      },
      (e) => {
        const offline = e instanceof PillReasonUnavailable && e.offline;
        setReason((cur) => (cur?.pill === p.id ? { pill: p.id, status: offline ? 'offline' : 'failed' } : cur));
        track('feedback.pill_reason', { surface: request.surface, pill: p.id, result: offline ? 'offline' : 'failed', cached: false, ms: Date.now() - began, ...(where ? { where } : {}) });
      },
    );
  };
  return (
    <div className="instant-pills" data-testid={testId}>
      <div className="instant-pills-row">
        {pills.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`instant-chip instant-chip--${p.tone} instant-pill instant-pill--${p.state}${reason?.pill === p.id ? ' instant-pill--open' : ''}`}
            data-testid={`instant-pill-${p.id}`}
            data-state={p.state}
            aria-expanded={reason?.pill === p.id}
            onClick={(e) => { e.stopPropagation(); tap(p); }}
          >
            {p.tone === 'good' && <span className="instant-chip-icon" aria-hidden="true">✓</span>}
            {p.tone === 'flag' && <span className="instant-chip-icon" aria-hidden="true">≈</span>}
            <span className="instant-pill-label">{p.label}</span>
            <span className="instant-pill-caret" aria-hidden="true">▸</span>
          </button>
        ))}
      </div>
      {pills.filter((p) => p.note).map((p) => (
        <div key={p.id} className={`instant-pill-note instant-pill-note--${p.state}`} data-testid={`instant-pill-note-${p.id}`}>{p.note}</div>
      ))}
      {reason && (
        <div className="instant-pill-reason" role="status" data-testid="instant-pill-reason" data-state={reason.status}>
          {reason.status === 'loading' && <><span className="instant-dots" aria-hidden="true"><span /><span /><span /></span> {PILL_REASON_LOADING}</>}
          {reason.status === 'done' && reason.text}
          {reason.status === 'offline' && PILL_REASON_OFFLINE}
          {reason.status === 'failed' && PILL_REASON_FAILED}
        </div>
      )}
    </div>
  );
}
