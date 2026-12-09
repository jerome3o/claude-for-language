/**
 * Lesson clips (docs/AUDIO_LESSONS.md "Lesson clips"): a recorded lesson piece cut, decoded (libopus
 * WebAssembly), levelled and encoded as a lesson-format MP3. The fixtures are SYNTHETIC — a 440 Hz
 * tone encoded as Opus by ffmpeg (WebM like Chrome's MediaRecorder, Ogg like the Lab app) — no
 * recording of anyone is in the repo.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { checkClipFormat, LESSON_MP3, parseMp3Frames } from '../audio-lessons/mp3';
import {
  CLIP_TARGET_DBFS,
  cutRecordingToMp3,
  decodeWindow,
  levelClip,
  oggOpusPackets,
  opusPacketSamples,
  recordingFormat,
  RecordingClipError,
  speechGain,
  webmOpusPackets,
  windowAudioMs,
} from '../audio-lessons/recorded-clip';
import { createOpusDecoder } from '../audio-lessons/opus/decoder';
import { syntheticWebm } from '../real-voices/webm-fixture';

const fixture = (name: string) => new Uint8Array(readFileSync(path.join(__dirname, 'fixtures', name)));
const WEBM = fixture('tone-440hz-3s.webm');
const OGG = fixture('tone-440hz-3s.ogg');

function rms(pcm: Float32Array): number {
  let s = 0;
  for (const v of pcm) s += v * v;
  return Math.sqrt(s / Math.max(1, pcm.length));
}

/** Zero crossings per second ≈ 2 × the frequency of a pure tone. */
function toneHz(pcm: Float32Array, rate = 24000): number {
  let z = 0;
  for (let i = 1; i < pcm.length; i++) if ((pcm[i - 1] < 0) !== (pcm[i] < 0)) z++;
  return z / 2 / (pcm.length / rate);
}

describe('recordingFormat', () => {
  it('reads the mime type, then the key', () => {
    expect(recordingFormat('audio/webm;codecs=opus', 'calls/c/p.webm')).toBe('webm');
    expect(recordingFormat('audio/ogg', null)).toBe('ogg');
    expect(recordingFormat(null, 'calls/c/p.ogg')).toBe('ogg');
    expect(recordingFormat('audio/mp4', 'calls/c/p.m4a')).toBe('unsupported');
  });
});

describe('opusPacketSamples', () => {
  it('counts a packet from its TOC byte', () => {
    expect(opusPacketSamples(new Uint8Array([0xf8, 0xff, 0xfe]))).toBe(960); // CELT FB 20 ms, one frame
    expect(opusPacketSamples(new Uint8Array([(1 << 3) | 1, 0]))).toBe(1920); // SILK NB 20 ms, two frames
    expect(opusPacketSamples(new Uint8Array([(31 << 3) | 3, 3]))).toBe(2880); // CELT 20 ms × 3 (code 3)
    expect(opusPacketSamples(new Uint8Array([]))).toBe(0);
  });
});

describe('Opus packets', () => {
  it('reads a WebM piece (one block = one packet, timed)', () => {
    const s = webmOpusPackets(WEBM);
    expect(s.channels).toBe(1);
    expect(s.packets.length).toBeGreaterThan(140);
    expect(Math.abs(s.packets[11].ms - s.packets[10].ms - 20)).toBeLessThanOrEqual(1);
  });

  it('reads an Ogg piece, timed from the sample counts', () => {
    const s = oggOpusPackets(OGG);
    expect(s.channels).toBe(1);
    expect(s.packets.length).toBeGreaterThan(140);
    expect(s.packets[50].ms).toBeCloseTo(50 * 20 - 312 / 48, 0);
  });

  it('refuses what is not WebM / Ogg', () => {
    expect(() => webmOpusPackets(new Uint8Array([1, 2, 3, 4]))).toThrow(RecordingClipError);
    expect(() => oggOpusPackets(new Uint8Array(40))).toThrow(RecordingClipError);
  });
});

