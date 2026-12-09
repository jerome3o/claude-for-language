/**
 * The mini lesson player: the whole lesson, or its REVISION (shared/study/lessonRevision.ts).
 *
 * The lesson spec (shared/lesson) is a list of sections, each holding any number of exercises of
 * any type — the run walks its steps (shared/study/lessonRun.ts `lessonSteps`) and renders each
 * with ExerciseView. Fully offline: TTS comes from the cache-first speak hook, images from the
 * blob cache, production exercises are self-assessed (Claude checks answers when online).
 *
 * - **The retry round**: every scored exercise answered wrong on the main pass is owed; after the
 *   last exercise the owed ones come back until each is right ("Let's put this one right · 2
 *   left"). The progress bar grows an orange "owed" part at its right end that the blue catches up.
 * - **Never lost**: a real run (`lessonId`) is saved after every exercise (services/lessonRuns.ts)
 *   and continues next time — another day, after a restart, offline: "Continue where you left off
 *   (7 of 18)" · Start over.
 * - **↺ Undo** (top bar, like the flashcards'): takes back the last graded answer — run, score, attempt
 *   rows and that answer's recordings exactly as before it (shared/study/lessonRun.ts `undoRun`); a
 *   self-checked exercise comes back on its answer side, any other fresh. Repeatable to the run's start.
 * - **The end** records the completion at once — its attempt (answers, checks, time, retries) for
 *   the tutor and its outcome (what was missed first time), which decides: all right first time →
 *   done forever; otherwise it comes back in a week as a revision. No rating to give.
 *
 * `preview` runs the same lesson with nothing recorded (a tutor trying a library lesson or a
 * catalogue sample); with `previewSave` (the Sentence Coach's mistake lesson) the end offers
 * "Save to my mini lessons" with this run as its first completion.
 *
 * Closing (✕) never records a completion; the run waits, saved.
 *
 * - **A verdict that lands late** (docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first"): a "Make a sentence"
 *   continued on Jev's instant ✓ hands its running Claude check here (LateVerdicts.ts). When it lands the attempt row
 *   records it; an overturn takes the point back and puts the exercise in the retry round (shared/study/lessonRun.ts
 *   `applyLateVerdict`), or — the run already through — counts it missed first time: the end waits up to
 *   LATE_VERDICT_WAIT_MS for it before recording the completion ("Claude is still checking a sentence…"); Done / ✕ /
 *   leaving record it at once with the instant ✓ standing. A run closed mid-way keeps the row `instant: 'pending'` and
 *   asks again (the check is cached) when it continues.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  exercisePoints,
  partPoints,
  skippedHandwritingRows,
  typedInsteadOfHandwriting,
  type CustomLessonSpec,
  type ExerciseAnswer,
  type ExerciseAttempt,
  type LessonAttemptData,
  type LessonExercise,
} from '@shared/lesson';
import {
  NEW_RUN,
  advanceRun,
  lessonShape,
  lessonSteps,
  resumeLine,
  retryLine,
  retryMediaKey,
  retryNumber,
  runCurrent,
  runRetryBar,
  EXERCISE_UNIT,
  verdictWrong,
  canUndoRun,
  runUndoFrame,
  undoKeepsAnswer,
  undoRun,
  applyLateVerdict,
  lateVerdictFrames,
  LATE_VERDICT_WAIT_MS,
  type LessonRunPhase,
  type LessonRunUndoFrame,
  type LessonRunMode,
  type LessonRunState,
} from '@shared/study/lessonRun';
import { runEndLine, runOutcome, type LessonRunOutcome } from '@shared/study/lessonRevision';
import { sentenceInstantVerdict, sentenceInstantWhen, SENTENCE_INSTANT_END_WAITING } from '@shared/instant-feedback/sentenceMaking';
import { sentenceCheckView } from '@shared/lesson/sentenceCheck';
import { checkMadeSentence } from '../api/lessonPractice';
import { LateVerdictProvider, type LateCheck, type LateSentenceVerdict, type LateVerdictSink } from './lessons/LateVerdicts';
import { track } from '../services/analytics';
import { ExerciseView } from './ExerciseView';
import { getTTSWithCache } from '../services/ttsCache';
import { createAudioPlayer, stopAllPlayback } from '../utils/audioPlayback';
import { useLessonAudio } from '../hooks/useLessonAudio';
import type { LessonRecording } from '../services/custom-lesson-study';
import { clearLessonRun, loadLessonRun, saveLessonRun } from '../services/lessonRuns';
import { readSkipHandwriting } from '../services/skipHandwriting';
import { Confetti } from './Confetti';
import { RetryProgressBar } from './homework/RetryProgressBar';
import { ExerciseClaudeProvider, useExerciseClaude, type ExerciseClaudeTarget } from './lessons/ExerciseClaude';
import { TakeLockProvider, useTakeLock } from './voice/TakeLock';
import '../pages/PracticePage.css';
import './StudyReader.css';

export function useOfflineSpeak(): (text: string) => void {
  const playerRef = useRef(createAudioPlayer());

  useEffect(() => {
    const player = playerRef.current;
    return () => player.dispose();
  }, []);

  return useCallback((text: string) => {
    const playId = playerRef.current.claim();
    void getTTSWithCache(text).then(blob => {
      if (!blob || !playerRef.current.isCurrent(playId)) return;
      playerRef.current.play(blob, { label: 'lesson-example' });
    });
  }, []);
}

/** The lesson fields the player needs (a cached lesson or a catalogue sample). */
export interface PlayableLesson {
  title: string;
  icon: string | null;
  spec: CustomLessonSpec;
}

