/**
 * 🗣 Shadow (docs/WATCH.md "Shadow", docs/REAL_VOICES.md, docs/PODCASTS.md): say each line straight after
 * the speaker — the loop on a Watch video (YouTube, or the app voice when the video can't play here), a
 * 🎧 My audio recording and a podcast episode:
 *
 *   play the line → it pauses at the line's end → the microphone opens (hands-free) or one tap on the big 🎤 →
 *   he says it → the "You said" row with the differences marked + a score → 🔁 Hear it again · 🎤 Try again ·
 *   ➡ Next line (or straight on after a good take, "Auto-advance").
 *
 * The take is checked by the Coach's "Practise saying it" rule (`practiseSentence`, shared/coach/practise.ts —
 * `checkSpokenAnswer` + the compact "You said" row): no new checker. This file only adds what the loop needs:
 * the score of a take, when a hands-free take stops by itself, what follows a take, the summary and the words.
 * Pure. Lab port: core `shadow/Shadow.kt`, parity-tested (android-lab/parity/fixtures/shadow.ts).
 */
import { answerDiff } from '../cards/answer-diff';
import { practiseSentence, type PractisedSentence } from '../coach/practise';
import type { SpokenResultState } from '../cards/spoken-result';

/** Where the loop runs (analytics `surface`). */
export type ShadowSurface = 'watch' | 'watch_reader' | 'my_audio' | 'podcast';
export const SHADOW_SURFACES: readonly ShadowSurface[] = ['watch', 'watch_reader', 'my_audio', 'podcast'];

/** A take at or above this score is a good take (with an accepted take): Auto-advance goes on after it. */
export const SHADOW_GOOD_SCORE = 85;

const HAN = /\p{Script=Han}/u;

/** The Han characters of a text (what a line's length is counted in). */
export function shadowHanCount(text: string): number {
  let n = 0;
  for (const c of text) if (HAN.test(c)) n++;
  return n;
}

/**
 * The share (0–100) of the line's characters he said right: an accepted take is 100; otherwise the "You said"
 * row's answer diff — every character of the line (a character he left out counts as missed; one he added is
 * not counted), right = the same character or the same sound. 0 when nothing was said.
 */
export function shadowScore(target: string, said: string, accepted: boolean): number {
  if (accepted) return 100;
  if (!said.trim()) return 0;
  const parts = answerDiff(said, target).parts.filter((p) => p.kind !== 'plain' && p.kind !== 'extra');
  if (!parts.length) return 0;
  const right = parts.filter((p) => p.kind === 'ok' || p.kind === 'sound').length;
  return Math.floor((right * 100) / parts.length);
}

/** One checked take of a line: the Coach's practise result + its score. */
export interface ShadowTake {
  said: string;
  practised: PractisedSentence;
  state: SpokenResultState;
  accepted: boolean;
  score: number;
}

/** Check a take of `target` (the line's Chinese) — the Coach's rule, then the score. */
export function shadowTake(transcript: string, target: string): ShadowTake {
  const practised = practiseSentence(transcript, target);
  return {
    said: practised.said,
    practised,
    state: practised.result.state,
    accepted: practised.result.accepted,
    score: shadowScore(target, practised.said, practised.result.accepted),
  };
}

/** A good take: accepted, or most of the characters right. */
export function shadowGood(t: Pick<ShadowTake, 'accepted' | 'score'>): boolean {
  return t.accepted || t.score >= SHADOW_GOOD_SCORE;
}

/** The line under the "You said" row: "✓ 100%" / "≈ 82% of the line right" / "✕ 40% of the line right". */
export function shadowScoreLine(score: number, accepted: boolean): string {
  if (accepted) return '✓ 100% — well said';
  const pct = Math.max(0, Math.min(100, Math.round(score)));
  return `${pct >= 60 ? '≈' : '✕'} ${pct}% of the line right`;
}

/** What one line's results keep while the screen is open: the latest take, the best score, how many tries. */
export interface ShadowLineResult {
  latest: number;
  best: number;
  tries: number;
  good: boolean;
}

export function shadowRecord(prev: ShadowLineResult | null | undefined, take: Pick<ShadowTake, 'accepted' | 'score'>): ShadowLineResult {
  const good = shadowGood(take);
  return {
    latest: take.score,
    best: Math.max(prev?.best ?? 0, take.score),
    tries: (prev?.tries ?? 0) + 1,
    good: (prev?.good ?? false) || good,
  };
}

export interface ShadowSummary {
  /** Lines with at least one take. */
  tried: number;
  /** Average of each tried line's BEST score (0 when none). */
  average: number;
  /** Lines with a good take. */
  good: number;
  /** Takes in all. */
  takes: number;
}

export function shadowSummary(results: Readonly<Record<number, ShadowLineResult>> | ReadonlyMap<number, ShadowLineResult>): ShadowSummary {
  const list = results instanceof Map ? [...results.values()] : Object.values(results as Record<number, ShadowLineResult>);
  const tried = list.length;
  const sum = list.reduce((n, r) => n + r.best, 0);
  return {
    tried,
    average: tried ? Math.round(sum / tried) : 0,
    good: list.filter((r) => r.good).length,
    takes: list.reduce((n, r) => n + r.tries, 0),
  };
}

/** "5 lines · average 84% · 3 well said" (empty → "No lines yet"). */
export function shadowSummaryLine(s: ShadowSummary): string {
  if (!s.tried) return 'No lines tried yet';
  return `${s.tried} line${s.tried === 1 ? '' : 's'} · average ${s.average}% · ${s.good} well said`;
}

