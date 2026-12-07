/**
 * 🗣 Shadow — the loop behind `ShadowPanel` (rules: shared/shadow; docs/WATCH.md "Shadow"):
 *
 *   play line i (the page's own audio: YouTube, the app voice, a 🎧 My audio clip) → it ends → the microphone
 *   opens by itself (hands-free) or waits for a tap on the big 🎤 → the take stops by itself (`shadowShouldStop`)
 *   or on a tap → checked like the Coach's "Practise saying it" (`shadowTake`) → the "You said" row + a score →
 *   🔁 Hear it again · 🎤 Try again · ➡ Next line, or straight on after a good take (Auto-advance).
 *
 * The take goes through the voice boxes' pipeline (`useVoiceDictation`: live Soniox with the upload fallback, the
 * recorder's `holdMic` stopping every clip on the playback bus) — the page's `stopAudio` stops what isn't on the bus
 * (the YouTube player) BEFORE the microphone opens, so nothing plays into the take. Nothing is stored: per-line
 * results live while the screen is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SHADOW_ADVANCE_DELAY_MS,
  SHADOW_MIC_DELAY_MS,
  shadowAfterTake,
  shadowGood,
  shadowHandsFreeDefault,
  shadowRecord,
  shadowScoreBucket,
  shadowShouldStop,
  shadowSummary,
  shadowTake,
  type ShadowLineResult,
  type ShadowPhase,
  type ShadowSurface,
  type ShadowTake,
} from '@shared/shadow';
import { practiseBlockNote, practiseMicEnabled, practiseOutcome } from '@shared/coach';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import { track } from '../../services/analytics';

export interface ShadowLine {
  zh: string;
  /** The line's length in its recording (the take's time limit follows it). */
  durationMs: number;
}

export interface ShadowLoopOptions {
  surface: ShadowSurface;
  count: number;
  line: (i: number) => ShadowLine | null;
  /** Play line i; call `done` once its audio has ended (or couldn't play). */
  playLine: (i: number, done: () => void) => void;
  /** Stop the line's audio now (before the microphone opens; leaving the loop). */
  stopAudio: () => void;
  /** The loop moved to line i (the page highlights / scrolls its transcript). */
  onLineChange?: (i: number) => void;
}

export type ShadowPrefKey = 'handsFree' | 'autoAdvance' | 'listenFirst';
export type ShadowPrefs = Record<ShadowPrefKey, boolean>;

const PREF_KEYS: Record<ShadowPrefKey, string> = {
  handsFree: 'shadow.handsFree',
  autoAdvance: 'shadow.autoAdvance',
  listenFirst: 'shadow.listenFirst',
};
const PREF_NAMES: Record<ShadowPrefKey, string> = { handsFree: 'hands_free', autoAdvance: 'auto_advance', listenFirst: 'listen_first' };

export function shadowPlatform(): 'ios' | 'android' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)) return 'ios';
  return /Android/i.test(ua) ? 'android' : 'other';
}

function readPrefs(): ShadowPrefs {
  const defaults: ShadowPrefs = { handsFree: shadowHandsFreeDefault(shadowPlatform()), autoAdvance: false, listenFirst: false };
  const out = { ...defaults };
  for (const k of Object.keys(PREF_KEYS) as ShadowPrefKey[]) {
    try {
      const v = localStorage.getItem(PREF_KEYS[k]);
      if (v === '1' || v === '0') out[k] = v === '1';
    } catch {
      // Storage blocked: the defaults.
    }
  }
  return out;
}

