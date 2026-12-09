import { describe, it, expect } from 'vitest';
import { checkEsAnswer, esAnswerMatches, esAlign, esBase, esNumberValue, esSimilar, esWordMatch, esWords } from './answer';

const statuses = (said: string, expected: string) => checkEsAnswer(said, expected).words.map((w) => `${w.status}:${w.said ?? ''}>${w.expected ?? ''}`);

describe('the Spanish answer check', () => {
  it('ignores capitals, punctuation and ¿ ¡', () => {
    const r = checkEsAnswer('me podría decir dónde está la farmacia', '¿Me podría decir dónde está la farmacia?');
    expect(r.verdict).toBe('right');
    expect(r.errors).toBe(0);
    expect(r.matched).toBe(7);
    expect(checkEsAnswer('¡QUÉ BIEN!', '¡Qué bien!').verdict).toBe('right');
    expect(esWords('«Hola», ¿qué tal?…¡Vale!')).toEqual(['Hola', 'qué', 'tal', 'Vale']);
  });

  it('reports a missing accent or ñ on its own, not as an error', () => {
    const r = checkEsAnswer('Me duele la garganta desde hace tres dias', 'Me duele la garganta desde hace tres días.');
    expect(r.verdict).toBe('accent');
    expect(r.errors).toBe(0);
    expect(r.accents).toEqual([{ said: 'dias', expected: 'días' }]);
    expect(checkEsAnswer('tengo veinte anos', 'Tengo veinte años').accents).toEqual([{ said: 'anos', expected: 'años' }]);
    expect(esBase('pingüino')).toBe('pinguino');
    expect(esWordMatch('esta', 'está')).toBe('accent');
    expect(esWordMatch('Está', 'está')).toBe('ok');
    // Decomposed input (e + combining acute) is the same word.
    expect(esWordMatch('esté', 'esté')).toBe('ok');
  });

  it('a number written as digits is its word', () => {
    expect(checkEsAnswer('Me duele desde hace 3 días', 'Me duele desde hace tres días').verdict).toBe('right');
    expect(esNumberValue('21')).toBe(21);
    expect(esNumberValue('veintiún')).toBe(21);
    expect(esWordMatch('1', 'una')).toBe('ok');
    // Two number WORDS are words: un / una is a real difference.
    expect(esWordMatch('un', 'una')).toBeNull();
    expect(esWordMatch('4', 'tres')).toBeNull();
  });

  it('ignores filler sounds unless the card has them', () => {
    expect(checkEsAnswer('eh, mmm, quería pedir cita previa', 'Quería pedir cita previa.').verdict).toBe('right');
    expect(checkEsAnswer('ah vale', 'Ah, vale.').verdict).toBe('right');
  });

  it('lines words up: missing, extra, another word', () => {
    expect(statuses('me duele garganta', 'Me duele la garganta')).toEqual(['ok:me>Me', 'ok:duele>duele', 'missing:>la', 'ok:garganta>garganta']);
    expect(statuses('me duelen la garganta mucho', 'Me duele la garganta')).toEqual(['ok:me>Me', 'wrong:duelen>duele', 'ok:la>la', 'ok:garganta>garganta', 'extra:mucho>']);
    expect(statuses('el teléfono', 'el móvil')).toEqual(['ok:el>el', 'wrong:teléfono>móvil']);
    expect(esSimilar('garganda', 'garganta')).toBe(true);
    expect(esSimilar('tienes', 'tengo')).toBe(false);
    expect(esAlign([], ['la', 'cita'])).toEqual([{ status: 'missing', said: null, expected: 'la' }, { status: 'missing', said: null, expected: 'cita' }]);
  });

  it('verdicts: close for a slip, wrong for more, empty for nothing', () => {
    expect(checkEsAnswer('me duele la garganta desde hace tres día', 'Me duele la garganta desde hace tres días').verdict).toBe('close');
    expect(checkEsAnswer('tengo dolor', 'Me duele la garganta desde hace tres días').verdict).toBe('wrong');
    expect(checkEsAnswer('', 'la cita previa').verdict).toBe('empty');
    expect(checkEsAnswer('¿?', 'la cita previa').verdict).toBe('empty');
    expect(checkEsAnswer('eh', 'la cita previa').verdict).toBe('empty');
    expect(checkEsAnswer('móvil', 'el móvil').verdict).toBe('close');
    expect(checkEsAnswer('hola', '').verdict).toBe('wrong');
  });

  it('a Mandarin word dropped in is a word too (she switches when a word is missing)', () => {
    const r = checkEsAnswer('quiero pedir 一个 cita', 'Quiero pedir una cita');
    expect(r.words.map((w) => w.status)).toEqual(['ok', 'ok', 'wrong', 'ok']);
    expect(r.verdict).toBe('close');
  });

  it('esAnswerMatches = every word, accents aside', () => {
    expect(esAnswerMatches('esta bien', 'Está bien.')).toBe(true);
    expect(esAnswerMatches('esta mal', 'Está bien.')).toBe(false);
  });
});
