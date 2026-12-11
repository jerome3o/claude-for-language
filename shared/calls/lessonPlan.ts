/**
 * 📋 This lesson: a small checklist of things to do in every lesson (docs/VIDEO_CALLS.md "📋 This lesson").
 *
 * Jerome: "a little list of things to do each lesson … the number practice, play one of the direction
 * games, and then … the booking a dinner one … a little goal thing that popped up in the lesson and
 * dings when you do it."
 *
 * The list is DATA (`LESSON_PLAN_DEFAULT`): each item names the in-call activity that does it. The
 * CallRoom keeps the call's plan in its storage (`lessonPlan`, `welcome.lesson_plan`), ticks an item by
 * itself when that activity is finished in this call (`lessonPlanAfterActivity`: a round played to its
 * end — a booking confirmed, a place found, a numbers round scored), and either person may tick / untick
 * by hand (`reduceLessonPlan`). On leave / end it goes to `calls.lesson_plan_json`, so the lesson review
 * and the notes agent can say "This lesson: 2/3 done". Pure; the Lab app's `CallLessonPlan.kt` is a port,
 * parity-tested (`android-lab/parity/fixtures/calls-lesson-plan.ts`).
 */

/** What tapping an item does: start that activity for both, or open the 🧭 Directions picker (any city). */
export type LessonPlanStart = { kind: 'activity'; activity_id: string } | { kind: 'directions' };

export interface LessonPlanItemDef {
  /** Stable id — also the analytics `item` (an enum): numbers | directions | booking | errand | haggle | bill. */
  id: string;
  emoji: string;
  title: string;
  title_zh: string;
  /** A short hint ("2 minutes"). */
  note: string;
  /** Activity ids that do this item (exact)… */
  activity_ids: string[];
  /** …or any activity id starting with this ("directions:" = any city). */
  activity_prefix?: string;
  start: LessonPlanStart;
  /** An extra ("If there’s time"): listed below the rest and ticks itself the same, but not counted in done / total. */
  optional?: boolean;
}

export interface LessonPlanDone {
  at: number;
  how: 'auto' | 'manual';
  /** Who ticked it by hand / whose action finished the activity (a display name). */
  by_name?: string;
  /** The activity that did it (auto). */
  activity_id?: string;
}

export interface LessonPlanItem extends LessonPlanItemDef {
  done: LessonPlanDone | null;
}

export interface LessonPlan {
  items: LessonPlanItem[];
  /** Counts every change (a client ignores an older plan than the one it has). */
  v: number;
}

export type LessonPlanAction = { kind: 'tick'; id: string } | { kind: 'untick'; id: string };

/** The activity id the 🔢 Numbers item starts (the numbers game; "coming soon" until the room has it). */
export const LESSON_PLAN_NUMBERS_ID = 'numbers';

/** Every lesson's list. Change it here (the room makes each new call's plan from it). */
export const LESSON_PLAN_DEFAULT: LessonPlanItemDef[] = [
  {
    id: 'numbers',
    emoji: '🔢',
    title: 'Numbers',
    title_zh: '数字',
    note: '2 minutes',
    activity_ids: [LESSON_PLAN_NUMBERS_ID],
    activity_prefix: `${LESSON_PLAN_NUMBERS_ID}:`,
    start: { kind: 'activity', activity_id: LESSON_PLAN_NUMBERS_ID },
  },
  {
    id: 'directions',
    emoji: '🧭',
    title: 'A directions game',
    title_zh: '问路',
    note: 'any city',
    activity_ids: [],
    activity_prefix: 'directions:',
    start: { kind: 'directions' },
  },
  {
    id: 'booking',
    emoji: '📞',
    title: 'Book a table by phone',
    title_zh: '打电话订位',
    note: 'the restaurant',
    activity_ids: ['booking-restaurant'],
    start: { kind: 'activity', activity_id: 'booking-restaurant' },
  },
  {
    // Dec 2026: "other games: calling a Didi, checking into and checking out of hotels" — either one does it.
    id: 'errand',
    emoji: '🚕',
    title: 'A real-life errand',
    title_zh: '打滴滴 · 住酒店',
    note: 'a Didi or the hotel',
    activity_ids: ['errand-didi', 'errand-hotel'],
    start: { kind: 'activity', activity_id: 'errand-didi' },
    optional: true,
  },
  {
    id: 'haggle',
    emoji: '💰',
    title: 'Haggle at a market',
    title_zh: '讨价还价',
    note: 'the night market',
    activity_ids: [],
    activity_prefix: 'haggle-',
    start: { kind: 'activity', activity_id: 'haggle-night-market' },
    optional: true,
  },
  {
    id: 'bill',
    emoji: '🧾',
    title: 'Fight to pay the bill',
    title_zh: '抢着买单',
    note: 'strategies in English',
    activity_ids: ['bill-dinner'],
    start: { kind: 'activity', activity_id: 'bill-dinner' },
    optional: true,
  },
];

