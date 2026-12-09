/**
 * 情景对话 — the Spanish app's voice role-play (docs/SPANISH_APP.md "情景对话 voice role-play"): the
 * scenarios of life in Spain, the two levels, and the pure rules both the worker and the app need
 * (what a start / turn request may carry, the summary's shape). Claude's own prompt is in the
 * worker's claude-agent context `es_roleplay`; this file holds only data and checks.
 *
 * The learner speaks Spanish (push-to-talk, transcribed on the phone), Claude answers in role —
 * Spanish only, short, never correcting — and its line is spoken by her es-ES voice. "结束" turns
 * the conversation into a correction summary with Chinese explanations; each item can become a
 * speaking card (POST /api/es/notes).
 */
import { esCardTextProblems } from './standard';
import { parseEsErrorTag, type EsErrorTag } from './errors';

export type EsRolePlayLevel = 'A2' | 'B1';
export const ES_ROLEPLAY_LEVELS: readonly EsRolePlayLevel[] = ['A2', 'B1'];
export const ES_ROLEPLAY_DEFAULT_LEVEL: EsRolePlayLevel = 'A2';

/** The provider's speaking rate of Claude's lines per level (cards are 0.9). */
export const ES_ROLEPLAY_TTS_RATE: Record<EsRolePlayLevel, number> = { A2: 0.85, B1: 1.0 };

export interface EsRolePlayScenario {
  id: string;
  emoji: string;
  /** Shown to her (Chinese). */
  title_zh: string;
  desc_zh: string;
  /** For Claude (English prompt; Claude speaks Spanish). */
  situation: string;
  ai_role: string;
  learner_role: string;
  /** What she is trying to get done — Claude steers towards it. */
  goal: string;
}

/** The id of "自定义": her own situation, described in her words. */
export const ES_ROLEPLAY_CUSTOM_ID = 'custom';

export const ES_ROLEPLAY_SCENARIOS: readonly EsRolePlayScenario[] = [
  {
    id: 'centro_salud',
    emoji: '🏥',
    title_zh: '在医疗中心预约看病',
    desc_zh: '在 centro de salud 的前台，说明哪里不舒服，约家庭医生',
    situation: 'At the front desk (admisión) of a public health centre (centro de salud) in Spain.',
    ai_role: 'the receptionist at the front desk of the centro de salud',
    learner_role: 'a patient registered at this centro de salud who feels unwell',
    goal: 'get an appointment with her médico de cabecera (when, what to bring, la tarjeta sanitaria)',
  },
  {
    id: 'cita_previa',
    emoji: '📞',
    title_zh: '打电话预约（cita previa）',
    desc_zh: '打电话约时间办手续：说清楚要办什么、哪天方便',
    situation: 'A phone call to book an appointment (cita previa) at a public office in Spain to renew her residence card (TIE).',
    ai_role: 'the person who answers the cita previa phone line',
    learner_role: 'a foreign resident who needs an appointment to renew her residence card',
    goal: 'book a day and time, and find out which documents to bring',
  },
  {
    id: 'empadronamiento',
    emoji: '🏛️',
    title_zh: '在市政厅办居住登记',
    desc_zh: '在 ayuntamiento 办 empadronamiento：带什么材料、多久能拿到证明',
    situation: 'At the counter of the town hall (ayuntamiento) to register at a new address (empadronarse).',
    ai_role: 'the civil servant at the padrón counter of the ayuntamiento',
    learner_role: 'someone who has just moved to a new flat in this town',
    goal: 'register at the new address and get the certificado de empadronamiento',
  },
  {
    id: 'gestoria',
    emoji: '🗂️',
    title_zh: '在代办所（gestoría）咨询',
    desc_zh: '问报税（la renta）怎么办、要准备什么、多少钱',
    situation: 'In a small gestoría (an office that handles taxes and paperwork for people) in Spain.',
    ai_role: 'the gestor / gestora who takes new clients',
    learner_role: 'a resident who needs help with her annual income tax return (la declaración de la renta)',
    goal: 'understand what they need from her, the deadline and the price',
  },
  {
    id: 'casero_averia',
    emoji: '🔧',
    title_zh: '告诉房东家里东西坏了',
    desc_zh: '打电话给房东：热水器坏了、洗衣机漏水，约人来修',
    situation: 'A phone call to her landlord (el casero / la casera): something in the rented flat has broken (the water heater gives no hot water).',
    ai_role: 'the landlord of her rented flat — polite but busy, and asks practical questions',
    learner_role: 'the tenant',
    goal: 'explain the problem clearly and agree when someone will come to fix it',
  },
  {
    id: 'mercadona',
    emoji: '🛒',
    title_zh: '在超市（Mercadona）买东西',
    desc_zh: '在熟食柜台买火腿奶酪、问价格、要多少克',
    situation: 'At the deli counter (charcutería) of a big supermarket like Mercadona in Spain.',
    ai_role: 'the shop assistant at the deli counter',
    learner_role: 'a customer',
    goal: 'buy ham and cheese in the amount she wants (grams, sliced or not) and pay',
  },
  {
    id: 'farmacia',
    emoji: '💊',
    title_zh: '在药店买药',
    desc_zh: '说症状、问怎么吃、要不要处方',
    situation: 'In a pharmacy (farmacia) in Spain.',
    ai_role: 'the pharmacist',
    learner_role: 'a customer with a sore throat and a slight fever for two days',
    goal: 'describe her symptoms, get something suitable and understand how to take it',
  },
];

