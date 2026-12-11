/**
 * "Tone check" on this device (shared/pronunciation/toneCheck.ts; docs/STUDY_SESSION.md "Tone check").
 *
 * 1. The setting: the account's mode (`users.tone_check`, NULL = fussy; `/api/auth/me` and `/api/sync/changes` carry
 *    it as `tone_check`, `PUT /api/profile/tone-check` changes it), mirrored to localStorage so study reads it
 *    offline and Settings shows it.
 * 2. The check: a spoken answer's take is sent to `POST /api/pronunciation/assess` the moment the take ends, in
 *    parallel with its transcript. It never blocks study: offline → not checked at once; no answer within
 *    TONE_CHECK_TIMEOUT_MS of the take's end → not checked ("Tones not checked"); any error → not checked.
 *    Results are kept per take (a WeakMap on the Blob), so a card back from the Coach — the same take in memory —
 *    shows the same verdict rather than a fresh ✓.
 */
import {
  DEFAULT_TONE_CHECK,
  TONE_CHECK_TIMEOUT_MS,
  judgeToneCheck,
  toneCheckModeOf,
  toneCheckTonesWire,
  type ToneCheckMode,
  type ToneCheckResult,
  type ToneCheckUnchecked,
} from '@shared/pronunciation/toneCheck';
import type { CharScore } from '@shared/recordings/queue';
import { assessPronunciation, type PronunciationAssessResponse } from '../api/client';

const KEY = 'tone-check-v1';
/** Fired on window when the cached mode changed. */
export const TONE_CHECK_CHANGED = 'tone-check-changed';

export function readToneCheckMode(): ToneCheckMode {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) return toneCheckModeOf(raw);
  } catch { /* storage unavailable */ }
  return DEFAULT_TONE_CHECK;
}

/** Store the server's value: a mode, null (= the default), or a user / sync payload carrying `tone_check`. */
export function writeToneCheckMode(src: ToneCheckMode | null | { tone_check?: string | null } | undefined): void {
  let value: unknown;
  if (src === null || typeof src === 'string') value = src;
  else if (src && typeof src === 'object' && 'tone_check' in src) value = src.tone_check ?? null;
  else return;
  const mode = toneCheckModeOf(value);
  const before = readToneCheckMode();
  try { localStorage.setItem(KEY, mode); } catch { /* storage unavailable */ }
  if (before !== mode && typeof window !== 'undefined') {
    try { window.dispatchEvent(new CustomEvent(TONE_CHECK_CHANGED, { detail: mode })); } catch { /* no window events */ }
  }
}

/** One take's check, as the card shows it. */
export type ToneCheckState =
  | { status: 'checking'; reference: string; mode: ToneCheckMode; startedAt: number }
  | { status: 'done'; reference: string; mode: ToneCheckMode; result: ToneCheckResult; charScores: CharScore[]; ms: number }
  | { status: 'unchecked'; reference: string; mode: ToneCheckMode; reason: ToneCheckUnchecked; ms: number };

export interface ToneCheckDeps {
  assess?: (take: Blob, reference: string, mode: ToneCheckMode, signal: AbortSignal, tones: string) => Promise<PronunciationAssessResponse>;
  isOnline?: () => boolean;
  now?: () => number;
  timeoutMs?: number;
}

const byTake = new WeakMap<Blob, ToneCheckState>();
const listeners = new Set<() => void>();

/** The check of this take against this reference (null = none asked). */
export function toneCheckFor(take: Blob | null | undefined, reference: string): ToneCheckState | null {
  if (!take) return null;
  const s = byTake.get(take);
  return s && s.reference === reference ? s : null;
}

/** Re-render on any check landing. */
export function onToneCheckChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function set(take: Blob, state: ToneCheckState) {
  byTake.set(take, state);
  for (const fn of listeners) {
    try { fn(); } catch { /* a listener's own problem */ }
  }
}

/**
 * Start the check of a take (no-op when the mode is Off or it was already asked for this reference). Resolves to
 * the settled state; never rejects, never takes longer than the timeout.
 */
export function startToneCheck(
  take: Blob,
  reference: string,
  mode: ToneCheckMode = readToneCheckMode(),
  deps: ToneCheckDeps = {},
  /** The syllable he should say per Han character (`toneCheckSyllables`): each one's expected tone (neutral = never a tone flag). */
  syllables: ReadonlyArray<string | null> = []
): Promise<ToneCheckState | null> {
  if (mode === 'off' || !reference.trim()) return Promise.resolve(null);
  const existing = toneCheckFor(take, reference);
  if (existing && existing.status !== 'checking') return Promise.resolve(existing);
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();
  const settle = (s: ToneCheckState) => {
    const current = byTake.get(take);
    if (current && current.status !== 'checking') return current; // settled already
    set(take, s);
    return s;
  };
  const online = deps.isOnline ? deps.isOnline() : typeof navigator === 'undefined' || navigator.onLine;
  if (!online) return Promise.resolve(settle({ status: 'unchecked', reference, mode, reason: 'offline', ms: 0 }));
  set(take, { status: 'checking', reference, mode, startedAt });
  const controller = new AbortController();
  const assess = deps.assess ?? ((t, r, m, s, tones) => assessPronunciation(t, r, m, s, tones));
  return new Promise<ToneCheckState | null>((resolve) => {
    const timer = setTimeout(() => {
      controller.abort();
      resolve(settle({ status: 'unchecked', reference, mode, reason: 'timeout', ms: now() - startedAt }));
    }, deps.timeoutMs ?? TONE_CHECK_TIMEOUT_MS);
    assess(take, reference, mode, controller.signal, toneCheckTonesWire(syllables))
      .then((res) => {
        clearTimeout(timer);
        const ms = now() - startedAt;
        if (!res.checked) {
          const reason: ToneCheckUnchecked = res.reason === 'too_long' || res.reason === 'too_short' ? 'unsupported_audio' : (res.reason as ToneCheckUnchecked);
          resolve(settle({ status: 'unchecked', reference, mode, reason, ms }));
          return;
        }
        // Judged here too, with the same rule: the device's mode is what he sees in Settings.
        const result = judgeToneCheck({ status: res.status, char_scores: res.char_scores }, mode, syllables);
        resolve(settle(result
          ? { status: 'done', reference, mode, result, charScores: res.char_scores, ms }
          : { status: 'unchecked', reference, mode, reason: 'nothing_heard', ms }));
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(settle({ status: 'unchecked', reference, mode, reason: controller.signal.aborted ? 'timeout' : 'failed', ms: now() - startedAt }));
      });
  });
}
