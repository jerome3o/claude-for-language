/**
 * 🎧 Real voices: cutting a moment out of a WebM / Opus recording (a call piece: MediaRecorder's
 * chunks joined — one EBML header, an unknown-size Segment, Info, Tracks, then clusters of
 * SimpleBlocks). The cut is a small standalone WebM that starts at 0: the same header, Info and
 * Tracks, then new clusters holding the blocks whose time falls in [from, to), their timecodes
 * rebased so the clip plays from its first byte (no seeking in a cue-less file on the device).
 * Opus frames are independent, so a cut at any block is clean. Pure, Worker-safe.
 */

const ID_EBML = 0x1a45dfa3;
const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_TRACKS = 0x1654ae6b;
const ID_CLUSTER = 0x1f43b675;
const ID_TIMECODE = 0xe7;
const ID_SIMPLEBLOCK = 0xa3;
const ID_BLOCKGROUP = 0xa0;
const ID_BLOCK = 0xa1;
const ID_TIMECODE_SCALE = 0x2ad7b1;
const LEVEL1 = new Set([0x114d9b74, ID_INFO, ID_TRACKS, 0x1c53bb6b, ID_CLUSTER, 0x1941a469, 0x1043a770, 0x1254c367]);

const ID_DURATION = 0x4489;

export class NotWebmError extends Error {}

interface El {
  id: number;
  /** Where the element starts (its ID). */
  start: number;
  /** Where its data starts. */
  dataStart: number;
  /** Data size, -1 = unknown. */
  size: number;
}

function readVint(b: Uint8Array, at: number, keepMarker: boolean): { value: number; len: number; unknown: boolean } | null {
  if (at >= b.length) return null;
  const first = b[at];
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8 || at + len > b.length) return null;
  let value = keepMarker ? first : first & (0xff >> len);
  let allOnes = (first & (0xff >> len)) === 0xff >> len;
  for (let k = 1; k < len; k++) {
    value = value * 256 + b[at + k];
    if (b[at + k] !== 0xff) allOnes = false;
  }
  return { value, len, unknown: !keepMarker && allOnes };
}

function readEl(b: Uint8Array, at: number): El | null {
  const id = readVint(b, at, true);
  if (!id || id.len > 4) return null;
  const size = readVint(b, at + id.len, false);
  if (!size) return null;
  return { id: id.value, start: at, dataStart: at + id.len + size.len, size: size.unknown ? -1 : size.value };
}

function readUint(b: Uint8Array, at: number, len: number): number {
  let v = 0;
  for (let k = 0; k < len; k++) v = v * 256 + b[at + k];
  return v;
}

/** One block of the recording: its absolute time (ms) and its bytes (the whole SimpleBlock element). */
export interface WebmBlock {
  ms: number;
  /** The SimpleBlock's data (track vint, int16 timecode, flags, frames). */
  data: Uint8Array;
}

export interface WebmParsed {
  header: Uint8Array;
  info: Uint8Array | null;
  tracks: Uint8Array | null;
  blocks: WebmBlock[];
}

/** Every block of a WebM with its time (a SimpleBlock, or a BlockGroup's Block). */
export function parseWebm(b: Uint8Array): WebmParsed {
  const ebml = readEl(b, 0);
  if (!ebml || ebml.id !== ID_EBML || ebml.size < 0) throw new NotWebmError('Not a WebM file');
  const header = b.subarray(0, ebml.dataStart + ebml.size);
  const seg = readEl(b, header.length);
  if (!seg || seg.id !== ID_SEGMENT) throw new NotWebmError('No WebM segment');
  const segEnd = seg.size < 0 ? b.length : Math.min(b.length, seg.dataStart + seg.size);
  let info: Uint8Array | null = null;
  let tracks: Uint8Array | null = null;
  let scaleMs = 1; // TimecodeScale 1,000,000 ns = 1 ms
  const blocks: WebmBlock[] = [];
  let at = seg.dataStart;
  while (at < segEnd) {
    const el = readEl(b, at);
    if (!el) break;
    if (el.id === ID_CLUSTER) {
      // A cluster of unknown size ends where the next level-1 element starts.
      let p = el.dataStart;
      const end = el.size < 0 ? segEnd : Math.min(segEnd, el.dataStart + el.size);
      let clusterTime = 0;
      while (p < end) {
        const c = readEl(b, p);
        if (!c) {
          p = end;
          break;
        }
        if (el.size < 0 && LEVEL1.has(c.id)) break;
        if (c.size < 0) {
          p = end;
          break;
        }
        const data = b.subarray(c.dataStart, Math.min(end, c.dataStart + c.size));
        if (c.id === ID_TIMECODE) clusterTime = readUint(b, c.dataStart, c.size);
        else if (c.id === ID_SIMPLEBLOCK) pushBlock(blocks, data, clusterTime, scaleMs);
        else if (c.id === ID_BLOCKGROUP) {
          let q = c.dataStart;
          while (q < c.dataStart + c.size) {
            const g = readEl(b, q);
            if (!g || g.size < 0) break;
            if (g.id === ID_BLOCK) pushBlock(blocks, b.subarray(g.dataStart, g.dataStart + g.size), clusterTime, scaleMs);
            q = g.dataStart + g.size;
          }
        }
        p = c.dataStart + c.size;
      }
      at = p;
      continue;
    }
    if (el.size < 0) break;
    if (el.id === ID_INFO) {
      info = b.subarray(el.start, el.dataStart + el.size);
      let q = el.dataStart;
      while (q < el.dataStart + el.size) {
        const c = readEl(b, q);
        if (!c || c.size < 0) break;
        if (c.id === ID_TIMECODE_SCALE) scaleMs = readUint(b, c.dataStart, c.size) / 1_000_000;
        q = c.dataStart + c.size;
      }
    } else if (el.id === ID_TRACKS) tracks = b.subarray(el.start, el.dataStart + el.size);
    at = el.dataStart + el.size;
  }
  return { header, info, tracks, blocks };
}

