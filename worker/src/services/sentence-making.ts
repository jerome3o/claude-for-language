/**
 * The check of a sentence the learner made in a sentence_making lesson exercise (rules in shared/lesson/sentenceCheck.ts;
 * docs/STUDY_SESSION.md "Sentence making: an honest verdict"):
 *
 * - `checkMadeSentence` — the grade (right · needs_work · wrong), ONE headline, a short critique, the structured
 *   `issues` (the grade's coherence) and his sentence minimally corrected. It is THE SAME CALL as the Coach's
 *   "✏️ Check my sentence" (services/sentence-judge.ts — one model, one rubric, + the exercise), so the lesson and the
 *   Coach can't disagree. When he is seeing instant pills (Jev), the call is told them and reviews each; the grade of
 *   record follows `reconcileWithPills` (a strong flag is never silently ignored).
 * - `fixMadeSentence` — ✨ Show a fixed version: the check's own correction when it made one (no second call); else
 *   (an older cached check) HIS sentence with the smallest edits that fix THE PROBLEM THE CHECK FOUND.
 *
 * Both are cached for everyone in `lesson_answer_checks` by SHA-256 of `sentenceCheckCacheText` (the words, the task,
 * his sentence without punctuation) — the check also by the pills he saw, and once more without them (the record the
 * fix and "Open in Coach" read). Every check reads the sentence through `sentenceCheckAnswer`: punctuation never
 * graded (Jerome's 除非…否则 "missing comma", Nov 2026), hesitation sounds dropped.
 */

import type Anthropic from '@anthropic-ai/sdk';
import {
  cleanSentenceFixProblem, normalizeSentenceFeedback, normalizeSentenceFix, sentenceCheckAnswer, sentenceCheckCacheText, sentenceFixProblem,
  sentenceResultState, legacyVerdict, SentenceFixRejected, SENTENCE_FIX_FAILED, SENTENCE_CHECK_CACHE_TYPE, SENTENCE_CHECK_VERSION,
  SENTENCE_FIX_CACHE_TYPE, SENTENCE_FIX_VERSION, SENTENCE_RIGHT_HEADLINE, type SentenceCheckInput, type SentenceFeedback, type SentenceFix,
} from '@shared/lesson/sentenceCheck';
import {
  normalizePillReview, parseInstantResult, pillCacheTag, pillsPromptBlock, reconcileWithPills, reviewPillIds,
  type InstantResult, type PillReview,
} from '@shared/instant-feedback';
import { applyYiBuToneChanges } from '@shared/pinyin/toneChange';
import { structuredCall, StructuredCallError } from './structured-call';
import { HAIKU_MODEL, SONNET_MODEL } from './models';
import { appPinyinFull } from './answer-check';
import type { PinyinReadingSources } from './pinyin-check';
import { judgeSentence, sentenceJudgeSystem, SPOKEN_SENTENCE_RULE } from './sentence-judge';
import { instantFeedback } from './instant-feedback';
import { restoreSpokenWords, transcriptPinyinLine } from './transcript-slips';
import { differsOnlyBySound } from '@shared/cards/answer';

export { withoutPunctuation } from '@shared/lesson/sentenceCheck';
export { SPOKEN_SENTENCE_RULE } from './sentence-judge';

/**
 * Text a learner may have DICTATED into a voice-first box (the chat composer, the Coach / Claude box) and then asked to
 * have checked: the recogniser's punctuation / homophones / digits are never the learner's mistake (the chat
 * auto-check carries it in its static system prompt).
 */
export const DICTATED_TEXT_RULE = `The text may have been DICTATED (the app's composers are voice-first): then it is a speech-recognition transcript. Its punctuation, spacing and sentence breaks are the recogniser's guesses where the learner paused — never a mistake, never mentioned, never the only change in a correction; a homophone the recogniser picked (在/再, 他/她, 的/得/地) or a number written as digits is not the learner's error either. Judge the words, grammar and word order.`;

/** The lesson's check = the one checker in its lesson mode. */
export const SENTENCE_CHECK_SYSTEM = sentenceJudgeSystem('lesson');

