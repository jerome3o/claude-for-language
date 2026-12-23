import { useState } from 'react';
import { saveRealVoicesEnabled } from '../../services/realVoices';
import { track } from '../../services/analytics';
import { useRealVoicesEnabled } from '../realVoices/RealVoices';

/**
 * Settings → Listening & voices: "🎧 Real voices (experimental)" (per account; docs/REAL_VOICES.md). On: the
 * explorer's Word view, the Add page and listening cards play the word as real people said it in
 * his podcasts and Watch videos.
 */
export function RealVoicesSetting() {
  const on = useRealVoicesEnabled();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <label className="settings-toggle-row" style={{ marginTop: '1rem' }}>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            const next = e.target.checked;
            setError(null);
            track('real_voices.setting', { on: next });
            saveRealVoicesEnabled(next).catch((err) => setError(err instanceof Error ? `Saved on this device — ${err.message}` : null));
          }}
          data-testid="real-voices-toggle"
        />
        <span>🎧 Real voices (experimental)</span>
      </label>
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>
        {on
          ? 'Words are also played as real people said them in your podcasts and Watch videos: in the language explorer, on the Add page, and on listening cards (audio only on the question side).'
          : 'Off — only the app’s own voices play.'}
      </p>
      {error && <p className="settings-section-desc" role="alert">{error}</p>}
    </>
  );
}
