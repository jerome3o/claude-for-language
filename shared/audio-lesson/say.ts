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
 * Checks: a point's `check` says how a take is judged (`judgeTake`):
 * - "repeat": say this exact sentence (the spoken-answer rule);
 * - "any_of": any one of the point's `answers` (the same rule, `practiseAgainstVersions`);
 * - "respond": answer an open question. Decided ON THE DEVICE when it is clear — one of the examples said (right),
 *   no Chinese at all / mostly English (wrong); otherwise the machine asks for a `judge` step: the player asks the
 *   server's judge (POST /api/audio-lessons/:id/say/:n/judge — Jev as a ROUTER, Claude when unsure) and feeds the
 *   verdict back as `judged`. A judge that can't answer (offline, an error, a timeout) → `judged` with ok null:
 *   "unjudged" — accepted without a ding or a buzz, an example played so he still hears a model; never stuck.
 */
import { practiseAgainstVersions } from '../coach/practise';
import { hasHan } from '../coach/actions';
import type { AudioLessonSayPoint } from './types';

export type SayMode = 'handsfree' | 'passive';

/**
 * What the player does, in order:
 * - pause: stop the lesson audio (and the music);
 * - cue: the short "your turn" chime;
 * - listen: open the microphone for one take (always the LAST step: its result is the next event);
 * - judge: respond only — a short "thinking" blip, then ask the server's judge about the take (always the LAST
 *   step: its verdict is the next event, `judged`; offline / a failure → `judged` with ok null);
 * - ding / buzz: right / wrong;
 * - model: play the model sentence from the file again (`sayModelRange`: model_start_ms → model_end_ms; respond:
 *   one of the examples);
 * - better: respond only — say the judge's better version of what he said (`take.better_zh`, the practice TTS;
 *   after a right answer led by "更自然的说法："); when it can't be spoken (offline / TTS failing) the player
 *   plays the model instead;
 * - praise: "很好" — the target reached;
 * - notice: "Listening isn't available — the lesson will just pause at your turns" (once);
 * - resume: carry on from the point's resume_ms.
 */
export type SayStep = 'pause' | 'cue' | 'listen' | 'judge' | 'ding' | 'buzz' | 'model' | 'better' | 'praise' | 'notice' | 'resume';

/** The judge's answer about a respond take (ok null = unjudged: offline, failed, timed out). */
export interface SayVerdict {
  ok: boolean | null;
  /** A short English reason ("Answers the question, past tense with 了."). */
  reason?: string;
  /** A corrected / more natural version of what he said — only when one is worth hearing. */
  better_zh?: string;
  better_pinyin?: string;
}

export type SayEvent =
  /** Playback reached a point's `at_ms` by playing (not by seeking past it). */
  | { type: 'reach'; point: number }
  /** A take was transcribed. A blank text is silence. */
  | { type: 'heard'; text: string }
  /** respond: the judge's verdict about the take waiting for one (ok null = it couldn't judge). */
  | { type: 'judged'; verdict: SayVerdict }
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

/** A take's first-ever result at a point: right / wrong / silence, or unjudged (a respond answer the judge couldn't check). */
export type SayFirst = 'right' | 'wrong' | 'silence' | 'unjudged';

/** The last decided take at a point (kept with the progress: the turn card shows it after a reload). */
export interface SayLastTake {
  said: string;
  ok: boolean;
  state: string;
  reason?: string;
  better_zh?: string;
  better_pinyin?: string;
}

export interface SayPointProgress {
  /** Right takes / all takes (a silence counts as a take) in the last turn at this point. */
  right: number;
  tries: number;
  /** The very first take at this point, ever (null = never tried). */
  first: SayFirst | null;
  done: boolean;
  outcome: SayOutcome | null;
  /** The last decided take here (null = none yet). */
  last: SayLastTake | null;
}

