import { useEffect, useState } from 'react';
import {
  STACK_REVISIONS_CHOICES,
  STACK_REVISIONS_OFF,
  stackRevisionsLabel,
  stackRevisionsSummary,
} from '@shared/homework/stack';
import { readStackRevisions, saveStackRevisions, STACK_REVISIONS_CHANGED } from '../../services/stackRevisions';
import { track } from '../../services/analytics';

/** Re-reads "Revisions in the homework stack a day" (0 = Off) whenever it changes (Settings, a sync). */
export function useStackRevisions(): number {
  const [n, setN] = useState(readStackRevisions);
  useEffect(() => {
    const sync = () => setN(readStackRevisions());
    window.addEventListener(STACK_REVISIONS_CHANGED, sync);
    return () => window.removeEventListener(STACK_REVISIONS_CHANGED, sync);
  }, []);
  return n;
}

/**
 * Settings → Lessons & homework → "Revisions in the homework stack a day" (per account, 5 by default — shared/homework/stack.ts,
 * docs/HOMEWORK.md "Homework stack"): up to this many exercises of the mini lesson revisions due join the 📚 Homework
 * stack each study day as green cards; Off = homework only. Saved on the device at once.
 */
export function StackRevisionsSetting() {
  const perDay = useStackRevisions();
  const [error, setError] = useState<string | null>(null);
  const choose = (next: number) => {
    if (next === perDay) return;
    setError(null);
    track('settings.stack_revisions', { per_day: next });
    saveStackRevisions(next).catch((err) => setError(err instanceof Error ? `Saved on this device — ${err.message}` : null));
  };
  // A value set elsewhere (another device, the API) that isn't one of the chips still shows as chosen.
  const choices = [...new Set([...STACK_REVISIONS_CHOICES, perDay])].filter((n) => n !== STACK_REVISIONS_OFF).sort((a, b) => a - b);
  return (
    <div className="settings-subsetting" data-testid="stack-revisions">
      <div className="settings-subsetting-title" id="stack-revisions-label">Revisions in the homework stack a day</div>
      <div className="settings-segmented" role="radiogroup" aria-labelledby="stack-revisions-label">
        {[...choices, STACK_REVISIONS_OFF].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={perDay === n}
            aria-label={stackRevisionsLabel(n)}
            className={`settings-segment${perDay === n ? ' selected' : ''}`}
            onClick={() => choose(n)}
            data-testid={`stack-revisions-${n}`}
          >
            {n === STACK_REVISIONS_OFF ? 'Off' : String(n)}
          </button>
        ))}
      </div>
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>{stackRevisionsSummary(perDay)}</p>
      {error && <p className="settings-section-desc" role="alert">{error}</p>}
    </div>
  );
}
