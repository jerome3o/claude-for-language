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
 *
 * On a phone (a coarse pointer) the walker gets on-screen controls (TouchControls: a joystick for
 * the left thumb, drag to look, hold ⏩ to go faster, big buttons) and the view fills the tile; the
 * guide gets the map (pinch / drag) and, if she likes, the walker's view. The keyboard keeps working.
 */
import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import {
  DIRECTIONS_GAMES,
  POSE_IDLE_MS,
  POSE_SEND_MS,
  directionsPlace,
  rolesOf,
  sanitizePose,
  type ActivityAction,
  type ActivitySession,
  type DirectionsPose,
} from '@shared/call-activities';
import type { Phrase } from '@shared/directions/ask';
import type { TimeOfDay } from '@shared/directions/world';
import { track } from '../../../services/analytics';
import type { HudState, Prompt } from './game/engine';
import { PoseBus } from './poseBus';
import { TouchControls } from './TouchControls';
import { TouchInput, isTouchDevice } from './touchInput';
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

/**
 * How this device walks the city: 'touch' (a phone / tablet: on-screen controls), 'mouse' (a computer:
 * mouse + keyboard) or null (neither — e.g. a TV browser: the walker is told, the guide has the map).
 */
export function walkInput(): 'touch' | 'mouse' | null {
  if (isTouchDevice()) return 'touch';
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  try {
    return window.matchMedia('(pointer: fine)').matches ? 'mouse' : null;
  } catch {
    return null;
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
  const inputKind = useMemo(walkInput, []);
  /** This device can show the 3D view (and walk it). */
  const can3D = inputKind !== null;
  const touch = inputKind === 'touch';
  // The on-screen controls → the engine (outside React, read every walking step).
  const touchInput = useMemo(() => new TouchInput(), []);
  const visible = usePageVisible();
  const paused = !active || !visible || session.phase !== 'play';
  const [layout, setLayout] = useState<Layout>(() => (typeof window !== 'undefined' && window.innerWidth >= 1100 ? 'both' : 'map'));
  const [showWords, setShowWords] = useState(solo);
  const [resetTick, setResetTick] = useState(0);
  const [engaged, setEngaged] = useState(false);
  const [viewDown, setViewDown] = useState<string | null>(null);
  const [lostCooldown, setLostCooldown] = useState(false);
  const [gameKey, setGameKey] = useState(0);
  const [useTick, setUseTick] = useState(0);
  const [hud, setHud] = useState<HudState>({ ride: null, kmh: 0, prompt: null });
  const [asked, setAsked] = useState<{ q: Phrase; a: Phrase; n: number } | null>(null);
  // Day / night: ambience on this screen only (the city's own light until switched).
  const night0 = DIRECTIONS_GAMES.find((g) => g.city === (session.spec.kind === 'directions' ? session.spec.city : ''))?.night ?? false;
  const [time, setTime] = useState<TimeOfDay | undefined>(undefined);
  const isNight = time ? time === 'night' : night0;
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
    touchInput.reset();
    setAsked(null);
  }, [roundKey, poses, localBus, touchInput]);

  // The touch controls' first use this game: the hint goes, and it is counted once.
  const touchReported = useRef(false);
  const [touched, setTouched] = useState(false);
  const onFirstTouch = useCallback(() => {
    setTouched(true);
    if (touchReported.current) return;
    touchReported.current = true;
    track('call.directions_touch', { city: spec?.city ?? '' });
  }, [spec?.city]);

  // A passer-by's answer stays up for a while.
  const onAsk = useCallback((q: Phrase, a: Phrase) => {
    setAsked((prev) => ({ q, a, n: (prev?.n ?? 0) + 1 }));
    track('call.directions_ask', { city: spec?.city ?? '' });
  }, [spec?.city]);
  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => setAsked(null), 12000);
    return () => clearTimeout(t);
  }, [asked]);
  // One analytics event per ride taken.
  const lastRide = useRef<string | null>(null);
  const onHud = useCallback((h: HudState) => {
    setHud(h);
    if (h.ride && h.ride !== lastRide.current) track('call.directions_ride', { city: spec?.city ?? '', ride: h.ride });
    lastRide.current = h.ride;
  }, [spec?.city]);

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
    if (!can3D && (walker || layout !== 'map')) unavailable('not_desktop');
  }, [can3D]); // eslint-disable-line react-hooks/exhaustive-deps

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
          onHud={mode === 'walk' ? onHud : undefined}
          onAsk={mode === 'walk' ? onAsk : undefined}
          useTick={mode === 'walk' ? useTick : undefined}
          input={mode === 'walk' && touch ? touchInput : undefined}
          time={time}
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

  // ---------------------------------------------------------------- no mouse and no touch screen
  if (!can3D && walker && !guide) {
    return (
      <div className="dir dir-mobile" data-testid="directions-mobile">
        {goal}
        <div className="dir-fallback">
          <strong>This game needs a touch screen or a mouse</strong>
          <span>Join the call from a phone, a tablet or a computer to walk the city. The call itself is fine here.</span>
        </div>
        {celebration}
      </div>
    );
  }

  const timeToggle = (
    <button type="button" className="dir-btn ghost" onClick={() => setTime(isNight ? 'day' : 'night')} aria-pressed={isNight} data-testid="directions-time" title="Day or night (only on your screen)">
      <span className="dir-btn-short">{isNight ? '☀' : '🌙'}</span><span className="dir-btn-long">{isNight ? '☀ Day' : '🌙 Night'}</span>
    </button>
  );

  // ---------------------------------------------------------------- the walker's HUD (over the 3D view)
  const walkerHud = (
    <>
      <div className="dir-hud-top">
        {goal}
        <Compass bus={localBus} />
        <RoundTimer since={session.data.round_at ?? session.started_at} running={session.phase === 'play'} />
      </div>
      {touch && !viewDown && (
        <TouchControls input={touchInput} active={!paused} riding={hud.ride !== null} onFirstTouch={onFirstTouch} />
      )}
      {!(touch ? touched : engaged) && !paused && !viewDown && (
        touch ? (
          <div className="dir-hint touch" aria-hidden="true" data-testid="directions-hint">
            <strong>Left thumb: walk · Drag: look</strong>
            <span>Push up to walk, left / right to turn · drag elsewhere to look · hold ⏩ to go faster</span>
          </div>
        ) : (
          <div className="dir-hint" aria-hidden="true" data-testid="directions-hint">
            <strong>Click to walk</strong>
            <span>Mouse to look · W A S D or ↑ ↓ to move · ← → to turn · Shift to run · E to ride a bike or ask the way · Esc frees the mouse</span>
          </div>
        )
      )}
      {hud.ride && (
        <div className="dir-ride" data-testid="directions-ride" data-ride={hud.ride} role="status">
          <span aria-hidden="true">{hud.ride === 'bike' ? '🚲' : '🛵'}</span> {hud.ride === 'bike' ? '骑车' : '骑电动车'}
          <b data-testid="directions-speed" data-kmh={hud.kmh}>{hud.kmh} km/h</b>
        </div>
      )}
      {asked && (
        <div className="dir-ask" data-testid="directions-ask" role="status" key={asked.n}>
          <button type="button" className="dir-ask-x" onClick={() => setAsked(null)} aria-label="Close">×</button>
          <p className="dir-ask-q"><span>你</span>{asked.q.zh}</p>
          {showWords && <p className="dir-ask-sub">{asked.q.pinyin}</p>}
          <p className="dir-ask-a"><span>路人</span>{asked.a.zh}</p>
          {showWords && <p className="dir-ask-sub">{asked.a.pinyin}<br />{asked.a.en}</p>}
        </div>
      )}
      {hud.prompt && !paused && (
        <button type="button" className={`dir-use${hud.prompt.kind === 'stairs' ? ' warn' : ''}`} onClick={() => setUseTick((n) => n + 1)} data-testid="directions-use" data-kind={hud.prompt.kind}>
          {touch ? <TouchPromptLabel p={hud.prompt} /> : <><kbd>E</kbd> {promptLabel(hud.prompt)}</>}
        </button>
      )}
      <div className="dir-hud-bottom">
        {!solo && (
          <button type="button" className="dir-btn sos" onClick={ping} disabled={lostCooldown || !can({ type: 'lost' })} data-testid="directions-lost">
            🆘<span className="dir-btn-long"> I’m lost</span>
          </button>
        )}
        <button type="button" className="dir-btn" onClick={() => setResetTick((n) => n + 1)} data-testid="directions-reset" aria-label="Back to start">↺<span className="dir-btn-long"> Back to start</span></button>
        <button type="button" className="dir-btn ghost" onClick={() => setShowWords((v) => !v)} aria-pressed={showWords} data-testid="directions-words">
          <span className="dir-btn-short">拼</span><span className="dir-btn-long">{showWords ? 'Hide pinyin' : '拼 / EN'}</span>
        </button>
        {timeToggle}
      </div>
    </>
  );

  // ---------------------------------------------------------------- solo: practise alone (both at once)
  if (solo) {
    return (
      <div className={`dir dir-solo${touch ? ' touch' : ''}`} data-testid="directions" data-role="solo" data-round={session.round} data-input={inputKind ?? 'none'}>
        <div className="dir-body both">
          <div className="dir-pane view" onFocus={() => setEngaged(true)} onBlur={() => setEngaged(false)}>
            {can3D ? game('walk') : <div className="dir-fallback"><strong>This game needs a touch screen or a mouse</strong><span>The map works here.</span></div>}
            {can3D && walkerHud}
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
      <div className={`dir${touch ? ' touch' : ''}`} data-testid="directions" data-role="walk" data-round={session.round} data-input={inputKind ?? 'none'}>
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
  const showView = can3D && layout !== 'map';
  const showMap = layout !== 'view' || !can3D;
  // The walker by name — never "his": either person may walk (a swap).
  const walkerName = firstName(session.names[session.roles.a]) || 'The walker';
  return (
    <div className={`dir${touch ? ' touch' : ''}`} data-testid="directions" data-role="guide" data-round={session.round} data-input={inputKind ?? 'none'}>
      <div className="dir-guide-bar">
        <div className="dir-goal" data-testid="directions-goal">
          <span className="dir-goal-zh">{place.zh}</span>
          <span className="dir-goal-sub">{place.pinyin} · {place.en}</span>
        </div>
        <RoundTimer since={session.data.round_at ?? session.started_at} running={session.phase === 'play'} />
        {can3D && (
          <span className="dir-switch" role="radiogroup" aria-label="Show">
            {(['map', 'view', 'both'] as Layout[]).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={layout === l} className={layout === l ? 'on' : ''} onClick={() => setLayout(l)} data-testid={`directions-layout-${l}`}>
                {l === 'map' ? '🗺 Map' : l === 'view' ? <>👀 {walkerName}<span className="dir-btn-long">’s view</span></> : 'Both'}
              </button>
            ))}
          </span>
        )}
        {!reveal && can({ type: 'arrive' }) && (
          <button type="button" className="dir-btn" onClick={() => act({ type: 'arrive' })} title={`${walkerName} is there — count it as found`} data-testid="directions-confirm">✓ Found it</button>
        )}
        {!reveal && canSkip && (
          <button type="button" className="dir-btn" onClick={() => act({ type: 'skip' })} data-testid="directions-skip">{session.round + 1 >= total ? 'Skip & finish ▸' : 'Next place ▸'}</button>
        )}
        {showView && timeToggle}
      </div>
      {lostNote && <div className="dir-lost-note" role="alert" data-testid="directions-lost-note">🆘 {session.names[session.roles.a] ?? 'The walker'} is lost — help!</div>}
      {!can3D && <p className="act-muted dir-note">{walkerName}’s view needs a touch screen or a mouse — the map works here.</p>}
      <div className={`dir-body ${showView && showMap ? 'both' : showView ? 'view' : 'map'}`}>
        {showMap && <div className="dir-pane map">{map(poses)}</div>}
        {showView && (
          <div className="dir-pane view watch">
            {game('watch')}
            <span className="dir-watch-label">👀 What {walkerName} sees</span>
          </div>
        )}
      </div>
      {celebration}
    </div>
  );
}

function promptLabel(p: Prompt): string {
  switch (p.kind) {
    case 'ride':
      return p.ride === 'bike' ? '骑车 · Ride the bike' : '骑电动车 · Ride the e-scooter';
    case 'off':
      return '下车 · Get off';
    case 'ask':
      return '问路 · Ask the way';
    case 'stairs':
      return '下车才能走楼梯 · Get off to take the stairs';
  }
}

/** The context action on a touch screen: the Chinese big, the English small under it (a compact button). */
function TouchPromptLabel({ p }: { p: Prompt }) {
  const [zh, en] = promptLabel(p).split(' · ');
  return (
    <span className="dir-use-label">
      <b lang="zh">{zh}</b>
      {en && <small>{en}</small>}
    </span>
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

/** "Minghui" of "Minghui Li" ('' for none). */
function firstName(name: string | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? '';
}
