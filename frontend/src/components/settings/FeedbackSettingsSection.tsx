import { useState } from 'react';
import { isShakeEnabled, setShakeEnabled, shakeSupported } from '../../services/feedback';
import { track } from '../../services/analytics';
import { FEEDBACK_COPY } from '@shared/feedback';

/** Settings → App: "Shake to send feedback" on phones, the keyboard way elsewhere (docs/FEEDBACK.md). Sending some: More. */
export function FeedbackSettingsSection() {
  const supported = shakeSupported();
  const [shake, setShake] = useState(isShakeEnabled);
  return (
    <div data-testid="feedback-settings">
      {supported ? (
        <label className="settings-toggle-row">
          <input
            type="checkbox"
            checked={shake}
            onChange={(e) => {
              setShake(e.target.checked);
              setShakeEnabled(e.target.checked);
              track('settings.change', { setting: 'shake_feedback', value: e.target.checked ? 'on' : 'off' });
            }}
            data-testid="feedback-shake-toggle"
          />
          <span>{FEEDBACK_COPY.shakeSetting}</span>
        </label>
      ) : (
        <strong>Send feedback from the keyboard</strong>
      )}
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>
        {supported ? 'Never during a call or a recording. ' : 'Shift + ? opens the feedback form. '}It is also at the bottom of More.
      </p>
    </div>
  );
}
