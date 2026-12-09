/**
 * 动词变位 — the Spanish app's conjugation engine (docs/SPANISH_APP.md "动词变位 spoken conjugation drills").
 * Deterministic, no model: the six persons (Castilian — vosotros included) of the presente, the pretérito
 * indefinido, the pretérito imperfecto and the presente de subjuntivo, for regular verbs and the common
 * irregular / stem-changing / spelling-changing ones ([ES_VERBS]). A verb not in the table is conjugated as
 * regular (with the regular spelling changes: busqué, llegué, empecé, cojo, conozco, sigo, construyo, leyó).
 *
 * The drills (shared/es/drills.ts) use it to write each prompt's answer and to tell which form she said
 * instead ("iba" → imperfecto, yo).
 *
 * Ported to Kotlin (android-lab core `es/EsConjugation.kt`; [ES_VERBS] is generated into
 * `es/EsConjugationData.kt` by android-lab/parity/gen-es-conjugation.ts), parity-tested
 * (parity/fixtures/es-conjugation.ts): change both together.
 */
import { esFold, esWords } from './answer';

export type EsTense = 'presente' | 'indefinido' | 'imperfecto' | 'subjuntivo';
export const ES_TENSES: readonly EsTense[] = ['presente', 'indefinido', 'imperfecto', 'subjuntivo'];

/** The tense names Chinese textbooks of Spanish use. */
export const ES_TENSE_ZH: Readonly<Record<EsTense, string>> = {
  presente: '现在时',
  indefinido: '简单过去时',
  imperfecto: '过去未完成时',
  subjuntivo: '虚拟式现在时',
};

/** …and the Spanish ones. */
export const ES_TENSE_ES: Readonly<Record<EsTense, string>> = {
  presente: 'presente',
  indefinido: 'pretérito indefinido',
  imperfecto: 'pretérito imperfecto',
  subjuntivo: 'presente de subjuntivo',
};

/** Person 0–5: yo, tú, él / ella / usted, nosotros, vosotros, ellos / ellas / ustedes. */
export type EsPerson = 0 | 1 | 2 | 3 | 4 | 5;
export const ES_PERSONS: readonly string[] = ['yo', 'tú', 'él / ella / usted', 'nosotros', 'vosotros', 'ellos / ellas / ustedes'];
export const ES_PERSONS_ZH: readonly string[] = ['我', '你', '他 / 她 / 您', '我们', '你们', '他们 / 她们 / 您们'];

/** A verb's irregularities; every field is optional (an empty spec = regular). */
export interface EsVerbSpec {
  /** Its meaning in Chinese. */
  zh: string;
  /**
   * Stem change in the presente's yo, tú, él, ellos (and the subjuntivo's): e→ie, o→ue (jugar: u→ue), e→i.
   * An -ir verb with one also has the small change (e→i, o→u) in the indefinido's él / ellos and the
   * subjuntivo's nosotros / vosotros (sintió, durmamos, pidieron).
   */
  stem?: 'ie' | 'ue' | 'i';
  /** An irregular presente yo ("tengo"): the subjuntivo is built on its stem for every person (tenga, tengamos). */
  yo?: string;
  /** A strong indefinido stem ("tuv" → tuve, tuviste, tuvo, tuvimos, tuvisteis, tuvieron; a j-stem: -eron). */
  strong?: string;
  /** Whole tenses that follow no pattern (six forms). */
  presente?: string[];
  indefinido?: string[];
  imperfecto?: string[];
  subjuntivo?: string[];
}

/**
 * The verbs the drills use, with their irregularities. Data only (it is generated into the Kotlin port):
 * keep every value JSON.
 */
