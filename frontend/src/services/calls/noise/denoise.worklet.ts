/**
 * The audio-thread half of "Strong" noise cancellation (docs/VIDEO_CALLS.md "Noise cancellation"): my mic in, the
 * cleaned mic out, ≈ 30 ms later (shared/calls/noise/canceller.ts). Bundled on its own (`?worker&url`) and loaded
 * only when Strong is chosen.
 *
 * Mute: while muted it writes zeros and forgets what it heard — an extra lock behind the two tracks' own `enabled`
 * (outgoingMic.ts). An error in the network also means zeros from here on, and a `failed` message: the page then
 * goes back to the standard track.
 */
import { NoiseCanceller } from '@shared/calls/noise/canceller';

interface WorkletPort {
  postMessage(m: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
}
declare class AudioWorkletProcessor {
  readonly port: WorkletPort;
}
declare function registerProcessor(name: string, ctor: unknown): void;
declare const sampleRate: number;
declare const currentTime: number;

const BLOCK = 128;
/** A report to the page this often (also its sign of life). */
const REPORT_S = 1;

export interface WorkletReport {
  type: 'ready' | 'load' | 'failed';
  /** Milliseconds of work per 1000 ms of sound. */
  busy?: number;
  /** Milliseconds of wall clock that passed without sound being made, since the last report. */
  behind?: number;
  detail?: string;
}

class DenoiseProcessor extends AudioWorkletProcessor {
  private net: NoiseCanceller | null = null;
  private muted: boolean;
  private stopped = false;
  private readonly silence = new Float32Array(BLOCK);
  private busyMs = 0;
  private said = false;
  private sinceTime = 0;
  private sinceWall = 0;

  constructor(options: { processorOptions: { weights: ArrayBuffer; muted: boolean } }) {
    super();
    this.muted = options.processorOptions.muted;
    this.port.onmessage = (e) => {
      const m = e.data as { type: 'mute'; on: boolean } | { type: 'stop' };
      if (m.type === 'stop') this.stopped = true;
      else if (m.on !== this.muted) {
        this.muted = m.on;
        this.net?.reset();
      }
    };
    try {
      this.net = new NoiseCanceller(new Float32Array(options.processorOptions.weights), sampleRate, BLOCK);
      // Run the network a few times before anyone listens, so the compiler has seen it.
      const warm = new Float32Array(BLOCK);
      for (let i = 0; i < 6 * 20; i++) this.net.process(this.silence, warm);
      this.net.reset();
    } catch (err) {
      this.fail(err);
    }
  }

  private fail(err: unknown): void {
    this.net = null;
    this.port.postMessage({ type: 'failed', detail: String(err).slice(0, 120) } satisfies WorkletReport);
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0]?.[0];
    if (this.stopped) return false;
    if (!out) return true;
    if (!this.net || this.muted) {
      out.fill(0);
    } else {
      const heard = inputs[0]?.[0];
      const from = Date.now();
      try {
        this.net.process(heard && heard.length === BLOCK ? heard : this.silence, out);
      } catch (err) {
        out.fill(0);
        this.fail(err);
      }
      this.busyMs += Date.now() - from; // whole milliseconds, but right on average
    }
    this.report();
    return true;
  }

  private report(): void {
    const wall = Date.now();
    if (!this.said) {
      this.said = true;
      this.sinceTime = currentTime;
      this.sinceWall = wall;
      if (this.net) this.port.postMessage({ type: 'ready' } satisfies WorkletReport);
      return;
    }
    const played = currentTime - this.sinceTime;
    if (played < REPORT_S) return;
    this.port.postMessage({
      type: 'load',
      busy: Math.round(this.busyMs / played),
      behind: Math.round(wall - this.sinceWall - played * 1000),
    } satisfies WorkletReport);
    this.busyMs = 0;
    this.sinceTime = currentTime;
    this.sinceWall = wall;
  }
}

registerProcessor('call-denoise', DenoiseProcessor);
