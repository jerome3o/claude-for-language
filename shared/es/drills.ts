/**
 * 动词变位 — spoken conjugation drills (docs/SPANISH_APP.md "动词变位 spoken conjugation drills"). Each prompt is a
 * short sentence in Chinese plus the verb and the tense ("昨天我去了超市 · ir · 简单过去时"); she SAYS the Spanish
 * sentence against a timer. The answer is written by the conjugation engine (shared/es/conjugation.ts) from a
 * template ("Ayer {v} al supermercado."), so every answer is the engine's form; the check
 * ([checkEsDrill]) is the Spanish answer check focused on the verb: the verb form decides, the rest of the
 * sentence is shown, and a wrong form she said is named ("iba" → 过去未完成时).
 *
 * The sets are data (generated into the Kotlin port's `es/EsConjugationData.kt`); [checkEsDrill] is ported
 * by hand to core `es/EsDrills.kt`. Parity-tested (parity/fixtures/es-conjugation.ts): change both together.
 * Castilian Spanish: vosotros, Spain vocabulary, the indefinido for "ayer / la semana pasada" (never for
 * "hoy / esta mañana", where Spain uses the perfecto).
 */
import { checkEsAnswer, esFold, esWordMatch, esWords, type EsAnswerCheck } from './answer';
import { esConjugateForm, esIdentifyForm, esVerbWord, type EsFormMatch, type EsPerson, type EsTense } from './conjugation';

export interface EsDrillItem {
  /** Stable within its set: `<set>-<n>`. */
  id: string;
  /** The prompt in Chinese (its subject says the person). */
  zh: string;
  verb: string;
  tense: EsTense;
  person: EsPerson;
  /** The Spanish sentence with `{v}` where the verb form goes. */
  es: string;
  /** Other verb phrases that are just as right in `{v}`'s place ("estaba durmiendo" for "dormía"). */
  alt?: string[];
}

export interface EsDrillSet {
  id: string;
  emoji: string;
  title: string;
  desc: string;
  /** Shown as "进阶" (the subjuntivo, after the past tenses). */
  advanced?: boolean;
  /** The prompt shows the verb but not the tense: choosing the tense IS the exercise (the past-tense contrast). */
  hideTense?: boolean;
  items: EsDrillItem[];
}

type Row = [zh: string, verb: string, tense: EsTense, person: EsPerson, es: string, alt?: string[]];

function set(id: string, emoji: string, title: string, desc: string, rows: Row[], opts: { advanced?: boolean; hideTense?: boolean } = {}): EsDrillSet {
  return {
    id, emoji, title, desc,
    ...(opts.advanced ? { advanced: true } : {}),
    ...(opts.hideTense ? { hideTense: true } : {}),
    items: rows.map(([zh, verb, tense, person, es, alt], i) => ({ id: `${id}-${i + 1}`, zh, verb, tense, person, es, ...(alt ? { alt } : {}) })),
  };
}

const I: EsTense = 'indefinido';
const M: EsTense = 'imperfecto';
const P: EsTense = 'presente';
const S: EsTense = 'subjuntivo';

