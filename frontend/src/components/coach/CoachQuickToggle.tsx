/**
 * The Coach's mode (docs/CHAT.md "⚡ Quick check (beta)"): Full (✏️ Check = Claude's full check, the default) or
 * ⚡ Quick (beta: Jev's instant read only, with 💡 hints on demand). Remembered per device (services/coachQuick.ts).
 *
 * One on / off switch, "⚡ Quick · beta [◯—]": on the Chats box under the box beside the hint, only while ✏️ Check /
 * ⚡ Quick check is offered (ChatsComposer); on the Quick check page in its header (on — turning it off goes back to
 * Full). Lab: `CoachQuickToggle` in ui/coach/CoachQuickScreen.kt.
 */
import { COACH_MODE_LABEL, COACH_QUICK_BETA, COACH_QUICK_TOGGLE_A11Y, type CoachMode } from '@shared/coach/quick';
import './coach-quick.css';

export function CoachQuickToggle({ mode, onChange }: { mode: CoachMode; onChange: (mode: CoachMode) => void }) {
  const on = mode === 'quick';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={COACH_QUICK_TOGGLE_A11Y}
      className={`coach-quick-toggle${on ? ' coach-quick-toggle-on' : ''}`}
      onClick={() => onChange(on ? 'full' : 'quick')}
      data-testid="coach-quick-toggle"
    >
      <span className="coach-quick-toggle-label" aria-hidden="true">
        {COACH_MODE_LABEL.quick}
        <span className="coach-mode-beta">{COACH_QUICK_BETA}</span>
      </span>
      <span className="coach-quick-toggle-track" aria-hidden="true">
        <span className="coach-quick-toggle-thumb" />
      </span>
    </button>
  );
}
