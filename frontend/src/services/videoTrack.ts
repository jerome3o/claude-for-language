/**
 * 📺 Watch — pull the AUDIO TRACK out of a video file on the device, without re-encoding
 * (docs/WATCH.md "Video files"). A downloaded episode is 0.3–2 GB; its sound is 20–60 MB. The
 * transcriber (Soniox) gets the sound, never the whole video: smaller, a format it reads, and no
 * 2 GB fetch that might time out. The Lab app does the same with MediaExtractor + MediaMuxer.
 *
 * Containers and what comes out:
 * - MP4 / M4V / MOV (ISO BMFF, `moov` anywhere in the file): AAC → ADTS `.aac`, MP3 → `.mp3`.
 *   Only the audio samples are read (the sample tables say where each one is).
 * - Matroska / WebM (`.mkv`, `.webm`): read once, front to back, in 4 MiB slices — AAC → `.aac`,
 *   MP3 → `.mp3`, Opus / Vorbis → a WebM holding only the audio track (its TrackEntry and its blocks
 *   copied byte for byte).
 * Anything else (fragmented MP4, AC-3, FLAC, compressed Matroska headers…) → null: the video
 * itself is transcribed then. Pure byte handling over a `readAt` callback, so it is unit-tested on
 * generated files (services/__tests__/videoTrack.test.ts) and never needs a decoder.
 */

export interface AudioTrack {
  bytes: Uint8Array;
  ext: 'aac' | 'mp3' | 'webm';
  /** What it was in the video: aac / mp3 / opus / vorbis. */
  codec: string;
}

export interface ByteSource {
  size: number;
  readAt(offset: number, length: number): Promise<Uint8Array>;
}

/** A File / Blob as a ByteSource (slices are read lazily; nothing else of the file is held). */
export function blobSource(blob: Blob): ByteSource {
  return {
    size: blob.size,
    async readAt(offset, length) {
      const end = Math.min(blob.size, offset + length);
      if (end <= offset) return new Uint8Array(0);
      return new Uint8Array(await blob.slice(offset, end).arrayBuffer());
    },
  };
}

export function bytesSource(bytes: Uint8Array): ByteSource {
  return { size: bytes.byteLength, readAt: async (o, l) => bytes.subarray(o, Math.min(bytes.byteLength, o + l)) };
}

/** The audio track, or null when there is none we can pull out as it is. Throws only on a broken file. */
export async function extractAudioTrack(src: ByteSource, onProgress?: (fraction: number) => void): Promise<AudioTrack | null> {
  const head = await src.readAt(0, 16);
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return extractMatroska(src, onProgress);
  if (head.length >= 8) {
    const type = ascii(head, 4, 4);
    if (['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip', 'pnot'].includes(type)) return extractMp4(src, onProgress);
  }
  return null;
}

// ---------------------------------------------------------------------------------------------- bits

function ascii(b: Uint8Array, at: number, n: number): string {
  let s = '';
  for (let i = 0; i < n && at + i < b.length; i++) s += String.fromCharCode(b[at + i]);
  return s;
}

function u16(b: Uint8Array, at: number): number {
  return (b[at] << 8) | b[at + 1];
}

function u32(b: Uint8Array, at: number): number {
  return ((b[at] << 24) >>> 0) + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);
}

function u64(b: Uint8Array, at: number): number {
  return u32(b, at) * 0x1_0000_0000 + u32(b, at + 4);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

class BitReader {
  private pos = 0;
  constructor(private readonly b: Uint8Array) {}
  read(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const byte = this.b[this.pos >> 3] ?? 0;
      v = v * 2 + ((byte >> (7 - (this.pos & 7))) & 1);
      this.pos++;
    }
    return v;
  }
}

// ---------------------------------------------------------------------------------------------- AAC → ADTS