export const LESSON_PLAN_TITLE = '📋 This lesson';
export const LESSON_PLAN_MENU_LABEL = '📋 This lesson';
export const LESSON_PLAN_INTRO = 'Things to do in every lesson. Tap one to start it for both of you — it ticks itself when it’s done.';
export const LESSON_PLAN_SOON_LABEL = 'coming soon';
export const LESSON_PLAN_WEB_ONLY_LABEL = 'on the web — start it from the tutor’s screen';
export const LESSON_PLAN_TICK_LABEL = '✓ Tick';
export const LESSON_PLAN_UNTICK_LABEL = 'Untick';
/** The heading over the optional items. */
export const LESSON_PLAN_EXTRAS_LABEL = 'If there’s time';
/** At most this many items (a stored plan is cut to it). */
export const LESSON_PLAN_MAX = 8;

/** A fresh plan (nothing done) from the item definitions. */
export function makeLessonPlan(defs: readonly LessonPlanItemDef[] = LESSON_PLAN_DEFAULT): LessonPlan {
  return {
    items: defs.slice(0, LESSON_PLAN_MAX).map(({ optional, ...d }) => ({ ...d, activity_ids: [...d.activity_ids], start: { ...d.start }, ...(optional ? { optional: true } : {}), done: null })),
    v: 0,
  };
}

/** Does this activity id do this item? */
export function lessonPlanItemMatches(item: Pick<LessonPlanItemDef, 'activity_ids' | 'activity_prefix'>, activityId: string): boolean {
  if (!activityId) return false;
  if (item.activity_ids.includes(activityId)) return true;
  return !!item.activity_prefix && activityId.startsWith(item.activity_prefix);
}

/** The first item this activity does (null = none). */
export function lessonPlanItemFor(plan: LessonPlan | null, activityId: string): LessonPlanItem | null {
  return plan?.items.find((i) => lessonPlanItemMatches(i, activityId)) ?? null;
}

/** The bit of an activity session the plan reads (shared/call-activities ActivitySession). */
export interface LessonPlanSession {
  spec: { id: string };
  phase: string;
  results: readonly { skipped?: boolean }[];
}

/** Has this session been FINISHED (a round played to its end: a scored, not skipped, result)? */
export function activityFinished(s: LessonPlanSession | null): boolean {
  return !!s && s.results.some((r) => r.skipped !== true);
}

/**
 * The room's auto-tick: after an activity action, the item that activity does is ticked once the
 * session is finished. Null = no change (no matching item, not finished, already done).
 */
export function lessonPlanAfterActivity(plan: LessonPlan | null, session: LessonPlanSession | null, now: number, byName?: string): LessonPlan | null {
  if (!plan || !session || !activityFinished(session)) return null;
  const id = session.spec.id;
  const idx = plan.items.findIndex((i) => !i.done && lessonPlanItemMatches(i, id));
  if (idx < 0) return null;
  const done: LessonPlanDone = { at: now, how: 'auto', activity_id: id.slice(0, 64), ...(byName ? { by_name: byName.slice(0, 80) } : {}) };
  return { items: plan.items.map((it, i) => (i === idx ? { ...it, done } : it)), v: plan.v + 1 };
}

