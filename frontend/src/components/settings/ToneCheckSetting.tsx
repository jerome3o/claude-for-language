import { useEffect, useState } from 'react';
import { DEFAULT_TONE_CHECK, TONE_CHECK_COPY, TONE_CHECK_MODES, TONE_CHECK_NOTE, type ToneCheckMode } from '@shared/pronunciation/toneCheck';
import { updateToneCheck } from '../../api/client';
import { TONE_CHECK_CHANGED, readToneCheckMode, writeToneCheckMode } from '../../services/toneCheck';
import { track } from '../../services/analytics';

/**
 * Settings → Cards & answers → "Tone check" (per account, Fussy by default; shared/pronunciation/toneCheck.ts,
 * docs/STUDY_SESSION.md "Tone check"): how a spoken answer's tones are judged — Fussy (a tone that doesn't sound
 * native makes it wrong), Normal (only a clearly wrong one) or Off (the transcript alone). Shown from the device's
 * cache (offline too), saved on the server.
 */
export function ToneCheckSetting() {
  const [mode, setMode] = useState<ToneCheckMode>(readToneCheckMode);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onChange = () => setMode(readToneCheckMode());
    window.addEventListener(TONE_CHECK_CHANGED, onChange);
    return () => window.removeEventListener(TONE_CHECK_CHANGED, onChange);
  }, []);

  const choose = async (next: ToneCheckMode) => {
    if (next === mode || saving) return;
    const before = mode;
    setMode(next);
    setError(null);
    setSaving(true);
    writeToneCheckMode(next);
    track('settings.tone_check', { mode: next, from: before });
    try {
      writeToneCheckMode(await updateToneCheck(next === DEFAULT_TONE_CHECK ? null : next));
    } catch (err) {
      writeToneCheckMode(before);
      setMode(before);
      setError(err instanceof Error && navigator.onLine ? err.message : 'You are offline — try again when you have a connection.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <fieldset className="settings-radio-group" data-testid="tone-check">
      <legend>Tone check</legend>
      <p className="settings-section-desc" style={{ marginTop: '0.25rem' }}>
        When you say an answer, each character is also scored for its tone. {TONE_CHECK_NOTE}
      </p>
      {TONE_CHECK_MODES.map((m) => (
        <label key={m} className="settings-toggle-row" style={{ alignItems: 'flex-start' }}>
          <input
            type="radio"
            name="tone-check"
            value={m}
            checked={mode === m}
            disabled={saving}
            onChange={() => void choose(m)}
            data-testid={`tone-check-${m}`}
          />
          <span>
            {TONE_CHECK_COPY[m].label}
            {m === DEFAULT_TONE_CHECK && ' (default)'}
            <span className="settings-radio-hint">{TONE_CHECK_COPY[m].description}</span>
          </span>
        </label>
      ))}
      {error && <div className="export-error">{error}</div>}
    </fieldset>
  );
}
