/**
 * Lesson attempts (per-exercise answers + time) and the practice-exercise
 * helpers that need the server. Mounted under /api after the auth middleware.
 *
 *   POST /lessons/sentence-feedback                      Claude grades a sentence_making answer: right / needs_work / wrong — the Coach's own check +
 *                                                        the exercise, told the instant pills he sees (+ `instant`, `pills` in the reply; cached; 503 / 502)
 *   POST /lessons/sentence-fix                           ✨ Show a fixed version: his sentence fixed for what the check found (`problem`; cached; 502 when no fix);
 *                                                        `fast: true` = the instant line's automatic better version (small model only;
 *                                                        `{ fix: null, same: true }` when there is nothing to change — cached too)
 *   POST /lessons/answer-check                           Claude checks a self-assessed answer (translate / listen_translate; cached; the model answer itself → no call)
 *                                                        and a free-speaking transcript (oral_expression / speak; never short-circuited)
 *   POST /lessons/answer-check/ask                       💬 Ask about this: a short follow-up about that answer
 *   POST /lessons/choice-correction                      the right version of a "which sentence is wrong?" choice's wrong option (cached for everyone)
 *   PUT  /lesson-attempts/:id/media/:key                 upload a recording made in an attempt (raw body; owner only)
 *   GET  /lesson-attempts[?lesson_id]                    my attempts, newest first
 *   GET  /lesson-attempts/:id                            one of my attempts: spec snapshot, answers, recordings
 *   GET  /relationships/:relId/lesson-attempts[?lesson_id]   tutor: the student's attempts
 *   GET  /relationships/:relId/lesson-attempts/:id           tutor: one attempt
 *
 * Attempts themselves arrive with their completion event on
 * POST /api/custom-lessons/offline-complete (index.ts) — offline-first,
 * idempotent by the event id. Recordings come after, from the device's
 * upload queue; they are transcribed in the background when a transcriber is
 * configured (the same providers as video calls). A free-speaking recording whose answer has no
 * check yet (recorded offline, or the device couldn't transcribe it) is then checked here too,
 * from that transcript, and the check is written into the attempt (`checkAttemptSpeaking`).
 */

import { mediaPathFor } from './media';
import { Hono, Context } from 'hono';
import type { LessonAttemptData, CustomLessonSpec } from '@shared/lesson';
import type { Env } from '../types';
import * as q from '../db/lesson-attempt-queries';
import { storeAudio } from '../services/audio';
import { autoFixSentence, checkMadeSentence, fixMadeSentence, type SentenceMakingInput } from '../services/sentence-making';
import { fakeSentenceMakingClient } from '../services/sentence-making-fake';
import { pickSentenceCheckInput, SENTENCE_FIX_FAILED } from '@shared/lesson/sentenceCheck';
import { spokenCheckAnswer } from '@shared/cards/answer';
import { checkLessonAnswer, askAboutAnswer, type AskTurn } from '../services/answer-check';
import { fakeAnswerCheckClient } from '../services/answer-check-fake';
import { correctChoiceSentence } from '../services/choice-correction';
import { pickChoiceCorrectionInput } from '@shared/lesson/choiceMistake';
import { exactAnswerCheck, pickAnswerCheckInput, parseAnswerCheck, answerCheckApplies, isSpeakingCheckType, type AnswerCheckInput } from '@shared/lesson/answerCheck';
import { aiSpendToday, dailyCostCap } from '../middleware/cost-guard';
import { instantFeedback } from '../services/instant-feedback';
import { pinyinSources } from '../services/pinyin-check';
import { instantRequestOfAnswer, isQuietInstant, pillReviewCounts, type InstantResult } from '@shared/instant-feedback';
import { trackServer } from '../services/analytics/server-events';
import { StructuredCallError } from '../services/structured-call';
import { transcribeAudio, pickTranscriber } from '../services/calls/transcribe';
import { verifyRelationshipAccess, getMyRole, getOtherUserId } from '../services/relationships';

type AppEnv = { Bindings: Env };
const lessonAttempts = new Hono<AppEnv>();

