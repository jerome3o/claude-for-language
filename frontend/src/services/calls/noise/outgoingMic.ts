/**
 * What the other person hears of my microphone (docs/VIDEO_CALLS.md "Noise cancellation").
 *
 * The call has ONE microphone track, the standard one from getUserMedia: the recorder, the word pop-ups, the
 * games' English check and the structure listener all read it. This class decides what goes on the wire: that
 * same track (Standard), or a cleaned copy made from it (Strong).
 *
 * - **Mute** (`setEnabled(false)`) switches the standard track off — so nothing that reads it, the cleaner
 *   included, gets any sound — and the cleaned track, also one that is still being made, and the audio thread
 *   writes zeros. Whatever is or will be sent is silent, whichever of the three acts first.
 * - **The mic is never lost**: the standard track is sent until the cleaned one really makes sound, and again the
 *   moment anything goes wrong.
 * - It never stops the standard track; the call does that. `close()` frees everything else.
 */
import { NOISE_OFF_STATUS, type NoiseFallback, type NoiseMode, type NoiseStatus } from '@shared/calls/noise/mode';
import { createNoiseEngine, NoiseEngineError, type NoiseEngine, type NoiseEngineFactory } from './engine';

export interface OutgoingMicOptions {
  /** Put this track on the wire (PeerLink.setAudioTrack). */
  send: (track: MediaStreamTrack | null) => void;
  onStatus?: (status: NoiseStatus) => void;
  /** Details for the connection log (why it fell back). */
  onDetail?: (detail: string) => void;
  engine?: NoiseEngineFactory;
}

export class OutgoingMic {
  private source: MediaStreamTrack | null = null;
  private engine: NoiseEngine | null = null;
  /** The start in flight: a newer choice, another mic or the end of the call aborts it. */
  private starting: AbortController | null = null;
  private sent: MediaStreamTrack | null = null;
  private live = false;
  private statusNow: NoiseStatus;

  constructor(private readonly opts: OutgoingMicOptions, mode: NoiseMode = 'standard') {
    this.statusNow = { ...NOISE_OFF_STATUS, wanted: mode };
  }

  get status(): NoiseStatus {
    return this.statusNow;
  }

  /** The track to send now (a new peer link starts with it). */
  get track(): MediaStreamTrack | null {
    return this.sent;
  }

  /** Nothing is cleaned before the call starts (nobody listens); from here on Strong runs when chosen. */
  setLive(live: boolean): void {
    if (this.live === live) return;
    this.live = live;
    if (live) this.start();
    else {
      this.drop();
      this.setStatus({ active: 'standard', starting: false, fallback: null });
      this.put(this.source);
    }
  }

  /** The microphone opened, was swapped, or went (null). It is sent at once; Strong follows when it is ready. */
  setSource(track: MediaStreamTrack | null): void {
    this.drop();
    this.source = track;
    this.put(track);
    this.setStatus({ active: 'standard', starting: false, fallback: null });
    this.start();
  }

  setMode(mode: NoiseMode): void {
    if (mode === this.statusNow.wanted && (mode === 'standard' || this.engine || this.starting)) return;
    this.drop();
    this.put(this.source);
    this.setStatus({ wanted: mode, active: 'standard', starting: false, fallback: null });
    this.start();
  }

  /** Mute (false) / unmute (true). */
  setEnabled(on: boolean): void {
    if (this.source) this.source.enabled = on;
    if (this.engine) {
      this.engine.track.enabled = on;
      this.engine.setMuted(!on);
    }
  }

  close(): void {
    this.live = false;
    this.drop();
    this.source = null;
    this.sent = null;
  }

  private start(): void {
    const source = this.source;
    if (!this.live || !source || this.statusNow.wanted !== 'strong' || this.starting || this.engine) return;
    const abort = new AbortController();
    this.starting = abort;
    this.setStatus({ starting: true, fallback: null });
    const make = this.opts.engine ?? createNoiseEngine;
    void make(source, {
      muted: !source.enabled,
      signal: abort.signal,
      onFail: (reason, detail) => {
        if (this.starting === abort || (this.engine && this.owner === abort)) this.fallBack(reason, detail);
      },
    }).then(
      (engine) => {
        if (abort.signal.aborted || this.starting !== abort) return engine.dispose();
        this.starting = null;
        this.owner = abort;
        this.engine = engine;
        // Muted meanwhile? The cleaned track takes the standard one's state before it is sent.
        engine.track.enabled = source.enabled;
        engine.setMuted(!source.enabled);
        this.put(engine.track);
        this.setStatus({ active: 'strong', starting: false, fallback: null });
      },
      (err: unknown) => {
        if (abort.signal.aborted || this.starting !== abort) return;
        this.fallBack(err instanceof NoiseEngineError ? err.reason : 'load', err instanceof Error ? err.message : String(err));
      },
    );
  }

  /** Which start the running engine came from (a late failure of an older one is ignored). */
  private owner: AbortController | null = null;

  private fallBack(reason: NoiseFallback, detail: string): void {
    this.drop();
    this.put(this.source);
    this.opts.onDetail?.(detail.slice(0, 160));
    this.setStatus({ active: 'standard', starting: false, fallback: reason });
  }

  private drop(): void {
    this.starting?.abort();
    this.starting = null;
    this.owner = null;
    const engine = this.engine;
    this.engine = null;
    if (!engine) return;
    // The standard track goes on the wire before the cleaned one ends, so there is no gap.
    this.put(this.source);
    engine.dispose();
  }

  private put(track: MediaStreamTrack | null): void {
    if (this.sent === track) return;
    this.sent = track;
    this.opts.send(track);
  }

  private setStatus(patch: Partial<NoiseStatus>): void {
    const next = { ...this.statusNow, ...patch };
    const old = this.statusNow;
    if (next.wanted === old.wanted && next.active === old.active && next.starting === old.starting && next.fallback === old.fallback) return;
    this.statusNow = next;
    this.opts.onStatus?.(next);
  }
}