export const ES_VERBS: Readonly<Record<string, EsVerbSpec>> = {
  ser: {
    zh: '是',
    presente: ['soy', 'eres', 'es', 'somos', 'sois', 'son'],
    indefinido: ['fui', 'fuiste', 'fue', 'fuimos', 'fuisteis', 'fueron'],
    imperfecto: ['era', 'eras', 'era', 'éramos', 'erais', 'eran'],
    subjuntivo: ['sea', 'seas', 'sea', 'seamos', 'seáis', 'sean'],
  },
  estar: {
    zh: '在；处于（状态）',
    presente: ['estoy', 'estás', 'está', 'estamos', 'estáis', 'están'],
    strong: 'estuv',
    subjuntivo: ['esté', 'estés', 'esté', 'estemos', 'estéis', 'estén'],
  },
  ir: {
    zh: '去',
    presente: ['voy', 'vas', 'va', 'vamos', 'vais', 'van'],
    indefinido: ['fui', 'fuiste', 'fue', 'fuimos', 'fuisteis', 'fueron'],
    imperfecto: ['iba', 'ibas', 'iba', 'íbamos', 'ibais', 'iban'],
    subjuntivo: ['vaya', 'vayas', 'vaya', 'vayamos', 'vayáis', 'vayan'],
  },
  haber: {
    zh: '有（存在）；助动词',
    presente: ['he', 'has', 'ha', 'hemos', 'habéis', 'han'],
    strong: 'hub',
    subjuntivo: ['haya', 'hayas', 'haya', 'hayamos', 'hayáis', 'hayan'],
  },
  dar: {
    zh: '给',
    presente: ['doy', 'das', 'da', 'damos', 'dais', 'dan'],
    indefinido: ['di', 'diste', 'dio', 'dimos', 'disteis', 'dieron'],
    subjuntivo: ['dé', 'des', 'dé', 'demos', 'deis', 'den'],
  },
  ver: {
    zh: '看见',
    presente: ['veo', 'ves', 've', 'vemos', 'veis', 'ven'],
    indefinido: ['vi', 'viste', 'vio', 'vimos', 'visteis', 'vieron'],
    imperfecto: ['veía', 'veías', 'veía', 'veíamos', 'veíais', 'veían'],
  },
  saber: {
    zh: '知道；会',
    presente: ['sé', 'sabes', 'sabe', 'sabemos', 'sabéis', 'saben'],
    strong: 'sup',
    subjuntivo: ['sepa', 'sepas', 'sepa', 'sepamos', 'sepáis', 'sepan'],
  },
  oír: {
    zh: '听见',
    presente: ['oigo', 'oyes', 'oye', 'oímos', 'oís', 'oyen'],
  },
  tener: { zh: '有', stem: 'ie', yo: 'tengo', strong: 'tuv' },
  venir: { zh: '来', stem: 'ie', yo: 'vengo', strong: 'vin' },
  decir: { zh: '说；告诉', stem: 'i', yo: 'digo', strong: 'dij' },
  hacer: { zh: '做；（天气）', yo: 'hago', strong: 'hic' },
  poner: { zh: '放', yo: 'pongo', strong: 'pus' },
  salir: { zh: '出去；出发', yo: 'salgo' },
  traer: { zh: '带来', yo: 'traigo', strong: 'traj' },
  caer: { zh: '掉；摔倒', yo: 'caigo' },
  poder: { zh: '能；可以', stem: 'ue', strong: 'pud' },
  querer: { zh: '想要；爱', stem: 'ie', strong: 'quis' },
  andar: { zh: '走路', strong: 'anduv' },
  conducir: { zh: '开车', strong: 'conduj' },
  traducir: { zh: '翻译', strong: 'traduj' },
  pensar: { zh: '想；打算', stem: 'ie' },
  empezar: { zh: '开始', stem: 'ie' },
  cerrar: { zh: '关；关门', stem: 'ie' },
  despertarse: { zh: '醒来', stem: 'ie' },
  entender: { zh: '明白', stem: 'ie' },
  perder: { zh: '丢失；错过', stem: 'ie' },
  nevar: { zh: '下雪', stem: 'ie' },
  preferir: { zh: '更喜欢', stem: 'ie' },
  sentir: { zh: '感到；遗憾', stem: 'ie' },
  sentirse: { zh: '感觉（身体、心情）', stem: 'ie' },
  divertirse: { zh: '玩得开心', stem: 'ie' },
  mentir: { zh: '说谎', stem: 'ie' },
  volver: { zh: '回来', stem: 'ue' },
  encontrar: { zh: '找到', stem: 'ue' },
  contar: { zh: '讲述；数', stem: 'ue' },
  costar: { zh: '花费；值（多少钱）', stem: 'ue' },
  recordar: { zh: '记得', stem: 'ue' },
  acostarse: { zh: '上床睡觉', stem: 'ue' },
  probar: { zh: '尝；试', stem: 'ue' },
  llover: { zh: '下雨', stem: 'ue' },
  almorzar: { zh: '吃午饭', stem: 'ue' },
  dormir: { zh: '睡觉', stem: 'ue' },
  morir: { zh: '死', stem: 'ue' },
  jugar: { zh: '玩；打（球）', stem: 'ue' },
  pedir: { zh: '要；点（菜）', stem: 'i' },
  servir: { zh: '服务；有用', stem: 'i' },
  repetir: { zh: '重复', stem: 'i' },
  seguir: { zh: '继续；跟着', stem: 'i' },
  elegir: { zh: '选择', stem: 'i' },
  vestirse: { zh: '穿衣服', stem: 'i' },
  conocer: { zh: '认识；了解' },
  parecer: { zh: '看起来；觉得' },
  construir: { zh: '建造' },
  leer: { zh: '读' },
  creer: { zh: '相信；认为' },
  coger: { zh: '拿；乘坐' },
  llegar: { zh: '到达' },
  buscar: { zh: '找' },
  pagar: { zh: '付钱' },
  sacar: { zh: '取出；拿出' },
  hablar: { zh: '说话' },
  trabajar: { zh: '工作' },
  estudiar: { zh: '学习' },
  comprar: { zh: '买' },
  tomar: { zh: '喝；拿；乘坐' },
  llamar: { zh: '打电话；叫' },
  cenar: { zh: '吃晚饭' },
  desayunar: { zh: '吃早饭' },
  cocinar: { zh: '做饭' },
  viajar: { zh: '旅行' },
  ayudar: { zh: '帮助' },
  esperar: { zh: '等；希望' },
  descansar: { zh: '休息' },
  necesitar: { zh: '需要' },
  olvidar: { zh: '忘记' },
  alquilar: { zh: '租' },
  levantarse: { zh: '起床' },
  ducharse: { zh: '洗澡' },
  quedarse: { zh: '留下；待' },
  mudarse: { zh: '搬家' },
  preocuparse: { zh: '担心' },
  comer: { zh: '吃' },
  beber: { zh: '喝' },
  aprender: { zh: '学会' },
  vender: { zh: '卖' },
  vivir: { zh: '住；生活' },
  escribir: { zh: '写' },
  abrir: { zh: '打开' },
  subir: { zh: '上去；上涨' },
  decidir: { zh: '决定' },
  recibir: { zh: '收到' },
};

