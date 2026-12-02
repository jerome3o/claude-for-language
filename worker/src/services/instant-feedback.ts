/**
 * Instant feedback (docs/INSTANT_FEEDBACK.md): ONE batched Jev request with the rubric's five questions about what the
 * learner said / wrote → the shared route (`clean` / `flagged` / `unsure`, shared/instant-feedback). Used as a ROUTER
 * (when to offer Claude's fix, when a cheap instant ✓ is allowed), never as the grade of record.
 *
 * - Cached for everyone in `lesson_answer_checks` by SHA-256 of (surface, context, answer without punctuation) — the
 *   same table as Claude's answer checks, exercise_type `instant:<surface>`, verdict = the route.
 * - E2E_TEST_MODE takes the deterministic stand-in FIRST (`fakeInstantSignals`), whatever key is set.
 * - No key / Jev down / a timeout → `{ result: null }`: the surface behaves as it did before.
 */
import { scrubSpokenTranscript, spokenCheckAnswer } from '@shared/cards/answer';
import {
  INSTANT_SURFACES, isInstantSurface, instantRoute, parseInstantResult, parseIssueProbs,
  type InstantIssueProbs, type InstantResult, type InstantSignals, type InstantSurface,
} from '@shared/instant-feedback';
import { sentenceCheckAnswer, withoutPunctuation } from '@shared/lesson/sentenceCheck';
import type { AnswerCheckInput } from '@shared/lesson/answerCheck';
import type { Env } from '../types';
import { askJev, jevDeps, type JevDeps } from './jev/client';
import { readIssues, readJevSignals, readSlip, rubricQuestions, withSlip } from './jev/rubric';
import { answerCheckUserTurn } from './answer-check';
import { restoreSpokenWords, transcriptPinyinLine, wordWithPinyin } from './transcript-slips';

/**
 * Bump when the questions / the state change: older cached reads are then asked again. v2 = the per-word target
 * questions; v3 = transcription slips (the target word put back, the transcript's pinyin, the slip question); v4 = the
 * translate context judges naturalness for the English (a card's sentence rows, docs/STUDY_SESSION.md "Instant read first").
 */
export const INSTANT_FEEDBACK_VERSION = 5;

export const INSTANT_LIMITS = { answer: 300, word: 40, words: 6, task: 300, prompt: 500, model: 300, focus: 120, hints: 8 } as const;

export interface InstantInput {
  surface: InstantSurface;
  /** What he said / wrote. */
  answer: string;
  input?: 'spoken' | 'edited' | 'typed';
  /** read_sentence / sentence_making: the target word(s) and the task line. */
  words?: string[];
  task?: string;
  /** translate / oral: the English (or the speaking task), the model answer, the exercise type, the lesson focus. */
  prompt_en?: string;
  model_answer?: string;
  model_pinyin?: string;
  exercise_type?: string;
  focus?: string;
  hints?: string[];
}

const cps = (s: string) => Array.from(s);
const str = (v: unknown, max: number) => (typeof v === 'string' ? cps(v.trim()).slice(0, max).join('') : '');
const HAN = /\p{Script=Han}/u;

