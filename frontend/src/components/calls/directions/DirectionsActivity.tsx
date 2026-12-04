/**
 * 🧭 Directions (city walk) inside the activity tile — docs/VIDEO_CALLS.md "In-call activities →
 * Directions". The walker (role a) walks a 3D city; the guide (role b) has the map, sees what the
 * walker sees, and guides in Chinese. Alone (a solo call) one screen shows both, the target marked.
 *
 * This file is in the call's bundle and stays small: the 3D view (three.js) and the map (with the
 * city data) are lazy chunks, each inside an error boundary that says "The game stopped" with
 * Restart / Close — whatever happens in the game, the call (video, sound, recording) carries on.
 * The walker's pose goes to the room as light `pose` messages (≤ 10 a second, 1 a second when
 * still); the state machine only hears arrive / lost / next.
 */
import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import {
  POSE_IDLE_MS,
  POSE_SEND_MS,
  directionsPlace,
  rolesOf,
  sanitizePose,
  type ActivityAction,
  type ActivitySession,
  type DirectionsPose,
} from '@shared/call-activities';
import { track } from '../../../services/analytics';
import { PoseBus } from './poseBus';
import './directions.css';

const DirectionsGame = lazy(() => import('./DirectionsGame'));
const CityMap = lazy(() => import('./CityMap'));

export interface DirectionsActivityProps {
  session: ActivitySession;
  me: string;
  act: (a: ActivityAction) => void;
  can: (a: ActivityAction) => boolean;
  /** The room's poses (the walker's, as seen by the guide). */
  poses: PoseBus;
  sendPose: (p: DirectionsPose) => void;
  /** The activity tile is on the stage (else everything pauses). */
  active: boolean;
  close: () => void;
}

type Layout = 'both' | 'map' | 'view';

/** A computer with a mouse and room for a 3D view. */
export function isDesktopBrowser(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(pointer: fine)').matches && window.innerWidth >= 760;
  } catch {
    return false;
  }
}