type VerbClass = 'ar' | 'er' | 'ir';

const ENDINGS: Readonly<Record<EsTense, Readonly<Record<VerbClass, readonly string[]>>>> = {
  presente: {
    ar: ['o', 'as', 'a', 'amos', 'áis', 'an'],
    er: ['o', 'es', 'e', 'emos', 'éis', 'en'],
    ir: ['o', 'es', 'e', 'imos', 'ís', 'en'],
  },
  indefinido: {
    ar: ['é', 'aste', 'ó', 'amos', 'asteis', 'aron'],
    er: ['í', 'iste', 'ió', 'imos', 'isteis', 'ieron'],
    ir: ['í', 'iste', 'ió', 'imos', 'isteis', 'ieron'],
  },
  imperfecto: {
    ar: ['aba', 'abas', 'aba', 'ábamos', 'abais', 'aban'],
    er: ['ía', 'ías', 'ía', 'íamos', 'íais', 'ían'],
    ir: ['ía', 'ías', 'ía', 'íamos', 'íais', 'ían'],
  },
  subjuntivo: {
    ar: ['e', 'es', 'e', 'emos', 'éis', 'en'],
    er: ['a', 'as', 'a', 'amos', 'áis', 'an'],
    ir: ['a', 'as', 'a', 'amos', 'áis', 'an'],
  },
};

