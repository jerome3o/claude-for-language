import { CONTEXT_MODE_COPY as COPY } from '@shared/context-scene';
import { track } from '../../services/analytics';
import { useContextMode, useContextModeAvailable, writeContextMode } from '../../services/contextScenes';
import { stopAllPlayback } from '../../utils/audioPlayback';
import './contextScene.css';

/** The study session's 💬 switch: one tap turns Context mode on or off (docs/STUDY_SESSION.md "Context mode"). */
export function ContextModeChip() {
  const on = useContextMode();
  if (!useContextModeAvailable()) return null;
  return (
    <button
      type="button"
      className={`context-chip${on ? ' is-on' : ''}`}
      aria-pressed={on}
      aria-label={COPY.title}
      title={on ? COPY.on : COPY.off}
      onClick={() => {
        stopAllPlayback('moved_on');
        writeContextMode(!on);
        track('study.context_mode', { on: !on, where: 'header' });
      }}
      data-testid="context-mode-chip"
    >
      <span aria-hidden="true">💬</span>
      <span className="context-chip-text" aria-hidden="true">{COPY.chip}</span>
    </button>
  );
}
