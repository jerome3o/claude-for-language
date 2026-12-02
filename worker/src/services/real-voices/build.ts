/**
 * 🎧 Real voices (docs/REAL_VOICES.md): the pure parts of building the index — token times kept
 * compactly, a segment's per-character times, the terms of a segment, a word's moment.
 */
import { segmentChinese, type SegmentDictionary } from '@shared/chinese/segment';
import type { SttToken } from '../podcasts/segments';

/** A term is stored inline in SQL, so only Han characters of the BMP are ever terms. */
export const TERM_RE = /^[㐀-鿿豈-﫿]+$/;
const HAN_CHAR = /^[㐀-鿿豈-﫿]$/;

/** Soniox tokens kept on the episode: texts, start times (delta-coded) and durations. */
export interface PackedTokenTimes {
  t: string[];
  s: number[];
  d: number[];
}

export function packTokenTimes(tokens: readonly SttToken[]): PackedTokenTimes {
  const out: PackedTokenTimes = { t: [], s: [], d: [] };
  let prev = 0;
  for (const tok of tokens) {
    if (!tok || typeof tok.text !== 'string' || !Number.isFinite(tok.start_ms) || !Number.isFinite(tok.end_ms)) continue;
    if (!tok.text.trim()) continue;
    const s = Math.max(0, Math.round(tok.start_ms));
    out.t.push(tok.text);
    out.s.push(s - prev);
    out.d.push(Math.max(0, Math.round(tok.end_ms) - s));
    prev = s;
  }
  return out;
}

export function unpackTokenTimes(raw: string | null | undefined): SttToken[] | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as PackedTokenTimes;
    if (!Array.isArray(p.t) || !Array.isArray(p.s) || !Array.isArray(p.d) || p.t.length !== p.s.length || p.t.length !== p.d.length) return null;
    const out: SttToken[] = [];
    let at = 0;
    for (let k = 0; k < p.t.length; k++) {
      at += Number(p.s[k]) || 0;
      out.push({ text: String(p.t[k]), start_ms: at, end_ms: at + (Number(p.d[k]) || 0) });
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Per code point of `text`: [start, end] in ms from `segStart`, -1 when no token gave it — from the
 * tokens that start inside the segment, matched to the text character by character (whitespace
 * skipped; a token character missing from the text is skipped). null when nothing matched.
 */
export function charTimesFor(text: string, segStart: number, segEnd: number, tokens: readonly SttToken[]): number[] | null {
  const cps = Array.from(text);
  const times = new Array<number>(cps.length * 2).fill(-1);
  let p = 0;
  let matched = 0;
  for (const tok of tokens) {
    if (tok.start_ms < segStart - 1 || tok.start_ms >= segEnd) continue;
    const s = Math.max(0, Math.round(tok.start_ms - segStart));
    const e = Math.max(s, Math.round(tok.end_ms - segStart));
    for (const c of Array.from(tok.text)) {
      if (/\s/.test(c)) continue;
      let q = p;
      while (q < cps.length && /\s/.test(cps[q])) q++;
      let found = -1;
      for (let k = q; k < Math.min(cps.length, q + 3); k++) {
        if (cps[k] === c) {
          found = k;
          break;
        }
      }
      if (found < 0) continue;
      times[found * 2] = s;
      times[found * 2 + 1] = e;
      matched++;
      p = found + 1;
    }
  }
  return matched ? times : null;
}

/** The tokens of each segment (by start time) → each segment's char times. Tokens are in time order. */
export function charTimesForSegments(segments: ReadonlyArray<{ start_ms: number; end_ms: number; text: string }>, tokens: readonly SttToken[] | null): Array<number[] | null> {
  if (!tokens?.length) return segments.map(() => null);
  const sorted = [...tokens].sort((a, b) => a.start_ms - b.start_ms);
  let from = 0;
  return segments.map((seg) => {
    while (from < sorted.length && sorted[from].start_ms < seg.start_ms - 1) from++;
    let to = from;
    while (to < sorted.length && sorted[to].start_ms < seg.end_ms) to++;
    return charTimesFor(seg.text, seg.start_ms, seg.end_ms, sorted.slice(from, to));
  });
}

export interface SegmentTerm {
  term: string;
  char_start: number;
  /** 1 = a whole word of the segmenter (one-character words too); 0 = a character inside a longer word. */
  word: 0 | 1;
}

/** Every word of the segment (Han only) and every character of a longer word. */
export function termsForText(text: string, dict: SegmentDictionary): SegmentTerm[] {
  const out: SegmentTerm[] = [];
  let at = 0;
  for (const w of segmentChinese(text, dict)) {
    const cps = Array.from(w.text);
    if (TERM_RE.test(w.text)) {
      out.push({ term: w.text, char_start: at, word: 1 });
      if (cps.length > 1) cps.forEach((c, k) => {
        if (HAN_CHAR.test(c)) out.push({ term: c, char_start: at + k, word: 0 });
      });
    } else {
      cps.forEach((c, k) => {
        if (HAN_CHAR.test(c)) out.push({ term: c, char_start: at + k, word: 1 });
      });
    }
    at += cps.length;
  }
  return out;
}

/** A match's moment: from the token times when both ends are known, else by its place in the text. */
export function matchTimes(
  seg: { start_ms: number; end_ms: number; text: string },
  charTimes: number[] | null,
  charStart: number,
  charEnd: number,
): { start_ms: number; end_ms: number; approx: boolean } {
  if (charTimes) {
    const s = charTimes[charStart * 2];
    const e = charTimes[(charEnd - 1) * 2 + 1];
    if (Number.isFinite(s) && Number.isFinite(e) && s >= 0 && e >= s) return { start_ms: seg.start_ms + s, end_ms: seg.start_ms + e, approx: false };
  }
  const len = Math.max(1, Array.from(seg.text).length);
  const dur = Math.max(0, seg.end_ms - seg.start_ms);
  return {
    start_ms: Math.round(seg.start_ms + (dur * charStart) / len),
    end_ms: Math.round(seg.start_ms + (dur * charEnd) / len),
    approx: true,
  };
}

export function parseCharTimes(raw: string | null): number[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as number[]) : null;
  } catch {
    return null;
  }
}

