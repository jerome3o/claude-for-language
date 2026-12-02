/**
 * A synthetic WebM / Opus-shaped recording for tests and the E2E seed (`POST /api/test/real-voices-lesson`):
 * the EBML structure MediaRecorder writes (unknown-size Segment and clusters, TimecodeScale 1 ms,
 * a Duration), one 20 ms SimpleBlock per 20 ms, each an Opus SILENCE frame — so a clip plays (silently)
 * in a browser, and nothing in it was ever recorded.
 */

function vintSize(n: number): number[] {
  return [0x01, 0, 0, 0, Math.floor(n / 2 ** 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}
function el(id: number[], data: number[]): number[] {
  return [...id, ...vintSize(data.length), ...data];
}
function uint(n: number, len: number): number[] {
  const out: number[] = [];
  for (let k = len - 1; k >= 0; k--) out.push(Math.floor(n / 256 ** k) & 0xff);
  return out;
}
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];

/** `ms` milliseconds of blocks, clusters of 5 s. */
export function syntheticWebm(ms: number): Uint8Array {
  const header = el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], [...'webm'].map((c) => c.charCodeAt(0))));
  const info = el([0x15, 0x49, 0xa9, 0x66], [...el([0x2a, 0xd7, 0xb1], uint(1_000_000, 3)), ...el([0x44, 0x89], [0x40, 0xa7, 0x70, 0, 0, 0, 0, 0])]);
  // OpusHead: version 1, mono, pre-skip 312, 48 kHz, gain 0, mapping family 0.
  const opusHead = [...'OpusHead'].map((c) => c.charCodeAt(0)).concat([1, 1, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0]);
  const audio = el([0xe1], [...el([0xb5], [0x40, 0xe7, 0x70, 0, 0, 0, 0, 0]), ...el([0x9f], [1])]);
  const entry = [
    ...el([0xd7], [1]),
    ...el([0x73, 0xc5], [1]),
    ...el([0x83], [2]),
    ...el([0x86], [...'A_OPUS'].map((c) => c.charCodeAt(0))),
    ...el([0x63, 0xa2], opusHead),
    ...audio,
  ];
  const tracks = el([0x16, 0x54, 0xae, 0x6b], el([0xae], entry));
  const out: number[] = [...header, 0x18, 0x53, 0x80, 0x67, ...UNKNOWN, ...info, ...tracks];
  for (let c = 0; c * 5000 < ms; c++) {
    out.push(0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN, ...el([0xe7], uint(c * 5000, 2)));
    for (let t = 0; t < 5000 && c * 5000 + t < ms; t += 20) {
      // Track 1, the block's time in the cluster, keyframe, then one 20 ms CELT silence frame.
      out.push(...el([0xa3], [0x81, (t >> 8) & 0xff, t & 0xff, 0x80, 0xf8, 0xff, 0xfe]));
    }
  }
  return new Uint8Array(out);
}
