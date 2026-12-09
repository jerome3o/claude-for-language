/**
 * 「我没说出口的话」on the es-jobs queue: one capture → Claude's Spanish version → a Spanish note through the
 * content service (createEsNote, the Spanish card standard) in her "我没说出口的话" deck → its speaking card
 * (meaning_to_hanzi) bumped (study_bumps, the "⚡ Study it today" pocket: over the daily budget, early in her
 * next session) → the capture is `ready`.
 *
 * Idempotent: a run CLAIMS the row first (a duplicate message, or a re-queue while one runs, finds it taken and
 * is dropped); Claude's answer is saved before the note is made, the note id right after, and a re-run reuses a
 * note already made from the same answer in her captures deck; the bump is idempotent by note.
 * A retryable failure comes back (at most CAPTURE_MAX_ATTEMPTS runs); a declined / invalid one is `failed` and
 * the app offers 重试. A run that crashes outside the model call releases the row and comes back — the
 * CAPTURE_MAX_ATTEMPTS-th crash marks it failed, so a capture is never left pending for good.
 * Logs carry fixed reasons only — never her words, never Claude's answer.
 */
import type { Env } from '../../../types';
import { appOf } from '@shared/es/app';
import { CAPTURE_BUMP_CARD_TYPES, CAPTURE_DECK_KEY, CAPTURE_MAX_ATTEMPTS } from '@shared/es/captures';
import { ContentError, createEsNote, ES_CAPTURE_DECK } from '../../content';
import { addBumps } from '../../study-bumps';
import { trackServer } from '../../analytics/server-events';
import { captureWriter, StructuredCallError, type CaptureAnswer, type CaptureWriter } from './write';
import { claimCapture, getCaptureRow, linkCaptureNote, markCaptureFailed, markCaptureReady, releaseCapture, saveCaptureAnswer } from './store';

export type CaptureJobResult = { status: 'done' | 'dropped' } | { status: 'retry'; delaySeconds: number } | { status: 'failed'; reason: string };

/** What the app shows on a failed capture (Chinese; the reason is logged as a fixed code). */
export const CAPTURE_FAILED_MESSAGE = '没能生成西语说法，请点「重试」。';

/** Why a capture failed — fixed codes, the only thing logged. */
export type CaptureFailReason = 'no_model_key' | 'model_declined' | 'model_failed' | 'card_standard' | 'crashed';

export interface CaptureJobDeps {
  writer?: CaptureWriter | null;
  /** Test seam: runs between making the note and the bump (a crash there). */
  afterNote?: () => Promise<void>;
}

/** A note already made from this answer in her captures deck (a run that died before linking it). */
async function existingCaptureNote(db: D1Database, userId: string, spanish: string): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT n.id FROM notes n JOIN decks d ON d.id = n.deck_id
       WHERE d.user_id = ? AND d.source_key = ? AND n.hanzi = ? ORDER BY n.created_at DESC LIMIT 1`,
    )
    .bind(userId, CAPTURE_DECK_KEY, spanish)
    .first<{ id: string }>();
  return row?.id ?? null;
}

export async function runCaptureJob(env: Env, captureId: string, deps: CaptureJobDeps = {}): Promise<CaptureJobResult> {
  const row = await getCaptureRow(env.DB, captureId);
  if (!row || row.status !== 'pending') return { status: 'dropped' };
  const owner = await env.DB.prepare('SELECT id, app FROM users WHERE id = ?').bind(row.user_id).first<{ id: string; app: string | null }>();
  if (!owner || appOf(owner) !== 'es') return { status: 'dropped' };

  // Another run holds it (a duplicate message): that one finishes it.
  const attempt = await claimCapture(env.DB, captureId);
  if (attempt === null) return { status: 'dropped' };

  const fail = async (reason: CaptureFailReason): Promise<CaptureJobResult> => {
    await markCaptureFailed(env.DB, captureId, CAPTURE_FAILED_MESSAGE);
    void trackServer('es.capture_processed', { outcome: 'failed', attempts: attempt }, { env, userId: row.user_id });
    return { status: 'failed', reason };
  };

  try {
    // 1. Claude's answer (kept from an earlier run that got this far).
    let answer: CaptureAnswer;
    if (row.spanish && row.meaning && row.explanation) {
      answer = { spanish: row.spanish, meaning: row.meaning, explanation: row.explanation };
    } else {
      const writer = deps.writer !== undefined ? deps.writer : captureWriter(env);
      if (!writer) return await fail('no_model_key');
      try {
        answer = await writer(row.text);
      } catch (err) {
        const declined = err instanceof StructuredCallError && !err.retryable;
        if (!declined && attempt < CAPTURE_MAX_ATTEMPTS) {
          await releaseCapture(env.DB, captureId);
          return { status: 'retry', delaySeconds: 30 * attempt };
        }
        return await fail(declined ? 'model_declined' : 'model_failed');
      }
      await saveCaptureAnswer(env.DB, captureId, answer);
    }

    // 2. The Spanish note (the content service — the one write path), once.
    let noteId = row.note_id ?? (await existingCaptureNote(env.DB, row.user_id, answer.spanish));
    if (!noteId) {
      try {
        const { note } = await createEsNote(env, owner, null, { spanish: answer.spanish, meaning: answer.meaning, explanation: answer.explanation }, { deckKind: ES_CAPTURE_DECK });
        noteId = note.id;
      } catch (err) {
        // The standard refused it (validated already, so rare): never retry the same answer forever.
        if (err instanceof ContentError) return await fail('card_standard');
        throw err;
      }
    }
    if (noteId !== row.note_id) await linkCaptureNote(env.DB, captureId, noteId);
    if (deps.afterNote) await deps.afterNote();

    // 3. Her speaking card first in her next session (the "⚡ Study it today" pocket; planned: stored as sent).
    await addBumps(env.DB, row.user_id, {
      items: [{ id: `capture-${captureId}`.slice(0, 64), note_id: noteId, card_types: [...CAPTURE_BUMP_CARD_TYPES], planned: true }],
      source: 'other',
    });

    await markCaptureReady(env.DB, captureId, { ...answer, noteId });
    void trackServer('es.capture_processed', { outcome: 'ready', attempts: attempt }, { env, userId: row.user_id });
    return { status: 'done' };
  } catch (err) {
    // A crash outside the model call (D1, the content service, the bump): the next run takes it — the last one
    // marks it failed, so it never stays pending for good.
    console.error('[es-captures] job crashed', captureId, 'attempt', attempt, err instanceof Error ? err.name : 'error');
    if (attempt >= CAPTURE_MAX_ATTEMPTS) return fail('crashed');
    await releaseCapture(env.DB, captureId).catch(() => undefined);
    throw err;
  }
}
