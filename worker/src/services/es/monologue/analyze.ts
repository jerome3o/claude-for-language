/**
 * 一分钟独白 — one monologue analysed (docs/SPANISH_APP.md "一分钟独白"), in the request that uploaded it (or 重试):
 *
 *   1. what she said: the phone's live transcript, else the kept recording transcribed here (the Spanish providers
 *      of services/take-transcription.ts — Whisper told Spanish, then Soniox; E2E stand-in first);
 *   2. the fluency indicator, computed (shared/es/monologue.ts): words per minute and pauses from the WAV's
 *      loudness, filler words from the transcript — never asked of a model;
 *   3. Claude's feedback (feedback.ts), every correction tagged (shared/es/errors.ts) and recorded for
 *      我的常见错误 (es_corrections).
 *
 * The caller has CLAIMED the row (store.ts `claimEsMonologue`): two uploads never ask Claude twice. What was heard
 * and its fluency are saved before the model call, so a 重试 after a model failure only asks Claude again.
 */
import type { Env } from '../../../types';
import { esFluency, esMonologueTopic, esPausesFromPcm, esPcmFromWav, ES_MONOLOGUE_TEXT_MAX, ES_MONOLOGUE_TOPICS, type EsMonologueFeedback } from '@shared/es/monologue';
import { StructuredCallError } from '../../structured-call';
import { takeProviders, transcribeTake } from '../../take-transcription';
import { esCorrectionStmts } from '../errors/store';
import { esMonologueFeedback } from './feedback';
import { markEsMonologueFailed, markEsMonologueReadyStmt, saveEsMonologueHeard, type EsMonologueRow } from './store';

/** The E2E stand-in's transcript (a recording uploaded without one). */
export const FAKE_MONOLOGUE_TRANSCRIPT = 'El fin de semana fui a la playa con mi amigas. Eh, comimos paella y estuve muy bien el sábado.';

/** What she sees when nothing could be heard: no model call, nothing to correct. */
export const ES_MONOLOGUE_SILENT_FEEDBACK: EsMonologueFeedback = { overall: '这次没听到你说的话。找个安静的地方，靠近手机再说一次吧。', corrections: [] };

/** Chinese messages the app shows on a failed analysis (重试). */
export const MONOLOGUE_FAILED_TRANSCRIBE = '没能听写你的录音，请点「重试」。';
export const MONOLOGUE_FAILED_FEEDBACK = '没能生成反馈，请点「重试」。';
export const MONOLOGUE_NO_AI = 'AI 反馈现在用不了。录音已经保存好了。';

export type AnalyzeResult = { ok: true } | { ok: false; status: 502 | 503; retryable: boolean; error: string };

export interface AnalyzeDeps {
  /** The recording's bytes when the caller has them (the upload); else read from R2. */
  audio?: Uint8Array | null;
  /** Test seam: the model call. */
  feedback?: typeof esMonologueFeedback;
  /** Test seam: the transcription. */
  transcribe?: (bytes: Uint8Array, mime: string) => Promise<string>;
}

