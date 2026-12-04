/**
 * 🧭 Directions: the 3D view — one WebGLRenderer on one canvas, its own render loop, and nothing
 * else. Two modes:
 *
 * - **walk** (the walker): click → pointer lock, mouse to look, WASD / arrows to move (Shift runs),
 *   the shared movement rules (shared/directions/world.ts), the pose reported every frame (the
 *   React shell throttles what goes to the room), arrival at the target reported once per round.
 * - **watch** (the guide's "his view"): the same city from the walker's pose, smoothed.
 *
 * Built so it can't hurt the call: capped pixel ratio and frame rate; the loop stops entirely when
 * paused (tile off stage, tab hidden, scrolled away); any error in a frame stops the loop and is
 * handed to React (the game's error boundary shows Restart / Close); WebGL context loss is reported,
 * not thrown; pointer lock is released on pause / dispose; keys are only read while the game has
 * focus or the pointer, never while you type in the chat; `dispose()` frees every GPU object and
 * the context. It never touches media, the peer connection or the room socket.
 */
import { AmbientLight, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGLRenderer, CylinderGeometry, TorusGeometry } from 'three';
import type { DirectionsPose } from '@shared/call-activities';
import { WALKER, atLandmark, compileCity, moveWalker, spawnPos, tryStep, type CityDef, type CityWorld, type Landmark, type Spawn, type WalkerPos } from '@shared/directions/world';
import { buildCityScene, type CityScene } from './scene';
import type { PoseBus, PoseSample } from '../poseBus';

/** The longest step walk() takes at once (seconds). */
const WALK_STEP_S = 0.05;
/** After the pointer locks, mouse movement is ignored this long (the browser's own jump to the centre). */
const LOCK_SETTLE_MS = 80;

export type GameMode = 'walk' | 'watch';

export interface EngineHooks {
  onPose?: (p: DirectionsPose) => void;
  onArrive?: () => void;
  onLock?: (locked: boolean) => void;
  onError: (err: unknown) => void;
  onContextLost: () => void;
  /** watch mode: where the walker is. */
  poses?: PoseBus;
}

/** Test / diagnostics counters (the E2E checks no engine outlives its tile and no frame runs while paused). */
interface Stats {
  created: number;
  disposed: number;
  live: number;
  frames: number;
}
function stats(): Stats {
  const w = window as unknown as { __directionsStats?: Stats };
  w.__directionsStats ??= { created: 0, disposed: 0, live: 0, frames: 0 };
  return w.__directionsStats;
}

const KEYS: Record<string, string> = {
  KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', KeyD: 'right',
  ArrowLeft: 'turnL', ArrowRight: 'turnR', KeyQ: 'turnL', KeyE: 'turnR', ShiftLeft: 'run', ShiftRight: 'run',
};
const MAX_DPR = 1.25;
const SENSITIVITY = 0.0022;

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
  private marker: Group;
  private markerParts: { geo: (CylinderGeometry | TorusGeometry)[]; mat: MeshBasicMaterial[] };
  private raf = 0;
  private paused = true;
  private disposed = false;
  private lastT = 0;
  private lastRender = 0;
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
  ) {
    this.world = compileCity(city);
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
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
      this.camera = new PerspectiveCamera(70, 1, 0.1, 600);
      this.camera.rotation.order = 'YXZ';
      this.scene.background = new Color('#dbe8f5');
      this.scene.fog = new Fog('#dbe8f5', 70, 240);
      this.scene.add(new HemisphereLight('#f4f8ff', '#8a7f6e', 1.6));
      this.scene.add(new AmbientLight('#ffffff', 0.35));
      const sun = new DirectionalLight('#fff4e0', 1.5);
      sun.position.set(-60, 120, 40);
      this.scene.add(sun);
      this.city = buildCityScene(this.world);
      this.scene.add(this.city.root);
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
    } catch (err) {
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
      this.on(host, 'click', () => this.lock());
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
    this.keys.add(k);
    e.preventDefault();
    e.stopPropagation();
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
      this.teleport(start);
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
    return [this.pos.x, this.pos.y, this.pos.z, this.yaw, this.pitch];
  }

  // ------------------------------------------------------------------ loop

  setPaused(paused: boolean): void {
    if (this.disposed || paused === this.paused) return;
    this.paused = paused;
    if (paused) {
      this.stop();
      this.keys.clear();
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
      if ((window as unknown as { __DIRECTIONS_TEST_CRASH__?: boolean }).__DIRECTIONS_TEST_CRASH__) throw new Error('Directions test crash');
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
      stats().frames++;
    } catch (err) {
      this.fail(err);
    }
  };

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
    this.place();
  }

  /** Walks `dt` in steps of at most WALK_STEP_S, so a long frame never skips through a wall or a target. */
  private walk(dt: number): void {
    let left = dt;
    while (left > 1e-6) {
      const step = Math.min(WALK_STEP_S, left);
      this.walkStep(step);
      left -= step;
    }
    this.eyeY += (this.pos.y - this.eyeY) * Math.min(1, dt * 14);
    this.emit(false);
  }

  private walkStep(dt: number): void {
    const k = this.keys;
    const turn = (k.has('turnL') ? 1 : 0) - (k.has('turnR') ? 1 : 0);
    if (turn) this.yaw += turn * 1.9 * dt;
    const fwd = (k.has('fwd') ? 1 : 0) - (k.has('back') ? 1 : 0);
    const side = (k.has('right') ? 1 : 0) - (k.has('left') ? 1 : 0);
    if (fwd || side) {
      const len = Math.hypot(fwd, side);
      const speed = (k.has('run') ? WALKER.run : WALKER.walk) * dt;
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      const dx = ((fwd * fx + side * rx) / len) * speed;
      const dz = ((fwd * fz + side * rz) / len) * speed;
      this.pos = moveWalker(this.world, this.pos, dx, dz);
    }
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
  }

  private place(): void {
    this.camera.position.set(this.pos.x, this.eyeY + WALKER.eye, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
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