export const SENTENCE_FIX_SYSTEM = `A Chinese learner made their own sentence with some target words, and a check found a problem with it (you are told what). Fix THEIR sentence so that problem is gone, with the SMALLEST edits that do it: keep their idea, their words and their structure wherever you can, and keep every target word.
- The fix must address the problem you are given. When it is about MEANING — the sentence doesn't hang together, a clause doesn't follow, it states a fact without saying what the target words set up (e.g. 从我妈妈的角度来看 followed by no view of hers) — ADD or change the words that are missing (what the mother thinks, what actually happened…), keeping the rest of their sentence. Example: 我本来要去健身馆，但是我学中文。 → 我本来要去健身房，可是后来去学中文了。
- Changing only punctuation or spacing is NOT a fix: the words must change.
- Swapping a character for one that sounds exactly the same (the same syllable and tone) is NOT a fix either: in a spoken sentence that character is the speech recogniser's, not the learner's — keep it as the word they meant, and never mention it in "why".
- Give the fixed sentence in simplified characters, its English, pinyin with tone marks, and one short line saying what you changed and why.

${SPOKEN_SENTENCE_RULE}
Answer with the fix_sentence tool.`;

const FIX_TOOL = {
  name: 'fix_sentence',
  description: 'Return the learner\'s sentence with minimal edits that fix it.',
  input_schema: {
    type: 'object' as const,
    properties: {
      hanzi: { type: 'string' },
      pinyin: { type: 'string', description: 'Tone marks, not numbers' },
      english: { type: 'string' },
      why: { type: 'string', description: 'One short line in English (at most 15 words): what you changed and why.' },
    },
    required: ['hanzi', 'english'],
  },
};

export type SentenceMakingInput = SentenceCheckInput & { input?: 'spoken' | 'edited' | 'typed' };

export interface SentenceMakingDeps {
  apiKey: string;
  client?: Pick<Anthropic, 'messages'>;
  /** The instant read the learner is seeing (the route's — null = none); undefined = ask Jev here when `jev` is given. */
  instant?: InstantResult | null;
  /** Jev, for callers without a read in hand (the experiment). */
  jev?: { apiKey: string };
  /** CC-CEDICT readings for a character pinyin-pro doesn't know (the fix's pinyin; `pinyinSources(env)`). */
  pinyin?: PinyinReadingSources;
}

/**
 * What the check sees: the sentence through `sentenceCheckAnswer` (punctuation never graded; spoken fillers dropped),
 * and — spoken — each target word put back where the recogniser wrote same-sounding characters (transcription slips).
 */
export function checkedSentenceInput(input: SentenceMakingInput): SentenceMakingInput {
  const sentence = sentenceCheckAnswer(input.sentence, input.input) || input.sentence.trim();
  return { ...input, sentence: restoreSpokenWords(sentence, input.words, input.input).text };
}

const spokenInput = (input: SentenceMakingInput) => input.input === 'spoken' || input.input === 'edited';

function fixUserTurn(input: SentenceMakingInput, problem: string, instant: InstantResult | null): string {
  const spoken = input.input === 'spoken' || input.input === 'edited';
  return [
    `Target words: ${input.words.join('、')}`,
    input.task ? `Task: ${input.task}` : null,
    `The learner's sentence${spoken ? ' (SPOKEN — automatic speech-recognition transcript, punctuation removed)' : ''}: ${input.sentence.trim()}`,
    transcriptPinyinLine(input.sentence.trim(), input.input) || null,
    `What the check found wrong: ${problem || '(not given — make it natural and make it hang together)'}`,
    pillsPromptBlock(instant) || null,
  ].filter(Boolean).join('\n');
}

/** The repair note when a fix_sentence answer was refused (its tool result, marked as an error). */
export function sentenceFixRepairNote(error: unknown, problem: string): string | null {
  if (!(error instanceof SentenceFixRejected)) return null;
  if (error.kind === 'invalid') return 'That is not a fixed sentence: give the whole fixed sentence in simplified Chinese characters.';
  if (error.kind === 'sound') return `That only swaps characters that sound exactly the same — in a spoken sentence those are the speech recogniser's, not the learner's mistake. Keep them as the word they meant; change only what is really wrong${problem ? `: ${problem}` : ''}.`;
  return `That is the learner's own sentence again — only the punctuation or spacing changed, so it fixes nothing. Change the WORDS so the problem is gone${problem ? `: ${problem}` : ''}. Keep their words and every target word; add what is missing.`;
}

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The check's cache text: the sentence + the pills he saw ('' tag = the record without them, which the fix / Coach read). */
function checkKeyText(input: SentenceMakingInput, tag: string): string {
  return sentenceCheckCacheText(input, 'check') + (tag ? `\n${tag}` : '');
}

