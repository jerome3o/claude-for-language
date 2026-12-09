/**
 * Say it back — hands-free turns in a composed audio lesson (docs/AUDIO_LESSONS.md "Say it back").
 *
 * A `say` block leaves a marked pause in the lesson file (composed.ts → `AudioLessonSayPoint`). In
 * HANDS-FREE mode the player stops there, plays a short "your turn" chime, opens the microphone, checks
 * what he said with the spoken-answer rule (`practiseSentence`: tone-marked pinyin equivalence, homophones
 * by sound, one swallowed 是 / 的 / 了 forgiven, punctuation ignored — the same tolerance as "Say the
 * answer"), dings (right) or buzzes (wrong, then the model again), until `times` right takes or `max_tries`
 * (then the model once more and on — no shame), and carries on. PASSIVE: the pause just plays.
 *
 * Everything here is pure: the players (web `hooks/useHandsFree.ts`, Lab `data/audiolessons/HandsFree.kt`)
 * feed events into `sayReduce` and run the STEPS it returns, in order. Ported to Lab core
 * `AudioLessonSay.kt`, parity-tested (android-lab/parity/fixtures/audio-lesson-say.ts).
 *
 * Extending: a point's `check` says how a take is judged. Only "repeat" exists (say this exact sentence);
 * a new kind adds a case to `judgeTake` — the machine itself does not change.
 */
import { practiseSentence } from '../coach/practise';
import type { AudioLessonSayPoint } from './types';

export type SayMode = 'handsfree' | 'passive';

/**
 * What the player does, in order:
 * - pause: stop the lesson audio (and the music);
 * - cue: the short "your turn" chime;
 * - listen: open the microphone for one take (always the LAST step: its result is the next event);
 * - ding / buzz: right / wrong;
 * - model: play the model sentence from the file again (model_start_ms → model_end_ms);
 * - praise: "很好" — the target reached;
 * - notice: "Listening isn't available — the lesson will just pause at your turns" (once);
 * - resume: carry on from the point's resume_ms.
 */
export type SayStep = 'pause' | 'cue' | 'listen' | 'ding' | 'buzz' | 'model' | 'praise' | 'notice' | 'resume';

export type SayEvent =
  /** Playback reached a point's `at_ms` by playing (not by seeking past it). */
  | { type: 'reach'; point: number }
  /** A take was transcribed. A blank text is silence. */
  | { type: 'heard'; text: string }
  /** The take ended with nothing said (the listen window ran out). */
  | { type: 'silence' }
  /** No transcription now (offline, the microphone failed, both transcription paths failed). */
  | { type: 'unavailable' }
  /** He took over mid-turn (pause, seek, Skip, hands-free off): the turn ends unfinished, nothing else runs. */
  | { type: 'stop' }
  /** Back online / the microphone works again: turns are offered again. */
  | { type: 'available' };

/** How a point ended: right `times` times, ran out of tries, or nothing said twice. */
export type SayOutcome = 'passed' | 'gave_up' | 'skipped';

export interface SayPointProgress {
  /** Right takes / all takes (a silence counts as a take) in the last turn at this point. */
  right: number;
  tries: number;
  /** The very first take at this point, ever: right / wrong / silence (null = never tried). */
  first: 'right' | 'wrong' | 'silence' | null;
  done: boolean;
  outcome: SayOutcome | null;
}

export interface SayTurn {
  point: number;
  right: number;
  tries: number;
  /** Silences in a row (two in a row → move on). */
  silences: number;
}

export interface SayMachine {
  mode: SayMode;
  /** Transcription can't work now: turns become plain pauses (passive), with one notice. */
  unavailable: boolean;
  noticeGiven: boolean;
  turn: SayTurn | null;
  /** One per say point, by index. */
  progress: SayPointProgress[];
}

/** What the last take was (the screen shows it: "你说的 …" ✓ / ✕). */
export interface SayTake {
  point: number;
  /** What was said, tidied like a spoken answer ("" for a silence). */
  said: string;
  ok: boolean;
  /** The spoken result's state (match / sound / contains / close / wrong), or "silence". */
  state: string;
  /** Which take this was at the point (1-based). */
  attempt: number;
}

