/**
 * Say it back — the judge of a "respond" turn (docs/AUDIO_LESSONS.md "Say it back — open answers"): the learner
 * answered an open question aloud ("你周末做了什么？") and the device could not decide on its own (it is not one of
 * the examples, and it is Chinese). Judged by MEANING against the turn's `expect`:
 *
 * 1. Jev (`instantFeedback`, surface "oral") as a ROUTER only (docs/INSTANT_FEEDBACK.md): `clean` → ✓ at once (a wrong
 *    ✓ is cheap here: practice, the examples are played anyway) — unless the answer lacks the turn's `must_use`, which
 *    always goes to Claude. `flagged` / `unsure` / no answer → Claude. Jev never says ✕.
 * 2. Claude (`structuredCall`: forced tool, thinking off, SONNET then HAIKU on the last attempt, a short timeout) →
 *    { ok, reason_en, better_zh? } — better_zh is HIS sentence, corrected or made more natural, only when that helps;
 *    its pinyin is the app's own (`appPinyin`), never the model's.
 * 3. Claude failing → a StructuredCallError: the route answers 503 and the device plays an example ("unjudged").
 *
 * E2E_TEST_MODE: a deterministic stand-in FIRST (`fakeSayJudge`), whatever key is set. Claude's verdicts are cached
 * for everyone in `lesson_answer_checks` (exercise_type `say_respond`).
 */
import { scrubSpokenTranscript } from '@shared/cards/answer';
import { usesAll, type AudioLessonSayPoint } from '@shared/audio-lesson';
import { withoutPunctuation } from '@shared/lesson/sentenceCheck';
import type { Env } from '../../types';
import { instantFeedback, type InstantDeps } from '../instant-feedback';
import { SPOKEN_RULE } from '../jev/rubric';
import { HAIKU_MODEL, SONNET_MODEL } from '../models';
import { StructuredCallError, structuredCall } from '../structured-call';
import { appPinyin } from '../answer-check';

/** Bump when the prompt or the shape changes: cached verdicts are asked again. */
export const SAY_JUDGE_VERSION = 1;
export const SAY_JUDGE_LIMITS = { said: 300, reason: 160, better: 80 } as const;

export interface SayJudgeInput {
  question: string;
  english?: string;
  expect: string;
  examples: string[];
  must_use?: string;
  /** What he said (a speech-recognition transcript). */
  said: string;
}

export interface SayJudgeVerdict {
  ok: boolean;
  reason_en: string;
  better_zh?: string;
  better_pinyin?: string;
  /** Who decided: Jev's clean route, Claude, the E2E stand-in. */
  by: 'jev' | 'claude' | 'stand_in';
  /** Jev's route (none = no read: no key, failed, or skipped for a missing must_use). */
  route: 'clean' | 'flagged' | 'unsure' | 'none';
  cached: boolean;
}

const HAN = /\p{Script=Han}/u;

/** A say point + what he said → the judge's input, or why not (400). */
export function sayJudgeInput(point: AudioLessonSayPoint | undefined, rawSaid: unknown): { input: SayJudgeInput } | { error: string } {
  if (!point) return { error: 'No such turn in this lesson' };
  if (point.check !== 'respond' || !point.question || !point.expect) return { error: 'This turn is not an open question (check "respond")' };
  const said = typeof rawSaid === 'string' ? Array.from(rawSaid.trim()).slice(0, SAY_JUDGE_LIMITS.said).join('') : '';
  if (!said) return { error: 'said is required' };
  if (!HAN.test(said)) return { error: 'said has no Chinese' };
  return {
    input: {
      question: point.question,
      ...(point.english ? { english: point.english } : {}),
      expect: point.expect,
      examples: (point.examples ?? []).map((e) => e.hanzi).filter(Boolean),
      ...(point.must_use ? { must_use: point.must_use } : {}),
      said,
    },
  };
}

/** The task as Jev's oral surface and Claude read it. */
export function sayJudgeTask(input: SayJudgeInput): string {
  return [
    `Answer this question aloud in Chinese: ${input.question}${input.english ? ` (${input.english})` : ''}`,
    `A valid answer: ${input.expect}`,
    input.must_use ? `It must use: ${input.must_use}` : null,
  ].filter(Boolean).join('\n');
}

