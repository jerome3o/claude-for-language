import { useEffect, useRef, useState } from 'react';
import {
  AS_MADE_START_TARGET,
  LISTENING_RAMP_EVERY_DAYS,
  LISTENING_TARGET_MAX,
  LISTENING_TARGET_MIN,
  LISTENING_TARGET_STEP,
  changeListeningSpeed,
  effectiveListeningTarget,
  listeningPercent,
  listeningSpeedWords,
  nextListeningStep,
  type ListeningSpeed,
} from '@shared/study/listeningSpeed';
import { updateListeningSpeed } from '../../api/client';
import {
  LISTENING_SPEED_CHANGED,
  markListeningTargetSeen,
  readListeningSpeed,
  writeListeningSpeed,
} from '../../services/listeningSpeed';
import { studyToday } from '../../services/studyDay';
import { track } from '../../services/analytics';

/**
 * Settings → Listening & voices → "Listening speed" (per account; shared/study/listeningSpeed.ts, docs/AUDIO.md "Listening
 * speed"): how fast stored card clips play, as a share of natural speech — the word, the card's sentence, example
 * sentences, the Sentence round, listening cards. Played faster or slower on the phone with the pitch kept; no clip
 * is remade. Default "As made" (each clip at the speed it was made: older clips 60 %, newer 80 %). "Speed up slowly"
 * adds 3 points every 14 study days up to his max. Shown from the device's cache (offline too), saved on the server.
 */
export function ListeningSpeedSetting() {
  const [setting, setSetting] = useState<ListeningSpeed>(readListeningSpeed);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = studyToday();
  const effective = effectiveListeningTarget(setting, today);
  // The slider's own position while dragging (saved when it settles).
  const [drag, setDrag] = useState<number | null>(null);
  const [dragMax, setDragMax] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onChange = () => setSetting(readListeningSpeed());
    window.addEventListener(LISTENING_SPEED_CHANGED, onChange);
    return () => {
      window.removeEventListener(LISTENING_SPEED_CHANGED, onChange);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const save = async (change: { target?: number | null; ramp?: boolean; ramp_max?: number }, field: string) => {
    const before = readListeningSpeed();
    const next = changeListeningSpeed(before, studyToday(), change);
    setSetting(next);
    setError(null);
    setSaving(true);
    writeListeningSpeed(next);
    markListeningTargetSeen(effectiveListeningTarget(next, studyToday()));
    track('settings.listening_speed', {
      field,
      target_pct: next.target === null ? null : Math.round(next.target * 100),
      ramp: next.ramp,
      ramp_max_pct: Math.round(next.ramp_max * 100),
    });
    try {
      writeListeningSpeed(await updateListeningSpeed(next.target === null && !next.ramp ? null : next));
    } catch (err) {
      writeListeningSpeed(before);
      setSetting(before);
      setError(err instanceof Error && navigator.onLine ? err.message : 'You are offline — try again when you have a connection.');
    } finally {
      setSaving(false);
    }
  };

  /** Save once the slider settles (it fires on every step while dragged). */
  const settle = (fn: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, 500);
  };

  const shown = drag ?? effective ?? AS_MADE_START_TARGET;
  const shownMax = dragMax ?? setting.ramp_max;
  const step = nextListeningStep(setting, today);
  const asMade = effective === null && drag === null;

  return (
    <div className="settings-subsetting listening-speed" data-testid="listening-speed">
      <div className="settings-subsetting-title" id="listening-speed-label">Listening speed</div>
      <p className="settings-section-desc" style={{ marginTop: '0.25rem' }}>
        How fast card audio plays — the word, its sentences, listening cards — as a share of natural speech. Played
        faster or slower on your phone (pitch kept, works offline); nothing is remade.
      </p>
      <div className="listening-speed-value" data-testid="listening-speed-value" aria-live="polite">
        <strong>{asMade ? 'As made' : listeningPercent(shown)}</strong>
        <span className="text-light"> {asMade ? '— each clip at the speed it was made (older ones 60%, newer 80%)' : 'of natural speech'}</span>
      </div>
      <div className="listening-speed-slider">
        <span className="listening-speed-end" aria-hidden="true">🐢</span>
        <input
          type="range"
          min={LISTENING_TARGET_MIN}
          max={LISTENING_TARGET_MAX}
          step={LISTENING_TARGET_STEP}
          value={shown}
          aria-labelledby="listening-speed-label"
          aria-valuetext={listeningSpeedWords(asMade ? null : shown)}
          onChange={(e) => {
            const v = Number(e.target.value);
            setDrag(v);
            settle(() => {
              setDrag(null);
              void save({ target: v }, 'target');
            });
          }}
          disabled={saving}
          data-testid="listening-speed-slider"
        />
        <span className="listening-speed-end" aria-hidden="true">🐇</span>
      </div>
      <div className="listening-speed-scale text-light" aria-hidden="true">
        <span>50% · slower</span>
        <span>natural · 100%</span>
      </div>
      {!asMade && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => void save({ target: null }, 'as_made')}
          disabled={saving}
          data-testid="listening-speed-as-made"
        >
          Back to “As made”
        </button>
      )}
      <label className="settings-toggle-row" style={{ marginTop: '0.5rem' }}>
        <input
          type="checkbox"
          checked={setting.ramp}
          onChange={(e) => void save({ ramp: e.target.checked }, 'ramp')}
          disabled={saving}
          data-testid="listening-speed-ramp"
        />
        <span>Speed up slowly</span>
      </label>
      <p className="settings-section-desc" style={{ marginTop: '0.25rem' }}>
        {setting.ramp
          ? step
            ? `3 points faster every ${LISTENING_RAMP_EVERY_DAYS} days, up to ${listeningPercent(setting.ramp_max)}. Next: ${listeningPercent(step.target)} in ${step.in_days} day${step.in_days === 1 ? '' : 's'}.`
            : `At your max (${listeningPercent(Math.max(setting.ramp_max, effective ?? 0))}). Raise it to keep going.`
          : `As your ear gets better: 3 points faster every ${LISTENING_RAMP_EVERY_DAYS} days, up to a max you choose${asMade ? ' (starts at 60%)' : ''}.`}
      </p>
      {setting.ramp && (
        <div className="listening-speed-max" data-testid="listening-speed-max">
          <label htmlFor="listening-speed-max-input">Up to {listeningPercent(shownMax)}</label>
          <input
            id="listening-speed-max-input"
            type="range"
            min={LISTENING_TARGET_MIN}
            max={LISTENING_TARGET_MAX}
            step={LISTENING_TARGET_STEP}
            value={shownMax}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDragMax(v);
              settle(() => {
                setDragMax(null);
                void save({ ramp_max: v }, 'ramp_max');
              });
            }}
            disabled={saving}
            data-testid="listening-speed-max-slider"
          />
        </div>
      )}
      {error && <div className="export-error">{error}</div>}
    </div>
  );
}
