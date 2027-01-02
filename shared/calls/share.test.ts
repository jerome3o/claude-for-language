import { describe, expect, it } from 'vitest';
import {
  displayCaptureOptions,
  myShareTile,
  myShareHint,
  shareSurfaceOf,
  shareAudioLine,
  shareAudioNote,
  shareAudioOf,
  sharingCardSub,
  theirShareSoundLabel,
  SHARE_AUDIO_NOTE_LAB,
  SHARE_AUDIO_NOTE_WEB,
  SHARE_AUDIO_ON,
} from './share';

describe('share: asking for the sound', () => {
  it('asks for the tab / system sound, keeps it playing for the sharer, no voice processing', () => {
    const o = displayCaptureOptions();
    expect(o.audio).toEqual({ suppressLocalAudioPlayback: false, restrictOwnAudio: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    expect(o.systemAudio).toBe('include');
    expect(o.preferCurrentTab).toBe(false);
    expect(o.selfBrowserSurface).toBe('exclude');
    expect(o.video.frameRate.ideal).toBe(15);
  });

  it('a browser that can\'t keep the call out of the computer\'s sound offers only a tab\'s: no echo', () => {
    const o = displayCaptureOptions(true, false);
    expect(o.systemAudio).toBe('exclude');
    expect(o.audio).toBeTruthy();
  });

  it('the retry for a browser that refuses an audio request asks for the picture only', () => {
    const o = displayCaptureOptions(false);
    expect(o.audio).toBe(false);
    expect(o.systemAudio).toBeUndefined();
  });
});

describe('share: the sound note', () => {
  it('no audio track → a note that says how to share sound', () => {
    expect(shareAudioOf(0)).toBe('none');
    expect(shareAudioOf(1)).toBe('shared');
    expect(shareAudioNote('none', 'web')).toBe(SHARE_AUDIO_NOTE_WEB);
    expect(shareAudioNote('none', 'web')).toContain('Also share tab audio');
    expect(shareAudioNote('none', 'lab')).toBe(SHARE_AUDIO_NOTE_LAB);
    expect(shareAudioNote('shared', 'web')).toBeNull();
    expect(shareAudioNote('shared', 'lab')).toBeNull();
    expect(shareAudioLine('shared', 'web')).toBe(SHARE_AUDIO_ON);
    expect(shareAudioLine('none', 'lab')).toBe(SHARE_AUDIO_NOTE_LAB);
  });
});

describe('share: what the sharer sees', () => {
  it('round 7: my share is visible by default (a tab, a window, a browser that doesn’t say)', () => {
    for (const surface of ['browser', 'window', 'unknown'] as const) expect(myShareTile({ annotating: false, shown: null, surface })).toBe('full');
  });
  it('a whole screen starts as the card (it would mirror itself); Show it here shows it anyway', () => {
    expect(myShareTile({ annotating: false, shown: null, surface: 'monitor' })).toBe('card');
    expect(myShareTile({ annotating: false, shown: true, surface: 'monitor' })).toBe('full');
  });
  it('Hide my screen collapses it to the card; drawing always shows it', () => {
    expect(myShareTile({ annotating: false, shown: false, surface: 'browser' })).toBe('card');
    expect(myShareTile({ annotating: true, shown: false, surface: 'browser' })).toBe('full');
    expect(myShareTile({ annotating: true, shown: null, surface: 'monitor' })).toBe('full');
  });
  it('the browser’s displaySurface', () => {
    expect(shareSurfaceOf('browser')).toBe('browser');
    expect(shareSurfaceOf('monitor')).toBe('monitor');
    expect(shareSurfaceOf('application')).toBe('unknown');
    expect(shareSurfaceOf(undefined)).toBe('unknown');
    expect(myShareHint('Jerome Swannack')).toBe('Jerome sees this — draw or type on it, you both see it');
    expect(myShareHint(null)).toBe('The other person sees this — draw or type on it, you both see it');
  });
  it('words', () => {
    expect(sharingCardSub('Jerome Swannack')).toBe('Jerome sees it on their screen.');
    expect(sharingCardSub('  ')).toBe('The other person sees it on their screen.');
    expect(sharingCardSub(null)).toBe('The other person sees it on their screen.');
    expect(theirShareSoundLabel('Minghui Li', true)).toBe('🔊 Sound from Minghui’s screen');
    expect(theirShareSoundLabel('', true)).toBe('🔊 Sound from the shared screen');
    expect(theirShareSoundLabel('Minghui', false)).toBeNull();
  });
});
