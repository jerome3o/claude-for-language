/**
 * 动词变位 (shared/es/conjugation.ts + shared/es/drills.ts): every verb of the table (and some outside it) in the four
 * tenses, form identification, the drill sets as data and rendered, and the drill check over seeded takes. Writes
 * es-conjugation.json; core EsConjugationParityTest asserts lab/core/es/EsConjugation.kt + EsDrills.kt match.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ES_TENSES, ES_VERBS, esConjugate, esIdentifyForm, esVerbSpec, esVerbWord } from '../../../shared/es/conjugation';
import { ES_DRILL_SETS, checkEsDrill, esDrillForm, esDrillSentence } from '../../../shared/es/drills';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: es-conjugation <out-dir>');
mkdirSync(OUT, { recursive: true });

const EXTRA = ['bailar', 'correr', 'partir', 'vencer', 'parecer', 'ofrecer', 'tocar', 'cruzar', 'huir', 'distinguir', 'proteger', 'dirigir', 'creer', 'poseer', 'Hablar', ' comer ', 'lavarse', 'irse', 'reírse', 'casa', '', 'a', 'ir', 'ar', 'hablar2', 'ñoñear', 'oír'];
const verbs = [...Object.keys(ES_VERBS), ...EXTRA];
const conjugations = verbs.map((v) => ({ verb: v, spec: esVerbSpec(v), tenses: Object.fromEntries(ES_TENSES.map((t) => [t, esConjugate(v, t)])) }));

const IDENT: [string, string][] = [
  ['ir', 'iba'], ['ir', 'fue'], ['ir', 'Fui'], ['ir', 'vaya'], ['ir', 'casa'], ['ir', ''], ['ser', 'fue'], ['ser', 'era'],
  ['hablar', 'hablo'], ['hablar', 'habló'], ['hablar', 'hable'], ['hablar', 'hablé'], ['levantarse', 'levanto'], ['levantarse', 'me'],
  ['saber', 'se'], ['saber', 'sé'], ['dar', 'de'], ['dar', 'dé'], ['tener', 'tuvimos'], ['tener', 'teníamos'], ['dormir', 'durmió'],
  ['casa', 'casa'], ['estar', 'esta'], ['estar', 'está'], ['estar', 'esté'], ['dar', 'De'], ['saber', 'Sé'], ['ver', 'vio'],
];
const identify = IDENT.map(([verb, word]) => ({ verb, word, matches: esIdentifyForm(verb, word) }));
const verbWords = ['me levanté', 'fui', 'os divirtáis', '', '  se   sintió '].map((f) => ({ f, w: esVerbWord(f) }));

const items = ES_DRILL_SETS.flatMap((s) => s.items);
const rendered = items.map((i) => ({ id: i.id, form: esDrillForm(i), sentence: esDrillSentence(i) }));

// Takes: the answer itself, lowercased without punctuation, each other form of the verb in its place, the verb
// dropped, another verb, nothing.
const takes: { id: string; said: string }[] = [];
for (const i of items) {
  const s = esDrillSentence(i);
  takes.push({ id: i.id, said: s }, { id: i.id, said: s.toLowerCase().replace(/[¿?¡!.,]/g, '') });
  const form = esDrillForm(i);
  for (const t of ES_TENSES) {
    for (const f of [esConjugate(i.verb, t)![0], esConjugate(i.verb, t)![2]]) {
      if (f !== form) takes.push({ id: i.id, said: s.replace(form.charAt(0).toUpperCase() + form.slice(1), f).replace(form, f) });
    }
  }
  takes.push({ id: i.id, said: s.replace(form, '').replace(form.charAt(0).toUpperCase() + form.slice(1), '') });
  takes.push({ id: i.id, said: s.replace(form, 'hablé') });
  takes.push({ id: i.id, said: `yo creo que ${s} vale` });
  // A reflexive form without its pronoun; the item's other right phrasings; a stray "se" / "de".
  const words = form.split(' ');
  if (words.length > 1) takes.push({ id: i.id, said: s.replace(form, words[words.length - 1]).replace(form.charAt(0).toUpperCase() + form.slice(1), words[words.length - 1]) });
  for (const alt of i.alt ?? []) takes.push({ id: i.id, said: s.replace(form, alt) });
  takes.push({ id: i.id, said: `se lo dije de nuevo ${s.replace(form, '')}` });
}
takes.push({ id: items[0].id, said: '' }, { id: items[0].id, said: 'eh mmm' }, { id: items[0].id, said: 'ayer FUI al súper' });
const byId = new Map(items.map((i) => [i.id, i]));
const checks = takes.map(({ id, said }) => {
  const c = checkEsDrill(said, byId.get(id)!);
  return { id, said, verdict: c.verdict, ok: c.ok, form: c.form, saidWord: c.said, saidAs: c.saidAs, missing: c.missing, sentenceVerdict: c.sentence.verdict };
});

writeFileSync(join(OUT, 'es-conjugation.json'), JSON.stringify({ data: { verbs: ES_VERBS, sets: ES_DRILL_SETS }, conjugations, identify, verbWords, rendered, checks }, null, 1));