export interface SayResult {
  machine: SayMachine;
  steps: SayStep[];
  /** Set when an event was a take (heard / silence). */
  take?: SayTake;
  /** Set when the turn ended (the point's final outcome). */
  done?: { point: number; outcome: SayOutcome; tries: number; right_first_time: boolean };
}

/** Silence for the whole listen window this many times in a row → move on. */
export const SAY_MAX_SILENCES = 2;
/** After speech, this long with no new words ends the take. */
export const SAY_QUIET_MS = 1300;
/** A take that is still going after listen_ms gets this much more, then ends anyway. */
export const SAY_OVERTIME_MS = 5000;

export const SAY_PRAISE = '很好';
export const SAY_NOTICE = "Listening isn't available right now — the lesson will just pause at your turns.";
export const SAY_LABEL = 'Hands-free';
export const SAY_TURN_LABEL = 'Your turn';

export function emptyProgress(): SayPointProgress {
  return { right: 0, tries: 0, first: null, done: false, outcome: null };
}

export function newSayMachine(points: number, mode: SayMode, progress?: readonly SayPointProgress[] | null): SayMachine {
  const p = Array.from({ length: Math.max(0, points) }, (_, i) => normalizeProgress(progress?.[i]));
  return { mode, unavailable: false, noticeGiven: false, turn: null, progress: p };
}

function normalizeProgress(raw: unknown): SayPointProgress {
  if (!raw || typeof raw !== 'object') return emptyProgress();
  const r = raw as Record<string, unknown>;
  const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const first = r.first === 'right' || r.first === 'wrong' || r.first === 'silence' ? r.first : null;
  const outcome = r.outcome === 'passed' || r.outcome === 'gave_up' || r.outcome === 'skipped' ? r.outcome : null;
  return { right: int(r.right), tries: int(r.tries), first, done: r.done === true, outcome: r.done === true ? outcome : null };
}

/**
 * Judge one take at a point. "repeat": the take must be the sentence, by the spoken-answer rule
 * (`practiseSentence`, the Coach's "Practise saying it" — tidied, homophones by sound, one swallowed
 * little word forgiven). An unknown check (a plan made by a newer app) is judged as "repeat".
 */
export function judgeTake(point: Pick<AudioLessonSayPoint, 'hanzi' | 'check'>, text: string): { ok: boolean; said: string; state: string } {
  const p = practiseSentence(text, point.hanzi);
  return { ok: p.result.accepted, said: p.said, state: p.result.state };
}

function finish(m: SayMachine, turn: SayTurn, outcome: SayOutcome): { machine: SayMachine; done: NonNullable<SayResult['done']> } {
  const progress = m.progress.slice();
  const prev = progress[turn.point] ?? emptyProgress();
  progress[turn.point] = { right: turn.right, tries: turn.tries, first: prev.first, done: true, outcome };
  return {
    machine: { ...m, turn: null, progress },
    done: { point: turn.point, outcome, tries: turn.tries, right_first_time: prev.first === 'right' },
  };
}

function recordFirst(m: SayMachine, point: number, first: 'right' | 'wrong' | 'silence'): SayMachine {
  const prev = m.progress[point] ?? emptyProgress();
  if (prev.first) return m;
  const progress = m.progress.slice();
  progress[point] = { ...prev, first };
  return { ...m, progress };
}