export interface AacConfig {
  /** ADTS profile = audio object type − 1 (AAC LC = 1). */
  profile: number;
  freqIndex: number;
  channels: number;
}

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** An AudioSpecificConfig → what an ADTS header needs (HE-AAC: its AAC LC core — decoders add SBR back). Null when ADTS can't carry it. */
export function parseAudioSpecificConfig(asc: Uint8Array): AacConfig | null {
  if (asc.length < 2) return null;
  const r = new BitReader(asc);
  const objectType = () => {
    const t = r.read(5);
    return t === 31 ? 32 + r.read(6) : t;
  };
  let aot = objectType();
  let freqIndex = r.read(4);
  if (freqIndex === 15) return null; // an explicit rate: ADTS has no room for it
  const channels = r.read(4);
  if (aot === 5 || aot === 29) {
    // HE-AAC (SBR / PS) signalled explicitly: the extension rate, then the core object type.
    r.read(4);
    aot = objectType();
  }
  if (aot < 1 || aot > 4 || channels < 1 || channels > 7) return null;
  return { profile: aot - 1, freqIndex, channels };
}

/** The ADTS config for a rate / channel count (Matroska's old `A_AAC/MPEG4/LC` ids carry no CodecPrivate). */
export function aacConfigFor(rate: number, channels: number, profile = 1): AacConfig | null {
  const freqIndex = AAC_RATES.indexOf(Math.round(rate));
  if (freqIndex < 0 || channels < 1 || channels > 7) return null;
  return { profile, freqIndex, channels };
}

/** One raw AAC frame with its 7-byte ADTS header. */
export function adtsFrame(cfg: AacConfig, frame: Uint8Array): Uint8Array {
  const len = frame.byteLength + 7;
  const out = new Uint8Array(len);
  out[0] = 0xff;
  out[1] = 0xf1; // MPEG-4, layer 0, no CRC
  out[2] = ((cfg.profile & 3) << 6) | ((cfg.freqIndex & 15) << 2) | ((cfg.channels >> 2) & 1);
  out[3] = ((cfg.channels & 3) << 6) | ((len >> 11) & 3);
  out[4] = (len >> 3) & 0xff;
  out[5] = ((len & 7) << 5) | 0x1f;
  out[6] = 0xfc;
  out.set(frame, 7);
  return out;
}

// ---------------------------------------------------------------------------------------------- MP4 / MOV

interface Box {
  type: string;
  /** Start of the box (its header). */
  at: number;
  /** Start of its payload. */
  body: number;
  /** End of the box. */
  end: number;
}

function boxesIn(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = u32(b, at);
    const type = ascii(b, at + 4, 4);
    let body = at + 8;
    if (size === 1) {
      size = u64(b, at + 8);
      body = at + 16;
    } else if (size === 0) size = to - at;
    if (size < body - at || at + size > to) break;
    out.push({ type, at, body, end: at + size });
    at += size;
  }
  return out;
}

function child(b: Uint8Array, parent: Box, type: string): Box | null {
  return boxesIn(b, parent.body, parent.end).find((x) => x.type === type) ?? null;
}

function path(b: Uint8Array, parent: Box, types: string[]): Box | null {
  let cur: Box | null = parent;
  for (const t of types) {
    if (!cur) return null;
    cur = child(b, cur, t);
  }
  return cur;
}

/** The top-level boxes of the file, read header by header (a 2 GB `mdat` is skipped, never read). */
async function topLevelBoxes(src: ByteSource): Promise<Array<{ type: string; at: number; size: number; header: number }>> {
  const out: Array<{ type: string; at: number; size: number; header: number }> = [];
  let at = 0;
  for (let guard = 0; at + 8 <= src.size && guard < 10_000; guard++) {
    const h = await src.readAt(at, 16);
    let size = u32(h, 0);
    let header = 8;
    if (size === 1) {
      size = u64(h, 8);
      header = 16;
    } else if (size === 0) size = src.size - at;
    if (size < header) break;
    out.push({ type: ascii(h, 4, 4), at, size, header });
    at += size;
  }
  return out;
}

