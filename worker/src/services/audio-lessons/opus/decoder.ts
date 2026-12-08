/**
 * libopus's decoder in the Worker (docs/AUDIO_LESSONS.md "Lesson clips"): the WebAssembly module of
 * the npm package `opus-decoder` 0.7.12 (opus-decoder.wasm, LICENSE.md), imported PRECOMPILED —
 * Workers may not compile WebAssembly from bytes at run time — and driven by this small glue instead
 * of the package's own JavaScript (which compiles at run time). The module's imports / exports are
 * Emscripten's minified names, checked against the package's EmscriptenWasm.js:
 *
 *   imports a.a cos · a.b proc_exit · a.c keepalive_clear · a.d abort · a.e setitimer · a.f resize_heap
 *   exports g memory · h init · i opus_frame_decoder_create · j malloc ·
 *           k opus_frame_decode_float_deinterleaved · l opus_frame_decoder_destroy · m free
 *
 * One WebAssembly instance per isolate (`runtimeFor`); one decoder per clip inside it, destroyed after.
 */
import opusWasm from './opus-decoder.wasm';

/** Output rates libopus decodes to natively. */
export type OpusRate = 8000 | 12000 | 16000 | 24000 | 48000;

interface OpusExports {
  g: WebAssembly.Memory;
  h: () => void;
  i: (rate: number, channels: number, streams: number, coupled: number, mapping: number, preSkip: number, forceStereo: number) => number;
  j: (bytes: number) => number;
  k: (decoder: number, input: number, length: number, output: number) => number;
  l: (decoder: number) => void;
  m: (ptr: number) => void;
}

/** The largest Opus packet we accept (120 ms at 256 kb/s per channel, as the package sizes it). */
const MAX_PACKET_BYTES = 32000 * 0.12 * 2;
/** Samples per channel of the longest packet (120 ms at 48 kHz). */
const MAX_PACKET_SAMPLES = 120 * 48;

export class OpusDecodeError extends Error {}

export interface OpusDecoder {
  /** One packet → its samples (channel 0, i.e. mono / the left channel), float −1…1. A broken packet → silence of 0 samples. */
  decode(packet: Uint8Array): Float32Array;
  free(): void;
}

interface OpusRuntime {
  x: OpusExports;
  /** One packet in / one packet's samples out, shared by every decoder (decode() is synchronous). */
  input: number;
  output: number;
}

/**
 * ONE instance per isolate per module: its memory is a fixed 28 MB (Emscripten built it without
 * growth), so an instance per clip would pile up far past a Worker's 128 MB before the GC caught up.
 * Decoders are created and destroyed inside it.
 */
const runtimes = new WeakMap<WebAssembly.Module, OpusRuntime>();

function runtimeFor(module: WebAssembly.Module): OpusRuntime {
  const known = runtimes.get(module);
  if (known) return known;
  const fail = (what: string) => () => {
    throw new OpusDecodeError(what);
  };
  const instance = new WebAssembly.Instance(module, {
    a: {
      a: Math.cos,
      b: fail('opus: exit'),
      c: () => {},
      d: fail('opus: abort'),
      e: () => 0,
      // The module's memory never grows (Emscripten's resize_heap answers no).
      f: () => 0,
    },
  });
  const x = instance.exports as unknown as OpusExports;
  x.h();
  const rt = { x, input: x.j(MAX_PACKET_BYTES), output: x.j(4 * 2 * MAX_PACKET_SAMPLES) };
  runtimes.set(module, rt);
  return rt;
}

/** A decoder for a mono or stereo stream (mapping family 0), output at `rate`, channel 0 only. Free it when done. */
export function createOpusDecoder(rate: OpusRate, channels: 1 | 2, module: WebAssembly.Module = opusWasm): OpusDecoder {
  const { x, input, output } = runtimeFor(module);
  const mapping = x.j(2);
  new Uint8Array(x.g.buffer).set(channels === 2 ? [0, 1] : [0], mapping);
  const decoder = x.i(rate, channels, 1, channels - 1, mapping, 0, 0);
  if (!decoder) {
    x.m(mapping);
    throw new OpusDecodeError('opus: could not create the decoder');
  }
  let freed = false;
  return {
    decode(packet) {
      if (freed) throw new OpusDecodeError('opus: decoder freed');
      if (packet.length === 0 || packet.length > MAX_PACKET_BYTES) return new Float32Array(0);
      new Uint8Array(x.g.buffer).set(packet, input);
      const n = x.k(decoder, input, packet.length, output);
      if (n <= 0) return new Float32Array(0);
      // Deinterleaved: channel 0 is the first n floats.
      return new Float32Array(x.g.buffer, output, n).slice();
    },
    free() {
      if (freed) return;
      freed = true;
      x.l(decoder);
      x.m(decoder);
      x.m(mapping);
    },
  };
}