// A few minutes of free speaking (the Lab keeps 16 kHz WAV takes: ~1.9 MB a minute).
const MAX_RECORDING_BYTES = 16 * 1024 * 1024;

// ============ Sentence making: Claude's check ============

/** E2E_TEST_MODE answers with the stand-in (services/sentence-making-fake.ts) whatever key is set. */
function sentenceMakingDeps(env: Env) {
  if (env.E2E_TEST_MODE === 'true') return { apiKey: 'e2e', client: fakeSentenceMakingClient() };
  return env.ANTHROPIC_API_KEY ? { apiKey: env.ANTHROPIC_API_KEY } : null;
}

/** The body → the input (a SPOKEN sentence scrubbed of the recogniser's punctuation), or the problems. */
async function sentenceInput(c: Context<AppEnv>): Promise<{ input: SentenceMakingInput; body: Record<string, unknown> } | { problems: string[] }> {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const picked = pickSentenceCheckInput(body);
  if ('problems' in picked) return picked;
  const input = body.input === 'spoken' || body.input === 'edited' || body.input === 'typed' ? body.input : undefined;
  const sentence = spokenCheckAnswer(picked.input.sentence, input);
  if (!sentence) return { problems: ['sentence is required'] };
  return { input: { ...picked.input, sentence, ...(input ? { input } : {}) }, body };
}

lessonAttempts.post('/lessons/sentence-feedback', async (c) => {
  const deps = sentenceMakingDeps(c.env);
  if (!deps) {
    return c.json({ error: 'Claude isn’t set up on this server — check it yourself against the example.', retryable: false }, 503);
  }
  const picked = await sentenceInput(c);
  if ('problems' in picked) return c.json({ error: picked.problems.join('; '), problems: picked.problems }, 400);
  const started = Date.now();
  // The instant read he is seeing (cached for everyone — usually already there from the app's own request): Claude is
  // told the pills and reviews each. Never a reason to fail — and never a reason to WAIT: Jev answers in ~0.1 s, but a
  // slow or retried read (1.5 s timeout + one retry) used to hold Claude's check back by up to ~4 s. Past
  // SENTENCE_CHECK_JEV_BUDGET_MS Claude checks without the pills (the app still shows its own read).
  const read = await withinBudget(instantFeedback(c.env, {
    surface: 'sentence_making', answer: picked.input.sentence, words: picked.input.words,
    ...(picked.input.task ? { task: picked.input.task } : {}), ...(picked.input.input ? { input: picked.input.input } : {}),
  }).catch(() => null), SENTENCE_CHECK_JEV_BUDGET_MS);
  const jevMs = Date.now() - started;
  try {
    const out = await checkMadeSentence(c.env.DB, picked.input, { ...deps, instant: read?.result ?? null });
    trackPillReview('sentence_making', out);
    const ms = Date.now() - started;
    // Where the wait goes (docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first" → "Why the check is slow").
    void trackServer('server.sentence_check', {
      cached: out.cached, ms, jev_ms: jevMs, check_ms: ms - jevMs, jev: read === undefined ? 'late' : read?.result?.route ?? 'none',
    }).catch(() => undefined);
    return c.json({
      feedback: out.feedback, cached: out.cached, sentence: picked.input.sentence, ms,
      instant: out.instant, pills: pillsReply(out),
    });
  } catch (error) {
    return structuredFailure(c, error, 'sentence feedback');
  }
});

/** The longest the sentence check waits for the server's own instant read before asking Claude without it. */
export const SENTENCE_CHECK_JEV_BUDGET_MS = 1_000;

/** `p`, or undefined once `ms` have passed (the promise runs on; its result is dropped). */
export function withinBudget<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), ms); });
  return Promise.race([p, late]).finally(() => { if (timer) clearTimeout(timer); });
}

/** The reply's `pills`: Claude's word on each instant pill + what the one rule did. */
function pillsReply(out: { pill_review: unknown[]; vetoed: string[]; checked_again: string[]; unreviewed: string[] }) {
  return { review: out.pill_review, vetoed: out.vetoed, checked_again: out.checked_again, unreviewed: out.unreviewed };
}

