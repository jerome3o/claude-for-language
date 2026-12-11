import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LISTENING,
  changeListeningSpeed,
  clipRateFromKey,
  clipRateKeySuffix,
  dayKeysBetween,
  effectiveListeningTarget,
  listeningSpeedStepNote,
  listeningSpeedWords,
  nextListeningStep,
  normalizeListeningSpeed,
  pickListeningSpeedUpdate,
  playbackRateForClip,
  snapListeningTarget,
} from './listeningSpeed';
import { clipSpeedWords, pickClipChoice, snapClipSpeed } from '../tts/clipChoice';

describe('listening speed (a fraction of natural speech)', () => {
  it('snaps to the 1-point grid inside 50 % – 100 %', () => {
    expect(snapListeningTarget(0.6)).toBe(0.6);
    expect(snapListeningTarget(0.634)).toBe(0.63);
    expect(snapListeningTarget(0.3)).toBe(0.5);
    expect(snapListeningTarget(9)).toBe(1);
    expect(snapListeningTarget('0.75')).toBe(0.75);
    expect(snapListeningTarget('fast')).toBeNull();
    expect(snapListeningTarget(0.6 + 0.03)).toBe(0.63);
  });

  it('reads whatever is stored, never throws', () => {
    expect(normalizeListeningSpeed(null)).toEqual(DEFAULT_LISTENING);
    expect(normalizeListeningSpeed('{bad')).toEqual(DEFAULT_LISTENING);
    expect(normalizeListeningSpeed('{"target":0.7,"ramp":true,"ramp_max":0.9,"ramp_from":"2026-12-01"}')).toEqual({
      target: 0.7, ramp: true, ramp_max: 0.9, ramp_from: '2026-12-01',
    });
    expect(normalizeListeningSpeed({ target: 0.7, ramp: 'yes', ramp_from: 'tomorrow' })).toEqual({
      target: 0.7, ramp: false, ramp_max: 0.85, ramp_from: null,
    });
    // The ramp needs a target.
    expect(normalizeListeningSpeed({ target: null, ramp: true, ramp_from: '2026-12-01' })).toEqual(DEFAULT_LISTENING);
  });

  it('speeds up 3 points every 14 study days, capped at the max', () => {
    const s = { target: 0.6, ramp: true, ramp_max: 0.7, ramp_from: '2026-12-01' };
    expect(effectiveListeningTarget(s, '2026-12-01')).toBe(0.6);
    expect(effectiveListeningTarget(s, '2026-12-14')).toBe(0.6);
    expect(effectiveListeningTarget(s, '2026-12-15')).toBe(0.63);
    expect(effectiveListeningTarget(s, '2026-12-29')).toBe(0.66);
    expect(effectiveListeningTarget(s, '2027-01-12')).toBe(0.69);
    expect(effectiveListeningTarget(s, '2027-06-01')).toBe(0.7);
    expect(effectiveListeningTarget({ ...s, ramp: false }, '2027-06-01')).toBe(0.6);
    expect(effectiveListeningTarget(s, '2026-11-01')).toBe(0.6);
    // A max below the target never slows it down.
    expect(effectiveListeningTarget({ ...s, target: 0.8, ramp_max: 0.7 }, '2027-06-01')).toBe(0.8);
    expect(effectiveListeningTarget(DEFAULT_LISTENING, '2027-06-01')).toBeNull();
  });

  it('says when the next step comes', () => {
    const s = { target: 0.6, ramp: true, ramp_max: 0.7, ramp_from: '2026-12-01' };
    expect(nextListeningStep(s, '2026-12-01')).toEqual({ target: 0.63, in_days: 14 });
    expect(nextListeningStep(s, '2026-12-10')).toEqual({ target: 0.63, in_days: 5 });
    expect(nextListeningStep(s, '2026-12-15')).toEqual({ target: 0.66, in_days: 14 });
    expect(nextListeningStep(s, '2027-06-01')).toBeNull();
    expect(nextListeningStep({ ...s, ramp: false }, '2026-12-01')).toBeNull();
  });

  it('a change keeps what he hears now and restarts the count today', () => {
    const s = { target: 0.6, ramp: true, ramp_max: 0.85, ramp_from: '2026-11-01' };
    // 40 days in: 66 %. Turning the ramp off keeps 66 %.
    expect(changeListeningSpeed(s, '2026-12-11', { ramp: false })).toEqual({ target: 0.66, ramp: false, ramp_max: 0.85, ramp_from: null });
    expect(changeListeningSpeed(s, '2026-12-11', { target: 0.75 })).toEqual({ target: 0.75, ramp: true, ramp_max: 0.85, ramp_from: '2026-12-11' });
    // "As made" + Speed up slowly → starts at 60 %.
    expect(changeListeningSpeed(DEFAULT_LISTENING, '2026-12-11', { ramp: true })).toEqual({ target: 0.6, ramp: true, ramp_max: 0.85, ramp_from: '2026-12-11' });
    expect(changeListeningSpeed(s, '2026-12-11', { target: null })).toEqual({ target: null, ramp: false, ramp_max: 0.85, ramp_from: null });
  });

  it('plain words', () => {
    expect(listeningSpeedWords(null)).toMatch(/^As made/);
    expect(listeningSpeedWords(0.75)).toBe('75% of natural speech');
    expect(listeningSpeedWords(1)).toBe('Natural speech (100%)');
  });

  it('notes a step once', () => {
    expect(listeningSpeedStepNote(0.63, 0.6)).toBe('Audio is now 63% of natural speech — change in Settings');
    expect(listeningSpeedStepNote(0.6, 0.6)).toBeNull();
    expect(listeningSpeedStepNote(0.6, 0.63)).toBeNull();
    expect(listeningSpeedStepNote(0.63, null)).toBeNull();
    expect(listeningSpeedStepNote(null, 0.6)).toBeNull();
  });

  it('reads a clip’s own rate from its key (older clips: 0.6)', () => {
    expect(clipRateFromKey('generated/n1_ab12-r80.mp3')).toBe(0.8);
    expect(clipRateFromKey('/api/audio/generated/n1_ab12-r75.mp3')).toBe(0.75);
    expect(clipRateFromKey('generated/n1_ab12.mp3')).toBe(0.6);
    expect(clipRateFromKey('generated/n1-r80_ab12.mp3')).toBe(0.6);
    expect(clipRateFromKey('recordings/n1/r1.webm')).toBeNull();
    expect(clipRateFromKey(null)).toBeNull();
    expect(clipRateKeySuffix(0.8)).toBe('-r80');
    expect(clipRateKeySuffix(0.55)).toBe('-r55');
    expect(clipRateKeySuffix(NaN)).toBe('');
  });

  it('plays each clip at target / its own rate, clamped', () => {
    expect(playbackRateForClip('generated/n1_ab12.mp3', null)).toBe(1);
    expect(playbackRateForClip('generated/n1_ab12.mp3', 0.6)).toBe(1);
    expect(playbackRateForClip('generated/n1_ab12-r80.mp3', 0.6)).toBe(0.75);
    expect(playbackRateForClip('generated/n1_ab12.mp3', 0.75)).toBe(1.25);
    expect(playbackRateForClip('generated/n1_ab12-r50.mp3', 1)).toBe(2);
    expect(playbackRateForClip('generated/n1_ab12-r200.mp3', 0.5)).toBe(0.5);
    expect(playbackRateForClip('recordings/n1/r1.webm', 0.75)).toBe(1);
  });

  it('validates the PUT body', () => {
    expect(pickListeningSpeedUpdate({ listening_speed: null })).toEqual({ value: null, problems: [] });
    expect(pickListeningSpeedUpdate({ listening_speed: { target: null, ramp: false } })).toEqual({ value: null, problems: [] });
    expect(pickListeningSpeedUpdate({ listening_speed: { target: 0.734, ramp: true, ramp_from: '2026-12-11' } }).value).toEqual({
      target: 0.73, ramp: true, ramp_max: 0.85, ramp_from: '2026-12-11',
    });
    expect(pickListeningSpeedUpdate({}).problems.length).toBe(1);
    expect(pickListeningSpeedUpdate({ listening_speed: { target: 'x' } }).problems).toContain('target must be a number or null');
    expect(pickListeningSpeedUpdate({ listening_speed: { target: 0.7, ramp_from: 'soon' } }).problems.length).toBe(1);
  });

  it('counts days between study-day keys', () => {
    expect(dayKeysBetween('2026-12-01', '2026-12-15')).toBe(14);
    expect(dayKeysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(dayKeysBetween('2026-12-15', '2026-12-01')).toBe(-14);
    expect(dayKeysBetween('x', '2026-12-01')).toBeNaN();
  });
});

describe('clip choice (pick a voice + speed for one sentence)', () => {
  it('snaps the generation speed to 0.5 – 1.0', () => {
    expect(snapClipSpeed(0.6)).toBe(0.6);
    expect(snapClipSpeed(0.62)).toBe(0.6);
    expect(snapClipSpeed(0.1)).toBe(0.5);
    expect(snapClipSpeed(3)).toBe(1);
    expect(snapClipSpeed('0.7')).toBe(0.8);
  });

  it('words along the slider', () => {
    expect(clipSpeedWords(0.5)).toBe('Very slow');
    expect(clipSpeedWords(0.6)).toBe('Slow');
    expect(clipSpeedWords(0.8)).toBe('A little slow');
    expect(clipSpeedWords(0.9)).toBe('Nearly natural');
    expect(clipSpeedWords(1)).toBe('Natural speed');
  });

  it('only curated voices and speeds in range', () => {
    expect(pickClipChoice({ voice: 'Chinese (Mandarin)_Kind-hearted_Antie', speed: 0.75 })).toEqual({ voice: 'Chinese (Mandarin)_Kind-hearted_Antie', speed: 0.75, problems: [] });
    // Removed by ear (Dec 2026): no longer a chip, refused.
    expect(pickClipChoice({ voice: 'Chinese (Mandarin)_News_Anchor', speed: 0.75 }).problems.length).toBe(1);
    expect(pickClipChoice({ voice: 'Chinese (Mandarin)_Mature_Woman', speed: 0.75 }).problems.length).toBe(1);
    expect(pickClipChoice({ voice: 'Cantonese_X', speed: 0.75 }).problems.length).toBe(1);
    expect(pickClipChoice({ voice: 'Chinese (Mandarin)_Kind-hearted_Antie', speed: 1.5 }).problems).toContain('speed must be 0.5 – 1.0');
    expect(pickClipChoice(null).problems.length).toBe(2);
  });
});
