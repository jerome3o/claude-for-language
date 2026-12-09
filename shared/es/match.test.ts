import { describe, it, expect } from 'vitest';
import { esDuplicateKey, esFold, esMatchRank, esNoteMatches } from './match';

describe('Spanish search and duplicates', () => {
  it('folds accents, case, ¿¡ and spaces; ñ stays ñ', () => {
    expect(esFold('  ¿Me puede AYUDAR?  ')).toBe('me puede ayudar');
    expect(esFold('la cita PREVIA')).toBe(esFold('la cíta previa'));
    expect(esFold('el año')).toBe('el año');
    expect(esFold('el Año')).toBe('el año');
    expect(esFold('el año')).not.toBe(esFold('el ano'));
  });

  it('a duplicate ignores a leading article, nothing else', () => {
    expect(esDuplicateKey('el piso')).toBe(esDuplicateKey('Piso'));
    expect(esDuplicateKey('un piso')).toBe(esDuplicateKey('el piso'));
    expect(esDuplicateKey('la cita previa')).toBe(esDuplicateKey('cita previa'));
    expect(esDuplicateKey('el piso compartido')).not.toBe(esDuplicateKey('el piso'));
    expect(esDuplicateKey('lo siento')).toBe('lo siento');
    expect(esDuplicateKey('la')).toBe('la');
  });

  it('a query matches the Spanish, the Chinese meaning or the English gloss, every word', () => {
    const note = { hanzi: 'empadronarse', english: '登记户籍', english_gloss: 'to register at the town hall' };
    expect(esNoteMatches(note, 'EMPADRONARSE')).toBe(true);
    expect(esNoteMatches(note, '户籍')).toBe(true);
    expect(esNoteMatches(note, 'town hall')).toBe(true);
    expect(esNoteMatches(note, 'register town')).toBe(true);
    expect(esNoteMatches(note, 'register piso')).toBe(false);
    expect(esNoteMatches({ hanzi: 'la cita previa', english: '预约' }, 'cíta')).toBe(true);
    expect(esNoteMatches({ hanzi: 'el móvil', english: '手机' }, '')).toBe(true);
  });

  it('ranks an exact match first', () => {
    expect(esMatchRank({ hanzi: 'el piso' }, 'piso')).toBe(0);
    expect(esMatchRank({ hanzi: 'el piso compartido' }, 'piso')).toBe(1);
    expect(esMatchRank({ hanzi: 'buscar piso', english: '找房' }, 'piso')).toBe(2);
  });
});