/** ids / counts only (docs/ANALYTICS.md). */
function trackPillReview(surface: string, out: { instant: InstantResult | null; pill_review: Array<{ agree: boolean }>; vetoed: string[]; checked_again: string[]; unreviewed: string[]; cached: boolean }) {
  if (!out.instant) return;
  const counts = pillReviewCounts(out.pill_review as never);
  void trackServer('server.pill_review', {
    surface, agreed: counts.agreed, disagreed: counts.disagreed, vetoed: out.vetoed.length, checked_again: out.checked_again.length,
    unreviewed: out.unreviewed.length, cached: out.cached,
  }).catch(() => undefined);
}

/**
 * ✨ Show a fixed version: his sentence with the smallest edits that fix what the check found (cached per exercise +
 * sentence). `problem` = the app's copy of the check's verdict, used only as prompt text and only when the server has no
 * cached check of the same sentence. A model that only re-punctuates his sentence → 502 (not retryable).
 */
lessonAttempts.post('/lessons/sentence-fix', async (c) => {
  const deps = sentenceMakingDeps(c.env);
  if (!deps) return c.json({ error: 'Claude isn’t set up on this server.', retryable: false }, 503);
  const picked = await sentenceInput(c);
  if ('problems' in picked) return c.json({ error: picked.problems.join('; '), problems: picked.problems }, 400);
  const started = Date.now();
  try {
    // `fast: true` = the instant line's automatic better version (small model only; "nothing to change" is an answer).
    if (picked.body.fast === true) {
      const out = await autoFixSentence(c.env.DB, picked.input, { ...deps, pinyin: pinyinSources(c.env) }, picked.body.problem);
      return c.json({ fix: out.fix, same: out.same, cached: out.cached, ms: Date.now() - started });
    }
    const { fix, cached } = await fixMadeSentence(c.env.DB, picked.input, { ...deps, pinyin: pinyinSources(c.env) }, picked.body.problem);
    return c.json({ fix, cached, ms: Date.now() - started });
  } catch (error) {
    return structuredFailure(c, error, 'sentence fix', SENTENCE_FIX_FAILED);
  }
});

// ============ Self-assessed answers: Claude's check ============

/** E2E_TEST_MODE answers with the fake model (services/answer-check-fake.ts) whatever key is set. */
function answerCheckDeps(env: Env) {
  if (env.E2E_TEST_MODE === 'true') return { apiKey: 'e2e', client: fakeAnswerCheckClient() };
  return env.ANTHROPIC_API_KEY ? { apiKey: env.ANTHROPIC_API_KEY } : null;
}

function structuredFailure(c: Context<AppEnv>, error: unknown, what: string, declined = 'Claude couldn’t check this one.') {
  console.error(`[lesson] ${what} failed:`, error);
  const retryable = !(error instanceof StructuredCallError) || error.retryable;
  return c.json(
    { error: retryable ? 'Claude is busy right now — try again in a moment.' : declined, retryable },
    retryable ? 503 : 502,
  );
}

