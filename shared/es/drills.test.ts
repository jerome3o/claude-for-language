import { describe, it, expect } from 'vitest';
import { ES_DRILL_SETS, checkEsDrill, esDrillForm, esDrillSentence, type EsDrillItem } from './drills';
import { esCardTextProblems } from './standard';
import { esConjugate } from './conjugation';

const item = (id: string): EsDrillItem => {
  for (const s of ES_DRILL_SETS) for (const i of s.items) if (i.id === id) return i;
  throw new Error(id);
};

describe('the conjugation drill sets', () => {
  it('start with the past-tense contrast and keep the subjuntivo for later', () => {
    expect(ES_DRILL_SETS[0].id).toBe('pasado');
    expect(new Set(ES_DRILL_SETS[0].items.map((i) => i.tense))).toEqual(new Set(['indefinido', 'imperfecto']));
    const last = ES_DRILL_SETS[ES_DRILL_SETS.length - 1];
    expect(last.id).toBe('subjuntivo');
    expect(last.advanced).toBe(true);
    expect(ES_DRILL_SETS.slice(0, -1).every((s) => !s.advanced)).toBe(true);
  });

  it('every item: a known verb, one {v}, Chinese prompt, an answer the card standard would accept', () => {
    const ids = new Set<string>();
    for (const s of ES_DRILL_SETS) {
      expect(s.items.length).toBeGreaterThanOrEqual(12);
      for (const i of s.items) {
        expect(ids.has(i.id)).toBe(false);
        ids.add(i.id);
        expect(i.es.split('{v}').length, i.id).toBe(2);
        expect(esConjugate(i.verb, i.tense), i.id).not.toBeNull();
        expect(/[一-鿿]/.test(i.zh), i.id).toBe(true);
        const sentence = esDrillSentence(i);
        expect(sentence.includes('{'), i.id).toBe(false);
        expect(esCardTextProblems({ spanish: sentence }), `${i.id}: ${sentence}`).toEqual([]);
      }
    }
    // vosotros (Castilian) is drilled in every set.
    for (const s of ES_DRILL_SETS) expect(s.items.some((i) => i.person === 4), s.id).toBe(true);
  });

  it('writes the answer with the engine\'s form, capitalised at the start', () => {
    expect(esDrillSentence(item('pasado-1'))).toBe('Ayer fui al supermercado.');
    expect(esDrillSentence(item('pasado-2'))).toBe('De pequeña iba a casa de mi abuela todos los fines de semana.');
    expect(esDrillSentence(item('pasado-11'))).toBe('Estuvimos dos horas en el hospital.');
    expect(esDrillSentence(item('pasado-17'))).toBe('¿Viste mi mensaje ayer?');
    expect(esDrillSentence(item('pasado-15'))).toBe('Ayer me levanté a las siete.');
    expect(esDrillSentence(item('presente-7'))).toBe('Me levanto a las siete todos los días.');
    expect(esDrillSentence(item('subjuntivo-1'))).toBe('Espero que tengáis buen viaje.');
    expect(esDrillForm(item('subjuntivo-17'))).toBe('os divirtáis');
    expect(esDrillSentence(item('subjuntivo-13'))).toBe('Espero que vayamos mañana.');
    expect(ES_DRILL_SETS[0].hideTense).toBe(true);
    expect(ES_DRILL_SETS.slice(1).every((s) => !s.hideTense)).toBe(true);
  });
});

