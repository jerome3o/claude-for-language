/**
 * A moment of a recorded video lesson as a lesson clip (docs/AUDIO_LESSONS.md "Lesson clips"):
 * one person's own microphone piece (WebM / Opus from the web app, Ogg / Opus from the Lab app),
 * cut to [from, to), DECODED (libopus in WebAssembly, opus/decoder.ts) straight to the lesson rate
 * (24 kHz mono — libopus resamples itself), levelled to roughly the TTS voices' loudness, faded in
 * and out, and ENCODED as MPEG-2 Layer III 24 kHz mono (lamejs) — the one format every lesson file
 * is made of (mp3.ts `LESSON_MP3`), so the clip joins the lesson MP3 like any TTS clip and plays in
 * both apps and in the podcast feed. Pure (bytes in, bytes out); a 20 s clip takes well under a
 * second of CPU.
 *
 * Safari's pieces (audio/mp4, AAC) can't be decoded here — `recordingFormat` says so and the plan
 * is refused at the dry run.
 */
import { Mp3Encoder } from '@breezystack/lamejs';
import { createOpusDecoder } from './opus/decoder';
import { checkClipFormat, LESSON_MP3, parseMp3Frames } from './mp3';
import { NotWebmError, parseWebm } from '../real-voices/webm';

/** Bit rate of a lesson clip (MiniMax's lesson clips are 64 kb/s too). */
export const LESSON_CLIP_KBPS = 64;
/** Decoded before `from` and thrown away, so the decoder has settled when the clip starts. */
export const CLIP_WARMUP_MS = 240;
/** Fade in / out at the cut (no click). */
export const CLIP_FADE_MS = 15;
/** The level a clip's speech is brought to: RMS of its voiced 20 ms windows, dBFS (the TTS voices sit about here). */
export const CLIP_TARGET_DBFS = -19;
/** …never amplified more than this (a near-silent clip stays quiet rather than becoming hiss). */
export const CLIP_MAX_GAIN_DB = 24;
/** Peaks above this are softly limited (dBFS). */
export const CLIP_CEILING_DBFS = -1;

export class RecordingClipError extends Error {}

export type RecordingFormat = 'webm' | 'ogg' | 'unsupported';

/** What a piece's mime type / key says it is. */
export function recordingFormat(mime: string | null | undefined, key: string | null | undefined): RecordingFormat {
  const m = (mime ?? '').toLowerCase();
  const k = (key ?? '').toLowerCase();
  if (m.includes('webm') || k.endsWith('.webm')) return 'webm';
  if (m.includes('ogg') || k.endsWith('.ogg') || k.endsWith('.opus')) return 'ogg';
  return 'unsupported';
}

export interface OpusPacket {
  /** Time of the packet's first sample in the recording (ms). */
  ms: number;
  data: Uint8Array;
}

export interface OpusStream {
  channels: 1 | 2;
  packets: OpusPacket[];
}

/** Channels from an OpusHead (byte 9), 1 when absent. */
function opusHeadChannels(head: Uint8Array | null): 1 | 2 {
  return head && head.length > 9 && head[9] === 2 ? 2 : 1;
}

function findOpusHead(b: Uint8Array | null): Uint8Array | null {
  if (!b) return null;
  const sig = [0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64]; // "OpusHead"
  outer: for (let i = 0; i + sig.length <= b.length; i++) {
    for (let k = 0; k < sig.length; k++) if (b[i + k] !== sig[k]) continue outer;
    return b.subarray(i);
  }
  return null;
}

/** The Opus packets of a WebM piece (MediaRecorder: one track, SimpleBlocks without lacing). */
export function webmOpusPackets(bytes: Uint8Array): OpusStream {
  let parsed: ReturnType<typeof parseWebm>;
  try {
    parsed = parseWebm(bytes);
  } catch (err) {
    if (err instanceof NotWebmError) throw new RecordingClipError('The recording is not a WebM file');
    throw err;
  }
  const head = findOpusHead(parsed.tracks);
  if (parsed.tracks && !head) throw new RecordingClipError('The recording is not Opus audio');
  const packets: OpusPacket[] = [];
  for (const blk of parsed.blocks) {
    const d = blk.data;
    // Track number (a vint), int16 timecode, flags; lacing (flags 0x06) is never written by MediaRecorder.
    let len = 1;
    while (len <= 8 && !(d[0] & (0x80 >> (len - 1)))) len++;
    const flags = d[len + 2];
    if (flags === undefined || flags & 0x06) continue;
    const frame = d.subarray(len + 3);
    if (frame.length) packets.push({ ms: blk.ms, data: frame });
  }
  return { channels: opusHeadChannels(head), packets };
}