export function esRolePlayScenario(id: unknown): EsRolePlayScenario | null {
  return typeof id === 'string' ? ES_ROLEPLAY_SCENARIOS.find((s) => s.id === id) ?? null : null;
}

export function parseEsRolePlayLevel(v: unknown): EsRolePlayLevel | null {
  return v === 'A2' || v === 'B1' ? v : null;
}

/** Her own situation ("自定义"), as many characters as a short paragraph. */
export const ES_ROLEPLAY_CUSTOM_MAX = 200;
/** One spoken turn (a transcript) at most. */
export const ES_ROLEPLAY_TEXT_MAX = 600;
/** Her turns in one conversation at most (then she ends it and gets her summary). */
export const ES_ROLEPLAY_MAX_TURNS = 30;
/** Corrections in a summary at most. */
export const ES_ROLEPLAY_MAX_CORRECTIONS = 8;

/** What a role-play thread carries (stored as its context). */
export interface EsRolePlayContext {
  kind: 'es_roleplay';
  scenario_id: string;
  level: EsRolePlayLevel;
  /** "自定义": her description of the situation. */
  custom?: string;
}

export type EsRolePlayStartProblem = 'unknown_scenario' | 'custom_required' | 'custom_too_long' | 'bad_level';

/** A start request checked: the context to store, or why not. */
export function parseEsRolePlayStart(body: unknown): { ok: true; context: EsRolePlayContext } | { ok: false; problem: EsRolePlayStartProblem } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const level = b.level === undefined || b.level === null ? ES_ROLEPLAY_DEFAULT_LEVEL : parseEsRolePlayLevel(b.level);
  if (!level) return { ok: false, problem: 'bad_level' };
  if (b.scenario_id === ES_ROLEPLAY_CUSTOM_ID) {
    const custom = typeof b.custom === 'string' ? b.custom.replace(/\s+/g, ' ').trim() : '';
    if (!custom) return { ok: false, problem: 'custom_required' };
    if (custom.length > ES_ROLEPLAY_CUSTOM_MAX) return { ok: false, problem: 'custom_too_long' };
    return { ok: true, context: { kind: 'es_roleplay', scenario_id: ES_ROLEPLAY_CUSTOM_ID, level, custom } };
  }
  if (!esRolePlayScenario(b.scenario_id)) return { ok: false, problem: 'unknown_scenario' };
  return { ok: true, context: { kind: 'es_roleplay', scenario_id: b.scenario_id as string, level } };
}