lessonAttempts.post('/lessons/answer-check', async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const picked = pickAnswerCheckInput(body);
  if ('problems' in picked) return c.json({ error: picked.problems.join('; '), problems: picked.problems }, 400);
  // The model answer itself ("✓ Exact match"): nothing for Claude to add — no call, no cost
  // (the apps already skip it; this covers older clients).
  const exact = exactAnswerCheck(picked.input);
  if (exact) return c.json({ check: exact, cached: false, local: true, ms: 0 });
  const deps = answerCheckDeps(c.env);
  if (!deps) return c.json({ error: 'Claude isn’t set up on this server.', retryable: false }, 503);
  const started = Date.now();
  // `instant: true` = the app shows the instant pills for this answer: Claude is told them and reviews each.
  const instantReq = body.instant === true ? instantRequestOfAnswer(picked.input) : null;
  const read = instantReq ? await instantFeedback(c.env, instantReq).catch(() => null) : null;
  // `skip_if_quiet` (a card's sentence row, docs/STUDY_SESSION.md "Instant read first"): the app takes a read with nothing
  // wrong as the final word and drops Claude's verdict — so don't ask Claude at all. `instant` = the read that decided it.
  if (instantReq && body.skip_if_quiet === true && read?.result && isQuietInstant(read.result)) {
    trackServer('server.answer_check_skipped', { surface: instantReq.surface, reason: 'quiet', cached: read.cached });
    return c.json({ check: null, skipped: 'quiet', instant: read.result, cached: read.cached, ms: Date.now() - started });
  }
  try {
    const out = await checkLessonAnswer(c.env.DB, picked.input, deps, read?.result ?? null);
    if (instantReq) trackPillReview(instantReq.surface, out);
    return c.json({ check: out.check, cached: out.cached, ms: Date.now() - started, ...(instantReq ? { instant: out.instant, pills: pillsReply(out) } : {}) });
  } catch (error) {
    return structuredFailure(c, error, 'answer check');
  }
});

lessonAttempts.post('/lessons/answer-check/ask', async (c) => {
  const deps = answerCheckDeps(c.env);
  if (!deps) return c.json({ error: 'Claude isn’t set up on this server.', retryable: false }, 503);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const picked = pickAnswerCheckInput(body);
  if ('problems' in picked) return c.json({ error: picked.problems.join('; '), problems: picked.problems }, 400);
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 500) : '';
  if (!question) return c.json({ error: 'question is required' }, 400);
  const history: AskTurn[] = (Array.isArray(body.history) ? body.history : [])
    .filter((t): t is { role: string; text: string } => !!t && typeof t === 'object' && typeof (t as { text?: unknown }).text === 'string')
    .slice(-8)
    .map((t) => ({ role: t.role === 'assistant' ? 'assistant' as const : 'user' as const, text: t.text.slice(0, 1500) }));
  const check = parseAnswerCheck(body.check, picked.input.answer, picked.input.model_answer);
  try {
    const reply = await askAboutAnswer(picked.input, check, history, question, deps);
    return c.json({ reply });
  } catch (error) {
    return structuredFailure(c, error, 'answer ask');
  }
});

// ============ "Which sentence is wrong?" choices: the correction ============

/**
 * An older lesson's "which is wrong?" choice has no `correction`: the apps never read the wrong sentence aloud, so they
 * ask for its right version here once (shared/lesson/choiceMistake.ts) → `{ correction: { hanzi, pinyin, english },
 * unchanged, cached }` (`unchanged` = nothing wrong with it after all).
 */
lessonAttempts.post('/lessons/choice-correction', async (c) => {
  const picked = pickChoiceCorrectionInput(await c.req.json().catch(() => ({})));
  if ('problems' in picked) return c.json({ error: picked.problems.join('; '), problems: picked.problems }, 400);
  const deps = answerCheckDeps(c.env);
  if (!deps) return c.json({ error: 'Claude isn’t set up on this server.', retryable: false }, 503);
  try {
    const result = await correctChoiceSentence(c.env.DB, picked.input, deps);
    return c.json(result);
  } catch (error) {
    return structuredFailure(c, error, 'choice correction');
  }
});

// ============ Recordings ============

function extensionFor(mime: string): string {
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('mpeg')) return 'mp3';
  if (mime.includes('wav')) return 'wav';
  return 'webm';
}