/** Samples (at 48 kHz) in one Opus packet, from its TOC byte (RFC 6716 §3.1); 0 when unreadable. */
export function opusPacketSamples(p: Uint8Array): number {
  if (p.length < 1) return 0;
  const config = p[0] >> 3;
  let frame: number;
  if (config < 12) frame = [480, 960, 1920, 2880][config & 3]; // SILK 10 / 20 / 40 / 60 ms
  else if (config < 16) frame = [480, 960][config & 1]; // hybrid 10 / 20 ms
  else frame = [120, 240, 480, 960][config & 3]; // CELT 2.5 / 5 / 10 / 20 ms
  const code = p[0] & 3;
  const count = code === 0 ? 1 : code === 1 || code === 2 ? 2 : p.length > 1 ? p[1] & 0x3f : 0;
  return frame * count;
}

/** The Opus packets of an Ogg piece (the Lab app's OggOpus writer, or any Ogg / Opus file), timed from their sample counts. */
export function oggOpusPackets(bytes: Uint8Array): OpusStream {
  const raw: Uint8Array[] = [];
  let at = 0;
  let partial: Uint8Array[] = [];
  while (at + 27 <= bytes.length) {
    if (bytes[at] !== 0x4f || bytes[at + 1] !== 0x67 || bytes[at + 2] !== 0x67 || bytes[at + 3] !== 0x53) {
      if (raw.length === 0 && at === 0) throw new RecordingClipError('The recording is not an Ogg file');
      break; // a truncated tail
    }
    const segments = bytes[at + 26];
    const lacing = bytes.subarray(at + 27, at + 27 + segments);
    let p = at + 27 + segments;
    for (const l of lacing) {
      partial.push(bytes.subarray(p, p + l));
      p += l;
      if (l < 255) {
        const size = partial.reduce((n, c) => n + c.length, 0);
        const packet = new Uint8Array(size);
        let o = 0;
        for (const c of partial) {
          packet.set(c, o);
          o += c.length;
        }
        raw.push(packet);
        partial = [];
      }
    }
    at = p;
  }
  const head = raw[0] && findOpusHead(raw[0])?.byteOffset === raw[0].byteOffset ? raw[0] : null;
  if (!head) throw new RecordingClipError('The recording is not Ogg / Opus audio');
  const preSkip = head.length > 11 ? head[10] | (head[11] << 8) : 0;
  const packets: OpusPacket[] = [];
  let samples = 0;
  // raw[1] is OpusTags.
  for (const data of raw.slice(2)) {
    if (!data.length) continue;
    packets.push({ ms: Math.max(0, (samples - preSkip) / 48), data });
    samples += opusPacketSamples(data);
  }
  return { channels: opusHeadChannels(head), packets };
}

/** The window [fromMs, toMs) decoded to mono at `rate` (the warm-up before it decoded and dropped). */
export function decodeWindow(stream: OpusStream, fromMs: number, toMs: number, rate: 24000 = 24000): Float32Array {
  const picked = stream.packets.filter((p) => p.ms >= fromMs - CLIP_WARMUP_MS && p.ms < toMs);
  if (!picked.some((p) => p.ms >= fromMs - 20)) return new Float32Array(0);
  const decoder = createOpusDecoder(rate, stream.channels);
  const perMs = rate / 1000;
  const out = new Float32Array(Math.ceil((toMs - fromMs) * perMs) + rate);
  let written = 0;
  try {
    for (const p of picked) {
      const pcm = decoder.decode(p.data);
      // Where this packet's samples land in the clip (negative = still warming up).
      let pos = Math.round((p.ms - fromMs) * perMs);
      for (let i = 0; i < pcm.length; i++, pos++) {
        if (pos < 0) continue;
        if (pos >= out.length) break;
        out[pos] = pcm[i];
        if (pos + 1 > written) written = pos + 1;
      }
    }
  } finally {
    decoder.free();
  }
  return out.subarray(0, Math.min(written, Math.round((toMs - fromMs) * perMs)));
}

/** Less audio than this in the window: "no audio at that moment" (the dry run and the render — one rule). */
export const CLIP_MIN_AUDIO_MS = 100;
export const NO_AUDIO_MESSAGE = 'The recording has no audio at that moment';

/**
 * How many ms of [fromMs, toMs) the stream's packets cover, WITHOUT decoding: exactly the length
 * `decodeWindow` returns (each packet decodes to its TOC's sample count at the lesson rate), so the dry run
 * can refuse a clip the render would ("The recording has no audio at that moment") cheaply.
 */
export function windowAudioMs(stream: OpusStream, fromMs: number, toMs: number, rate: 24000 = 24000): number {
  const picked = stream.packets.filter((p) => p.ms >= fromMs - CLIP_WARMUP_MS && p.ms < toMs);
  if (!picked.some((p) => p.ms >= fromMs - 20)) return 0;
  const perMs = rate / 1000;
  const cap = Math.ceil((toMs - fromMs) * perMs) + rate;
  let written = 0;
  for (const p of picked) {
    const n = Math.round((opusPacketSamples(p.data) * rate) / 48000);
    const start = Math.round((p.ms - fromMs) * perMs);
    const end = Math.min(start + n, cap);
    if (end > 0 && end > written) written = end;
  }
  return Math.min(written, Math.round((toMs - fromMs) * perMs)) / perMs;
}

