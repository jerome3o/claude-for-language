import { describe, it, expect } from 'vitest';
import {
  checkEsAnswer, esAnswerMatches, esAlign, esBase, esExpandNumbers, esNumberValue, esNumberWords, esSimilar, esTimeReadings, esWordMatch, esWords,
  ES_MAX_WORDS,
} from './answer';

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

  it('a stress-neutral accent is reported on its own, not as an error', () => {
    const r = checkEsAnswer('me podría decir donde está la farmacia', '¿Me podría decir dónde está la farmacia?');
    expect(r.verdict).toBe('accent');
    expect(r.errors).toBe(0);
    expect(r.accents).toEqual([{ said: 'donde', expected: 'dónde' }]);
    for (const [a, b] of [['que', 'qué'], ['tu', 'tú'], ['el', 'él'], ['si', 'sí'], ['Cuando', 'cuándo']]) expect(esWordMatch(a, b)).toBe('accent');
    expect(esWordMatch('Está', 'está')).toBe('ok');
    // Decomposed input (e + combining acute) is the same word.
    expect(esWordMatch('esté', 'esté')).toBe('ok');
  });

  it('an accent that moves the stress, and ñ, make another word', () => {
    for (const [a, b] of [['llegue', 'llegué'], ['papa', 'papá'], ['esta', 'está'], ['dias', 'días'], ['ano', 'año'], ['pinguino', 'pingüino']]) {
      expect(esWordMatch(a, b)).toBeNull();
    }
    expect(esBase('pingüino')).toBe('pinguino');
    expect(esBase('AÑO')).toBe('año');
    expect(statuses('tengo veinte anos', 'Tengo veinte años')).toEqual(['ok:tengo>Tengo', 'ok:veinte>veinte', 'wrong:anos>años']);
    expect(checkEsAnswer('tengo veinte anos', 'Tengo veinte años').accents).toEqual([]);
  });

  it('numbers and times written as digits are their words', () => {
    expect(checkEsAnswer('Me duele desde hace 3 días', 'Me duele desde hace tres días').verdict).toBe('right');
    expect(checkEsAnswer('tengo 32 años', 'Tengo treinta y dos años.').verdict).toBe('right');
    expect(checkEsAnswer('quedamos a las 10:30', 'Quedamos a las diez y media.').verdict).toBe('right');
    expect(checkEsAnswer('quedamos a las 10:30', 'Quedamos a las diez treinta.').verdict).toBe('right');
    expect(checkEsAnswer('a la 1:15', 'A la una y cuarto.').verdict).toBe('right');
    expect(checkEsAnswer('son 250 euros', 'Son doscientos cincuenta euros.').verdict).toBe('right');
    expect(checkEsAnswer('vinieron 200 personas', 'Vinieron doscientas personas.').verdict).toBe('right');
    expect(checkEsAnswer('tengo 1 hermana', 'Tengo una hermana.').verdict).toBe('right');
    expect(checkEsAnswer('tengo 21 años', 'Tengo veintiún años.').verdict).toBe('right');
    expect(checkEsAnswer('tengo 33 años', 'Tengo treinta y dos años.').verdict).toBe('close');
    expect(esNumberWords(2026)).toEqual(['dos', 'mil', 'veintiséis']);
    expect(esNumberWords(1999)).toEqual(['mil', 'novecientos', 'noventa', 'y', 'nueve']);
    expect(esNumberWords(100)).toEqual(['cien']);
    expect(esNumberWords(101)).toEqual(['ciento', 'uno']);
    expect(esTimeReadings(2, 45)[0]).toEqual(['tres', 'menos', 'cuarto']);
    expect(esTimeReadings(25, 0)).toEqual([]);
    expect(esExpandNumbers(['99T99'], new Set())).toEqual(['noventa', 'y', 'nueve', 'noventa', 'y', 'nueve']);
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

  it('a very long take is capped before it is lined up', () => {
    const long = Array.from({ length: 1000 }, () => 'hola').join(' ');
    const r = checkEsAnswer(long, 'hola');
    expect(r.words.length).toBe(ES_MAX_WORDS);
    expect(r.verdict).toBe('wrong');
  });

  it('esAnswerMatches = every word, stress-neutral accents aside', () => {
    expect(esAnswerMatches('que hora es', '¿Qué hora es?')).toBe(true);
    expect(esAnswerMatches('esta bien', 'Está bien.')).toBe(false);
  });
});