/** The MPEG-4 elementary stream descriptor: objectTypeIndication + DecoderSpecificInfo. */
function parseEsds(b: Uint8Array, box: Box): { oti: number; dsi: Uint8Array | null } | null {
  let p = box.body + 4; // version + flags
  const readTag = (): { tag: number; len: number } | null => {
    if (p >= box.end) return null;
    const tag = b[p++];
    let len = 0;
    for (let i = 0; i < 4; i++) {
      const v = b[p++];
      len = (len << 7) | (v & 0x7f);
      if (!(v & 0x80)) break;
    }
    return { tag, len };
  };
  const es = readTag();
  if (!es || es.tag !== 0x03) return null;
  p += 2; // ES_ID
  const flags = b[p++];
  if (flags & 0x80) p += 2; // dependsOn_ES_ID
  if (flags & 0x40) p += 1 + b[p]; // URL
  if (flags & 0x20) p += 2; // OCR_ES_Id
  const dc = readTag();
  if (!dc || dc.tag !== 0x04) return null;
  const oti = b[p];
  p += 13;
  const dsiTag = readTag();
  const dsi = dsiTag && dsiTag.tag === 0x05 ? b.slice(p, p + dsiTag.len) : null;
  return { oti, dsi };
}

/** Find a box anywhere below `parent` (QuickTime hides `esds` inside `wave`). */
function deepFind(b: Uint8Array, from: number, to: number, type: string, depth = 0): Box | null {
  if (depth > 4) return null;
  for (const x of boxesIn(b, from, to)) {
    if (x.type === type) return x;
    const inner = deepFind(b, x.body, x.end, type, depth + 1);
    if (inner) return inner;
  }
  return null;
}

interface Mp4Audio {
  codec: 'aac' | 'mp3';
  aac: AacConfig | null;
  samples: Array<{ offset: number; size: number }>;
}

function mp4AudioTrack(moov: Uint8Array): Mp4Audio | null {
  const root: Box = { type: 'moov', at: 0, body: 8, end: moov.length };
  // A fragmented MP4 keeps its samples in `moof`s: not handled (the video is transcribed instead).
  for (const trak of boxesIn(moov, root.body, root.end).filter((x) => x.type === 'trak')) {
    const mdia = child(moov, trak, 'mdia');
    const hdlr = mdia && child(moov, mdia, 'hdlr');
    if (!mdia || !hdlr || ascii(moov, hdlr.body + 8, 4) !== 'soun') continue;
    const stbl = path(moov, mdia, ['minf', 'stbl']);
    const stsd = stbl && child(moov, stbl, 'stsd');
    if (!stbl || !stsd) continue;
    const entry = boxesIn(moov, stsd.body + 8, stsd.end)[0];
    if (!entry) continue;
    // AudioSampleEntry: 8 reserved/index + 20 fields; QuickTime sound description v1 adds 16, v2 adds 36.
    const version = u16(moov, entry.body + 8);
    const childrenAt = entry.body + 28 + (version === 1 ? 16 : version === 2 ? 36 : 0);
    let codec: 'aac' | 'mp3' | null = null;
    let aac: AacConfig | null = null;
    if (entry.type === 'mp4a') {
      const esds = deepFind(moov, childrenAt, entry.end, 'esds');
      const es = esds && parseEsds(moov, esds);
      if (es && (es.oti === 0x40 || es.oti === 0x66 || es.oti === 0x67 || es.oti === 0x68) && es.dsi) {
        aac = parseAudioSpecificConfig(es.dsi);
        if (aac) codec = 'aac';
      } else if (es && (es.oti === 0x69 || es.oti === 0x6b)) codec = 'mp3';
    } else if (entry.type === '.mp3' || entry.type === 'mp3 ') codec = 'mp3';
    if (!codec) continue;

    const stsz = child(moov, stbl, 'stsz');
    const stsc = child(moov, stbl, 'stsc');
    const stco = child(moov, stbl, 'stco');
    const co64 = child(moov, stbl, 'co64');
    if (!stsz || !stsc || (!stco && !co64)) continue;
    const fixed = u32(moov, stsz.body + 4);
    const count = u32(moov, stsz.body + 8);
    if (!count) continue;
    const sizeOf = (i: number) => (fixed ? fixed : u32(moov, stsz.body + 12 + i * 4));
    const chunkCount = u32(moov, (stco ?? co64)!.body + 4);
    const chunkOffset = (i: number) => (stco ? u32(moov, stco.body + 8 + i * 4) : u64(moov, co64!.body + 8 + i * 8));
    const runs = u32(moov, stsc.body + 4);
    const runAt = (i: number) => ({ first: u32(moov, stsc.body + 8 + i * 12) - 1, per: u32(moov, stsc.body + 12 + i * 12) });
    const samples: Array<{ offset: number; size: number }> = [];
    let s = 0;
    for (let r = 0; r < runs && s < count; r++) {
      const run = runAt(r);
      const lastChunk = r + 1 < runs ? runAt(r + 1).first : chunkCount;
      for (let c = run.first; c < lastChunk && s < count; c++) {
        let off = chunkOffset(c);
        for (let k = 0; k < run.per && s < count; k++, s++) {
          const size = sizeOf(s);
          samples.push({ offset: off, size });
          off += size;
        }
      }
    }
    if (samples.length) return { codec, aac, samples };
  }
  return null;
}