lessonAttempts.put('/lesson-attempts/:id/media/:key', async (c) => {
  const userId = c.get('user').id;
  const attemptId = c.req.param('id');
  const mediaKey = c.req.param('key');
  if (!/^[a-z0-9]{1,20}$/i.test(mediaKey)) return c.json({ error: 'Bad media key' }, 400);
  const attempt = await q.getLessonAttempt(c.env.DB, attemptId, userId);
  // 404 until the attempt itself has been uploaded — the client retries next sync.
  if (!attempt) return c.json({ error: 'Attempt not found' }, 404);

  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0) return c.json({ error: 'Empty recording' }, 400);
  if (bytes.byteLength > MAX_RECORDING_BYTES) return c.json({ error: 'Recording too large' }, 413);
  const mime = (c.req.header('Content-Type') || 'audio/webm').split(';')[0].trim();
  const audioKey = `recordings/lessons/${attemptId}/${mediaKey}.${extensionFor(mime)}`;
  await storeAudio(c.env.AUDIO_BUCKET, audioKey, bytes, mime);
  await q.upsertAttemptMedia(c.env.DB, { attempt_id: attemptId, media_key: mediaKey, user_id: userId, audio_key: audioKey, content_type: mime, size: bytes.byteLength });

  c.executionCtx.waitUntil(
    transcribeAttemptMedia(c.env, attemptId, mediaKey, new Uint8Array(bytes), mime)
      .then((text) => (text ? checkAttemptSpeaking(c.env, userId, attemptId, mediaKey, text) : undefined)),
  );
  return c.json({ ok: true, audio_url: await mediaPathFor(c.env, audioKey) }, 201);
});

/** Transcribe one recording in the background; failures are recorded, never thrown. Resolves with the text ('' when none). */
export async function transcribeAttemptMedia(env: Env, attemptId: string, mediaKey: string, bytes: Uint8Array, mime: string): Promise<string> {
  try {
    if (!env.AI && !env.GEMINI_API_KEY && !env.SONIOX_API_KEY) {
      await q.setAttemptMediaTranscript(env.DB, attemptId, mediaKey, 'skipped', null, null);
      return '';
    }
    const result = await transcribeAudio(env, pickTranscriber(env), bytes, mime);
    const text = result.segments.map(s => s.text.trim()).filter(Boolean).join(' ');
    const translation = result.segments.map(s => (s.translation ?? '').trim()).filter(Boolean).join(' ');
    await q.setAttemptMediaTranscript(env.DB, attemptId, mediaKey, 'done', text || null, translation || null);
    return text;
  } catch (error) {
    console.error('[lesson] recording transcription failed:', attemptId, mediaKey, error);
    await q.setAttemptMediaTranscript(env.DB, attemptId, mediaKey, 'failed', null, null).catch(() => {});
    return '';
  }
}

/**
 * A free-speaking recording that reached the server without Claude's check (made offline, or the
 * device couldn't transcribe it): check it now from the server's transcript (or the device's own
 * text, when it had one) and write the check into the attempt — the tutor's review and the
 * learner's "My answers" show it. Skipped past the daily AI cap. Never throws.
 */
export async function checkAttemptSpeaking(env: Env, userId: string, attemptId: string, mediaKey: string, transcript: string): Promise<boolean> {
  try {
    const deps = answerCheckDeps(env);
    if (!deps) return false;
    const row = await q.getLessonAttempt(env.DB, attemptId, userId);
    if (!row) return false;
    const data = JSON.parse(row.data) as LessonAttemptData;
    const spec = JSON.parse(row.spec) as CustomLessonSpec;
    const ex = data.exercises.find((e) => isSpeakingCheckType(e.type) && e.answer?.recording?.media_key === mediaKey);
    if (!ex || !ex.answer || ex.answer.check) return false;
    const exercise = spec.sections?.[ex.section]?.exercises?.[ex.index];
    if (!exercise || (exercise.type !== 'oral_expression' && exercise.type !== 'speak')) return false;
    const text = (ex.answer.text?.trim() || transcript.trim()).slice(0, 1500);
    if (!answerCheckApplies(exercise.type, text)) return false;
    const cap = dailyCostCap(env.AI_DAILY_COST_CAP_USD);
    if (cap !== null && env.E2E_TEST_MODE !== 'true' && (await aiSpendToday(env.DB, userId)) >= cap) return false;
    const input: AnswerCheckInput = {
      prompt_en: exercise.prompt,
      model_answer: exercise.example?.hanzi ?? '',
      model_pinyin: exercise.example?.pinyin ?? undefined,
      answer: text,
      exercise_type: exercise.type,
      input: 'spoken',
      focus: spec.title || undefined,
    };
    if (exercise.type === 'oral_expression') {
      const hints = (exercise.hints ?? []).map((h) => h.hanzi).filter(Boolean);
      if (hints.length) input.hints = hints;
      if (exercise.question_audio?.hanzi) input.question_audio = exercise.question_audio.hanzi;
    }
    const picked = pickAnswerCheckInput(input);
    if ('problems' in picked) return false;
    const { check } = await checkLessonAnswer(env.DB, picked.input, deps);
    ex.answer = { ...ex.answer, text: picked.input.answer, input: ex.answer.input ?? 'spoken', check };
    await env.DB.prepare('UPDATE custom_lesson_attempts SET data = ? WHERE id = ? AND user_id = ?')
      .bind(JSON.stringify(data), attemptId, userId).run();
    return true;
  } catch (error) {
    console.error('[lesson] late speaking check failed:', attemptId, mediaKey, error instanceof Error ? error.message : error);
    return false;
  }
}