/** The strong indefinido's endings (tuve, tuviste, tuvo …). */
const STRONG_ENDINGS: readonly string[] = ['e', 'iste', 'o', 'imos', 'isteis', 'ieron'];
/** The persons whose stressed stem changes in the presente / subjuntivo (yo, tú, él, ellos). */
const BOOT: readonly boolean[] = [true, true, true, false, false, true];
const REFLEXIVE: readonly string[] = ['me', 'te', 'se', 'nos', 'os', 'se'];
const VOWELS = 'aeiouáéíóú';
const PLAIN: Readonly<Record<string, string>> = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' };

/** An infinitive taken apart: its base (without a reflexive "se"), class and stem. Null = not an infinitive. */
interface Parsed {
  base: string;
  reflexive: boolean;
  cls: VerbClass;
  stem: string;
}

function parse(infinitive: string): Parsed | null {
  const inf = infinitive.trim().toLowerCase();
  if (!/^[a-zñáéíóúü]+$/.test(inf)) return null;
  const reflexive = inf.length >= 4 && inf.endsWith('se') && /(ar|er|ir|ír)se$/.test(inf);
  const base = reflexive ? inf.slice(0, -2) : inf;
  const end = base.slice(-2);
  const cls: VerbClass | null = end === 'ar' ? 'ar' : end === 'er' ? 'er' : end === 'ir' || end === 'ír' ? 'ir' : null;
  if (!cls || base.length < 3 && base !== 'ir') return null;
  return { base, reflexive, cls, stem: base.slice(0, -2) };
}

/** e→ie / o→ue (u→ue when there is no o: jugar) / e→i on the stem's LAST such vowel. */
function strongStem(stem: string, change: 'ie' | 'ue' | 'i'): string {
  if (change === 'ue') {
    const o = stem.lastIndexOf('o');
    if (o >= 0) return stem.slice(0, o) + 'ue' + stem.slice(o + 1);
    const u = stem.lastIndexOf('u');
    return u >= 0 ? stem.slice(0, u) + 'ue' + stem.slice(u + 1) : stem;
  }
  const e = stem.lastIndexOf('e');
  return e >= 0 ? stem.slice(0, e) + change + stem.slice(e + 1) : stem;
}

/** The small change of an -ir stem-changing verb: o→u (ue verbs), else e→i. */
function weakStem(stem: string, change: 'ie' | 'ue' | 'i'): string {
  const v = change === 'ue' ? 'o' : 'e';
  const at = stem.lastIndexOf(v);
  return at >= 0 ? stem.slice(0, at) + (v === 'o' ? 'u' : 'i') + stem.slice(at + 1) : stem;
}

/** An -uir verb other than -guir / -quir (construir: construyo, construyó). */
function isUir(p: Parsed): boolean {
  return p.cls === 'ir' && p.base.endsWith('uir') && !p.base.endsWith('guir') && !p.base.endsWith('quir');
}

/** Stem + ending with the spelling rules that keep the sound (busqué, cojo, sigo, conozco, construyo, leyó, leíste). */
function join(p: Parsed, stem: string, ending: string, tense: EsTense): string {
  const first = PLAIN[ending[0]] ?? ending[0];
  let s = stem;
  let e = ending;
  if (p.cls === 'ar') {
    if (first === 'e') {
      if (s.endsWith('c')) s = s.slice(0, -1) + 'qu';
      else if (s.endsWith('g')) s = s.slice(0, -1) + 'gu';
      else if (s.endsWith('z')) s = s.slice(0, -1) + 'c';
    }
    return s + e;
  }
  if (first === 'a' || first === 'o') {
    if (s.endsWith('gu') && p.base.endsWith('guir')) s = s.slice(0, -1);
    else if (s.endsWith('g')) s = s.slice(0, -1) + 'j';
    else if (s.endsWith('c') && (p.base.endsWith('cer') || p.base.endsWith('cir'))) {
      const afterVowel = s.length >= 2 && VOWELS.includes(s[s.length - 2]);
      s = s.slice(0, -1) + (afterVowel ? 'zc' : 'z');
    }
  }
  if (isUir(p) && (first === 'a' || first === 'o' || first === 'e')) s += 'y';
  if (tense === 'indefinido' && s.length > 0) {
    const last = s[s.length - 1];
    const vowelStem = VOWELS.includes(last) && !s.endsWith('gu') && !s.endsWith('qu');
    if (vowelStem) {
      if (e === 'ió') e = 'yó';
      else if (e === 'ieron') e = 'yeron';
      else if (last !== 'u' && (e === 'iste' || e === 'imos' || e === 'isteis')) e = 'í' + e.slice(1);
    }
  }
  return s + e;
}

