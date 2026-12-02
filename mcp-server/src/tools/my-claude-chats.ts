/**
 * The signed-in user's OWN chats with Claude in the app, read-only (worker routes/my-claude-threads.ts,
 * services/claude-agent/my-view.ts; docs/CHAT.md "Claude threads"): Ask Claude on a card, the Coach's
 * check / explain / translate, free chats, practice role-plays (the old "Claude AI" practice chats
 * included), Discuss a chat message, reader pages and lesson exercises. The older Ask-Claude Q&A
 * (`note_questions`) were copied into card threads, so they are listed here too.
 *
 * Tools: list_my_claude_chats, get_my_claude_thread. Only ever the caller's own chats; nothing here
 * reads a student's (the tutor tools list_student_claude_chats / get_student_claude_thread do that,
 * limited to what the student shares) and nothing marks a chat read or writes anything.
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { guard, jsonResult } from './context.js';
import type { MyClaudeThread, MyClaudeThreadResponse, MyClaudeThreadsResponse } from '../../../shared/claude/api';
import { CLAUDE_CONTEXT_KINDS } from '../../../shared/claude/context';

function trim(text: string, chars: number): string {
  return text.length > chars ? `${text.slice(0, chars).trimEnd()}…` : text;
}

function clamp(v: number | undefined, min: number, max: number, fallback: number): number {
  if (v === undefined || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v)));
}

/** What kind of chat it is, in words (the context + how it started). Pure. */
export function chatKindLabel(t: Pick<MyClaudeThread, 'context_kind' | 'first_intent'>): string {
  switch (t.context_kind) {
    case 'card':
      return 'Ask Claude about a card';
    case 'practice':
      return 'Practice role-play';
    case 'chat_message':
      return 'Discuss a chat message';
    case 'reader':
      return 'Ask about a reader page';
    case 'exercise':
      return 'Ask about a lesson exercise';
    default:
      if (t.first_intent === 'check') return 'Coach: check my sentence';
      if (t.first_intent === 'explain') return 'Coach: explain a sentence';
      if (t.first_intent === 'translate') return 'Coach: translate';
      return 'Chat with Claude';
  }
}

/** What the chat is about: the card's word, the reader / exercise, the role-play scenario. Pure. */
export function chatAbout(t: Pick<MyClaudeThread, 'context'>): Record<string, unknown> | null {
  const ctx = t.context as Record<string, unknown> & { kind: string; label?: string; sublabel?: string };
  switch (ctx.kind) {
    case 'card':
      return { note_id: ctx.note_id ?? null, hanzi: ctx.label ?? null, deck: ctx.sublabel ?? null };
    case 'reader':
      return { reader_id: ctx.reader_id ?? null, page: ctx.page ?? null, title: ctx.label ?? null };
    case 'exercise':
      return { lesson_id: ctx.lesson_id ?? null, exercise_key: ctx.exercise_key ?? null, exercise_type: ctx.exercise_type ?? null, title: ctx.label ?? null };
    case 'practice':
      return { scenario: ctx.scenario ?? ctx.label ?? null, ...(ctx.ai_role ? { claude_plays: ctx.ai_role } : {}), ...(ctx.user_role ? { you_play: ctx.user_role } : {}) };
    case 'chat_message':
      return ctx.label ? { message: ctx.label } : null;
    default:
      return ctx.label ? { label: ctx.label } : null;
  }
}

/** One row of list_my_claude_chats. Pure. */
export function compactMyThread(t: MyClaudeThread, previewChars: number) {
  const about = chatAbout(t);
  return {
    thread_id: t.id,
    title: t.title,
    kind: chatKindLabel(t),
    context_kind: t.context_kind,
    ...(t.first_intent ? { started_with: t.first_intent } : {}),
    badge: t.badge ? `${t.badge.icon} ${t.badge.text}` : null,
    ...(about ? { about } : {}),
    source: t.source,
    started_at: t.created_at,
    last_message_at: t.last_message_at,
    message_count: t.message_count,
    preview: t.preview ? trim(t.preview, previewChars) : null,
    ...(t.archived ? { archived: true } : {}),
    tutor_can_read: t.tutor_can_read,
  };
}

/** get_my_claude_thread: the whole chat in order. Pure. */
export function compactMyThreadFull(r: MyClaudeThreadResponse, chars: number) {
  return {
    ...compactMyThread(r.thread, 200),
    messages: r.messages.map((m) => ({
      from: m.role === 'user' ? 'me' : 'claude',
      at: m.created_at,
      ...(m.content_type === 'analysis' ? { kind: 'analysis' } : {}),
      text: trim(m.content, chars),
      ...(m.translation ? { translation: trim(m.translation, chars) } : {}),
    })),
  };
}

