/**
 * The student Home's compact homework card: ONE slim row per active item — title, a progress
 * figure ("5 / 12") and a due label — instead of the old big "From <tutor>" card with buttons.
 * Pure, so the web (components/home/HomeworkHomeCard.tsx) and the Lab app (core
 * `HomeHomework.kt`, parity-tested through android-lab/parity/fixtures/homework.ts) show the
 * same rows, in the same order, and open the same screen on a tap.
 *
 * Rows:
 *  1. one-off / both assignments still to do (the pass): overdue first, then by due date —
 *     `sortHomeworkItems().todo`. A tap opens the pass `/homework/:id` (deck: the word pass;
 *     lesson / reader: the regular player inside the pass, which records the `done` event).
 *  2. mini lesson REVISIONS due today (shared/study/lessonRevision.ts — any lesson: the tutor's,
 *     his own, a podcast companion) → the revision run `/lessons/:id/play?from=home&mode=revision`.
 *     With "Revision a day" on (`pool`, the default since Dec 2026) they are ONE "🔁 Today's revision" row
 *     instead — the pooled, time-boxed run `/revision` (shared/study/revisionPool.ts) — kept on the card.
 *  3. NEW mini lessons a TUTOR sent for long-term review with no open assignment row — the
 *     lesson entries of `longTerm` (an active fsrs-mode assignment, or the legacy "From <tutor>"
 *     pick of a lesson sent before assignments existed) → `/lessons/:id/play?from=home`. Oldest
 *     first; locked ones wait.
 *  NOT rows (Jerome, Oct 2026: "+23 more" counted things that aren't to-do): a lesson whose
 *  assignments were all CANCELLED (the tutor took it back; it is in no `todo` / `longTerm` list),
 *  and his own / agent-made / companion lessons never started — those stay on the Mini Lessons
 *  page (/lessons), which lists every lesson. A revision due (row 2) is a row whoever made it.
 *  He can put one of those on the card himself: "📌 Add to my homework" (docs/HOMEWORK.md "Self-set
 *  homework") makes it an assignment of his own — row 1, with a due date and "Set by you".
 *  Mini lessons are no longer mixed into the study session (Oct 2026): Home's card, /homework and
 *  the Mini Lessons page are where they are done. Anything covered by an earlier row is left out.
 *
 * `more` counts the rows past the limit; "+N more" opens /homework, which lists the same rows:
 * the assignments (To do) and the lesson rows (`homeHomeworkRows(...).filter(isLessonRow)`).
 *
 * Every row says how big it is (`size`, shared/homework/size.ts): "18 exercises · ~12 min",
 * "5 questions · ~4 min", "12 words", "6 pages".
 *
 * A long-term (fsrs-only) DECK is not a homework row any more (docs/HOMEWORK.md §11): it is a deck
 * in the student's queue — Home's "Next up" line and the Decks tab — not an item with an end.
 */

import type { DueLabel, DueTone } from './due';
import type { HomeworkItemView } from './items';
import { isSelfAssignment, type HomeworkAssignment } from './types';
import type { RetryBar } from './retry-bar';
import { deckSizeLabel } from './size';

/**
 * Today's revision (shared/study/revisionPool.ts): when "Revision a day" is on, the revisions due are
 * ONE row — "🔁 Today's revision · 3 lessons · ~20 min · 4 more waiting" — instead of a row each. Built
 * by the caller from `todaysRevision`; null = nothing to show.
 */
export interface RevisionPoolSummary {
  /** Lessons in today's box still to do (or in the pool run in progress). */
  lessons: number;
  /** Their estimated seconds. */
  seconds: number;
  /** Revisions due outside today's box ("4 more waiting"). */
  waiting: number;
  /** A pool run half-done on this device: continue it. */
  in_progress: boolean;
  /** That run's retry bar (null = not started). */
  bar: RetryBar | null;
}

/** The pool row's key (never a lesson row, never a menu). */
export const REVISION_POOL_ROW_KEY = 'pool:today';

/** "~20 min" (the same rounding as shared/study/revisionPool.ts poolMinutesLabel). */
function poolMinutes(seconds: number): string {
  return `~${Math.max(1, Math.floor(seconds / 60 + 0.5))} min`;
}

/**
 * The "🔁 Today's revision" row: the box still to do (or a pool run in progress) → the run; the box done
 * with revisions waiting → "✓ done today · 4 more waiting" → another round; nothing at all → null.
 */