async function readRow<T>(db: D1Database | null | undefined, text: string, version: number): Promise<T | null> {
  if (!db) return null;
  try {
    const row = await db.prepare('SELECT check_json FROM lesson_answer_checks WHERE hash = ? AND version = ?').bind(await sha256(text), version).first<{ check_json: string }>();
    return row ? JSON.parse(row.check_json) as T : null;
  } catch (error) {
    console.warn('[sentence-making] cache read failed:', error instanceof Error ? error.message : error);
    return null;
  }
}

async function writeRow(db: D1Database | null | undefined, text: string, version: number, type: string, verdict: string, value: unknown): Promise<void> {
  if (!db) return;
  try {
    await db.prepare(
      'INSERT OR REPLACE INTO lesson_answer_checks (hash, version, exercise_type, verdict, check_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(await sha256(text), version, type, verdict, JSON.stringify(value), new Date().toISOString()).run();
  } catch (error) {
    console.warn('[sentence-making] cache write failed:', error instanceof Error ? error.message : error);
  }
}

/** What a check stores (and the route answers with). */
export interface SentenceCheckRecord {
  feedback: SentenceFeedback;
  /** The instant read the check was told (null = none). */
  instant: InstantResult | null;
  /** Claude's word on each pill. */
  pill_review: PillReview[];
  /** `reconcileWithPills`: strong flags that turned a ✓ into ≈ / Claude overruled ("Checked again") / never reviewed. */
  vetoed: string[];
  checked_again: string[];
  unreviewed: string[];
}

export interface SentenceCheckOutcome extends SentenceCheckRecord {
  cached: boolean;
}

/** The check's answer → the record, the one rule applied (a strong flag never silently ignored). */
export function sentenceCheckRecord(raw: unknown, input: SentenceMakingInput, instant: InstantResult | null): SentenceCheckRecord {
  let feedback = soundOnlyIsRight(normalizeSentenceFeedback(raw, input), input);
  const review = normalizePillReview((raw as { pills?: unknown } | null)?.pills, reviewPillIds(instant));
  const rec = reconcileWithPills(sentenceResultState(feedback.grade ?? 'wrong'), instant, review);
  if (rec.vetoed.length && feedback.grade === 'right') {
    // Claude agreed with a strong flag (or never answered it) under a ✓: not right, its note as the headline.
    feedback = {
      verdict: legacyVerdict('needs_work'),
      grade: 'needs_work',
      headline: rec.headline,
      uses_all_words: feedback.uses_all_words,
      fixable: true,
      comment: rec.headline,
      issues: [...(feedback.issues ?? []), { kind: 'grammar', text: rec.headline }],
    };
  }
  return { feedback, instant, pill_review: review, vetoed: rec.vetoed, checked_again: rec.checked_again, unreviewed: rec.unreviewed };
}

/**
 * The safety net for transcription slips: a SPOKEN sentence whose only "correction" swaps characters that sound exactly
 * the same (`differsOnlyBySound`) has nothing wrong with it — the check corrected the speech recogniser. Then it is
 * right: no issues, his sentence as the correction (so ✨ Show a fixed version has nothing to show from it).
 */
export function soundOnlyIsRight(feedback: SentenceFeedback, input: SentenceMakingInput): SentenceFeedback {
  if (!spokenInput(input) || (feedback.grade ?? 'wrong') === 'right') return feedback;
  const corrected = feedback.corrected?.hanzi;
  if (!corrected || !differsOnlyBySound(input.sentence, corrected)) return feedback;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { reason: _reason, more: _more, ...rest } = feedback;
  return {
    ...rest,
    verdict: legacyVerdict('right'),
    grade: 'right',
    headline: SENTENCE_RIGHT_HEADLINE,
    comment: SENTENCE_RIGHT_HEADLINE,
    uses_all_words: true,
    fixable: false,
    issues: [],
    corrected: { ...feedback.corrected!, hanzi: input.sentence },
  };
}

/** A stored record read back (re-normalised: a rule added since applies to it too). */
function readRecord(raw: unknown, input: SentenceMakingInput): SentenceCheckRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  try {
    const feedback = normalizeSentenceFeedback(r.feedback, input);
    const instant = parseInstantResult(r.instant);
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    return { feedback, instant, pill_review: normalizePillReview(r.pill_review, reviewPillIds(instant)), vetoed: list(r.vetoed), checked_again: list(r.checked_again), unreviewed: list(r.unreviewed) };
  } catch {
    return null;
  }
}