/** A request body → the input, or the problems (400). */
export function pickInstantInput(raw: unknown): { input: InstantInput } | { problems: string[] } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const L = INSTANT_LIMITS;
  const problems: string[] = [];
  if (!isInstantSurface(b.surface)) problems.push(`surface must be one of ${INSTANT_SURFACES.join(', ')}`);
  const answer = str(b.answer, L.answer);
  if (!answer) problems.push('answer is required');
  else if (!HAN.test(answer)) problems.push('answer has no Chinese');
  const input = b.input === 'spoken' || b.input === 'edited' || b.input === 'typed' ? b.input : undefined;
  const words = Array.isArray(b.words)
    ? b.words.filter((w): w is string => typeof w === 'string' && w.trim().length > 0).map((w) => str(w, L.word)).slice(0, L.words)
    : [];
  const surface = b.surface as InstantSurface;
  if ((surface === 'read_sentence' || surface === 'sentence_making') && words.length === 0) problems.push('words are required');
  const prompt_en = str(b.prompt_en, L.prompt);
  if ((surface === 'translate' || surface === 'oral') && !prompt_en) problems.push('prompt_en is required');
  const model_answer = str(b.model_answer, L.model);
  if (surface === 'translate' && !model_answer) problems.push('model_answer is required');
  if (problems.length) return { problems };
  const out: InstantInput = { surface, answer };
  if (input) out.input = input;
  if (words.length) out.words = words;
  const task = str(b.task, L.task);
  if (task) out.task = task;
  if (prompt_en) out.prompt_en = prompt_en;
  if (model_answer) out.model_answer = model_answer;
  const model_pinyin = str(b.model_pinyin, L.model * 6);
  if (model_pinyin) out.model_pinyin = model_pinyin;
  const exercise_type = str(b.exercise_type, 40);
  if (exercise_type) out.exercise_type = exercise_type;
  const focus = str(b.focus, L.focus);
  if (focus) out.focus = focus;
  const hints = Array.isArray(b.hints) ? b.hints.filter((h): h is string => typeof h === 'string' && !!h.trim()).map((h) => str(h, L.word)).slice(0, L.hints) : [];
  if (hints.length) out.hints = hints;
  return { input: restoreInstantInput(out) };
}

/** A focus that is one word (1–4 Chinese characters): the translate surface's target word. */
const ONE_WORD = /^\p{Script=Han}{1,4}$/u;

/** The words a spoken answer is restored to: the target words, or a translate answer's one-word focus. */
function slipWords(input: InstantInput): string[] {
  if (input.words?.length) return input.words;
  if (input.surface === 'translate' && input.focus && ONE_WORD.test(input.focus)) return [input.focus];
  return [];
}

/**
 * Transcription slips (services/transcript-slips.ts): a spoken answer with the target word(s) put back where the
 * recogniser wrote same-sounding characters. The apps restore first; idempotent.
 */
export function restoreInstantInput(input: InstantInput): InstantInput {
  const { text } = restoreSpokenWords(input.answer, slipWords(input), input.input);
  return text === input.answer ? input : { ...input, answer: text };
}

function answerCheckInputOf(input: InstantInput): AnswerCheckInput {
  return {
    prompt_en: input.prompt_en ?? '',
    model_answer: input.model_answer ?? '',
    ...(input.model_pinyin ? { model_pinyin: input.model_pinyin } : {}),
    answer: input.answer,
    exercise_type: input.exercise_type ?? (input.surface === 'oral' ? 'oral_expression' : 'translate'),
    ...(input.input ? { input: input.input } : {}),
    ...(input.focus ? { focus: input.focus } : {}),
    ...(input.hints ? { hints: input.hints } : {}),
  };
}

/** The STATE Jev judges: the same user turn Claude's check of that surface sees (the experiment's set-up). */
export function instantState(input: InstantInput): string {
  if (input.surface === 'coach_check') {
    const spoken = input.input === 'spoken' || input.input === 'edited';
    const sentence = sentenceCheckAnswer(input.answer, input.input);
    return [
      input.prompt_en ? `What the learner meant (English): ${input.prompt_en}` : null,
      `The learner's sentence${spoken ? ' (SPOKEN — automatic speech-recognition transcript, punctuation removed)' : ''}: ${sentence}`,
      transcriptPinyinLine(sentence, input.input) || null,
    ].filter(Boolean).join('\n');
  }
  if (input.surface === 'translate' || input.surface === 'oral') {
    const turn = answerCheckUserTurn(answerCheckInputOf(input));
    const py = transcriptPinyinLine(spokenCheckAnswer(input.answer, input.input), input.input);
    return py ? `${turn}\n${py}` : turn;
  }
  const spoken = input.input === 'spoken' || input.input === 'edited';
  const words = (input.words ?? []).map((w) => (spoken ? wordWithPinyin(w) : w));
  const sentence = sentenceCheckAnswer(input.answer, input.input);
  return [
    input.surface === 'read_sentence' ? `Target word: ${words.join('、')}` : `Target words: ${words.join('、')}`,
    input.task ? `Task: ${input.task}` : null,
    // The same sentence Claude's check reads: punctuation never graded, hesitation sounds dropped.
    `The learner's sentence${spoken ? ' (SPOKEN — automatic speech-recognition transcript, punctuation removed)' : ''}: ${sentence}`,
    transcriptPinyinLine(sentence, input.input) || null,
  ].filter(Boolean).join('\n');
}