async function extractMp4(src: ByteSource, onProgress?: (f: number) => void): Promise<AudioTrack | null> {
  const top = await topLevelBoxes(src);
  const moovBox = top.find((x) => x.type === 'moov');
  if (!moovBox || moovBox.size > 200 * 1024 * 1024) return null;
  const moov = await src.readAt(moovBox.at, moovBox.size);
  // Work on it as if it started at 0 with an 8-byte header.
  const view = moovBox.header === 8 ? moov : concat([new Uint8Array([0, 0, 0, 0, 0x6d, 0x6f, 0x6f, 0x76]), moov.subarray(16)]);
  if (moovBox.header !== 8) {
    const len = view.length;
    view[0] = (len >>> 24) & 0xff;
    view[1] = (len >>> 16) & 0xff;
    view[2] = (len >>> 8) & 0xff;
    view[3] = len & 0xff;
  }
  const track = mp4AudioTrack(view);
  if (!track) return null;
  const out: Uint8Array[] = [];
  // Read runs of neighbouring samples together (a chunk of audio is contiguous).
  let i = 0;
  const total = track.samples.length;
  while (i < total) {
    let j = i;
    let end = track.samples[i].offset + track.samples[i].size;
    while (j + 1 < total && track.samples[j + 1].offset === end && end - track.samples[i].offset < 4 * 1024 * 1024) {
      j++;
      end += track.samples[j].size;
    }
    const start = track.samples[i].offset;
    const block = await src.readAt(start, end - start);
    if (block.length < end - start) throw new Error('The video file ends early');
    for (let k = i; k <= j; k++) {
      const smp = track.samples[k];
      const frame = block.subarray(smp.offset - start, smp.offset - start + smp.size);
      out.push(track.codec === 'aac' ? adtsFrame(track.aac!, frame) : frame.slice());
    }
    i = j + 1;
    onProgress?.(i / total);
  }
  return { bytes: concat(out), ext: track.codec === 'aac' ? 'aac' : 'mp3', codec: track.codec };
}

// ---------------------------------------------------------------------------------------------- Matroska / WebM

const ID = {
  EBML: 0x1a45dfa3,
  Segment: 0x18538067,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackType: 0x83,
  CodecID: 0x86,
  CodecPrivate: 0x63a2,
  Audio: 0xe1,
  SamplingFrequency: 0xb5,
  Channels: 0x9f,
  ContentEncodings: 0x6d80,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  SimpleBlock: 0xa3,
  BlockGroup: 0xa0,
  Block: 0xa1,
} as const;

/** Elements that end an unknown-size Cluster (the next thing at Segment level). */
const SEGMENT_LEVEL = new Set([0x1f43b675, 0x1c53bb6b, 0x1254c367, 0x1941a469, 0x1043a770, 0x114d9b74, 0x1549a966, 0x1654ae6b, 0xec]);

