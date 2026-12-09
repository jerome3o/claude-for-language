/**
 * The Spanish app's answer check (shared/es/answer.ts): her words lined up with the card's, the verdict and
 * the accent notes. Writes es-answer.json; core EsAnswerParityTest asserts lab/core/es/EsAnswer.kt matches.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkEsAnswer, esBase, esExpandNumbers, esFold, esNumberReadings, esNumberValue, esNumberWords, esSimilar, esTimeReadings, esWordMatch, esWords,
} from '../../../shared/es/answer';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: es-answer <out-dir>');
mkdirSync(OUT, { recursive: true });

const EXPECTED = [
  '¿Me podría decir dónde está la farmacia?',
  'Me duele la garganta desde hace tres días.',
  'Quería pedir cita previa para el centro de salud.',
  'Es que se me ha roto la caldera.',
  'el móvil',
  'empadronarse',
  '¡Qué bien!',
  'Tengo veinte años.',
  'Vosotros tenéis que venir a las diez.',
  '¿Cuánto cuesta el billete de ida y vuelta?',
  'Ah, vale.',
  'el ordenador',
  '',
];

const SAID: [string, string][] = [
  ['me podría decir dónde está la farmacia', EXPECTED[0]],
  ['me podria decir donde esta la farmacia', EXPECTED[0]],
  ['me puede decir donde está farmacia', EXPECTED[0]],
  ['Me duele la garganta desde hace 3 días', EXPECTED[1]],
  ['me duele garganta desde tres dias', EXPECTED[1]],
  ['me duelen la garganta mucho desde hace tres días', EXPECTED[1]],
  ['tengo dolor de garganta', EXPECTED[1]],
  ['eh, mmm, quería pedir cita previa para el centro de salud', EXPECTED[2]],
  ['quiero pedir una cita para el centro de salud', EXPECTED[2]],
  ['quería pedir 一个 cita previa', EXPECTED[2]],
  ['es que se me ha roto la caldera', EXPECTED[3]],
  ['es que se me rompió la caldera', EXPECTED[3]],
  ['es que la caldera se me ha roto', EXPECTED[3]],
  ['móvil', EXPECTED[4]],
  ['el teléfono', EXPECTED[4]],
  ['El Móvil.', EXPECTED[4]],
  ['empadronarme', EXPECTED[5]],
  ['empadronarse', EXPECTED[5]],
  ['que bien', EXPECTED[6]],
  ['QUÉ BIEN', EXPECTED[6]],
  ['tengo veinte anos', EXPECTED[7]],
  ['tengo 20 años', EXPECTED[7]],
  ['tengo 21 años', EXPECTED[7]],
  ['vosotros tenéis que venir a las 10', EXPECTED[8]],
  ['ustedes tienen que venir a las diez', EXPECTED[8]],
  ['vosotros teneis que venir a las diez', EXPECTED[8]],
  ['cuanto cuesta el billete de ida y vuelta', EXPECTED[9]],
  ['cuánto cuesta un billete ida y vuelta', EXPECTED[9]],
  ['ah vale', EXPECTED[10]],
  ['vale', EXPECTED[10]],
  ['eh vale', EXPECTED[10]],
  ['el ordenadora', EXPECTED[11]],
  ['la ordenador', EXPECTED[11]],
  ['hola', EXPECTED[12]],
  ['', EXPECTED[0]],
  ['¿?', EXPECTED[1]],
  ['mmm', EXPECTED[4]],
  ['  ', EXPECTED[12]],
  ['esté bien', 'esté bien'],
  ['pinguino', 'el pingüino'],
  ['«Hola», ¿qué tal?…¡Vale!', 'Hola, ¿qué tal? Vale.'],
  ['un', 'una'],
  ['1 cerveza', 'una cerveza'],
  ['dos cervezas por favor', 'Dos cervezas, por favor.'],
  ['no me duele la garganta', 'Me duele la garganta.'],
  ['la la la cita', 'la cita'],
  // Numbers and times as digits (multi-word numbers, hundreds, thousands, times).
  ['tengo 32 años', 'Tengo treinta y dos años.'],
  ['tengo 33 años', 'Tengo treinta y dos años.'],
  ['quedamos a las 10:30', 'Quedamos a las diez y media.'],
  ['quedamos a las 10:30', 'Quedamos a las diez treinta.'],
  ['a la 1:15', 'A la una y cuarto.'],
  ['a las 2:45', 'A las tres menos cuarto.'],
  ['a las 9:00', 'A las nueve en punto.'],
  ['a las 25:99', 'A las nueve.'],
  ['son 250 euros', 'Son doscientos cincuenta euros.'],
  ['vinieron 200 personas', 'Vinieron doscientas personas.'],
  ['en 2026', 'En dos mil veintiséis.'],
  ['tengo 1 hermana', 'Tengo una hermana.'],
  ['tengo 21 años', 'Tengo veintiún años.'],
  ['cuesta 1999 euros', 'Cuesta mil novecientos noventa y nueve euros.'],
  ['tengo treinta y dos años', 'Tengo 32 años.'],
  // Stress-neutral accents vs stress-moving accents and ñ.
  ['que hora es', '¿Qué hora es?'],
  ['tu eres mi amigo', 'Tú eres mi amigo.'],
  ['no llegue a tiempo', 'No llegué a tiempo.'],
  ['mi papa', 'Mi papá.'],
  ['esta bien', 'Está bien.'],
  ['tengo veinte anos', 'Tengo veinte años.'],
  ['el pinguino', 'El pingüino.'],
  ['el nino', 'El niño.'],
  // Odd input: dotted capital I, emoji, combining marks, fullwidth digits.
  ['İsabel vive aquí', 'Isabel vive aquí.'],
  ['me gusta 😀 mucho', 'Me gusta mucho.'],
  ['que\u0301 tal', '¿Qué tal?'],
  ['tengo ３ hijos', 'Tengo tres hijos.'],
  ['tengo 3 hijos', 'Tengo ３ hijos.'],
];

// Every expected line against each other one (word salad) and against itself with words dropped / swapped.
const pairs: [string, string][] = [...SAID];
for (const e of EXPECTED) {
  for (const s of EXPECTED.slice(0, 5)) pairs.push([s, e]);
  const w = esWords(e);
  for (let k = 0; k < w.length; k++) {
    pairs.push([w.filter((_, i) => i !== k).join(' '), e]);
    if (k + 1 < w.length) {
      const sw = [...w];
      [sw[k], sw[k + 1]] = [sw[k + 1], sw[k]];
      pairs.push([sw.join(' '), e]);
    }
  }
}

const cases = pairs.map(([said, expected]) => ({ said, expected, check: checkEsAnswer(said, expected) }));

const WORDS = ['está', 'esta', 'Está', 'año', 'ano', 'AÑO', 'pingüino', 'qué', 'que', 'tú', 'tu', 'llegue', 'llegué', 'İ', '😀', 'e\u0301', 'n\u0303', '３', 'tres', '3', 'veintiún', '21', 'un', 'una', '1', 'duele', 'duelen', 'garganta', 'garganda', 'tengo', 'tienes', 'móvil', 'movil', 'Ñandú', '一个', '0', '000100', 'mil', '1000'];
const words = WORDS.flatMap((a) => WORDS.map((b) => ({ a, b, match: esWordMatch(a, b), similar: esSimilar(a, b) })));
const forms = WORDS.map((w) => ({ w, fold: esFold(w), base: esBase(w), number: esNumberValue(w) }));
const split = ['İsabel 😀 ok', 'n\u0303and\u00fa', '１２ ３', '«Hola», ¿qué tal?…¡Vale!', '  dos   palabras ', '', 'año-nuevo', 'l\'hotel', '10:30 h', '我想 pedir 一个 cita'].map((t) => ({ text: t, words: esWords(t) }));

const NUMBERS = [0, 1, 2, 15, 16, 21, 22, 29, 30, 31, 32, 99, 100, 101, 115, 121, 200, 201, 250, 500, 555, 700, 999, 1000, 1001, 1999, 2000, 2026, 21000, 100000, 999999];
const numbers = NUMBERS.map((n) => ({ n, readings: esNumberReadings(n), apoc: esNumberWords(n, 'apoc'), masc: esNumberWords(n, 'masc'), fem: esNumberWords(n, 'fem') }));
const times: { h: number; m: number; readings: string[][] }[] = [];
for (const h of [0, 1, 2, 9, 12, 13, 23, 24, 25]) for (const m of [0, 5, 15, 21, 30, 45, 59, 60]) times.push({ h, m, readings: esTimeReadings(h, m) });
const EXPANDS: [string[], string[]][] = [
  [['tengo', '32', 'años'], ['treinta', 'y', 'dos']],
  [['a', 'las', '10T30'], ['diez', 'treinta']],
  [['a', 'las', '10T30'], []],
  [['99T99'], []],
  [['1', 'cerveza'], ['una']],
  [['1234567'], []],
];
const expands = EXPANDS.map(([words, other]) => ({ words, other, out: esExpandNumbers(words, new Set(other)) }));

writeFileSync(join(OUT, 'es-answer.json'), JSON.stringify({ cases, words, forms, split, numbers, times, expands }, null, 1));
