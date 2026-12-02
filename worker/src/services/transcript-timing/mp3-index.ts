/**
 * An MP3 file's exact time ↔ byte map, read by walking every frame header (docs/PODCASTS.md
 * "Checking the timing"). Worker-safe and streaming: the R2 copy of a podcast episode (up to
 * 200 MB) is read once, chunk by chunk, keeping only each frame's byte offset.
 *
 * Used to (1) cut a segment's audio out of the episode by time — whole frames, from the frame
 * that holds `start_ms` to the one that holds `end_ms`, no padding — and (2) say how far a player
 * that does NOT walk the frames would land when it seeks: Android's MediaPlayer seeks a VBR MP3
 * with no Xing table as if it were constant bitrate (the first frame's), or by the Xing table's 100
 * coarse points when there is one, then reports the time it was asked for while it plays from
 * wherever that byte is. `seekErrorMs` is that error at a moment of the episode.
 *
 * Time 0 = the first audio frame (a Xing / Info / VBRI tag frame isn't audio). Decoders also drop
 * the encoder delay a LAME tag declares (≈ 25 ms) — too small to matter here.
 */
import { readFrameHeader, samplesPerFrame, type Mp3FrameHeader } from '../audio-lessons/mp3';

export interface XingInfo {
  tag: 'Xing' | 'Info';
  frames: number | null;
  bytes: number | null;
  /** The 100-entry seek table (each 0..255 = a fraction of `bytes`), null when absent. */
  toc: number[] | null;
}

export interface Mp3Index {
  /** Byte offset of every AUDIO frame (frame k starts at offsets[k]). */
  offsets: number[];
  /** Byte where the last audio frame ends. */
  audioEnd: number;
  /** Byte of the first frame (the tag frame when there is one): where a player's seek arithmetic starts. */
  firstFrameAt: number;
  /** Bitrate of that first frame (what a constant-bitrate seek uses). */
  firstFrameKbps: number;
  frameMs: number;
  sampleRate: number;
  version: number;
  /** Frames per bitrate (kbps → count), audio frames only. */
  bitrates: Record<string, number>;
  xing: XingInfo | null;
  vbri: boolean;
  id3Bytes: number;
  totalBytes: number;
  /** Bytes that were neither a tag nor a frame. */
  junkBytes: number;
}

export class NotMp3Error extends Error {}

function sideInfoEnd(h: Mp3FrameHeader): number {
  const mono = h.channelMode === 3;
  const side = h.version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17;
  return 4 + (h.hasCrc ? 2 : 0) + side;
}

function tagAt(b: Uint8Array, o: number): string {
  return o + 4 <= b.length ? String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]) : '';
}

