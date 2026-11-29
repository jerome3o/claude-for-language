/**
 * docs/AUDIO.md "Playback rules" — Jerome (Nov 2026): "the answer is playing … I tap record to practise
 * speaking (🎤 Say it again), the audio keeps playing and gets picked up by the recording." Every take goes
 * through useAudioRecorder: starting one stops all app playback and nothing plays until the take ends.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAudioRecorder } from './useAudio';
import { createAudioPlayer, isMicOpen, resetPlaybackBusForTests } from '../utils/audioPlayback';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeRecorder {
  state = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['x']) });
    this.onstop?.();
  }
}

const paused: boolean[] = [];
let recorder: ReturnType<typeof useAudioRecorder> | null = null;
function Probe() {
  recorder = useAudioRecorder();
  return null;
}

describe('a take holds the microphone', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    resetPlaybackBusForTests();
    paused.length = 0;
    vi.stubGlobal('Audio', function Audio(this: unknown) {
      const el = {
        paused: true, src: '', onplay: null as null | (() => void), onended: null, onerror: null,
        play() { el.paused = false; paused[0] = false; return Promise.resolve(); },
        pause() { el.paused = true; paused[0] = true; },
        removeAttribute() {}, load() {}, addEventListener() {}, removeEventListener() {},
        currentTime: 0, duration: 1, error: null,
      };
      return el;
    });
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    vi.stubGlobal('AudioContext', class {
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { fftSize: 0, frequencyBinCount: 4, getByteFrequencyData() {} }; }
      close() { return Promise.resolve(); }
    });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop() {} }] }) },
    });
    host = document.createElement('div');
    root = createRoot(host);
    act(() => root.render(<Probe />));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    resetPlaybackBusForTests();
  });

  it('stops the answer playing, keeps everything quiet while recording, and lets go at Stop', async () => {
    const player = createAudioPlayer();
    player.play('https://x/scramble-answer.mp3');
    expect(paused[0]).toBe(false);

    await act(async () => { await recorder!.startRecording(); });
    expect(paused[0]).toBe(true);
    expect(isMicOpen()).toBe(true);

    act(() => recorder!.stopRecording());
    expect(isMicOpen()).toBe(false);
    player.dispose();
  });

  it('a microphone that fails to open lets go at once', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) },
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => { await recorder!.startRecording(); });
    expect(isMicOpen()).toBe(false);
  });
});
