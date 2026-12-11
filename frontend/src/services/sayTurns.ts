/**
 * Say it back on the web (docs/AUDIO_LESSONS.md "Say it back"; rules in shared/audio-lesson/say.ts):
 * what this device remembers — the hands-free switch and each lesson's turn progress (per file version)
 * — and the sounds of a turn: the "your turn" chime, ding, buzz, 很好 (the device voice, else a bright
 * arpeggio) and the spoken notice when listening can't work. Sounds are Web Audio (no asset, nothing to
 * download — they work offline) and never join the playback bus (docs/AUDIO.md: sound effects are exempt).
 */
import { readSaySaved, saySaved, SAY_BETTER_LEAD, SAY_NOTICE, SAY_PRAISE, type SayPointProgress, type SayVerdict } from '@shared/audio-lesson/say';
import { speakFallback } from './audioCache';
import { getTTSWithCache } from './ttsCache';
import { judgeSayAnswer } from '../api/audioLessons';

const MODE_KEY = 'audio-lesson-handsfree-off-v1';
const progressKey = (lessonId: string) => `audio-lesson-say-v1:${lessonId}`;

/** True when hands-free was turned off on this device (it starts on). */
export function readHandsFreeOff(): boolean {
  try {
    return localStorage.getItem(MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeHandsFreeOff(off: boolean): void {
  try {
    if (off) localStorage.setItem(MODE_KEY, '1');
    else localStorage.removeItem(MODE_KEY);
  } catch {
    /* private mode: the default stays */
  }
}

export function readSayProgress(lessonId: string, audioVersion: string | null, points: number): SayPointProgress[] | null {
  try {
    const raw = localStorage.getItem(progressKey(lessonId));
    return raw ? readSaySaved(JSON.parse(raw), audioVersion, points) : null;
  } catch {
    return null;
  }
}

export function writeSayProgress(lessonId: string, audioVersion: string | null, progress: readonly SayPointProgress[]): void {
  try {
    localStorage.setItem(progressKey(lessonId), JSON.stringify(saySaved(audioVersion, progress)));
  } catch {
    /* full / private: progress lives for this visit only */
  }
}

// ---------- sounds ----------

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx) ctx = new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, gain: number, type: OscillatorType = 'sine', endFreq?: number): void {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + start;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** "Your turn": a short soft blip just before the microphone opens. */
export async function playTurnChime(): Promise<void> {
  tone(1046.5, 0, 0.18, 0.18);
  await wait(260);
}

/** Right: a clear ding. */
export async function playDing(): Promise<void> {
  tone(1568, 0, 0.45, 0.22);
  tone(3136, 0, 0.25, 0.05);
  await wait(450);
}

/** Wrong: a soft low buzz (never harsh). */
export async function playBuzz(): Promise<void> {
  tone(196, 0, 0.32, 0.12, 'triangle', 165);
  await wait(420);
}

/** Done (the device voice couldn't say 很好): a bright rising arpeggio. */
async function playSuccess(): Promise<void> {
  [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone(f, i * 0.09, 0.4, 0.14));
  await wait(700);
}

function speakWithin(text: string, lang: string, ms: number): Promise<boolean> {
  return Promise.race([
    speakFallback(text, { lang }).then(() => true, () => false),
    wait(ms).then(() => false),
  ]);
}

/** 很好 — the target reached (the device's Chinese voice; a chime arpeggio when it has none). */
export async function playPraise(): Promise<void> {
  if (!(await speakWithin(SAY_PRAISE, 'zh-CN', 2500))) await playSuccess();
}

/** Listening can't work: said once (English device voice), best effort. */
export async function speakNotice(): Promise<void> {
  await speakWithin(SAY_NOTICE, 'en-US', 7000);
}

/** respond: "thinking…" — two soft quick blips while the judge decides (so the silence isn't a mystery). */
export async function playThinking(): Promise<void> {
  tone(784, 0, 0.09, 0.08);
  tone(988, 0.14, 0.09, 0.08);
  await wait(260);
}

/** How long the judge may take before the answer is taken as unjudged (an example plays instead). */
export const SAY_JUDGE_TIMEOUT_MS = 9000;

/**
 * respond: ask the server's judge (POST /api/audio-lessons/:id/say/:n/judge). Never throws and never hangs: offline,
 * an error or a timeout → `{ ok: null }` (unjudged).
 */
export async function judgeSay(lessonId: string, index: number, said: string, online: boolean): Promise<SayVerdict> {
  if (!online) return { ok: null };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SAY_JUDGE_TIMEOUT_MS);
  try {
    const r = await judgeSayAnswer(lessonId, index, said, controller.signal);
    if (typeof r.ok !== 'boolean') return { ok: null };
    return { ok: r.ok, reason: r.reason_en, ...(r.better_zh ? { better_zh: r.better_zh, better_pinyin: r.better_pinyin } : {}) };
  } catch {
    return { ok: null };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * The judge's better version, spoken by the practice TTS (cached on the device; after a right answer led by
 * "更自然的说法："). False when it can't be played (offline / TTS failing) — the player plays the model instead.
 */
export async function speakBetter(text: string, afterRight: boolean, signal: () => boolean): Promise<boolean> {
  try {
    const blob = await Promise.race([getTTSWithCache(afterRight ? `${SAY_BETTER_LEAD}${text}` : text), wait(6000).then(() => null)]);
    if (!blob || signal()) return false;
    const url = URL.createObjectURL(blob);
    try {
      const el = new Audio(url);
      await new Promise<void>((resolve) => {
        const limit = window.setTimeout(resolve, 15_000);
        const done = () => { window.clearTimeout(limit); resolve(); };
        el.onended = done;
        el.onerror = done;
        el.play().catch(done);
      });
    } finally {
      URL.revokeObjectURL(url);
    }
    return true;
  } catch {
    return false;
  }
}