/** One event in → the machine after it and the steps to run. Unknown / out-of-place events change nothing. */
export function sayReduce(m: SayMachine, points: readonly AudioLessonSayPoint[], e: SayEvent): SayResult {
  switch (e.type) {
    case 'reach': {
      const point = points[e.point];
      if (!point || m.turn || m.mode !== 'handsfree') return { machine: m, steps: [] };
      if (m.progress[e.point]?.done) return { machine: m, steps: [] };
      if (m.unavailable) {
        if (m.noticeGiven) return { machine: m, steps: [] };
        return { machine: { ...m, noticeGiven: true }, steps: ['notice'] };
      }
      return { machine: { ...m, turn: { point: e.point, right: 0, tries: 0, silences: 0 } }, steps: ['pause', 'cue', 'listen'] };
    }
    case 'heard': {
      const t = m.turn;
      const point = t ? points[t.point] : undefined;
      if (!t || !point) return { machine: m, steps: [] };
      if (!e.text.trim()) return sayReduce(m, points, { type: 'silence' });
      const j = judgeTake(point, e.text);
      const turn: SayTurn = { ...t, tries: t.tries + 1, right: t.right + (j.ok ? 1 : 0), silences: 0 };
      const take: SayTake = { point: t.point, said: j.said, ok: j.ok, state: j.state, attempt: turn.tries };
      const base = recordFirst(m, t.point, j.ok ? 'right' : 'wrong');
      if (j.ok && turn.right >= point.times) {
        const f = finish(base, turn, 'passed');
        return { machine: f.machine, steps: ['ding', 'praise', 'resume'], take, done: f.done };
      }
      if (!j.ok && turn.tries >= point.max_tries) {
        const f = finish(base, turn, 'gave_up');
        return { machine: f.machine, steps: ['buzz', 'model', 'resume'], take, done: f.done };
      }
      return { machine: { ...base, turn }, steps: j.ok ? ['ding', 'listen'] : ['buzz', 'model', 'listen'], take };
    }
    case 'silence': {
      const t = m.turn;
      const point = t ? points[t.point] : undefined;
      if (!t || !point) return { machine: m, steps: [] };
      const turn: SayTurn = { ...t, tries: t.tries + 1, silences: t.silences + 1 };
      const take: SayTake = { point: t.point, said: '', ok: false, state: 'silence', attempt: turn.tries };
      const base = recordFirst(m, t.point, 'silence');
      if (turn.silences >= SAY_MAX_SILENCES || turn.tries >= point.max_tries) {
        const f = finish(base, turn, 'skipped');
        return { machine: f.machine, steps: ['model', 'resume'], take, done: f.done };
      }
      // Re-prompt once: the chime again, then listen.
      return { machine: { ...base, turn }, steps: ['cue', 'listen'], take };
    }
    case 'unavailable': {
      const notice = !m.noticeGiven;
      const machine: SayMachine = { ...m, unavailable: true, noticeGiven: true, turn: null };
      if (!m.turn) return { machine, steps: notice ? ['notice'] : [] };
      return { machine, steps: notice ? ['notice', 'resume'] : ['resume'] };
    }
    case 'available':
      return { machine: { ...m, unavailable: false }, steps: [] };
    case 'stop':
      return { machine: { ...m, turn: null }, steps: [] };
    default:
      return { machine: m, steps: [] };
  }
}

/** Hands-free on / off (a turn in progress ends). */
export function setSayMode(m: SayMachine, mode: SayMode): SayMachine {
  return { ...m, mode, turn: mode === 'handsfree' ? m.turn : null };
}

/** "↺ Practise again": every point open again (the first-take record is kept for the summary). */
export function resetSayProgress(m: SayMachine): SayMachine {
  return { ...m, turn: null, progress: m.progress.map((p) => ({ ...emptyProgress(), first: p.first })) };
}

/**
 * Which point playback reached between two positions: the first point whose `at_ms` lies in
 * (prevMs, nowMs] — only when the audio PLAYED there (a jump of more than `maxStepMs` is a seek, which
 * never starts a turn). -1 when none.
 */
export function sayPointReached(points: readonly Pick<AudioLessonSayPoint, 'at_ms' | 'resume_ms'>[], prevMs: number, nowMs: number, maxStepMs = 1500): number {
  if (!(nowMs > prevMs) || nowMs - prevMs > maxStepMs) return -1;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.at_ms > prevMs && p.at_ms <= nowMs && nowMs < p.resume_ms) return i;
  }
  return -1;
}

/**
 * When a take ends: 'match' (what he said so far is already right), 'quiet' (he spoke, then nothing new
 * for SAY_QUIET_MS), 'timeout' (nothing at all in listen_ms, or still going SAY_OVERTIME_MS after it);
 * null = keep listening.
 *
 * `sinceVoiceMs`: how long ago the microphone last heard something voice-loud (each app's own meter and
 * threshold), null = nothing yet. It covers a take with no live words (transcribed by upload after it
 * ends): his voice keeps the take open, quiet after it ends it.
 */