/** The instant read for a check (deps.instant, else Jev when a key is given, else none). Never throws. */
async function instantFor(input: SentenceMakingInput, deps: SentenceMakingDeps): Promise<InstantResult | null> {
  if (deps.instant !== undefined) return deps.instant;
  if (!deps.jev) return null;
  try {
    const out = await instantFeedback({ DB: undefined as unknown as D1Database, TYPESAFE_AI_KEY: deps.jev.apiKey }, {
      surface: 'sentence_making', answer: input.sentence, words: input.words, ...(input.task ? { task: input.task } : {}), ...(input.input ? { input: input.input } : {}),
    });
    return out.result;
  } catch {
    return null;
  }
}

export async function checkMadeSentence(
  db: D1Database | null | undefined,
  raw: SentenceMakingInput,
  deps: SentenceMakingDeps,
): Promise<SentenceCheckOutcome> {
  const input = checkedSentenceInput(raw);
  const instant = await instantFor(input, deps);
  const tag = pillCacheTag(instant);
  const hit = readRecord(await readRow(db, checkKeyText(input, tag), SENTENCE_CHECK_VERSION), input);
  if (hit) return { ...hit, cached: true };
  const record = await judgeSentence(
    { sentence: input.sentence, mode: 'lesson', words: input.words, task: input.task, input: input.input, instant },
    { apiKey: deps.apiKey, client: deps.client },
    (out) => sentenceCheckRecord(out, input, instant),
  );
  const verdict = record.feedback.grade ?? record.feedback.verdict;
  await writeRow(db, checkKeyText(input, tag), SENTENCE_CHECK_VERSION, SENTENCE_CHECK_CACHE_TYPE, verdict, record);
  // The latest check of this sentence, whatever pills it saw: what ✨ the fix and "Open in Coach" read.
  if (tag) await writeRow(db, checkKeyText(input, ''), SENTENCE_CHECK_VERSION, SENTENCE_CHECK_CACHE_TYPE, verdict, record);
  return { ...record, cached: false };
}

/** The latest stored check of this sentence (any pills), or null. */
export async function latestSentenceCheck(db: D1Database | null | undefined, raw: SentenceMakingInput): Promise<SentenceCheckRecord | null> {
  const input = checkedSentenceInput(raw);
  return readRecord(await readRow(db, checkKeyText(input, ''), SENTENCE_CHECK_VERSION), input);
}

/**
 * What the check found wrong with this sentence: the server's own stored check of the same input (the check always
 * runs first), else the app's copy (`clientProblem` — prompt text only, never trusted for anything else), else ''.
 */
export async function sentenceProblemFor(db: D1Database | null | undefined, input: SentenceMakingInput, clientProblem?: unknown): Promise<string> {
  const check = await latestSentenceCheck(db, input);
  if (check) {
    const problem = sentenceFixProblem(check.feedback, input.words);
    if (problem) return problem;
  }
  return cleanSentenceFixProblem(clientProblem);
}

/**
 * How a fix is asked. `fast` = the instant line's automatic rewrite (docs/INSTANT_FEEDBACK.md "The better version,
 * automatically"): the small model only (`HAIKU_MODEL`, two attempts, no larger fallback) and a shorter timeout — it runs
 * on every flagged read without a tap, so it must stay cheap and never wait long. A tap (the lesson's ✨ Show a fixed
 * version) keeps the larger model as its last attempt.
 */
export interface SentenceFixOptions { fast?: boolean }

