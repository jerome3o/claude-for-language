/**
 * Runs the noise-cancelling AudioWorklet between my mic and what is sent (docs/VIDEO_CALLS.md "Noise
 * cancellation"). Everything is ours and same-origin: the worklet script and a 94 KB weights file, fetched the
 * first time Strong is used (and precached by the service worker). No WebAssembly, no third party.
 *
 * The source track is only READ here — never cloned, stopped or changed.
 */
import type { NoiseFallback } from '@shared/calls/noise/mode';
import workletUrl from './denoise.worklet.ts?worker&url';
import weightsUrl from '@shared/data/noise/gtcrn.bin?url';
import type { WorkletReport } from './denoise.worklet';

export class NoiseEngineError extends Error {
  constructor(readonly reason: NoiseFallback, detail: string) {
    super(detail);
  }
}

export interface NoiseEngine {
  /** The cleaned mic. */
  readonly track: MediaStreamTrack;
  setMuted(muted: boolean): void;
  /** Stop and free everything (not the source track). */
  dispose(): void;
}

export type NoiseEngineFactory = (
  source: MediaStreamTrack,
  opts: { muted: boolean; onFail: (reason: NoiseFallback, detail: string) => void; signal: AbortSignal },
) => Promise<NoiseEngine>;

/** The network is built for 48 kHz in a browser (16 / 32 kHz are for the phone app). */
const RATE = 48000;
const START_TIMEOUT_MS = 8000;
/** More work than this per second of sound, twice running = too slow. */
const BUSY_LIMIT_MS = 600;
/** The sound fell this far behind the clock within a second, twice running = too slow. */
const BEHIND_LIMIT_MS = 200;
/** A paused audio engine gets this long to come back. */
const RESUME_MS = 1500;
/** No sign of life from the audio thread for this long = stopped. */
const SILENT_MS = 5000;

let weights: Promise<ArrayBuffer> | null = null;

/** Fetch the model (once). A failed fetch is forgotten, so the next try asks again. */
export function loadNoiseWeights(): Promise<ArrayBuffer> {
  weights ??= fetch(weightsUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`weights: HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .catch((err) => {
      weights = null;
      throw err;
    });
  return weights;
}

/** Is there anything to run it on? */
export function noiseEngineSupported(): boolean {
  return typeof AudioContext !== 'undefined' && typeof AudioWorkletNode !== 'undefined' && typeof MediaStreamAudioDestinationNode !== 'undefined';
}

export const createNoiseEngine: NoiseEngineFactory = async (source, { muted, onFail, signal }) => {
  if (!noiseEngineSupported()) throw new NoiseEngineError('unsupported', 'no AudioWorklet');
  let ctx: AudioContext;
  try {
    ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
  } catch (err) {
    throw new NoiseEngineError('unsupported', String(err));
  }
  let node: AudioWorkletNode | null = null;
  let input: MediaStreamAudioSourceNode | null = null;
  let output: MediaStreamAudioDestinationNode | null = null;
  let watch: ReturnType<typeof setInterval> | null = null;
  let resuming: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (watch) clearInterval(watch);
    if (resuming) clearTimeout(resuming);
    ctx.onstatechange = null;
    if (node) {
      node.port.postMessage({ type: 'stop' });
      node.port.onmessage = null;
      node.onprocessorerror = null;
      node.disconnect();
    }
    input?.disconnect();
    output?.stream.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => {});
  };

  try {
    const bytes = await Promise.all([loadNoiseWeights(), ctx.audioWorklet.addModule(workletUrl)])
      .then(([b]) => b)
      .catch((err) => {
        throw new NoiseEngineError('load', String(err));
      });
    if (signal.aborted) throw new NoiseEngineError('load', 'aborted');
    try {
      input = ctx.createMediaStreamSource(new MediaStream([source]));
    } catch (err) {
      // Firefox: a mic that runs at another rate than the context.
      throw new NoiseEngineError('unsupported', String(err));
    }
    node = new AudioWorkletNode(ctx, 'call-denoise', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: { weights: bytes.slice(0), muted },
    });
    output = new MediaStreamAudioDestinationNode(ctx, { channelCount: 1 });

    let started = false;
    let lastSign = Date.now();
    let strikes = 0;
    let missed = 0;
    let settle: (err: NoiseEngineError | null) => void = () => {};
    const ready = new Promise<void>((resolve, reject) => {
      settle = (err) => (err ? reject(err) : resolve());
    });
    const failed = (reason: NoiseFallback, detail: string) => {
      if (disposed) return;
      if (!started) settle(new NoiseEngineError(reason, detail));
      else onFail(reason, detail);
    };
    node.onprocessorerror = () => failed('crashed', 'processor error');
    node.port.onmessage = (e: MessageEvent<WorkletReport>) => {
      lastSign = Date.now();
      missed = 0;
      const m = e.data;
      if (m.type === 'ready') settle(null);
      else if (m.type === 'failed') failed('crashed', m.detail ?? '');
      else {
        strikes = (m.busy ?? 0) > BUSY_LIMIT_MS || (m.behind ?? 0) > BEHIND_LIMIT_MS ? strikes + 1 : 0;
        if (strikes >= 2) failed('slow', `busy ${m.busy} ms/s, behind ${m.behind} ms`);
      }
    };
    input.connect(node);
    node.connect(output);

    if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, RESUME_MS))]);
    if ((ctx.state as AudioContextState) !== 'running') throw new NoiseEngineError('suspended', `context ${ctx.state}`);
    const timer = setTimeout(() => settle(new NoiseEngineError('load', 'no sound within 8 s')), START_TIMEOUT_MS);
    try {
      await ready;
    } finally {
      clearTimeout(timer);
    }
    if (signal.aborted) throw new NoiseEngineError('load', 'aborted');
    started = true;
    lastSign = Date.now();

    ctx.onstatechange = () => {
      if (disposed) return;
      if (ctx.state === 'running') {
        if (resuming) clearTimeout(resuming);
        resuming = null;
        lastSign = Date.now();
        return;
      }
      if (ctx.state === 'closed') return failed('suspended', 'context closed');
      void ctx.resume().catch(() => {});
      resuming ??= setTimeout(() => {
        resuming = null;
        if (ctx.state !== 'running') failed('suspended', `context ${ctx.state}`);
      }, RESUME_MS);
    };
    // Two looks in a row without a sign of life (one alone may be this page waking up late).
    watch = setInterval(() => {
      if (Date.now() - lastSign < SILENT_MS) return;
      if (++missed >= 2) failed('suspended', 'the audio thread went quiet');
    }, 1000);

    const active = node;
    return {
      track: output.stream.getAudioTracks()[0],
      setMuted: (on) => active.port.postMessage({ type: 'mute', on }),
      dispose,
    };
  } catch (err) {
    dispose();
    throw err instanceof NoiseEngineError ? err : new NoiseEngineError('load', String(err));
  }
};
