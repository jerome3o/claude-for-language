/**
 * The live tone check of a spoken answer (POST /api/pronunciation/assess; shared/pronunciation/toneCheck.ts;
 * docs/STUDY_SESSION.md "Tone check", docs/RECORDING_REVIEW.md "Live tone check").
 *
 * The device sends the take the moment it ends (in parallel with its transcript) with the expected hanzi; we run
 * the SAME Azure Pronunciation Assessment as the background "Needs your ear" check (pronunciation/azure.ts — not a
 * fork) and answer per character. The learner never waits on it: the device gives up after
 * TONE_CHECK_TIMEOUT_MS and the transcript decides ("Tones not checked").
 *
 * Budget: the F0 guards are shared with the background check (pronunciation/budget.ts). A row is written and
 * stamped BEFORE the call. Over the month → `over_budget`; the minute full → `busy` (never queued: a late answer is
 * no use while he studies). Each result is kept by the take's SHA-256 + reference, so when the take is uploaded
 * with its review the background check reuses it (`findLiveAssessment`) instead of paying Azure twice.
 */
import type { Env } from '../../types';
import type { CharScore } from '@shared/recordings/queue';
import { judgeToneCheck, type ToneCheckMode, type ToneCheckResult } from '@shared/pronunciation/toneCheck';
import { assessPronunciation, azureConfig, AzureError, AZURE_PA_MAX_MS, type AzureConfig, type PronunciationResult } from './azure';
import { toAzureAudio, type AzureAudio } from './audio-convert';
import { azureBudgetBlock, azureUsage, sha256Hex } from './budget';

/** Why there is no score (the response's `reason`; analytics `server.pronunciation_assess` `result`). */
export type LiveAssessSkip =
  | 'over_budget'
  | 'busy'
  | 'unsupported_audio'
  | 'too_long'
  | 'too_short'
  | 'not_configured'
  | 'failed';

export type LiveAssessResponse =
  | {
      checked: true;
      /** Azure's RecognitionStatus ("Success" = something was recognised). */
      status: string;
      /** Overall accuracy 0–100. */
      score: number;
      char_scores: CharScore[];
      /** The mode it was judged under and its verdict (null = nothing to judge, e.g. Off or nothing recognised). */
      mode: ToneCheckMode;
      result: ToneCheckResult | null;
    }
  | { checked: false; reason: LiveAssessSkip };

export interface LiveAssessDeps {
  assess?: (cfg: AzureConfig, audio: AzureAudio, reference: string) => Promise<PronunciationResult>;
  now?: () => Date;
}

/** The Azure call never holds the request longer than this (the device has given up at 4 s anyway). */
export const LIVE_ASSESS_SERVER_TIMEOUT_MS = 10_000;

/**
 * The E2E stand-in (checked FIRST under E2E_TEST_MODE): every reference character scored 96 — a pass. A spec that
 * needs a ✗ answers the route itself (e2e/tests/study-tone-check.spec.ts).
 */
export function fakeLiveAssessment(reference: string): PronunciationResult {
  const chars = Array.from(reference).filter((ch) => /\p{Script=Han}/u.test(ch));
  return {
    score: 96,
    fluency: 95,
    completeness: 100,
    recognized: reference,
    char_scores: chars.map((char) => ({ char, score: 96, error: 'None' as const, initial_score: 97, final_score: 95 })),
    status: 'Success',
  };
}

function respond(r: PronunciationResult, mode: ToneCheckMode, tones: number[] | null = null): LiveAssessResponse {
  return { checked: true, status: r.status, score: r.score, char_scores: r.char_scores, mode, result: judgeToneCheck(r, mode, tones) };
}

