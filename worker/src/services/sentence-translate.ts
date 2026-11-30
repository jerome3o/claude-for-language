/**
 * The Sentence Coach's Translate (English → Chinese): the fast first reply of a 🔤 Translate chat
 * (docs/CHAT.md "The Coach conversation" → "Translate: the natural way, and a question when it's ambiguous").
 *
 * Jerome, Nov 2026: "it jumps through hoops to translate it literally / faithfully. I want it to know it can
 * take liberties: if there's a more idiomatic way a Chinese person would say it, go with that — the spirit of
 * what I said, not the literal wording … And if there's ambiguity in my question, it could ask for
 * clarification before it answers." His example — "Is it normal for Chinese people to live in a province that
 * they didn't grow up in?" — came back as 中国人住在自己不是在那儿长大的省份，正常吗？ (an English relative
 * clause forced into Chinese) with a long note on relative clauses, while the alternatives (家乡…) were the
 * natural ones.
 *
 * So the RECOMMENDED line is what a native speaker would naturally say in that situation (restructured, words
 * dropped or added, the usual collocations and set phrases, the register the situation calls for), at the
 * learner's level when a natural option exists there; up to two alternatives (one may stay closer to the
 * English when that is instructive); the usage note says in a line or two where and why it departs from the
 * English. Or — only when the English genuinely means different things and guessing would teach the wrong
 * Chinese — a short question with 2–4 readings (shared/coach/clarify.ts). An answered question comes back
 * here with the reading: then always a translation, never a second question.
 *
 * One forced tool, thinking off, through `structuredCall` (docs/AI.md "Calling Claude reliably").
 */
import { structuredCall } from './structured-call';
import { SONNET_MODEL } from './models';
import { isClarifySkip, normalizeClarification, type CoachClarification } from '@shared/coach/clarify';
import { SentenceTranslation } from '../types';

/** The rules every Translate call follows (the clarify rule is added only when a question is allowed). */
export const SENTENCE_TRANSLATE_RULES = `You are a Chinese tutor who grew up in mainland China. A learner types an English sentence: they want to know how a Chinese person would actually SAY this — that is what they are here to learn, not a faithful rendering of the English.

The recommended translation — "primary" — is what a native speaker would naturally say in that situation:
- Translate the SPIRIT, not the wording. Restructure freely: drop words Chinese leaves implicit (subjects, pronouns, "it is…", articles), add the little words Chinese needs (吧, 呢, 啊, 一下, 挺…的), change the sentence shape, turn a noun phrase into a verb phrase.
- Never force English grammar into Chinese. An English relative clause ("a province they didn't grow up in"), a long noun phrase or a passive usually becomes a short clause, a set expression or a different angle in Chinese (外地 / 外省, 老家, 离开家乡…). If your Chinese sentence needs 的 to carry a clause that a Chinese speaker would say differently, rewrite it.
- Use the usual collocations and everyday set phrases where a Chinese person would (no showy 成语 — the everyday idiom of speech). Match the register of the situation: casual for chat with friends, polite (您, 请问, 麻烦…) only when the situation is.
- Prefer the simplest natural wording — the learner's level — when one exists; use a harder word only when the simple one would sound wrong or bookish.
- Questions sound like Chinese questions (…吗？, …吧？, …是不是…？, 一般…吗？), not word-for-word English ones.
- "english" on each line is a back-translation of the CHINESE as said (so the learner sees how it is put), not the learner's sentence copied.

Then:
- "alternatives": up to 2 other good ways to say it — a different register or angle, or one that stays closer to the English when seeing that is instructive. Each note says in a few words when you would use it instead (or "closer to the English, but less natural").
- "usage_note": one or two short lines saying where the recommended line departs from the English and why ("Chinese says 外地 — 'outside place' — instead of a relative clause"). Not a grammar lesson: no essays, no lists of rules.
- primary.note: at most one short sentence (or leave it out).

Format:
- Pinyin ALWAYS with tone marks (ā á ǎ à …), never tone numbers. Spaces between WORDS, not syllables (zhège, xǐhuan, wàidì). Write the 一 / 不 tone changes (yí gè, bú shì). Capitalise the first word and proper names; keep the sentence's punctuation.
- Simplified characters.
- Explanations in English, brief.

Answer with the translate_sentence tool.`;

const CLARIFY_RULE = `Ambiguous English: when — and ONLY when — the sentence means genuinely different things depending on how it is read, so that guessing would teach the learner the wrong Chinese, ask first instead of translating: fill "clarify" (a short English question and 2–4 short English readings to pick from) and leave the translation fields out. Good reasons: who "you" is or how many (你 / 您 / 你们), whether it is said to a friend or a stranger when the Chinese differs, which sense of a word ("I miss the bus" — missed it / long for it), statement vs question. NOT for trivia: tense, a detail the learner can fix later, or when one reading is clearly the most likely — then translate that reading and mention the other in the usage note.`;

const ALT_ITEM = {
  type: 'object',
  properties: {
    hanzi: { type: 'string' },
    pinyin: { type: 'string', description: 'Pinyin with tone marks, spaces between words' },
    english: { type: 'string', description: 'A back-translation of this Chinese, as said' },
    note: { type: 'string' },
  },
  required: ['hanzi', 'pinyin', 'english'],
};