// ---- A hands-free take stops by itself

/** A take never runs longer than this. */
export const SHADOW_TAKE_MAX_MS = 25_000;
/** …nor shorter than this cap (a one-word line still gets time to start). */
export const SHADOW_TAKE_MIN_CAP_MS = 5_000;
/** Nothing heard for this long after the microphone opened: the take ends (nothing caught). */
export const SHADOW_NOTHING_MS = 7_000;
/** Heard enough of the line and the live transcript quiet this long: he's done. */
export const SHADOW_DONE_QUIET_MS = 1_200;
/** Heard something and quiet this long, however much: he stopped. */
export const SHADOW_STOP_QUIET_MS = 2_500;

/** The longest a take of a line `lineMs` long may run: twice the line + 3 s, within 5–25 s. */
export function shadowTakeLimitMs(lineMs: number): number {
  const ms = Math.max(0, Number.isFinite(lineMs) ? lineMs : 0);
  return Math.min(SHADOW_TAKE_MAX_MS, Math.max(SHADOW_TAKE_MIN_CAP_MS, Math.round(ms * 2 + 3000)));
}

export interface ShadowStopInput {
  /** Since the microphone opened. */
  elapsedMs: number;
  /** Since the live transcript last changed (= elapsedMs while nothing was heard). */
  quietMs: number;
  /** The live transcript so far (confirmed + provisional). */
  heard: string;
  /** The line's Chinese. */
  target: string;
  /** The line's length in the recording. */
  lineMs: number;
}

/**
 * Should a hands-free take stop now? Yes when it ran its limit; when nothing was heard for 7 s; when most of the
 * line was heard (≥ 60 % of its characters) and the transcript has been quiet 1.2 s; or when anything was heard and
 * it has been quiet 2.5 s. Without a live transcript (the upload path) only the limit stops it — or a tap.
 */
export function shadowShouldStop(s: ShadowStopInput): boolean {
  if (s.elapsedMs >= shadowTakeLimitMs(s.lineMs)) return true;
  const heard = shadowHanCount(s.heard);
  if (heard === 0) return s.elapsedMs >= SHADOW_NOTHING_MS;
  const need = Math.max(1, Math.ceil(shadowHanCount(s.target) * 0.6));
  if (heard >= need && s.quietMs >= SHADOW_DONE_QUIET_MS) return true;
  return s.quietMs >= SHADOW_STOP_QUIET_MS;
}

// ---- After a take

export type ShadowAfter = 'next' | 'stay' | 'done';

/** After a checked take of line `i` of `count`: on to the next line (Auto-advance + a good take), stay, or the end. */
export function shadowAfterTake(i: number, count: number, good: boolean, autoAdvance: boolean): ShadowAfter {
  if (!good || !autoAdvance) return 'stay';
  return i + 1 < count ? 'next' : 'done';
}

/** How long the result shows before Auto-advance plays the next line. */
export const SHADOW_ADVANCE_DELAY_MS = 1_600;
/** After the line's audio stops, before the microphone opens (the player's pause settles; nothing plays into the take). */
export const SHADOW_MIC_DELAY_MS = 350;

/**
 * Listen first: the line's Chinese stays covered until he has had a go (a take, or a take that caught nothing),
 * then it opens; outside listen first it is always shown.
 */
export function shadowTextShown(listenFirst: boolean, attempted: boolean): boolean {
  return !listenFirst || attempted;
}

/**
 * Hands-free by default where the microphone can open without a tap (Android, desktop); on iPhone / iPad the
 * browser wants a tap for the microphone, so the big 🎤 waits for one.
 */
export function shadowHandsFreeDefault(platform: 'ios' | 'android' | 'other'): boolean {
  return platform !== 'ios';
}

/** The loop's phase on screen. */
export type ShadowPhase = 'playing' | 'ready' | 'listening' | 'checking' | 'result' | 'failed' | 'blocked';

/** What the panel says under the line per phase (the result / failure rows carry their own words). */
export function shadowPrompt(phase: ShadowPhase, handsFree: boolean): string {
  switch (phase) {
    case 'playing': return 'Listen…';
    case 'ready': return handsFree ? 'Your turn — say it' : 'Your turn — tap 🎤 and say it';
    case 'listening': return 'Listening… say the line';
    case 'checking': return 'Checking…';
    case 'result': return '';
    case 'failed': return 'Didn’t catch that — try again.';
    case 'blocked': return '';
  }
}

export const SHADOW_COPY = {
  label: 'Shadow',
  chip: '🗣 Shadow',
  hint: 'Say each line after the speaker',
  hearAgain: 'Hear it again',
  tryAgain: 'Try again',
  next: 'Next line',
  say: 'Say it',
  stop: 'Stop',
  done: 'Done',
  handsFree: 'Mic opens by itself',
  autoAdvance: 'Go on after a good take',
  listenFirst: 'Listen first',
  end: 'That’s the last line',
} as const;

/** Analytics `shadow.take { result }`: the row's state, or why there was none. */
export type ShadowTakeOutcome = SpokenResultState | 'failed' | 'empty';

/** Analytics `shadow.take { score }`: the score in tens (0, 10 … 100) — a bucket, never the text. */
export function shadowScoreBucket(score: number): number {
  return Math.max(0, Math.min(100, Math.floor(Math.max(0, score) / 10) * 10));
}