/** The stored context back (tolerant: a bad row reads as the first scenario at A2). */
export function parseStoredEsRolePlay(json: string | null | undefined): EsRolePlayContext {
  let raw: Record<string, unknown> = {};
  try {
    const v = json ? JSON.parse(json) : null;
    if (v && typeof v === 'object') raw = v as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  const parsed = parseEsRolePlayStart(raw);
  return parsed.ok ? parsed.context : { kind: 'es_roleplay', scenario_id: ES_ROLEPLAY_SCENARIOS[0].id, level: ES_ROLEPLAY_DEFAULT_LEVEL };
}

/** The title of a conversation in her list (Chinese). */
export function esRolePlayTitle(ctx: EsRolePlayContext): string {
  if (ctx.scenario_id === ES_ROLEPLAY_CUSTOM_ID) {
    // By code point: an emoji is never cut in half.
    const c = Array.from(ctx.custom ?? '');
    return `自定义：${c.length > 30 ? `${c.slice(0, 29).join('')}…` : c.join('')}`;
  }
  return esRolePlayScenario(ctx.scenario_id)?.title_zh ?? '情景对话';
}

/** Her spoken turn, cleaned: one line, trimmed; '' when there is nothing to send. */
export function cleanEsRolePlayText(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim();
}

/** Spans of her turn the speech recognizer was unsure of, at most this many (each ≤ 40 characters). */
export const ES_ROLEPLAY_UNSURE_MAX = 10;

/**
 * The low-confidence spans the phone sent with her turn (Soniox token confidence): trimmed, short, only
 * ones that are really in her text. The summary treats them as "maybe misheard", never as her mistake.
 */
export function cleanEsRolePlayUnsure(v: unknown, text: string): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== 'string') continue;
    const t = x.replace(/\s+/g, ' ').trim();
    if (!t || t.length > 40 || !text.includes(t) || out.includes(t)) continue;
    out.push(t);
    if (out.length >= ES_ROLEPLAY_UNSURE_MAX) break;
  }
  return out;
}

/**
 * Claude's line as it is spoken and shown: no stage directions (*sonríe*, [pausa]) and no Markdown —
 * the prompt forbids both; this is the safety net, because TTS would read them. '' = nothing usable.
 */
export function cleanEsRolePlayReply(text: string): string {
  return text
    .replace(/(^|\s)\*[^*\n]{1,60}\*(?=[\s.,!?]|$)/g, '$1')
    .replace(/\[[^\]\n]{0,80}\]/g, '')
    .replace(/[*_#`]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

// ---------- the summary ("结束") ----------

/** One thing to say better: what she said, the natural Castilian version, why — in Chinese. */
export interface EsRolePlayCorrection {
  /** Her words as transcribed ('' = a useful phrase for this situation she didn't use). */
  said: string;
  /** The natural Castilian Spanish — a clean card text (the Spanish card standard). */
  better: string;
  /** What `better` means, in Chinese (the card's meaning). */
  meaning: string;
  /** Why, in Chinese: 1–2 short lines. */
  why: string;
  /** The kind of mistake (shared/es/errors.ts; 'other' when the model gave none — summaries made before tags). */
  tag: EsErrorTag;
}

export interface EsRolePlaySummary {
  /** One or two encouraging, concrete sentences in Chinese. */
  overall: string;
  corrections: EsRolePlayCorrection[];
}

const HAN = /[㐀-䶿一-鿿豈-﫿]/;

/**
 * A summary from the model, checked: Chinese where it must be Chinese, and every `better` a text the
 * Spanish card standard accepts (so "＋ 加成口语卡片" never fails on it). Throws with the reasons —
 * `structuredCall` sends them back for a repair.
 */
export function validateEsRolePlaySummary(raw: unknown): EsRolePlaySummary {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const overall = str(o.overall);
  const problems: string[] = [];
  if (!overall || !HAN.test(overall)) problems.push('overall must be one or two sentences in simplified Chinese');
  const items = Array.isArray(o.corrections) ? o.corrections : [];
  const corrections: EsRolePlayCorrection[] = [];
  items.slice(0, ES_ROLEPLAY_MAX_CORRECTIONS).forEach((it, i) => {
    const r = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
    const c: EsRolePlayCorrection = { said: str(r.said), better: str(r.better).replace(/\s+/g, ' '), meaning: str(r.meaning), why: str(r.why), tag: parseEsErrorTag(r.tag) };
    const card = esCardTextProblems({ spanish: c.better, meaning: c.meaning });
    for (const p of card) problems.push(`corrections[${i}].${p.field === 'spanish' ? 'better' : 'meaning'}: ${p.message}`);
    if (!c.why || !HAN.test(c.why)) problems.push(`corrections[${i}].why must be in simplified Chinese`);
    if (c.said && c.said.toLowerCase() === c.better.toLowerCase()) problems.push(`corrections[${i}]: better is the same as what she said — leave that item out`);
    corrections.push(c);
  });
  if (problems.length) throw new Error(problems.join('; '));
  return { overall, corrections };
}

/** A stored summary back (null when it isn't one). */
export function parseStoredEsRolePlaySummary(json: string | null | undefined): EsRolePlaySummary | null {
  try {
    return validateEsRolePlaySummary(json ? JSON.parse(json) : null);
  } catch {
    return null;
  }
}