/** The drill sets, in the order she meets them: the indefinido / imperfecto contrast first, the subjuntivo last. */
export const ES_DRILL_SETS: readonly EsDrillSet[] = [
  set('pasado', '⚖️', '简单过去时 vs 过去未完成时', '一次的事还是以前常常这样？最容易混的两个过去时，成对练', [
    ['昨天我去了超市。', 'ir', I, 0, 'Ayer {v} al supermercado.'],
    ['小时候我每个周末都去奶奶家。', 'ir', M, 0, 'De pequeña {v} a casa de mi abuela todos los fines de semana.'],
    ['昨晚我们在家吃的晚饭。', 'cenar', I, 3, 'Anoche {v} en casa.'],
    ['以前我们每天晚上九点吃晚饭。', 'cenar', M, 3, 'Antes {v} a las nueve todos los días.'],
    ['那天下了一整天雨。', 'llover', I, 2, 'Ese día {v} todo el día.'],
    ['以前这里经常下雨。', 'llover', M, 2, 'Antes aquí {v} mucho.'],
    ['去年我在马德里工作了三个月。', 'trabajar', I, 0, 'El año pasado {v} tres meses en Madrid.'],
    ['我以前在一家餐厅工作。', 'trabajar', M, 0, 'Antes {v} en un restaurante.'],
    ['昨天我们开了一个会。', 'tener', I, 3, 'Ayer {v} una reunión.'],
    ['他们以前有一只狗。', 'tener', M, 5, 'Antes {v} un perro.'],
    ['我们在医院待了两个小时。', 'estar', I, 3, '{v} dos horas en el hospital.'],
    ['那时候你们在哪儿？', 'estar', M, 4, '¿Dónde {v} en ese momento?'],
    ['我是昨天才知道这件事的。', 'saber', I, 0, 'Lo {v} ayer.'],
    ['我当时不知道这件事。', 'saber', M, 0, 'No lo {v}.'],
    ['昨天我七点起的床。', 'levantarse', I, 0, 'Ayer {v} a las siete.'],
    ['以前我每天七点起床。', 'levantarse', M, 0, 'Antes {v} a las siete todos los días.'],
    ['你昨天看到我的消息了吗？', 'ver', I, 1, '¿{v} mi mensaje ayer?'],
    ['你以前常看电视吗？', 'ver', M, 1, '¿Antes {v} mucho la tele?'],
    ['我到的时候，他在睡觉。', 'dormir', M, 2, 'Cuando llegué, él {v}.', ['estaba durmiendo']],
    ['因为天气很好，我们去了海滩。', 'hacer', M, 2, 'Como {v} buen tiempo, fuimos a la playa.'],
    ['周六我们去了海滩。', 'ir', I, 3, 'El sábado {v} a la playa.'],
    ['你们昨天做了什么？', 'hacer', I, 4, '¿Qué {v} ayer?'],
  ], { hideTense: true }),
  set('indefinido', '📅', '简单过去时', '昨天、上周、去年发生的事：常用的不规则变位', [
    ['昨天你们去哪儿了？', 'ir', I, 4, '¿Adónde {v} ayer?'],
    ['昨晚我把钥匙放在桌子上了。', 'poner', I, 0, 'Anoche {v} las llaves en la mesa.'],
    ['昨天他们没能来。', 'poder', I, 5, 'Ayer no {v} venir.'],
    ['昨天我得去看医生。', 'tener', I, 0, 'Ayer {v} que ir al médico.'],
    ['她昨晚来了。', 'venir', I, 2, 'Ella {v} anoche.'],
    ['你昨天跟他说了什么？', 'decir', I, 1, '¿Qué le {v} ayer?'],
    ['上周末我们开车去了瓦伦西亚。', 'conducir', I, 3, 'El fin de semana pasado {v} hasta Valencia.'],
    ['昨天他们在餐厅点了海鲜饭。', 'pedir', I, 5, 'Ayer {v} paella en el restaurante.'],
    ['昨晚我睡得很好。', 'dormir', I, 0, 'Anoche {v} muy bien.'],
    ['他昨晚只睡了四个小时。', 'dormir', I, 2, 'Anoche solo {v} cuatro horas.'],
    ['昨天我到得很晚。', 'llegar', I, 0, 'Ayer {v} muy tarde.'],
    ['上个月我付了房租。', 'pagar', I, 0, 'El mes pasado {v} el alquiler.'],
    ['上周我开始上西语课了。', 'empezar', I, 0, 'La semana pasada {v} las clases de español.'],
    ['昨天他们送了我一个礼物。', 'dar', I, 5, 'Ayer me {v} un regalo.'],
    ['你们星期天看那场比赛了吗？', 'ver', I, 4, '¿{v} el partido el domingo?'],
    ['她两天就读完了那本书。', 'leer', I, 2, 'Ella {v} el libro en dos días.'],
    ['昨晚他们玩得很开心。', 'divertirse', I, 5, 'Anoche {v} mucho.'],
    ['星期天他们给我们带来了一个蛋糕。', 'traer', I, 5, 'El domingo nos {v} una tarta.'],
    ['昨天你给她打电话了吗？', 'llamar', I, 1, '¿La {v} ayer?'],
    ['昨天我感觉不太舒服。', 'sentirse', I, 0, 'Ayer {v} un poco mal.'],
  ]),
  set('imperfecto', '🕰️', '过去未完成时', '以前的习惯、过去的背景和描述', [
    ['我小时候很害羞。', 'ser', M, 0, 'De pequeña {v} muy tímida.'],
    ['那时我们住在一个小镇上。', 'vivir', M, 3, 'Entonces {v} en un pueblo pequeño.'],
    ['以前我们每年夏天都去海边。', 'ir', M, 3, 'Antes {v} a la playa todos los veranos.'],
    ['那时已经很晚了。', 'ser', M, 2, 'Ya {v} muy tarde.'],
    ['我以前不喝咖啡。', 'tomar', M, 0, 'Antes no {v} café.'],
    ['你们以前在哪儿学习？', 'estudiar', M, 4, '¿Dónde {v} antes?'],
    ['以前他们每天都给我打电话。', 'llamar', M, 5, 'Antes me {v} todos los días.'],
    ['我想问一件事。（礼貌）', 'querer', M, 0, '{v} preguntar una cosa.'],
    ['那时我们有很多时间。', 'tener', M, 3, 'Entonces {v} mucho tiempo.'],
    ['我在等公交车的时候，开始下雨了。', 'esperar', M, 0, 'Mientras {v} el autobús, empezó a llover.'],
    ['以前你们周末做什么？', 'hacer', M, 4, '¿Qué {v} los fines de semana antes?'],
    ['以前我们常常一起吃饭。', 'comer', M, 3, 'Antes {v} juntos a menudo.'],
    ['来西班牙以前，你住在哪儿？', 'vivir', M, 1, '¿Dónde {v} antes de venir a España?'],
    ['以前那家店的老板人很好。', 'ser', M, 2, 'Antes el dueño de la tienda {v} muy simpático.'],
  ]),
  set('presente', '🔁', '现在时（不规则）', '变词根和第一人称不规则：tengo, puedo, pido, salgo…', [
    ['我明天去马德里。', 'ir', P, 0, 'Mañana {v} a Madrid.'],
    ['你们几点出门？', 'salir', P, 4, '¿A qué hora {v}?'],
    ['我不知道。', 'saber', P, 0, 'No lo {v}.'],
    ['我有两个哥哥。', 'tener', P, 0, '{v} dos hermanos mayores.'],
    ['你们想喝点什么？', 'querer', P, 4, '¿Qué {v} tomar?'],
    ['我可以进来吗？', 'poder', P, 0, '¿{v} pasar?'],
    ['我每天七点起床。', 'levantarse', P, 0, '{v} a las siete todos los días.'],
    ['你睡得好吗？', 'dormir', P, 1, '¿{v} bien?'],
    ['我要海鲜饭。（点菜）', 'pedir', P, 0, 'Yo {v} la paella.'],
    ['我听不清你说话。', 'oír', P, 0, 'No te {v} bien.'],
    ['我每天开车上班。', 'conducir', P, 0, '{v} todos los días para ir al trabajo.'],
    ['我们明天回来。', 'volver', P, 3, '{v} mañana.'],
    ['电影几点开始？', 'empezar', P, 2, '¿A qué hora {v} la película?'],
    ['这个多少钱？', 'costar', P, 2, '¿Cuánto {v} esto?'],
    ['你们认识我的朋友胡安吗？', 'conocer', P, 4, '¿{v} a mi amigo Juan?'],
    ['我来做晚饭。', 'hacer', P, 0, 'Yo {v} la cena.'],
    ['他们说明天会下雨。', 'decir', P, 5, '{v} que mañana va a llover.'],
    ['你们踢足球吗？', 'jugar', P, 4, '¿{v} al fútbol?'],
    ['我选这个。', 'elegir', P, 0, '{v} este.'],
    ['我打个出租车。', 'coger', P, 0, '{v} un taxi.'],
  ]),
  set('subjuntivo', '🌱', '虚拟式现在时', '希望、要求、怀疑之后：Espero que…, Quiero que…, Cuando…', [
    ['我希望你们旅途愉快。', 'tener', S, 4, 'Espero que {v} buen viaje.'],
    ['我想让你来我家。', 'venir', S, 1, 'Quiero que {v} a mi casa.'],
    ['你们多喝水很重要。', 'beber', S, 4, 'Es importante que {v} agua.'],
    ['你到了就给我打电话。', 'llegar', S, 1, 'Cuando {v}, llámame.'],
    ['但愿明天不下雨。', 'llover', S, 2, 'Ojalá no {v} mañana.'],
    ['我不觉得他会来。', 'venir', S, 2, 'No creo que {v}.'],
    ['我需要你帮我。', 'ayudar', S, 1, 'Necesito que me {v}.'],
    ['我不觉得那是真的。', 'ser', S, 2, 'No creo que {v} verdad.'],
    ['我希望你们能来。', 'poder', S, 4, 'Espero que {v} venir.'],
    ['我很高兴你在这儿。', 'estar', S, 1, 'Me alegra que {v} aquí.'],
    ['医生要我多休息。', 'descansar', S, 0, 'El médico quiere que {v} más.'],
    ['我想让他们知道。', 'saber', S, 5, 'Quiero que lo {v}.'],
    ['我希望我们明天去。', 'ir', S, 3, 'Espero que {v} mañana.'],
    ['他们要我早点到。', 'llegar', S, 0, 'Quieren que {v} pronto.'],
    ['希望你睡个好觉。', 'dormir', S, 1, 'Espero que {v} bien.'],
    ['你们最好点海鲜饭。', 'pedir', S, 4, 'Es mejor que {v} la paella.'],
    ['重要的是你们玩得开心。', 'divertirse', S, 4, 'Lo importante es que {v}.'],
    ['我要你跟我说实话。', 'decir', S, 1, 'Quiero que me {v} la verdad.'],
    ['等我们有时间就去。', 'tener', S, 3, 'Cuando {v} tiempo, vamos.'],
    ['我不想让你们担心。', 'preocuparse', S, 4, 'No quiero que {v}.'],
  ], { advanced: true }),
];

