import { describe, it, expect } from 'vitest';
import { DEFAULT_TTS_CONFIG, HOUSE_MINIMAX_VOICE, MINIMAX_POOL_VOICES, cloneTtsConfig, mergeTtsConfig, parseStoredTtsConfig } from './config';
import { effectiveVoicePool, pickPoolVoice, poolVoiceGender, poolVoiceSpeed, voicePoolExclusion, voiceWords } from './voicePool';

const M = 'Chinese (Mandarin)_';

describe('voice pool curation', () => {
  it('the curated list breaks no exclusion rule (standard Mandarin, adult, neutral)', () => {
    for (const v of MINIMAX_POOL_VOICES) {
      expect(v.id.startsWith(M), v.id).toBe(true);
      expect(voicePoolExclusion(v), v.id).toBeNull();
    }
    expect(new Set(MINIMAX_POOL_VOICES.map((v) => v.id)).size).toBe(MINIMAX_POOL_VOICES.length);
  });

  it('the house voice is curated and male; both genders are offered', () => {
    expect(MINIMAX_POOL_VOICES[0].id).toBe(HOUSE_MINIMAX_VOICE);
    expect(MINIMAX_POOL_VOICES.filter((v) => v.gender === 'female').length).toBeGreaterThanOrEqual(3);
    expect(MINIMAX_POOL_VOICES.filter((v) => v.gender === 'male').length).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ['Cantonese_ProfessionalHost (F)', null],
    [`${M}HK_Flight_Attendant`, null],
    [`${M}Southern_Young_Man`, null],
    [`${M}Sweet_Lady`, null],
    [`${M}Soft_Girl`, null],
    [`${M}Warm_Bestie`, null],
    [`${M}Cute_Spirit`, null],
    [`${M}Crisp_Girl`, null],
    [`${M}IntellectualGirl`, null],
    [`${M}BashfulGirl`, null],
    [`${M}Straightforward_Boy`, null],
    [`${M}Pure-hearted_Boy`, null],
    [`${M}Humorous_Elder`, null],
    [`${M}Kind-hearted_Elder`, null],
    [`${M}Gentle_Senior`, null],
    [`${M}Lyrical_Voice`, null],
    [`${M}Stubborn_Friend`, null],
    [`${M}Unrestrained_Young_Man`, null],
    [`${M}Arrogant_Miss`, null],
    [`${M}Wise_Women`, null],
    ['female-yujie', null],
  ])('excludes %s', (id) => {
    expect(voicePoolExclusion({ id })).not.toBeNull();
  });

  it('reads MiniMax descriptions too: a dialect, a flirty or whispering voice is out', () => {
    expect(voicePoolExclusion({ id: `${M}New_Voice`, description: ['A man speaking with a Sichuan dialect'] })).toMatch(/dialect|regional/);
    expect(voicePoolExclusion({ id: `${M}New_Voice`, description: ['Flirty and seductive young woman'] })).toMatch(/style/);
    expect(voicePoolExclusion({ id: `${M}New_Voice`, description: 'Whispering ASMR voice' })).toMatch(/style/);
    expect(voicePoolExclusion({ id: `${M}New_Voice`, description: 'A news presenter with a clear, standard voice' })).toBeNull();
  });

  it('splits ids into words', () => {
    expect(voiceWords(`${M}Warm-HeartedAunt`)).toBe('Chinese Mandarin Warm Hearted Aunt');
  });
});