/** The cleaned answer the cache is keyed by (punctuation / hesitations never matter). */
const answerKey = (said: string) => withoutPunctuation(scrubSpokenTranscript(said));

/**
 * E2E_TEST_MODE: a deterministic stand-in, keyed on what was said so specs can drive every outcome:
 * - contains 明天 or 不对 → ✕ "Not about the weekend just gone." + better = the first example;
 * - contains 吧 → ✓ with a better version (the first example);
 * - anything else → ✓ "Answers the question."
 */
export function fakeSayJudge(input: SayJudgeInput): SayJudgeVerdict {
  const said = answerKey(input.said);
  const better = input.examples[0];
  const base = { by: 'stand_in' as const, route: 'none' as const, cached: false };
  if (said.includes('明天') || said.includes('不对')) {
    return { ...base, ok: false, reason_en: "That's about tomorrow — the question asks about the weekend just gone.", ...(better ? { better_zh: better, better_pinyin: appPinyin(better) } : {}) };
  }
  if (said.includes('吧') && better) return { ...base, ok: true, reason_en: 'Answers the question.', better_zh: better, better_pinyin: appPinyin(better) };
  return { ...base, ok: true, reason_en: 'Answers the question.' };
}

export const SAY_JUDGE_SYSTEM = `You judge ONE spoken answer from a learner of Chinese in a hands-free audio lesson. The lesson asked an open question in Chinese; the learner answered aloud in their own words. You get the question, what a valid answer must do ("A valid answer"), sometimes a word or structure the answer must use, example answers (only a few of many good answers — never mark the learner against them) and a speech-recognition TRANSCRIPT of the answer.

Decide by MEANING:
- ok = true when the answer responds to the question and does what "A valid answer" says (and uses the must-use word or structure, if one is given), in Chinese a listener would understand. Small slips that do not get in the way of the meaning are still ok = true.
- ok = false when it does not answer the question, does something else than "A valid answer" asks (e.g. the wrong time, the wrong person), leaves out the must-use word or structure, or is too broken to follow.
- reason_en: ONE short English line for the learner (at most 15 words, "you"), saying why — e.g. "Answers the question, and 了 marks it as done." / "That's about tomorrow; the question asks about last weekend.". Never quote pinyin.
- better_zh: the learner's OWN answer, corrected or made more natural — keep their content and their words where they are fine; change only what a teacher would fix. Give it when ok = false and the answer can be repaired, or when ok = true but a native speaker would clearly say it differently. Leave it out ("") when the answer is already natural, or when it cannot be repaired (then the lesson plays an example). Simplified characters only, one or two short sentences, no pinyin, no English.

${SPOKEN_RULE}
Hesitations (嗯, 那个), restarts and a repeated word are speech, never mistakes. Punctuation is never judged.

Call judge_answer.`;

const JUDGE_TOOL = {
  name: 'judge_answer',
  description: 'The verdict on the learner\'s spoken answer.',
  input_schema: {
    type: 'object' as const,
    properties: {
      ok: { type: 'boolean', description: 'true = a valid answer to the question (see the rules).' },
      reason_en: { type: 'string', description: 'One short English line for the learner (≤ 15 words).' },
      better_zh: { type: 'string', description: 'The learner\'s answer corrected / more natural, in simplified Chinese — or "" when not needed.' },
    },
    required: ['ok', 'reason_en', 'better_zh'],
  },
};

export function sayJudgeUserTurn(input: SayJudgeInput): string {
  return [
    `Question: ${input.question}${input.english ? ` (${input.english})` : ''}`,
    `A valid answer: ${input.expect}`,
    input.must_use ? `Must use: ${input.must_use}` : null,
    input.examples.length ? `Example answers (only some of many good ones): ${input.examples.join(' / ')}` : null,
    `The learner's answer (SPOKEN — speech-recognition transcript): ${scrubSpokenTranscript(input.said)}`,
  ].filter(Boolean).join('\n');
}