/** The verb form an item asks for ("fui", "me levanté"); '' when the verb is not one (never, for the sets above). */
export function esDrillForm(item: EsDrillItem): string {
  return esConjugateForm(item.verb, item.tense, item.person) ?? '';
}

/** [item]'s template with [formText] in `{v}`'s place, capitalised when the sentence starts with it ("¿Viste …?"). */
function fill(item: EsDrillItem, formText: string): string {
  const at = item.es.indexOf('{v}');
  let form = formText;
  const before = item.es.slice(0, at);
  if (at >= 0 && !/\p{L}/u.test(before)) form = form.charAt(0).toUpperCase() + form.slice(1);
  return item.es.replace('{v}', form);
}

/** The answer: the template with its form. */
export function esDrillSentence(item: EsDrillItem): string {
  return fill(item, esDrillForm(item));
}

/**
 * `right` — the verb form and the sentence; `verb_ok` — the verb form, the rest of the sentence differs;
 * `no_pronoun` — a reflexive verb's form without its pronoun ("levanté" for "me levanté": not quite);
 * `other_form` — another form of the same verb ([EsDrillCheck.saidAs] names it); `wrong` — the verb isn't there;
 * `empty` — nothing said.
 */
export type EsDrillVerdict = 'right' | 'verb_ok' | 'no_pronoun' | 'other_form' | 'wrong' | 'empty';