/** Tick / untick by hand (either person). Null = no change (unknown id, already in that state). */
export function reduceLessonPlan(plan: LessonPlan, action: LessonPlanAction, byName: string, now: number): LessonPlan | null {
  const idx = plan.items.findIndex((i) => i.id === action.id);
  if (idx < 0) return null;
  const item = plan.items[idx];
  let next: LessonPlanItem;
  if (action.kind === 'tick') {
    if (item.done) return null;
    next = { ...item, done: { at: now, how: 'manual', ...(byName.trim() ? { by_name: byName.trim().slice(0, 80) } : {}) } };
  } else {
    if (!item.done) return null;
    next = { ...item, done: null };
  }
  return { items: plan.items.map((it, i) => (i === idx ? next : it)), v: plan.v + 1 };
}

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** A client's `lesson_plan` action, cleaned (null = refused). */
export function sanitizeLessonPlanAction(raw: unknown): LessonPlanAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id, 32);
  if (!id) return null;
  if (r.kind === 'tick' || r.kind === 'untick') return { kind: r.kind, id };
  return null;
}

/** A stored / received plan, cleaned (null = none / not a plan). */
export function sanitizeLessonPlan(raw: unknown): LessonPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.items)) return null;
  const items: LessonPlanItem[] = [];
  for (const x of r.items.slice(0, LESSON_PLAN_MAX)) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const id = str(o.id, 32);
    const title = str(o.title, 80);
    if (!id || !title || items.some((i) => i.id === id)) continue;
    const ids = Array.isArray(o.activity_ids) ? o.activity_ids.map((a) => str(a, 64)).filter((a) => a !== '').slice(0, 8) : [];
    const prefix = str(o.activity_prefix, 32);
    const st = o.start as Record<string, unknown> | null | undefined;
    const start: LessonPlanStart | null =
      st && st.kind === 'directions'
        ? { kind: 'directions' }
        : st && st.kind === 'activity' && str(st.activity_id, 64)
          ? { kind: 'activity', activity_id: str(st.activity_id, 64) }
          : null;
    if (!start) continue;
    const d = o.done as Record<string, unknown> | null | undefined;
    const done: LessonPlanDone | null =
      d && typeof d === 'object' && typeof d.at === 'number' && Number.isFinite(d.at)
        ? {
            at: d.at,
            how: d.how === 'manual' ? 'manual' : 'auto',
            ...(str(d.by_name, 80) ? { by_name: str(d.by_name, 80) } : {}),
            ...(str(d.activity_id, 64) ? { activity_id: str(d.activity_id, 64) } : {}),
          }
        : null;
    items.push({
      id,
      emoji: str(o.emoji, 8),
      title,
      title_zh: str(o.title_zh, 40),
      note: str(o.note, 60),
      activity_ids: ids,
      ...(prefix ? { activity_prefix: prefix } : {}),
      start,
      ...(o.optional === true ? { optional: true } : {}),
      done,
    });
  }
  const v = typeof r.v === 'number' && Number.isFinite(r.v) && r.v >= 0 ? Math.floor(r.v) : 0;
  return { items, v };
}

/** Done / total — the items that aren't optional (an extra never makes a lesson look unfinished). */
export function lessonPlanProgress(plan: LessonPlan | null): { done: number; total: number } {
  if (!plan) return { done: 0, total: 0 };
  const core = plan.items.filter((i) => !i.optional);
  return { done: core.filter((i) => i.done).length, total: core.length };
}

/** The items in the order the list shows them: the core ones, then the extras ("If there’s time"). */
export function lessonPlanSections(plan: LessonPlan | null): { core: LessonPlanItem[]; extras: LessonPlanItem[] } {
  const items = plan?.items ?? [];
  return { core: items.filter((i) => !i.optional), extras: items.filter((i) => i.optional) };
}

/** The top-bar chip: "📋 This lesson 1/3" (null = no plan / an empty one: no chip). */
export function lessonPlanChipLabel(plan: LessonPlan | null): string | null {
  const p = lessonPlanProgress(plan);
  if (p.total === 0) return null;
  return `${LESSON_PLAN_TITLE} ${p.done}/${p.total}`;
}

