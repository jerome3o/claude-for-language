/**
 * ONE checker for a sentence a learner made (docs/STUDY_SESSION.md "Sentence making: an honest verdict"): the Coach's
 * "✏️ Check my sentence" and a lesson's sentence_making grade are the SAME call — the same model, the same rubric, the
 * same tool — so the same sentence gets the same verdict in both places. The lesson adds the exercise (target words +
 * task); the Coach adds up to two alternatives. Jerome (Nov 2026): "I cross-reference with the Coach and the Coach says
 * it's fine, but this says it isn't". The experiment (docs/experiments/JEV.md Part 3) found the lesson's old small-model
 * check and the Coach agreed on right-vs-not only 67% of the time (the lesson gave ✓ to 21 of 72 sentences the Coach
 * corrected).
 *
 * When the learner is seeing instant pills (Jev, shared/instant-feedback), the call is told the signals + the pills
 * and reviews each pill (`pills`); the grade of record follows `reconcileWithPills`.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { pillsPromptBlock, PILLS_TOOL_PROPERTY, type InstantResult } from '@shared/instant-feedback';
import { SENTENCE_TRANSCRIPT_RULES } from '@shared/lesson/sentenceCheck';
import { structuredCall } from './structured-call';
import { transcriptPinyinLine, wordWithPinyin } from './transcript-slips';
import { SONNET_MODEL } from './models';

/** How every check of a made sentence reads a spoken / dictated one (shared/lesson/sentenceCheck.ts SENTENCE_TRANSCRIPT_RULES). */
export const SPOKEN_SENTENCE_RULE = `The sentence may be SPOKEN or DICTATED: a speech-recognition transcript, already stripped of the recogniser's punctuation (a typed one is read without punctuation too).
- ${SENTENCE_TRANSCRIPT_RULES.join('\n- ')}`;

/** The rubric both the Coach and the lessons judge by (one text, one place). */
export const SENTENCE_JUDGE_CORE = `You are an encouraging but rigorous Chinese tutor checking ONE sentence a learner made. Mark it the way a good teacher would — never invent problems, never let a real one pass.

Grades — pick the one that is TRUE, and make every line agree with it:
- "right": grammatical, natural (what a native speaker would actually say) and it makes sense as a whole — nothing a teacher would correct. Different wording from what you would have said is fine. Any content that plausibly fits is fine.
- "needs_work": understandable, but there is something a teacher would correct: a grammar slip, a wrong or unusual word, an unnatural phrasing, a clause that doesn't follow or a connector (但是 / 所以) that doesn't fit what it joins.
- "wrong": it can't be understood, or it says something else[EXERCISE_WRONG].
- If you notice ANY problem worth mentioning, the grade is NOT "right". A "right" headline and critique are plainly positive: no "but", "however", "should", "usually", "instead", "better".

Fields (English, short — the learner reads them in seconds):
- headline: ≤ 12 words. right: plain praise; needs_work: "<what's right> — <the one problem>" (e.g. "本来…要 used right — the second half doesn't follow"); wrong: what is wrong.
- issues: one entry per thing a teacher would correct — kind (grammar · word · meaning · naturalness · target_word), quote (the Chinese at fault, copied from their sentence) and one short line. EMPTY when the grade is right, never empty when it isn't. Never an issue about punctuation, a pause or a sentence break.
- critique: 1–3 short sentences: what is wrong and why, naming the Chinese words at fault; for right, one warm line on what works. No lists, no word-by-word breakdown.
- corrected: THEIR sentence with the smallest change that fixes it — keep their words, structure and meaning (hanzi + a natural English translation). For right: their sentence as it is.
- If the text is English, treat it as "how do I say this in Chinese?": corrected = the Chinese, grade right, critique = the structure in a sentence.

How to read the sentence: ${SPOKEN_SENTENCE_RULE}`;

const EXERCISE_RULES = `This sentence was made in a lesson exercise: the learner had to make their OWN sentence using the target words (in the task's situation, when a task is given).
- A target word missing, or used with the wrong meaning or in the wrong role → "wrong" and uses_all_words false. Otherwise uses_all_words true.
- Never lower the grade for the content they chose when it plausibly fits the task.
- alternatives: leave empty.
- Keep it lean (the learner is waiting): critique at most 2 short sentences; each issue's text at most 12 words; for "right", corrected = their sentence as it is, with no English.`;

const COACH_RULES = `- alternatives: up to 2 other natural ways to say it, only when genuinely useful (another register, more colloquial, more formal); empty otherwise.`;

