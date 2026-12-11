/**
 * 🧭 Directions: the 3D view — one WebGLRenderer on one canvas, its own render loop, and nothing
 * else. Two modes:
 *
 * - **walk** (the walker): click → pointer lock, mouse to look, WASD / arrows to move (Shift runs),
 *   the shared movement rules (shared/directions/world.ts), the pose reported every frame (the
 *   React shell throttles what goes to the room), arrival at the target reported once per round.
 *   E (or F) gets on / off a bike or e-scooter next to him (faster; no stairs) or, next to a
 *   passer-by, asks the way (请问…怎么走？ — a hint as the crow flies, shared/directions/ask.ts).
 * - **watch** (the guide's "his view"): the same city from the walker's pose, smoothed — with his
 *   ride under him when the pose says he's on one.
 *
 * On a phone the on-screen controls (../TouchControls.tsx) write a joystick, look drags and the
 * hold-to-go-faster button into a TouchInput (`hooks.input`); every walking step adds them to the
 * keys, so touch and keyboard drive the SAME movement rules.
 *
 * Around him the city lives (./life.ts: people, cars, buses, scooters — ambience, each screen its
 * own) under a day / dusk / night sky (`setTime`).
 *
 * Built so it can't hurt the call: capped pixel ratio and frame rate; the loop stops entirely when
 * paused (tile off stage, tab hidden, scrolled away); any error in a frame stops the loop and is
 * handed to React (the game's error boundary shows Restart / Close); WebGL context loss is reported,
 * not thrown; pointer lock is released on pause / dispose; keys are only read while the game has
 * focus or the pointer, never while you type in the chat; `dispose()` frees every GPU object and
 * the context. It never touches media, the peer connection or the room socket.
 */
import { AmbientLight, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGLRenderer, CylinderGeometry, TorusGeometry } from 'three';
import { poseRide, type DirectionsPose } from '@shared/call-activities';
import { askAnswer, askQuestion, type Phrase } from '@shared/directions/ask';
import {
  RIDE,
  RIDE_CODE,
  WALKER,
  atLandmark,
  compileCity,
  moveWalker,
  onStairs,
  spawnPos,
  tryStep,
  type CityDef,
  type CityWorld,
  type Landmark,
  type RideKind,
  type Spawn,
  type TimeOfDay,
  type WalkerPos,
} from '@shared/directions/world';
import { buildCityScene, type CityScene } from './scene';
import { buildLife, type Life } from './life';
import { Rides, type Ride } from './rides';
import type { PoseBus, PoseSample } from '../poseBus';
import type { TouchInput } from '../touchInput';

/** The longest step walk() takes at once (seconds). */
const WALK_STEP_S = 0.05;
/** After the pointer locks, mouse movement is ignored this long (the browser's own jump to the centre). */
const LOCK_SETTLE_MS = 80;

export type GameMode = 'walk' | 'watch';

/** What the walker could do with E right now. */
export type Prompt = { kind: 'ride'; ride: RideKind } | { kind: 'off'; ride: RideKind } | { kind: 'ask' } | { kind: 'stairs'; ride: RideKind };

/** The walker's HUD: riding what, how fast, what E would do. */
export interface HudState {
  ride: RideKind | null;
  kmh: number;
  prompt: Prompt | null;
}

export interface EngineHooks {
  onPose?: (p: DirectionsPose) => void;
  onArrive?: () => void;
  onLock?: (locked: boolean) => void;
  /** walk: the HUD changed (≤ 5 a second). */
  onHud?: (h: HudState) => void;
  /** walk: he asked a passer-by the way. */
  onAsk?: (q: Phrase, a: Phrase) => void;
  onError: (err: unknown) => void;
  onContextLost: () => void;
  /** watch mode: where the walker is. */
  poses?: PoseBus;
  /** walk: the on-screen controls (a phone). The keyboard keeps working alongside. */
  input?: TouchInput;
}

