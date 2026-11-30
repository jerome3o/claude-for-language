/**
 * Self-set homework (docs/HOMEWORK.md "Self-set homework"): the learner puts one of his OWN lessons,
 * readers or decks on his homework with a due date ("📌 Add to my homework" on the Mini Lessons page,
 * or Claude's `add_to_my_homework` / `create_custom_lesson { as_homework }` MCP tools), so it shows
 * on Home's card like his tutor's homework. The row itself is an ordinary assignment
 * (`relationship_id` = SELF_RELATIONSHIP_ID, shared/homework/types.ts).
 *
 * Pure; the Lab app's port (core/…/SelfHomework.kt) is parity-tested against it.
 */

import { addDays, dueLabel } from './due';
import { compactDue } from './home';

export interface SelfHomeworkDueChoice {
  key: 'today' | 'tomorrow' | 'in_3_days' | 'in_a_week';
  label: string;
  /** 'YYYY-MM-DD' */
  date: string;
}

/** The due-date picker's quick choices (Today first — the default). */
export function selfHomeworkDueChoices(today: string): SelfHomeworkDueChoice[] {
  return [
    { key: 'today', label: 'Today', date: today },
    { key: 'tomorrow', label: 'Tomorrow', date: addDays(today, 1) },
    { key: 'in_3_days', label: 'In 3 days', date: addDays(today, 3) },
    { key: 'in_a_week', label: 'In a week', date: addDays(today, 7) },
  ];
}

/** The toast once it is on his homework: "📌 Added to your homework — due today". */
export function selfHomeworkAddedToast(dueDate: string | null, today: string): string {
  const due = compactDue(dueLabel(dueDate, today));
  return due ? `📌 Added to your homework — ${due}` : '📌 Added to your homework';
}

/** The picker's heading. */
export const SELF_HOMEWORK_PICKER_TITLE = 'Add to my homework — due when?';