/** What a finished real run hands back. */
export interface LessonRunResult {
  correct: number;
  total: number;
  attempt: LessonAttemptData;
  recordings: LessonRecording[];
  outcome: LessonRunOutcome;
  mode: LessonRunMode;
}

/**
 * A preview that may be KEPT (the Sentence Coach's "🎯 Mini lesson on this mistake"): played with
 * nothing recorded, then "Save to my mini lessons" — this run becomes its first completion (so a
 * lesson with mistakes comes back as a revision in a week), or Not now.
 */
export interface PreviewSave {
  /** Already in his mini lessons (saved before, or with ＋ Save just now). */
  saved: boolean;
  busy: boolean;
  /** Why the last save failed (offline, the server…). */
  error: string | null;
  /** Save from the top bar, mid-lesson (no completion). */
  onSaveNow: () => void;
  /** Save at the end with this run as its completion. */
  onSaveDone: (result: { correct: number; total: number; attempt: LessonAttemptData; outcome: LessonRunOutcome }) => void;
}

type StudyCustomLessonProps = Parameters<typeof StudyCustomLessonPlayer>[0];

/**
 * The mini-lesson player (every entry point: the Home card / Mini Lessons page, a homework pass, a revision, the
 * catalogue / tutor previews). It holds the TAKE LOCK (shared/voice/takeLock.ts, components/voice/TakeLock.tsx):
 * while any 🎤 take records, the exercise's primary action is "■ Stop recording" and can never advance; ✕ / back
 * stop the take first.
 */
export function StudyCustomLesson(props: StudyCustomLessonProps) {
  return (
    <TakeLockProvider backOwner="lesson-take">
      <StudyCustomLessonPlayer {...props} />
    </TakeLockProvider>
  );
}