/** The packets of a piece (no decoding), or a RecordingClipError when it can't be read. */
export function recordingPackets(bytes: Uint8Array, format: RecordingFormat): OpusStream {
  if (format === 'unsupported') throw new RecordingClipError("This recording's format can't be cut (only WebM / Ogg Opus)");
  return format === 'webm' ? webmOpusPackets(bytes) : oggOpusPackets(bytes);
}

const dbToGain = (db: number) => Math.pow(10, db / 20);

/** The gain that brings the clip's speech to CLIP_TARGET_DBFS (voiced 20 ms windows only), capped. */
export function speechGain(pcm: Float32Array, rate = 24000): number {
  const win = Math.max(1, Math.round(rate / 50));
  const powers: number[] = [];
  for (let i = 0; i + win <= pcm.length; i += win) {
    let s = 0;
    for (let k = i; k < i + win; k++) s += pcm[k] * pcm[k];
    powers.push(s / win);
  }
  // Voiced: within 30 dB of the loudest window (and above −60 dBFS).
  const loudest = Math.max(0, ...powers);
  if (loudest < 1e-6) return 1;
  const voiced = powers.filter((p) => p >= loudest / 1000);
  const rms = Math.sqrt(voiced.reduce((a, b) => a + b, 0) / Math.max(1, voiced.length));
  const gain = dbToGain(CLIP_TARGET_DBFS) / rms;
  return Math.min(dbToGain(CLIP_MAX_GAIN_DB), Math.max(dbToGain(-24), gain));
}

/** Gain, a soft limit above the ceiling, and short fades at both ends — in place. */
export function levelClip(pcm: Float32Array, rate = 24000): Float32Array {
  const gain = speechGain(pcm, rate);
  const ceiling = dbToGain(CLIP_CEILING_DBFS);
  const fade = Math.min(Math.floor(pcm.length / 2), Math.round((CLIP_FADE_MS * rate) / 1000));
  for (let i = 0; i < pcm.length; i++) {
    let v = pcm[i] * gain;
    const a = Math.abs(v);
    // Soft knee from the ceiling up: never past 1.0.
    if (a > ceiling) v = Math.sign(v) * (ceiling + (1 - ceiling) * Math.tanh((a - ceiling) / (1 - ceiling)));
    if (i < fade) v *= i / fade;
    else if (i >= pcm.length - fade) v *= (pcm.length - 1 - i) / fade;
    pcm[i] = v;
  }
  return pcm;
}

/** Mono float PCM at 24 kHz → an MP3 in the lesson format (MPEG-2 Layer III, 24 kHz, mono). */
export function encodeLessonMp3(pcm: Float32Array): Uint8Array {
  const encoder = new Mp3Encoder(1, LESSON_MP3.sampleRate, LESSON_CLIP_KBPS);
  const ints = new Int16Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) ints[i] = Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767)));
  const parts: Uint8Array[] = [];
  const BLOCK = 576 * 20;
  for (let i = 0; i < ints.length; i += BLOCK) {
    const out = encoder.encodeBuffer(ints.subarray(i, i + BLOCK));
    if (out.length) parts.push(new Uint8Array(out));
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    bytes.set(p, o);
    o += p.length;
  }
  return bytes;
}

export interface CutClip {
  /** The clip as a lesson-format MP3. */
  bytes: Uint8Array;
  /** Its length (ms of audio cut). */
  ms: number;
}

/**
 * [fromMs, toMs) of a recording piece (times in the piece's own clock, 0 = its first sample) as a
 * levelled lesson-format MP3. Throws RecordingClipError when the piece can't be read or holds no
 * audio there.
 */
export function cutRecordingToMp3(bytes: Uint8Array, format: RecordingFormat, fromMs: number, toMs: number): CutClip {
  if (format === 'unsupported') throw new RecordingClipError("This recording's format can't be cut (only WebM / Ogg Opus)");
  if (!(toMs > fromMs)) throw new RecordingClipError('The clip ends before it starts');
  const stream = recordingPackets(bytes, format);
  const pcm = decodeWindow(stream, Math.max(0, fromMs), toMs);
  if (pcm.length < 24 * CLIP_MIN_AUDIO_MS) throw new RecordingClipError(NO_AUDIO_MESSAGE);
  levelClip(pcm);
  const mp3 = encodeLessonMp3(pcm);
  const problem = checkClipFormat(parseMp3Frames(mp3));
  if (problem) throw new RecordingClipError(`The clip could not be encoded: ${problem}`);
  return { bytes: mp3, ms: Math.round(pcm.length / 24) };
}
