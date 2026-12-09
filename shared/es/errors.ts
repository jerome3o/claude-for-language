/**
 * 我的常见错误 — error tracking in the Spanish app (docs/SPANISH_APP.md "我的常见错误 error tracking"): the ONE
 * taxonomy of the mistakes a Chinese speaker typically makes in Spanish. Every correction Claude writes for her
 * (the role-play summary after "结束", the one-minute monologue's feedback) carries one of these tags; the server
 * counts her own mistakes by tag over time, and a "专项练习" bumps the speaking cards of one tag's corrections to
 * today (the existing "⚡ Study it today" bumps — no new scheduler).
 *
 * The app shows the Chinese titles (its copy in es-app `ui/errors/ErrorsZh.kt`, checked against this file by
 * `ErrorsRulesTest`). Pure: no I/O.
 */

export const ES_ERROR_TAGS = ['ser_estar', 'por_para', 'articles', 'gender_agreement', 'verb_tense', 'preposition', 'other'] as const;
export type EsErrorTag = (typeof ES_ERROR_TAGS)[number];

export interface EsErrorType {
  tag: EsErrorTag;
  emoji: string;
  /** Shown to her (Chinese). */
  title_zh: string;
  /** Why it is hard for a Chinese speaker, in one or two short lines (Chinese). */
  desc_zh: string;
  /** For the model: what belongs under this tag (English). */
  definition: string;
}

export const ES_ERROR_TYPES: readonly EsErrorType[] = [
  {
    tag: 'ser_estar',
    emoji: '⚖️',
    title_zh: 'ser 还是 estar',
    desc_zh: '中文只有一个“是”。ser 说本质、身份、职业；estar 说状态、位置、感觉。',
    definition: 'ser / estar confusion (es / está, soy / estoy …), including estar for location and states, ser for identity and characteristics',
  },
  {
    tag: 'por_para',
    emoji: '🔀',
    title_zh: 'por 还是 para',
    desc_zh: '都可能译成“为了 / 给”。para 指目的、对象、期限；por 指原因、经过、交换、时段。',
    definition: 'por / para confusion',
  },
  {
    tag: 'articles',
    emoji: '📰',
    title_zh: '冠词',
    desc_zh: '中文没有冠词。名词前要不要 el / la / un / una，常常漏掉或多加。',
    definition: 'a missing, extra or wrong article (el / la / los / las / un / una, al / del), including definite vs indefinite',
  },
  {
    tag: 'gender_agreement',
    emoji: '⚥',
    title_zh: '阴阳性和词尾一致',
    desc_zh: '名词分阴阳性，冠词和形容词要跟着变：una casa bonita，los niños pequeños。',
    definition: 'noun gender and agreement: article / adjective / participle / pronoun not matching the noun in gender or number (un cita, la problema, las chicas cansados)',
  },
  {
    tag: 'verb_tense',
    emoji: '⏳',
    title_zh: '动词时态和变位',
    desc_zh: '中文动词不变形。人称变位、过去时（indefinido / imperfecto）、虚拟式最容易出错。',
    definition: 'verb tense, mood or conjugation: wrong person / number ending, present instead of past, indefinido vs imperfecto, missing subjuntivo, infinitive left unconjugated',
  },
  {
    tag: 'preposition',
    emoji: '📍',
    title_zh: '介词',
    desc_zh: 'a / en / de / con 的用法和中文不对应：voy a Madrid，estoy en casa，pienso en ti。',
    definition: 'a wrong, missing or extra preposition other than por / para (a, en, de, con, desde hace …), including personal a',
  },
  {
    tag: 'other',
    emoji: '💡',
    title_zh: '用词和其他',
    desc_zh: '用词、说法不地道、语序等其他问题。',
    definition: 'anything else: word choice, a phrase that is correct but not what people in Spain say, word order, a Chinese word she used, a useful phrase she did not use',
  },
];

/** A tag from the model or a stored row: anything unknown is 'other'. */
export function parseEsErrorTag(v: unknown): EsErrorTag {
  return typeof v === 'string' && (ES_ERROR_TAGS as readonly string[]).includes(v) ? (v as EsErrorTag) : 'other';
}

/** A tag in a URL: the tag, or null when it is none of ours (the route answers 404). */
export function esErrorTagOrNull(v: unknown): EsErrorTag | null {
  return typeof v === 'string' && (ES_ERROR_TAGS as readonly string[]).includes(v) ? (v as EsErrorTag) : null;
}

export function esErrorType(tag: EsErrorTag): EsErrorType {
  return ES_ERROR_TYPES.find((t) => t.tag === tag) ?? ES_ERROR_TYPES[ES_ERROR_TYPES.length - 1];
}

/** The tag's description for a model's tool schema: every tag and what goes under it. */
export const ES_ERROR_TAG_GUIDE = `The kind of mistake, one of: ${ES_ERROR_TYPES.map((t) => `${t.tag} = ${t.definition}`).join('; ')}. Pick the main one; a useful phrase she did not use (said = "") is other.`;

/**
 * "我们听到的是「…」" — the correction rests on what speech recognition heard, which may not be what she said
 * (docs/SPANISH_APP.md "Transcription"): such an item is shown, but never counted as her mistake.
 */
export function isHeardCaveat(why: string): boolean {
  return /^\s*我们听到的是/u.test(why);
}

/** Lower case, punctuation (¿ ¡ . , …) out, one space between words — to find her words in what was heard. */
export function foldEsHeard(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s'’]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Does this correction count as one of HER mistakes? Her words were there, it is not a maybe-misheard item, and —
 * when [heard] (what she said, as transcribed) is given — `said` really is in it (never a model's paraphrase).
 */
export function countsAsEsMistake(c: { said: string; why: string }, heard?: string): boolean {
  if (!c.said.trim() || isHeardCaveat(c.why)) return false;
  if (heard === undefined) return true;
  const said = foldEsHeard(c.said);
  return !!said && ` ${foldEsHeard(heard)} `.includes(` ${said} `);
}

/** Weeks in the trend (7-day windows ending now, oldest first). */
export const ES_ERROR_WEEKS = 8;

/** A 专项练习 takes at most this many of one tag's corrections (the newest), as speaking cards bumped to today. */
export const ES_FOCUS_REVIEW_MAX = 8;

const DAY_MS = 86_400_000;

/**
 * Counts per 7-day window ending at [now], oldest first ([weeks] numbers): window i (from the end) covers
 * (now − 7(i+1) days, now − 7i days]. Times are ISO or SQLite UTC ('YYYY-MM-DD HH:MM:SS'); unreadable ones are
 * skipped. Pure.
 */
export function esWeeklyCounts(times: readonly string[], now: number, weeks = ES_ERROR_WEEKS): number[] {
  const out = new Array<number>(weeks).fill(0);
  for (const t of times) {
    const ms = parseTime(t);
    if (ms === null || ms > now) continue;
    const back = Math.floor((now - ms) / (7 * DAY_MS));
    if (back < weeks) out[weeks - 1 - back] += 1;
  }
  return out;
}

/** ISO or SQLite UTC time → epoch ms (null when unreadable). */
export function parseTime(t: string): number | null {
  if (!t) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(t) ? `${t.replace(' ', 'T')}Z` : t;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}