function StudyCustomLessonPlayer({
  lesson,
  lessonId,
  revisionKeys = null,
  label = 'Mini lesson',
  source = 'lessons_page',
  onComplete,
  onEnd,
  preview = false,
  previewSave,
  runExtra,
  header,
  doneView,
  doneActions,
  claudeTargetOf,
  focusOf,
  sectionEveryStep = false,
}: {
  lesson: PlayableLesson;
  /** A real run of this lesson: saved after every exercise, completed at the end. */
  lessonId?: string;
  /** A revision: its scored exercises (`revisionKeys`); null = the whole lesson. */
  revisionKeys?: string[] | null;
  /** The top bar's label ("Homework", "Mini lesson"…). */
  label?: string;
  /** Analytics: where the lesson is taken. */
  source?: string;
  /** A real run finished (the completion is recorded by the caller). */
  onComplete?: (result: LessonRunResult) => void | Promise<void>;
  onEnd: () => void;
  /** "Try it": nothing is recorded or kept. */
  preview?: boolean;
  /** With `preview`: offer to keep the lesson (PreviewSave). */
  previewSave?: PreviewSave;
  /** Saved with the run (Today's revision keeps its plan here — services/revisionPool.ts). */
  runExtra?: Record<string, unknown>;
  /** The kicker over the title and the top bar's label (default: "Mini Lesson" / "Revision", `label`). */
  header?: { kicker: string; topLabel: string };
  /** The end screen's body and actions in place of the lesson's (Today's revision: every lesson's outcome). */
  doneView?: ReactNode;
  doneActions?: ReactNode;
  /** 💬 Ask Claude about an exercise whose lesson isn't `lessonId` (Today's revision: the exercise's own lesson). */
  claudeTargetOf?: (key: string) => ExerciseClaudeTarget | null;
  /** The lesson an exercise belongs to, for Claude's answer checks (default: this lesson's title). */
  focusOf?: (key: string) => string;
  /** Show the section's title over every exercise, retries too (Today's revision: which lesson it's from). */
  sectionEveryStep?: boolean;
}) {
  const real = !preview && !!lessonId;
  const takeLock = useTakeLock();
  const shape = useMemo(() => lessonShape(lesson.spec), [lesson.spec]);
  // "Skip handwriting exercises" (shared/lesson/handwriting.ts): read once per run; a tutor's plain
  // preview shows every exercise.
  const [skipHandwriting] = useState(() => (preview && !previewSave ? false : readSkipHandwriting()));

  // The run: loaded once (a saved one continues), then kept in step with every answer.
  const [loaded, setLoaded] = useState(!real);
  const [mode, setMode] = useState<LessonRunMode>(revisionKeys ? 'revision' : 'full');
  const [keys, setKeys] = useState<string[] | null>(revisionKeys);
  const [state, setState] = useState<LessonRunState>(NEW_RUN);
  const [score, setScore] = useState({ correct: 0, total: 0 });
  const [resumed, setResumed] = useState(false);
  const [finishedLine, setFinishedLine] = useState<string | null>(null);
  const startedAt = useRef(new Date());
  const exerciseStart = useRef(Date.now());
  const attempts = useRef<ExerciseAttempt[]>([]);
  const recordings = useRef<LessonRecording[]>([]);
  const completedRef = useRef(false);
  const [runKey, setRunKey] = useState(0);
  // ↺ Undo (shared/study/lessonRun.ts): the run before each answer, newest last — saved with the run.
  const [undoStack, setUndoStack] = useState<LessonRunUndoFrame[]>([]);
  // The answer an undone self-checked exercise comes back with (on its answer side); `seq` remounts it.
  const [undone, setUndone] = useState<{ seq: number; key: string; answer?: ExerciseAnswer }>({ seq: 0, key: '' });

  const steps = useMemo(() => lessonSteps(lesson.spec, keys, { skipHandwriting }), [lesson.spec, keys, skipHandwriting]);
  const exercises = useMemo(() => {
    const map = new Map<string, { exercise: LessonExercise; sectionTitle: string | null }>();
    lesson.spec.sections.forEach((s, si) => s.exercises.forEach((ex, i) => map.set(`s${si}e${i}`, {
      // With handwriting skipped, a handwritten dictation is typed.
      exercise: skipHandwriting ? typedInsteadOfHandwriting(ex) : ex,
      sectionTitle: s.title ?? null,
    })));
    return map;
  }, [lesson.spec, skipHandwriting]);

  // The latest run, for a verdict that lands late (its callback outlives the render that started it).
  const live = useRef({ state, score, undo: undoStack, steps });
  live.current = { state, score, undo: undoStack, steps };
  // A check handed off by the exercise on screen (LateVerdicts.ts), taken by the answer it goes with.
  const handedOff = useRef<LateCheck | null>(null);
  const lateSink = useMemo<LateVerdictSink>(() => ({ handOff: (c) => { handedOff.current = c; } }), []);
  // Answers continued on an instant ✓ whose verdict hasn't landed (by attempt row).
  const lateRows = useRef(new Set<ExerciseAttempt>());
  // The end is waiting for those verdicts before it records the completion.
  const [awaitingLate, setAwaitingLate] = useState(false);
  const lateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!real || !lessonId) return;
    let cancelled = false;
    void loadLessonRun(lessonId, shape).then(saved => {
      if (cancelled) return;
      if (saved) {
        setMode(saved.mode);
        setKeys(saved.keys);
        setState(saved.state);
        setScore({ correct: saved.correct, total: saved.total });
        startedAt.current = new Date(saved.started_at);
        attempts.current = saved.attempts ?? [];
        recordings.current = saved.recordings ?? [];
        setUndoStack(Array.isArray(saved.undo) ? saved.undo : []);
        setResumed(true);
        track('lesson.resume', { source, mode: saved.mode, exercises: lessonSteps(lesson.spec, saved.keys, { skipHandwriting }).length, at: saved.state.pos });
      }
      setLoaded(true);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [real, lessonId, shape]);

  const current = loaded ? runCurrent(state, steps) : null;
  const done = loaded && !current;
  const bar = runRetryBar(state, steps);
  const flatIndex = current ? steps.findIndex(s => s.key === current.step.key) : steps.length;

  // Analytics: where this lesson is taken (Home / homework pass / Mini Lessons / a tutor's preview).
  useEffect(() => {
    if (!loaded) return;
    track('lesson.start', { source: preview ? 'preview' : source, exercises: steps.length, mode });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, runKey]);

  // Every clip of the lesson is fetched as it opens (current exercise first); a late clip never
  // plays on a later exercise (docs/AUDIO.md "Lesson audio prefetch").
  const { speak, cancelPending } = useLessonAudio(lesson.spec, Math.max(0, flatIndex), preview ? 'preview' : source);
  // Moving on (next / the retry round's next / undo / start over) or leaving stops EVERY clip — the answer
  // a scramble plays, a conversation mid-line, a sentence's ▶ — not only one still loading (docs/AUDIO.md
  // "Playback rules"; Jerome heard the last exercise's answer go on over the next one).
  const moveOn = () => {
    cancelPending();
    stopAllPlayback('moved_on');
  };
  useEffect(() => () => stopAllPlayback('left'), []);

  function attemptData(): LessonAttemptData {
    const resumedRun = resumed;
    const total = attempts.current.reduce((s, a) => s + Math.max(0, a.duration_ms), 0);
    return {
      started_at: startedAt.current.toISOString(),
      // A run continued on another day: the time spent on its exercises, not the days between.
      duration_ms: resumedRun ? total : Date.now() - startedAt.current.getTime(),
      // The handwriting left out shows to the tutor as "skipped (handwriting off)" — never scored.
      exercises: skipHandwriting ? [...attempts.current, ...skippedHandwritingRows(lesson.spec, keys)] : attempts.current,
    };
  }

  function persist(next: LessonRunState, nextScore: { correct: number; total: number }, undo: LessonRunUndoFrame[]) {
    if (!real || !lessonId) return;
    void saveLessonRun({
      ...(runExtra ?? {}),
      undo,
      lesson_id: lessonId,
      shape,
      mode,
      keys,
      state: next,
      correct: nextScore.correct,
      total: nextScore.total,
      started_at: startedAt.current.toISOString(),
      saved_at: new Date().toISOString(),
      attempts: attempts.current,
      recordings: recordings.current,
    });
  }

  function finish(nextScore: { correct: number; total: number }) {
    const attempt = attemptData();
    const outcome = runOutcome(attempt) ?? { keys: [], missed: [] };
    setFinishedLine(runEndLine(outcome, mode === 'revision'));
    if (preview || completedRef.current) return;
    // A sentence continued on the instant ✓ is still being checked: its verdict may make it missed first time.
    if (lateRows.current.size > 0) {
      setAwaitingLate(true);
      if (!lateTimer.current) lateTimer.current = setTimeout(() => recordCompletion(), LATE_VERDICT_WAIT_MS);
      // Kept (finished) until the completion is recorded: a closed app records it when the lesson opens again.
      persist(live.current.state, nextScore, live.current.undo);
      return;
    }
    recordCompletion(nextScore);
  }

  /** The completion: recorded once, from the attempt rows as they stand (late verdicts applied). */
  function recordCompletion(finalScore?: { correct: number; total: number }) {
    if (lateTimer.current) { clearTimeout(lateTimer.current); lateTimer.current = null; }
    setAwaitingLate(false);
    if (preview || completedRef.current || !real) return;
    const nextScore = finalScore ?? live.current.score;
    const attempt = attemptData();
    const outcome = runOutcome(attempt) ?? { keys: [], missed: [] };
    setFinishedLine(runEndLine(outcome, mode === 'revision'));
    completedRef.current = true;
    track('lesson.complete', {
      source, mode, duration_ms: attempt.duration_ms,
      missed: outcome.missed.length, scored: outcome.keys.length, retries: attempts.current.filter(a => (a.retry ?? 0) > 0).length,
    });
    if (real && onComplete) {
      void Promise.resolve(onComplete({ correct: nextScore.correct, total: nextScore.total, attempt, recordings: recordings.current, outcome, mode }));
    }
  }

  // Leaving while the end waits for a late verdict: record the completion now (the instant ✓ stands).
  const recordNow = useRef(recordCompletion);
  recordNow.current = recordCompletion;
  useEffect(() => () => { if (lateTimer.current) recordNow.current(); }, []);
  const leave = () => {
    if (lateTimer.current) recordCompletion();
    onEnd();
  };

  /** Watch a check handed off with the answer in `row`: apply Claude's verdict when it lands. */
  function watchLate(row: ExerciseAttempt, key: string, phase: LessonRunPhase, check: LateCheck) {
    lateRows.current.add(row);
    void check.promise.catch(() => null).then((verdict) => settleLate(row, key, phase, verdict, check));
  }

  function settleLate(row: ExerciseAttempt, key: string, phase: LessonRunPhase, verdict: LateSentenceVerdict | null, check: LateCheck) {
    if (!lateRows.current.delete(row)) return;
    const i = attempts.current.indexOf(row);
    const { steps: st } = live.current;
    // Undone, started over, or the completion already recorded: the verdict has nothing left to change.
    if (i < 0 || completedRef.current) return;
    const right = verdict ? verdict.right : null;
    attempts.current = attempts.current.map((r, j) => (j !== i ? r : {
      ...r,
      ...(right === false ? { correct: false, points: 0 } : {}),
      answer: { ...r.answer, ...(verdict ? { feedback: verdict.feedback, self_assessed: false } : {}), instant: sentenceInstantVerdict(right) },
    }));
    let run = { state: live.current.state, correct: live.current.score.correct, total: live.current.score.total };
    let frames = live.current.undo;
    if (right === false) {
      const late = { key, phase, points: row.points, right: false };
      run = applyLateVerdict(run, st, late);
      frames = lateVerdictFrames(frames, i, st, late);
      live.current = { ...live.current, state: run.state, score: { correct: run.correct, total: run.total }, undo: frames };
      setState(run.state);
      setScore({ correct: run.correct, total: run.total });
      setUndoStack(frames);
    }
    const through = !runCurrent(run.state, st);
    track('lesson.sentence_instant_verdict', { claude: sentenceInstantVerdict(right), when: sentenceInstantWhen(true, through), ms: Date.now() - check.started, input: check.input });
    if (through) {
      setFinishedLine(runEndLine(runOutcome(attemptData()) ?? { keys: [], missed: [] }, mode === 'revision'));
      if (lateRows.current.size === 0 && lateTimer.current) recordCompletion({ correct: run.correct, total: run.total });
    } else {
      persist(run.state, { correct: run.correct, total: run.total }, frames);
    }
  }

  /** A run continued with answers still `instant: 'pending'`: ask again (the server's check is cached). */
  function reaskPending() {
    for (const row of attempts.current) {
      if (row.answer?.instant !== 'pending' || row.type !== 'sentence_making' || !row.answer.text) continue;
      const key = `s${row.section}e${row.index}`;
      const ex = exercises.get(key)?.exercise;
      if (!ex || ex.type !== 'sentence_making') continue;
      const words = ex.words.map(w => w.hanzi);
      const input = row.answer.input ?? 'typed';
      const promise = checkMadeSentence(words, ex.task, row.answer.text, input)
        .then((r) => ({ right: sentenceCheckView(r.feedback, words).right, feedback: r.feedback }), () => null);
      watchLate(row, key, (row.retry ?? 0) > 0 ? 'retry' : 'main', { promise, started: Date.now(), input });
    }
  }

  // Continued: re-ask the pending verdicts; a run kept finished (the app closed while the end waited) is completed.
  const resumeDone = useRef(false);
  useEffect(() => {
    if (!loaded || !resumed || resumeDone.current) return;
    resumeDone.current = true;
    reaskPending();
    if (!runCurrent(state, steps)) finish(score);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, resumed]);

  function advance(correct: boolean | null, answer?: ExerciseAnswer, recording?: Blob) {
    const late = handedOff.current;
    handedOff.current = null;
    if (!current) return;
    // Never moved on while a take records (the footer is "■ Stop recording" then; this is the backstop).
    if (takeLock && !takeLock.mayProceed()) {
      takeLock.stop('advance');
      return;
    }
    const { step, phase } = current;
    const ex = exercises.get(step.key)?.exercise;
    const maxPoints = ex ? exercisePoints(ex) : 0;
    // A conversation scores one point per question, judge / gap_choice one per sentence; everything else 0/1.
    const points = partPoints(answer) ?? (correct ? maxPoints : 0);
    const scoredPoints = correct === null ? 0 : Math.min(points, maxPoints);
    const retry = phase === 'retry' ? retryNumber(attempts.current, step.key) : 0;
    // ↺ Undo restores the run exactly as it is now.
    const frame = runUndoFrame(state, steps, score, attempts.current.length, recordings.current.length);
    const nextUndo = frame ? [...undoStack, frame] : undoStack;
    setUndoStack(nextUndo);
    if (undone.answer) setUndone(prev => ({ seq: prev.seq, key: '' }));
    let nextScore = score;
    if (phase === 'main' && correct !== null && maxPoints > 0) {
      nextScore = { correct: score.correct + scoredPoints, total: score.total + maxPoints };
      setScore(nextScore);
    }
    const row: ExerciseAttempt = {
      section: step.section,
      index: step.index,
      type: step.type,
      correct,
      points: scoredPoints,
      max_points: correct === null ? 0 : maxPoints,
      duration_ms: Date.now() - exerciseStart.current,
      answer,
      ...(retry > 0 ? { retry } : {}),
    };
    attempts.current = [...attempts.current, row];
    if (recording && answer?.recording) {
      recordings.current = [...recordings.current, { media_key: answer.recording.media_key, blob: recording }];
    }
    exerciseStart.current = Date.now();
    moveOn();
    // Wrong = owed (main pass) / back of the queue (retry round): a conversation with a missed question too.
    const wrong = verdictWrong(correct, scoredPoints, correct === null ? 0 : maxPoints);
    const next = advanceRun(state, steps, correct === null ? null : !wrong);
    setState(next);
    live.current = { ...live.current, state: next, score: nextScore, undo: nextUndo };
    // Continued on the instant ✓: Claude's verdict follows (an overturn → the retry round / missed first time).
    if (late && correct === true && answer?.instant === 'pending') watchLate(row, step.key, phase, late);
    if (phase === 'retry') track('lesson.retry', { type: step.type, right: !wrong, left: runRetryBar(next, steps).retries });
    if (!runCurrent(next, steps)) finish(nextScore);
    else persist(next, nextScore, nextUndo);
  }

  /**
   * ↺ Undo (docs/STUDY_SESSION.md "Mini lessons" → "Undo"): the last graded answer taken back — the run,
   * score, attempt rows (the uploaded attempt carries the final grade only) and that answer's recordings
   * exactly as before it. A self-checked exercise comes back on its answer side with what he gave
   * (`undoKeepsAnswer`); any other comes back fresh. Only before the end: the end records the completion.
   */
  function undo() {
    if (done || completedRef.current) return;
    const u = undoRun(undoStack);
    if (!u) return;
    const { frame } = u;
    const row = attempts.current[frame.attempts];
    attempts.current = attempts.current.slice(0, frame.attempts);
    recordings.current = recordings.current.slice(0, frame.recordings);
    const restoredScore = { correct: frame.correct, total: frame.total };
    setScore(restoredScore);
    setState(frame.state);
    setUndoStack(u.stack);
    setUndone(prev => ({ seq: prev.seq + 1, key: frame.key, answer: row && undoKeepsAnswer(frame.type, row.answer) ? row.answer : undefined }));
    exerciseStart.current = Date.now();
    moveOn();
    track('lesson.undo', { exercise_type: frame.type, from: frame.phase });
    persist(frame.state, restoredScore, u.stack);
  }

  function startOver() {
    lateRows.current.clear();
    if (lateTimer.current) { clearTimeout(lateTimer.current); lateTimer.current = null; }
    setAwaitingLate(false);
    attempts.current = [];
    recordings.current = [];
    setUndoStack([]);
    setUndone(prev => ({ seq: prev.seq, key: '' }));
    startedAt.current = new Date();
    exerciseStart.current = Date.now();
    completedRef.current = false;
    setScore({ correct: 0, total: 0 });
    setState(NEW_RUN);
    setMode(revisionKeys ? 'revision' : 'full');
    setKeys(revisionKeys);
    setResumed(false);
    setFinishedLine(null);
    moveOn();
    if (real && lessonId) {
      void clearLessonRun(lessonId);
      track('lesson.start_over', { source });
    }
    setRunKey(k => k + 1);
  }

  if (!loaded) return <div className="study-fullscreen" />;

  const pct = score.total > 0 ? Math.round((score.correct / score.total) * 100) : 100;
  const item = current ? exercises.get(current.step.key) : null;
  // Today's revision titles every exercise with its lesson (`sectionEveryStep`); a lesson, each section's first.
  const sectionStart = item?.sectionTitle && (sectionEveryStep ? !!current : current?.phase === 'main' && (flatIndex === 0 || steps[flatIndex - 1]?.section !== current.step.section));
  // 💬 Ask Claude about the exercise on screen (ExerciseClaude.tsx): a real run of one of his stored lessons only.
  const claudeTarget: ExerciseClaudeTarget | null =
    real && lessonId && current && item
      ? claudeTargetOf
        ? claudeTargetOf(current.step.key)
        : { lessonId, lessonTitle: lesson.title, exerciseKey: current.step.key, exerciseType: item.exercise.type }
      : null;
  const mediaKey = current && !preview ? retryMediaKey(current.step.section, current.step.index, current.phase === 'retry' ? retryNumber(attempts.current, current.step.key) : 0) : undefined;

  return (
    <ExerciseClaudeProvider target={done ? null : claudeTarget}>
    <LateVerdictProvider value={lateSink}>
    <div className="study-fullscreen">
      <div className="study-topbar">
        {preview && previewSave ? (
          <span className="lesson-preview-badge">{previewSave.saved ? '✓ In your mini lessons' : 'Trying it · not saved yet'}</span>
        ) : preview ? <span className="lesson-preview-badge">Preview · nothing is recorded</span> : <span className="study-topbar-label">{header ? header.topLabel : mode === 'revision' ? `${label} · revision` : label}</span>}
        <div className="study-topbar-controls">
          {preview && previewSave && !previewSave.saved && !done && (
            <button type="button" className="lesson-preview-save" onClick={previewSave.onSaveNow} disabled={previewSave.busy} data-testid="lesson-preview-save-now">
              {previewSave.busy ? 'Saving…' : '＋ Save'}
            </button>
          )}
          {/* ↺ Undo the last answer — like the flashcards' and the homework pass's (docs/STUDY_SESSION.md "Undo"). */}
          {!done && (
            <button
              type="button"
              className="study-close-btn study-undo-btn"
              onClick={() => (takeLock ? takeLock.guardLeave(undo) : undo())}
              disabled={!canUndoRun(undoStack)}
              aria-label="Undo last answer"
              title="Undo last answer"
              data-testid="lesson-undo"
            >
              ↺
            </button>
          )}
          {claudeTarget && !done && <LessonAskClaudeButton />}
          <button className="study-close-btn" onClick={() => (takeLock ? takeLock.guardLeave(leave) : leave())} aria-label={preview ? 'Close preview' : 'Close lesson'}>✕</button>
        </div>
      </div>

      <div className="study-card-content study-reader-content">
        <div style={{ textAlign: 'center', marginBottom: '0.5rem' }}>
          <div style={{ fontSize: '0.75rem', color: '#8b5cf6', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
            {lesson.icon || '🎓'} {header ? header.kicker : mode === 'revision' ? 'Revision' : 'Mini Lesson'}
          </div>
          <div style={{ fontSize: '1.05rem', fontWeight: 600 }}>{lesson.title}</div>
        </div>

        {resumed && !done && (
          <div className="lesson-resume-line" data-testid="lesson-resume">
            <span>{resumeLine(state, steps)}</span>
            <button type="button" className="lesson-resume-over" onClick={startOver} data-testid="lesson-start-over">Start over</button>
          </div>
        )}

        {!done && <RetryProgressBar bar={bar} unit={EXERCISE_UNIT} className="lesson-run-bar" testId="lesson-run-bar" />}

        {current?.phase === 'retry' && (
          <div className="lesson-retry-line" data-testid="lesson-retry-line">🔁 {retryLine(bar.retries)}</div>
        )}
        {sectionStart && <div className="lesson-section-title">{item?.sectionTitle}</div>}

        <div className="practice-page" style={{ padding: 0, minHeight: 'auto' }}>
          {done && doneView && !awaitingLate ? (
            <div className="practice-page center" style={{ minHeight: 'auto' }} data-testid="lesson-complete">
              <Confetti />
              {doneView}
            </div>
          ) : done ? (
            <div className="practice-page center" style={{ minHeight: 'auto' }} data-testid="lesson-complete">
              {!preview && <Confetti />}
              <div className="done-emoji">{lesson.icon || '🎓'}</div>
              <h2>{mode === 'revision' ? 'Revision complete' : 'Lesson complete'}</h2>
              <h3>{lesson.title}</h3>
              {score.total > 0 && (
                <div className="done-score">
                  {score.correct}/{score.total} right first time ({pct}%)
                </div>
              )}
              {finishedLine && !preview && !awaitingLate && <p className="lesson-end-line" data-testid="lesson-end-line">{finishedLine}</p>}
              {awaitingLate && (
                <p className="lesson-end-waiting" role="status" data-testid="lesson-end-waiting">
                  <span className="answer-check-dot" aria-hidden="true" /> {SENTENCE_INSTANT_END_WAITING}
                </p>
              )}
              {preview && !previewSave && <p className="text-light">Preview — nothing was recorded.</p>}
              {preview && previewSave?.saved && <p className="text-light" data-testid="lesson-preview-saved">✓ In your mini lessons.</p>}
            </div>
          ) : item && current ? (
            <ExerciseView
              key={`ex-${runKey}-${current.phase}-${current.step.key}-${bar.answered}-u${undone.seq}`}
              exercise={item.exercise}
              initial={undone.key === current.step.key ? undone.answer : undefined}
              speak={speak}
              mediaKey={mediaKey}
              focus={focusOf ? focusOf(current.step.key) : lesson.title}
              onDone={advance}
            />
          ) : null}
        </div>
      </div>

      {done && !preview && (
        <div className="study-rating-sticky">
          <div className="exercise-actions" style={{ padding: '0 1rem 1rem' }}>
            {doneActions && !awaitingLate ? doneActions : <button className="practice-btn primary" onClick={leave} data-testid="lesson-done">Done</button>}
          </div>
        </div>
      )}
      {done && preview && previewSave && (
        <div className="study-rating-sticky" data-testid="lesson-preview-save">
          <div className="study-reader-rating-header">
            <div className="study-reader-rating-prompt" style={{ marginRight: 0 }}>
              {previewSave.saved
                ? 'Keep this run as done? Anything you missed comes back in a week as a revision.'
                : 'Save it to your mini lessons? Anything you missed comes back in a week as a revision.'}
            </div>
          </div>
          <div className="exercise-actions" style={{ padding: '0.5rem 1rem 0' }}>
            <button
              className="practice-btn primary"
              disabled={previewSave.busy}
              data-testid="lesson-preview-save-done"
              onClick={() => {
                const attempt = attemptData();
                previewSave.onSaveDone({ correct: score.correct, total: score.total, attempt, outcome: runOutcome(attempt) ?? { keys: [], missed: [] } });
              }}
            >
              {previewSave.busy ? 'Saving…' : previewSave.saved ? 'Save this run' : 'Save to my mini lessons'}
            </button>
          </div>
          {previewSave.error && <div className="lesson-preview-save-error" role="alert">{previewSave.error}</div>}
          <div className="exercise-actions" style={{ padding: '0.5rem 1rem 0' }}>
            <button className="practice-btn" onClick={startOver} disabled={previewSave.busy}>↻ Try again</button>
            <button className="practice-btn" onClick={onEnd} disabled={previewSave.busy} data-testid="lesson-preview-not-now">
              {previewSave.saved ? 'Done' : 'Not now'}
            </button>
          </div>
        </div>
      )}
      {done && preview && !previewSave && (
        <div className="study-rating-sticky">
          <div className="exercise-actions" style={{ padding: '0 1rem 1rem' }}>
            <button className="practice-btn" onClick={startOver}>↻ Try again</button>
            <button className="practice-btn primary" onClick={onEnd}>Done</button>
          </div>
        </div>
      )}
    </div>
    </LateVerdictProvider>
    </ExerciseClaudeProvider>
  );
}

/** The player's top-bar 💬: the exercise on screen's Claude thread (before or after answering). */
function LessonAskClaudeButton() {
  const claude = useExerciseClaude();
  if (!claude) return null;
  return (
    <button
      type="button"
      className="lesson-ask-claude"
      onClick={() => claude.ask('toolbar')}
      aria-label="Ask Claude about this exercise"
      title="Ask Claude about this exercise"
      data-testid="lesson-ask-claude"
    >
      💬
    </button>
  );
}