export interface SayTurn {
  point: number;
  right: number;
  tries: number;
  /** Silences in a row (two in a row → move on). */
  silences: number;
  /** respond: the take waiting for the judge (what he said, tidied); null = none. */
  pending: string | null;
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
  /**
   * The spoken result's state (match / sound / contains / close / wrong), or "silence"; respond: "judging" (waiting
   * for the judge), "judged" (the judge's verdict — `ok`), "unjudged" (it couldn't judge: accepted, no ding), "not_chinese",
   * or the spoken state when an example was said.
   */
  state: string;
  /** Which take this was at the point (1-based). */
  attempt: number;
  /** respond: the judge's short reason and better version (when it gave them). */
  reason?: string;
  better_zh?: string;
  better_pinyin?: string;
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
/**
 * After speech, this long with nothing new — no new word AND no voice-loud sound on the meter — ends the take
 * (the shortest gap; a longer sentence gets more, `sayQuietMs`). Jerome (Dec 2026): saying it slowly, he was cut
 * off at 1.3 s — live words arrive in bursts, so a careful speaker's pauses looked like "done".
 */
export const SAY_QUIET_MS = 2200;
/** The longest quiet gap (a long sentence). */
export const SAY_QUIET_MAX_MS = 3000;
/** The quiet gap grows by this much per Han character of the sentence (from 2 s, within the two above). */
export const SAY_QUIET_PER_CHAR_MS = 50;
/** A take that is still going after listen_ms gets at least this much more, then ends anyway (`sayOvertimeMs`). */
export const SAY_OVERTIME_MS = 6000;
/**
 * …or this much per Han character when that is more: 1.6× a slow reading (about 2 characters a second), so a
 * slow full sentence always fits after he starts.
 */
export const SAY_OVERTIME_PER_CHAR_MS = 800;

export const SAY_PRAISE = '很好';
/** Said before the judge's better version after a RIGHT answer ("a more natural way to say it:"). */
export const SAY_BETTER_LEAD = '更自然的说法：';
/** respond: the device's reasons when it decides alone. */
export const SAY_REASON_NOT_CHINESE = 'Answer in Chinese.';
export const SAY_REASON_EXAMPLE = 'That is one of the example answers.';
export const SAY_REASON_UNJUDGED = "Couldn't check this one — here is an example answer.";
export const SAY_NOTICE = "Listening isn't available right now — the lesson will just pause at your turns.";
export const SAY_LABEL = 'Hands-free';
export const SAY_TURN_LABEL = 'Your turn';

export function emptyProgress(): SayPointProgress {
  return { right: 0, tries: 0, first: null, done: false, outcome: null, last: null };
}

export function newSayMachine(points: number, mode: SayMode, progress?: readonly SayPointProgress[] | null): SayMachine {
  const p = Array.from({ length: Math.max(0, points) }, (_, i) => normalizeProgress(progress?.[i]));
  return { mode, unavailable: false, noticeGiven: false, turn: null, progress: p };
}

function normalizeProgress(raw: unknown): SayPointProgress {
  if (!raw || typeof raw !== 'object') return emptyProgress();
  const r = raw as Record<string, unknown>;
  const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const first = r.first === 'right' || r.first === 'wrong' || r.first === 'silence' || r.first === 'unjudged' ? r.first : null;
  const outcome = r.outcome === 'passed' || r.outcome === 'gave_up' || r.outcome === 'skipped' ? r.outcome : null;
  return { right: int(r.right), tries: int(r.tries), first, done: r.done === true, outcome: r.done === true ? outcome : null, last: normalizeLast(r.last) };
}

function normalizeLast(raw: unknown): SayLastTake | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.said !== 'string' || typeof r.ok !== 'boolean' || typeof r.state !== 'string') return null;
  const out: SayLastTake = { said: r.said, ok: r.ok, state: r.state };
  if (typeof r.reason === 'string' && r.reason) out.reason = r.reason;
  if (typeof r.better_zh === 'string' && r.better_zh) out.better_zh = r.better_zh;
  if (typeof r.better_pinyin === 'string' && r.better_pinyin) out.better_pinyin = r.better_pinyin;
  return out;
}

/** The sentences a take is checked against on the device: repeat [hanzi]; any_of its answers; respond its examples. */
export function sayAccepted(point: Pick<AudioLessonSayPoint, 'hanzi' | 'check' | 'answers' | 'examples'>): string[] {
  if (point.check === 'any_of' && point.answers?.length) return point.answers;
  if (point.check === 'respond' && point.examples?.length) return point.examples.map((e) => e.hanzi);
  return [point.hanzi];
}

const HAN_CHAR = /\p{Script=Han}/u;