/** A forward reader over the file in 4 MiB windows. */
class Cursor {
  private buf: Uint8Array = new Uint8Array(0);
  private bufAt = 0;
  pos: number;
  constructor(private readonly src: ByteSource, start = 0) {
    this.pos = start;
  }
  get size(): number {
    return this.src.size;
  }
  private async ensure(n: number): Promise<boolean> {
    if (this.pos >= this.bufAt && this.pos + n <= this.bufAt + this.buf.length) return true;
    if (this.pos + n > this.src.size) return false;
    const want = Math.max(n, 4 * 1024 * 1024);
    this.buf = await this.src.readAt(this.pos, want);
    this.bufAt = this.pos;
    return this.buf.length >= n;
  }
  async bytes(n: number): Promise<Uint8Array> {
    if (!(await this.ensure(n))) throw new Error('The video file ends early');
    const out = this.buf.subarray(this.pos - this.bufAt, this.pos - this.bufAt + n);
    this.pos += n;
    return out;
  }
  async peekByte(): Promise<number | null> {
    if (!(await this.ensure(1))) return null;
    return this.buf[this.pos - this.bufAt];
  }
  /** An EBML id (with its length marker) or a size (without it). null = past the end. */
  async vint(keepMarker: boolean): Promise<{ value: number; len: number; unknown: boolean } | null> {
    const first = await this.peekByte();
    if (first === null) return null;
    let len = 1;
    while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
    if (len > 8) throw new Error('Not a Matroska file');
    const b = await this.bytes(len);
    let value = keepMarker ? b[0] : b[0] & (0xff >> len);
    let allOnes = (b[0] & (0xff >> len)) === 0xff >> len;
    for (let i = 1; i < len; i++) {
      value = value * 256 + b[i];
      if (b[i] !== 0xff) allOnes = false;
    }
    return { value, len, unknown: !keepMarker && allOnes };
  }
  async element(): Promise<{ id: number; size: number; unknown: boolean; at: number; dataAt: number } | null> {
    const at = this.pos;
    const id = await this.vint(true);
    if (!id) return null;
    const size = await this.vint(false);
    if (!size) return null;
    return { id: id.value, size: size.value, unknown: size.unknown, at, dataAt: this.pos };
  }
}

function uint(b: Uint8Array): number {
  let v = 0;
  for (const x of b) v = v * 256 + x;
  return v;
}

function float(b: Uint8Array): number {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return b.length === 4 ? dv.getFloat32(0) : b.length === 8 ? dv.getFloat64(0) : 0;
}

