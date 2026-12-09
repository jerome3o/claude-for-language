/**
 * 「我没说出口的话」on the es-jobs queue: one capture → Claude's Spanish version → a Spanish note through the
 * content service (createEsNote, the Spanish card standard) in her "我没说出口的话" deck → its speaking card
 * (meaning_to_hanzi) bumped (study_bumps, the "⚡ Study it today" pocket: over the daily budget, early in her
 * next session) → the capture is `ready`.
 *
 * Idempotent: Claude's answer is saved before the note is made, the note id right after, the bump is
 * idempotent by note — a re-run (retry, duplicate message) never asks twice nor makes a second note.
 * A retryable failure comes back (at most CAPTURE_MAX_ATTEMPTS runs); a declined / invalid one is `failed`
 * and the app offers 重试.
 */
import type { Env } from '../../../types';
import { appOf } from '@shared/es/app';
import { CAPTURE_BUMP_CARD_TYPES, CAPTURE_MAX_ATTEMPTS } from '@shared/es/captures';
import { ContentError, createEsNote, ES_CAPTURE_DECK } from '../../content';
import { addBumps } from '../../study-bumps';
import { trackServer } from '../../analytics/server-events';
import { captureWriter, StructuredCallError, type CaptureAnswer, type CaptureWriter } from './write';
import { countCaptureAttempt, getCaptureRow, linkCaptureNote, markCaptureFailed, markCaptureReady, saveCaptureAnswer } from './store';

export type CaptureJobResult = { status: 'done' | 'dropped' } | { status: 'retry'; delaySeconds: number } | { status: 'failed'; reason: string };

/** What the app shows on a failed capture (Chinese; the technical reason is only logged). */
export const CAPTURE_FAILED_MESSAGE = '没能生成西语说法，请点「重试」。';

export async function runCaptureJob(env: Env, captureId: string, deps: { writer?: CaptureWriter | null } = {}): Promise<CaptureJobResult> {
  const row = await getCaptureRow(env.DB, captureId);
  if (!row || row.status === 'ready') return { status: 'dropped' };
  if (row.status === 'failed') return { status: 'dropped' };
  const owner = await env.DB.prepare('SELECT id, app FROM users WHERE id = ?').bind(row.user_id).first<{ id: string; app: string | null }>();
  if (!owner || appOf(owner) !== 'es') return { status: 'dropped' };

  const attempt = await countCaptureAttempt(env.DB, captureId);
  const fail = async (reason: string): Promise<CaptureJobResult> => {
    await markCaptureFailed(env.DB, captureId, CAPTURE_FAILED_MESSAGE);
    void trackServer('es.capture_processed', { outcome: 'failed', attempts: attempt }, { env, userId: row.user_id });
    return { status: 'failed', reason };
  };

  // 1. Claude's answer (kept from an earlier run that got this far).
  let answer: CaptureAnswer;
  if (row.spanish && row.meaning && row.explanation) {
    answer = { spanish: row.spanish, meaning: row.meaning, explanation: row.explanation };
  } else {
    const writer = deps.writer !== undefined ? deps.writer : captureWriter(env);
    if (!writer) return fail('no model key on this server');
    try {
      answer = await writer(row.text);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const retryable = !(err instanceof StructuredCallError) || err.retryable;
      if (retryable && attempt < CAPTURE_MAX_ATTEMPTS) return { status: 'retry', delaySeconds: 30 * attempt };
      return fail(reason);
    }
    await saveCaptureAnswer(env.DB, captureId, answer);
  }

  // 2. The Spanish note (the content service — the one write path), once.
  let noteId = row.note_id;
  if (!noteId) {
    try {
      const { note } = await createEsNote(env, owner, null, { spanish: answer.spanish, meaning: answer.meaning, explanation: answer.explanation }, { deckKind: ES_CAPTURE_DECK });
      noteId = note.id;
      await linkCaptureNote(env.DB, captureId, noteId);
    } catch (err) {
      // The standard refused it (validated already, so rare): never retry the same answer forever.
      if (err instanceof ContentError) return fail(err.message);
      throw err;
    }
  }

  // 3. Her speaking card first in her next session (the "⚡ Study it today" pocket; planned: stored as sent).
  await addBumps(env.DB, row.user_id, {
    items: [{ id: `capture-${captureId}`.slice(0, 64), note_id: noteId, card_types: [...CAPTURE_BUMP_CARD_TYPES], planned: true }],
    source: 'other',
  });

  await markCaptureReady(env.DB, captureId, { ...answer, noteId });
  void trackServer('es.capture_processed', { outcome: 'ready', attempts: attempt }, { env, userId: row.user_id });
  return { status: 'done' };
}
