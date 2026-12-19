import { useState } from 'react';
import { MINI_GOAL_CHOICES, MINI_GOAL_OFF, miniGoalChipLabel, miniGoalSettingLabel, miniGoalSummary } from '@shared/study/miniGoal';
import { saveMiniGoal, useMiniGoal } from '../../services/miniGoal';
import { track } from '../../services/analytics';

/**
 * Settings → Study → "Mini goal" (per account, every 20 cards by default — shared/study/miniGoal.ts, docs/STUDY_SESSION.md
 * "Mini goals"): a small celebration and a chance to take a break every 10 / 20 / 30 cards reviewed in the study day;
 * Off = none. Saved on the device at once.
 */
export function MiniGoalSetting() {
  const chunk = useMiniGoal();
  const [error, setError] = useState<string | null>(null);
  const choose = (next: number) => {
    if (next === chunk) return;
    setError(null);
    track('settings.mini_goal', { chunk: next });
    saveMiniGoal(next).catch((err) => setError(err instanceof Error ? `Saved on this device — ${err.message}` : null));
  };
  return (
    <div className="settings-subsetting" data-testid="mini-goal">
      <div className="settings-subsetting-title" id="mini-goal-label">🎯 Mini goal</div>
      <div className="settings-segmented" role="radiogroup" aria-labelledby="mini-goal-label">
        {[...MINI_GOAL_CHOICES, MINI_GOAL_OFF].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={chunk === n}
            aria-label={miniGoalSettingLabel(n)}
            className={`settings-segment${chunk === n ? ' selected' : ''}`}
            onClick={() => choose(n)}
            data-testid={`mini-goal-${n}`}
          >
            {miniGoalChipLabel(n)}
          </button>
        ))}
      </div>
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>{miniGoalSummary(chunk)}</p>
      {error && <p className="settings-section-desc" role="alert">{error}</p>}
    </div>
  );
}