/** Claude's tool input → the verdict (throws on a bad shape: retried). */
export function parseSayJudge(raw: unknown, said: string): Pick<SayJudgeVerdict, 'ok' | 'reason_en' | 'better_zh'> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof r.ok !== 'boolean') throw new Error('ok must be true or false');
  const reason = typeof r.reason_en === 'string' ? r.reason_en.trim() : '';
  if (!reason) throw new Error('reason_en is required');
  if (!/[A-Za-z]{2,}/.test(reason)) throw new Error('reason_en must be English');
  let better = typeof r.better_zh === 'string' ? r.better_zh.trim() : '';
  if (better && (!HAN.test(better) || /[A-Za-z]/.test(better) || Array.from(better).length > SAY_JUDGE_LIMITS.better)) better = '';
  // His own sentence handed back is no better version.
  if (better && answerKey(better) === answerKey(said)) better = '';
  return { ok: r.ok, reason_en: Array.from(reason).slice(0, SAY_JUDGE_LIMITS.reason).join(''), ...(better ? { better_zh: better } : {}) };
}

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface SayJudgeDeps extends InstantDeps {
  /** Test seam for Claude. */
  call?: typeof structuredCall;
}

export async function judgeSayResponse(env: Pick<Env, 'DB' | 'E2E_TEST_MODE' | 'TYPESAFE_AI_KEY' | 'ANTHROPIC_API_KEY'>, input: SayJudgeInput, deps: SayJudgeDeps = {}): Promise<SayJudgeVerdict> {
  if (env.E2E_TEST_MODE === 'true') return fakeSayJudge(input);
  const mustOk = !input.must_use || usesAll(answerKey(input.said), input.must_use);
  // 1. Jev as a router: only `clean` (and the must-use word there) stands without Claude.
  let route: SayJudgeVerdict['route'] = 'none';
  if (mustOk) {
    const read = await instantFeedback(env, {
      surface: 'oral',
      answer: input.said,
      input: 'spoken',
      prompt_en: sayJudgeTask(input),
      ...(input.examples[0] ? { model_answer: input.examples[0] } : {}),
      exercise_type: 'oral_expression',
    }, { jev: deps.jev }).catch(() => null);
    route = read?.result?.route ?? 'none';
    if (route === 'clean') return { ok: true, reason_en: 'Answers the question.', by: 'jev', route, cached: read?.cached ?? false };
  }
  // 2. Claude, cached for everyone by the turn and the answer.
  const hash = await sha256(`say_respond:${JSON.stringify([input.question, input.expect, input.must_use ?? '', answerKey(input.said)])}`);
  const db = env.DB;
  if (db) {
    try {
      const row = await db.prepare('SELECT check_json FROM lesson_answer_checks WHERE hash = ? AND version = ?').bind(hash, SAY_JUDGE_VERSION).first<{ check_json: string }>();
      if (row) {
        const hit = parseSayJudge(JSON.parse(row.check_json), input.said);
        return { ...hit, ...(hit.better_zh ? { better_pinyin: appPinyin(hit.better_zh) } : {}), by: 'claude', route, cached: true };
      }
    } catch (error) {
      console.warn('[say-judge] cache read failed:', error instanceof Error ? error.message : error);
    }
  }
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new StructuredCallError('Checking answers needs the Claude key, which is not configured on the server', false);
  const call = deps.call ?? structuredCall;
  const judged = await call({
    apiKey,
    model: SONNET_MODEL,
    fallbackModel: HAIKU_MODEL,
    system: SAY_JUDGE_SYSTEM,
    user: sayJudgeUserTurn(input),
    tool: JUDGE_TOOL,
    maxTokens: 400,
    attempts: 2,
    timeoutMs: 9000,
    maxRetries: 0,
    cacheSystem: true,
    validate: (raw) => parseSayJudge(raw, input.said),
  });
  if (db) {
    try {
      await db.prepare('INSERT OR REPLACE INTO lesson_answer_checks (hash, version, exercise_type, verdict, check_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(hash, SAY_JUDGE_VERSION, 'say_respond', judged.ok ? 'right' : 'wrong', JSON.stringify(judged), new Date().toISOString()).run();
    } catch (error) {
      console.warn('[say-judge] cache write failed:', error instanceof Error ? error.message : error);
    }
  }
  return { ...judged, ...(judged.better_zh ? { better_pinyin: appPinyin(judged.better_zh) } : {}), by: 'claude', route, cached: false };
}
