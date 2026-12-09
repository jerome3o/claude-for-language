/**
 * 一分钟独白 — the one-minute monologue (docs/SPANISH_APP.md "一分钟独白 one-minute monologue"): a topic a
 * day from everyday life in Spain, she talks for about a minute, and gets back her mistakes with better
 * phrasings (Chinese explanations, each one tap from a speaking card) and a fluency indicator that is computed
 * HERE, deterministically — words per minute, pauses (from the recording's loudness), filler words — never by a
 * model. Her recordings are kept, so she can hear last week against today.
 *
 * The app's copy of the topics is es-app `ui/monologue/MonologueZh.kt` (checked against this file by
 * `MonologueRulesTest`; the day's topic is chosen on the phone with the same rotation). Pure: no I/O.
 */
import { validateEsRolePlaySummary, type EsRolePlaySummary } from './roleplay';

export type EsMonologueLevel = 'A2' | 'B1';

export interface EsMonologueTopic {
  id: string;
  emoji: string;
  /** The prompt, in Chinese (what she reads first). */
  zh: string;
  /** The same prompt in Spanish (what a Spanish friend would ask). */
  es: string;
  level: EsMonologueLevel;
}

export const ES_MONOLOGUE_TOPICS: readonly EsMonologueTopic[] = [
  { id: 'weekend', emoji: '🌞', zh: '说说你上个周末做了什么', es: 'Cuéntame tu fin de semana.', level: 'A2' },
  { id: 'morning', emoji: '☕', zh: '你平时的早上是怎么过的？', es: '¿Cómo es una mañana normal para ti?', level: 'A2' },
  { id: 'barrio', emoji: '🏘️', zh: '介绍一下你住的街区', es: 'Háblame de tu barrio.', level: 'A2' },
  { id: 'plato', emoji: '🥘', zh: '你最喜欢哪道西班牙菜？为什么？', es: '¿Cuál es tu plato español favorito y por qué?', level: 'A2' },
  { id: 'viaje', emoji: '🧳', zh: '讲讲你最近的一次旅行', es: 'Cuéntame tu último viaje.', level: 'A2' },
  { id: 'compra', emoji: '🛒', zh: '你一般在哪儿买菜？都买些什么？', es: '¿Dónde haces la compra y qué sueles comprar?', level: 'A2' },
  { id: 'tramite', emoji: '🗂️', zh: '说说你在西班牙办手续的一次经历', es: 'Cuéntame una vez que tuviste que hacer un trámite en España.', level: 'B1' },
  { id: 'infancia', emoji: '🧒', zh: '你小时候的生活是什么样的？', es: '¿Cómo era tu vida cuando eras pequeña?', level: 'B1' },
  { id: 'medico', emoji: '🩺', zh: '上次去看医生是什么情况？', es: 'Cuéntame la última vez que fuiste al médico.', level: 'A2' },
  { id: 'horarios', emoji: '🕘', zh: '中国和西班牙的吃饭时间有什么不同？', es: '¿Qué diferencias hay entre los horarios de comida en China y en España?', level: 'B1' },
  { id: 'planes', emoji: '📅', zh: '下个周末你打算做什么？', es: '¿Qué planes tienes para el próximo fin de semana?', level: 'A2' },
  { id: 'piso', emoji: '🏠', zh: '介绍一下你住的房子', es: 'Describe tu piso.', level: 'A2' },
  { id: 'transporte', emoji: '🚇', zh: '你平时怎么出门？坐地铁、公交还是走路？', es: '¿Cómo te mueves por la ciudad?', level: 'A2' },
  { id: 'fiesta', emoji: '🎉', zh: '说说你知道的一个西班牙节日', es: 'Háblame de una fiesta española que conoces.', level: 'B1' },
  { id: 'trabajo', emoji: '💼', zh: '说说你的工作或学习', es: 'Háblame de tu trabajo o de tus estudios.', level: 'A2' },
  { id: 'amigo', emoji: '🤝', zh: '介绍一位好朋友', es: 'Describe a un buen amigo o a una buena amiga.', level: 'A2' },
  { id: 'tiempo', emoji: '🌦️', zh: '今天天气怎么样？你最喜欢哪个季节？', es: '¿Qué tiempo hace hoy y qué estación prefieres?', level: 'A2' },
  { id: 'aprender', emoji: '📚', zh: '对你来说，学西语最难的是什么？', es: '¿Qué es lo más difícil de aprender español para ti?', level: 'B1' },
  { id: 'problema', emoji: '🧩', zh: '讲一个你在西班牙遇到问题、后来解决了的经历', es: 'Cuéntame un problema que tuviste en España y cómo lo solucionaste.', level: 'B1' },
  { id: 'ano_nuevo', emoji: '🧧', zh: '给西班牙朋友介绍一下春节怎么过', es: 'Explícale a un amigo español cómo se celebra el Año Nuevo chino.', level: 'B1' },
  { id: 'restaurante', emoji: '🍽️', zh: '推荐一家你喜欢的餐厅', es: 'Recomiéndame un restaurante que te guste.', level: 'A2' },
  { id: 'dia_libre', emoji: '🏖️', zh: '你理想中的休息日是什么样的？', es: '¿Cómo sería tu día libre ideal?', level: 'B1' },
  { id: 'devolver', emoji: '🧾', zh: '你在西班牙退过货吗？经过是怎样的？', es: '¿Alguna vez has devuelto algo en una tienda? Cuéntamelo.', level: 'B1' },
  { id: 'tiempo_libre', emoji: '🎨', zh: '有空的时候你喜欢做什么？', es: '¿Qué te gusta hacer en tu tiempo libre?', level: 'A2' },
  { id: 'movil', emoji: '📱', zh: '你每天用手机做什么？', es: '¿Para qué usas el móvil cada día?', level: 'A2' },
  { id: 'ciudad_natal', emoji: '🏮', zh: '介绍一下你在中国的家乡', es: 'Háblame de tu ciudad natal en China.', level: 'A2' },
  { id: 'ayer', emoji: '🗓️', zh: '说说你昨天做了什么', es: '¿Qué hiciste ayer?', level: 'A2' },
  { id: 'consejos', emoji: '🧭', zh: '给刚来西班牙的人一些建议', es: '¿Qué consejos le darías a alguien que acaba de llegar a España?', level: 'B1' },
];