describe('voice pool settings', () => {
  it('default = the house voice only (one voice, as before)', () => {
    expect(DEFAULT_TTS_CONFIG.voice_pool).toEqual([{ id: HOUSE_MINIMAX_VOICE, speed_factor: 1 }]);
    expect(effectiveVoicePool(DEFAULT_TTS_CONFIG)).toEqual([{ id: HOUSE_MINIMAX_VOICE, speed_factor: 1 }]);
    // An old stored row without a pool keeps the default.
    expect(parseStoredTtsConfig(JSON.stringify({ stored_order: ['minimax'] })).voice_pool).toEqual(DEFAULT_TTS_CONFIG.voice_pool);
  });

  it('the house voice is always in the effective pool, first', () => {
    const c = cloneTtsConfig();
    c.voice_pool = [{ id: `${M}News_Anchor`, speed_factor: 1 }];
    expect(effectiveVoicePool(c).map((v) => v.id)).toEqual([HOUSE_MINIMAX_VOICE, `${M}News_Anchor`]);
  });

  it('validates: curated voices only, no repeats, factor 0.8–1.2, bare ids allowed', () => {
    const ok = mergeTtsConfig(DEFAULT_TTS_CONFIG, { voice_pool: [HOUSE_MINIMAX_VOICE, { id: `${M}Gentleman`, speed_factor: 0.9 }] });
    expect(ok.problems).toEqual([]);
    expect(ok.config.voice_pool).toEqual([{ id: HOUSE_MINIMAX_VOICE, speed_factor: 1 }, { id: `${M}Gentleman`, speed_factor: 0.9 }]);
    expect(mergeTtsConfig(DEFAULT_TTS_CONFIG, { voice_pool: [`${M}Sweet_Lady`] }).problems[0]).toMatch(/curated/);
    expect(mergeTtsConfig(DEFAULT_TTS_CONFIG, { voice_pool: [`${M}Gentleman`, `${M}Gentleman`] }).problems[0]).toMatch(/twice/);
    expect(mergeTtsConfig(DEFAULT_TTS_CONFIG, { voice_pool: [{ id: `${M}Gentleman`, speed_factor: 1.5 }] }).problems[0]).toMatch(/speed_factor/);
    expect(mergeTtsConfig(DEFAULT_TTS_CONFIG, { voice_pool: 'x' }).problems[0]).toMatch(/list/);
  });

  it('a pool voice speaks at the card speed × its factor', () => {
    expect(poolVoiceSpeed(0.6, { speed_factor: 1 })).toBe(0.6);
    expect(poolVoiceSpeed(0.6, { speed_factor: 0.9 })).toBe(0.54);
    expect(poolVoiceSpeed(0.6, { speed_factor: 0.8 })).toBe(0.5);
  });
});

describe('pickPoolVoice', () => {
  const pool = effectiveVoicePool({
    ...cloneTtsConfig(),
    voice_pool: [HOUSE_MINIMAX_VOICE, `${M}Gentleman`, `${M}Sincere_Adult`, `${M}News_Anchor`, `${M}Mature_Woman`].map((id) => ({ id, speed_factor: 1 })),
  });
  const sentences = Array.from({ length: 400 }, (_, i) => `我们第${i}次一起去公园散步。`);

  it('is deterministic per sentence', () => {
    for (const s of sentences.slice(0, 20)) expect(pickPoolVoice(pool, s)).toEqual(pickPoolVoice(pool, `  ${s} `));
  });

  it('balances male / female roughly, whatever the counts', () => {
    const female = sentences.filter((s) => poolVoiceGender(pickPoolVoice(pool, s)!.id) === 'female').length;
    expect(female / sentences.length).toBeGreaterThan(0.4);
    expect(female / sentences.length).toBeLessThan(0.6);
    const used = new Set(sentences.map((s) => pickPoolVoice(pool, s)!.id));
    expect(used.size).toBe(pool.length);
  });

  it('one voice → always it; empty → null', () => {
    expect(pickPoolVoice([{ id: HOUSE_MINIMAX_VOICE, speed_factor: 1 }], '你好')!.id).toBe(HOUSE_MINIMAX_VOICE);
    expect(pickPoolVoice([], '你好')).toBeNull();
  });

  it('avoid picks a different voice when there is one', () => {
    for (const s of sentences.slice(0, 50)) {
      const first = pickPoolVoice(pool, s)!;
      expect(pickPoolVoice(pool, s, { avoid: first.id })!.id).not.toBe(first.id);
    }
    expect(pickPoolVoice([{ id: HOUSE_MINIMAX_VOICE, speed_factor: 1 }], '你好', { avoid: HOUSE_MINIMAX_VOICE })!.id).toBe(HOUSE_MINIMAX_VOICE);
  });
});
