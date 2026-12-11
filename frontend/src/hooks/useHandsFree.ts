/**
 * Hands-free turns in the audio-lesson player (docs/AUDIO_LESSONS.md "Say it back"): watches playback,
 * and when the audio PLAYS into a say point it runs the turn the pure machine
 * (shared/audio-lesson/say.ts `sayReduce`) asks for — pause the lesson, the "your turn" chime, the
 * microphone (the voice boxes' pipeline, `useVoiceDictation`: live Soniox words, the upload fallback,
 * the playback bus's mic hold), the check, ding / buzz, the model again from the file, 很好, resume.
 *
 * Eyes-free: nothing needs a tap. The page shows the turn for whoever looks (`SayTurnCard`). The web can't
 * listen with the screen off, so the page keeps it on (Wake Lock) while hands-free is on and says so.
 * Offline / no microphone / transcription failing: one notice and the turns become plain pauses.
 * A "respond" turn (an open question) that the device can't decide asks the server's judge (`judge` step: a
 * "thinking" blip, then the verdict; offline / failing → unjudged: an example plays) and may say the judge's better
 * version (`better`, the practice TTS — the model instead when it can't be spoken).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  newSayMachine,
  resetSayProgress,
  sayAccepted,
  sayListenStop,
  sayModelRange,
  sayTakeChars,
  sayModeDefault,
  sayPointReached,
  sayReduce,
  saySummary,
  setSayMode,
  type SayEvent,
  type SayMachine,
  type SayStep,
  type SayTake,
} from '@shared/audio-lesson/say';
import type { AudioLessonDetail, AudioLessonSayPoint } from '@shared/audio-lesson';
import { useVoiceDictation } from './useVoiceDictation';
import { track } from '../services/analytics';
import {
  judgeSay, playBuzz, playDing, playPraise, playThinking, playTurnChime, readHandsFreeOff, readSayProgress, speakBetter, speakNotice, writeHandsFreeOff, writeSayProgress,
} from '../services/sayTurns';

/** What the turn is doing now (the card's words). judging: a respond answer is with the judge; better: its better version plays. */
export type HandsFreePhase = 'idle' | 'cue' | 'listening' | 'checking' | 'judging' | 'feedback' | 'model' | 'better' | 'praise';

/** The analytics outcome of a decided take (`audio_lesson.say_attempt`). */
function takeOutcome(take: SayTake): { outcome: string; judge: string } {
  if (take.state === 'silence') return { outcome: 'silence', judge: 'none' };
  if (take.state === 'unjudged') return { outcome: 'unjudged', judge: 'model' };
  return { outcome: take.ok ? 'right' : 'wrong', judge: take.state === 'judged' ? 'model' : 'local' };
}

/** The web recorder's meter (average spectrum 0–1) at which a sound counts as his voice. */
const VOICE_LEVEL = 0.12;
const POLL_MS = 100;

interface TakeResult { kind: 'text'; text: string }
type TakeOutcome = TakeResult | { kind: 'silence' } | { kind: 'unavailable'; reason: string };

export interface HandsFreeOptions {
  lesson: AudioLessonDetail | null;
  /** The lesson's audio element (ready to play). */
  audio: () => HTMLAudioElement | null;
  /** The file is loaded on this device. */
  ready: boolean;
  /** Override the connection state (tests). */
  online?: boolean;
}