function usePageVisible(): boolean {
  const [v, setV] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    const on = () => setV(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return v;
}

const restoreKey = (s: ActivitySession) => `directions-pose:${s.session_id}:${s.round}`;
function readRestore(s: ActivitySession): DirectionsPose | null {
  try {
    const raw = sessionStorage.getItem(restoreKey(s));
    return raw ? sanitizePose(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function DirectionsActivity({ session, me, act, can, poses, sendPose, active, close }: DirectionsActivityProps) {
  const spec = session.spec.kind === 'directions' ? session.spec : null;
  const roles = rolesOf(session, me);
  const solo = roles.length === 2;
  const walker = roles.includes('a');
  const guide = roles.includes('b');
  const role = solo ? 'solo' : walker ? 'walk' : 'guide';
  const place = directionsPlace(session);
  const roundKey = `${session.session_id}:${session.round}`;
  const desktop = useMemo(isDesktopBrowser, []);
  const visible = usePageVisible();
  const paused = !active || !visible || session.phase !== 'play';
  const [layout, setLayout] = useState<Layout>(() => (typeof window !== 'undefined' && window.innerWidth >= 1100 ? 'both' : 'map'));
  const [showWords, setShowWords] = useState(solo);
  const [resetTick, setResetTick] = useState(0);
  const [engaged, setEngaged] = useState(false);
  const [viewDown, setViewDown] = useState<string | null>(null);
  const [lostCooldown, setLostCooldown] = useState(false);
  const [gameKey, setGameKey] = useState(0);
  // The walker's own pose: drives the compass and, alone, the map (the room never echoes it back).
  const localBus = useMemo(() => new PoseBus(), []);
  const restore = useMemo(() => (walker ? readRestore(session) : null), [roundKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new round: the guide's view / map forget the old pose until the walker's next one.
  const lastRound = useRef(roundKey);
  useEffect(() => {
    if (lastRound.current === roundKey) return;
    lastRound.current = roundKey;
    poses.reset();
    localBus.reset();
  }, [roundKey, poses, localBus]);

  // ---- the walker's pose → the room (throttled, a trailing send, a heartbeat when still)
  const pending = useRef<DirectionsPose | null>(null);
  const lastSent = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSaved = useRef(0);
  const flush = useCallback(() => {
    timer.current = null;
    const p = pending.current;
    if (!p) return;
    lastSent.current = performance.now();
    localBus.publish(p, session.session_id);
    if (!solo) sendPose(p);
    if (lastSent.current - lastSaved.current > 1000) {
      lastSaved.current = lastSent.current;
      try {
        sessionStorage.setItem(restoreKey(session), JSON.stringify(p));
      } catch {
        /* private mode: a reload starts the round again */
      }
    }
  }, [localBus, sendPose, solo, session]);
  const onPose = useCallback((raw: DirectionsPose) => {
    const p = sanitizePose(raw);
    if (!p) return;
    pending.current = p;
    const since = performance.now() - lastSent.current;
    if (since >= POSE_SEND_MS) flush();
    else if (!timer.current) timer.current = setTimeout(flush, POSE_SEND_MS - since);
  }, [flush]);
  useEffect(() => {
    if (!walker || solo || paused) return;
    const t = setInterval(() => {
      if (pending.current && performance.now() - lastSent.current >= POSE_IDLE_MS) flush();
    }, POSE_IDLE_MS);
    return () => clearInterval(t);
  }, [walker, solo, paused, flush]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // ---- arriving (once per round), 🆘
  const arrived = useRef<string | null>(null);
  const onArrive = useCallback(() => {
    if (arrived.current === roundKey) return;
    arrived.current = roundKey;
    act({ type: 'arrive' });
  }, [act, roundKey]);
  const ping = () => {
    if (lostCooldown) return;
    act({ type: 'lost' });
    setLostCooldown(true);
    setTimeout(() => setLostCooldown(false), 4000);
  };

  // ---- the guide's "🆘" note
  const [lostNote, setLostNote] = useState(false);
  const lastLost = useRef({ key: roundKey, n: session.data.lost ?? 0 });
  useEffect(() => {
    const n = session.data.lost ?? 0;
    const prev = lastLost.current;
    lastLost.current = { key: roundKey, n };
    if (prev.key === roundKey && n > prev.n && guide && !solo) {
      setLostNote(true);
      const t = setTimeout(() => setLostNote(false), 5000);
      return () => clearTimeout(t);
    }
  }, [session.data.lost, roundKey, guide, solo]);

  // ---- analytics: one event per finished round, from the guide's side (or the solo player)
  // Rounds already finished when this mounted (a reload, a rejoin) were reported before.
  const tracked = useRef(new Set<number>(session.results.map((r) => r.round)));
  useEffect(() => {
    if (!guide || !spec) return;
    for (const r of session.results) {
      if (tracked.current.has(r.round)) continue;
      tracked.current.add(r.round);
      const ms = r.round === session.round && session.data.found_ms != null ? session.data.found_ms : undefined;
      track('call.directions_round', {
        city: spec.city,
        outcome: r.skipped ? 'skipped' : 'found',
        ...(ms !== undefined ? { duration_ms: ms } : {}),
        lost_pings: Number(r.detail?.[0]?.replace(/\D/g, '') || 0),
        solo,
      });
    }
  }, [session.results, guide, spec, session.round, session.data.found_ms, solo]);
  const reportedDown = useRef(false);
  const unavailable = useCallback((why: string) => {
    setViewDown(why);
    if (reportedDown.current) return;
    reportedDown.current = true;
    track('call.directions_unavailable', { reason: why, role });
  }, [role]);
  useEffect(() => {
    if (!desktop && (walker || layout !== 'map')) unavailable('not_desktop');
  }, [desktop]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!spec || !place) return <p className="act-muted">This round isn’t available.</p>;

  const startId = place.start;
  const targetId = place.target;
  const reveal = session.phase === 'reveal';
  const canNext = can({ type: 'next' });
  const canSkip = can({ type: 'skip' });
  const total = spec.places.length;
  const nextLabel = session.round + 1 >= total ? 'Finish ▸' : 'Next place ▸';

  const game = (mode: 'walk' | 'watch') => (
    <GameBoundary
      key={`${mode}:${gameKey}`}
      onCrash={() => unavailable('crash')}
      onRestart={() => setGameKey((k) => k + 1)}
      onClose={close}
    >
      <Suspense fallback={<div className="dir-loading">Loading the city…</div>}>
        <DirectionsGame
          cityId={spec.city}
          mode={mode}
          roundKey={roundKey}
          startId={startId}
          targetId={targetId}
          showTarget={solo}
          paused={paused}
          resetTick={resetTick}
          restore={mode === 'walk' ? restore : null}
          poses={mode === 'watch' ? poses : undefined}
          onPose={mode === 'walk' ? onPose : undefined}
          onArrive={mode === 'walk' ? onArrive : undefined}
          onLock={setEngaged}
          onUnavailable={unavailable}
        />
      </Suspense>
    </GameBoundary>
  );

  const map = (bus: PoseBus) => (
    <GameBoundary key={`map:${gameKey}`} onCrash={() => undefined} onRestart={() => setGameKey((k) => k + 1)} onClose={close} what="The map">
      <Suspense fallback={<div className="dir-loading">Loading the map…</div>}>
        <CityMap cityId={spec.city} targetId={targetId} startId={startId} poses={bus} lost={session.data.lost ?? 0} />
      </Suspense>
    </GameBoundary>
  );

  const goal = (
    <div className="dir-goal" data-testid="directions-goal">
      <span className="dir-goal-zh">{place.zh}</span>
      {showWords && (
        <span className="dir-goal-sub">
          {place.pinyin} · {place.en}
        </span>
      )}
    </div>
  );

  const celebration = reveal && (
    <div className="dir-found" role="status" data-testid="directions-found">
      <div className="dir-found-burst" aria-hidden="true">🎉</div>
      <div className="dir-found-head">找到了！<span> zhǎodào le!</span></div>
      <div className="dir-found-time">
        {place.zh} — {formatFound(session.data.found_ms)}
        {(session.data.lost ?? 0) > 0 ? ` · 🆘 ×${session.data.lost}` : ''}
      </div>
      {canNext ? (
        <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="directions-next">{nextLabel}</button>
      ) : (
        <p className="act-muted">Waiting for {session.names[session.roles.b] ?? 'the guide'} to pick the next place…</p>
      )}
    </div>
  );

  // ---------------------------------------------------------------- not on a computer
  if (!desktop && walker && !guide) {
    return (
      <div className="dir dir-mobile" data-testid="directions-mobile">
        {goal}
        <div className="dir-fallback">
          <strong>This game runs on a computer browser</strong>
          <span>Join the call from a laptop or desktop to walk the city (mouse + keyboard). The call itself is fine here.</span>
        </div>
        {celebration}
      </div>
    );
  }

  // ---------------------------------------------------------------- the walker's HUD (over the 3D view)
  const walkerHud = (
    <>
      <div className="dir-hud-top">
        {goal}
        <Compass bus={localBus} />
        <RoundTimer since={session.data.round_at ?? session.started_at} running={session.phase === 'play'} />
      </div>
      {!engaged && !paused && !viewDown && (
        <div className="dir-hint" aria-hidden="true" data-testid="directions-hint">
          <strong>Click to walk</strong>
          <span>Mouse to look · W A S D or ↑ ↓ to move · ← → to turn · Shift to run · Esc frees the mouse</span>
        </div>
      )}
      <div className="dir-hud-bottom">
        {!solo && (
          <button type="button" className="dir-btn sos" onClick={ping} disabled={lostCooldown || !can({ type: 'lost' })} data-testid="directions-lost">
            🆘 I’m lost
          </button>
        )}
        <button type="button" className="dir-btn" onClick={() => setResetTick((n) => n + 1)} data-testid="directions-reset">↺ Back to start</button>
        <button type="button" className="dir-btn ghost" onClick={() => setShowWords((v) => !v)} aria-pressed={showWords} data-testid="directions-words">
          {showWords ? 'Hide pinyin' : '拼 / EN'}
        </button>
      </div>
    </>
  );

  // ---------------------------------------------------------------- solo: practise alone (both at once)
  if (solo) {
    return (
      <div className="dir dir-solo" data-testid="directions" data-role="solo" data-round={session.round}>
        <div className="dir-body both">
          <div className="dir-pane view" onFocus={() => setEngaged(true)} onBlur={() => setEngaged(false)}>
            {desktop ? game('walk') : <div className="dir-fallback"><strong>This game runs on a computer browser</strong><span>The map works here.</span></div>}
            {desktop && walkerHud}
            {celebration}
          </div>
          <div className="dir-pane map">
            <div className="dir-guide-bar">
              <span className="act-muted">Practising alone — the target is marked in red.</span>
              {canSkip && !reveal && <button type="button" className="dir-btn" onClick={() => act({ type: 'skip' })} data-testid="directions-skip">Skip ▸</button>}
            </div>
            {map(localBus)}
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- the walker
  if (walker) {
    return (
      <div className="dir" data-testid="directions" data-role="walk" data-round={session.round}>
        <div className="dir-body view">
          <div className="dir-pane view" onFocus={() => setEngaged(true)} onBlur={() => setEngaged(false)}>
            {game('walk')}
            {walkerHud}
            {celebration}
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- the guide
  const showView = desktop && layout !== 'map';
  const showMap = layout !== 'view' || !desktop;
  return (
    <div className="dir" data-testid="directions" data-role="guide" data-round={session.round}>
      <div className="dir-guide-bar">
        <div className="dir-goal" data-testid="directions-goal">
          <span className="dir-goal-zh">{place.zh}</span>
          <span className="dir-goal-sub">{place.pinyin} · {place.en}</span>
        </div>
        <RoundTimer since={session.data.round_at ?? session.started_at} running={session.phase === 'play'} />
        {desktop && (
          <span className="dir-switch" role="radiogroup" aria-label="Show">
            {(['map', 'view', 'both'] as Layout[]).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={layout === l} className={layout === l ? 'on' : ''} onClick={() => setLayout(l)} data-testid={`directions-layout-${l}`}>
                {l === 'map' ? '🗺 Map' : l === 'view' ? '👀 His view' : 'Both'}
              </button>
            ))}
          </span>
        )}
        {!reveal && can({ type: 'arrive' }) && (
          <button type="button" className="dir-btn" onClick={() => act({ type: 'arrive' })} title="He’s there — count it as found" data-testid="directions-confirm">✓ Found it</button>
        )}
        {!reveal && canSkip && (
          <button type="button" className="dir-btn" onClick={() => act({ type: 'skip' })} data-testid="directions-skip">{session.round + 1 >= total ? 'Skip & finish ▸' : 'Next place ▸'}</button>
        )}
      </div>
      {lostNote && <div className="dir-lost-note" role="alert" data-testid="directions-lost-note">🆘 {session.names[session.roles.a] ?? 'The walker'} is lost — help!</div>}
      {!desktop && <p className="act-muted dir-note">His view needs a computer browser — the map works here.</p>}
      <div className={`dir-body ${showView && showMap ? 'both' : showView ? 'view' : 'map'}`}>
        {showMap && <div className="dir-pane map">{map(poses)}</div>}
        {showView && (
          <div className="dir-pane view watch">
            {game('watch')}
            <span className="dir-watch-label">👀 What {session.names[session.roles.a] ?? 'he'} sees</span>
          </div>
        )}
      </div>
      {celebration}
    </div>
  );
}

function formatFound(ms: number | null | undefined): string {
  if (ms == null) return 'found';
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function RoundTimer({ since, running }: { since: number; running: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  // Room time vs this device's clock can differ by a few seconds; never show a negative time.
  return <span className="dir-timer" aria-label="Time this round">⏱ {formatFound(Math.max(0, now - since))}</span>;
}

const HEADINGS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
const HEADINGS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function Compass({ bus }: { bus: PoseBus }) {
  const [yaw, setYaw] = useState<number | null>(bus.last ? bus.last.p[3] : null);
  useEffect(() => bus.subscribe((s) => setYaw(s ? s.p[3] : null)), [bus]);
  if (yaw === null) return null;
  // yaw 0 = north, +π/2 = west → compass angle clockwise from north = −yaw.
  const deg = ((((-yaw * 180) / Math.PI) % 360) + 360) % 360;
  const k = Math.round(deg / 45) % 8;
  return (
    <span className="dir-compass" title="Which way you are facing" data-testid="directions-compass">
      🧭 朝{HEADINGS[k]} <small>facing {HEADINGS_EN[k]}</small>
    </span>
  );
}

/**
 * The game's own error boundary: a crash in the 3D view or the map (or its chunk failing to load
 * offline) shows "The game stopped" with Restart / Close here — never a blank call.
 */
class GameBoundary extends Component<{ children: ReactNode; onCrash: () => void; onRestart: () => void; onClose: () => void; what?: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[directions] the game stopped:', error, info.componentStack);
    try {
      this.props.onCrash();
    } catch {
      /* reporting must never throw */
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="dir-fallback dir-crashed" role="alert" data-testid="directions-crashed">
        <strong>{this.props.what ?? 'The game'} stopped</strong>
        <span>The call is fine — keep talking. You can start it again.</span>
        <span className="dir-crash-actions">
          <button type="button" className="act-primary" onClick={() => this.props.onRestart()} data-testid="directions-restart">↻ Restart</button>
          <button type="button" className="act-primary secondary" onClick={() => this.props.onClose()} data-testid="directions-crash-close">Close the game</button>
        </span>
      </div>
    );
  }
}