export function lessonPlanChipAria(plan: LessonPlan | null): string {
  const p = lessonPlanProgress(plan);
  return `This lesson: ${p.done} of ${p.total} done`;
}

/** The ids that became done between two versions (the ding + the flash; a first plan never dings). */
export function lessonPlanFreshlyDone(before: LessonPlan | null, after: LessonPlan | null): string[] {
  if (!before || !after) return [];
  const was = new Set(before.items.filter((i) => i.done).map((i) => i.id));
  return after.items.filter((i) => i.done && !was.has(i.id)).map((i) => i.id);
}

/**
 * What tapping an item can do on this device:
 * - `start` — start `activity_id` for both;
 * - `directions` — open the 🧭 Directions picker;
 * - `soon` — that activity isn't in this app / room yet ("coming soon", disabled);
 * - `web_only` — the Lab app: Directions runs on the web (start it from the tutor's screen).
 * `has(id)` = this app can start that activity id; `directions` = this app has the Directions picker.
 */
export type LessonPlanTap = { kind: 'start'; activity_id: string } | { kind: 'directions' } | { kind: 'soon' } | { kind: 'web_only' };

export function lessonPlanTap(item: Pick<LessonPlanItemDef, 'start'>, o: { has: (activityId: string) => boolean; directions: boolean }): LessonPlanTap {
  if (item.start.kind === 'directions') return o.directions ? { kind: 'directions' } : { kind: 'web_only' };
  return o.has(item.start.activity_id) ? { kind: 'start', activity_id: item.start.activity_id } : { kind: 'soon' };
}

/** One row's caption: "✓ Done by Jerome" / "✓ Done (Book by phone)" / the note. */
export function lessonPlanItemCaption(item: LessonPlanItem): string {
  if (!item.done) return item.note;
  if (item.done.how === 'manual') return item.done.by_name ? `✓ Ticked by ${item.done.by_name.split(/\s+/)[0]}` : '✓ Ticked';
  return '✓ Done in the call';
}

/**
 * One lesson's plan from its calls (a dropped connection makes a second call of the same lesson): an
 * item done in any of them is done. Items in the first plan's order, then any others.
 */
export function mergeLessonPlans(plans: readonly (LessonPlan | null)[]): LessonPlan | null {
  const real = plans.filter((p): p is LessonPlan => !!p && p.items.length > 0);
  if (real.length === 0) return null;
  const out: LessonPlanItem[] = [];
  for (const p of real) {
    for (const it of p.items) {
      const at = out.findIndex((o) => o.id === it.id);
      if (at < 0) out.push({ ...it });
      else if (!out[at].done && it.done) out[at] = { ...out[at], done: it.done };
    }
  }
  return { items: out.slice(0, LESSON_PLAN_MAX), v: Math.max(...real.map((p) => p.v)) };
}

/** "This lesson: 2/3 done" (null = no plan). */
export function lessonPlanHeadline(plan: LessonPlan | null): string | null {
  const p = lessonPlanProgress(plan);
  if (p.total === 0) return null;
  return `This lesson: ${p.done}/${p.total} done`;
}

/** The notes agent's / lesson report's block: the headline, then each item ✓ / ✗. */
export function lessonPlanNotes(plan: LessonPlan | null): string {
  const head = lessonPlanHeadline(plan);
  if (!plan || !head) return '';
  const { core, extras } = lessonPlanSections(plan);
  const line = (i: LessonPlanItem) => `- ${i.done ? '✓' : '✗'} ${i.title} (${i.title_zh})${i.done ? (i.done.how === 'manual' ? ' — ticked by hand' : ' — done in the call') : ' — not done'}`;
  // Extras only when done (an extra not played is not news).
  const lines = [...core.map(line), ...extras.filter((i) => i.done).map((i) => `${line(i)} (extra)`)];
  return [`LESSON CHECKLIST (${head})`, ...lines].join('\n');
}