export function useHandsFree({ lesson, audio, ready, online }: HandsFreeOptions) {
  const points: AudioLessonSayPoint[] = useMemo(() => lesson?.say_points ?? [], [lesson]);
  const lessonId = lesson?.id ?? '';
  const version = lesson?.audio_version ?? null;
  const [machine, setMachineState] = useState<SayMachine>(() => newSayMachine(points.length, sayModeDefault(points.length, readHandsFreeOff()), readSayProgress(lessonId, version, points.length)));
  const machineRef = useRef(machine);
  const [phase, setPhase] = useState<HandsFreePhase>('idle');
  const [lastTake, setLastTake] = useState<SayTake | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The point whose turn is on screen: kept through the last ding / model after the machine closed it. */
  const [shown, setShown] = useState<number | null>(null);
  const gen = useRef(0);
  const pointsRef = useRef(points);
  pointsRef.current = points;

  // A new lesson / file version: its own progress.
  useEffect(() => {
    const m = newSayMachine(points.length, sayModeDefault(points.length, readHandsFreeOff()), readSayProgress(lessonId, version, points.length));
    machineRef.current = m;
    setMachineState(m);
    setLastTake(null);
    setPhase('idle');
  }, [lessonId, version, points.length]);

  const setMachine = useCallback((m: SayMachine) => {
    machineRef.current = m;
    setMachineState(m);
    if (lessonId && pointsRef.current.length) writeSayProgress(lessonId, version, m.progress);
  }, [lessonId, version]);

  // ---- the microphone: one take at a time ----
  const pending = useRef<((o: TakeOutcome) => void) | null>(null);
  const settle = (o: TakeOutcome) => {
    const p = pending.current;
    pending.current = null;
    p?.(o);
  };
  const dictation = useVoiceDictation({
    surface: 'audio_lesson_say',
    value: '',
    onChange: () => {},
    autoSubmit: true,
    online,
    onSubmit: (answer) => settle({ kind: 'text', text: answer.text }),
  });
  const dictationRef = useRef(dictation);
  dictationRef.current = dictation;
  const liveText = `${dictation.finalText}${dictation.partialText}`;
  const live = useRef({ text: '', changedAt: 0, voiceAt: null as number | null });
  useEffect(() => {
    if (live.current.text !== liveText) live.current = { ...live.current, text: liveText, changedAt: Date.now() };
  }, [liveText]);
  useEffect(() => {
    if (dictation.listening && dictation.level >= VOICE_LEVEL) live.current.voiceAt = Date.now();
  }, [dictation.level, dictation.listening]);
  useEffect(() => {
    const { phase: p, failure } = dictation.state;
    if (p !== 'failed' || !pending.current) return;
    settle(failure === 'empty' ? { kind: 'silence' } : { kind: 'unavailable', reason: failure ?? 'failed' });
  }, [dictation.state]);

  const listen = useCallback(async (point: AudioLessonSayPoint, g: number): Promise<TakeOutcome> => {
    const d = dictationRef.current;
    if (d.state.blocked) return { kind: 'unavailable', reason: d.state.blocked };
    const result = new Promise<TakeOutcome>((resolve) => {
      pending.current = resolve;
    });
    const started = Date.now();
    live.current = { text: '', changedAt: started, voiceAt: null };
    d.say();
    setPhase('listening');
    // Watch the take: stop it when it is right, quiet, or over time.
    await new Promise<void>((done) => {
      const t = window.setInterval(() => {
        if (gen.current !== g || !pending.current) {
          window.clearInterval(t);
          done();
          return;
        }
        const now = Date.now();
        const why = sayListenStop({
          elapsedMs: now - started,
          sinceChangeMs: now - live.current.changedAt,
          text: live.current.text,
          listenMs: point.listen_ms,
          hanzi: point.hanzi,
          answers: sayAccepted(point),
          chars: sayTakeChars(point),
          sinceVoiceMs: live.current.voiceAt === null ? null : now - live.current.voiceAt,
        });
        if (why) {
          window.clearInterval(t);
          if (dictationRef.current.listening) dictationRef.current.stop();
          done();
        }
      }, 150);
    });
    if (gen.current !== g) return { kind: 'unavailable', reason: 'stopped' };
    setPhase('checking');
    // Finishing (live final or the upload) — never wait forever.
    const timeout = new Promise<TakeOutcome>((r) => window.setTimeout(() => r({ kind: 'unavailable', reason: 'timeout' }), 15_000));
    return Promise.race([result, timeout]);
  }, []);

  // ---- the steps ----
  const playRange = useCallback(async (fromMs: number, toMs: number, g: number) => {
    const a = audio();
    if (!a || toMs <= fromMs) return;
    a.currentTime = fromMs / 1000;
    try {
      await a.play();
    } catch {
      return;
    }
    const limit = Date.now() + (toMs - fromMs) / Math.max(0.5, a.playbackRate || 1) + 2500;
    await new Promise<void>((done) => {
      const t = window.setInterval(() => {
        if (gen.current !== g || a.paused || a.ended || a.currentTime * 1000 >= toMs - 30 || Date.now() > limit) {
          window.clearInterval(t);
          done();
        }
      }, 40);
    });
    if (gen.current === g) a.pause();
  }, [audio]);

  const dispatchRef = useRef<(e: SayEvent) => void>(() => {});
  const onlineRef = useRef(online ?? true);
  onlineRef.current = online ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

  const run = useCallback(async (steps: SayStep[], point: AudioLessonSayPoint | undefined, g: number, take: SayTake | undefined) => {
    for (const step of steps) {
      if (gen.current !== g) return;
      const a = audio();
      switch (step) {
        case 'pause':
          a?.pause();
          break;
        case 'cue':
          setPhase('cue');
          await playTurnChime();
          break;
        case 'ding':
          setPhase('feedback');
          await playDing();
          break;
        case 'buzz':
          setPhase('feedback');
          await playBuzz();
          break;
        case 'model':
          if (point) {
            setPhase('model');
            const range = sayModelRange(point, take?.attempt ?? 1);
            await playRange(range.start_ms, range.end_ms, g);
          }
          break;
        case 'better':
          if (point) {
            setPhase('better');
            const spoken = take?.better_zh ? await speakBetter(take.better_zh, take.ok, () => gen.current !== g) : false;
            if (!spoken && gen.current === g) {
              setPhase('model');
              const range = sayModelRange(point, take?.attempt ?? 1);
              await playRange(range.start_ms, range.end_ms, g);
            }
          }
          break;
        case 'judge': {
          if (!point || !take) return;
          setPhase('judging');
          const [verdict] = await Promise.all([judgeSay(lessonId, point.index, take.said, onlineRef.current), playThinking()]);
          if (gen.current !== g) return;
          dispatchRef.current({ type: 'judged', verdict });
          return;
        }
        case 'praise':
          setPhase('praise');
          await playPraise();
          break;
        case 'notice':
          setNotice("Listening isn't available right now — the lesson just pauses at your turns.");
          await speakNotice();
          break;
        case 'resume':
          setPhase('idle');
          if (a && point) {
            a.currentTime = point.resume_ms / 1000;
            void a.play().catch(() => {});
          } else if (a) void a.play().catch(() => {});
          break;
        case 'listen': {
          if (!point) return;
          const out = await listen(point, g);
          if (gen.current !== g) return;
          if (out.kind === 'text') dispatchRef.current({ type: 'heard', text: out.text });
          else if (out.kind === 'silence') dispatchRef.current({ type: 'silence' });
          else {
            track('audio_lesson.say_unavailable', { reason: out.reason === 'offline' ? 'offline' : out.reason === 'denied' || out.reason === 'no_mic' || out.reason === 'mic_error' ? 'mic' : 'transcription' });
            dispatchRef.current({ type: 'unavailable' });
          }
          return;
        }
      }
    }
    if (gen.current === g && !machineRef.current.turn) {
      setPhase('idle');
      setShown(null);
    }
  }, [audio, listen, playRange, lessonId]);

  const dispatch = useCallback((e: SayEvent) => {
    const before = machineRef.current;
    const r = sayReduce(before, pointsRef.current, e);
    setMachine(r.machine);
    const pointIndex = r.take?.point ?? r.done?.point ?? r.machine.turn?.point ?? before.turn?.point;
    const point = pointIndex === undefined ? undefined : pointsRef.current[pointIndex];
    if (r.take) {
      setLastTake(r.take);
      // One event per decided take (a respond take waiting for the judge is counted when its verdict comes).
      if (r.take.state !== 'judging') {
        track('audio_lesson.say_attempt', { ok: r.take.ok, attempt: r.take.attempt, mode: point?.check ?? 'repeat', state: r.take.state, ...takeOutcome(r.take), better: !!r.take.better_zh });
      }
    }
    if (e.type === 'reach' && r.machine.turn) {
      setLastTake(null);
      setShown(e.point);
    }
    if (r.done) {
      track('audio_lesson.say_point_done', { right_first_time: r.done.right_first_time, tries: r.done.tries, outcome: r.done.outcome });
      const s = saySummary(r.machine.progress);
      if (s.done === s.points) track('audio_lesson.say_summary', { points: s.points, right_first_time: s.right_first_time, passed: s.passed });
    }
    if (r.steps.length) void run(r.steps, point, gen.current, r.take);
  }, [run, setMachine]);
  dispatchRef.current = dispatch;

  // ---- watching playback ----
  const lastMs = useRef(-1);
  useEffect(() => {
    if (!ready || points.length === 0) return;
    const t = window.setInterval(() => {
      const a = audio();
      if (!a) return;
      const now = a.currentTime * 1000;
      const prev = lastMs.current;
      lastMs.current = now;
      if (a.paused || machineRef.current.mode !== 'handsfree' || machineRef.current.turn) return;
      const i = sayPointReached(pointsRef.current, prev, now);
      if (i >= 0) dispatch({ type: 'reach', point: i });
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [ready, points.length, audio, dispatch]);

  // Back online: turns are offered again.
  const isOnline = online ?? true;
  useEffect(() => {
    if (isOnline && machineRef.current.unavailable && !dictation.state.blocked) {
      dispatch({ type: 'available' });
      setNotice(null);
    }
  }, [isOnline, dictation.state.blocked, dispatch]);

  /** He took over (play / pause / seek / chapter / Skip): the turn ends, the microphone closes. */
  const interrupt = useCallback(() => {
    if (!machineRef.current.turn && phase === 'idle' && shown === null) return;
    gen.current += 1;
    if (pending.current) settle({ kind: 'unavailable', reason: 'stopped' });
    dictationRef.current.cancel();
    dispatch({ type: 'stop' });
    setPhase('idle');
    setShown(null);
  }, [dispatch, phase, shown]);

  /** Skip this turn: on with the lesson. */
  const skip = useCallback(() => {
    const index = machineRef.current.turn?.point ?? shown;
    const point = index !== null && index !== undefined ? pointsRef.current[index] : undefined;
    interrupt();
    const a = audio();
    if (a && point) {
      a.currentTime = point.resume_ms / 1000;
      void a.play().catch(() => {});
    }
  }, [interrupt, audio, shown]);

  const setHandsFree = useCallback((on: boolean) => {
    if (!on) interrupt();
    writeHandsFreeOff(!on);
    setMachine(setSayMode(machineRef.current, on ? 'handsfree' : 'passive'));
    track('audio_lesson.handsfree', { on, format: lesson?.format ?? 'composed' });
  }, [interrupt, setMachine, lesson?.format]);

  const practiseAgain = useCallback(() => {
    setMachine(resetSayProgress(machineRef.current));
    setLastTake(null);
  }, [setMachine]);

  // Leaving the page: no microphone left open.
  useEffect(() => () => {
    gen.current += 1;
    dictationRef.current.cancel();
  }, []);

  // The turn on screen: the machine's, or the one just finished while its last sounds play.
  const shownIndex = machine.turn?.point ?? shown;
  const turnPoint = shownIndex !== null && shownIndex !== undefined ? points[shownIndex] ?? null : null;
  const shownProgress = shownIndex !== null && shownIndex !== undefined ? machine.progress[shownIndex] : undefined;
  const turn = machine.turn ?? (turnPoint && shownProgress ? { point: turnPoint.index, right: shownProgress.right, tries: shownProgress.tries, silences: 0, pending: null } : null);
  return {
    points,
    machine,
    on: machine.mode === 'handsfree',
    phase,
    turn,
    turnPoint,
    lastTake,
    /** What he is saying now (live words). */
    live: dictation.listening ? liveText : '',
    notice,
    summary: saySummary(machine.progress),
    setHandsFree,
    interrupt,
    skip,
    practiseAgain,
  };
}

export type HandsFree = ReturnType<typeof useHandsFree>;