/** respond: no Chinese at all, or more English words than Chinese characters — "Answer in Chinese". */
export function sayNotChinese(text: string): boolean {
  let han = 0;
  for (const c of text) if (HAN_CHAR.test(c)) han++;
  const latinWords = (text.match(/[A-Za-z]+/g) ?? []).length;
  return han === 0 || latinWords > han;
}

/** How a take was judged: decided (ok), or `ask` — respond only, the server's judge must say. */
export interface SayJudgement {
  ok: boolean;
  said: string;
  state: string;
  reason?: string;
  /** respond: not decided on the device — ask the judge. */
  ask?: boolean;
}

/**
 * Judge one take at a point. "repeat": the take must be the sentence, by the spoken-answer rule
 * (`practiseSentence`, the Coach's "Practise saying it" — tidied, homophones by sound, one swallowed
 * little word forgiven). "any_of": any one of the answers, by the same rule (`practiseAgainstVersions`).
 * "respond": an example said → right; no Chinese / mostly English → wrong ("Answer in Chinese."); else `ask`.
 * An unknown check (a plan made by a newer app) is judged as "repeat".
 */
export function judgeTake(point: Pick<AudioLessonSayPoint, 'hanzi' | 'check' | 'answers' | 'examples'>, text: string): SayJudgement {
  const [target, ...others] = sayAccepted(point);
  const p = practiseAgainstVersions(text, target, others);
  if (point.check !== 'respond') return { ok: p.result.accepted, said: p.said, state: p.result.state };
  if (p.result.accepted) return { ok: true, said: p.said, state: p.result.state, reason: SAY_REASON_EXAMPLE };
  if (sayNotChinese(p.said)) return { ok: false, said: p.said, state: 'not_chinese', reason: SAY_REASON_NOT_CHINESE };
  return { ok: false, said: p.said, state: 'judging', ask: true };
}

function finish(m: SayMachine, turn: SayTurn, outcome: SayOutcome): { machine: SayMachine; done: NonNullable<SayResult['done']> } {
  const progress = m.progress.slice();
  const prev = progress[turn.point] ?? emptyProgress();
  progress[turn.point] = { right: turn.right, tries: turn.tries, first: prev.first, done: true, outcome, last: prev.last };
  return {
    machine: { ...m, turn: null, progress },
    done: { point: turn.point, outcome, tries: turn.tries, right_first_time: prev.first === 'right' },
  };
}

function recordFirst(m: SayMachine, point: number, first: SayFirst): SayMachine {
  const prev = m.progress[point] ?? emptyProgress();
  if (prev.first) return m;
  const progress = m.progress.slice();
  progress[point] = { ...prev, first };
  return { ...m, progress };
}

function recordLast(m: SayMachine, take: SayTake): SayMachine {
  const prev = m.progress[take.point];
  if (!prev) return m;
  const last: SayLastTake = { said: take.said, ok: take.ok, state: take.state };
  if (take.reason) last.reason = take.reason;
  if (take.better_zh) last.better_zh = take.better_zh;
  if (take.better_pinyin) last.better_pinyin = take.better_pinyin;
  const progress = m.progress.slice();
  progress[take.point] = { ...prev, last };
  return { ...m, progress };
}

/**
 * A decided take → the machine and the steps. `t` already counts the take (tries + 1). ok null = unjudged (respond:
 * the judge couldn't say) — accepted, no ding / buzz, the model (an example) played.
 */