export function sentenceJudgeSystem(mode: 'lesson' | 'coach'): string {
  const core = SENTENCE_JUDGE_CORE.replace('[EXERCISE_WRONG]', mode === 'lesson' ? ', or a target word is missing or misused' : '');
  return `${core}\n\n${mode === 'lesson' ? EXERCISE_RULES : COACH_RULES}\n\nAnswer with the check_sentence tool.`;
}

export const SENTENCE_JUDGE_TOOL = {
  name: 'check_sentence',
  description: 'Return the grade, a one-line headline, a short critique, the minimal correction (and, in the Coach, alternatives).',
  input_schema: {
    type: 'object' as const,
    properties: {
      grade: { type: 'string', enum: ['right', 'needs_work', 'wrong'] },
      headline: { type: 'string', description: 'One short line in English (≤ 12 words)' },
      critique: { type: 'string', description: '1–3 short sentences in English' },
      corrected: {
        type: 'object',
        properties: { hanzi: { type: 'string' }, english: { type: 'string' } },
        required: ['hanzi'],
      },
      alternatives: {
        type: 'array',
        items: {
          type: 'object',
          properties: { hanzi: { type: 'string' }, english: { type: 'string' }, note: { type: 'string' } },
          required: ['hanzi'],
        },
      },
      issues: {
        type: 'array',
        description: 'One entry per thing a teacher would correct; EMPTY when the grade is right',
        items: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['grammar', 'word', 'meaning', 'naturalness', 'target_word'] },
            quote: { type: 'string', description: 'The Chinese at fault, from their sentence' },
            text: { type: 'string', description: 'One short line in English' },
          },
          required: ['kind', 'text'],
        },
      },
      uses_all_words: { type: 'boolean', description: 'Lesson exercises only: every target word appears and fits' },
      pills: PILLS_TOOL_PROPERTY,
    },
    required: ['grade', 'headline', 'issues', 'critique', 'corrected'],
  },
};

export interface SentenceJudgeInput {
  /** What the checks read (`sentenceCheckAnswer`: punctuation removed, hesitation sounds dropped). */
  sentence: string;
  mode: 'lesson' | 'coach';
  words?: readonly string[];
  task?: string;
  input?: 'spoken' | 'edited' | 'typed';
  /** The instant read the learner is seeing (null = no pills). */
  instant?: InstantResult | null;
}

export function sentenceJudgeUserTurn(j: SentenceJudgeInput): string {
  const spoken = j.input === 'spoken' || j.input === 'edited';
  // Spoken: the words with their pinyin and the transcript's pinyin, so a same-sounding character reads as the
  // recogniser's (transcription slips, services/transcript-slips.ts).
  const lines = [
    j.words?.length ? `Target words: ${j.words.map((w) => (spoken ? wordWithPinyin(w) : w)).join('、')}` : null,
    j.task ? `Task: ${j.task}` : null,
    `The learner's sentence${spoken ? ' (SPOKEN — automatic speech-recognition transcript, punctuation removed)' : ''}: ${j.sentence.trim()}`,
    transcriptPinyinLine(j.sentence.trim(), j.input) || null,
  ];
  const pills = pillsPromptBlock(j.instant ?? null, { review: true });
  if (pills) lines.push('', pills);
  return lines.filter((x) => x !== null).join('\n');
}

export interface SentenceJudgeDeps {
  apiKey: string;
  client?: Pick<Anthropic, 'messages'>;
}

/** One call of the checker; `validate` shapes (and may refuse → retried) the tool input. */
export function judgeSentence<T>(j: SentenceJudgeInput, deps: SentenceJudgeDeps, validate: (raw: unknown) => T): Promise<T> {
  return structuredCall({
    apiKey: deps.apiKey,
    model: SONNET_MODEL,
    system: sentenceJudgeSystem(j.mode),
    user: sentenceJudgeUserTurn(j),
    tool: SENTENCE_JUDGE_TOOL,
    // The lesson's lean answer (no pinyin, no alternatives) leaves room; the Coach's alternatives need more.
    maxTokens: j.mode === 'lesson' ? 900 : 1500,
    attempts: 2,
    timeoutMs: 30_000,
    // The system + tool are the same for every check of a mode: a cached prefix (docs/INSTANT_FEEDBACK.md "Why the check
    // is slow").
    cacheSystem: true,
    validate,
    client: deps.client,
  });
}