/** EBML-encode an element: id bytes + a size (8-byte form for anything big) + payload. */
function ebml(id: number, payload: Uint8Array): Uint8Array {
  const idBytes: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) idBytes.unshift(v & 0xff);
  const n = payload.length;
  let size: number[];
  if (n < 0x7f) size = [0x80 | n];
  else if (n < 0x3fff) size = [0x40 | (n >> 8), n & 0xff];
  else if (n < 0x1fffff) size = [0x20 | (n >> 16), (n >> 8) & 0xff, n & 0xff];
  else if (n < 0x0fffffff) size = [0x10 | (n >>> 24), (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  else throw new Error('Too big for one element');
  return concat([new Uint8Array(idBytes), new Uint8Array(size), payload]);
}

function ebmlUint(id: number, v: number): Uint8Array {
  const bytes: number[] = [];
  for (let x = v; x > 0 || bytes.length === 0; x = Math.floor(x / 256)) bytes.unshift(x & 0xff);
  return ebml(id, new Uint8Array(bytes));
}

function ebmlString(id: number, s: string): Uint8Array {
  return ebml(id, new TextEncoder().encode(s));
}

/** A block's frames (lacing undone): [track number, flags, frames]. */
export function blockFrames(block: Uint8Array): { track: number; timecode: number; flags: number; frames: Uint8Array[]; headerLen: number } {
  let p = 0;
  const first = block[0];
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  let track = first & (0xff >> len);
  for (let i = 1; i < len; i++) track = track * 256 + block[i];
  p = len;
  const tc = (block[p] << 8) | block[p + 1];
  const timecode = tc & 0x8000 ? tc - 0x10000 : tc;
  p += 2;
  const flags = block[p++];
  const headerLen = p;
  const lacing = (flags >> 1) & 3;
  if (lacing === 0) return { track, timecode, flags, frames: [block.subarray(p)], headerLen };
  const count = block[p++] + 1;
  const sizes: number[] = [];
  if (lacing === 1) {
    // Xiph: each size as a run of 255s plus the rest.
    for (let i = 0; i < count - 1; i++) {
      let s = 0;
      let v: number;
      do {
        v = block[p++];
        s += v;
      } while (v === 255);
      sizes.push(s);
    }
  } else if (lacing === 3) {
    // EBML: the first size, then signed differences.
    const readV = (signed: boolean) => {
      const f = block[p];
      let l = 1;
      while (l <= 8 && !(f & (0x80 >> (l - 1)))) l++;
      let v = f & (0xff >> l);
      for (let i = 1; i < l; i++) v = v * 256 + block[p + i];
      p += l;
      return signed ? v - (2 ** (7 * l - 1) - 1) : v;
    };
    let s = readV(false);
    sizes.push(s);
    for (let i = 1; i < count - 1; i++) {
      s += readV(true);
      sizes.push(s);
    }
  } else {
    // Fixed: all the same size.
    const each = Math.floor((block.length - p) / count);
    for (let i = 0; i < count - 1; i++) sizes.push(each);
  }
  const frames: Uint8Array[] = [];
  for (const s of sizes) {
    frames.push(block.subarray(p, p + s));
    p += s;
  }
  frames.push(block.subarray(p));
  return { track, timecode, flags, frames, headerLen };
}

interface MkvTrack {
  number: number;
  codec: string;
  privateData: Uint8Array | null;
  rate: number;
  channels: number;
  encoded: boolean;
  /** The TrackEntry as it is in the file (copied into a WebM). */
  raw: Uint8Array;
}

async function readTrackEntry(cur: Cursor, end: number, raw: Uint8Array): Promise<MkvTrack & { type: number }> {
  const t: MkvTrack & { type: number } = { number: 0, type: 0, codec: '', privateData: null, rate: 0, channels: 1, encoded: false, raw };
  while (cur.pos < end) {
    const el = await cur.element();
    if (!el) break;
    if (el.id === ID.Audio) {
      const audioEnd = el.dataAt + el.size;
      while (cur.pos < audioEnd) {
        const a = await cur.element();
        if (!a) break;
        const v = await cur.bytes(a.size);
        if (a.id === ID.SamplingFrequency) t.rate = float(v);
        else if (a.id === ID.Channels) t.channels = uint(v);
      }
      continue;
    }
    const v = await cur.bytes(el.size);
    if (el.id === ID.TrackNumber) t.number = uint(v);
    else if (el.id === ID.TrackType) t.type = uint(v);
    else if (el.id === ID.CodecID) t.codec = new TextDecoder().decode(v).replace(/\0+$/, '');
    else if (el.id === ID.CodecPrivate) t.privateData = v.slice();
    else if (el.id === ID.ContentEncodings) t.encoded = true;
  }
  return t;
}

async function extractMatroska(src: ByteSource, onProgress?: (f: number) => void): Promise<AudioTrack | null> {
  const cur = new Cursor(src);
  const header = await cur.element();
  if (!header || header.id !== ID.EBML) return null;
  await cur.bytes(header.size);
  const seg = await cur.element();
  if (!seg || seg.id !== ID.Segment) return null;
  const segEnd = seg.unknown ? src.size : Math.min(src.size, seg.dataAt + seg.size);

  let timecodeScale = 1_000_000;
  let track: MkvTrack | null = null;
  let mode: 'aac' | 'mp3' | 'webm' | null = null;
  let aac: AacConfig | null = null;
  const out: Uint8Array[] = [];
  let lastReport = 0;
  // WebM output: each cluster with its timecode (for the Cues), and the last block's time (the Duration).
  const clusters: Array<{ timecode: number; bytes: Uint8Array }> = [];
  let clusterTc = 0;
  let lastBlockTime = 0;

  const takeBlock = (block: Uint8Array, clusterOut: Uint8Array[] | null, simple: boolean) => {
    if (!track || !mode) return;
    const parsed = blockFrames(block);
    if (parsed.track !== track.number) return;
    if (mode === 'webm') {
      lastBlockTime = Math.max(lastBlockTime, clusterTc + parsed.timecode);
      // Copied as it is: a SimpleBlock as is; a Block (in a BlockGroup) becomes a SimpleBlock marked keyframe.
      if (simple) clusterOut?.push(ebml(ID.SimpleBlock, block));
      else {
        const copy = block.slice();
        copy[parsed.headerLen - 1] = (copy[parsed.headerLen - 1] & 0x0f) | 0x80;
        clusterOut?.push(ebml(ID.SimpleBlock, copy));
      }
      return;
    }
    for (const f of parsed.frames) out.push(mode === 'aac' ? adtsFrame(aac!, f) : f.slice());
  };

  while (cur.pos < segEnd) {
    const el = await cur.element();
    if (!el) break;
    if (el.id === ID.Info) {
      const end = el.dataAt + el.size;
      while (cur.pos < end) {
        const x = await cur.element();
        if (!x) break;
        const v = await cur.bytes(x.size);
        if (x.id === ID.TimecodeScale) timecodeScale = uint(v) || 1_000_000;
      }
      continue;
    }
    if (el.id === ID.Tracks) {
      const end = el.dataAt + el.size;
      while (cur.pos < end) {
        const te = await cur.element();
        if (!te) break;
        if (te.id !== ID.TrackEntry) {
          await cur.bytes(te.size);
          continue;
        }
        const startAt = cur.pos;
        const raw = await src.readAt(te.at, te.dataAt - te.at + te.size);
        cur.pos = startAt;
        const t = await readTrackEntry(cur, te.dataAt + te.size, raw.slice());
        cur.pos = te.dataAt + te.size;
        if (track || t.type !== 2 || t.encoded) continue;
        if (t.codec.startsWith('A_AAC')) {
          const cfg = t.privateData ? parseAudioSpecificConfig(t.privateData) : aacConfigFor(/SBR/.test(t.codec) ? t.rate / 2 : t.rate, t.channels);
          if (cfg) {
            track = t;
            aac = cfg;
            mode = 'aac';
          }
        } else if (t.codec === 'A_MPEG/L3') {
          track = t;
          mode = 'mp3';
        } else if (t.codec === 'A_OPUS' || t.codec === 'A_VORBIS') {
          track = t;
          mode = 'webm';
        }
      }
      if (!track) return null;
      continue;
    }
    if (el.id === ID.Cluster) {
      if (!track) {
        // Tracks must come before the clusters (they do in every muxer we know).
        return null;
      }
      const clusterEnd = el.unknown ? segEnd : Math.min(segEnd, el.dataAt + el.size);
      const clusterOut: Uint8Array[] | null = mode === 'webm' ? [] : null;
      while (cur.pos < clusterEnd) {
        const save = cur.pos;
        const x = await cur.element();
        if (!x) break;
        if (el.unknown && SEGMENT_LEVEL.has(x.id)) {
          cur.pos = save;
          break;
        }
        if (x.id === ID.Timecode) {
          const v = await cur.bytes(x.size);
          clusterTc = uint(v);
          clusterOut?.push(ebmlUint(ID.Timecode, clusterTc));
        } else if (x.id === ID.SimpleBlock) {
          takeBlock(await cur.bytes(x.size), clusterOut, true);
        } else if (x.id === ID.BlockGroup) {
          const end = x.dataAt + x.size;
          while (cur.pos < end) {
            const y = await cur.element();
            if (!y) break;
            const v = await cur.bytes(y.size);
            if (y.id === ID.Block) takeBlock(v, clusterOut, false);
          }
          cur.pos = end;
        } else {
          cur.pos = x.dataAt + x.size;
        }
      }
      if (clusterOut && clusterOut.length > 1) clusters.push({ timecode: clusterTc, bytes: ebml(ID.Cluster, concat(clusterOut)) });
      if (onProgress && cur.pos - lastReport > 8 * 1024 * 1024) {
        lastReport = cur.pos;
        onProgress(cur.pos / src.size);
      }
      continue;
    }
    // Anything else at Segment level (SeekHead, Cues, Tags, Void…): skipped.
    if (el.unknown) break;
    cur.pos = el.dataAt + el.size;
  }
  onProgress?.(1);
  if (!track || !mode || !(mode === 'webm' ? clusters.length : out.length)) return null;
  if (mode === 'aac') return { bytes: concat(out), ext: 'aac', codec: 'aac' };
  if (mode === 'mp3') return { bytes: concat(out), ext: 'mp3', codec: 'mp3' };
  return {
    bytes: audioOnlyWebm(timecodeScale, (track as MkvTrack).raw, (track as MkvTrack).number, clusters, lastBlockTime),
    ext: 'webm',
    codec: (track as MkvTrack).codec === 'A_OPUS' ? 'opus' : 'vorbis',
  };
}

/** An 8-byte big-endian unsigned integer element (so a SeekHead keeps its size whatever the positions). */
function ebmlUint8(id: number, v: number): Uint8Array {
  const b = new Uint8Array(8);
  for (let i = 7, x = v; i >= 0; i--, x = Math.floor(x / 256)) b[i] = x & 0xff;
  return ebml(id, b);
}

function ebmlFloat(id: number, v: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v);
  return ebml(id, b);
}