export function revisionPoolRow(pool: RevisionPoolSummary | null | undefined): HomeHomeworkRow | null {
  if (!pool) return null;
  const waiting = pool.waiting > 0 ? `${pool.waiting} more waiting` : '';
  const base = {
    key: REVISION_POOL_ROW_KEY, kind: 'revision_pool', icon: ICON.revision, title: "Today's revision",
    assignment_id: null, lesson_id: null, tone: 'none' as DueTone, tutor_name: null, self: false,
  };
  if (pool.lessons > 0 || pool.in_progress) {
    return {
      ...base,
      progress: pool.lessons > 0 ? `${pool.lessons} ${pool.lessons === 1 ? 'lesson' : 'lessons'}` : '',
      size: pool.seconds > 0 ? poolMinutes(pool.seconds) : '',
      bar: startedBar(pool.bar),
      due: waiting,
      route: '/revision',
    };
  }
  if (pool.waiting > 0) {
    return { ...base, progress: '✓ done today', size: '', bar: null, due: waiting, route: '/revision?round=more' };
  }
  return null;
}

/** Long-term homework: an fsrs-mode assignment, or a deck / lesson a tutor sent before assignments existed. */
export interface LongTermHomework {
  kind: 'deck' | 'lesson';
  /** The student's copy (deck id / custom_lessons id). */
  target_id: string;
  title: string;
  tutor_name: string | null;
  /** ISO — when it was sent (newest first). */
  sent_at: string;
  /** Deck: words with at least one card out of NEW / all words. Null when unknown (not synced). */
  met: number | null;
  total: number | null;
  /** The fsrs-mode assignment behind it ("Skip this homework" skips it); null / absent for a legacy pick. */
  assignment_id?: string | null;
}

export interface HomeHomeworkRow {
  /** Stable key: the assignment id, or "<kind>:<target_id>". */
  key: string;
  kind: string;
  icon: string;
  title: string;
  /** "5 / 12" (words), "lesson", "reader", "Revision 2", "new", "" when unknown. */
  progress: string;
  /** How big it is: "18 exercises · ~12 min", "5 questions · ~4 min", "12 words", "6 pages"; "" when unknown. */
  size: string;
  /**
   * The row's progress bar — the homework pass's retry bar (blue answered, ORANGE still owed at
   * the right end, shared/homework/retry-bar.ts): a deck pass from its events, a lesson / revision
   * from its run in progress on this device (`runBars`). Null = not started (Jerome: "If I haven't
   * started it, there should be no bar") or nothing to show (readers, links).
   */
  bar: RetryBar | null;
  /** The assignment behind the row (an assignment row, or a tutor's long-term lesson); null otherwise. */
  assignment_id: string | null;
  /** The mini lesson the row plays (a lesson assignment's copy, a revision, a new lesson); null otherwise. */
  lesson_id: string | null;
  /** "overdue" · "due today" · "due tomorrow" · "due in 3 days" · "daily review" · "next session". */
  due: string;
  tone: DueTone;
  /** Where a tap goes — a web path; the Lab app opens web paths natively (LabNav). */
  route: string;
  tutor_name: string | null;
  /** Homework he set himself ("📌 Add to my homework", docs/HOMEWORK.md "Self-set homework"): shown with "Set by you", no tutor. */
  self: boolean;
}

export interface HomeHomework {
  rows: HomeHomeworkRow[];
  /** Rows beyond the limit ("+2 more" → /homework). */
  more: number;
  /** "From 明慧老师" when every row (and the unread message) is from one tutor, else "Homework". */
  heading: string;
}

/** A mini lesson as Home's card sees it (its state from shared/study/lessonRevision.ts). */
export interface HomeLesson {
  id: string;
  title: string;
  created_at: string;
  status: 'new' | 'revision' | 'done';
  /** Waiting on its unlock condition (shared/lesson/unlock.ts): never on Home. */
  locked: boolean;
  /** A revision due by today's cutoff (`isRevisionDue`). */
  revision_due: boolean;
  /** The revision's number (1, 2…); 0 when not a revision. */
  revision: number;
  /** When the revision is due (ms) — the order of revision rows. */
  due_ms: number | null;
  /** "18 exercises · ~12 min" for a new lesson, "5 questions · ~4 min" for its revision. */
  size: string;
  tutor_name: string | null;
}

export const HOME_HOMEWORK_LIMIT = 4;

const ICON: Record<string, string> = { deck: '📚', lesson: '🎓', reader: '📖', link: '🔗', revision: '🔁' };

