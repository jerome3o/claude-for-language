/**
 * How much each exercise of a homework lesson matters (docs/HOMEWORK.md "What matters first").
 *
 * Jerome (Jan 2027), with ~600 exercises in the 📚 stack and a trip coming: "let's prioritize them so that my
 * queue is actually serving me [what's] relatively important". The learner (or their Claude) gives levels to the
 * open homework lessons; the stack serves high → medium → low and leaves the set-aside ones out until they are
 * brought back. Stored on the assignment (`assignments.exercise_priorities`), so both apps get it with the
 * homework sync. Nothing is deleted, and a lesson with set-aside exercises isn't finished without them.
 *
 * Keys, the most exact wins: "s1e2" one exercise · "s1" a whole section · "all" the lesson.
 * Pure; Lab port core/…/HomeworkPriorities.kt, parity-tested through the stack's fixture.
 */
export const PRIORITY_LEVELS = ['high', 'medium', 'low', 'later'] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];
export type ExercisePriorities = Record<string, PriorityLevel>;

/** At most this many keys on one lesson (a sanity cap on what the server stores). */
export const PRIORITIES_MAX_KEYS = 300;
const KEY_RE = /^(all|s\d{1,3}(e\d{1,3})?)$/;

export const isPriorityLevel = (v: unknown): v is PriorityLevel => (PRIORITY_LEVELS as readonly unknown[]).includes(v);

/** The level of one exercise; null when nothing covers it. */
export function priorityOf(p: ExercisePriorities | null | undefined, section: number, index: number): PriorityLevel | null {
  const v = p?.[`s${section}e${index}`] ?? p?.[`s${section}`] ?? p?.all;
  return isPriorityLevel(v) ? v : null;
}

/** Its place in the stack: high 0, medium (and no level) 1, low 2, set aside 3. */
export function priorityRank(level: PriorityLevel | null | undefined): number {
  return level === 'high' ? 0 : level === 'low' ? 2 : level === 'later' ? 3 : 1;
}

/** What is wrong with a set of levels someone wants stored; null = fine. */
export function prioritiesProblem(p: unknown): string | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'priorities must be an object of key → level';
  const entries = Object.entries(p);
  if (entries.length > PRIORITIES_MAX_KEYS) return `At most ${PRIORITIES_MAX_KEYS} keys on one lesson`;
  for (const [k, v] of entries) {
    if (!KEY_RE.test(k)) return `"${k}" is not a key: use "all", "s1" (a section) or "s1e2" (an exercise), counted from 0`;
    if (!isPriorityLevel(v)) return `"${k}": a level is one of ${PRIORITY_LEVELS.join(', ')}`;
  }
  return null;
}

/** The levels with everything set aside put back at the end ("low"); null when nothing was set aside. */
export function broughtBack(p: ExercisePriorities | null | undefined): ExercisePriorities | null {
  if (!p || !Object.values(p).includes('later')) return null;
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === 'later' ? 'low' : v]));
}
