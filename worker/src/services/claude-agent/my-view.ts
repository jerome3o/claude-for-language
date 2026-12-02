/**
 * The learner's OWN read-only view of his Claude chats (docs/CHAT.md "Claude threads"; MCP
 * list_my_claude_chats / get_my_claude_thread). The same trimmed shape as the tutor's view
 * (tutor-view.ts) but over EVERY chat of his — private ones included, since they are his — plus
 * owner-only fields (source, archived, the chat's own tutor choice, whether his tutor can read it).
 *
 * Read-only: unlike `GET /api/claude/threads/:id`, reading never clears the unread count, never
 * sweeps stale replies, never writes anything but the one-off copy of the older chats (the same lazy
 * backfill the apps' list runs). Only ever the caller's own rows (`c.user_id = ?`).
 *
 * Callers: routes/my-claude-threads.ts.
 */
import type { MyClaudeThread, MyClaudeThreadResponse, MyClaudeThreadsResponse } from '@shared/claude/api';
import type { ClaudeContextKind } from '@shared/claude/context';
import { parseIntent } from '@shared/claude/context';
import { tutorCanSee, type ClaudeTutorVisibility } from '@shared/claude/visibility';
import { ensureClaudeThreadsBackfilled, ensureLegacyPracticeThread } from './backfill';
import { finishedThreadMessages, getTutorVisibility, THREAD_SELECT, toTutorThread, type TutorThreadRow } from './tutor-view';

export const MY_THREAD_PAGE_MAX = 100;

export interface ListMyThreadsOptions {
  limit?: number;
  /** A previous page's `next_cursor`: older chats. */
  before?: string | null;
  /** Card chats about one note. */
  noteId?: string | null;
  contextKind?: ClaudeContextKind | null;
  /** true = archived only, false = not archived, null / undefined = both. */
  archived?: boolean | null;
}

function toMyThread(row: TutorThreadRow, visibility: ClaudeTutorVisibility): MyClaudeThread {
  const base = toTutorThread(row);
  const tutorVisible = row.tutor_visible === null || row.tutor_visible === undefined ? null : row.tutor_visible === 1;
  return {
    ...base,
    source: row.source ?? null,
    first_intent: parseIntent(row.first_intent) ?? parseIntent(row.action),
    archived: !!row.archived_at,
    tutor_visible: tutorVisible,
    tutor_can_read: tutorCanSee({ context_kind: base.context_kind, tutor_visible: tutorVisible }, visibility),
  };
}

/** The caller's own chats with Claude, newest activity first (keyset paged like the tutor's view). */
export async function listMyThreads(db: D1Database, userId: string, opts: ListMyThreadsOptions = {}): Promise<MyClaudeThreadsResponse> {
  await ensureClaudeThreadsBackfilled(db, userId).catch((err) => console.error('[my-view] backfill failed', err instanceof Error ? err.message : err));
  const visibility = await getTutorVisibility(db, userId);
  const limit = Math.max(1, Math.min(MY_THREAD_PAGE_MAX, Math.floor(opts.limit ?? 20)));
  const where = ['c.user_id = ?', 'c.deleted_at IS NULL'];
  const params: unknown[] = [userId];
  if (opts.noteId) {
    where.push("c.context_kind = 'card' AND c.context_ref = ?");
    params.push(opts.noteId);
  } else if (opts.contextKind === 'general') {
    where.push("(c.context_kind IS NULL OR c.context_kind = 'general')");
  } else if (opts.contextKind) {
    where.push('c.context_kind = ?');
    params.push(opts.contextKind);
  }
  if (opts.archived === true) where.push('c.archived_at IS NOT NULL');
  else if (opts.archived === false) where.push('c.archived_at IS NULL');
  const sortKey = 'COALESCE(c.last_message_at, c.changed_at)';
  const countWhere = [...where];
  const countParams = [...params];
  if (opts.before) {
    where.push(`${sortKey} < ?`);
    params.push(opts.before);
  }
  const [rows, total] = await db.batch<Record<string, unknown>>([
    db.prepare(`${THREAD_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${sortKey} DESC, c.rowid DESC LIMIT ?`).bind(...params, limit + 1),
    db.prepare(`SELECT COUNT(*) AS n FROM coach_conversations c WHERE ${countWhere.join(' AND ')}`).bind(...countParams),
  ]);
  const all = ((rows.results ?? []) as unknown as TutorThreadRow[]).map((r) => toMyThread(r, visibility));
  const hasMore = all.length > limit;
  const page = hasMore ? all.slice(0, limit) : all;
  return {
    threads: page,
    tutor_visibility: visibility,
    total: Number((total.results?.[0] as { n?: number } | undefined)?.n ?? page.length),
    next_cursor: hasMore ? page[page.length - 1].last_message_at : null,
  };
}

/** One of the caller's own chats, whole and read-only; null = missing, deleted or someone else's. */
export async function getMyThread(db: D1Database, userId: string, threadId: string): Promise<MyClaudeThreadResponse | null> {
  const load = () =>
    db.prepare(`${THREAD_SELECT} WHERE c.id = ? AND c.user_id = ? AND c.deleted_at IS NULL`).bind(threadId, userId).first<TutorThreadRow>();
  let row = await load();
  // An old Claude practice chat (`pc-<conversation id>`) the lazy copy hasn't reached yet: copied now.
  if (!row && threadId.startsWith('pc-') && (await ensureLegacyPracticeThread(db, userId, threadId.slice(3)))) row = await load();
  if (!row) return null;
  const visibility = await getTutorVisibility(db, userId);
  return { thread: toMyThread(row, visibility), messages: await finishedThreadMessages(db, threadId) };
}