// ============ Reading attempts ============

async function attemptDetail(env: Env, row: q.LessonAttemptRow) {
  const media = await q.listAttemptMedia(env.DB, row.id);
  return {
    id: row.id,
    lesson_id: row.lesson_id,
    started_at: row.started_at,
    completed_at: row.completed_at,
    duration_ms: row.duration_ms,
    correct: row.correct,
    total: row.total,
    rating: row.rating,
    spec: JSON.parse(row.spec) as CustomLessonSpec,
    data: JSON.parse(row.data) as LessonAttemptData,
    media: await Promise.all(media.map(async m => ({
      media_key: m.media_key,
      audio_key: m.audio_key,
      // A signed link (1 h): the recording is private (shared/media/access.ts); the caller was checked above.
      audio_url: await mediaPathFor(env, m.audio_key),
      content_type: m.content_type,
      transcript_status: m.transcript_status,
      transcript: m.transcript,
      transcript_translation: m.transcript_translation,
    }))),
  };
}

lessonAttempts.get('/lesson-attempts', async (c) => {
  const userId = c.get('user').id;
  const attempts = await q.listLessonAttempts(c.env.DB, userId, { lessonId: c.req.query('lesson_id') || undefined });
  return c.json({ attempts });
});

lessonAttempts.get('/lesson-attempts/:id', async (c) => {
  const row = await q.getLessonAttempt(c.env.DB, c.req.param('id'), c.get('user').id);
  if (!row) return c.json({ error: 'Attempt not found' }, 404);
  return c.json({ attempt: await attemptDetail(c.env, row) });
});

/** The student of a relationship the caller tutors, or a Response to return. */
async function studentOf(c: Context<AppEnv>): Promise<{ studentId: string } | Response> {
  const userId = c.get('user').id;
  try {
    const rel = await verifyRelationshipAccess(c.env.DB, c.req.param('relId')!, userId);
    if (getMyRole(rel, userId) !== 'tutor') return c.json({ error: 'Only the tutor can review attempts' }, 403);
    return { studentId: getOtherUserId(rel, userId) };
  } catch {
    return c.json({ error: 'Relationship not found' }, 404);
  }
}

lessonAttempts.get('/relationships/:relId/lesson-attempts', async (c) => {
  const who = await studentOf(c);
  if (who instanceof Response) return who;
  const attempts = await q.listLessonAttempts(c.env.DB, who.studentId, { lessonId: c.req.query('lesson_id') || undefined });
  return c.json({ attempts });
});

lessonAttempts.get('/relationships/:relId/lesson-attempts/:id', async (c) => {
  const who = await studentOf(c);
  if (who instanceof Response) return who;
  const row = await q.getLessonAttempt(c.env.DB, c.req.param('id'), who.studentId);
  if (!row) return c.json({ error: 'Attempt not found' }, 404);
  return c.json({ attempt: await attemptDetail(c.env, row) });
});

export default lessonAttempts;
