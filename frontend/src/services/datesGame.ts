/**
 * 📅 Dates by ear on the device (docs/DATES_GAME.md): the per-device settings and bests, the offline pool and the
 * feed that keeps the next clips on the phone so the timer never waits on the network.
 *
 * Audio is the practice TTS (`getTTSWithCache` → `POST /api/practice/tts`, cached on the device by text + voice +
 * speed like every lesson clip) — no endpoint of its own.
 */
import {
  DATES_DEFAULT_DURATION, DATES_DEFAULT_LEVEL, DATES_DURATIONS, DATES_LEVELS, DATES_POOL_SIZE, DATES_PREFETCH_AHEAD,
  DATES_TTS_SPEED, addToPool, dateItem, datesBestKey, isNewBest, nextReadyIndex,
  type DateItem, type DatesLevel, type DatesScore,
} from '@shared/dates';
import { getCachedAudio, isAudioCached } from './audioCache';
import { getTTSWithCache, ttsCacheKey } from './ttsCache';

// ---------------------------------------------------------------- per-device settings + bests

const SETTINGS_KEY = 'dates-game-settings-v1';
const BESTS_KEY = 'dates-game-bests-v1';
const POOL_KEY = (level: DatesLevel) => `dates-game-pool-v1-${level}`;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / full: the game still runs, nothing is remembered */
  }
}

export interface DatesSettings {
  duration: number;
  level: DatesLevel;
}

export function readDatesSettings(): DatesSettings {
  const s = readJson<Partial<DatesSettings>>(SETTINGS_KEY, {});
  return {
    duration: DATES_DURATIONS.includes(s.duration as number) ? (s.duration as number) : DATES_DEFAULT_DURATION,
    level: DATES_LEVELS.includes(s.level as DatesLevel) ? (s.level as DatesLevel) : DATES_DEFAULT_LEVEL,
  };
}

export function writeDatesSettings(s: DatesSettings): void {
  writeJson(SETTINGS_KEY, s);
}

export function readDatesBest(level: DatesLevel, duration: number): DatesScore | null {
  const all = readJson<Record<string, DatesScore>>(BESTS_KEY, {});
  return all[datesBestKey(level, duration)] ?? null;
}

/** Keeps the score when it is a new best for this level + duration; returns whether it was. */
export function recordDatesScore(level: DatesLevel, duration: number, score: DatesScore): boolean {
  const all = readJson<Record<string, DatesScore>>(BESTS_KEY, {});
  const key = datesBestKey(level, duration);
  if (!isNewBest(all[key], score)) return false;
  all[key] = { right: score.right, total: score.total };
  writeJson(BESTS_KEY, all);
  return true;
}

// ---------------------------------------------------------------- clips

export function datesClipKey(item: DateItem): string {
  return ttsCacheKey(item.hanzi, DATES_TTS_SPEED, item.voice);
}

/** The item's clip from the device cache (null when it isn't there). */
export function datesClip(item: DateItem): Promise<Blob | null> {
  return getCachedAudio(datesClipKey(item));
}

/** Fetch + keep the item's clip (the practice TTS); null offline or when the provider is unavailable. */
export function fetchDatesClip(item: DateItem): Promise<Blob | null> {
  return getTTSWithCache(item.hanzi, DATES_TTS_SPEED, item.voice);
}

// ---------------------------------------------------------------- the offline pool

export function readPool(level: DatesLevel): number[] {
  const p = readJson<unknown>(POOL_KEY(level), []);
  return Array.isArray(p) ? p.filter((s): s is number => Number.isInteger(s) && s >= 0) : [];
}

function poolAdd(level: DatesLevel, seed: number): void {
  writeJson(POOL_KEY(level), addToPool(readPool(level), seed));
}

/** The pool's items whose clips are still on the device (the LRU may have dropped some). */
export async function cachedPoolItems(level: DatesLevel): Promise<DateItem[]> {
  const items = readPool(level).map((seed) => dateItem(level, seed));
  const ok = await Promise.all(items.map((it) => isAudioCached(datesClipKey(it)).catch(() => false)));
  return items.filter((_, i) => ok[i]);
}

function randomSeed(): number {
  return Math.floor(Math.random() * 2147483647);
}