export function useShadowLoop(opts: ShadowLoopOptions) {
  const latest = useRef(opts);
  latest.current = opts;
  const [active, setActive] = useState(false);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  indexRef.current = index;
  const [phase, setPhase] = useState<'playing' | 'ready' | 'result' | 'failed'>('ready');
  const [finished, setFinished] = useState(false);
  const [prefs, setPrefs] = useState<ShadowPrefs>(readPrefs);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const [takes, setTakes] = useState<Record<number, ShadowTake>>({});
  const [results, setResults] = useState<Record<number, ShadowLineResult>>({});
  const resultsRef = useRef(results);
  resultsRef.current = results;
  const [attempted, setAttempted] = useState<Record<number, boolean>>({});
  /** Bumped on every move: a line's end / a scheduled advance from before never acts. */
  const gen = useRef(0);
  const timers = useRef<number[]>([]);
  const handsFreeTake = useRef(false);
  const reachedEnd = useRef(false);

  const clearTimers = () => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  const dictation = useVoiceDictation({
    surface: `shadow_${opts.surface}`,
    value: '',
    onChange: () => {},
    autoSubmit: true,
    onSubmit: (answer) => {
      const i = indexRef.current;
      const l = latest.current.line(i);
      if (!l) return;
      const take = shadowTake(answer.text, l.zh);
      const tries = (resultsRef.current[i]?.tries ?? 0) + 1;
      setTakes((old) => ({ ...old, [i]: take }));
      setResults((old) => ({ ...old, [i]: shadowRecord(old[i], take) }));
      setAttempted((old) => ({ ...old, [i]: true }));
      setPhase('result');
      track('shadow.take', { surface: latest.current.surface, result: take.state, score: shadowScoreBucket(take.score), try: tries, hands_free: handsFreeTake.current });
      const after = shadowAfterTake(i, latest.current.count, shadowGood(take), prefsRef.current.autoAdvance);
      if (after === 'next') {
        const g = gen.current;
        later(() => {
          if (g === gen.current) go(i + 1);
        }, SHADOW_ADVANCE_DELAY_MS);
      } else if (after === 'done') {
        reachedEnd.current = true;
        setFinished(true);
      }
    },
  });
  const dictationRef = useRef(dictation);
  dictationRef.current = dictation;
  const { state } = dictation;
  const listening = state.phase === 'listening';
  const finishing = state.phase === 'finishing';
  const micEnabled = practiseMicEnabled(state.blocked);
  const blockedNote = practiseBlockNote(state.blocked);

  // A take that gave nothing: say so, count it as a go (listen first opens the Chinese), report it once.
  const reportedFailure = useRef(false);
  useEffect(() => {
    if (state.phase === 'failed' && !reportedFailure.current && active) {
      reportedFailure.current = true;
      const i = indexRef.current;
      setAttempted((old) => ({ ...old, [i]: true }));
      setPhase('failed');
      track('shadow.take', {
        surface: latest.current.surface,
        result: practiseOutcome(null, state.failure === 'signed_out' ? 'failed' : state.failure),
        score: 0,
        try: (resultsRef.current[i]?.tries ?? 0) + 1,
        hands_free: handsFreeTake.current,
      });
    }
    if (state.phase !== 'failed') reportedFailure.current = false;
  }, [state.phase, state.failure, active]);

  /** Open the microphone for the line on screen (its audio stopped first: nothing plays into the take). */
  const beginTake = useCallback((handsFree: boolean) => {
    const d = dictationRef.current;
    if (d.state.phase === 'listening' || d.state.phase === 'finishing') return;
    if (!practiseMicEnabled(d.state.blocked)) return;
    latest.current.stopAudio();
    clearTimers();
    handsFreeTake.current = handsFree;
    setPhase('ready');
    d.say();
  }, []);

  /** Play line i, then (hands-free) open the microphone. */
  const playCurrent = useCallback((i: number) => {
    const d = dictationRef.current;
    if (d.state.phase === 'listening' || d.state.phase === 'finishing') d.cancel();
    clearTimers();
    const g = ++gen.current;
    setPhase('playing');
    latest.current.playLine(i, () => {
      if (g !== gen.current) return;
      setPhase('ready');
      if (prefsRef.current.handsFree) {
        later(() => {
          if (g === gen.current) beginTake(true);
        }, SHADOW_MIC_DELAY_MS);
      }
    });
  }, [beginTake]);

  const go = useCallback((i: number) => {
    const count = latest.current.count;
    if (i < 0 || i >= count) return;
    setIndex(i);
    indexRef.current = i;
    setFinished(false);
    latest.current.onLineChange?.(i);
    playCurrent(i);
  }, [playCurrent]);

  const start = useCallback((i: number) => {
    if (!latest.current.count) return;
    const at = Math.max(0, Math.min(latest.current.count - 1, i));
    reachedEnd.current = false;
    setActive(true);
    track('shadow.start', {
      surface: latest.current.surface,
      hands_free: prefsRef.current.handsFree,
      listen_first: prefsRef.current.listenFirst,
      auto_advance: prefsRef.current.autoAdvance,
    });
    go(at);
  }, [go]);

  const stop = useCallback(() => {
    gen.current++;
    clearTimers();
    dictationRef.current.cancel();
    latest.current.stopAudio();
    setActive((was) => {
      if (was) {
        const s = shadowSummary(resultsRef.current);
        track('shadow.done', { surface: latest.current.surface, tried: s.tried, average: s.average, good: s.good, takes: s.takes, reached_end: reachedEnd.current });
      }
      return false;
    });
  }, []);

  // Leaving the screen: nothing keeps recording or playing.
  useEffect(() => () => {
    gen.current++;
    clearTimers();
  }, []);

  // A hands-free take stops by itself: the live transcript has gone quiet, or the line's time is up.
  const heardRef = useRef({ text: '', at: 0, startedAt: 0 });
  const heard = `${dictation.finalText}${dictation.partialText}`;
  useEffect(() => {
    if (!listening) return;
    const now = Date.now();
    if (heardRef.current.startedAt === 0) heardRef.current = { text: heard, at: now, startedAt: now };
    else if (heard !== heardRef.current.text) heardRef.current = { ...heardRef.current, text: heard, at: now };
  }, [heard, listening]);
  useEffect(() => {
    if (!listening) {
      heardRef.current = { text: '', at: 0, startedAt: 0 };
      return;
    }
    const t = window.setInterval(() => {
      const h = heardRef.current;
      if (!h.startedAt) return;
      const l = latest.current.line(indexRef.current);
      if (!l) return;
      const now = Date.now();
      if (shadowShouldStop({ elapsedMs: now - h.startedAt, quietMs: now - h.at, heard: h.text, target: l.zh, lineMs: l.durationMs })) {
        dictationRef.current.stop();
      }
    }, 200);
    return () => window.clearInterval(t);
  }, [listening]);

  const setPref = useCallback((k: ShadowPrefKey, on: boolean) => {
    try {
      localStorage.setItem(PREF_KEYS[k], on ? '1' : '0');
    } catch {
      // Storage blocked: for this visit only.
    }
    setPrefs((old) => ({ ...old, [k]: on }));
    track('shadow.pref', { pref: PREF_NAMES[k], on });
  }, []);

  const shownPhase: ShadowPhase = listening ? 'listening' : finishing ? 'checking' : !micEnabled && phase === 'ready' ? 'blocked' : phase;
  const summary = useMemo(() => shadowSummary(results), [results]);

  return {
    active,
    index,
    phase: shownPhase,
    finished,
    prefs,
    setPref,
    take: takes[index] ?? null,
    results,
    attempted: !!attempted[index],
    summary,
    liveFinal: dictation.finalText,
    livePartial: dictation.partialText,
    micEnabled,
    blockedNote,
    failure: state.failure,
    retryUpload: dictation.retryUpload,
    start,
    stop,
    /** 🔁 Hear it again: the line once more (then the microphone, hands-free). */
    hearAgain: () => go(indexRef.current),
    /** The big 🎤: open the microphone (or stop the take running). */
    mic: () => {
      if (listening) return dictation.stop();
      if (finishing) return;
      gen.current++;
      beginTake(false);
    },
    next: () => {
      const i = indexRef.current;
      if (i + 1 < latest.current.count) go(i + 1);
      else {
        reachedEnd.current = true;
        setFinished(true);
      }
    },
    prev: () => go(indexRef.current - 1),
    goTo: (i: number) => go(i),
  };
}

export type ShadowLoop = ReturnType<typeof useShadowLoop>;