/** Code-point index of `needle` in `text`, -1 when absent. */
export function codePointIndexOf(text: string, needle: string): number {
  const i = text.indexOf(needle);
  return i < 0 ? -1 : Array.from(text.slice(0, i)).length;
}

/** Frame table chunks: little-endian uint32 offsets, base64. */
export const FRAMES_PER_CHUNK = 2048;

export function encodeOffsets(offsets: readonly number[]): string {
  const bytes = new Uint8Array(offsets.length * 4);
  const view = new DataView(bytes.buffer);
  offsets.forEach((o, k) => view.setUint32(k * 4, o >>> 0, true));
  let bin = '';
  for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return btoa(bin);
}

export function decodeOffsets(b64: string): number[] {
  const bin = atob(b64);
  const out: number[] = [];
  for (let k = 0; k + 3 < bin.length; k += 4) {
    out.push((bin.charCodeAt(k) | (bin.charCodeAt(k + 1) << 8) | (bin.charCodeAt(k + 2) << 16) | (bin.charCodeAt(k + 3) << 24)) >>> 0);
  }
  return out;
}

/**
 * The byte range of whole frames covering [fromMs, toMs) (plus one frame before, for the MP3 bit
 * reservoir), given a lookup of frame k's byte offset (k = frameCount → the end of the audio).
 */
export function clipFrames(frameMs: number, frameCount: number, fromMs: number, toMs: number): { first: number; end: number } {
  const first = Math.max(0, Math.min(frameCount - 1, Math.floor(fromMs / frameMs) - 1));
  const end = Math.max(first + 1, Math.min(frameCount, Math.ceil(toMs / frameMs)));
  return { first, end };
}
