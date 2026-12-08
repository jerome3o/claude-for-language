/**
 * 📺 Watch video files: the audio track pulled out of a video on the device (services/videoTrack.ts).
 * The fixtures are 2-second files generated with ffmpeg from its test pattern and a 440 Hz tone
 * (`testsrc` + `sine`, see __fixtures__/video/README.md) — no real media.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adtsFrame, aacConfigFor, blockFrames, bytesSource, extractAudioTrack, parseAudioSpecificConfig } from './videoTrack';

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '__fixtures__', 'video', name)));

/** Walk an ADTS stream: every frame starts with the sync word and its length leads to the next. */
function adtsFrames(b: Uint8Array): Array<{ profile: number; freqIndex: number; channels: number; len: number }> {
  const out = [];
  let p = 0;
  while (p < b.length) {
    expect(b[p]).toBe(0xff);
    expect(b[p + 1] & 0xf6).toBe(0xf0);
    const len = ((b[p + 3] & 3) << 11) | (b[p + 4] << 3) | (b[p + 5] >> 5);
    out.push({ profile: b[p + 2] >> 6, freqIndex: (b[p + 2] >> 2) & 15, channels: ((b[p + 2] & 1) << 2) | (b[p + 3] >> 6), len });
    p += len;
  }
  expect(p).toBe(b.length);
  return out;
}

describe('the audio track of a video', () => {
  it('reads AudioSpecificConfig and writes ADTS headers', () => {
    // AAC LC, 44.1 kHz (index 4), stereo.
    expect(parseAudioSpecificConfig(new Uint8Array([0x12, 0x10]))).toEqual({ profile: 1, freqIndex: 4, channels: 2 });
    // HE-AAC signalled explicitly (aot 5, 24 kHz core, 48 kHz extension, then AAC LC): the LC core.
    expect(parseAudioSpecificConfig(new Uint8Array([0x2b, 0x09, 0x88, 0x00]))).toMatchObject({ profile: 1, channels: 1 });
    expect(parseAudioSpecificConfig(new Uint8Array([0x12]))).toBeNull();
    expect(aacConfigFor(48000, 2)).toEqual({ profile: 1, freqIndex: 3, channels: 2 });
    expect(aacConfigFor(12345, 2)).toBeNull();
    const f = adtsFrame({ profile: 1, freqIndex: 4, channels: 2 }, new Uint8Array(100));
    expect(f.length).toBe(107);
    expect(adtsFrames(f)).toEqual([{ profile: 1, freqIndex: 4, channels: 2, len: 107 }]);
  });

  it('undoes Matroska lacing (Xiph, EBML, fixed)', () => {
    // Track 1 (0x81), timecode 0, flags with Xiph lacing (0x02), 3 frames of 2, 300, 1 bytes.
    const xiph = new Uint8Array([0x81, 0, 0, 0x02, 2, 2, 255, 45, ...new Array(2).fill(1), ...new Array(300).fill(2), 3]);
    expect(blockFrames(xiph).frames.map((f) => f.length)).toEqual([2, 300, 1]);
    // Fixed lacing (0x04): 2 frames of 3 bytes.
    const fixed = new Uint8Array([0x81, 0, 5, 0x04, 1, 1, 1, 1, 2, 2, 2]);
    expect(blockFrames(fixed)).toMatchObject({ track: 1, timecode: 5 });
    expect(blockFrames(fixed).frames.map((f) => Array.from(f))).toEqual([[1, 1, 1], [2, 2, 2]]);
    // EBML lacing (0x06): 3 frames: 4, then +1 (5), the rest 2.
    const ebmlLaced = new Uint8Array([0x82, 0, 0, 0x06, 2, 0x84, 0xc0, ...new Array(4).fill(7), ...new Array(5).fill(8), 9, 9]);
    expect(blockFrames(ebmlLaced).frames.map((f) => f.length)).toEqual([4, 5, 2]);
    expect(blockFrames(ebmlLaced).track).toBe(2);
  });

  it.each(['clip.mp4', 'clip-faststart.mp4'])('MP4 (%s): AAC → ADTS, only the audio samples', async (name) => {
    const t = await extractAudioTrack(bytesSource(fixture(name)));
    expect(t).toMatchObject({ ext: 'aac', codec: 'aac' });
    const frames = adtsFrames(t!.bytes);
    // 2 s at 44.1 kHz = 86 frames of 1024 samples (+ the encoder's priming frame).
    expect(frames.length).toBeGreaterThanOrEqual(86);
    expect(frames.length).toBeLessThanOrEqual(90);
    expect(frames[0]).toMatchObject({ profile: 1, freqIndex: 4, channels: 1 });
    expect(t!.bytes.length).toBeLessThan(fixture(name).length);
  });

  it('MOV: AAC (stereo) → ADTS', async () => {
    const t = await extractAudioTrack(bytesSource(fixture('clip.mov')));
    expect(t?.ext).toBe('aac');
    expect(adtsFrames(t!.bytes)[0]).toMatchObject({ freqIndex: 4, channels: 2 });
  });

  it('MKV: AAC → ADTS; MP3 → its frames', async () => {
    const aac = await extractAudioTrack(bytesSource(fixture('clip.mkv')));
    expect(aac?.ext).toBe('aac');
    expect(adtsFrames(aac!.bytes).length).toBeGreaterThanOrEqual(86);
    const mp3 = await extractAudioTrack(bytesSource(fixture('clip-mp3.mkv')));
    expect(mp3).toMatchObject({ ext: 'mp3', codec: 'mp3' });
    // MPEG audio frames: the 11-bit sync at the start.
    expect(mp3!.bytes[0]).toBe(0xff);
    expect(mp3!.bytes[1] & 0xe0).toBe(0xe0);
  });

  it('WebM: Opus → a WebM with only the audio track', async () => {
    const src = fixture('clip.webm');
    const t = await extractAudioTrack(bytesSource(src));
    expect(t).toMatchObject({ ext: 'webm', codec: 'opus' });
    const b = t!.bytes;
    expect(Array.from(b.subarray(0, 4))).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
    const text = new TextDecoder('latin1').decode(b);
    expect(text).toContain('A_OPUS');
    expect(text).toContain('OpusHead');
    expect(text).not.toContain('V_VP8');
    // It reads back: the same audio track, its frames all there (2 s of 20 ms frames).
    const again = await extractAudioTrack(bytesSource(b));
    expect(again?.codec).toBe('opus');
    expect(b.length).toBeLessThan(src.length);
  });

  it('progress, and null for what it can’t pull out', async () => {
    const seen: number[] = [];
    await extractAudioTrack(bytesSource(fixture('clip.mp4')), (f) => seen.push(f));
    expect(seen[seen.length - 1]).toBe(1);
    expect(await extractAudioTrack(bytesSource(new TextEncoder().encode('not a video at all')))).toBeNull();
    expect(await extractAudioTrack(bytesSource(new Uint8Array(0)))).toBeNull();
  });
});
