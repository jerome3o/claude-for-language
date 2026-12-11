import { describe, it, expect } from 'vitest';
import { DEFAULT_MINIMAX_FEMALE_VOICE, DEFAULT_TTS_CONFIG, HOUSE_MINIMAX_VOICE, MINIMAX_POOL_VOICES, MINIMAX_VOICES, REMOVED_MINIMAX_VOICES, cloneTtsConfig, mergeTtsConfig, parseStoredTtsConfig } from './config';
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
    expect(MINIMAX_POOL_VOICES.filter((v) => v.gender === 'female').length).toBeGreaterThanOrEqual(2);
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

describe('voices removed by ear (Dec 2026)', () => {
  const NEWS = `${M}News_Anchor`;
  const MATURE = `${M}Mature_Woman`;
  // The pool Jerome set in production (Dec 2026).
  const PROD_POOL = ['Radio_Host', 'Male_Announcer', 'Gentleman', 'Sincere_Adult', 'Reliable_Executive', 'Gentle_Youth', 'Kind-hearted_Antie', 'Warm-HeartedAunt']
    .map((n) => ({ id: `${M}${n}`, speed_factor: 1 }));

  it('are listed with a reason and offered nowhere (pool chips, role voices)', () => {
    expect(REMOVED_MINIMAX_VOICES.map((v) => v.id)).toEqual([NEWS, MATURE]);
    for (const id of [NEWS, MATURE]) {
      expect(MINIMAX_POOL_VOICES.some((v) => v.id === id)).toBe(false);
      expect(MINIMAX_VOICES.some((v) => v.id === id)).toBe(false);
      expect(voicePoolExclusion({ id })).toMatch(/removed by ear/);
    }
    expect(voicePoolExclusion({ id: NEWS, name: 'News Anchor', description: ['Professional female anchor'] })).toMatch(/Cantonese/);
  });

  it('the female role default is Kind-hearted Auntie, a curated voice', () => {
    expect(DEFAULT_MINIMAX_FEMALE_VOICE).toBe(`${M}Kind-hearted_Antie`);
    expect(DEFAULT_TTS_CONFIG.providers.minimax.voices.female).toBe(DEFAULT_MINIMAX_FEMALE_VOICE);
    expect(MINIMAX_VOICES.some((v) => v.id === DEFAULT_MINIMAX_FEMALE_VOICE && v.gender === 'female')).toBe(true);
    expect(MINIMAX_POOL_VOICES.some((v) => v.id === DEFAULT_MINIMAX_FEMALE_VOICE)).toBe(true);
  });

  it('a settings write naming one is refused (pool and role voices)', () => {
    expect(mergeTtsConfig(DEFAULT_TTS_CONFIG, { voice_pool: [HOUSE_MINIMAX_VOICE, NEWS] }).problems[0]).toMatch(/removed by ear/);
    expect(mergeTtsConfig(DEFAULT_TTS_CONFIG, { voice_pool: [MATURE] }).problems[0]).toMatch(/removed by ear/);
    const role = mergeTtsConfig(DEFAULT_TTS_CONFIG, { providers: { minimax: { voices: { female: NEWS } } } });
    expect(role.problems[0]).toMatch(/voices\.female.*removed by ear/);
    expect(role.config.providers.minimax.voices.female).toBe(DEFAULT_MINIMAX_FEMALE_VOICE);
  });

  it('a stored row still naming one reads as the default; the rest is kept', () => {
    const stored = cloneTtsConfig();
    stored.voice_pool = [...PROD_POOL, { id: MATURE, speed_factor: 1 }];
    stored.providers.minimax.voices.female = NEWS;
    stored.providers.minimax.max_rpm = 40;
    const read = parseStoredTtsConfig(JSON.stringify(stored));
    expect(read.providers.minimax.voices.female).toBe(DEFAULT_MINIMAX_FEMALE_VOICE);
    expect(read.providers.minimax.voices.default).toBe(HOUSE_MINIMAX_VOICE);
    expect(read.providers.minimax.max_rpm).toBe(40);
    // The pool loses only the removed voice — never falls back to [house] (that would make 7 voices' clips stale).
    expect(read.voice_pool).toEqual(PROD_POOL);
  });

  it("production's stored pool stays valid as it is", () => {
    const stored = cloneTtsConfig();
    stored.voice_pool = PROD_POOL;
    expect(mergeTtsConfig(DEFAULT_TTS_CONFIG, { voice_pool: PROD_POOL }).problems).toEqual([]);
    expect(parseStoredTtsConfig(JSON.stringify(stored)).voice_pool).toEqual(PROD_POOL);
  });

  it('their gender and name are still known (an old clip / stored setting)', () => {
    expect(poolVoiceGender(NEWS)).toBe('female');
    expect(poolVoiceGender(MATURE)).toBe('female');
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
    c.voice_pool = [{ id: `${M}Kind-hearted_Antie`, speed_factor: 1 }];
    expect(effectiveVoicePool(c).map((v) => v.id)).toEqual([HOUSE_MINIMAX_VOICE, `${M}Kind-hearted_Antie`]);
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
    voice_pool: [HOUSE_MINIMAX_VOICE, `${M}Gentleman`, `${M}Sincere_Adult`, `${M}Kind-hearted_Antie`, `${M}Warm-HeartedAunt`].map((id) => ({ id, speed_factor: 1 })),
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