export async function liveAssess(
  env: Env,
  userId: string,
  bytes: Uint8Array,
  reference: string,
  mode: ToneCheckMode,
  deps: LiveAssessDeps = {},
  /** The expected tone per Han character of `reference` (0 = unknown), from the card's pinyin; null = not sent. */
  tones: number[] | null = null
): Promise<{ response: LiveAssessResponse; audioMs: number | null; callMs: number | null }> {
  if (env.E2E_TEST_MODE === 'true') return { response: respond(fakeLiveAssessment(reference), mode, tones), audioMs: null, callMs: null };

  const db = env.DB;
  const sha = await sha256Hex(bytes);
  // The same take asked again (a retry after a timeout): the stored answer, free.
  const earlier = await findLiveAssessment(db, userId, sha, reference);
  if (earlier) return { response: respond(earlier, mode, tones), audioMs: null, callMs: null };

  const cfg = azureConfig(env);
  if (!cfg) return { response: { checked: false, reason: 'not_configured' }, audioMs: null, callMs: null };
  const audio = toAzureAudio(bytes);
  if ('unsupported' in audio) return { response: { checked: false, reason: 'unsupported_audio' }, audioMs: null, callMs: null };
  if (audio.durationMs > AZURE_PA_MAX_MS) return { response: { checked: false, reason: 'too_long' }, audioMs: null, callMs: null };
  if (audio.durationMs < 200) return { response: { checked: false, reason: 'too_short' }, audioMs: null, callMs: null };

  const t = (deps.now ?? (() => new Date()))();
  const blocked = azureBudgetBlock(await azureUsage(db, t), audio.durationMs);
  if (blocked) return { response: { checked: false, reason: blocked }, audioMs: null, callMs: null };

  // Reserve the request (and the audio) before the call, so a parallel caller sees it.
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO pronunciation_assessments (id, user_id, audio_sha256, reference, status, audio_ms, scored_at, expected_tones) VALUES (?, ?, ?, ?, 'scoring', ?, ?, ?)`
    )
    .bind(id, userId, sha, reference, audio.durationMs, t.toISOString(), tones ? tones.join(' ') : null)
    .run();
  const started = Date.now();
  let result: PronunciationResult;
  try {
    const call = (deps.assess ?? ((c, a, r) => assessPronunciation(c, a, r)))(cfg, audio, reference);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AzureError('server', 'azure took too long')), LIVE_ASSESS_SERVER_TIMEOUT_MS);
    });
    try {
      result = await Promise.race([call, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    if (err instanceof AzureError && err.kind === 'rate_limited') {
      // Azure refused before doing anything: the slot and the audio are free again.
      await db.prepare(`UPDATE pronunciation_assessments SET status = 'failed', scored_at = NULL, audio_ms = NULL, error = ? WHERE id = ?`).bind(message, id).run();
      return { response: { checked: false, reason: 'busy' }, audioMs: null, callMs: Date.now() - started };
    }
    if (err instanceof AzureError && err.kind === 'auth') console.error('[pronunciation/assess] azure auth', message);
    await db.prepare(`UPDATE pronunciation_assessments SET status = 'failed', error = ? WHERE id = ?`).bind(message, id).run();
    const reason: LiveAssessSkip = err instanceof AzureError && err.kind === 'auth' ? 'not_configured' : err instanceof AzureError && err.kind === 'bad_audio' ? 'unsupported_audio' : 'failed';
    return { response: { checked: false, reason }, audioMs: audio.durationMs, callMs: Date.now() - started };
  }
  await db
    .prepare(
      `UPDATE pronunciation_assessments SET status = 'done', recognition = ?, score = ?, fluency = ?, completeness = ?, char_scores = ? WHERE id = ?`
    )
    .bind(result.status, result.score, result.fluency, result.completeness, JSON.stringify(result.char_scores), id)
    .run();
  return { response: respond(result, mode, tones), audioMs: audio.durationMs, callMs: Date.now() - started };
}

/**
 * A finished live assessment of these exact bytes against this reference (the background check reuses it; a retry
 * of the same take gets it back), or null.
 */
export async function findLiveAssessment(db: D1Database, userId: string, sha: string, reference: string): Promise<PronunciationResult | null> {
  const row = await db
    .prepare(
      `SELECT recognition, score, fluency, completeness, char_scores FROM pronunciation_assessments
       WHERE user_id = ? AND audio_sha256 = ? AND reference = ? AND status = 'done' AND source IS NULL ORDER BY created_at DESC LIMIT 1`
    )
    .bind(userId, sha, reference)
    .first<{ recognition: string | null; score: number | null; fluency: number | null; completeness: number | null; char_scores: string | null }>();
  if (!row || row.char_scores == null) return null;
  let chars: CharScore[];
  try {
    chars = JSON.parse(row.char_scores) as CharScore[];
  } catch {
    return null;
  }
  return {
    score: row.score ?? 0,
    fluency: row.fluency,
    completeness: row.completeness,
    recognized: '',
    char_scores: chars,
    status: row.recognition ?? 'Success',
  };
}