function online(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

const toppingUp = new Set<DatesLevel>();

/**
 * After an online round: fetch clips until this level's pool holds DATES_POOL_SIZE items, one at a time, in the
 * background, so the next round works on the train. Stops at the first failure or when the connection goes.
 */
export async function topUpPool(level: DatesLevel): Promise<void> {
  if (toppingUp.has(level)) return;
  toppingUp.add(level);
  try {
    let guard = DATES_POOL_SIZE * 2;
    while (online() && readPool(level).length < DATES_POOL_SIZE && guard-- > 0) {
      const seed = randomSeed();
      const blob = await fetchDatesClip(dateItem(level, seed));
      if (!blob) break;
      poolAdd(level, seed);
    }
  } finally {
    toppingUp.delete(level);
  }
}

function shuffle<T>(xs: T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---------------------------------------------------------------- the feed

/**
 * The items a round plays, with their clips fetched DATES_PREFETCH_AHEAD ahead. `take()` returns the first queued
 * item whose clip is on the device — one still downloading is skipped, never waited for — and, online, falls back
 * to a pool item (already on the device) when no fresh clip has landed yet. Offline it plays only the pool.
 */
export class DatesFeed {
  readonly offline: boolean;
  private queue: DateItem[] = [];
  private ready = new Set<string>();
  private fetching = new Set<string>();
  private seen = new Set<string>();
  private pool: DateItem[];
  private failures = 0;
  private stopped = false;
  private listeners = new Set<() => void>();

  private constructor(readonly level: DatesLevel, pool: DateItem[], offline: boolean) {
    this.pool = shuffle(pool);
    this.offline = offline;
    for (const it of pool) this.ready.add(it.key);
  }

  /** null = offline with nothing on the device ("Needs a connection for new dates"). */
  static async create(level: DatesLevel): Promise<DatesFeed | null> {
    const pool = await cachedPoolItems(level);
    const offline = !online();
    if (offline && pool.length === 0) return null;
    const feed = new DatesFeed(level, pool, offline);
    feed.fill();
    return feed;
  }

  /** Called when a clip lands (the page waiting for one wakes up). */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  /** How many queued items can play right now. */
  get readyCount(): number {
    return this.queue.filter((it) => this.ready.has(it.key)).length + (this.offline ? 0 : this.pool.filter((it) => !this.seen.has(it.hanzi)).length);
  }

  /** Online, nothing ready, nothing downloading and the last fetches failed: the round can't go on. */
  get stalled(): boolean {
    return !this.offline && this.failures >= 3 && this.fetching.size === 0 && this.readyCount === 0;
  }

  private fill(): void {
    if (this.offline) {
      // The pool, shuffled, again and again (repeats only after every pool item played).
      while (this.queue.length < DATES_PREFETCH_AHEAD && this.pool.length > 0) {
        const fresh = this.pool.filter((it) => !this.seen.has(it.hanzi) && !this.queue.some((q) => q.key === it.key));
        if (fresh.length === 0) {
          if (this.queue.length > 0) break;
          this.seen.clear();
          continue;
        }
        this.queue.push(fresh[0]);
      }
      return;
    }
    let guard = 50;
    while (this.queue.length < DATES_PREFETCH_AHEAD + 2 && guard-- > 0) {
      const it = dateItem(this.level, randomSeed());
      if (this.seen.has(it.hanzi) || this.queue.some((q) => q.hanzi === it.hanzi)) continue;
      this.queue.push(it);
    }
    this.pump();
  }

  private pump(): void {
    if (this.stopped || this.offline) return;
    for (const it of this.queue.slice(0, DATES_PREFETCH_AHEAD)) {
      if (this.ready.has(it.key) || this.fetching.has(it.key) || this.fetching.size >= 3) continue;
      this.fetching.add(it.key);
      void fetchDatesClip(it).then((blob) => {
        this.fetching.delete(it.key);
        if (blob) {
          this.failures = 0;
          this.ready.add(it.key);
          poolAdd(this.level, it.seed);
        } else {
          this.failures++;
          this.queue = this.queue.filter((q) => q.key !== it.key);
          if (this.failures < 3) this.fill();
        }
        this.emit();
        this.pump();
      });
    }
  }

  /** The next item to play, or null when none is ready yet (the page waits for `subscribe`). */
  take(): DateItem | null {
    const i = nextReadyIndex(this.queue.map((q) => q.key), (k) => this.ready.has(k));
    let item: DateItem | null = null;
    if (i >= 0) {
      item = this.queue[i];
      this.queue.splice(i, 1);
    } else if (!this.offline) {
      item = this.pool.find((it) => !this.seen.has(it.hanzi)) ?? null;
    }
    if (item) this.seen.add(item.hanzi);
    this.fill();
    return item;
  }

  /** Re-try after a stall (the connection came back). */
  retry(): void {
    this.failures = 0;
    this.fill();
    this.emit();
  }

  stop(): void {
    this.stopped = true;
    this.listeners.clear();
  }
}