/** Where a tap on a mini lesson row goes: the run (its revision when one is due). */
export function lessonPlayRoute(lessonId: string, revision: boolean, from = 'home'): string {
  return `/lessons/${lessonId}/play?from=${from}${revision ? '&mode=revision' : ''}`;
}
const KIND_WORD: Record<string, string> = { lesson: 'lesson', reader: 'reader', link: 'link' };

/** The compact due label: "due in 1 day" reads as "due tomorrow" on Home. */
export function compactDue(due: DueLabel): string {
  if (due.days === 1) return 'due tomorrow';
  return due.text;
}

/** "5 / 12" words, or the kind's word for a lesson / reader. */
function oneOffProgress(item: HomeworkItemView): string {
  const a = item.assignment;
  if (a.kind !== 'deck') return KIND_WORD[a.kind] ?? a.kind;
  const { done, total } = item.progress;
  return `${done} / ${total}`;
}

/** A bar only once something was answered — never an empty track for a row not started. */
export function startedBar(bar: RetryBar | null | undefined): RetryBar | null {
  return bar && bar.answered > 0 ? bar : null;
}

/** The route a tap on an assignment row opens: always the pass (it hosts the lesson / reader player). */
export function assignmentRoute(a: Pick<HomeworkAssignment, 'id'>): string {
  return `/homework/${a.id}`;
}

export function longTermRoute(item: Pick<LongTermHomework, 'kind' | 'target_id'>): string {
  return item.kind === 'deck' ? `/decks/${item.target_id}` : '/lessons';
}

/** A long-term deck is still "active" on Home while some of its words have never been studied. */
export function longTermActive(item: LongTermHomework): boolean {
  if (item.kind !== 'deck') return true;
  if (item.met === null || item.total === null) return true;
  return item.total > 0 && item.met < item.total;
}

/**
 * Words met in a deck: notes with at least one card out of NEW (queue != 0), over all notes.
 * `cards` = the deck's cards, `noteIds` = the deck's notes.
 */
export function wordsMet(cards: ReadonlyArray<{ note_id: string; queue: number }>, noteIds: readonly string[]): { met: number; total: number } {
  const wanted = new Set(noteIds);
  const met = new Set<string>();
  for (const c of cards) if (c.queue !== 0 && wanted.has(c.note_id)) met.add(c.note_id);
  return { met: met.size, total: wanted.size };
}

/** A mini lesson row (revision due / new tutor-sent lesson), not an assignment row — /homework's "Mini lessons" section. */
export function isLessonRow(row: Pick<HomeHomeworkRow, 'key'>): boolean {
  return row.key.startsWith('revision:') || row.key.startsWith('lesson:');
}