export function esMonologueTopic(id: unknown): EsMonologueTopic | null {
  return typeof id === 'string' ? ES_MONOLOGUE_TOPICS.find((t) => t.id === id) ?? null : null;
}

/**
 * The day's topic: the topics in turn, one per study day (`day` = 'YYYY-MM-DD', her study day — the rollover
 * hour applies), [skip] = how many times she tapped "换一个". Same rule on the phone (MonologueZh.topicFor).
 */
export function esMonologueTopicFor(day: string, skip = 0): EsMonologueTopic {
  const n = ES_MONOLOGUE_TOPICS.length;
  const i = (((esDayNumber(day) + skip) % n) + n) % n;
  return ES_MONOLOGUE_TOPICS[i];
}

/** 'YYYY-MM-DD' → days since 1970-01-01 (0 when unreadable). */
export function esDayNumber(day: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return 0;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
}

/** The longest take (the recorder closes the microphone after it). "One minute" with room to finish a sentence. */
export const ES_MONOLOGUE_MAX_MS = 75_000;
/** Shorter than this is not a monologue: the app says "多说一点" and sends nothing. */
export const ES_MONOLOGUE_MIN_MS = 5_000;
/** The largest upload: 75 s of 16 kHz 16-bit mono WAV is 2.4 MB. */
export const ES_MONOLOGUE_MAX_BYTES = 4 * 1024 * 1024;
/** The longest transcript kept (characters). */
export const ES_MONOLOGUE_TEXT_MAX = 3000;
/** Corrections in one feedback at most. */
export const ES_MONOLOGUE_MAX_CORRECTIONS = 8;

// ---------------------------------------------------------------- fluency (deterministic)