export function sayListenStop(o: { elapsedMs: number; sinceChangeMs: number; text: string; listenMs: number; hanzi: string; sinceVoiceMs?: number | null }): 'match' | 'quiet' | 'timeout' | null {
  const text = o.text.trim();
  if (!text) {
    const voice = o.sinceVoiceMs;
    if (voice === undefined || voice === null) return o.elapsedMs >= o.listenMs ? 'timeout' : null;
    if (o.elapsedMs >= o.listenMs + SAY_OVERTIME_MS) return 'timeout';
    return voice >= SAY_QUIET_MS ? 'quiet' : null;
  }
  if (judgeTake({ hanzi: o.hanzi, check: 'repeat' }, text).ok) return 'match';
  if (o.sinceChangeMs >= SAY_QUIET_MS) return 'quiet';
  if (o.elapsedMs >= o.listenMs + SAY_OVERTIME_MS) return 'timeout';
  return null;
}

export interface SaySummary {
  points: number;
  done: number;
  /** Points whose very first take was right. */
  right_first_time: number;
  passed: number;
  gave_up: number;
  skipped: number;
  /** "12 / 14 right first time". */
  line: string;
}

export function saySummary(progress: readonly SayPointProgress[]): SaySummary {
  const n = progress.length;
  const count = (f: (p: SayPointProgress) => boolean) => progress.filter(f).length;
  const first = count((p) => p.first === 'right');
  return {
    points: n,
    done: count((p) => p.done),
    right_first_time: first,
    passed: count((p) => p.outcome === 'passed'),
    gave_up: count((p) => p.outcome === 'gave_up'),
    skipped: count((p) => p.outcome === 'skipped'),
    line: `${first} / ${n} right first time`,
  };
}

/** The dots under a turn: ● for each right take so far, ○ for the rest (times in all). */
export function sayDots(right: number, times: number): string {
  const r = Math.max(0, Math.min(times, right));
  return '●'.repeat(r) + '○'.repeat(Math.max(0, times - r));
}

/** The progress kept on the device per lesson (and per file version: a rebuilt lesson starts afresh). */
export interface SaySaved {
  v: 1;
  audio_version: string | null;
  progress: SayPointProgress[];
}

export function saySaved(audioVersion: string | null, progress: readonly SayPointProgress[]): SaySaved {
  return { v: 1, audio_version: audioVersion, progress: progress.map((p) => ({ ...p })) };
}

/** The saved progress for this file version, or null (none / another version / unreadable). */
export function readSaySaved(raw: unknown, audioVersion: string | null, points: number): SayPointProgress[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || (r.audio_version ?? null) !== (audioVersion ?? null) || !Array.isArray(r.progress)) return null;
  return Array.from({ length: Math.max(0, points) }, (_, i) => normalizeProgress((r.progress as unknown[])[i]));
}

/**
 * Voice-only homework (docs/HOMEWORK.md §13): an audio lesson sent as homework is done when it was listened to
 * the end, or when every turn is done.
 */
export function sayHomeworkDone(ended: boolean, summary: Pick<SaySummary, 'points' | 'done'>): boolean {
  return ended || (summary.points > 0 && summary.done === summary.points);
}

/** The note the done event carries to the tutor: "🎧 Said back: 12 / 14 right first time · 2 to practise more". */
export function sayHomeworkNote(summary: SaySummary): string {
  if (summary.points === 0) return '🎧 Listened to the end';
  const bits = [`🎧 Said back: ${summary.line}`];
  if (summary.gave_up) bits.push(`${summary.gave_up} to practise more`);
  if (summary.skipped) bits.push(`${summary.skipped} skipped`);
  if (summary.done < summary.points) bits.push(`${summary.points - summary.done} not reached`);
  return bits.join(' · ');
}

/** Hands-free starts ON for a lesson with turns (until he turns it off on this device). */
export function sayModeDefault(points: number, storedOff: boolean): SayMode {
  return points > 0 && !storedOff ? 'handsfree' : 'passive';
}