describe('the drill check', () => {
  const fui = item('pasado-1');

  it('the verb form decides', () => {
    expect(checkEsDrill('ayer fui al supermercado', fui)).toMatchObject({ verdict: 'right', ok: true, form: 'fui' });
    expect(checkEsDrill('Ayer fui a un supermercado grande', fui)).toMatchObject({ verdict: 'verb_ok', ok: true });
    expect(checkEsDrill('yo fui al súper ayer', fui)).toMatchObject({ verdict: 'verb_ok', ok: true });
  });

  it('names another form of the same verb', () => {
    const r = checkEsDrill('ayer iba al supermercado', fui);
    expect(r).toMatchObject({ verdict: 'other_form', ok: false, said: 'iba' });
    expect(r.saidAs).toEqual([{ tense: 'imperfecto', person: 0 }, { tense: 'imperfecto', person: 2 }]);
    expect(checkEsDrill('ayer voy al supermercado', fui).saidAs).toEqual([{ tense: 'presente', person: 0 }]);
    // A stress-moving accent: fue is él, not yo.
    expect(checkEsDrill('ayer fue al supermercado', fui).saidAs).toEqual([{ tense: 'indefinido', person: 2 }]);
    // Reflexive: the verb word without its pronoun.
    expect(checkEsDrill('ayer me levanto a las siete', item('pasado-15'))).toMatchObject({ verdict: 'other_form', said: 'levanto' });
    expect(checkEsDrill('ayer me levanté a las siete', item('pasado-15')).verdict).toBe('right');
  });

  it('a missing verb is wrong, nothing said is empty', () => {
    expect(checkEsDrill('ayer al supermercado', fui)).toMatchObject({ verdict: 'wrong', ok: false });
    expect(checkEsDrill('ayer caminé al supermercado', fui)).toMatchObject({ verdict: 'wrong', said: 'caminé' });
  });

  it('never names a word that only looks like a form ("de" is not "dé", "se" is not "sé")', () => {
    // indefinido-14: "Ayer me dieron un regalo." — "de" must not be named 虚拟式 dé.
    const r = checkEsDrill('ayer me dan un regalo de mi madre', item('indefinido-14'));
    expect(r).toMatchObject({ verdict: 'other_form', said: 'dan' });
    expect(checkEsDrill('ayer me regalo de mi madre', item('indefinido-14'))).toMatchObject({ verdict: 'wrong', saidAs: [] });
    // pasado-13: "Lo supe ayer." — a reflexive "se" is not sé.
    expect(checkEsDrill('se lo dijeron ayer', item('pasado-13'))).toMatchObject({ verdict: 'wrong', saidAs: [] });
    // presente-3: "No lo sé." — a "se" elsewhere is not the verb; in the verb's place it is (a stress-neutral accent).
    expect(checkEsDrill('no se lo', item('presente-3')).ok).toBe(false);
    expect(checkEsDrill('no lo se', item('presente-3')).ok).toBe(true);
  });

  it('a reflexive form needs its pronoun', () => {
    expect(checkEsDrill('ayer levanté a las siete', item('pasado-15'))).toMatchObject({ verdict: 'no_pronoun', ok: false, missing: 'me' });
    expect(checkEsDrill('lo importante es que divirtáis', item('subjuntivo-17'))).toMatchObject({ verdict: 'no_pronoun', missing: 'os' });
    expect(checkEsDrill('lo importante es que os divirtáis', item('subjuntivo-17'))).toMatchObject({ verdict: 'right', ok: true });
  });

  it('an item\'s other right phrasing counts ("estaba durmiendo" for "dormía")', () => {
    const r = checkEsDrill('cuando llegué él estaba durmiendo', item('pasado-19'));
    expect(r).toMatchObject({ verdict: 'right', ok: true, said: 'estaba durmiendo' });
    expect(checkEsDrill('cuando llegué él dormía', item('pasado-19')).verdict).toBe('right');
    expect(checkEsDrill('cuando llegué él durmió', item('pasado-19'))).toMatchObject({ verdict: 'other_form', said: 'durmió' });
    expect(checkEsDrill('', fui)).toMatchObject({ verdict: 'empty', ok: false, said: null });
    expect(checkEsDrill('eh mmm', fui).verdict).toBe('empty');
  });

  it('capitals and punctuation never matter; a stress-neutral accent is fine', () => {
    expect(checkEsDrill('VISTE MI MENSAJE AYER', item('pasado-17')).verdict).toBe('right');
    // "se" / "sé" differ only by a stress-neutral accent: the form counts (the line notes the accent).
    expect(checkEsDrill('no lo se', item('presente-3'))).toMatchObject({ ok: true, verdict: 'right' });
  });
});