/** What the cache is keyed by: the surface, its context, and the answer as said (no punctuation). */
export function instantCacheText(input: InstantInput): string {
  const answer = withoutPunctuation(scrubSpokenTranscript(input.answer));
  return 'instant:' + JSON.stringify([
    input.surface, input.words ?? [], input.task ?? '', input.prompt_en ?? '', input.model_answer ?? '', input.exercise_type ?? '',
    input.input === 'typed' ? 'typed' : 'spoken', answer,
  ]);
}

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * E2E_TEST_MODE (and unit tests): a deterministic stand-in for Jev, keyed on the answer so specs can drive every route:
 * - contains 乱 → hard to follow + something off (understandable 1, errors serious);
 * - starts with the target word (银行我去了) or contains 吗吗 → could be more natural (natural 2, P(better) 0.85);
 * - coach_check, 先 at the end after 了 (我吃了饭先) → could be more natural (a minor error);
 * - coach_check, 看到 (我最近看到了很多YouTube视频) → meaning partly + could be more natural (a word that changes the meaning);
 * - contains 吧 → unsure (P(better) 0.3);
 * - anything else → clean.
 */
export function fakeInstantSignals(input: InstantInput): InstantSignals {
  const answer = withoutPunctuation(scrubSpokenTranscript(input.answer));
  // sentence_making: the per-word question (a target word not in the sentence → missing).
  const target = input.surface === 'sentence_making' && input.words?.length
    ? (input.words.some((w) => !answer.includes(withoutPunctuation(w))) ? 'missing' as const : 'correct' as const)
    : null;
  const clean: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.96, understandable: 4, natural: 4, errors: 'none', p_better: 0.06, ...(target ? { target } : {}) };
  if (answer.includes('乱')) return { ...clean, meaning: 'partly', p_meaning_yes: 0.3, understandable: 1, natural: 1, errors: 'serious', p_better: 0.97 };
  const word = input.words?.[0];
  if ((word && answer.startsWith(word)) || answer.includes('吗吗')) return { ...clean, natural: 2, p_better: 0.85 };
  // coach_check: 先 after the verb phrase (我吃了饭先) → "Not quite yet" with a word-order pill (fakeInstantIssues).
  if (input.surface === 'coach_check' && /了.*先$/u.test(answer)) return { ...clean, understandable: 3, natural: 2, errors: 'minor', p_better: 0.9 };
  // coach_check: 看到 for watching (我最近看到了很多YouTube视频) → a word that changes the meaning ("Unnatural phrasing?").
  if (input.surface === 'coach_check' && answer.includes('看到')) return { ...clean, meaning: 'partly', p_meaning_yes: 0.4, understandable: 3, natural: 2, errors: 'minor', p_better: 0.9 };
  // Unsure with a small slip ("Mostly clear"; a fully clear unsure read is quiet — docs/INSTANT_FEEDBACK.md).
  if (answer.includes('吧')) return { ...clean, natural: 3, errors: 'minor', p_better: 0.3 };
  // Unsure with nothing wrong but P(better) in the upper unsure band: sentence_making's soft "might" line.
  if (answer.includes('其实')) return { ...clean, p_better: 0.4 };
  return clean;
}

/**
 * E2E_TEST_MODE: the issue-type answers for the stand-in (coach_check only): 乱 → word order + something missing;
 * 吗吗 → question form; 先 after 了 (吃了饭先) → word order; 看到 → unnatural phrasing; anything else → none.
 */