/** The light for each time of day: sky / fog colour, hemisphere, ambient, sun. */
const LIGHT: Record<TimeOfDay, { bg: string; fogNear: number; fogFar: number; hemi: [string, string, number]; amb: number; sun: [string, number] }> = {
  day: { bg: '#dbe8f5', fogNear: 80, fogFar: 260, hemi: ['#f4f8ff', '#8a7f6e', 1.6], amb: 0.35, sun: ['#fff4e0', 1.5] },
  dusk: { bg: '#d99a7a', fogNear: 60, fogFar: 230, hemi: ['#f6c9a8', '#4a3f52', 1.05], amb: 0.25, sun: ['#ffb37a', 0.9] },
  night: { bg: '#141b2e', fogNear: 40, fogFar: 200, hemi: ['#5a6a9a', '#1a1a24', 0.55], amb: 0.18, sun: ['#9fb4ff', 0.18] },
};

/** Test / diagnostics counters (the E2E checks no engine outlives its tile and no frame runs while paused). */
interface Stats {
  created: number;
  disposed: number;
  live: number;
  frames: number;
  /** The last running engine: its smoothed time between frames (ms) and its pixel ratio (lowered when slow). */
  frameMs?: number;
  dpr?: number;
  /** The walker's speed now (km/h, smoothed — on foot too; the HUD shows it only on a ride). */
  kmh?: number;
  /** The last city built: what lives in it (people, vehicles, rides), its meshes and triangles. */
  city?: { id: string; people: number; vehicles: number; rides: number; calls: number; triangles: number };
}
function stats(): Stats {
  const w = window as unknown as { __directionsStats?: Stats };
  w.__directionsStats ??= { created: 0, disposed: 0, live: 0, frames: 0 };
  return w.__directionsStats;
}

const KEYS: Record<string, string> = {
  KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', KeyD: 'right',
  ArrowLeft: 'turnL', ArrowRight: 'turnR', ShiftLeft: 'run', ShiftRight: 'run', KeyE: 'use', KeyF: 'use',
};
const MAX_DPR = 1.25;
/** The pixel ratio never goes below this when a slow device lowers it. */
const MIN_DPR = 0.6;
/** Slower than this between frames (ms, smoothed) while walking: render fewer pixels. */
const SLOW_FRAME_MS = 45;
const SENSITIVITY = 0.0022;
/** A look drag on a touch screen: radians per CSS px (a drag across a folded phone ≈ 130°). */
const TOUCH_LOOK = 0.0055;

function typingInto(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable === true;
}

export class DirectionsEngine {
  readonly world: CityWorld;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private city: CityScene;
  private life: Life;
  private rides: Rides;
  private riding: Ride | null = null;
  private hemi: HemisphereLight;
  private amb: AmbientLight;
  private sun: DirectionalLight;
  private time: TimeOfDay;
  private hud: HudState = { ride: null, kmh: 0, prompt: null };
  private hudAt = 0;
  private kmh = 0;
  private blockedByStairs = 0;
  private askedAt = -10;
  private bob = 0;
  private watchRide: RideKind | null = null;
  /** The handlebars in view while riding (hang from the camera). */
  private bars: Record<RideKind, Group> | null = null;
  private marker: Group;
  private markerParts: { geo: (CylinderGeometry | TorusGeometry)[]; mat: MeshBasicMaterial[] };
  private raf = 0;
  private paused = true;
  private disposed = false;
  private lastT = 0;
  private lastRender = 0;
  private dpr = 1;
  private frameMs = 0;
  private dprCheckAt = 0;
  private keys = new Set<string>();
  private pos: WalkerPos = { x: 0, y: 0, z: 0 };
  private eyeY = 0;
  private yaw = 0;
  private pitch = 0;
  private start: Spawn | null = null;
  private target: Landmark | null = null;
  private arrivedKey: string | null = null;
  private roundKey = '';
  private dragging = false;
  /** Pointer lock as announced by pointerlockchange, and until when its first movement is ignored. */
  private lockSeen = false;
  private lockSettleUntil = 0;
  private resize: ResizeObserver | null = null;
  private watchTarget: PoseSample | null = null;
  private unsubPoses: (() => void) | null = null;
  private listeners: [EventTarget, string, EventListener, AddEventListenerOptions | boolean | undefined][] = [];

