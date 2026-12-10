/**
 * 🧭 Directions: the 3D view as a React component — the lazily loaded part (three.js comes with it
 * in the `vendor-three` chunk). Owns one DirectionsEngine per mount; a crash inside the engine is
 * re-thrown during render so the game's error boundary catches it; no WebGL / a lost context show
 * a message instead of a canvas. docs/VIDEO_CALLS.md "In-call activities → Directions".
 */
import { useEffect, useRef, useState } from 'react';
import type { DirectionsPose } from '@shared/call-activities';
import { findCity } from '@shared/directions/cities';
import type { Phrase } from '@shared/directions/ask';
import type { TimeOfDay } from '@shared/directions/world';
import { DirectionsEngine, type GameMode, type HudState } from './game/engine';
import type { PoseBus } from './poseBus';
import type { TouchInput } from './touchInput';

export type { HudState, Prompt } from './game/engine';

export interface DirectionsGameProps {
  cityId: string;
  mode: GameMode;
  roundKey: string;
  startId: string | null;
  targetId: string | null;
  /** Show the red marker over the target (practising alone). */
  showTarget: boolean;
  paused: boolean;
  /** Bumped by "↺ Back to start". */
  resetTick: number;
  /** Bumped by the HUD's E button (get on / off, ask the way) — the same as pressing E. */
  useTick?: number;
  /** Day / dusk / night (ambience; the city's own when not set). */
  time?: TimeOfDay;
  /** walk: where to put the walker back after a reload (this round only). */
  restore?: DirectionsPose | null;
  poses?: PoseBus;
  /** walk on a touch screen: the on-screen joystick / look / faster button. */
  input?: TouchInput;
  onPose?: (p: DirectionsPose) => void;
  onArrive?: () => void;
  onLock?: (locked: boolean) => void;
  onHud?: (h: HudState) => void;
  onAsk?: (q: Phrase, a: Phrase) => void;
  /** No WebGL / the context was lost: the shell says so (and keeps the map). */
  onUnavailable?: (why: 'nowebgl' | 'lost') => void;
}

export default function DirectionsGame(props: DirectionsGameProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DirectionsEngine | null>(null);
  const [crash, setCrash] = useState<unknown>(null);
  const [state, setState] = useState<'ok' | 'nowebgl' | 'lost'>('ok');
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || state !== 'ok') return;
    const city = findCity(props.cityId);
    if (!city) {
      setCrash(new Error(`Unknown city ${props.cityId}`));
      return;
    }
    let engine: DirectionsEngine;
    try {
      engine = new DirectionsEngine(host, city, props.mode, {
        poses: props.poses,
        input: props.input,
        onPose: (p) => latest.current.onPose?.(p),
        onArrive: () => latest.current.onArrive?.(),
        onLock: (l) => latest.current.onLock?.(l),
        onHud: (h) => latest.current.onHud?.(h),
        onAsk: (q, a) => latest.current.onAsk?.(q, a),
        onError: (err) => setCrash(err ?? new Error('The game stopped')),
        onContextLost: () => {
          setState('lost');
          latest.current.onUnavailable?.('lost');
        },
      }, latest.current.time);
    } catch (err) {
      console.warn('[directions] no 3D view:', err);
      setState('nowebgl');
      latest.current.onUnavailable?.('nowebgl');
      return;
    }
    engineRef.current = engine;
    const p = latest.current;
    engine.setRound(p.roundKey, p.startId, p.targetId, p.showTarget);
    if (p.restore) engine.teleport(undefined, p.restore);
    engine.setPaused(p.paused);
    return () => {
      engineRef.current = null;
      engine.dispose();
    };
    // The engine is made once per city / mode / restart; everything else is pushed in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.cityId, props.mode, attempt, state === 'ok']);

  useEffect(() => {
    engineRef.current?.setRound(props.roundKey, props.startId, props.targetId, props.showTarget);
  }, [props.roundKey, props.startId, props.targetId, props.showTarget]);

  useEffect(() => {
    engineRef.current?.setPaused(props.paused);
  }, [props.paused]);

  useEffect(() => {
    if (props.time) engineRef.current?.setTime(props.time);
  }, [props.time]);

  const firstUse = useRef(props.useTick);
  useEffect(() => {
    if (props.useTick === firstUse.current) return;
    engineRef.current?.use();
  }, [props.useTick]);

  const firstReset = useRef(props.resetTick);
  useEffect(() => {
    if (props.resetTick === firstReset.current) return;
    engineRef.current?.resetToStart();
  }, [props.resetTick]);

  if (crash) throw crash instanceof Error ? crash : new Error(String(crash));

  return (
    <div className="dir-game" ref={hostRef} tabIndex={props.mode === 'walk' ? 0 : -1} data-testid={`directions-${props.mode}-view`} data-state={state} aria-label={props.mode === 'walk' ? 'The city — click to walk' : 'What the walker sees'}>
      {state === 'nowebgl' && (
        <div className="dir-fallback" role="status" data-testid="directions-nowebgl">
          <strong>The 3D view can’t start on this device</strong>
          <span>This browser has no WebGL (3D graphics). The map still works — guide from the map, or join from another computer.</span>
        </div>
      )}
      {state === 'lost' && (
        <div className="dir-fallback" role="status" data-testid="directions-lost">
          <strong>The 3D view paused</strong>
          <span>The graphics card reset (this happens when a computer is busy). The call is fine.</span>
          <button
            type="button"
            className="act-primary"
            onClick={() => {
              setState('ok');
              setAttempt((n) => n + 1);
            }}
          >
            ↻ Restart the view
          </button>
        </div>
      )}
    </div>
  );
}