export interface EsDrillCheck {
  verdict: EsDrillVerdict;
  /** The verb form was said (right / verb_ok): the drill counts it. */
  ok: boolean;
  /** The verb word asked for ("levanté"). */
  form: string;
  /** Her word in its place (other_form: the form she said; wrong: what the line-up put there, if anything). */
  said: string | null;
  /** What [said] is: its tense(s) / person(s) of the same verb (other_form only). */
  saidAs: EsFormMatch[];
  /** The reflexive pronoun she left out (no_pronoun only). */
  missing: string | null;
  /** The whole sentence against hers (shared/es/answer.ts) — for the marked "你说的" line. */
  sentence: EsAnswerCheck;
}

/** [run] appears in [words] as consecutive words. */
function hasRun(words: readonly string[], run: readonly string[]): boolean {
  if (run.length === 0) return false;
  for (let i = 0; i + run.length <= words.length; i++) {
    if (run.every((w, k) => words[i + k] === w)) return true;
  }
  return false;
}

/**
 * Her words (a transcript) against the item: the verb form decides. The form counts when one of her words IS it
 * (capitals aside), or when the word lined up in its place differs only by a stress-neutral accent (sé said as
 * "se"); a reflexive form also needs its pronoun somewhere in her words. An item's `alt` phrases count as the form.
 * Naming the form she said instead needs an exact match ("de" is never "dé"). Deterministic.
 */
export function checkEsDrill(said: string, item: EsDrillItem): EsDrillCheck {
  const full = esDrillForm(item);
  const form = esVerbWord(full);
  let sentence = checkEsAnswer(said, esDrillSentence(item));
  if (sentence.verdict === 'empty') return { form, sentence, verdict: 'empty', ok: false, said: null, saidAs: [], missing: null };
  const hers = esWords(said);
  const folded = hers.map(esFold);
  const placed = sentence.words.find((w) => w.expected !== null && w.said !== null && esFold(w.expected) === esFold(form))?.said ?? null;
  const verbSaid = folded.includes(esFold(form)) || (placed !== null && esWordMatch(placed, form) !== null);
  const whole = (s: EsAnswerCheck): EsDrillVerdict => (s.verdict === 'right' || s.verdict === 'accent' ? 'right' : 'verb_ok');
  if (verbSaid) {
    const formWords = esWords(full);
    const pronoun = formWords.length > 1 ? formWords[0] : null;
    if (pronoun !== null && !folded.includes(esFold(pronoun))) {
      return { form, sentence, verdict: 'no_pronoun', ok: false, said: form, saidAs: [], missing: pronoun };
    }
    return { form, sentence, verdict: whole(sentence), ok: true, said: form, saidAs: [], missing: null };
  }
  for (const alt of item.alt ?? []) {
    if (hasRun(folded, esWords(alt).map(esFold))) {
      sentence = checkEsAnswer(said, fill(item, alt));
      return { form, sentence, verdict: whole(sentence), ok: true, said: alt, saidAs: [], missing: null };
    }
  }
  // The word the line-up put in the verb's place, else any of her words that is a form of the same verb.
  const candidates = placed !== null ? [placed, ...hers] : hers;
  for (const w of candidates) {
    const as = esIdentifyForm(item.verb, w);
    if (as.length > 0) return { form, sentence, verdict: 'other_form', ok: false, said: w, saidAs: as, missing: null };
  }
  return { form, sentence, verdict: 'wrong', ok: false, said: placed, saidAs: [], missing: null };
}