  /** Its own canvas, made here and removed on dispose (a canvas whose context was given back can't be reused). */
  private readonly canvas: HTMLCanvasElement;

  /** Throws when WebGL can't start (the shell shows the fallback). */
  constructor(
    private readonly host: HTMLElement,
    city: CityDef,
    private readonly mode: GameMode,
    private readonly hooks: EngineHooks,
    time?: TimeOfDay,
  ) {
    this.world = compileCity(city);
    this.time = time ?? city.time ?? 'day';
    const canvas = document.createElement('canvas');
    canvas.className = 'dir-canvas';
    this.canvas = canvas;
    try {
      this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'default', failIfMajorPerformanceCaveat: false });
    } catch (err) {
      throw err instanceof Error ? err : new Error('No WebGL');
    }
    host.appendChild(canvas);
    stats().created++;
    stats().live++;
    try {
      this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      this.renderer.setPixelRatio(this.dpr);
      this.camera = new PerspectiveCamera(70, 1, 0.1, 600);
      this.camera.rotation.order = 'YXZ';
      this.scene.background = new Color('#dbe8f5');
      this.scene.fog = new Fog('#dbe8f5', 70, 240);
      this.hemi = new HemisphereLight('#f4f8ff', '#8a7f6e', 1.6);
      this.amb = new AmbientLight('#ffffff', 0.35);
      this.sun = new DirectionalLight('#fff4e0', 1.5);
      this.sun.position.set(-60, 120, 40);
      this.scene.add(this.hemi, this.amb, this.sun);
      this.city = buildCityScene(this.world, this.time);
      this.scene.add(this.city.root);
      this.life = buildLife(this.world);
      this.scene.add(this.life.root);
      this.rides = new Rides(this.world);
      this.scene.add(this.rides.root);
      this.applyTime();
      let calls = 0;
      let triangles = 0;
      this.scene.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh || !m.geometry) return;
        calls++;
        const pos = m.geometry.getAttribute('position');
        triangles += pos ? pos.count / 3 : 0;
      });
      stats().city = { id: city.id, ...this.life.counts, rides: this.rides.list.length, calls, triangles: Math.round(triangles) };
      // The practice marker over the target (only shown when the walker may see it).
      const ringGeo = new TorusGeometry(2.2, 0.18, 6, 24);
      const beamGeo = new CylinderGeometry(0.25, 0.25, 30, 8, 1, true);
      const ringMat = new MeshBasicMaterial({ color: '#ef4444' });
      const beamMat = new MeshBasicMaterial({ color: '#f87171', transparent: true, opacity: 0.35, depthWrite: false });
      this.markerParts = { geo: [ringGeo, beamGeo], mat: [ringMat, beamMat] };
      const ring = new Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.15;
      const beam = new Mesh(beamGeo, beamMat);
      beam.position.y = 15;
      this.marker = new Group();
      this.marker.add(ring, beam);
      this.marker.visible = false;
      this.scene.add(this.marker);
      this.bars = this.rides.handlebars();
      this.camera.add(this.bars.bike, this.bars.scooter);
      this.scene.add(this.camera);
    } catch (err) {
      try {
        const half = this as unknown as { city?: CityScene; life?: Life; rides?: Rides };
        half.city?.dispose();
        half.life?.dispose();
        half.rides?.dispose();
      } catch {
        /* half built: free what there is */
      }
      this.renderer.dispose();
      canvas.remove();
      stats().live--;
      stats().disposed++;
      throw err;
    }

    this.on(canvas, 'webglcontextlost', (e) => {
      e.preventDefault();
      this.stop();
      this.hooks.onContextLost();
    });
    this.resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.fit()) : null;
    this.resize?.observe(host);
    this.fit();

    if (mode === 'walk') {
      // On a touch screen the controls overlay takes the touches; a tap never asks for pointer lock.
      this.on(host, 'click', () => {
        if (!this.hooks.input) this.lock();
      });
      this.on(document, 'pointerlockchange', () => {
        const locked = document.pointerLockElement === this.canvas;
        // Chrome sends one bogus mousemove as the lock takes hold (the cursor's jump to the centre, e.g.
        // movementX −683): it used to swing the view sideways on every click into the city. Ignore movement
        // until the lock has been announced, and for a moment after.
        this.lockSettleUntil = locked ? performance.now() + LOCK_SETTLE_MS : 0;
        this.lockSeen = locked;
        this.hooks.onLock?.(locked);
      });
      this.on(document, 'pointerlockerror', () => this.hooks.onLock?.(false));
      this.on(document, 'mousemove', (e) => this.look(e as MouseEvent));
      this.on(host, 'mousedown', (e) => {
        if ((e as MouseEvent).button === 0 && document.pointerLockElement !== this.canvas) this.dragging = true;
      });
      this.on(window, 'mouseup', () => (this.dragging = false));
      // Capture phase: a game key never reaches the call's single-key shortcuts (D = Draw, S = screen…).
      this.on(window, 'keydown', (e) => this.key(e as KeyboardEvent, true), { capture: true });
      this.on(window, 'keyup', (e) => this.key(e as KeyboardEvent, false), { capture: true });
      this.on(window, 'blur', () => this.keys.clear());
      this.on(host, 'focusout', () => {
        if (document.pointerLockElement !== this.canvas) this.keys.clear();
      });
    } else if (hooks.poses) {
      this.unsubPoses = hooks.poses.subscribe((s) => (this.watchTarget = s));
      this.watchTarget = hooks.poses.last;
    }
  }

  private on(t: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions | boolean): void {
    const wrapped: EventListener = (e) => {
      try {
        fn(e);
      } catch (err) {
        this.fail(err);
      }
    };
    t.addEventListener(type, wrapped, opts);
    this.listeners.push([t, type, wrapped, opts]);
  }

  private fit(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.paused) this.renderOnce();
  }

  // ------------------------------------------------------------------ controls

  private focused(): boolean {
    return document.pointerLockElement === this.canvas || this.host.contains(document.activeElement);
  }

  private key(e: KeyboardEvent, down: boolean): void {
    const k = KEYS[e.code];
    if (!k) return;
    if (!down) {
      this.keys.delete(k);
      return;
    }
    if (this.paused || typingInto(e.target) || !this.focused() || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (k === 'use') {
      if (!e.repeat) this.use();
      return;
    }
    this.keys.add(k);
  }

  // ------------------------------------------------------------------ E: ride / get off / ask the way

  /** What E does here (also what the HUD offers). */
  private promptHere(): Prompt | null {
    if (this.riding) {
      if (this.blockedByStairs > 0) return { kind: 'stairs', ride: this.riding.def.kind };
      return { kind: 'off', ride: this.riding.def.kind };
    }
    // up on a deck / down in a passage: nothing to ride there, and nobody about
    if (Math.abs(this.pos.y) > 0.05) return null;
    const r = this.rides.nearest(this.pos.x, this.pos.z, null);
    if (r) return { kind: 'ride', ride: r.def.kind };
    if (this.target && this.life.nearestPerson(this.pos.x, this.pos.z, 2.3)) return { kind: 'ask' };
    return null;
  }

  /** E / F, or the HUD's button. */
  use(): void {
    if (this.paused || this.disposed || this.mode !== 'walk') return;
    try {
      if (this.riding) {
        // get off: the ride stays here
        const r = this.riding;
        this.riding = null;
        this.blockedByStairs = 0;
        this.rides.park(r, this.pos.x, this.pos.z, this.yaw, this.pos.y);
      } else {
        const r = Math.abs(this.pos.y) < 0.05 ? this.rides.nearest(this.pos.x, this.pos.z, null) : null;
        if (r) {
          this.riding = r;
          // on it: stand where it is (if that spot is fine to stand on), face where it points
          if (tryStep(this.world, this.pos, r.x, r.z, { ride: true })) this.pos = { x: r.x, y: 0, z: r.z };
          this.yaw = r.yaw;
          this.rides.park(r, this.pos.x, this.pos.z, this.yaw, this.pos.y);
        } else if (this.target) {
          const now = performance.now() / 1000;
          const who = this.life.nearestPerson(this.pos.x, this.pos.z, 2.3);
          if (who && now - this.askedAt > 1.5) {
            this.askedAt = now;
            this.life.attend(who, now);
            this.hooks.onAsk?.(askQuestion(this.target), askAnswer(this.target, this.pos, this.yaw));
          }
        }
      }
      this.emit(true);
      this.pushHud(true);
      this.renderOnce();
    } catch (err) {
      this.fail(err);
    }
  }

  /** Day / dusk / night (the city's own by default; the HUD's ☀ / 🌙 switch). Ambience only. */
  setTime(t: TimeOfDay): void {
    if (this.disposed || t === this.time) return;
    this.time = t;
    this.applyTime();
    this.renderOnce();
  }

  private applyTime(): void {
    const L = LIGHT[this.time];
    (this.scene.background as Color).set(L.bg);
    const fog = this.scene.fog as Fog;
    fog.color.set(L.bg);
    fog.near = L.fogNear;
    fog.far = L.fogFar;
    this.hemi.color.set(L.hemi[0]);
    this.hemi.groundColor.set(L.hemi[1]);
    this.hemi.intensity = L.hemi[2];
    this.amb.intensity = L.amb;
    this.sun.color.set(L.sun[0]);
    this.sun.intensity = L.sun[1];
    this.city.setTime(this.time);
  }

  private pushHud(force = false): void {
    if (this.mode !== 'walk') return;
    const now = performance.now();
    const next: HudState = { ride: this.riding?.def.kind ?? null, kmh: this.riding ? Math.round(this.kmh) : 0, prompt: this.promptHere() };
    const h = this.hud;
    const samePrompt = JSON.stringify(h.prompt) === JSON.stringify(next.prompt);
    if (h.ride === next.ride && h.kmh === next.kmh && samePrompt) return;
    // the speed alone changes at most 5 times a second
    if (!force && now - this.hudAt < 200 && h.ride === next.ride && samePrompt) return;
    this.hud = next;
    this.hudAt = now;
    this.hooks.onHud?.(next);
  }

  private look(e: MouseEvent): void {
    if (this.paused) return;
    const locked = document.pointerLockElement === this.canvas;
    if (!locked && !this.dragging) return;
    if (locked && (!this.lockSeen || performance.now() < this.lockSettleUntil)) return;
    const dx = Number.isFinite(e.movementX) ? Math.max(-300, Math.min(300, e.movementX)) : 0;
    const dy = Number.isFinite(e.movementY) ? Math.max(-300, Math.min(300, e.movementY)) : 0;
    this.yaw -= dx * SENSITIVITY * (locked ? 1 : 1.6);
    this.pitch = Math.max(-1.3, Math.min(1.3, this.pitch - dy * SENSITIVITY * (locked ? 1 : 1.6)));
  }

  /** Ask for pointer lock (a click). Refusal is fine: drag-to-look still works. */
  lock(): void {
    if (this.paused || this.disposed || this.mode !== 'walk') return;
    try {
      this.host.focus({ preventScroll: true });
    } catch {
      /* not focusable: keys need the lock then */
    }
    try {
      const r = (this.canvas.requestPointerLock as unknown as () => Promise<void> | void)?.call(this.canvas);
      if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => this.hooks.onLock?.(false));
    } catch {
      this.hooks.onLock?.(false);
    }
  }

  unlock(): void {
    try {
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    } catch {
      /* already gone */
    }
  }

  // ------------------------------------------------------------------ rounds

  /** A new round (or the first): where to start, what to reach (ids in the city), whether to show the target. */
  setRound(key: string, startId: string | null, targetId: string | null, showTarget: boolean): void {
    const start = this.world.spawns.find((s) => s.id === startId) ?? this.world.spawns[0] ?? null;
    const target = this.world.landmarks.find((l) => l.id === targetId) ?? null;
    const changed = key !== this.roundKey;
    this.roundKey = key;
    this.target = target;
    this.marker.visible = !!target && showTarget;
    if (target) this.marker.position.set(target.x, target.y, target.z);
    this.start = start;
    if (changed) {
      this.arrivedKey = null;
      // a new round: off the bike, every ride back where it was parked
      this.riding = null;
      this.blockedByStairs = 0;
      this.rides.reset();
      this.teleport(start);
      this.pushHud(true);
    }
    this.renderOnce();
  }

  /** Back to the start of this round (the walker's ↺, or a restored position). */
  teleport(start: Spawn | null = this.start, pose?: DirectionsPose | null): void {
    if (pose) {
      const p = { x: pose[0], y: pose[1], z: pose[2] };
      if (tryStep(this.world, p, p.x, p.z)) {
        this.pos = p;
        this.eyeY = p.y;
        this.yaw = pose[3];
        this.pitch = pose[4];
        this.emit(true);
        return;
      }
    }
    if (!start) return;
    this.pos = spawnPos(this.world, start);
    this.eyeY = this.pos.y;
    this.yaw = start.yaw;
    this.pitch = -0.05;
    this.emit(true);
  }

  resetToStart(): void {
    this.teleport(this.start);
    this.renderOnce();
  }

  get pose(): DirectionsPose {
    const p: DirectionsPose = [this.pos.x, this.pos.y, this.pos.z, this.yaw, this.pitch];
    if (this.riding) p.push(RIDE_CODE[this.riding.def.kind]);
    return p;
  }

  /** Diagnostics for tests: what the city holds. */
  get counts(): { people: number; vehicles: number; rides: number } {
    return { ...this.life.counts, rides: this.rides.list.length };
  }

  // ------------------------------------------------------------------ loop

  setPaused(paused: boolean): void {
    if (this.disposed || paused === this.paused) return;
    this.paused = paused;
    if (paused) {
      this.stop();
      this.keys.clear();
      this.hooks.input?.reset();
      this.dragging = false;
      this.unlock();
    } else {
      this.lastT = performance.now();
      this.lastRender = 0;
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame = (t: number): void => {
    this.raf = 0;
    if (this.disposed || this.paused) return;
    this.raf = requestAnimationFrame(this.frame);
    const minGap = this.mode === 'walk' ? 1000 / 60 : 1000 / 30;
    if (t - this.lastRender < minGap - 2) return;
    // Up to 1 s a frame, walked in small steps (walk()): the walking speed is the same at any frame rate — a
    // slow laptop / software WebGL used to crawl (each frame was capped at 0.25 s). Hidden tabs pause anyway.
    const dt = Math.min(1, Math.max(0, (t - this.lastT) / 1000));
    this.lastT = t;
    this.lastRender = t;
    try {
      const w = window as unknown as { __DIRECTIONS_TEST_CRASH__?: boolean; __DIRECTIONS_TEST_POSE__?: DirectionsPose };
      if (w.__DIRECTIONS_TEST_CRASH__) throw new Error('Directions test crash');
      // Tests / screenshots: put the walker somewhere (only where he could stand).
      if (w.__DIRECTIONS_TEST_POSE__ && this.mode === 'walk') {
        const p = w.__DIRECTIONS_TEST_POSE__;
        delete w.__DIRECTIONS_TEST_POSE__;
        this.teleport(null, p);
      }
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
      stats().frames++;
      this.measure(dt * 1000, t);
    } catch (err) {
      this.fail(err);
    }
  };

  /**
   * Frame time (smoothed) → a lower pixel ratio when a phone (or a slow laptop) can't keep up while
   * walking: fewer pixels, the same city. Checked every 2 s, never below MIN_DPR, never raised again.
   */
  private measure(ms: number, t: number): void {
    if (!(ms > 0) || ms > 500) return; // the first frame after a pause, a hidden tab
    this.frameMs = this.frameMs ? this.frameMs * 0.9 + ms * 0.1 : ms;
    const s = stats();
    s.frameMs = Math.round(this.frameMs * 10) / 10;
    s.dpr = this.dpr;
    if (this.mode !== 'walk' || t < this.dprCheckAt) return;
    if (this.dprCheckAt === 0) {
      this.dprCheckAt = t + 3000; // let it settle (shaders compile on the first frames)
      return;
    }
    this.dprCheckAt = t + 2000;
    if (this.frameMs > SLOW_FRAME_MS && this.dpr > MIN_DPR) {
      this.dpr = Math.max(MIN_DPR, Math.round(this.dpr * 0.8 * 100) / 100);
      this.renderer.setPixelRatio(this.dpr);
      s.dpr = this.dpr;
    }
  }

  private renderOnce(): void {
    if (this.disposed) return;
    try {
      this.place();
      this.renderer.render(this.scene, this.camera);
    } catch (err) {
      this.fail(err);
    }
  }

  private fail(err: unknown): void {
    if (this.disposed) return;
    this.stop();
    this.paused = true;
    this.unlock();
    this.hooks.onError(err);
  }

  private update(dt: number): void {
    if (this.mode === 'walk') this.walk(dt);
    else this.follow(dt);
    this.city.update(dt);
    this.life.update(dt, performance.now() / 1000, this.pos);
    this.place();
  }

  /** Walks `dt` in steps of at most WALK_STEP_S, so a long frame never skips through a wall or a target. */
  private walk(dt: number): void {
    const inp = this.hooks.input;
    if (inp) {
      const [lx, ly] = inp.takeLook();
      if (lx || ly) {
        this.yaw -= lx * TOUCH_LOOK;
        this.pitch = Math.max(-1.3, Math.min(1.3, this.pitch - ly * TOUCH_LOOK));
      }
    }
    let left = dt;
    while (left > 1e-6) {
      const step = Math.min(WALK_STEP_S, left);
      this.walkStep(step);
      left -= step;
    }
    this.eyeY += (this.pos.y - this.eyeY) * Math.min(1, dt * 14);
    stats().kmh = Math.round(this.kmh);
    this.emit(false);
    this.pushHud();
  }

  private walkStep(dt: number): void {
    const k = this.keys;
    const ride = this.riding;
    // The keys, plus the joystick on a touch screen: its x turns (steers a ride), its y walks — analogue.
    const inp = this.hooks.input;
    const run = k.has('run') || inp?.boost === true;
    const turn = (k.has('turnL') ? 1 : 0) - (k.has('turnR') ? 1 : 0) - (inp?.stickX ?? 0);
    const fwd = Math.max(-1, Math.min(1, (k.has('fwd') ? 1 : 0) - (k.has('back') ? 1 : 0) + (inp?.stickY ?? 0)));
    const side = (k.has('right') ? 1 : 0) - (k.has('left') ? 1 : 0);
    // On a ride, A / D steer (no stepping sideways on a bike).
    const steer = ride ? turn - side : turn;
    if (steer) this.yaw += steer * (ride ? 1.6 : 1.9) * dt;
    const step = ride ? 0 : side;
    let moved = 0;
    if (fwd || step) {
      const len = Math.hypot(fwd, step);
      // Keys are full speed; a joystick part-way is slower (len < 1).
      const mag = Math.min(1, len);
      const v = ride ? (run ? RIDE[ride.def.kind].fast : RIDE[ride.def.kind].speed) * (fwd < 0 ? 0.35 : 1) : run ? WALKER.run : WALKER.walk;
      const speed = v * dt * mag;
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      const dx = ((fwd * fx + step * rx) / len) * speed;
      const dz = ((fwd * fz + step * rz) / len) * speed;
      const before = this.pos;
      this.pos = moveWalker(this.world, this.pos, dx, dz, ride ? { ride: true } : undefined);
      moved = Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
      if (ride && speed > 0) {
        // stopped short by stairs ahead? say so (get off to take them)
        const lookX = this.pos.x + (dx / speed) * 0.9;
        const lookZ = this.pos.z + (dz / speed) * 0.9;
        if (moved < speed * 0.3 && onStairs(this.world, lookX, lookZ)) this.blockedByStairs = 1.5;
      }
      this.bob += moved * (ride ? 0 : 2.4);
    }
    if (this.blockedByStairs > 0) this.blockedByStairs -= dt;
    const kmh = dt > 0 ? (moved / dt) * 3.6 : 0;
    this.kmh += (kmh - this.kmh) * Math.min(1, dt * 6);
    if (ride) this.rides.park(ride, this.pos.x, this.pos.z, this.yaw, this.pos.y);
    const t = this.target;
    if (t && this.arrivedKey !== this.roundKey && atLandmark(t, this.pos)) {
      this.arrivedKey = this.roundKey;
      this.hooks.onArrive?.();
    }
  }

  private lastEmit: DirectionsPose | null = null;
  private emit(force: boolean): void {
    const p = this.pose;
    const l = this.lastEmit;
    if (!force && l && Math.abs(l[0] - p[0]) < 0.01 && Math.abs(l[1] - p[1]) < 0.01 && Math.abs(l[2] - p[2]) < 0.01 && Math.abs(l[3] - p[3]) < 0.002 && Math.abs(l[4] - p[4]) < 0.002) return;
    this.lastEmit = p;
    this.hooks.onPose?.(p);
  }

  private follow(dt: number): void {
    const s = this.watchTarget;
    if (!s) return;
    const [x, y, z, yaw, pitch] = s.p;
    const far = Math.hypot(x - this.pos.x, z - this.pos.z) > 12 || Math.abs(y - this.pos.y) > 3;
    const a = far ? 1 : 1 - Math.exp(-dt * 10);
    this.pos = { x: this.pos.x + (x - this.pos.x) * a, y: this.pos.y + (y - this.pos.y) * a, z: this.pos.z + (z - this.pos.z) * a };
    let dy = yaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * (far ? 1 : 1 - Math.exp(-dt * 12));
    this.pitch += (pitch - this.pitch) * (far ? 1 : 1 - Math.exp(-dt * 12));
    this.eyeY = this.pos.y;
    this.watchRide = poseRide(s.p);
    this.rides.ghost(this.watchRide, this.pos.x, this.pos.y, this.pos.z, this.yaw);
  }

  private place(): void {
    const ride = this.mode === 'walk' ? this.riding?.def.kind ?? null : this.watchRide;
    const eye = ride ? RIDE[ride].eye : WALKER.eye;
    const bob = ride ? 0 : Math.sin(this.bob) * 0.035;
    this.camera.position.set(this.pos.x, this.eyeY + eye + bob, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    if (this.bars) {
      this.bars.bike.visible = ride === 'bike';
      this.bars.scooter.visible = ride === 'scooter';
    }
    const sky = this.city.root.getObjectByName('sky');
    if (sky) sky.position.copy(this.camera.position);
  }

  // ------------------------------------------------------------------ dispose

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.unlock();
    for (const [t, type, fn, opts] of this.listeners) t.removeEventListener(type, fn, opts);
    this.listeners = [];
    this.resize?.disconnect();
    this.unsubPoses?.();
    this.keys.clear();
    try {
      this.city.dispose();
      this.life.dispose();
      this.rides.dispose();
      for (const g of this.markerParts.geo) g.dispose();
      for (const m of this.markerParts.mat) m.dispose();
      this.scene.clear();
      this.renderer.renderLists.dispose();
      this.renderer.dispose();
      // Give the context back now (browsers keep only a handful): the lost event is no longer listened to.
      this.renderer.forceContextLoss();
    } catch (err) {
      console.warn('[directions] dispose:', err);
    }
    this.canvas.remove();
    stats().live--;
    stats().disposed++;
  }
}