/** Filler sounds and phrases counted as fillers (never as words). Words that are ALSO real words — pues, bueno, este — are not counted. */
const FILLER_WORD = /^(e+h*|e+m+|eh+m+|m+|h?m+|a+h+|u+h+|u+m+|uh+m+|嗯+|呃+|额+)$/u;
const FILLER_PHRASES = [/\bo sea\b/giu, /那个/gu, /就是/gu];

/** Her text as words: letters / digits runs (accents and ñ kept), lower case. */
export function esWords(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? []);
}

/** How many filler sounds / phrases ("eh", "mmm", "o sea", 嗯, 那个 …) the transcript has. */
export function esFillerCount(text: string): number {
  let n = esWords(text).filter((w) => FILLER_WORD.test(w)).length;
  for (const re of FILLER_PHRASES) n += (text.toLowerCase().match(re) ?? []).length;
  return n;
}

/** Words she said, fillers left out ("o sea" counts as a filler, not as two words). */
export function esSpokenWordCount(text: string): number {
  const cleaned = FILLER_PHRASES.reduce((t, re) => t.replace(re, ' '), text.toLowerCase());
  return esWords(cleaned).filter((w) => !FILLER_WORD.test(w)).length;
}

/** Pauses found in the recording (from its loudness). */
export interface EsPauses {
  /** From the first sound to the last (ms): the time she was talking, pauses included. */
  speech_ms: number;
  /** Silences of at least ES_PAUSE_MIN_MS between her words. */
  count: number;
  longest_ms: number;
  total_ms: number;
}

/** A silence at least this long between words is a pause. */
export const ES_PAUSE_MIN_MS = 700;
/** The loudness frame (ms). */
const FRAME_MS = 50;
/** Below this loudest sample a frame is silent whatever the take (≈ −34 dBFS, the recorder's SILENCE_PEAK). */
const SILENCE_FLOOR = 0.02;
/** …and below this share of her speaking level (the 90th percentile of the frames' peaks). */
const SILENCE_SHARE = 0.12;

/**
 * Pauses of 16-bit mono PCM: 50 ms frames, a frame is silent when its loudest sample is under the floor or 12 %
 * of her speaking level; from the first loud frame to the last, every silent run ≥ 700 ms is a pause. Null when
 * the take is all silence. Pure, deterministic.
 */
export function esPausesFromPcm(samples: Int16Array, sampleRate: number): EsPauses | null {
  const frame = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
  const peaks: number[] = [];
  for (let i = 0; i < samples.length; i += frame) {
    let max = 0;
    const end = Math.min(samples.length, i + frame);
    for (let j = i; j < end; j++) {
      const a = Math.abs(samples[j]);
      if (a > max) max = a;
    }
    peaks.push(max / 32767);
  }
  if (!peaks.length) return null;
  const sorted = [...peaks].sort((a, b) => a - b);
  const level = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
  const threshold = Math.max(SILENCE_FLOOR, level * SILENCE_SHARE);
  const loud = peaks.map((p) => p >= threshold);
  const first = loud.indexOf(true);
  const last = loud.lastIndexOf(true);
  if (first < 0) return null;
  const minFrames = Math.ceil(ES_PAUSE_MIN_MS / FRAME_MS);
  let count = 0;
  let longest = 0;
  let total = 0;
  let run = 0;
  for (let i = first; i <= last; i++) {
    if (!loud[i]) {
      run++;
      continue;
    }
    if (run >= minFrames) {
      count++;
      total += run * FRAME_MS;
      longest = Math.max(longest, run * FRAME_MS);
    }
    run = 0;
  }
  return { speech_ms: (last - first + 1) * FRAME_MS, count, longest_ms: longest, total_ms: total };
}

/**
 * A WAV file's samples (16-bit PCM, the first channel), or null when it is not one we can read. Reads the
 * `fmt ` and `data` chunks wherever they are; a header whose data size is wrong (a take cut short) reads to the end.
 */