describe('the Opus decoder (WebAssembly)', () => {
  it('decodes a packet at 24 kHz', () => {
    const s = webmOpusPackets(WEBM);
    const d = createOpusDecoder(24000, 1);
    const pcm = d.decode(s.packets[10].data);
    d.free();
    expect(pcm.length).toBe(480); // 20 ms at 24 kHz
  });

  it('decodes the tone in a window', () => {
    for (const s of [webmOpusPackets(WEBM), oggOpusPackets(OGG)]) {
      const pcm = decodeWindow(s, 1000, 2000);
      expect(pcm.length).toBeGreaterThan(23000);
      expect(pcm.length).toBeLessThanOrEqual(24000);
      expect(toneHz(pcm)).toBeGreaterThan(420);
      expect(toneHz(pcm)).toBeLessThan(460);
      // lavfi sine (amplitude 1/8) at −12 dB: RMS ≈ 0.125 × 0.25 × 0.707 ≈ 0.022.
      expect(rms(pcm)).toBeGreaterThan(0.016);
      expect(rms(pcm)).toBeLessThan(0.028);
    }
  });

  it('one instance per isolate: hundreds of decoders made and freed in it (its memory is a fixed 28 MB)', () => {
    const packet = webmOpusPackets(WEBM).packets[10].data;
    for (let i = 0; i < 500; i++) {
      const d = createOpusDecoder(24000, 1);
      expect(d.decode(packet).length).toBe(480);
      d.free();
    }
  });

  it('a window with no audio is empty', () => {
    expect(decodeWindow(webmOpusPackets(WEBM), 10_000, 12_000).length).toBe(0);
  });

  it('windowAudioMs (the dry run, no decoding) is exactly the length decodeWindow gives (the render)', () => {
    for (const s of [webmOpusPackets(WEBM), oggOpusPackets(OGG)]) {
      for (const [from, to] of [[0, 1000], [500, 2500], [2800, 4000], [2990, 3500], [10_000, 12_000], [0, 3000]]) {
        expect(windowAudioMs(s, from, to)).toBeCloseTo(decodeWindow(s, from, to).length / 24, 6);
      }
    }
  });
});

describe('levelling', () => {
  it('brings speech to the target level and keeps peaks under 0 dBFS', () => {
    const quiet = new Float32Array(24000).map((_, i) => 0.02 * Math.sin((2 * Math.PI * 200 * i) / 24000));
    levelClip(quiet);
    const db = 20 * Math.log10(rms(quiet.subarray(2000, 22000)));
    expect(db).toBeGreaterThan(CLIP_TARGET_DBFS - 1);
    expect(db).toBeLessThan(CLIP_TARGET_DBFS + 1);
    expect(Math.max(...quiet.map(Math.abs))).toBeLessThan(1);
    // Faded in and out.
    expect(Math.abs(quiet[0])).toBe(0);
    expect(Math.abs(quiet[quiet.length - 1])).toBe(0);
  });

  it('never boosts silence into hiss', () => {
    expect(speechGain(new Float32Array(24000))).toBe(1);
    const hiss = new Float32Array(24000).map(() => (Math.random() - 0.5) * 1e-4);
    expect(speechGain(hiss)).toBeLessThanOrEqual(Math.pow(10, 24 / 20) + 1e-9);
  });
});

describe('cutRecordingToMp3', () => {
  it('cuts a WebM piece into a lesson-format MP3', () => {
    const clip = cutRecordingToMp3(WEBM, 'webm', 500, 2500);
    const parsed = parseMp3Frames(clip.bytes);
    expect(checkClipFormat(parsed)).toBeNull();
    expect(parsed.format).toEqual(LESSON_MP3);
    expect(clip.ms).toBeGreaterThan(1900);
    // 2 s of 24 ms frames (+ the encoder's delay).
    expect(parsed.frames.length).toBeGreaterThanOrEqual(83);
    expect(parsed.frames.length).toBeLessThan(90);
  });

  it('cuts an Ogg piece', () => {
    const clip = cutRecordingToMp3(OGG, 'ogg', 0, 1000);
    expect(checkClipFormat(parseMp3Frames(clip.bytes))).toBeNull();
  });

  it('refuses an mp4 piece, an empty window and a reversed one', () => {
    expect(() => cutRecordingToMp3(WEBM, 'unsupported', 0, 1000)).toThrow(/WebM/);
    expect(() => cutRecordingToMp3(WEBM, 'webm', 20_000, 21_000)).toThrow(/no audio/);
    expect(() => cutRecordingToMp3(WEBM, 'webm', 2000, 1000)).toThrow(RecordingClipError);
  });

  it('a MediaRecorder-shaped piece (unknown-size clusters, silence frames) decodes to silence', () => {
    const clip = cutRecordingToMp3(syntheticWebm(6000), 'webm', 1000, 3000);
    expect(checkClipFormat(parseMp3Frames(clip.bytes))).toBeNull();
  });
});
