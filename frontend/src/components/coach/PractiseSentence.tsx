/**
 * "🎤 Practise saying it" beside a Sentence Coach answer's sentence (docs/CHAT.md "Chat ↔ Coach";
 * shared/coach/practise.ts): ▶ plays the sentence (practice TTS, cached on the device), 🎤 records a
 * take through the voice boxes' pipeline (`useVoiceDictation`: live Soniox transcript while speaking,
 * upload fallback, "Couldn't transcribe — tap to retry"); tap 🎤 again, press Enter or tap anywhere
 * (the card; not under a take lock — the mini-lesson player, components/voice/TakeLock.tsx) to stop, and the take is checked against the sentence like a spoken answer — the
 * compact "You said" row (`YouSaidRow`) with the characters that differ marked, then 🔁 Try again.
 * Nothing is stored (no review event, no recording kept). Lab: `PractiseSentenceRow` in
 * ui/coach/CoachPractise.kt.
 *
 * Also the word recap's "🎤 Say it" (components/readerRecap/ReaderRecapView): its own label, no ▶ (the
 * question side would give the word away), its own surface + analytics (`onOutcome`) and `onPractised`.
 */
import { useEffect, useRef, useState } from 'react';
import {
  COACH_PRACTISE_AGAIN,
  COACH_PRACTISE_CHECKING,
  COACH_PRACTISE_EMPTY,
  COACH_PRACTISE_LABEL,
  COACH_PRACTISE_LISTEN,
  COACH_PRACTISE_LISTENING,
  COACH_PRACTISE_OTHER_VERSION,
  COACH_PRACTISE_STOP,
  practiseAgainstVersions,
  practiseBlockNote,
  practiseMicEnabled,
  practiseOutcome,
  practiseSentence,
  type PractiseOutcome,
  type PractisedSentence,
  type PractisedVersion,
} from '@shared/coach';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import { useLessonSpeak } from '../editor/useLessonSpeak';
import { YouSaidFailed, YouSaidRow } from '../study/YouSaid';
import { track } from '../../services/analytics';
import { useTakeLock } from '../voice/TakeLock';
import './PractiseSentence.css';

export interface PractiseSentenceProps {
  hanzi: string;
  testId?: string;
  /** The 🎤 button's words (default "Practise saying it"). */
  label?: string;
  /** The hint while listening (default "Listening… say the sentence"). */
  listeningLine?: string;
  /** The voice pipeline's surface (analytics of the take itself). */
  surface?: string;
  /** ▶ beside 🎤 (default on). */
  showListen?: boolean;
  /** Every outcome, for the caller's own event (default: `coach.practise_say`). */
  onOutcome?: (outcome: PractiseOutcome, fromMemory: boolean) => void;
  /** Every checked take. */
  onPractised?: (p: PractisedSentence) => void;
  /** A take starts (🎤 tapped to record). */
  onStart?: () => void;
  /** The button once a take was judged (default "🔁 Try again"); the lesson's practice row says "🎤 Say it again" so it never reads as the official Try again. */
  againLabel?: string;
  againIcon?: string;
  className?: string;
  /**
   * The other versions shown with this sentence (a translation's alternatives, a check's correction + its
   * alternatives): a take far from this one that matches another is judged against that one
   * (`practiseAgainstVersions`, shared/coach/practise.ts).
   */
  versions?: string[];
  /** 🙈 a second, smaller button: the same take with the answer hidden by the caller until it is judged. */
  memory?: PractiseMemory;
}

export interface PractiseMemory {
  /** The answer is hidden now (the caller hides it while true). */
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  listeningLine: string;
  /** Gives up on the take: the answer comes back. */
  showLabel: string;
}