/** Every row of the card, in order, before the limit (what "+N more" counts; /homework lists them). */
export function homeHomeworkRows(
  todo: readonly HomeworkItemView[],
  longTerm: readonly LongTermHomework[],
  opts: {
    /** Size labels of lessons / readers by target id (a deck part's size is its word count). */
    sizes?: Readonly<Record<string, string>>;
    /** Every mini lesson on the device (revisions due + new ones). */
    lessons?: readonly HomeLesson[];
    /** The retry bar of each lesson with a run in progress on this device, by lesson id (`savedRunBar`). */
    runBars?: Readonly<Record<string, RetryBar | null>>;
    /**
     * "Revision a day" on: the revisions due are ONE "Today's revision" row after the assignment rows
     * (null = no row today) instead of a row each. Absent = a row per revision (Off; /homework's list).
     */
    pool?: RevisionPoolSummary | null;
  } = {}
): HomeHomeworkRow[] {
  const sizes = opts.sizes ?? {};
  const pooled = opts.pool !== undefined;
  const runBars = opts.runBars ?? {};
  const rows: HomeHomeworkRow[] = [];
  const covered = new Set<string>();

  for (const item of todo) {
    if (item.done || item.skipped) continue;
    const a = item.assignment;
    covered.add(a.target_id);
    const progress = oneOffProgress(item);
    const bar = a.kind === 'deck' ? startedBar(item.bar) : a.kind === 'lesson' ? startedBar(runBars[a.target_id]) : null;
    rows.push({
      key: a.id,
      kind: a.kind,
      icon: ICON[a.kind] ?? '📝',
      title: a.title,
      progress,
      size: a.kind === 'deck' ? deckSizeLabel(item.progress.total) : sizes[a.target_id] ?? '',
      bar,
      assignment_id: a.id,
      lesson_id: a.kind === 'lesson' ? a.target_id : null,
      due: compactDue(item.due),
      tone: item.due.tone,
      route: assignmentRoute(a),
      tutor_name: a.tutor_name ?? null,
      self: isSelfAssignment(a),
    });
  }

  // Lessons a tutor sent for long-term review (the only NEW lessons that are rows).
  const tutorOf = new Map<string, string | null>();
  const assignmentOf = new Map<string, string>();
  for (const l of longTerm) {
    if (l.kind !== 'lesson') continue;
    tutorOf.set(l.target_id, l.tutor_name);
    if (l.assignment_id && !assignmentOf.has(l.target_id)) assignmentOf.set(l.target_id, l.assignment_id);
  }
  const lessons = (opts.lessons ?? []).filter((l) => !l.locked && !covered.has(l.id));
  const byCreated = (a: HomeLesson, b: HomeLesson) =>
    a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  // Today's revision: one row after the tutor's due-dated homework.
  const poolRow = pooled ? revisionPoolRow(opts.pool) : null;
  if (poolRow) rows.push(poolRow);
  const revisions = pooled ? [] : lessons
    .filter((l) => l.status === 'revision' && l.revision_due)
    .sort((a, b) => (a.due_ms ?? 0) - (b.due_ms ?? 0) || byCreated(a, b));
  for (const l of revisions) {
    covered.add(l.id);
    rows.push({
      key: `revision:${l.id}`,
      kind: 'revision',
      icon: ICON.revision,
      title: l.title,
      progress: l.revision > 0 ? `Revision ${l.revision}` : 'Revision',
      size: l.size,
      bar: startedBar(runBars[l.id]),
      assignment_id: null,
      lesson_id: l.id,
      due: 'due today',
      tone: 'today',
      route: lessonPlayRoute(l.id, true),
      tutor_name: l.tutor_name ?? tutorOf.get(l.id) ?? null,
      self: false,
    });
  }
  const tutorNew = lessons.filter((x) => x.status === 'new' && !covered.has(x.id) && tutorOf.has(x.id)).sort(byCreated);
  for (const l of tutorNew) {
    covered.add(l.id);
    rows.push({
      key: `lesson:${l.id}`,
      kind: 'lesson',
      icon: ICON.lesson,
      title: l.title,
      progress: 'new',
      size: l.size,
      bar: startedBar(runBars[l.id]),
      assignment_id: assignmentOf.get(l.id) ?? null,
      lesson_id: l.id,
      due: '',
      tone: 'none',
      route: lessonPlayRoute(l.id, false),
      tutor_name: l.tutor_name ?? tutorOf.get(l.id) ?? null,
      self: false,
    });
  }
  return rows;
}

export function homeHomework(
  todo: readonly HomeworkItemView[],
  longTerm: readonly LongTermHomework[],
  opts: {
    limit?: number;
    unreadFrom?: string | null;
    /** Size labels of lessons / readers by target id (a deck part's size is its word count). */
    sizes?: Readonly<Record<string, string>>;
    /** Every mini lesson on the device (revisions due + new ones). */
    lessons?: readonly HomeLesson[];
    /** The retry bar of each lesson with a run in progress on this device, by lesson id. */
    runBars?: Readonly<Record<string, RetryBar | null>>;
    /** "Revision a day" on: one "Today's revision" row (see homeHomeworkRows). */
    pool?: RevisionPoolSummary | null;
  } = {}
): HomeHomework {
  const limit = opts.limit ?? HOME_HOMEWORK_LIMIT;
  const rows = homeHomeworkRows(todo, longTerm, opts);
  let shown = rows.slice(0, limit);
  // Today's revision is always on the card: past the limit, it takes the last place shown.
  const poolAt = rows.findIndex((r) => r.key === REVISION_POOL_ROW_KEY);
  if (poolAt >= limit && limit > 0) shown = [...rows.slice(0, limit - 1), rows[poolAt]];
  const names = new Set<string>();
  let anyOwn = false;
  for (const r of rows) {
    if (r.tutor_name) names.add(r.tutor_name);
    else anyOwn = true;
  }
  if (opts.unreadFrom) names.add(opts.unreadFrom);
  return {
    rows: shown,
    more: rows.length - shown.length,
    heading: names.size === 1 && !anyOwn ? `From ${[...names][0]}` : names.size === 0 && rows.length > 0 ? 'To do' : 'Homework',
  };
}
