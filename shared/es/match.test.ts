import { describe, it, expect } from 'vitest';
import { EsDuplicateIndex, esDuplicateKey, esSearchFold, esMatchRank, esNoteMatches } from './match';

describe('Spanish search and duplicates', () => {
  it('folds accents, case, ¿¡ and spaces; ñ stays ñ', () => {
    expect(esSearchFold('  ¿Me puede AYUDAR?  ')).toBe('me puede ayudar');
    expect(esSearchFold('la cita PREVIA')).toBe(esSearchFold('la cíta previa'));
    expect(esSearchFold('el año')).toBe('el año');
    expect(esSearchFold('el Año')).toBe('el año');
    expect(esSearchFold('el año')).not.toBe(esSearchFold('el ano'));
  });

  it('a duplicate folds el = un, la = una, los = unos, las = unas — never el = la', () => {
    expect(esDuplicateKey('el piso')).toBe(esDuplicateKey('Un Piso'));
    expect(esDuplicateKey('la cita previa')).toBe(esDuplicateKey('una cíta previa'));
    expect(esDuplicateKey('los papeles')).toBe(esDuplicateKey('unos papeles'));
    expect(esDuplicateKey('el capital')).not.toBe(esDuplicateKey('la capital'));
    expect(esDuplicateKey('el cometa')).not.toBe(esDuplicateKey('la cometa'));
    expect(esDuplicateKey('el piso')).not.toBe(esDuplicateKey('los pisos'));
    expect(esDuplicateKey('lo siento')).toBe('lo siento');
    expect(esDuplicateKey('la')).toBe('la');
  });

  it('the index: same article class or no article on either side is the same card', () => {
    const idx = new EsDuplicateIndex<string>();
    idx.add('el capital', 'n-capital-m');
    idx.add('piso', 'n-piso-bare');
    idx.add('la cita previa', 'n-cita');
    expect(idx.find('un capital')).toBe('n-capital-m');
    expect(idx.find('la capital')).toBeUndefined();
    expect(idx.find('capital')).toBe('n-capital-m');
    expect(idx.find('el piso')).toBe('n-piso-bare');
    expect(idx.find('Piso')).toBe('n-piso-bare');
    expect(idx.find('cita previa')).toBe('n-cita');
    expect(idx.find('el piso compartido')).toBeUndefined();
    expect(idx.find('')).toBeUndefined();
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
