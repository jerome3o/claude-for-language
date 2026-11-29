import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createAudioPlayer,
  createMediaTrack,
  holdMic,
  isMicOpen,
  onStopAllPlayback,
  playbackGeneration,
  resetPlaybackBusForTests,
  stopAllPlayback,
  type AudioPlayer,
  type MediaTrack,
} from './audioPlayback';

/**
 * The playback bus (docs/AUDIO.md "Playback rules"). Jerome (Nov 2026): a scramble's answer kept playing
 * over the next exercise, and into the take when he tapped 🎤 Say it again. Moving on stops every player,
 * a clip still loading never plays, and while a recorder holds the microphone nothing starts.
 */

interface FakeAudio {
  src: string;
  paused: boolean;
  ended: boolean;
  currentTime: number;
  duration: number;
  loop: boolean;
  volume: number;
  preload: string;
  error: null;
  onplay: (() => void) | null;
  onpause: (() => void) | null;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  onloadedmetadata: (() => void) | null;
  ontimeupdate: (() => void) | null;
  play: () => Promise<void>;
  pause: () => void;
  removeAttribute: (name: string) => void;
  load: () => void;
  addEventListener: () => void;
  removeEventListener: () => void;
}

let created: FakeAudio[] = [];

function makeFakeAudio(): FakeAudio {
  const el: FakeAudio = {
    src: '',
    paused: true,
    ended: false,
    currentTime: 0,
    duration: 1,
    loop: false,
    volume: 1,
    preload: '',
    error: null,
    onplay: null,
    onpause: null,
    onended: null,
    onerror: null,
    onloadedmetadata: null,
    ontimeupdate: null,
    play: () => {
      el.paused = false;
      el.onplay?.();
      return Promise.resolve();
    },
    pause: () => {
      if (el.paused) return;
      el.paused = true;
      el.onpause?.();
    },
    removeAttribute: () => {
      el.src = '';
    },
    load: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  created.push(el);
  return el;
}

const players: AudioPlayer[] = [];
const tracks: MediaTrack[] = [];
const newPlayer = () => {
  const p = createAudioPlayer();
  players.push(p);
  return p;
};
const newTrack = (options?: Parameters<typeof createMediaTrack>[0]) => {
  const t = createMediaTrack(options);
  tracks.push(t);
  return t;
};

beforeEach(() => {
  created = [];
  resetPlaybackBusForTests();
  vi.stubGlobal('Audio', function Audio(this: unknown) {
    return makeFakeAudio();
  });
});

afterEach(() => {
  players.splice(0).forEach(p => p.dispose());
  tracks.splice(0).forEach(t => t.dispose());
  resetPlaybackBusForTests();
  vi.unstubAllGlobals();
});

describe('stopAllPlayback', () => {
  it('stops every playing player without firing onEnded (a sequence must not go on), and says onInterrupted', () => {
    const a = newPlayer();
    const b = newPlayer();
    const handlers = { onEnded: vi.fn(), onInterrupted: vi.fn() };
    a.play('https://x/answer.mp3', handlers);
    b.play('https://x/sentence.mp3');
    expect(created.every(el => !el.paused)).toBe(true);

    const before = playbackGeneration();
    stopAllPlayback('moved_on');
    expect(created.every(el => el.paused)).toBe(true);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(handlers.onInterrupted).toHaveBeenCalledTimes(1);
    expect(playbackGeneration()).toBe(before + 1);
  });

  it('drops a clip still on its way: the claim is no longer current', () => {
    const p = newPlayer();
    const id = p.claim(); // the TTS is being fetched
    stopAllPlayback('moved_on');
    expect(p.isCurrent(id)).toBe(false);
  });

  it('pauses a media track (onPause fires) but never the ambient music bed', () => {
    const voice = newTrack();
    const music = newTrack({ ambient: true, loop: true });
    const onPause = vi.fn();
    voice.load('https://x/voice.mp3', { onPause });
    music.load('https://x/music.mp3');
    void voice.play();
    void music.play();
    stopAllPlayback('moved_on');
    expect(voice.isPaused()).toBe(true);
    expect(onPause).toHaveBeenCalled();
    expect(music.isPaused()).toBe(false);
  });

  it('runs the listeners (a conversation, the device voice) with the reason', () => {
    const seen: string[] = [];
    const off = onStopAllPlayback(r => seen.push(r));
    stopAllPlayback('left');
    off();
    stopAllPlayback('left');
    expect(seen).toEqual(['left']);
  });
});

describe('holdMic', () => {
  it('stops what plays and keeps everything quiet until the take ends', async () => {
    const p = newPlayer();
    p.play('https://x/scramble-answer.mp3');
    const release = holdMic();
    expect(isMicOpen()).toBe(true);
    expect(created[0].paused).toBe(true);

    // An auto-play queued before the tap: nothing reaches the speaker, and the clip "ends" unheard.
    const onEnded = vi.fn();
    const onPlay = vi.fn();
    p.play('https://x/late.mp3', { onEnded, onPlay });
    await Promise.resolve();
    expect(onPlay).not.toHaveBeenCalled();
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(created[0].paused).toBe(true);

    const track = newTrack();
    track.load('https://x/voice-message.webm');
    expect(await track.play()).toBe(false);

    release();
    release(); // idempotent
    expect(isMicOpen()).toBe(false);
    p.play('https://x/after.mp3');
    expect(created[0].paused).toBe(false);
    expect(await track.play()).toBe(true);
  });

  it('two holds (Record again before the last recorder let go): quiet until both are released', () => {
    const first = holdMic();
    const second = holdMic();
    first();
    expect(isMicOpen()).toBe(true);
    second();
    expect(isMicOpen()).toBe(false);
  });
});