/**
 * A WebM holding only the audio track: EBML header; a Segment with a SeekHead, Info (with the Duration),
 * the original TrackEntry, the clusters, and Cues — so a player can seek in it (Real voices plays a
 * sentence by seeking; a file without Cues is "unseekable" to Chrome and ExoPlayer).
 */
function audioOnlyWebm(timecodeScale: number, trackEntry: Uint8Array, trackNumber: number, clusters: Array<{ timecode: number; bytes: Uint8Array }>, lastTime: number): Uint8Array {
  const ebmlHeader = ebml(
    ID.EBML,
    concat([ebmlUint(0x4286, 1), ebmlUint(0x42f7, 1), ebmlUint(0x42f2, 4), ebmlUint(0x42f3, 8), ebmlString(0x4282, 'webm'), ebmlUint(0x4287, 4), ebmlUint(0x4285, 2)]),
  );
  const info = ebml(
    ID.Info,
    concat([ebmlUint(ID.TimecodeScale, timecodeScale), ebmlFloat(0x4489, lastTime + Math.round(20_000_000 / timecodeScale)), ebmlString(0x4d80, 'chinese-learning'), ebmlString(0x5741, 'chinese-learning')]),
  );
  const tracks = ebml(ID.Tracks, trackEntry);
  const idBytes = (id: number) => {
    const b: number[] = [];
    for (let v = id; v > 0; v = Math.floor(v / 256)) b.unshift(v & 0xff);
    return new Uint8Array(b);
  };
  const seekHead = (infoAt: number, tracksAt: number, cuesAt: number) =>
    ebml(
      0x114d9b74,
      concat(
        [
          [ID.Info, infoAt],
          [ID.Tracks, tracksAt],
          [0x1c53bb6b, cuesAt],
        ].map(([id, at]) => ebml(0x4dbb, concat([ebml(0x53ab, idBytes(id)), ebmlUint8(0x53ac, at)]))),
      ),
    );
  const headSize = seekHead(0, 0, 0).length;
  const infoAt = headSize;
  const tracksAt = infoAt + info.length;
  let at = tracksAt + tracks.length;
  const points: Uint8Array[] = [];
  for (const c of clusters) {
    points.push(ebml(0xbb, concat([ebmlUint(0xb3, c.timecode), ebml(0xb7, concat([ebmlUint(0xf7, trackNumber), ebmlUint(0xf1, at)]))])));
    at += c.bytes.length;
  }
  const cues = ebml(0x1c53bb6b, concat(points));
  const body = concat([seekHead(infoAt, tracksAt, at), info, tracks, ...clusters.map((c) => c.bytes), cues]);
  const segmentHead = new Uint8Array(12);
  segmentHead.set([0x18, 0x53, 0x80, 0x67, 0x01]);
  for (let i = 11, x = body.length; i >= 5; i--, x = Math.floor(x / 256)) segmentHead[i] = x & 0xff;
  return concat([ebmlHeader, segmentHead, body]);
}