export async function fixMadeSentence(
  db: D1Database | null | undefined,
  raw: SentenceMakingInput,
  deps: SentenceMakingDeps,
  clientProblem?: unknown,
  opts: SentenceFixOptions = {},
): Promise<{ fix: SentenceFix; cached: boolean; problem: string }> {
  const input = checkedSentenceInput(raw);
  const check = await latestSentenceCheck(db, input);
  const problem = check ? sentenceFixProblem(check.feedback, input.words) || cleanSentenceFixProblem(clientProblem) : cleanSentenceFixProblem(clientProblem);
  // The check's own correction (v3): shown at once, and it is the same call's — never a different opinion.
  const corrected = check?.feedback.corrected;
  if (corrected?.hanzi) {
    try {
      const fix = normalizeSentenceFix({ hanzi: corrected.hanzi, english: corrected.english, why: check!.feedback.reason ?? check!.feedback.headline }, input.sentence);
      const pinyin = await appPinyinFull(fix.hanzi, deps.pinyin);
      return { fix: pinyin ? { ...fix, pinyin } : fix, cached: true, problem };
    } catch {
      // Not a fix after all (his own sentence): ask for one below.
    }
  }
  const fixKey = sentenceCheckCacheText(input, 'fix');
  const hit = await readRow<SentenceFix>(db, fixKey, SENTENCE_FIX_VERSION);
  if (hit) return { fix: hit, cached: true, problem };
  let fix: SentenceFix;
  try {
    fix = await structuredCall({
      apiKey: deps.apiKey,
      model: HAIKU_MODEL,
      fallbackModel: opts.fast ? null : SONNET_MODEL,
      system: SENTENCE_FIX_SYSTEM,
      user: fixUserTurn(input, problem, check?.instant ?? null),
      tool: FIX_TOOL,
      maxTokens: 400,
      attempts: opts.fast ? 2 : 3,
      timeoutMs: opts.fast ? 12_000 : 20_000,
      validate: (out) => {
        const fix = normalizeSentenceFix(out, input.sentence);
        // A spoken sentence: swapping same-sounding characters only "fixes" the speech recogniser.
        if (spokenInput(input) && differsOnlyBySound(input.sentence, fix.hanzi)) throw new SentenceFixRejected('sound');
        return fix;
      },
      repair: (error) => sentenceFixRepairNote(error, problem),
      client: deps.client,
    });
  } catch (error) {
    // Every attempt answered, and none was a fix: asking again won't help (502, not a retryable 503).
    if (error instanceof StructuredCallError && error.last instanceof SentenceFixRejected) {
      throw new StructuredCallError(SENTENCE_FIX_FAILED, false, error.last);
    }
    throw error;
  }
  // The app's pinyin (never hanzi glued into the line: the model once wrote "xūyào煸fàn"); the model's, through the
  // 一 / 不 rule, only when the app has none.
  const pinyin = (await appPinyinFull(fix.hanzi, deps.pinyin)) || (fix.pinyin && !/\p{Script=Han}/u.test(fix.pinyin) ? applyYiBuToneChanges(fix.hanzi, fix.pinyin) : '');
  if (pinyin) fix = { ...fix, pinyin };
  else if (fix.pinyin) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { pinyin: _hanziInIt, ...rest } = fix;
    fix = rest;
  }
  await writeRow(db, fixKey, SENTENCE_FIX_VERSION, SENTENCE_FIX_CACHE_TYPE, 'fix', fix);
  return { fix, cached: false, problem };
}

/** Where an automatic rewrite that found nothing to change is remembered (beside the fix's own row). */
function sameKey(input: SentenceMakingInput): string {
  return `${sentenceCheckCacheText(input, 'fix')}\nsame`;
}

/**
 * The instant line's automatic better version (docs/INSTANT_FEEDBACK.md "The better version, automatically"): the fix
 * on the small model (`fast`), sharing the fix's cache — so a sentence never costs twice, whoever asked first. When the
 * model, told twice, still hands HIS sentence back (it found nothing to change), that is an answer, not a failure:
 * `{ fix: null, same: true }`, remembered too. Anything else that fails throws as `fixMadeSentence` does.
 */
export async function autoFixSentence(
  db: D1Database | null | undefined,
  raw: SentenceMakingInput,
  deps: SentenceMakingDeps,
  clientProblem?: unknown,
): Promise<{ fix: SentenceFix | null; same: boolean; cached: boolean }> {
  const input = checkedSentenceInput(raw);
  if (await readRow<{ same: true }>(db, sameKey(input), SENTENCE_FIX_VERSION)) return { fix: null, same: true, cached: true };
  try {
    const { fix, cached } = await fixMadeSentence(db, raw, deps, clientProblem, { fast: true });
    return { fix, same: false, cached };
  } catch (error) {
    const last = error instanceof StructuredCallError ? error.last : null;
    if (last instanceof SentenceFixRejected && last.kind === 'same') {
      await writeRow(db, sameKey(input), SENTENCE_FIX_VERSION, SENTENCE_FIX_CACHE_TYPE, 'same', { same: true });
      return { fix: null, same: true, cached: false };
    }
    throw error;
  }
}
