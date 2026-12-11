/**
 * The 🎤 on a typing card (services/spokenAnswer.ts): wires the controller to the card's
 * recorder (the SAME `useAudioRecorder` a read card records with — so the take lands in
 * `audioBlob` and goes up with the review), the live Soniox transcriber and the upload path.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { transcribeAudio } from '../api/client';
import { getLiveSession, LiveTranscriber, liveSessionUnavailable, resetLiveSessionCache } from '../services/liveTranscription';
import { IDLE_SPOKEN, SpokenAnswerController, type SpokenAnswer, type SpokenAnswerState } from '../services/spokenAnswer';
import { readSpokenSkipReview } from '../services/spokenAnswerPrefs';
import { liveFailureInvalidatesKey } from '@shared/transcription/soniox';
import { tidySpokenTranscript } from '@shared/cards/answer';
import { track } from '../services/analytics';

interface Recorder {
  startRecording: (deviceId?: string, live?: { onChunk: (chunk: Blob) => void; onStop: (take: Blob) => void }, keepPrevious?: boolean) => Promise<boolean>;
  stopRecording: () => void;
  cancelRecording: () => void;
  clearRecording: () => void;
  /** Put a take back (a cancelled "Say it again" restores the one from before it). */
  restoreRecording: (take: Blob | null) => void;
}

export function useSpokenAnswer(opts: {
  recorder: Recorder;
  micDeviceId?: string;
  cardType: string;
  /** The card's answer (hanzi): a word card's transcript loses the recogniser's trailing 。. */
  answer?: string;
  /** Online and not forced offline. */
  online: boolean;
  /** The recorder's current take (`audioBlob`): what a "Say it again" keeps until its new take lands. */
  currentTake: Blob | null;
  onResult: (answer: SpokenAnswer) => void;
  /** 'homework' on a homework pass word (analytics only). */
  where?: 'homework';
  /** The take just ended, before its transcript (the tone check starts here). */
  onTake?: (take: Blob, info: { again: boolean; practice: boolean }) => void;
}) {
  const [state, setState] = useState<SpokenAnswerState>(IDLE_SPOKEN);
  const latest = useRef(opts);
  latest.current = opts;
  // The take from before a "Say it again" — put back when it is cancelled, saved with a rating made meanwhile.
  const previousTake = useRef<Blob | null>(null);

  const controller = useMemo(() => new SpokenAnswerController({
    startRecorder: (hooks, { keepPrevious }) => latest.current.recorder.startRecording(latest.current.micDeviceId || undefined, hooks, keepPrevious),
    stopRecorder: () => latest.current.recorder.stopRecording(),
    cancelRecorder: () => latest.current.recorder.cancelRecording(),
    discardTake: () => latest.current.recorder.clearRecording(),
    restorePrevious: () => latest.current.recorder.restoreRecording(previousTake.current),
    createLive: (onUpdate) => (liveSessionUnavailable()
      ? null
      : new LiveTranscriber(getLiveSession(), { onUpdate: (t) => onUpdate(t.finalText, t.partialText) })),
    upload: (take, liveError) => transcribeAudio(take, { liveError }),
    isOnline: () => latest.current.online && navigator.onLine,
    skipReview: readSpokenSkipReview,
    tidy: (text) => (latest.current.answer ? tidySpokenTranscript(text, latest.current.answer) : text),
    onState: setState,
    onResult: (answer) => latest.current.onResult(answer),
    onTake: (take, info) => latest.current.onTake?.(take, info),
    onLiveError: (reason) => {
      console.warn('[spoken answer] live transcription gave nothing, uploaded instead:', reason);
      if (liveFailureInvalidatesKey(reason)) resetLiveSessionCache();
    },
    // Enums, durations and a boolean only — never the transcript.
    track: (result, props) => track('study.answer_spoken', { card_type: latest.current.cardType, result, ...props, ...(latest.current.where ? { where: latest.current.where } : {}) }),
  }), []);

  useEffect(() => () => controller.dispose(), [controller]);

  return {
    ...state,
    listening: state.phase === 'listening',
    busy: state.phase === 'listening' || state.phase === 'finishing',
    /** Under way: listening, finishing, the review, or a failed / empty take still on screen. */
    active: state.phase !== 'idle',
    /** The review step: what was said is on screen, waiting for Retry / Edit / Submit. */
    reviewing: state.phase === 'review',
    start: () => void controller.start(),
    /** "🎤 Say it again" on the answer side: the take so far is kept until the new one lands. */
    startAgain: () => {
      if (controller.current.phase === 'idle') previousTake.current = latest.current.currentTake;
      void controller.start({ again: true });
    },
    /**
     * "🎤 Say it" on the answer side after 👁 Show answer with no attempt: practice — the same flow as
     * Say it again, its result only shown ("You said"), never the card's answer.
     */
    startPractice: () => {
      if (controller.current.phase === 'idle') previousTake.current = latest.current.currentTake;
      void controller.start({ again: true, practice: true });
    },
    /** The take a rating keeps: during a "Say it again", the one from before it. */
    keptTake: (): Blob | null => (controller.current.again ? previousTake.current : latest.current.currentTake),
    stop: () => controller.stop(),
    /** 🔁 Retry: a new take replaces the one on review (a "Say it again" stays one). */
    retake: () => void controller.retake(),
    /** ✓ Submit the transcript on review. */
    submit: () => controller.submit(),
    /** ✏️ Edit the transcript on review (into the box). */
    edit: () => controller.edit(),
    /** Check a "Say it again" edited in the question side's box. */
    submitEdit: (text: string) => controller.submitEdit(text),
    cancel: () => controller.cancel(),
    retry: () => void controller.retry(),
  };
}
