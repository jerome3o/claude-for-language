/**
 * 🗣 Shadow — the panel (docs/WATCH.md "Shadow"; loop: ./useShadowLoop.ts, rules: shared/shadow). One line at a
 * time: its Chinese (covered in listen first until he has had a go — then a tap opens the pinyin, then the
 * English, like the Watch card), the big 🎤 (⏹ while it listens), the live words, the "You said" row with the
 * differences marked and the score, then 🔁 Hear it again · ➡ Next line; the settings; the running summary.
 * It sits BELOW (or beside) the video — never over YouTube's player.
 */
import { useState, type ReactNode } from 'react';
import {
  SHADOW_COPY,
  shadowPrompt,
  shadowScoreLine,
  shadowSummaryLine,
  shadowTextShown,
} from '@shared/shadow';
import { COACH_PRACTISE_EMPTY } from '@shared/coach';
import { YouSaidFailed, YouSaidRow } from '../study/YouSaid';
import type { ShadowLoop } from './useShadowLoop';
import './shadow.css';

export interface ShadowPanelLine {
  zh: string;
  pinyin?: string | null;
  english?: string | null;
  /** "1:05" — where it is in the recording. */
  time?: string;
  speaker?: string | null;
}

export interface ShadowPanelProps {
  loop: ShadowLoop;
  line: ShadowPanelLine | null;
  count: number;
  /** The Chinese as the page draws it (word chips → explorer); default plain text. */
  renderChinese?: (zh: string) => ReactNode;
  /** A note under the header ("🔊 App voice — not the original speaker"). */
  voiceNote?: ReactNode;
  /** The page's speed button (1× / 0.75× / 0.5×). */
  speed?: { label: string; onChange: () => void };
  testId?: string;
}

type Reveal = 'hanzi' | 'pinyin' | 'english';