function unsureOf(json: string | null): string[] {
  try {
    const v = json ? (JSON.parse(json) as unknown) : null;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function audioOf(env: Env, row: EsMonologueRow, given?: Uint8Array | null): Promise<Uint8Array | null> {
  if (given) return given;
  if (!row.audio_key) return null;
  const obj = await env.AUDIO_BUCKET.get(row.audio_key);
  return obj ? new Uint8Array(await obj.arrayBuffer()) : null;
}

async function transcribeHere(env: Env, bytes: Uint8Array, mime: string): Promise<string> {
  if (env.E2E_TEST_MODE === 'true') return FAKE_MONOLOGUE_TRANSCRIPT;
  const result = await transcribeTake(takeProviders(env, 'es'), bytes, mime);
  return result.text.replace(/\s+/g, ' ').trim();
}

/** [token] = the claim this run holds (store.ts `claimEsMonologue`): every write applies only while it holds it. */
export async function analyzeEsMonologue(env: Env, row: EsMonologueRow, token: string, deps: AnalyzeDeps = {}): Promise<AnalyzeResult> {
  const topic = esMonologueTopic(row.topic_id) ?? ES_MONOLOGUE_TOPICS[0];
  let audio: Uint8Array | null = null;
  const bytes = async () => (audio ??= await audioOf(env, row, deps.audio));

  // 1. What she said.
  let transcript = (row.transcript ?? '').trim();
  if (!transcript) {
    const b = await bytes();
    if (b) {
      try {
        transcript = (await (deps.transcribe ?? ((x, m) => transcribeHere(env, x, m)))(b, row.audio_mime || 'audio/wav')).slice(0, ES_MONOLOGUE_TEXT_MAX);
      } catch (err) {
        console.error('[es-monologue] transcription failed', err instanceof Error ? err.name : 'error');
        await markEsMonologueFailed(env.DB, row.id, token, MONOLOGUE_FAILED_TRANSCRIBE);
        return { ok: false, status: 503, retryable: true, error: MONOLOGUE_FAILED_TRANSCRIBE };
      }
    }
  }

  // 2. Fluency, computed (the pauses need the WAV; without it, words and fillers still count).
  let pauses = null;
  if (!row.fluency_json || !row.transcript) {
    const b = await bytes();
    const pcm = b ? esPcmFromWav(b) : null;
    pauses = pcm ? esPausesFromPcm(pcm.samples, pcm.sampleRate) : null;
  }
  const fluencyJson = row.fluency_json && row.transcript ? row.fluency_json : JSON.stringify(esFluency(transcript, row.duration_ms, pauses));
  await saveEsMonologueHeard(env.DB, row.id, token, transcript, fluencyJson);

  // 3. The feedback (nothing heard → a fixed line, no model call).
  let feedback: EsMonologueFeedback;
  if (!transcript) {
    feedback = ES_MONOLOGUE_SILENT_FEEDBACK;
  } else {
    if (!deps.feedback && env.E2E_TEST_MODE !== 'true' && !env.ANTHROPIC_API_KEY) {
      await markEsMonologueFailed(env.DB, row.id, token, MONOLOGUE_NO_AI);
      return { ok: false, status: 503, retryable: false, error: MONOLOGUE_NO_AI };
    }
    try {
      feedback = await (deps.feedback ?? esMonologueFeedback)(env, topic, transcript, unsureOf(row.unsure_json));
    } catch (err) {
      const retryable = !(err instanceof StructuredCallError) || err.retryable;
      console.error('[es-monologue] feedback failed', err instanceof Error ? err.name : 'error', retryable ? 'retryable' : 'declined');
      await markEsMonologueFailed(env.DB, row.id, token, MONOLOGUE_FAILED_FEEDBACK);
      return { ok: false, status: retryable ? 503 : 502, retryable, error: MONOLOGUE_FAILED_FEEDBACK };
    }
  }
  // The corrections (counted from when she spoke, only her own words) and the row ready, in ONE batch that applies
  // only while this run still holds the claim: a run that lost it (or a monologue deleted meanwhile) writes nothing.
  const guard = { sql: 'EXISTS (SELECT 1 FROM es_monologues WHERE id = ? AND claim_token = ?)', binds: [row.id, token] };
  await env.DB.batch([
    ...esCorrectionStmts(env.DB, row.user_id, 'monologue', row.id, feedback.corrections, { createdAt: sqliteTime(row.recorded_at), heard: transcript, guard }),
    markEsMonologueReadyStmt(env.DB, row.id, token, JSON.stringify(feedback)),
  ]);
  return { ok: true };
}

/** ISO → SQLite UTC ('YYYY-MM-DD HH:MM:SS'), the form `created_at` columns have (so they sort with the rest). */
export function sqliteTime(iso: string): string | undefined {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 19).replace('T', ' ') : undefined;
}