export function tutorVisibilityLine(v: MyClaudeThreadsResponse['tutor_visibility']): string {
  switch (v) {
    case 'all':
      return 'Your tutor can read all your Claude chats except ones you hid one by one (`tutor_can_read` per chat).';
    case 'none':
      return 'Your tutor reads none of your Claude chats except ones you shared one by one (`tutor_can_read` per chat).';
    default:
      return 'Your tutor can read the questions you ask Claude on a study card (the default) and chats you shared one by one (`tutor_can_read` per chat); the rest are private to you.';
  }
}

const KIND = z
  .enum(CLAUDE_CONTEXT_KINDS as unknown as [string, ...string[]])
  .optional()
  .describe(
    'Only one kind: card (Ask Claude on a study card, incl. the older Q&A), general (free chats and the Coach — check / explain / translate), practice (role-plays, incl. the old "Claude AI" practice chats), chat_message (Discuss a chat message), reader (a reader page), exercise (a lesson exercise).',
  );

export function registerMyClaudeChatTools(ctx: ToolContext): void {
  const { server, api } = ctx;

  server.tool(
    'list_my_claude_chats',
    `The signed-in user's OWN chats with Claude in the app, newest activity first — every kind: Ask Claude on a study card (the older Ask-Claude Q&A are included, copied into card chats), the Sentence Coach's check / explain / translate, free chats with Claude, practice role-plays (the old "Claude AI" practice chats too — get_conversation_messages no longer reads those), Discuss a chat message, reader pages and lesson exercises. Each: \`thread_id\`, \`title\`, \`kind\` in words + \`context_kind\` (+ \`started_with\` check / explain / translate / ask), \`badge\`, \`about\` (the card's note_id + hanzi + deck, the reader / exercise, the role-play scenario), \`last_message_at\`, \`message_count\`, a short \`preview\` of the last message, \`archived\`, and \`tutor_can_read\` (whether their tutor can read it). Read one whole chat with get_my_claude_thread. Paging: pass \`next_cursor\` back as \`before\`. Read-only and private: only the caller's own chats, nothing is marked read; a tutor reading a STUDENT's chats uses list_student_claude_chats instead (only what the student shares).`,
    {
      limit: z.number().int().min(1).max(100).optional().describe('Max chats (default 20).'),
      before: z.string().optional().describe('`next_cursor` from the previous page: older chats.'),
      kind: KIND,
      note_id: z.string().optional().describe('Only the card chats about this note.'),
      archived: z.enum(['include', 'only', 'exclude']).optional().describe('Archived chats: include (default), only, exclude.'),
      preview_chars: z.number().int().min(20).max(1000).optional().describe('Trim each preview to this many characters (default 160).'),
    },
    async ({ limit, before, kind, note_id, archived, preview_chars }) =>
      guard(async () => {
        const r = await api.get<MyClaudeThreadsResponse>('/api/me/claude-threads', {
          limit: String(clamp(limit, 1, 100, 20)),
          ...(before ? { before } : {}),
          ...(kind ? { kind } : {}),
          ...(note_id ? { note_id } : {}),
          ...(archived === 'only' ? { archived: '1' } : archived === 'exclude' ? { archived: '0' } : {}),
        });
        const chars = clamp(preview_chars, 20, 1000, 160);
        return jsonResult({
          total: r.total,
          tutor_visibility: r.tutor_visibility,
          tutor_visibility_note: tutorVisibilityLine(r.tutor_visibility),
          next_cursor: r.next_cursor,
          chats: r.threads.map((t) => compactMyThread(t, chars)),
        });
      }),
  );

  server.tool(
    'get_my_claude_thread',
    `One of the signed-in user's OWN chats with Claude, whole and in order, read-only (\`thread_id\` from list_my_claude_chats; an old "Claude AI" practice chat is \`pc-<conversation id>\`). The chat's header (kind, about, tutor_can_read…) and each message: \`from\` "me" | "claude", \`at\`, the text, Claude's stored \`translation\` when there is one; a Coach check / explanation / translation is \`kind: analysis\` (JSON as the app stores it). Replies still being written or failed are left out. Never marks the chat read. Only the caller's own chats ("not found" otherwise); a tutor reading a student's chat uses get_student_claude_thread.`,
    {
      thread_id: z.string().min(1).describe("The chat's `thread_id` from list_my_claude_chats."),
      max_chars: z.number().int().min(50).max(20000).optional().describe('Trim each message to this many characters (default 4000).'),
    },
    async ({ thread_id, max_chars }) =>
      guard(async () => {
        const r = await api.get<MyClaudeThreadResponse>(`/api/me/claude-threads/${encodeURIComponent(thread_id)}`);
        return jsonResult(compactMyThreadFull(r, clamp(max_chars, 50, 20000, 4000)));
      }),
  );
}
