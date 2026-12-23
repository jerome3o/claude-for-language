/**
 * When a generated story is ready, and its pictures (docs/READERS.md "Ready when the text is saved").
 *
 * A story is `ready` as soon as its text is stored; the pictures arrive afterwards, or never. It used to wait for
 * all of them, so one failed picture left a fully written story on "generating" for good.
 */
import type { Env, ImageGenerationMessage } from '../types';
import * as db from '../db/queries';
import { generatePageImage } from './graded-reader';
import { placeNewReader } from './reader-queue';

/** A picture is tried this often in the background, then its page stays without one (a reader opening it can still ask). */
export const MAX_PICTURE_ATTEMPTS = 3;
/** What a timed-out story was marked with, whether or not its text was there. */
export const TIMED_OUT_MESSAGE = 'Generation timed out after 30 minutes';
/** Stories one cron run heals. */
const HEAL_LIMIT = 50;
/** Older than this, a healed story joins the end of "Up next" instead of jumping to the top. */
const OLD_STORY_MS = 24 * 60 * 60 * 1000;

/** SQLite's "YYYY-MM-DD HH:MM:SS" is UTC; ISO strings pass through. */
function utcMs(value: string | null | undefined): number {
  if (!value) return NaN;
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`);
}

/** Generating, or timed out: ready if its pages are stored (they are written in one batch, so all or none). */
export async function markReadyIfWritten(d1: D1Database, readerId: string): Promise<boolean> {
  const r = await d1.prepare(`
    UPDATE graded_readers SET status = 'ready', error_message = NULL
    WHERE id = ? AND (status = 'generating' OR (status = 'failed' AND error_message = ?))
      AND EXISTS (SELECT 1 FROM reader_pages p WHERE p.reader_id = graded_readers.id)
  `).bind(readerId, TIMED_OUT_MESSAGE).run();
  return (r.meta?.changes ?? 0) > 0;
}

/** Hourly: stories whose text is there but that were left "generating" (or marked timed out) become readable. */
export async function healWrittenReaders(d1: D1Database, nowMs: number): Promise<number> {
  const rows = await d1.prepare(`
    SELECT r.id, r.user_id, r.created_at, r.queue_priority FROM graded_readers r
    WHERE (r.status = 'generating' OR (r.status = 'failed' AND r.error_message = ?))
      AND EXISTS (SELECT 1 FROM reader_pages p WHERE p.reader_id = r.id)
    ORDER BY r.created_at DESC LIMIT ?
  `).bind(TIMED_OUT_MESSAGE, HEAL_LIMIT).all<{ id: string; user_id: string; created_at: string; queue_priority: number | null }>();
  let healed = 0;
  for (const row of rows.results) {
    // Placed first: a device syncing in between never sees an old story on top.
    if (row.queue_priority === null && nowMs - utcMs(row.created_at) > OLD_STORY_MS) {
      await placeNewReader(d1, row.user_id, row.id, 'bottom');
    }
    if (await markReadyIfWritten(d1, row.id)) healed++;
  }
  return healed;
}

export type PictureOutcome = { action: 'ack'; result: 'stored' | 'not_needed' | 'gave_up' } | { action: 'retry'; delaySeconds: number };

/** One queued picture. `attempt` = the delivery's number (1 = the first). Never throws. */
export async function handleReaderPicture(
  env: Pick<Env, 'DB' | 'AUDIO_BUCKET' | 'GEMINI_API_KEY'>,
  msg: ImageGenerationMessage,
  attempt: number,
  draw: typeof generatePageImage = generatePageImage,
): Promise<PictureOutcome> {
  try {
    const page = await env.DB.prepare('SELECT image_url, image_prompt FROM reader_pages WHERE id = ?')
      .bind(msg.pageId).first<{ image_url: string | null; image_prompt: string | null }>();
    // Deleted, drawn meanwhile by someone reading it, or its scene was rewritten (that edit queued its own picture).
    if (!page || page.image_url || (page.image_prompt ?? '').trim() !== msg.imagePrompt.trim()) return { action: 'ack', result: 'not_needed' };
    const key = await draw(env.GEMINI_API_KEY, msg.imagePrompt, msg.pageId, env.AUDIO_BUCKET);
    if (key) {
      await db.updateReaderPageImage(env.DB, msg.pageId, key);
      return { action: 'ack', result: 'stored' };
    }
  } catch (err) {
    console.error('[reader-pictures] attempt', attempt, 'failed for page:', msg.pageId, err);
  }
  return attempt >= MAX_PICTURE_ATTEMPTS ? { action: 'ack', result: 'gave_up' } : { action: 'retry', delaySeconds: 60 * attempt };
}

/** A story this young may still have its pictures in the queue. */
const QUEUE_WINDOW_MS = 10 * 60 * 1000;
const WAIT_MS = 15_000;
const POLL_MS = 1_500;

/**
 * Someone opened a page whose picture is probably being drawn right now: give the queue a moment, so the same
 * picture isn't drawn (and paid for) twice. Null = draw it for them.
 */
export async function waitForQueuedPicture(
  d1: D1Database,
  reader: { created_at: string },
  pageId: string,
  opts: { now?: () => number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<string | null> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const started = now();
  if (!(started - utcMs(reader.created_at) < QUEUE_WINDOW_MS)) return null;
  for (let waited = 0; waited < WAIT_MS; waited += POLL_MS) {
    await sleep(POLL_MS);
    const page = await d1.prepare('SELECT image_url FROM reader_pages WHERE id = ?').bind(pageId).first<{ image_url: string | null }>();
    if (!page) return null;
    if (page.image_url) return page.image_url;
  }
  return null;
}

/** `work`, but no longer than `ms` (it keeps running; its own errors are its own to handle). */
export async function atMost(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>((r) => { timer = setTimeout(r, ms); })]);
  clearTimeout(timer);
}
