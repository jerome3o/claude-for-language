import { useState } from 'react';
import { REVISION_BOX_CHOICES, REVISION_BOX_OFF, revisionBoxLabel, revisionBoxSummary } from '@shared/study/revisionPool';
import { saveRevisionBoxMinutes } from '../../services/revisionBox';
import { useRevisionBoxMinutes } from '../home/HomeworkHomeCard';
import { track } from '../../services/analytics';

/**
 * Settings → Lessons & homework → "Revision a day" (per account, about 20 minutes by default — shared/study/revisionPool.ts,
 * docs/STUDY_SESSION.md "Today's revision"): the mini lesson revisions due are ONE "🔁 Today's revision" row on
 * Home holding about this much; Off = a row per lesson's revision, as before. Saved on the device at once.
 */
export function RevisionBoxSetting() {
  const minutes = useRevisionBoxMinutes();
  const [error, setError] = useState<string | null>(null);
  const choose = (next: number) => {
    if (next === minutes) return;
    setError(null);
    track('settings.revision_box', { minutes: next });
    saveRevisionBoxMinutes(next).catch((err) => setError(err instanceof Error ? `Saved on this device — ${err.message}` : null));
  };
  const choices = [...REVISION_BOX_CHOICES, REVISION_BOX_OFF];
  return (
    <div className="settings-subsetting" data-testid="revision-box">
      <div className="settings-subsetting-title" id="revision-box-label">Revision a day</div>
      <div className="settings-segmented" role="radiogroup" aria-labelledby="revision-box-label">
        {choices.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={minutes === m}
            aria-label={revisionBoxLabel(m)}
            className={`settings-segment${minutes === m ? ' selected' : ''}`}
            onClick={() => choose(m)}
            data-testid={`revision-box-${m}`}
          >
            {m === REVISION_BOX_OFF ? 'Off' : `${m} min`}
          </button>
        ))}
      </div>
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>{revisionBoxSummary(minutes)}</p>
      {error && <p className="settings-section-desc" role="alert">{error}</p>}
    </div>
  );
}