function decide(m: SayMachine, point: AudioLessonSayPoint, t: SayTurn, take: SayTake, ok: boolean | null): SayResult {
  const accepted = ok !== false;
  const turn: SayTurn = { ...t, right: t.right + (accepted ? 1 : 0), silences: 0, pending: null };
  const base = recordLast(recordFirst(m, t.point, ok === null ? 'unjudged' : ok ? 'right' : 'wrong'), take);
  const better: SayStep[] = take.better_zh ? ['better'] : [];
  if (accepted && turn.right >= point.times) {
    const f = finish(base, turn, 'passed');
    const steps: SayStep[] = ok === null ? ['model', 'resume'] : ['ding', 'praise', ...better, 'resume'];
    return { machine: f.machine, steps, take, done: f.done };
  }
  if (!accepted && turn.tries >= point.max_tries) {
    const f = finish(base, turn, 'gave_up');
    return { machine: f.machine, steps: ['buzz', better.length ? 'better' : 'model', 'resume'], take, done: f.done };
  }
  const steps: SayStep[] = ok === null ? ['model', 'listen'] : ok ? ['ding', ...better, 'listen'] : ['buzz', better.length ? 'better' : 'model', 'listen'];
  return { machine: { ...base, turn }, steps, take };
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
      return { machine: { ...m, turn: { point: e.point, right: 0, tries: 0, silences: 0, pending: null } }, steps: ['pause', 'cue', 'listen'] };
    }
    case 'heard': {
      const t = m.turn;
      const point = t ? points[t.point] : undefined;
      if (!t || !point || t.pending !== null) return { machine: m, steps: [] };
      if (!e.text.trim()) return sayReduce(m, points, { type: 'silence' });
      const j = judgeTake(point, e.text);
      const counted: SayTurn = { ...t, tries: t.tries + 1, silences: 0 };
      if (j.ask) {
        // respond, not clear on the device: the judge decides (the next event is `judged`).
        const take: SayTake = { point: t.point, said: j.said, ok: false, state: 'judging', attempt: counted.tries };
        return { machine: { ...m, turn: { ...counted, pending: j.said } }, steps: ['judge'], take };
      }
      const take: SayTake = { point: t.point, said: j.said, ok: j.ok, state: j.state, attempt: counted.tries, ...(j.reason ? { reason: j.reason } : {}) };
      return decide(m, point, counted, take, j.ok);
    }
    case 'judged': {
      const t = m.turn;
      const point = t ? points[t.point] : undefined;
      if (!t || !point || t.pending === null) return { machine: m, steps: [] };
      const v = e.verdict;
      const ok = v.ok === true ? true : v.ok === false ? false : null;
      const take: SayTake = { point: t.point, said: t.pending, ok: ok !== false, state: ok === null ? 'unjudged' : 'judged', attempt: t.tries };
      const reason = ok === null ? SAY_REASON_UNJUDGED : (v.reason ?? '').trim();
      if (reason) take.reason = reason;
      const better = ok === null ? '' : (v.better_zh ?? '').trim();
      if (better) {
        take.better_zh = better;
        const py = (v.better_pinyin ?? '').trim();
        if (py) take.better_pinyin = py;
      }
      return decide(m, point, { ...t, pending: null }, take, ok);
    }
    case 'silence': {
      const t = m.turn;
      const point = t ? points[t.point] : undefined;
      if (!t || !point || t.pending !== null) return { machine: m, steps: [] };
      const turn: SayTurn = { ...t, tries: t.tries + 1, silences: t.silences + 1 };
      const take: SayTake = { point: t.point, said: '', ok: false, state: 'silence', attempt: turn.tries };
      const base = recordLast(recordFirst(m, t.point, 'silence'), take);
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
 * The stretch of the file the `model` step plays: the model sentence — respond: one of the examples, a different one
 * each take (`attempt` 1-based), the first when the file has no example ranges.
 */
export function sayModelRange(point: Pick<AudioLessonSayPoint, 'model_start_ms' | 'model_end_ms' | 'example_ranges'>, attempt: number): { start_ms: number; end_ms: number } {
  const ranges = point.example_ranges ?? [];
  if (ranges.length) return ranges[Math.max(0, attempt - 1) % ranges.length];
  return { start_ms: point.model_start_ms, end_ms: point.model_end_ms };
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

/** How many Han characters the sentence has (what the take's timing scales with). */
function hanCount(hanzi: string): number {
  let n = 0;
  for (const c of hanzi) if (hasHan(c)) n++;
  return n;
}

/** The quiet gap that ends a take of this sentence: 2 s + 50 ms a character, within 2.2–3 s. `chars` overrides the count. */
export function sayQuietMs(hanzi: string, chars?: number): number {
  return Math.min(SAY_QUIET_MAX_MS, Math.max(SAY_QUIET_MS, 2000 + SAY_QUIET_PER_CHAR_MS * (chars ?? hanCount(hanzi))));
}

/** How long a take may run past listen_ms: 6 s, or 800 ms a character for a long sentence. `chars` overrides the count. */
export function sayOvertimeMs(hanzi: string, chars?: number): number {
  return Math.max(SAY_OVERTIME_MS, SAY_OVERTIME_PER_CHAR_MS * (chars ?? hanCount(hanzi)));
}

/**
 * An open answer has no expected length: a respond take is timed as if it were at least this long — the longest
 * quiet gap (3 s: he may stop to think mid-answer) and 16 s past listen_ms.
 */
export const SAY_RESPOND_MIN_CHARS = 20;

/**
 * How many characters a point's take is timed for (`sayQuietMs` / `sayOvertimeMs`): repeat — its sentence; any_of — the
 * longest accepted sentence; respond — the longest example, at least `SAY_RESPOND_MIN_CHARS`.
 */
export function sayTakeChars(point: Pick<AudioLessonSayPoint, 'hanzi' | 'check' | 'answers' | 'examples'>): number {
  const longest = Math.max(0, ...sayAccepted(point).map(hanCount));
  return point.check === 'respond' ? Math.max(SAY_RESPOND_MIN_CHARS, longest) : longest;
}

/**
 * When a take ends: 'match' (what he said so far is already right), 'quiet' (he spoke, then nothing new for
 * `sayQuietMs` — no new word and no voice on the meter), 'timeout' (nothing at all in listen_ms, or still going
 * `sayOvertimeMs` after it); null = keep listening.
 *
 * `sinceVoiceMs`: how long ago the microphone last heard something voice-loud (each app's own meter and
 * threshold), null = nothing yet. His voice keeps a take open — with live words too: a slow speaker is still
 * saying a word before it is transcribed. With no live words (transcribed by upload after it ends) it is the
 * only sign of speech.
 *
 * The early 'match' needs the whole sentence: a take accepted only because ONE little word is missing
 * ('dropped' — 了 / 的 / 是 …) waits for quiet, as he may be about to say it (…吃饭 → 了).
 */
export function sayListenStop(o: {
  elapsedMs: number; sinceChangeMs: number; text: string; listenMs: number; hanzi: string; sinceVoiceMs?: number | null;
  /** any_of / respond: every accepted sentence (`sayAccepted`) — any one ends the take early. */
  answers?: readonly string[];
  /** The length the take is timed for (`sayTakeChars`); default the sentence's. */
  chars?: number;
}): 'match' | 'quiet' | 'timeout' | null {
  const text = o.text.trim();
  const quiet = sayQuietMs(o.hanzi, o.chars);
  const cap = o.listenMs + sayOvertimeMs(o.hanzi, o.chars);
  const voice = o.sinceVoiceMs ?? null;
  if (!text) {
    if (voice === null) return o.elapsedMs >= o.listenMs ? 'timeout' : null;
    if (o.elapsedMs >= cap) return 'timeout';
    return voice >= quiet ? 'quiet' : null;
  }
  // Already right: the sentence (or, any_of / respond, any accepted sentence — `answers`, from `sayAccepted`).
  const answers = o.answers?.length ? o.answers : [o.hanzi];
  const p = practiseAgainstVersions(text, answers[0], answers.slice(1));
  if (p.result.accepted && p.verdict !== 'dropped') return 'match';
  if (o.sinceChangeMs >= quiet && (voice === null || voice >= quiet)) return 'quiet';
  if (o.elapsedMs >= cap) return 'timeout';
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
  /** respond points whose first answer the judge couldn't check (offline). */
  unjudged: number;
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
    unjudged: count((p) => p.first === 'unjudged'),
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

/**
 * The badge on a lesson with turns — in the lessons list and the player's header — so he can tell at a glance
 * which listens will ask him to speak: "🎤 Interactive · 16 turns". "" for a plain listen (0 / none).
 */
export function sayBadgeLabel(turns: number | null | undefined): string {
  const n = typeof turns === 'number' && Number.isFinite(turns) ? Math.floor(turns) : 0;
  if (n <= 0) return '';
  return `🎤 Interactive · ${n} ${n === 1 ? 'turn' : 'turns'}`;
}

/** Hands-free starts ON for a lesson with turns (until he turns it off on this device). */
export function sayModeDefault(points: number, storedOff: boolean): SayMode {
  return points > 0 && !storedOff ? 'handsfree' : 'passive';
}