function pushBlock(out: WebmBlock[], data: Uint8Array, clusterTime: number, scaleMs: number) {
  const track = readVint(data, 0, false);
  if (!track || data.length < track.len + 3) return;
  const rel = (data[track.len] << 8) | data[track.len + 1];
  const signed = rel & 0x8000 ? rel - 0x10000 : rel;
  out.push({ ms: (clusterTime + signed) * scaleMs, data });
}

function encodeSize(n: number): Uint8Array {
  // 8-byte size vint (always fits).
  const out = new Uint8Array(8);
  out[0] = 0x01;
  let v = n;
  for (let k = 7; k >= 1; k--) {
    out[k] = v % 256;
    v = Math.floor(v / 256);
  }
  return out;
}

function element(idBytes: number[], data: Uint8Array): Uint8Array {
  const size = encodeSize(data.length);
  const out = new Uint8Array(idBytes.length + size.length + data.length);
  out.set(idBytes, 0);
  out.set(size, idBytes.length);
  out.set(data, idBytes.length + size.length);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Clusters hold at most this much (block timecodes are int16 ms). */
const CLUSTER_SPAN_MS = 30_000;

/**
 * The blocks in [fromMs, toMs) as a standalone WebM starting at 0 (null when none). `fromMs` / the
 * returned `from_ms` are times of the recording; the clip's time 0 = `from_ms`.
 */
export function cutWebm(parsed: WebmParsed, fromMs: number, toMs: number): { bytes: Uint8Array; from_ms: number; to_ms: number } | null {
  const picked = parsed.blocks.filter((k) => k.ms >= fromMs && k.ms < toMs);
  if (!picked.length || !parsed.tracks) return null;
  const base = picked[0].ms;
  const clusters: Uint8Array[] = [];
  let i = 0;
  while (i < picked.length) {
    const clusterStart = Math.round(picked[i].ms - base);
    const parts: Uint8Array[] = [element([ID_TIMECODE], uintBytes(clusterStart))];
    while (i < picked.length && picked[i].ms - base - clusterStart < CLUSTER_SPAN_MS) {
      const blk = picked[i];
      const track = readVint(blk.data, 0, false)!;
      const copy = blk.data.slice();
      const rel = Math.round(blk.ms - base - clusterStart);
      copy[track.len] = (rel >> 8) & 0xff;
      copy[track.len + 1] = rel & 0xff;
      parts.push(element([ID_SIMPLEBLOCK], copy));
      i++;
    }
    clusters.push(element([0x1f, 0x43, 0xb6, 0x75], concat(parts)));
  }
  const body = concat([...(parsed.info ? [infoWithoutDuration(parsed.info)] : []), parsed.tracks, ...clusters]);
  const segment = element([0x18, 0x53, 0x80, 0x67], body);
  const last = picked[picked.length - 1].ms;
  return { bytes: concat([parsed.header, segment]), from_ms: Math.round(base), to_ms: Math.round(last + 20) };
}

function uintBytes(n: number): Uint8Array {
  if (n <= 0) return new Uint8Array([0]);
  const out: number[] = [];
  let v = n;
  while (v > 0) {
    out.unshift(v % 256);
    v = Math.floor(v / 256);
  }
  return new Uint8Array(out);
}

/** The Info element without its Duration (the whole recording's — a clip is shorter). */
function infoWithoutDuration(info: Uint8Array): Uint8Array {
  const el = readEl(info, 0);
  if (!el || el.size < 0) return info;
  const kept: Uint8Array[] = [];
  let q = el.dataStart;
  let dropped = false;
  while (q < el.dataStart + el.size) {
    const c = readEl(info, q);
    if (!c || c.size < 0) return info;
    const end = c.dataStart + c.size;
    if (c.id === ID_DURATION) dropped = true;
    else kept.push(info.subarray(q, end));
    q = end;
  }
  return dropped ? element([0x15, 0x49, 0xa9, 0x66], concat(kept)) : info;
}