function u32(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function readXing(frame: Uint8Array, at: number, tag: 'Xing' | 'Info'): XingInfo {
  let o = at + 8;
  const flags = u32(frame, at + 4);
  let frames: number | null = null;
  let bytes: number | null = null;
  let toc: number[] | null = null;
  if (flags & 1 && o + 4 <= frame.length) {
    frames = u32(frame, o);
    o += 4;
  }
  if (flags & 2 && o + 4 <= frame.length) {
    bytes = u32(frame, o);
    o += 4;
  }
  if (flags & 4 && o + 100 <= frame.length) toc = [...frame.subarray(o, o + 100)];
  return { tag, frames, bytes, toc };
}

const MAX_FRAME = 2881 + 4;

/**
 * Walk an MP3 from a stream of chunks (R2's body, or any byte chunks in tests). Throws
 * NotMp3Error when no MP3 frames are found.
 */
export async function indexMp3(chunks: AsyncIterable<Uint8Array> | ReadableStream<Uint8Array>): Promise<Mp3Index> {
  const iter: AsyncIterator<Uint8Array> =
    'getReader' in chunks
      ? (() => {
          const reader = (chunks as ReadableStream<Uint8Array>).getReader();
          return { next: () => reader.read() as Promise<IteratorResult<Uint8Array>> };
        })()
      : (chunks as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]();

  let buf = new Uint8Array(0);
  let base = 0; // absolute offset of buf[0]
  let done = false;
  const fill = async (need: number): Promise<void> => {
    // Make sure buf holds at least `need` bytes from its start (or the stream ended).
    while (!done && buf.length < need) {
      const r = await iter.next();
      if (r.done || !r.value) {
        done = true;
        break;
      }
      const next = new Uint8Array(buf.length + r.value.byteLength);
      next.set(buf);
      next.set(r.value, buf.length);
      buf = next;
    }
  };
  const drop = (n: number) => {
    // Forget the first n bytes of buf.
    buf = buf.subarray(Math.min(n, buf.length));
    base += n;
  };

  const offsets: number[] = [];
  const bitrates: Record<string, number> = {};
  let id3Bytes = 0;
  let junkBytes = 0;
  let firstFrameAt = -1;
  let firstFrameKbps = 0;
  let fmt: { version: number; sampleRate: number } | null = null;
  let xing: XingInfo | null = null;
  let vbri = false;
  let audioEnd = 0;
  let first = true;

  // ID3v2 tag(s) in front (cover art can be hundreds of KB).
  for (;;) {
    await fill(10);
    if (buf.length >= 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
      const size = 10 + (((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f)) + ((buf[5] & 0x10) !== 0 ? 10 : 0);
      id3Bytes += size;
      let left = size;
      while (left > 0) {
        await fill(1);
        if (!buf.length) break;
        const n = Math.min(left, buf.length);
        drop(n);
        left -= n;
      }
      continue;
    }
    break;
  }

  for (;;) {
    await fill(MAX_FRAME * 2);
    if (buf.length < 4) break;
    if (buf[0] === 0x54 && buf[1] === 0x41 && buf[2] === 0x47 && done && buf.length <= 128 + MAX_FRAME) break; // ID3v1 "TAG" at the end
    const h = readFrameHeader(buf, 0);
    const next = h ? h.size : -1;
    const sameFormat = !!h && !!fmt && h.version === fmt.version && h.sampleRate === fmt.sampleRate;
    const plausible = !!h && h.size > 4 && (next >= buf.length ? done && next <= buf.length + 0 : readFrameHeader(buf, next) !== null || sameFormat);
    if (!h || !plausible) {
      drop(1);
      junkBytes += 1;
      continue;
    }
    const at = base;
    if (first) {
      first = false;
      firstFrameAt = at;
      firstFrameKbps = h.bitrateKbps;
      const frame = buf.subarray(0, Math.min(h.size, buf.length));
      const t = sideInfoEnd(h);
      const tag = tagAt(frame, t);
      if (tag === 'Xing' || tag === 'Info') {
        xing = readXing(frame, t, tag);
        drop(h.size);
        continue;
      }
      if (tagAt(frame, 36) === 'VBRI') {
        vbri = true;
        drop(h.size);
        continue;
      }
    }
    if (!fmt) fmt = { version: h.version, sampleRate: h.sampleRate };
    offsets.push(at);
    bitrates[String(h.bitrateKbps)] = (bitrates[String(h.bitrateKbps)] ?? 0) + 1;
    audioEnd = at + h.size;
    drop(h.size);
  }
  if (!fmt || !offsets.length) throw new NotMp3Error('No MP3 frames were found in the file');
  const frameMs = (samplesPerFrame(fmt.version) * 1000) / fmt.sampleRate;
  return {
    offsets,
    audioEnd,
    firstFrameAt,
    firstFrameKbps,
    frameMs,
    sampleRate: fmt.sampleRate,
    version: fmt.version,
    bitrates,
    xing,
    vbri,
    id3Bytes,
    totalBytes: base + buf.length,
    junkBytes,
  };
}

export function durationMs(ix: Mp3Index): number {
  return ix.offsets.length * ix.frameMs;
}

/** Is the bitrate variable (more than one bitrate among the audio frames)? */
export function isVbr(ix: Mp3Index): boolean {
  return Object.keys(ix.bitrates).length > 1;
}

/** The frame playing at `ms` (clamped). */
export function frameAt(ix: Mp3Index, ms: number): number {
  return Math.max(0, Math.min(ix.offsets.length - 1, Math.floor(ms / ix.frameMs)));
}

/** The time at which the frame holding `byte` starts (the frame a decoder starting there plays first). */
export function timeAtByte(ix: Mp3Index, byte: number): number {
  const o = ix.offsets;
  if (byte <= o[0]) return 0;
  let lo = 0;
  let hi = o.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (o[mid] <= byte) lo = mid;
    else hi = mid - 1;
  }
  // A decoder landing inside a frame syncs to the next one.
  const k = o[lo] === byte ? lo : Math.min(o.length - 1, lo + 1);
  return k * ix.frameMs;
}

export interface ClipRange {
  /** Byte range [byteStart, byteEnd) of whole frames. */
  byteStart: number;
  byteEnd: number;
  /** The times the clip really covers (frame boundaries), ms in the episode. */
  startMs: number;
  endMs: number;
}

/** The whole frames covering [startMs, endMs] of the episode. */
export function clipRange(ix: Mp3Index, startMs: number, endMs: number): ClipRange {
  const a = frameAt(ix, Math.max(0, startMs));
  const b = Math.max(a, Math.min(ix.offsets.length - 1, Math.ceil(Math.max(startMs, endMs) / ix.frameMs) - 1));
  const byteEnd = b + 1 < ix.offsets.length ? ix.offsets[b + 1] : ix.audioEnd;
  return { byteStart: ix.offsets[a], byteEnd, startMs: a * ix.frameMs, endMs: (b + 1) * ix.frameMs };
}

/**
 * How far a player that doesn't walk the frames lands when asked to seek to `ms` (ms; positive =
 * it plays audio from LATER than the time it reports, i.e. the speech is ahead of the text):
 * - `cbr`: constant-bitrate arithmetic from the first frame's bitrate (Android MediaPlayer's
 *   MP3 seek with no usable Xing / VBRI table; also its duration);
 * - `toc`: the Xing table's 100 points, interpolated (MediaPlayer / ExoPlayer with a Xing TOC);
 *   null when the file has none.
 * A player that indexes the frames (Media3's FLAG_ENABLE_INDEX_SEEKING) lands exactly: 0.
 */
export function seekErrorMs(ix: Mp3Index, ms: number): { cbr: number; toc: number | null } {
  const bytesPerMs = (ix.firstFrameKbps * 1000) / 8 / 1000;
  const cbrByte = ix.firstFrameAt + ms * bytesPerMs;
  const cbr = Math.round(timeAtByte(ix, cbrByte) - ms);
  let toc: number | null = null;
  const x = ix.xing;
  if (x?.toc && x.toc.length === 100) {
    const totalMs = x.frames ? x.frames * ix.frameMs : durationMs(ix);
    const bytes = x.bytes ?? ix.totalBytes - ix.firstFrameAt;
    const p = Math.max(0, Math.min(100, (ms / totalMs) * 100));
    const i = Math.min(99, Math.floor(p));
    const fa = x.toc[i];
    const fb = i < 99 ? x.toc[i + 1] : 256;
    const fx = fa + (fb - fa) * (p - i);
    const byte = ix.firstFrameAt + (fx / 256) * bytes;
    toc = Math.round(timeAtByte(ix, byte) - ms);
  }
  return { cbr, toc };
}

/** The file's facts for the report. */
export function describeMp3(ix: Mp3Index): {
  format: 'mp3';
  vbr: boolean;
  bitrates_kbps: Record<string, number>;
  first_frame_kbps: number;
  sample_rate: number;
  frames: number;
  frame_ms: number;
  duration_ms: number;
  /** What a constant-bitrate player (no table) thinks the length is. */
  cbr_duration_ms: number;
  xing: { tag: string; frames: number | null; toc: boolean } | null;
  vbri: boolean;
  id3_bytes: number;
  junk_bytes: number;
} {
  const audioBytes = ix.audioEnd - ix.firstFrameAt;
  return {
    format: 'mp3',
    vbr: isVbr(ix),
    bitrates_kbps: ix.bitrates,
    first_frame_kbps: ix.firstFrameKbps,
    sample_rate: ix.sampleRate,
    frames: ix.offsets.length,
    frame_ms: Math.round(ix.frameMs * 1000) / 1000,
    duration_ms: Math.round(durationMs(ix)),
    cbr_duration_ms: Math.round((audioBytes * 8) / ix.firstFrameKbps),
    xing: ix.xing ? { tag: ix.xing.tag, frames: ix.xing.frames, toc: !!ix.xing.toc } : null,
    vbri: ix.vbri,
    id3_bytes: ix.id3Bytes,
    junk_bytes: ix.junkBytes,
  };
}
