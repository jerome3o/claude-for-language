/**
 * The hands-free turn as the player shows it (docs/AUDIO_LESSONS.md "Say it back") — for whoever looks;
 * nothing here needs a tap. During a turn: what to say (the English; the Chinese once the model has been
 * heard), ● ○ for the right takes, what he said ("你说的 …" ✓ / ✕) and Skip. After the last turn: the
 * summary ("12 / 14 right first time") and ↺ Practise again.
 */
import { useEffect, useRef } from 'react';
import { sayDots, type SayMachine, type SayTake, type SaySummary } from '@shared/audio-lesson/say';
import type { AudioLessonSayPoint } from '@shared/audio-lesson';
import type { HandsFreePhase } from '../../hooks/useHandsFree';
import './SayTurnCard.css';

const PHASE_WORDS: Record<HandsFreePhase, string> = {
  idle: '',
  cue: 'Your turn…',
  listening: 'Listening — say it',
  checking: 'Checking…',
  feedback: '',
  model: 'Listen again…',
  praise: '很好！',
};

export interface SayTurnCardProps {
  point: AudioLessonSayPoint | null;
  turn: SayMachine['turn'];
  phase: HandsFreePhase;
  take: SayTake | null;
  live: string;
  summary: SaySummary;
  notice: string | null;
  onSkip: () => void;
  onPractiseAgain: () => void;
  /** The lesson reached its end: the summary shows even with turns left undone. */
  ended?: boolean;
}

export function SayTurnCard({ point, turn, phase, take, live, summary, notice, onSkip, onPractiseAgain, ended }: SayTurnCardProps) {
  // A turn starts: the card comes into view (the transcript may have scrolled the page down).
  const ref = useRef<HTMLElement>(null);
  const shownPoint = point && turn ? point.index : -1;
  useEffect(() => {
    if (shownPoint >= 0) ref.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [shownPoint]);
  if (point && turn) {
    const modelHeard = point.model_start_ms < point.at_ms || turn.tries > 0;
    const takeHere = take && take.point === point.index ? take : null;
    const words = phase === 'feedback' && takeHere ? (takeHere.ok ? '✓ Right' : takeHere.state === 'silence' ? 'Didn’t hear anything' : '✕ Not quite') : PHASE_WORDS[phase];
    return (
      <section ref={ref} className={`say-card say-phase-${phase}`} data-testid="say-turn" data-phase={phase} aria-live="polite" aria-label="Your turn">
        <div className="say-card-head">
          <span className="say-card-mic" aria-hidden>🎤</span>
          <span className="say-card-title">Your turn</span>
          <span className="say-card-dots" aria-label={`${turn.right} of ${point.times} right`} data-testid="say-dots">{sayDots(turn.right, point.times)}</span>
        </div>
        {point.english && <div className="say-card-english">{point.english}</div>}
        {modelHeard ? (
          <div className="say-card-target">
            <div className="say-card-hanzi" lang="zh-CN">{point.hanzi}</div>
            {point.pinyin && <div className="say-card-pinyin">{point.pinyin}</div>}
          </div>
        ) : (
          <div className="say-card-hidden">Say it in Chinese</div>
        )}
        <div className="say-card-status" data-testid="say-status">{words}</div>
        {phase === 'listening' && live && (
          <div className="say-card-said" lang="zh-CN" data-testid="say-live">你说的 {live}</div>
        )}
        {phase !== 'listening' && takeHere && takeHere.said && (
          <div className={`say-card-said ${takeHere.ok ? 'is-right' : 'is-wrong'}`} lang="zh-CN" data-testid="say-take">
            你说的 {takeHere.said} <span aria-hidden>{takeHere.ok ? '✓' : '✕'}</span>
          </div>
        )}
        <div className="say-card-foot">
          <span className="say-card-tries">Take {Math.min(turn.tries + (phase === 'listening' ? 1 : 0), point.max_tries) || 1} of up to {point.max_tries}</span>
          <button type="button" className="btn btn-secondary say-card-skip" onClick={onSkip} data-testid="say-skip">Skip ⏭</button>
        </div>
      </section>
    );
  }
  if (summary.points > 0 && (summary.done === summary.points || (ended && summary.done > 0))) {
    return (
      <section className="say-card say-summary" data-testid="say-summary" aria-label="Your turns">
        <div className="say-card-head">
          <span className="say-card-mic" aria-hidden>🎉</span>
          <span className="say-card-title">{summary.line}</span>
        </div>
        <div className="say-card-fine">
          {summary.passed} said right{summary.gave_up ? ` · ${summary.gave_up} to practise more` : ''}{summary.skipped ? ` · ${summary.skipped} skipped` : ''}
          {summary.done < summary.points ? ` · ${summary.points - summary.done} not reached` : ''}
        </div>
        <button type="button" className="btn btn-secondary" onClick={onPractiseAgain} data-testid="say-again">↺ Practise again</button>
      </section>
    );
  }
  if (notice) return <div className="say-card-notice" role="status" data-testid="say-notice">{notice}</div>;
  return null;
}
