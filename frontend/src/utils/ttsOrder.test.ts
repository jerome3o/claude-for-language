import { describe, expect, it } from 'vitest';
import { DEFAULT_TTS_CONFIG, cloneTtsConfig } from '@shared/tts';
import { moveProvider, orderRows, sameTtsConfig, setPoolSpeed, toggleProvider, togglePoolVoice } from './ttsOrder';

describe('the voice pool on /admin/audio', () => {
  const H = 'Chinese (Mandarin)_Radio_Host';
  const A = 'Chinese (Mandarin)_News_Anchor';
  const G = 'Chinese (Mandarin)_Gentleman';
  const order = [H, A, G];
  it('adds in catalogue order, removes, and never drops the house voice', () => {
    let pool = togglePoolVoice([{ id: H, speed_factor: 1 }], G, true, H, order);
    pool = togglePoolVoice(pool, A, true, H, order);
    expect(pool.map((v) => v.id)).toEqual([H, A, G]);
    expect(togglePoolVoice(pool, A, false, H, order).map((v) => v.id)).toEqual([H, G]);
    expect(togglePoolVoice(pool, H, false, H, order).map((v) => v.id)).toEqual([H, A, G]);
    expect(togglePoolVoice([], A, true, H, order).map((v) => v.id)).toEqual([H, A]);
  });
  it('a speed factor is kept per voice and counts as a change', () => {
    const pool = setPoolSpeed([{ id: H, speed_factor: 1 }, { id: A, speed_factor: 1 }], A, 0.9);
    expect(pool).toEqual([{ id: H, speed_factor: 1 }, { id: A, speed_factor: 0.9 }]);
    const a = cloneTtsConfig(DEFAULT_TTS_CONFIG);
    const b = cloneTtsConfig(DEFAULT_TTS_CONFIG);
    b.voice_pool = pool;
    expect(sameTtsConfig(a, b)).toBe(false);
  });
});

describe('moveProvider', () => {
  it('swaps with the neighbour', () => {
    expect(moveProvider(['minimax', 'azure', 'google'], 'azure', -1)).toEqual(['azure', 'minimax', 'google']);
    expect(moveProvider(['minimax', 'azure', 'google'], 'azure', 1)).toEqual(['minimax', 'google', 'azure']);
  });
  it('leaves the ends and missing providers alone', () => {
    expect(moveProvider(['minimax', 'azure'], 'minimax', -1)).toEqual(['minimax', 'azure']);
    expect(moveProvider(['minimax', 'azure'], 'azure', 1)).toEqual(['minimax', 'azure']);
    expect(moveProvider(['minimax'], 'google', -1)).toEqual(['minimax']);
  });
});

describe('toggleProvider', () => {
  it('appends an included provider once', () => {
    expect(toggleProvider(['minimax'], 'azure', true)).toEqual(['minimax', 'azure']);
    expect(toggleProvider(['minimax', 'azure'], 'azure', true)).toEqual(['minimax', 'azure']);
  });
  it('removes, but never the last one', () => {
    expect(toggleProvider(['minimax', 'google'], 'minimax', false)).toEqual(['google']);
    expect(toggleProvider(['minimax'], 'minimax', false)).toEqual(['minimax']);
  });
});

describe('orderRows', () => {
  it('lists the order then the left-out providers', () => {
    expect(orderRows(['google', 'minimax'])).toEqual([
      { id: 'google', included: true, position: 1 },
      { id: 'minimax', included: true, position: 2 },
      { id: 'azure', included: false, position: null },
    ]);
  });
});

describe('sameTtsConfig', () => {
  it('sees a card speed change (it enables Save)', () => {
    const a = cloneTtsConfig(DEFAULT_TTS_CONFIG);
    const b = cloneTtsConfig(DEFAULT_TTS_CONFIG);
    b.card_speed = 0.7;
    expect(sameTtsConfig(a, b)).toBe(false);
  });

  it('detects a change', () => {
    const a = cloneTtsConfig(DEFAULT_TTS_CONFIG);
    const b = cloneTtsConfig(DEFAULT_TTS_CONFIG);
    expect(sameTtsConfig(a, b)).toBe(true);
    b.providers.azure.max_rpm = 20;
    expect(sameTtsConfig(a, b)).toBe(false);
  });
});