function forms(p: Parsed, spec: EsVerbSpec, tense: EsTense): string[] {
  const own = spec[tense];
  if (own) return [...own];
  const endings = ENDINGS[tense][p.cls];
  const change = spec.stem;
  switch (tense) {
    case 'presente': {
      const out = endings.map((e, i) => join(p, BOOT[i] && change ? strongStem(p.stem, change) : p.stem, e, tense));
      if (spec.yo) out[0] = spec.yo;
      return out;
    }
    case 'indefinido': {
      if (spec.strong) {
        const s = spec.strong;
        const out = STRONG_ENDINGS.map((e, i) => s + (i === 5 && s.endsWith('j') ? 'eron' : e));
        if (s.endsWith('c')) out[2] = s.slice(0, -1) + 'zo';
        return out;
      }
      return endings.map((e, i) => join(p, change && p.cls === 'ir' && (i === 2 || i === 5) ? weakStem(p.stem, change) : p.stem, e, tense));
    }
    case 'imperfecto':
      return endings.map((e) => join(p, p.stem, e, tense));
    case 'subjuntivo': {
      const yo = spec.yo ?? spec.presente?.[0];
      if (yo && yo.endsWith('o')) return endings.map((e) => yo.slice(0, -1) + e);
      return endings.map((e, i) => {
        let stem = p.stem;
        if (change && BOOT[i]) stem = strongStem(p.stem, change);
        else if (change && p.cls === 'ir') stem = weakStem(p.stem, change);
        return join(p, stem, e, tense);
      });
    }
  }
}

/** The verb's spec (the table's, else regular); null when [infinitive] is not one. */
export function esVerbSpec(infinitive: string): EsVerbSpec | null {
  const inf = infinitive.trim().toLowerCase();
  if (!parse(inf)) return null;
  return ES_VERBS[inf] ?? { zh: '' };
}

/**
 * The six forms of [infinitive] in [tense] (yo, tú, él, nosotros, vosotros, ellos). A reflexive verb's forms
 * carry their pronoun ("me levanto"). Null when it is not an infinitive.
 */
export function esConjugate(infinitive: string, tense: EsTense): string[] | null {
  const inf = infinitive.trim().toLowerCase();
  const p = parse(inf);
  if (!p) return null;
  // A reflexive verb's irregularities are its base's (sentirse = sentir) unless it has its own entry.
  const spec = ES_VERBS[inf] ?? ES_VERBS[p.base] ?? { zh: '' };
  const out = forms(p, spec, tense);
  return p.reflexive ? out.map((f, i) => `${REFLEXIVE[i]} ${f}`) : out;
}

/** One form; null when [infinitive] is not one. */
export function esConjugateForm(infinitive: string, tense: EsTense, person: EsPerson): string | null {
  return esConjugate(infinitive, tense)?.[person] ?? null;
}

/** The verb word of a form (a reflexive's last word: "me levanté" → "levanté"). */
export function esVerbWord(form: string): string {
  const w = esWords(form);
  return w[w.length - 1] ?? '';
}

export interface EsFormMatch {
  tense: EsTense;
  person: EsPerson;
}

/**
 * Which tense / person of [infinitive] [word] is ("iba" → imperfecto yo and él). Capitals never matter, but every
 * accent does: "de" is not "dé", "se" is not "sé" (a stress-neutral accent may pass the answer check, never a form's
 * name). Every match, in tense then person order; empty when it is no form of the verb.
 */
export function esIdentifyForm(infinitive: string, word: string): EsFormMatch[] {
  const out: EsFormMatch[] = [];
  if (!word.trim()) return out;
  for (const tense of ES_TENSES) {
    const all = esConjugate(infinitive, tense);
    if (!all) return out;
    all.forEach((f, i) => {
      if (esFold(word) === esFold(esVerbWord(f))) out.push({ tense, person: i as EsPerson });
    });
  }
  return out;
}
