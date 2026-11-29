import type Anthropic from '@anthropic-ai/sdk';
import { judgeSentence, sentenceJudgeSystem, SENTENCE_JUDGE_TOOL } from './sentence-judge';
import { appPinyin } from './answer-check';
import { normalizeSentenceIssues, realSentenceIssues, sentenceCheckView } from '@shared/lesson/sentenceCheck';
import { SentenceCoachResult } from '../types';

/**
 * The Coach's "✏️ Check my sentence" — the SAME checker as a lesson's sentence_making grade (services/sentence-judge.ts:
 * one model, one rubric), in its Coach mode (no exercise, up to two alternatives). `isCorrect` = the grade is right.
 */
export const SENTENCE_COACH_SYSTEM_PROMPT = sentenceJudgeSystem('coach');
/** Kept under its old name for the experiment scripts (scripts/experiments/jev/prompts.ts). */
export const COACH_TOOL = SENTENCE_JUDGE_TOOL;

function detectLanguage(input: string): 'chinese' | 'english' {
  return /[一-鿿]/.test(input) ? 'chinese' : 'english';
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Shape-check and clean the tool input; throws (→ retried) when the essentials are missing. Takes the one checker's
 * answer (grade, headline, critique, corrected { hanzi, english }, alternatives) and, for older tests / cached rows,
 * the Coach's old shape (isCorrect, corrected { hanzi, pinyin, english }). Pinyin is the app's own.
 */
export function normalizeCoachResult(raw: unknown, sentence: string): SentenceCoachResult {
  const r = (raw ?? {}) as Record<string, any>;
  const grade = r.grade === 'right' || r.grade === 'needs_work' || r.grade === 'wrong' ? r.grade : null;
  const hanzi = str(r.corrected?.hanzi) || (grade === 'right' ? sentence.trim() : '');
  const english = str(r.corrected?.english);
  if (!hanzi || (!grade && typeof r.isCorrect !== 'boolean')) throw new Error('Invalid sentence coach structure from AI');
  // The same coherence as the lesson's grade (shared sentenceCheckView): right ⇔ no real issue, punctuation never one.
  const issues = Array.isArray(r.issues) ? realSentenceIssues(normalizeSentenceIssues(r.issues)) : null;
  const checked = grade
    ? sentenceCheckView({ verdict: 'correct', grade, headline: str(r.headline), reason: str(r.critique), uses_all_words: true, comment: '', ...(issues ? { issues } : {}) }, []).grade
    : null;
  const isCorrect = checked ? checked === 'right' : r.isCorrect === true;
  const alternatives = (Array.isArray(r.alternatives) ? r.alternatives : [])
    .map((a: any) => ({ hanzi: str(a?.hanzi), pinyin: str(a?.pinyin) || appPinyin(str(a?.hanzi)), english: str(a?.english), note: str(a?.note) || undefined }))
    .filter((a: { hanzi: string; pinyin: string }) => a.hanzi && a.pinyin)
    .slice(0, 2);
  const critique = str(r.critique);
  const headline = str(r.headline);
  return {
    originalInput: sentence.trim(),
    inputLanguage: r.inputLanguage === 'english' || r.inputLanguage === 'chinese' ? r.inputLanguage : detectLanguage(sentence),
    isCorrect,
    ...(checked ? { grade: checked } : {}),
    ...(headline ? { headline } : {}),
    corrected: { hanzi, pinyin: str(r.corrected?.pinyin) || appPinyin(hanzi), english },
    critique,
    issues: (issues ?? []).map((i) => ({ type: i.kind === 'word' || i.kind === 'target_word' ? 'word_choice' as const : i.kind === 'naturalness' ? 'naturalness' as const : 'grammar' as const, original: i.quote ?? '', suggestion: '', explanation: i.text })),
    alternatives,
    vocabSuggestions: [],
  };
}

/**
 * Correct and critique a learner-written sentence — the fast first reply of the Sentence Coach (the grade, a short
 * critique, the minimal correction, up to two alternatives). Cards, examples and breakdowns come from the follow-up chat.
 * Reliability (retries, fallback model, token budget) lives in structuredCall.
 */
export async function coachSentence(
  apiKey: string,
  sentence: string,
  opts: { client?: Pick<Anthropic, 'messages'>; words?: string[]; task?: string } = {},
): Promise<SentenceCoachResult> {
  return judgeSentence(
    { sentence: sentence.trim(), mode: 'coach', words: opts.words, task: opts.task },
    { apiKey, client: opts.client },
    (input) => normalizeCoachResult(input, sentence),
  );
}
