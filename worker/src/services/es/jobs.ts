/**
 * The Spanish app's own queue, `es-jobs` (docs/SPANISH_APP.md "Queue"): background work for es
 * accounts never rides the Chinese app's queues, so it can neither slow them down nor fail into
 * their handlers. Jobs: `note_audio` — a new Spanish note's clips (the word, then its example
 * sentence) in the account's es-ES voice; `capture` — 「我没说出口的话」(services/es/captures/job.ts).
 *
 * A message whose clip is rate-limited comes back after the limiter's wait (at most
 * MAX_ES_JOB_ATTEMPTS times); a note that is gone, or not an es account's, is dropped.
 */
import type { Env } from '../../types';
import { ensureClip, type ClipResult } from '../tts/clips';
import { spanishTtsFn } from './tts';
import { appOf } from '@shared/es/app';
import { runCaptureJob } from './captures/job';

export type EsJobMessage =
  | { kind: 'note_audio'; note_id: string; force?: boolean }
  /** 「我没说出口的话」: a capture → its Spanish version, note and bumped speaking card (services/es/captures/job.ts). */
  | { kind: 'capture'; capture_id: string };

export const MAX_ES_JOB_ATTEMPTS = 20;

export type EsJobResult = { status: 'done' | 'dropped' } | { status: 'retry'; delaySeconds: number } | { status: 'failed'; reason: string };

/** A new / edited Spanish note: make its clips on the es-jobs queue (inline in the background without one: dev, tests). */
export async function enqueueEsNoteAudio(env: Env, noteId: string, bg?: { waitUntil(p: Promise<unknown>): void }, force = false): Promise<void> {
  const msg: EsJobMessage = { kind: 'note_audio', note_id: noteId, ...(force ? { force: true } : {}) };
  if (env.ES_JOBS) {
    await env.ES_JOBS.send(msg);
    return;
  }
  const run = runEsJob(env, msg).catch((err) => console.error('[es-jobs] inline job failed', noteId, err));
  if (bg) bg.waitUntil(run);
  else await run;
}

function worst(a: ClipResult): EsJobResult | null {
  if (a.status === 'rate_limited') return { status: 'retry', delaySeconds: Math.min(3600, Math.max(5, Math.ceil(a.retryAfterMs / 1000))) };
  if (a.status === 'failed') return a.permanent ? { status: 'failed', reason: a.reason } : { status: 'retry', delaySeconds: 60 };
  return null;
}

/** A new capture (or 重试): its job on the es-jobs queue (inline in the background without one: dev, tests). */
export async function enqueueEsCapture(env: Env, captureId: string, bg?: { waitUntil(p: Promise<unknown>): void }): Promise<void> {
  const msg: EsJobMessage = { kind: 'capture', capture_id: captureId };
  if (env.ES_JOBS) {
    await env.ES_JOBS.send(msg);
    return;
  }
  const run = runEsJob(env, msg).catch((err) => console.error('[es-jobs] inline capture job failed', captureId, err));
  if (bg) bg.waitUntil(run);
  else await run;
}

/** What a message is about, for the logs (never her text). */
function jobRef(msg: EsJobMessage | undefined): string {
  if (!msg) return '?';
  return msg.kind === 'capture' ? `capture ${msg.capture_id}` : `note ${msg.note_id}`;
}

export async function runEsJob(env: Env, msg: EsJobMessage): Promise<EsJobResult> {
  if (msg.kind === 'capture') return runCaptureJob(env, msg.capture_id);
  if (msg.kind !== 'note_audio') return { status: 'dropped' };
  const owner = await env.DB
    .prepare('SELECT u.app, u.es_voice FROM notes n JOIN decks d ON d.id = n.deck_id JOIN users u ON u.id = d.user_id WHERE n.id = ?')
    .bind(msg.note_id)
    .first<{ app: string | null; es_voice: string | null }>();
  // Gone, or a Chinese-app note (its clips are the tts-queue's, in Mandarin): nothing to do here.
  if (!owner || appOf(owner) !== 'es') return { status: 'dropped' };
  const tts = spanishTtsFn(owner.es_voice ?? '');
  const opts = { priority: 'batch' as const, tts, onlyMissing: !msg.force, force: !!msg.force, maxWaitMs: 20_000 };
  const word = await ensureClip(env, { kind: 'word', id: msg.note_id }, opts);
  const wordProblem = worst(word);
  if (wordProblem) return wordProblem;
  const clue = await ensureClip(env, { kind: 'clue', id: msg.note_id }, opts);
  return worst(clue) ?? { status: 'done' };
}

/** The `es-jobs` consumer: each message on its own; nothing here can throw into another queue's handler. */
export async function handleEsJobsBatch(batch: MessageBatch<EsJobMessage>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    try {
      const result = await runEsJob(env, message.body);
      if (result.status === 'retry' && (message.attempts ?? 1) < MAX_ES_JOB_ATTEMPTS) {
        message.retry({ delaySeconds: result.delaySeconds });
        continue;
      }
      if (result.status === 'failed') console.error('[es-jobs] job failed:', jobRef(message.body), result.reason);
      message.ack();
    } catch (err) {
      console.error('[es-jobs] job crashed:', jobRef(message.body), err);
      message.retry({ delaySeconds: 60 });
    }
  }
}