export function esPcmFromWav(bytes: Uint8Array): { samples: Int16Array; sampleRate: number } | null {
  if (bytes.length < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let at = 12;
  let sampleRate = 0;
  let channels = 1;
  let bits = 0;
  let format = 0;
  while (at + 8 <= bytes.length) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      format = view.getUint16(body, true);
      channels = Math.max(1, view.getUint16(body + 2, true));
      sampleRate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
    } else if (id === 'data') {
      if (format !== 1 || bits !== 16 || sampleRate < 8_000 || sampleRate > 48_000) return null;
      const end = size > 0 && body + size <= bytes.length ? body + size : bytes.length;
      const n = Math.floor((end - body) / (2 * channels));
      const samples = new Int16Array(n);
      for (let i = 0; i < n; i++) samples[i] = view.getInt16(body + i * 2 * channels, true);
      return { samples, sampleRate };
    }
    at = body + size + (size % 2);
  }
  return null;
}

/** The fluency indicator of one monologue (all computed here; no model). */
export interface EsFluency {
  /** Words she said (fillers left out). */
  words: number;
  /** Words per minute of talking (pauses included); null when the take is too short to say. */
  wpm: number | null;
  fillers: number;
  /** Pauses ≥ ES_PAUSE_MIN_MS; null when the recording couldn't be read. */
  pauses: number | null;
  longest_pause_ms: number | null;
  /** The share of the talking time spent in pauses, 0–1. */
  pause_share: number | null;
  /** The take's length (ms) and the time from her first word to her last (ms). */
  duration_ms: number;
  speech_ms: number;
}

export function esFluency(text: string, durationMs: number, pauses: EsPauses | null): EsFluency {
  const words = esSpokenWordCount(text);
  // A quiet microphone can make most of her speech look silent (a tiny speech_ms, a wild wpm): when the loud part is
  // under 40 % of the take, the take's length is the honest measure.
  const speech = pauses && pauses.speech_ms >= durationMs * 0.4 ? pauses.speech_ms : Math.max(0, durationMs);
  return {
    words,
    wpm: speech >= 3_000 && words > 0 ? Math.round((words * 60_000) / speech) : null,
    fillers: esFillerCount(text),
    pauses: pauses ? pauses.count : null,
    longest_pause_ms: pauses ? pauses.longest_ms : null,
    pause_share: pauses && pauses.speech_ms > 0 ? Math.round((pauses.total_ms / pauses.speech_ms) * 100) / 100 : null,
    duration_ms: Math.max(0, Math.round(durationMs)),
    speech_ms: Math.round(speech),
  };
}

/** A stored fluency back (null when it isn't one). */
export function parseStoredEsFluency(json: string | null | undefined): EsFluency | null {
  try {
    const v = json ? (JSON.parse(json) as Partial<EsFluency>) : null;
    if (!v || typeof v.words !== 'number' || typeof v.duration_ms !== 'number') return null;
    const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    return {
      words: v.words,
      wpm: n(v.wpm),
      fillers: n(v.fillers) ?? 0,
      pauses: n(v.pauses),
      longest_pause_ms: n(v.longest_pause_ms),
      pause_share: n(v.pause_share),
      duration_ms: v.duration_ms,
      speech_ms: n(v.speech_ms) ?? v.duration_ms,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the feedback (Claude)

/** The feedback has the role-play summary's shape: an overall line and corrections, each with its tag. */
export type EsMonologueFeedback = EsRolePlaySummary;

/** A feedback from the model, checked (the same rules as the role-play summary: every `better` is a card text). */
export function validateEsMonologueFeedback(raw: unknown): EsMonologueFeedback {
  const fb = validateEsRolePlaySummary(raw);
  if (fb.corrections.length > ES_MONOLOGUE_MAX_CORRECTIONS) fb.corrections = fb.corrections.slice(0, ES_MONOLOGUE_MAX_CORRECTIONS);
  return fb;
}

export function parseStoredEsMonologueFeedback(json: string | null | undefined): EsMonologueFeedback | null {
  try {
    return validateEsMonologueFeedback(json ? JSON.parse(json) : null);
  } catch {
    return null;
  }
}

/** A recording id: what the phone makes (a UUID); anything else is refused. */
export function isEsMonologueId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v);
}

/** 'YYYY-MM-DD' or null. */
export function esStudyDayOrNull(v: unknown): string | null {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && esDayNumber(v) > 0 ? v : null;
}
