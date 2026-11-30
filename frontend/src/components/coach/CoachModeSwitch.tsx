/**
 * The Coach's mode (docs/CHAT.md "⚡ Quick check (beta)"): Full (✏️ Check = Claude's full check, the default) or
 * ⚡ Quick (beta: Jev's instant read only, with 💡 hints on demand). Remembered per device (services/coachQuick.ts).
 * On the Chats box's suggestions row and at the top of the Quick check page. Lab: `CoachModeSwitch` in ui/coach.
 */
import { COACH_MODE_LABEL, COACH_MODES, COACH_QUICK_BETA, type CoachMode } from '@shared/coach/quick';
import './coach-quick.css';

export function CoachModeSwitch({ mode, onChange }: { mode: CoachMode; onChange: (mode: CoachMode) => void }) {
  return (
    <div className="coach-mode-switch" role="radiogroup" aria-label="Coach mode" data-testid="coach-mode-switch">
      {COACH_MODES.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          className={mode === m ? 'coach-mode-on' : undefined}
          onClick={() => { if (mode !== m) onChange(m); }}
          data-testid={`coach-mode-${m}`}
        >
          {COACH_MODE_LABEL[m]}
          {m === 'quick' && <span className="coach-mode-beta">{COACH_QUICK_BETA}</span>}
        </button>
      ))}
    </div>
  );
}