export function ShadowPanel({ loop, line, count, renderChinese, voiceNote, speed, testId = 'shadow' }: ShadowPanelProps) {
  const { phase, prefs, take } = loop;
  // After his go, a tap opens the pinyin, then the English (per line; listen first only).
  const [reveal, setReveal] = useState<Record<number, Reveal>>({});
  const textShown = shadowTextShown(prefs.listenFirst, loop.attempted);
  const step: Reveal = reveal[loop.index] ?? 'hanzi';
  const showPinyin = !prefs.listenFirst || step === 'pinyin' || step === 'english';
  const showEnglish = !prefs.listenFirst || step === 'english';
  const tapLine = () => {
    if (!prefs.listenFirst || !textShown) return;
    const next: Reveal = step === 'hanzi' ? 'pinyin' : step === 'pinyin' ? 'english' : 'hanzi';
    setReveal((old) => ({ ...old, [loop.index]: next }));
  };
  const listening = phase === 'listening';
  const checking = phase === 'checking';
  const prompt = shadowPrompt(phase, prefs.handsFree);
  const showResult = phase === 'result' && !!take && !!line;

  return (
    <section className="shadow-panel" data-testid={testId} data-phase={phase} aria-label="Shadow: say each line after the speaker">
      <header className="shadow-head">
        <span className="shadow-title">🗣 {SHADOW_COPY.label}</span>
        <span className="shadow-count" data-testid={`${testId}-count`}>
          Line {Math.min(count, loop.index + 1)} of {count}
        </span>
        <button type="button" className="btn btn-sm btn-secondary shadow-done" onClick={loop.stop} data-testid={`${testId}-done`}>
          {SHADOW_COPY.done}
        </button>
      </header>
      {voiceNote && <p className="shadow-voice-note">{voiceNote}</p>}

      <div
        className={`shadow-line${textShown ? '' : ' covered'}${prefs.listenFirst && textShown ? ' tappable' : ''}`}
        onClick={tapLine}
        role={prefs.listenFirst && textShown ? 'button' : undefined}
        data-testid={`${testId}-line`}
      >
        {line ? (
          <>
            {(line.time || line.speaker) && (
              <div className="shadow-line-meta">
                {line.time && <span>{line.time}</span>}
                {line.speaker && <span className="shadow-line-speaker">{line.speaker}</span>}
              </div>
            )}
            {textShown ? (
              <>
                <div className="shadow-line-zh" lang="zh-CN" data-testid={`${testId}-zh`}>
                  {renderChinese ? renderChinese(line.zh) : line.zh}
                </div>
                {showPinyin && line.pinyin && <div className="shadow-line-py">{line.pinyin}</div>}
                {showEnglish && line.english && <div className="shadow-line-en">{line.english}</div>}
                {prefs.listenFirst && step !== 'english' && (line.pinyin || line.english) && <div className="shadow-line-tap">Tap for {step === 'hanzi' ? 'the pinyin' : 'the English'}</div>}
              </>
            ) : (
              <div className="shadow-line-listen" data-testid={`${testId}-covered`}>🎧 Listen, then say it — the Chinese shows after your go</div>
            )}
          </>
        ) : (
          <div className="shadow-line-listen">No line here.</div>
        )}
      </div>

      <div className="shadow-mic-row">
        <button
          type="button"
          className={`shadow-mic${listening ? ' is-listening' : ''}`}
          onClick={loop.mic}
          disabled={checking || !loop.micEnabled || !line}
          aria-pressed={listening}
          aria-label={listening ? `${SHADOW_COPY.stop} — check what I said` : `${SHADOW_COPY.say}: the line`}
          data-testid={`${testId}-mic`}
        >
          {checking ? <span className="spinner" aria-hidden="true" /> : <span aria-hidden="true">{listening ? '⏹' : '🎤'}</span>}
          <span>{checking ? 'Checking…' : listening ? SHADOW_COPY.stop : take || phase === 'failed' ? SHADOW_COPY.tryAgain : SHADOW_COPY.say}</span>
        </button>
      </div>

      <div className={`shadow-status${phase === 'result' || phase === 'failed' ? ' empty' : ''}`} aria-live="polite">
        {listening && (loop.liveFinal || loop.livePartial) ? (
          <span lang="zh-CN" className="shadow-live" data-testid={`${testId}-live`}>
            {loop.liveFinal}
            <span className="shadow-live-partial">{loop.livePartial}</span>
          </span>
        ) : prompt && phase !== 'failed' ? (
          <span className="shadow-prompt" data-testid={`${testId}-prompt`}>{prompt}</span>
        ) : null}
        {phase === 'blocked' && loop.blockedNote && <span className="shadow-prompt" data-testid={`${testId}-blocked`}>{loop.blockedNote}</span>}
      </div>

      {showResult && take && line && (
        <div className="shadow-result" data-testid={`${testId}-result`} data-state={take.state} data-score={take.score}>
          <YouSaidRow transcript={take.said} correct={line.zh} verdict={take.practised.verdict} testId={`${testId}-you-said`} />
          <p className={`shadow-score${take.accepted ? ' good' : ''}`} data-testid={`${testId}-score`}>
            {shadowScoreLine(take.score, take.accepted)}
          </p>
        </div>
      )}
      {phase === 'failed' && loop.failure !== 'empty' && (
        <YouSaidFailed onRetry={loop.retryUpload} note="Or say it again" testId={`${testId}-retry`} />
      )}
      {phase === 'failed' && loop.failure === 'empty' && <p className="shadow-prompt" role="status">{COACH_PRACTISE_EMPTY}</p>}

      <div className="shadow-actions">
        <button type="button" className="btn btn-secondary shadow-action" onClick={loop.hearAgain} disabled={listening || checking} data-testid={`${testId}-again`}>
          <span aria-hidden="true">🔁</span> {SHADOW_COPY.hearAgain}
        </button>
        <button type="button" className="btn btn-primary shadow-action" onClick={loop.next} disabled={listening || checking} data-testid={`${testId}-next`}>
          <span aria-hidden="true">➡</span> {SHADOW_COPY.next}
        </button>
        {speed && (
          <button type="button" className="btn btn-secondary shadow-speed" onClick={speed.onChange} aria-label={`Speed ${speed.label} — change`} data-testid={`${testId}-speed`}>
            {speed.label}
          </button>
        )}
      </div>

      {loop.finished && (
        <p className="shadow-end" data-testid={`${testId}-end`}>
          {SHADOW_COPY.end} — {shadowSummaryLine(loop.summary)}.
        </p>
      )}

      <div className="shadow-prefs" role="group" aria-label="Shadow settings">
        <button type="button" className={`shadow-chip${prefs.handsFree ? ' on' : ''}`} aria-pressed={prefs.handsFree} onClick={() => loop.setPref('handsFree', !prefs.handsFree)} data-testid={`${testId}-hands-free`}>
          🎙 {SHADOW_COPY.handsFree}
        </button>
        <button type="button" className={`shadow-chip${prefs.autoAdvance ? ' on' : ''}`} aria-pressed={prefs.autoAdvance} onClick={() => loop.setPref('autoAdvance', !prefs.autoAdvance)} data-testid={`${testId}-auto`}>
          ➡ {SHADOW_COPY.autoAdvance}
        </button>
        <button type="button" className={`shadow-chip${prefs.listenFirst ? ' on' : ''}`} aria-pressed={prefs.listenFirst} onClick={() => loop.setPref('listenFirst', !prefs.listenFirst)} data-testid={`${testId}-listen-first`}>
          🎧 {SHADOW_COPY.listenFirst}
        </button>
      </div>

      {loop.summary.tried > 0 && !loop.finished && (
        <p className="shadow-summary" data-testid={`${testId}-summary`}>{shadowSummaryLine(loop.summary)}</p>
      )}
    </section>
  );
}
