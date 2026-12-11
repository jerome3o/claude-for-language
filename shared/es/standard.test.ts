import { describe, it, expect } from 'vitest';
import { ES_CARD_STANDARD, ES_FIELD_MAX, esCardTextProblems } from './standard';
import { appOf, parseAppId } from './app';
import { ES_DEFAULT_VOICE, ES_VOICES, esVoiceFor, parseEsVoice } from './voices';

const fields = (problems: ReturnType<typeof esCardTextProblems>) => problems.map((p) => p.field);

describe('the Spanish card standard', () => {
  it('names Spain usage, articles, infinitives and Chinese explanations', () => {
    for (const rule of ['el móvil', 'el ordenador', 'infinitive', 'article', 'simplified Chinese', 'pinyin — always empty']) {
      expect(ES_CARD_STANDARD).toContain(rule);
    }
  });

  it('a clean card has no problems', () => {
    expect(esCardTextProblems({
      spanish: 'la cita previa',
      pinyin: '',
      meaning: '预约',
      sentence_clue: '¿Puedo pedir cita previa para mañana?',
      sentence_clue_translation: '我可以预约明天吗？',
    })).toEqual([]);
    expect(esCardTextProblems({ spanish: '¡Qué bien!', meaning: '太好了' })).toEqual([]);
    expect(esCardTextProblems({ spanish: 'empadronarse', meaning: '登记户籍' })).toEqual([]);
  });

  it('the Spanish text is ONE clean form: no slashes, brackets, ellipses, quotes or blanks', () => {
    for (const bad of ['el/la médico', '(se) llamar', 'tener…años', 'tener ... años', '"vale"', 'pedir ___', '«hola»']) {
      expect(fields(esCardTextProblems({ spanish: bad, meaning: '意思' }))).toContain('spanish');
    }
  });

  it('refuses Chinese on the Spanish side and Spanish in the meaning', () => {
    expect(fields(esCardTextProblems({ spanish: '预约', meaning: '预约' }))).toEqual(['spanish']);
    expect(fields(esCardTextProblems({ spanish: 'la cita', meaning: 'appointment' }))).toEqual(['meaning']);
    expect(fields(esCardTextProblems({ spanish: 'la cita', meaning: '' }))).toEqual(['meaning']);
    expect(fields(esCardTextProblems({ spanish: '', meaning: '预约' }))).toEqual(['spanish']);
    expect(fields(esCardTextProblems({ spanish: '123', meaning: '数字' }))).toEqual(['spanish']);
  });

  it('a Spanish card has no pinyin', () => {
    expect(fields(esCardTextProblems({ spanish: 'el piso', pinyin: 'dì', meaning: '公寓' }))).toEqual(['pinyin']);
  });

  it('the example sentence is Spanish only and its translation Chinese', () => {
    expect(fields(esCardTextProblems({ sentence_clue: 'Vivo en un piso (pequeño).' }))).toEqual(['sentence_clue']);
    expect(fields(esCardTextProblems({ sentence_clue: 'Vivo en un 公寓.' }))).toEqual(['sentence_clue']);
    expect(fields(esCardTextProblems({ sentence_clue: 'Vivo en un piso.', sentence_clue_translation: 'I live in a flat.' }))).toEqual(['sentence_clue_translation']);
    expect(esCardTextProblems({ sentence_clue: '' })).toEqual([]);
  });
});

describe('apps and voices', () => {
  it('an account is the Chinese app\'s unless it says es', () => {
    expect(appOf({ app: 'es' })).toBe('es');
    expect(appOf({ app: 'zh' })).toBe('zh');
    expect(appOf({})).toBe('zh');
    expect(appOf(null)).toBe('zh');
    expect(parseAppId('es')).toBe('es');
    expect(parseAppId('fr')).toBeNull();
  });

  it('three es-ES voices; Elvira by default; an unknown voice falls back', () => {
    expect(ES_VOICES.map((v) => v.id)).toEqual(['es-ES-ElviraNeural', 'es-ES-AlvaroNeural', 'es-ES-XimenaNeural']);
    expect(ES_VOICES.every((v) => v.id.startsWith('es-ES-'))).toBe(true);
    expect(ES_DEFAULT_VOICE).toBe('es-ES-ElviraNeural');
    expect(esVoiceFor(null)).toBe(ES_DEFAULT_VOICE);
    expect(esVoiceFor('es-ES-AlvaroNeural')).toBe('es-ES-AlvaroNeural');
    expect(esVoiceFor('zh-CN-XiaoxiaoNeural')).toBe(ES_DEFAULT_VOICE);
    expect(parseEsVoice('nope')).toBeNull();
  });
});

describe('HARD length caps (every write path: the app, a capture, her Claude\'s bulk add)', () => {
  const at = (n: number, ch = 'a') => ch.repeat(n);
  it('each field may reach its cap, never pass it', () => {
    expect(esCardTextProblems({
      spanish: at(ES_FIELD_MAX.spanish), meaning: at(ES_FIELD_MAX.meaning, '意'), english: at(ES_FIELD_MAX.english),
      explanation: at(ES_FIELD_MAX.explanation, '说'), sentence_clue: at(ES_FIELD_MAX.sentence_clue), sentence_clue_translation: at(ES_FIELD_MAX.sentence_clue_translation, '句'),
    })).toEqual([]);
    const over = esCardTextProblems({
      spanish: at(ES_FIELD_MAX.spanish + 1), meaning: at(ES_FIELD_MAX.meaning + 1, '意'), english: at(ES_FIELD_MAX.english + 1),
      explanation: at(ES_FIELD_MAX.explanation + 1, '说'), sentence_clue: at(ES_FIELD_MAX.sentence_clue + 1), sentence_clue_translation: at(ES_FIELD_MAX.sentence_clue_translation + 1, '句'),
    });
    expect(fields(over).sort()).toEqual(['english', 'explanation', 'meaning', 'sentence_clue', 'sentence_clue_translation', 'spanish']);
    expect(over.find((p) => p.field === 'explanation')!.message).toContain('at most 2000');
  });

  it('counts characters, not UTF-16 units', () => {
    const meaning = '意' + '😀'.repeat(ES_FIELD_MAX.meaning - 1); // 300 characters, 599 UTF-16 units
    expect(meaning.length).toBeGreaterThan(ES_FIELD_MAX.meaning);
    expect(esCardTextProblems({ spanish: 'el piso', meaning })).toEqual([]);
  });
});