export function fakeInstantIssues(input: InstantInput): InstantIssueProbs {
  if (input.surface !== 'coach_check') return {};
  const answer = withoutPunctuation(scrubSpokenTranscript(input.answer));
  const out: InstantIssueProbs = {};
  if (answer.includes('乱')) Object.assign(out, { word_order: 0.92, missing_word: 0.81 });
  if (answer.includes('吗吗')) out.question_form = 0.95;
  if (/了.*先$/u.test(answer)) out.word_order = 0.9;
  if (answer.includes('看到')) out.unnatural = 0.85;
  return out;
}

export interface InstantOutcome {
  result: InstantResult | null;
  /** coach_check: P(yes) per issue-type question (shared/instant-feedback/issues.ts); absent elsewhere. */
  issues?: InstantIssueProbs;
  cached: boolean;
  ms: number;
  /** Why there is no result: no key on this server, or Jev failed / timed out. */
  reason?: 'unavailable' | 'failed';
}

export interface InstantDeps {
  jev?: JevDeps | null;
}

export async function instantFeedback(env: Pick<Env, 'DB' | 'E2E_TEST_MODE' | 'TYPESAFE_AI_KEY'>, raw: InstantInput, deps: InstantDeps = {}): Promise<InstantOutcome> {
  const started = Date.now();
  const input = restoreInstantInput(raw);
  if (env.E2E_TEST_MODE === 'true') {
    const issues = input.surface === 'coach_check' ? { issues: fakeInstantIssues(input) } : {};
    return { result: instantRoute(fakeInstantSignals(input)), ...issues, cached: false, ms: Date.now() - started };
  }
  const jev = deps.jev === undefined ? jevDeps(env) : deps.jev;
  const db = env.DB;
  const hash = await sha256(instantCacheText(input));
  if (db) {
    try {
      const row = await db.prepare('SELECT check_json FROM lesson_answer_checks WHERE hash = ? AND version = ?')
        .bind(hash, INSTANT_FEEDBACK_VERSION).first<{ check_json: string }>();
      const stored = row ? JSON.parse(row.check_json) as { issues?: unknown } : null;
      const hit = stored ? parseInstantResult(stored) : null;
      if (hit) return { result: hit, ...(stored?.issues ? { issues: parseIssueProbs(stored.issues) } : {}), cached: true, ms: Date.now() - started };
    } catch (error) {
      console.warn('[instant] cache read failed:', error instanceof Error ? error.message : error);
    }
  }
  if (!jev) return { result: null, cached: false, ms: Date.now() - started, reason: 'unavailable' };
  const words = input.surface === 'sentence_making' ? (input.words ?? []).length : 0;
  const spoken = input.input === 'spoken' || input.input === 'edited';
  const answer = await askJev(instantState(input), rubricQuestions(input.surface, input.words ?? [], { spoken }), jev);
  const read = answer ? readJevSignals(answer.answers, words) : null;
  // A likely transcription slip softens the flags a same-sounding wrong character alone raises (jev/rubric withSlip).
  const slip = spoken && answer ? readSlip(answer.answers) : null;
  const signals = read ? withSlip(read, slip) : null;
  if (!signals) return { result: null, cached: false, ms: Date.now() - started, reason: 'failed' };
  const result = instantRoute(signals);
  const issues = input.surface === 'coach_check' && answer ? readIssues(answer.answers) : null;
  if (db) {
    try {
      await db.prepare(
        'INSERT OR REPLACE INTO lesson_answer_checks (hash, version, exercise_type, verdict, check_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).bind(hash, INSTANT_FEEDBACK_VERSION, `instant:${input.surface}`, result.route, JSON.stringify({ signals, ...(slip == null ? {} : { slip }), ...(issues ? { issues } : {}) }), new Date().toISOString()).run();
    } catch (error) {
      console.warn('[instant] cache write failed:', error instanceof Error ? error.message : error);
    }
  }
  return { result, ...(issues ? { issues } : {}), cached: false, ms: Date.now() - started };
}
