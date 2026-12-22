import { describe, expect, it, vi } from 'vitest';
import type { NoiseFallback, NoiseStatus } from '@shared/calls/noise/mode';
import { OutgoingMic } from './outgoingMic';
import { NoiseEngineError, type NoiseEngine } from './engine';

/** A track with what the class touches; `reads` = tracks that take their sound from it. */
function track(id: string, enabled = true): MediaStreamTrack {
  return { id, kind: 'audio', enabled, readyState: 'live', stop: vi.fn() } as unknown as MediaStreamTrack;
}

interface Start {
  source: MediaStreamTrack;
  muted: boolean;
  signal: AbortSignal;
  fail: (reason: NoiseFallback, detail?: string) => void;
  engine: NoiseEngine & { track: MediaStreamTrack; muted: boolean; disposed: boolean };
  ready: () => Promise<void>;
  refuse: (reason: NoiseFallback) => Promise<void>;
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function rig(mode: 'standard' | 'strong' = 'standard') {
  const sent: Array<MediaStreamTrack | null> = [];
  const statuses: NoiseStatus[] = [];
  const starts: Start[] = [];
  const mic = new OutgoingMic(
    {
      send: (t) => sent.push(t),
      onStatus: (s) => statuses.push(s),
      engine: (source, { muted, onFail, signal }) =>
        new Promise((resolve, reject) => {
          const n = starts.length + 1;
          const engine = {
            track: track(`clean-${n}`),
            muted,
            disposed: false,
            setMuted(on: boolean) {
              engine.muted = on;
            },
            dispose() {
              engine.disposed = true;
            },
          };
          starts.push({
            source, muted, signal, engine,
            fail: (reason, detail = '') => onFail(reason, detail),
            ready: () => (resolve(engine), settle()),
            refuse: (reason) => (reject(new NoiseEngineError(reason, reason)), settle()),
          });
        }),
    },
    mode,
  );
  /** Would anything that is on the wire make a sound? A cleaned track is silent when its source is off, too. */
  const audible = () => {
    const t = mic.track;
    if (!t || !t.enabled) return false;
    const from = starts.find((s) => s.engine.track === t);
    return from ? from.source.enabled && !from.engine.muted && !from.engine.disposed : true;
  };
  return { mic, sent, statuses, starts, audible };
}

describe('OutgoingMic', () => {
  it('Standard sends the microphone itself and builds nothing', () => {
    const { mic, sent, starts } = rig();
    const raw = track('mic');
    mic.setLive(true);
    mic.setSource(raw);
    expect(sent).toEqual([raw]);
    expect(starts).toHaveLength(0);
  });

  it('Strong: the microphone is sent at once, the cleaned one when it is ready; nothing runs before the call', async () => {
    const { mic, sent, starts, statuses } = rig('strong');
    const raw = track('mic');
    mic.setSource(raw);
    expect(starts).toHaveLength(0);
    mic.setLive(true);
    expect(mic.track).toBe(raw);
    expect(statuses.at(-1)).toMatchObject({ starting: true, active: 'standard' });
    await starts[0].ready();
    expect(sent).toEqual([raw, starts[0].engine.track]);
    expect(statuses.at(-1)).toEqual({ wanted: 'strong', active: 'strong', starting: false, fallback: null });
    expect(raw.stop).not.toHaveBeenCalled();
  });

  it('mute silences the source, the cleaned track and the audio thread', async () => {
    const { mic, starts, audible } = rig('strong');
    const raw = track('mic');
    mic.setSource(raw);
    mic.setLive(true);
    await starts[0].ready();
    expect(audible()).toBe(true);
    mic.setEnabled(false);
    expect([raw.enabled, starts[0].engine.track.enabled, starts[0].engine.muted]).toEqual([false, false, true]);
    mic.setEnabled(true);
    expect(audible()).toBe(true);
  });

  it('muted while Strong is starting: the cleaned track comes up muted', async () => {
    const { mic, starts, audible } = rig('strong');
    mic.setSource(track('mic'));
    mic.setLive(true);
    expect(starts[0].muted).toBe(false);
    mic.setEnabled(false);
    await starts[0].ready();
    expect(mic.track).toBe(starts[0].engine.track);
    expect(starts[0].engine.track.enabled).toBe(false);
    expect(starts[0].engine.muted).toBe(true);
    expect(audible()).toBe(false);
  });

  it('muted: nothing sent is ever audible — modes, another mic, a failure, whatever order', async () => {
    const { mic, sent, starts, audible } = rig('strong');
    mic.setSource(track('mic-1'));
    mic.setLive(true);
    await starts[0].ready();
    mic.setEnabled(false);
    const from = sent.length;
    const steps: Array<() => unknown> = [
      () => mic.setMode('standard'),
      () => mic.setMode('strong'),
      () => starts.at(-1)!.ready(),
      () => mic.setSource(track('mic-2', false)),
      () => starts.at(-1)!.ready(),
      () => starts.at(-1)!.fail('crashed'),
      () => mic.setMode('strong'),
      () => starts.at(-1)!.refuse('load'),
      () => mic.setLive(false),
      () => mic.setLive(true),
      () => starts.at(-1)!.ready(),
    ];
    for (const step of steps) {
      await step();
      expect(audible()).toBe(false);
    }
    expect(sent.length).toBeGreaterThan(from);
    expect(sent.slice(from).every((t) => t === null || !t.enabled)).toBe(true);
  });

  it('falls back to the microphone when Strong can’t start, and tries again when asked', async () => {
    const { mic, starts, statuses } = rig('strong');
    const raw = track('mic');
    mic.setSource(raw);
    mic.setLive(true);
    await starts[0].refuse('load');
    expect(mic.track).toBe(raw);
    expect(statuses.at(-1)).toEqual({ wanted: 'strong', active: 'standard', starting: false, fallback: 'load' });
    mic.setMode('strong');
    expect(starts).toHaveLength(2);
    await starts[1].ready();
    expect(statuses.at(-1)).toMatchObject({ active: 'strong', fallback: null });
  });

  it.each(['slow', 'crashed', 'suspended'] as const)('falls back in the middle of a call (%s): the microphone first, then the engine goes', async (reason) => {
    const { mic, starts, sent, statuses } = rig('strong');
    const raw = track('mic');
    mic.setSource(raw);
    mic.setLive(true);
    await starts[0].ready();
    starts[0].fail(reason);
    expect(sent.at(-1)).toBe(raw);
    expect(raw.enabled).toBe(true);
    expect(starts[0].engine.disposed).toBe(true);
    expect(statuses.at(-1)).toMatchObject({ active: 'standard', fallback: reason });
  });

  it('a newer choice wins over a start in flight, and frees it', async () => {
    const { mic, starts } = rig('strong');
    const raw = track('mic');
    mic.setSource(raw);
    mic.setLive(true);
    mic.setMode('standard');
    expect(starts[0].signal.aborted).toBe(true);
    await starts[0].ready();
    expect(mic.track).toBe(raw);
    expect(starts[0].engine.disposed).toBe(true);
    // A late failure of the old one says nothing about the new one.
    mic.setMode('strong');
    await starts[1].ready();
    starts[0].fail('crashed');
    expect(mic.status.active).toBe('strong');
  });

  it('many switches leave at most one engine, the end of the call none', async () => {
    const { mic, starts } = rig();
    mic.setSource(track('mic'));
    mic.setLive(true);
    for (let i = 0; i < 6; i++) {
      mic.setMode('strong');
      if (i % 2) await starts.at(-1)!.ready();
      mic.setMode('standard');
    }
    mic.setMode('strong');
    await starts.at(-1)!.ready();
    expect(starts.filter((s) => !s.engine.disposed && !s.signal.aborted)).toHaveLength(1);
    mic.close();
    await Promise.all(starts.map((s) => s.ready()));
    expect(starts.every((s) => s.engine.disposed)).toBe(true);
    expect(mic.track).toBeNull();
  });
});
