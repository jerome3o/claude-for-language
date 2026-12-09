import { describe, it, expect } from 'vitest';
import { ES_TENSES, ES_VERBS, esConjugate, esConjugateForm, esIdentifyForm, esVerbSpec, esVerbWord } from './conjugation';

const all = (verb: string) => Object.fromEntries(ES_TENSES.map((t) => [t, esConjugate(verb, t)!.join(' ')]));

describe('the Spanish conjugation engine', () => {
  it('conjugates the three regular classes in the four tenses (vosotros included)', () => {
    expect(all('hablar')).toEqual({
      presente: 'hablo hablas habla hablamos habláis hablan',
      indefinido: 'hablé hablaste habló hablamos hablasteis hablaron',
      imperfecto: 'hablaba hablabas hablaba hablábamos hablabais hablaban',
      subjuntivo: 'hable hables hable hablemos habléis hablen',
    });
    expect(all('comer')).toEqual({
      presente: 'como comes come comemos coméis comen',
      indefinido: 'comí comiste comió comimos comisteis comieron',
      imperfecto: 'comía comías comía comíamos comíais comían',
      subjuntivo: 'coma comas coma comamos comáis coman',
    });
    expect(all('vivir')).toEqual({
      presente: 'vivo vives vive vivimos vivís viven',
      indefinido: 'viví viviste vivió vivimos vivisteis vivieron',
      imperfecto: 'vivía vivías vivía vivíamos vivíais vivían',
      subjuntivo: 'viva vivas viva vivamos viváis vivan',
    });
  });

  it('knows the fully irregular verbs', () => {
    expect(all('ser').indefinido).toBe('fui fuiste fue fuimos fuisteis fueron');
    expect(all('ir').imperfecto).toBe('iba ibas iba íbamos ibais iban');
    expect(all('ir').subjuntivo).toBe('vaya vayas vaya vayamos vayáis vayan');
    expect(all('estar').indefinido).toBe('estuve estuviste estuvo estuvimos estuvisteis estuvieron');
    expect(all('dar').subjuntivo).toBe('dé des dé demos deis den');
    expect(all('ver').imperfecto).toBe('veía veías veía veíamos veíais veían');
    expect(all('saber').presente).toBe('sé sabes sabe sabemos sabéis saben');
    expect(all('oír').indefinido).toBe('oí oíste oyó oímos oísteis oyeron');
  });

  it('builds strong preterites, irregular yo forms and the subjunctive on them', () => {
    expect(all('tener')).toEqual({
      presente: 'tengo tienes tiene tenemos tenéis tienen',
      indefinido: 'tuve tuviste tuvo tuvimos tuvisteis tuvieron',
      imperfecto: 'tenía tenías tenía teníamos teníais tenían',
      subjuntivo: 'tenga tengas tenga tengamos tengáis tengan',
    });
    expect(all('hacer').indefinido).toBe('hice hiciste hizo hicimos hicisteis hicieron');
    expect(all('decir').indefinido).toBe('dije dijiste dijo dijimos dijisteis dijeron');
    expect(all('decir').presente).toBe('digo dices dice decimos decís dicen');
    expect(all('traer').indefinido).toBe('traje trajiste trajo trajimos trajisteis trajeron');
    expect(all('conducir').presente).toBe('conduzco conduces conduce conducimos conducís conducen');
    expect(all('venir').subjuntivo).toBe('venga vengas venga vengamos vengáis vengan');
    expect(all('oír').subjuntivo).toBe('oiga oigas oiga oigamos oigáis oigan');
  });

  it('changes stems in the right persons', () => {
    expect(all('pensar').presente).toBe('pienso piensas piensa pensamos pensáis piensan');
    expect(all('pensar').subjuntivo).toBe('piense pienses piense pensemos penséis piensen');
    expect(all('poder').presente).toBe('puedo puedes puede podemos podéis pueden');
    expect(all('jugar').presente).toBe('juego juegas juega jugamos jugáis juegan');
    expect(all('jugar').subjuntivo).toBe('juegue juegues juegue juguemos juguéis jueguen');
    // -ir verbs: the small change in the indefinido's él / ellos and the subjuntivo's nosotros / vosotros.
    expect(all('dormir').indefinido).toBe('dormí dormiste durmió dormimos dormisteis durmieron');
    expect(all('dormir').subjuntivo).toBe('duerma duermas duerma durmamos durmáis duerman');
    expect(all('sentir').indefinido).toBe('sentí sentiste sintió sentimos sentisteis sintieron');
    expect(all('pedir').presente).toBe('pido pides pide pedimos pedís piden');
    expect(all('pedir').subjuntivo).toBe('pida pidas pida pidamos pidáis pidan');
    expect(all('preferir').subjuntivo).toBe('prefiera prefieras prefiera prefiramos prefiráis prefieran');
  });

  it('keeps the sound with the spelling changes', () => {
    expect(esConjugateForm('buscar', 'indefinido', 0)).toBe('busqué');
    expect(esConjugateForm('llegar', 'indefinido', 0)).toBe('llegué');
    expect(esConjugateForm('empezar', 'indefinido', 0)).toBe('empecé');
    expect(all('empezar').subjuntivo).toBe('empiece empieces empiece empecemos empecéis empiecen');
    expect(all('coger').presente).toBe('cojo coges coge cogemos cogéis cogen');
    expect(all('seguir').presente).toBe('sigo sigues sigue seguimos seguís siguen');
    expect(all('seguir').indefinido).toBe('seguí seguiste siguió seguimos seguisteis siguieron');
    expect(all('elegir').subjuntivo).toBe('elija elijas elija elijamos elijáis elijan');
    expect(all('conocer').subjuntivo).toBe('conozca conozcas conozca conozcamos conozcáis conozcan');
    expect(all('construir').presente).toBe('construyo construyes construye construimos construís construyen');
    expect(all('construir').indefinido).toBe('construí construiste construyó construimos construisteis construyeron');
    expect(all('leer').indefinido).toBe('leí leíste leyó leímos leísteis leyeron');
    expect(all('caer').indefinido).toBe('caí caíste cayó caímos caísteis cayeron');
    expect(all('almorzar').subjuntivo).toBe('almuerce almuerces almuerce almorcemos almorcéis almuercen');
  });

  it('carries a reflexive verb\'s pronouns', () => {
    expect(esConjugate('levantarse', 'indefinido')).toEqual(['me levanté', 'te levantaste', 'se levantó', 'nos levantamos', 'os levantasteis', 'se levantaron']);
    expect(esConjugateForm('divertirse', 'subjuntivo', 4)).toBe('os divirtáis');
    expect(esConjugateForm('vestirse', 'presente', 0)).toBe('me visto');
    expect(esVerbWord('me levanté')).toBe('levanté');
    expect(esConjugateForm('irse', 'presente', 0)).toBe('me voy');
    expect(esConjugateForm('irse', 'indefinido', 4)).toBe('os fuisteis');
  });

  it('treats a verb outside the table as regular and refuses what is not an infinitive', () => {
    expect(all('bailar').indefinido).toBe('bailé bailaste bailó bailamos bailasteis bailaron');
    expect(esConjugateForm('Correr', 'presente', 4)).toBe('corréis');
    expect(esConjugate('casa', 'presente')).toBeNull();
    expect(esConjugate('', 'presente')).toBeNull();
    expect(esConjugate('a', 'presente')).toBeNull();
    expect(esConjugate('hablar2', 'presente')).toBeNull();
    expect(esVerbSpec('tener')?.yo).toBe('tengo');
    expect(esVerbSpec('bailar')).toEqual({ zh: '' });
    expect(esVerbSpec('xyz')).toBeNull();
  });

  it('every verb of the table conjugates, six forms a tense, none empty', () => {
    for (const v of Object.keys(ES_VERBS)) {
      for (const t of ES_TENSES) {
        const f = esConjugate(v, t);
        expect(f, `${v} ${t}`).not.toBeNull();
        expect(f!.length).toBe(6);
        expect(f!.every((x) => x.length > 0 && !x.includes('{'))).toBe(true);
      }
    }
  });

  it('names the form she said', () => {
    expect(esIdentifyForm('ir', 'iba')).toEqual([{ tense: 'imperfecto', person: 0 }, { tense: 'imperfecto', person: 2 }]);
    expect(esIdentifyForm('ir', 'Fue')).toEqual([{ tense: 'indefinido', person: 2 }]);
    expect(esIdentifyForm('hablar', 'hablo')).toEqual([{ tense: 'presente', person: 0 }]);
    // A stress-moving accent is another word: habló is indefinido, not presente.
    expect(esIdentifyForm('hablar', 'habló')).toEqual([{ tense: 'indefinido', person: 2 }]);
    expect(esIdentifyForm('levantarse', 'levanto')).toEqual([{ tense: 'presente', person: 0 }]);
    expect(esIdentifyForm('ir', 'casa')).toEqual([]);
    expect(esIdentifyForm('ir', '')).toEqual([]);
    expect(esIdentifyForm('casa', 'casa')).toEqual([]);
    // Every accent counts when naming a form: "de" is not dé, "se" is not sé.
    expect(esIdentifyForm('dar', 'de')).toEqual([]);
    expect(esIdentifyForm('saber', 'se')).toEqual([]);
    expect(esIdentifyForm('saber', 'Sé')).toEqual([{ tense: 'presente', person: 0 }]);
  });
});
