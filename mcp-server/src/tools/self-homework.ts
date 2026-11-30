/**
 * Self-set homework (docs/HOMEWORK.md "Self-set homework"): put the signed-in user's OWN mini
 * lessons, readers or decks on their homework with a due date, so they show on Home's homework card
 * like a tutor's homework (a lesson they made with Claude otherwise only sits on the Mini Lessons
 * page). Calls POST /api/me/homework as the user.
 *
 * Tool: add_to_my_homework. `create_custom_lesson { as_homework: true }` (index.ts) uses the same
 * `addToMyHomework`. These write only the user's OWN account and send nothing to anyone — they are
 * NOT send tools ("Create, then send") and need no confirm.
 */
import { z } from 'zod';
import type { ApiClient } from '../api.js';
import { ApiError } from '../api.js';
import type { ToolContext } from './context.js';
import { errorResult, guard, jsonResult } from './context.js';

export interface SelfHomeworkAssignment {
  id: string;
  kind: string;
  target_id: string;
  title: string;
  mode: string;
  due_date: string | null;
}

export interface SelfHomeworkResponse {
  assignments: SelfHomeworkAssignment[];
  skipped: Array<{ kind: string; target_id: string; assignment_id: string; reason: string }>;
  errors: Array<{ kind: string; target_id: string; error: string }>;
  today?: string;
}

export type SelfHomeworkMode = 'one_off' | 'fsrs' | 'both';

export interface SelfHomeworkItem {
  kind: 'lesson' | 'reader' | 'deck';
  target_id: string;
}

const DUE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .describe("Due date 'YYYY-MM-DD' in the user's calendar. Default: today (the user's own time zone).");
const MODE = z
  .enum(['one_off', 'fsrs', 'both'])
  .optional()
  .describe('one_off (default): do it once by the due date — what "homework" means. fsrs / both: also (or only) long-term review; rarely wanted for one\'s own content.');

/** POST /api/me/homework for these items; throws ApiError like the client. */
export async function addToMyHomework(api: Pick<ApiClient, 'post'>, items: SelfHomeworkItem[], opts: { due_date?: string; mode?: SelfHomeworkMode } = {}): Promise<SelfHomeworkResponse> {
  return api.post<SelfHomeworkResponse>('/api/me/homework', {
    items: items.map((it) => ({ ...it, mode: opts.mode ?? 'one_off', ...(opts.due_date ? { due_date: opts.due_date } : {}) })),
  });
}

/** One line for a chat: what is on the homework now, what already was, what failed. Pure. */
export function selfHomeworkSummary(r: SelfHomeworkResponse): string {
  const parts: string[] = [];
  if (r.assignments.length) {
    const titles = [...new Set(r.assignments.map((a) => `"${a.title.replace(/ · day \d+ of \d+$/, '')}"`))];
    const due = r.assignments[0]?.due_date;
    parts.push(`Added to the user's homework: ${titles.join(', ')}${due ? ` (due ${due})` : ''}. It shows on their Home screen's homework card, marked "Set by you"; nothing was sent to anyone.`);
  }
  if (r.skipped.length) parts.push(`Already on their homework: ${r.skipped.length} item${r.skipped.length === 1 ? '' : 's'}.`);
  if (r.errors.length) parts.push(`Not added: ${r.errors.map((e) => `${e.kind} ${e.target_id} — ${e.error}`).join('; ')}.`);
  return parts.join(' ') || 'Nothing was added.';
}

export function registerSelfHomeworkTools(ctx: ToolContext): void {
  const { server, api } = ctx;

  server.tool(
    'add_to_my_homework',
    "Put the signed-in user's OWN mini lessons, readers or decks on THEIR OWN homework, with a due date (default today), so they show on the Home screen's homework card next to any tutor's homework, marked \"Set by you\". Use it when the user asks to do something as homework / by a date, or right after making them a lesson they want to see on Home (create_custom_lesson can do it in one step with as_homework: true). Ids come from list_custom_lessons, list_readers, list_decks. This only changes the user's own account and sends nothing to anyone — it is NOT a send tool and needs no confirm. Adding something already on their homework is skipped. A tutor never uses this for a student (assign_homework does that).",
    {
      lesson_ids: z.array(z.string()).max(20).optional().describe('Their own custom mini lesson ids (list_custom_lessons).'),
      reader_ids: z.array(z.string()).max(20).optional().describe('Their own graded reader ids (list_readers).'),
      deck_ids: z.array(z.string()).max(20).optional().describe('Their own deck ids (list_decks): a one-off pass over every word.'),
      due_date: DUE,
      mode: MODE,
    },
    async ({ lesson_ids, reader_ids, deck_ids, due_date, mode }) => guard(async () => {
      const items: SelfHomeworkItem[] = [
        ...(lesson_ids ?? []).map((id) => ({ kind: 'lesson' as const, target_id: id })),
        ...(reader_ids ?? []).map((id) => ({ kind: 'reader' as const, target_id: id })),
        ...(deck_ids ?? []).map((id) => ({ kind: 'deck' as const, target_id: id })),
      ];
      if (items.length === 0) return errorResult('Give lesson_ids, reader_ids or deck_ids');
      if (items.length > 20) return errorResult('At most 20 items at once');
      try {
        const r = await addToMyHomework(api, items, { due_date, mode });
        return jsonResult({
          message: selfHomeworkSummary(r),
          sent: false,
          added: r.assignments.map((a) => ({ assignment_id: a.id, kind: a.kind, id: a.target_id, title: a.title, due_date: a.due_date, mode: a.mode })),
          already: r.skipped,
          errors: r.errors,
        });
      } catch (err) {
        if (err instanceof ApiError) return errorResult(`Not added: ${err.message}`);
        throw err;
      }
    }),
  );
}