function translateTool(allowClarify: boolean) {
  return {
    name: 'translate_sentence',
    description: allowClarify
      ? 'Return the natural translation (primary), up to two alternatives and a short note — or, only when the English is genuinely ambiguous, a clarifying question instead.'
      : 'Return the natural translation (primary), up to two alternatives and a short note.',
    input_schema: {
      type: 'object' as const,
      properties: {
        ...(allowClarify
          ? {
              clarify: {
                type: 'object',
                description: 'ONLY for genuinely ambiguous English: the question to ask instead of translating. Leave out otherwise.',
                properties: {
                  question: { type: 'string', description: 'One short English question' },
                  options: { type: 'array', items: { type: 'string' }, description: '2–4 short English readings to pick from' },
                },
                required: ['question', 'options'],
              },
            }
          : {}),
        primary: { ...ALT_ITEM, description: 'What a native speaker would naturally say; note = optional, one short sentence' },
        alternatives: { type: 'array', items: ALT_ITEM, description: 'Up to 2; note = when you would use it instead' },
        usage_note: { type: 'string', description: 'One or two short lines: where and why the recommended line departs from the English' },
      },
      required: allowClarify ? [] : ['primary', 'alternatives'],
    },
  };
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Shape-check and clean the tool input; throws (→ retried) when the essentials are missing. */
export function normalizeTranslation(raw: unknown, sentence: string): SentenceTranslation {
  const r = (raw ?? {}) as Record<string, any>;
  const alt = (a: any) => ({ hanzi: str(a?.hanzi), pinyin: str(a?.pinyin), english: str(a?.english), note: str(a?.note) || undefined });
  const primary = alt(r.primary);
  if (!primary.hanzi || !primary.pinyin) throw new Error('Invalid sentence translation structure from AI');
  if (!primary.english) primary.english = sentence.trim();
  const seen = new Set([primary.hanzi]);
  return {
    originalInput: sentence.trim(),
    primary,
    alternatives: (Array.isArray(r.alternatives) ? r.alternatives : [])
      .map(alt)
      .filter((a: { hanzi: string; pinyin: string }) => a.hanzi && a.pinyin && !seen.has(a.hanzi) && !!seen.add(a.hanzi))
      .slice(0, 2),
    words: [],
    grammar_points: [],
    usage_note: str(r.usage_note) || undefined,
  };
}

export type TranslateOutcome = { kind: 'translation'; translation: SentenceTranslation } | { kind: 'clarify'; clarify: CoachClarification };

/**
 * The tool's answer: a clarification when one is allowed and the model asked a usable question (and gave no
 * translation), else the translation (throws when neither is there → structuredCall retries).
 */
export function normalizeTranslateOutcome(raw: unknown, sentence: string, allowClarify: boolean): TranslateOutcome {
  const r = (raw ?? {}) as Record<string, unknown>;
  const hasTranslation = !!(r.primary && typeof r.primary === 'object' && str((r.primary as Record<string, unknown>).hanzi));
  if (allowClarify && !hasTranslation) {
    const clarify = normalizeClarification(r.clarify, sentence);
    if (clarify) return { kind: 'clarify', clarify };
  }
  return { kind: 'translation', translation: normalizeTranslation(raw, sentence) };
}

export interface TranslateOptions {
  /** May the reply be a question (the app can show one, and nothing was asked yet)? Default false. */
  allowClarify?: boolean;
  /** The question asked and his answer (a chip's words, his own, or "Just translate it"). */
  clarification?: { question: string; answer: string } | null;
  /** A sample of words the learner has started (their level). */
  knownWords?: string[];
  /** Test seam. */
  client?: Parameters<typeof structuredCall>[0]['client'];
}

/** The user turn: the sentence, the learner's level, and the reading he picked. */
export function translateUserMessage(sentence: string, opts: Pick<TranslateOptions, 'clarification' | 'knownWords'> = {}): string {
  const parts = [`How would a Chinese person say this?\n\n${sentence.trim()}`];
  const known = (opts.knownWords ?? []).filter(Boolean).slice(0, 60);
  if (known.length) parts.push(`The learner's level — some words they have started: ${known.join('、')}. Prefer wording at this level when it is just as natural.`);
  const c = opts.clarification;
  if (c) {
    parts.push(
      isClarifySkip(c.answer)
        ? `You asked: "${c.question}" — the learner said "just translate it". Translate the most likely reading, and mention the other reading in the usage note in a few words.`
        : `You asked: "${c.question}" — the learner answered: "${c.answer.trim()}". Translate the sentence with that meaning. Do not ask again.`,
    );
  }
  return parts.join('\n\n');
}

/**
 * Translate an English sentence into the Chinese a native speaker would say (or ask which reading is meant).
 * Reliability lives in structuredCall.
 */
export async function translateSentenceOrClarify(apiKey: string, sentence: string, opts: TranslateOptions = {}): Promise<TranslateOutcome> {
  const allowClarify = opts.allowClarify === true && !opts.clarification;
  return structuredCall({
    apiKey,
    model: SONNET_MODEL,
    system: allowClarify ? `${SENTENCE_TRANSLATE_RULES}\n\n${CLARIFY_RULE}` : SENTENCE_TRANSLATE_RULES,
    user: translateUserMessage(sentence, opts),
    tool: translateTool(allowClarify),
    maxTokens: 2000,
    validate: (input) => normalizeTranslateOutcome(input, sentence, allowClarify),
    ...(opts.client ? { client: opts.client } : {}),
  });
}

/** The translation only (older callers: the old Coach route's inline answer). */
export async function translateSentence(apiKey: string, sentence: string, opts: Omit<TranslateOptions, 'allowClarify'> = {}): Promise<SentenceTranslation> {
  const out = await translateSentenceOrClarify(apiKey, sentence, { ...opts, allowClarify: false });
  if (out.kind !== 'translation') throw new Error('Expected a translation');
  return out.translation;
}