export function PractiseSentence({
  hanzi, testId = 'coach-practise', label = COACH_PRACTISE_LABEL, listeningLine = COACH_PRACTISE_LISTENING,
  surface = 'coach_practise', showListen = true, onOutcome, onPractised, onStart, againLabel = COACH_PRACTISE_AGAIN, againIcon = '🔁', className, versions, memory,
}: PractiseSentenceProps) {
  const speak = useLessonSpeak();
  const [result, setResult] = useState<PractisedVersion | null>(null);
  const target = useRef(hanzi);
  target.current = hanzi;
  const others = useRef(versions);
  others.current = versions;
  const report = useRef<(o: PractiseOutcome, other: boolean) => void>(() => {});
  const hiding = memory?.on === true;
  report.current = onOutcome ? (o) => onOutcome(o, hiding) : (o, other) => track('coach.practise_say', { result: o, other });
  const practised = useRef(onPractised);
  practised.current = onPractised;
  const memoryRef = useRef(memory);
  memoryRef.current = memory;
  const dictation = useVoiceDictation({
    surface,
    value: '',
    onChange: () => {},
    autoSubmit: true,
    onSubmit: (answer) => {
      const p: PractisedVersion = others.current?.length
        ? practiseAgainstVersions(answer.text, target.current, others.current)
        : { ...practiseSentence(answer.text, target.current), target: target.current, other: false };
      setResult(p);
      practised.current?.(p);
      report.current(practiseOutcome(p, null), p.other);
      if (memoryRef.current?.on) memoryRef.current.onChange(false);
    },
  });
  const { state } = dictation;
  const listening = state.phase === 'listening';
  const finishing = state.phase === 'finishing';
  const failed = state.phase === 'failed';

  // A take that gave nothing is reported once (a result is reported when it lands).
  const reportedFailure = useRef(false);
  useEffect(() => {
    if (failed && !reportedFailure.current) {
      reportedFailure.current = true;
      report.current(practiseOutcome(null, state.failure === 'signed_out' ? 'failed' : state.failure), false);
    }
    if (!failed) reportedFailure.current = false;
  }, [failed, state.failure]);

  const micRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const stopRef = useRef(dictation.stop);
  stopRef.current = dictation.stop;
  // While recording: Enter, or a tap anywhere but 🎤 itself (the card, the page), stops the take — except under a
  // take lock (the mini-lesson player, shared/voice/takeLock.ts), where stopping is intentional: 🎤 again, Enter or
  // the "■ Stop recording" the screen's primary action became (a tap elsewhere must never also press Next).
  const takeLock = useTakeLock();
  const tapAnywhere = !takeLock;
  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        stopRef.current();
      }
    };
    const onTap = (e: PointerEvent) => {
      if (e.target instanceof Node && (micRef.current?.contains(e.target) || showRef.current?.contains(e.target))) return;
      stopRef.current();
    };
    window.addEventListener('keydown', onKey);
    if (tapAnywhere) document.addEventListener('pointerdown', onTap, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onTap, true);
    };
  }, [listening, tapAnywhere]);

  const take = () => {
    setResult(null);
    onStart?.();
    dictation.say();
  };
  const toggle = () => {
    if (listening) return dictation.stop();
    if (finishing) return;
    take();
  };

  const blockedNote = practiseBlockNote(state.blocked);
  const micEnabled = practiseMicEnabled(state.blocked);
  // No microphone after all: the answer comes back. Only when that happens now — 🙈 again after a refused
  // microphone asks for it once more, and may well get it.
  useEffect(() => {
    if (state.blocked && memoryRef.current?.on) memoryRef.current.onChange(false);
  }, [state.blocked]);
  // The answer went away above this row / came back: keep the row in view.
  const rowRef = useRef<HTMLDivElement>(null);
  const wasHiding = useRef(hiding);
  useEffect(() => {
    if (wasHiding.current === hiding) return;
    wasHiding.current = hiding;
    rowRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [hiding]);

  return (
    <div ref={rowRef} className={`coach-practise${className ? ` ${className}` : ''}`} data-testid={testId} data-phase={result && !listening ? 'result' : state.phase}>
      <div className="coach-practise-row">
        {showListen && (
          <button
            type="button"
            className="btn btn-secondary coach-practise-listen"
            onClick={() => speak(hanzi)}
            aria-label={`${COACH_PRACTISE_LISTEN}: ${hanzi}`}
            title={COACH_PRACTISE_LISTEN}
            data-testid={`${testId}-listen`}
          >
            <span aria-hidden="true">▶</span>
          </button>
        )}
        <button
          ref={micRef}
          type="button"
          className={`btn ${listening ? 'btn-error is-listening' : 'btn-secondary'} coach-practise-mic`}
          onClick={toggle}
          disabled={!micEnabled || finishing}
          aria-pressed={listening}
          aria-label={listening ? `${COACH_PRACTISE_STOP} — check what I said` : hiding ? label : `${label}: ${hanzi}`}
          data-testid={`${testId}-mic`}
        >
          {finishing ? (
            <><span className="spinner coach-practise-spinner" aria-hidden="true" /> {COACH_PRACTISE_CHECKING}</>
          ) : listening ? (
            <><span aria-hidden="true">⏹</span> {COACH_PRACTISE_STOP}</>
          ) : result || failed ? (
            <><span aria-hidden="true">{againIcon}</span> {againLabel}</>
          ) : (
            <><span aria-hidden="true">🎤</span> {label}</>
          )}
        </button>
        {memory && !hiding && !listening && !finishing && (
          <button
            type="button"
            className="btn btn-secondary coach-practise-memory"
            onClick={() => { memory.onChange(true); take(); }}
            disabled={!micEnabled}
            title="Hides the answer while you say it"
            data-testid={`${testId}-memory`}
          >
            <span aria-hidden="true">🙈</span> {memory.label}
          </button>
        )}
      </div>
      {listening && (
        <div className="coach-practise-live" aria-live="polite" data-testid={`${testId}-live`}>
          {dictation.finalText || dictation.partialText ? (
            <span lang="zh-CN">
              {dictation.finalText}
              <span className="coach-practise-partial">{dictation.partialText}</span>
            </span>
          ) : (
            <span className="coach-practise-hint">{hiding && memory ? memory.listeningLine : listeningLine}</span>
          )}
        </div>
      )}
      {result && !listening && !finishing && (
        <YouSaidRow transcript={result.said} correct={result.target} verdict={result.verdict} testId={`${testId}-result`} />
      )}
      {result && result.other && !listening && !finishing && (
        <p className="coach-practise-hint coach-practise-other" data-testid={`${testId}-other`}>
          {COACH_PRACTISE_OTHER_VERSION} <span lang="zh-CN">{result.target}</span>
        </p>
      )}
      {failed && state.failure !== 'empty' && (
        <YouSaidFailed onRetry={dictation.retryUpload} note="Or record it again" testId={`${testId}-retry`} />
      )}
      {failed && state.failure === 'empty' && (
        <p className="coach-practise-hint" role="status" data-testid={`${testId}-empty`}>{COACH_PRACTISE_EMPTY}</p>
      )}
      {blockedNote && !listening && (
        <p className="coach-practise-hint" data-testid={`${testId}-blocked`}>{blockedNote}</p>
      )}
      {memory && hiding && (
        <button
          ref={showRef}
          type="button"
          className="coach-practise-show"
          onClick={() => { dictation.cancel(); memory.onChange(false); }}
          data-testid={`${testId}-show`}
        >
          {memory.showLabel}
        </button>
      )}
    </div>
  );
}
