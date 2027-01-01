/**
 * 🗒️ Today's plan (docs/DAILY_PLAN.md): what to do after the flashcards, as a short list of steps with a tick each.
 *
 * Jerome (Jan 2027): "I finish my flashcards … suggest that I do like some exercises … after I've done 20 a little thing
 * pops up and says nice, you did 20, and then a button that lets me go back to the what-you-should-do-next page … have
 * it flexible, change that queue in the settings, and allow the MCP to change that queue for both the tutor and the student."
 *
 * A plan is an ordered list of step ids from PLAN_ACTIVITIES; flashcards are always first and not stored. A step ticks
 * itself: the analytics events every activity already sends when something was finished (`signals`) count toward its
 * goal for the STUDY day. A new activity is one line here. Used by the worker, the web app and (ported) the Lab app.
 */

export type PlanStepId =
  | 'homework' | 'china_map' | 'reader' | 'revision' | 'tone_ear' | 'misheard' | 'dates' | 'phone' | 'picture_hunt' | 'strokes'
  | 'mahjong' | 'clips' | 'audio_lessons' | 'podcasts' | 'watch' | 'quests' | 'coach' | 'idioms';

export interface PlanActivity {
  id: PlanStepId;
  icon: string;
  label: string;
  /** What to do, under the label ({n} = the step's goal). */
  todo: string;
  to: string;
  /** The analytics events (shared/analytics/events.ts) that count one toward the goal; none = ticked by hand. */
  signals: readonly string[];
  /** How many make it done. */
  goal: number;
  /** The goal can be chosen (exercises: 10 / 20 / 30 …); otherwise it is fixed. */
  adjustable?: boolean;
  /** Only in the Android Lab app. */
  app?: 'lab';
}

/** Everything a plan can hold, in the order the "Add a step" list shows it. */
export const PLAN_ACTIVITIES: readonly PlanActivity[] = [
  { id: 'homework', icon: '📚', label: 'Homework exercises', todo: 'Do some exercises', to: '/homework-stack', signals: ['homework_stack.answer'], goal: 20, adjustable: true },
  { id: 'china_map', icon: '🗺️', label: 'China map', todo: 'One round of provinces or cities', to: '/practice/geography', signals: ['geography.round_end'], goal: 1 },
  { id: 'reader', icon: '📖', label: 'Graded reader', todo: 'Read one story', to: '/readers', signals: ['reader.finish'], goal: 1 },
  { id: 'revision', icon: '🔁', label: 'Lesson revision', todo: 'Today’s mini lesson revisions', to: '/revision', signals: ['revision_pool.finish'], goal: 1 },
  { id: 'tone_ear', icon: '👂', label: 'Tone ear', todo: 'One round', to: '/practice/tones', signals: ['tone_ear.finish'], goal: 1 },
  { id: 'misheard', icon: '🎧', label: 'Things you misheard', todo: 'One round of “which one is it?”', to: '/practice/tones/misheard', signals: ['misheard.round'], goal: 1 },
  { id: 'dates', icon: '📅', label: 'Dates by ear', todo: 'One round', to: '/practice/dates', signals: ['dates.finish'], goal: 1 },
  { id: 'phone', icon: '📱', label: 'Phone practice', todo: 'One task on a Chinese phone', to: '/phone', signals: ['phone.scenario_finish'], goal: 1 },
  { id: 'picture_hunt', icon: '🔎', label: 'Picture hunt', todo: 'Find the words in one picture', to: '/picture-hunt', signals: ['picture_hunt.play_done'], goal: 1 },
  { id: 'strokes', icon: '✍️', label: 'Write characters', todo: 'Write a few characters', to: '/practice/strokes', signals: [], goal: 1 },
  { id: 'mahjong', icon: '🀄', label: 'Mahjong', todo: 'One hand', to: '/mahjong', signals: ['mahjong.hand_end'], goal: 1 },
  { id: 'clips', icon: '🎬', label: 'Clips', todo: 'Watch one clip', to: '/clips', signals: ['clips.complete'], goal: 1 },
  { id: 'audio_lessons', icon: '🎙️', label: 'Audio lesson', todo: 'Listen to one lesson', to: '/audio-lessons', signals: ['audio_lesson.complete'], goal: 1 },
  { id: 'podcasts', icon: '📻', label: 'Podcast', todo: 'Listen for a while', to: '/podcasts', signals: [], goal: 1, app: 'lab' },
  { id: 'watch', icon: '📺', label: 'Watch', todo: 'Watch some Chinese TV', to: '/watch', signals: [], goal: 1 },
  { id: 'quests', icon: '🏝️', label: 'Quest', todo: 'Finish one quest', to: '/quests', signals: ['quest.complete'], goal: 1 },
  { id: 'coach', icon: '✦', label: 'Ask Claude', todo: 'Say or write something in Chinese', to: '/chats?compose=1', signals: [], goal: 1 },
  { id: 'idioms', icon: '📜', label: 'Idioms', todo: 'Learn one idiom', to: '/idioms', signals: [], goal: 1 },
];

export interface PlanStep {
  id: PlanStepId;
  /** Only for an adjustable step; missing = its usual goal. */
  goal?: number;
}

/** What the apps get and keep. */
export interface DailyPlan {
  steps: PlanStep[];
  /** The tutor who last changed it (null = the learner, or never changed). */
  set_by: string | null;
}

export const DEFAULT_PLAN_STEPS: readonly PlanStep[] = [{ id: 'homework' }, { id: 'china_map' }, { id: 'reader' }];
export const PLAN_MAX_STEPS = 12;
export const PLAN_GOAL_CHOICES = [5, 10, 20, 30, 50] as const;
export const PLAN_GOAL_MAX = 200;
export const PLAN_ROUTE = '/plan';

export const PLAN_COPY = {
  title: 'Today’s plan',
  flashcards: 'Flashcards',
  next: 'What’s next',
  keepGoing: 'Keep going',
  allDone: 'That’s everything for today 🎉',
  nothing: 'Nothing waiting today',
  ticked: 'Done for today',
  add: 'Add a step',
  reset: 'Back to the usual plan',
  settingsHint: 'What to do after your flashcards, in order. Each step ticks itself when you’ve done it.',
} as const;

const BY_ID = new Map(PLAN_ACTIVITIES.map((a) => [a.id as string, a]));

export const planActivity = (id: string): PlanActivity | null => BY_ID.get(id) ?? null;

/** The step's goal: its own number for an adjustable one, else the activity's. */
export function planGoal(step: PlanStep): number {
  const a = BY_ID.get(step.id);
  if (!a) return 1;
  const g = step.goal;
  return a.adjustable && typeof g === 'number' && Number.isInteger(g) && g >= 1 && g <= PLAN_GOAL_MAX ? g : a.goal;
}

/** Steps as stored or sent → usable ones: unknown ids and doubles dropped (an older app, a newer plan). null = the default. */
export function readPlanSteps(raw: unknown): PlanStep[] {
  if (!Array.isArray(raw)) return DEFAULT_PLAN_STEPS.map((s) => ({ ...s }));
  const out: PlanStep[] = [];
  for (const r of raw) {
    const id = typeof r === 'string' ? r : (r as { id?: unknown } | null)?.id;
    const a = typeof id === 'string' ? BY_ID.get(id) : undefined;
    if (!a || out.some((s) => s.id === a.id) || out.length >= PLAN_MAX_STEPS) continue;
    const goal = planGoal({ id: a.id, goal: (r as { goal?: number }).goal });
    out.push(goal === a.goal ? { id: a.id } : { id: a.id, goal });
  }
  return out;
}

/** What is wrong with steps someone wants to save ([] = nothing). */
export function planProblems(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ['steps must be a list (or null for the usual plan)'];
  const problems: string[] = [];
  if (raw.length > PLAN_MAX_STEPS) problems.push(`at most ${PLAN_MAX_STEPS} steps`);
  const seen = new Set<string>();
  for (const r of raw as Array<{ id?: unknown; goal?: unknown } | null>) {
    const id = String(r?.id ?? '');
    const a = BY_ID.get(id);
    if (!a) {
      problems.push(id === 'flashcards' ? 'flashcards always come first and are not a step' : `unknown step "${id.slice(0, 40)}"; use: ${PLAN_ACTIVITIES.map((x) => x.id).join(', ')}`);
      continue;
    }
    if (seen.has(id)) problems.push(`"${id}" is in the list twice`);
    seen.add(id);
    const goal = r?.goal;
    if (goal === undefined || goal === null) continue;
    if (!a.adjustable) problems.push(`"${id}" has no goal to set`);
    else if (!Number.isInteger(goal) || (goal as number) < 1 || (goal as number) > PLAN_GOAL_MAX) problems.push(`goal of "${id}" must be 1–${PLAN_GOAL_MAX}`);
  }
  return problems;
}

export function samePlan(a: readonly PlanStep[], b: readonly PlanStep[]): boolean {
  return a.length === b.length && a.every((s, i) => s.id === b[i].id && planGoal(s) === planGoal(b[i]));
}

// ---------------------------------------------------------------- editing (Settings)

export function movePlanStep(steps: readonly PlanStep[], id: PlanStepId, by: -1 | 1): PlanStep[] {
  const from = steps.findIndex((s) => s.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= steps.length) return [...steps];
  const out = [...steps];
  [out[from], out[to]] = [out[to], out[from]];
  return out;
}

/** What "Add a step" offers: everything not in the plan that this app has. */
export function planAddable(steps: readonly PlanStep[], app: 'web' | 'lab'): PlanActivity[] {
  return PLAN_ACTIVITIES.filter((a) => (!a.app || a.app === app) && !steps.some((s) => s.id === a.id));
}

// ---------------------------------------------------------------- the day

/** What was done on one study day, on this device. */
export interface PlanDay {
  day: string;
  /** Signals counted per step. */
  counts: Partial<Record<PlanStepId, number>>;
  /** Ticked or unticked by hand; wins over the count. */
  marks: Partial<Record<PlanStepId, boolean>>;
}

/** The saved day while it is still that day, else a fresh one. */
export function planDayOf(saved: PlanDay | null | undefined, today: string): PlanDay {
  return saved && saved.day === today && saved.counts && saved.marks ? saved : { day: today, counts: {}, marks: {} };
}

/** A pop-up: this step was just done (its goal reached), or reached its goal again ("Nice, you did 40!"). */
export interface PlanMoment {
  id: PlanStepId;
  count: number;
  text: string;
}

/** An activity reported something finished: the day with it counted, and the pop-up it deserves (only for steps in the plan). */
export function planSignal(day: PlanDay, steps: readonly PlanStep[], event: string): { day: PlanDay; moment: PlanMoment | null } {
  const a = PLAN_ACTIVITIES.find((x) => x.signals.includes(event));
  if (!a) return { day, moment: null };
  const count = (day.counts[a.id] ?? 0) + 1;
  const next: PlanDay = { ...day, counts: { ...day.counts, [a.id]: count } };
  const step = steps.find((s) => s.id === a.id);
  if (!step) return { day: next, moment: null };
  const goal = planGoal(step);
  if (a.adjustable ? count % goal !== 0 : count !== goal || day.marks[a.id] === true) return { day: next, moment: null };
  // He unticked it and has now done it after all.
  if (next.marks[a.id] === false) next.marks = { ...next.marks, [a.id]: true };
  return { day: next, moment: { id: a.id, count, text: a.adjustable ? `Nice, you did ${count}!` : `${a.icon} ${a.label} done!` } };
}

export function markPlanStep(day: PlanDay, id: PlanStepId, done: boolean): PlanDay {
  return { ...day, marks: { ...day.marks, [id]: done } };
}

export interface PlanRow {
  id: PlanStepId | 'flashcards';
  icon: string;
  label: string;
  detail: string;
  to: string;
  done: boolean;
  /** Nothing to do there today (no homework waiting): neither done nor next. */
  empty: boolean;
}

export interface PlanView {
  rows: PlanRow[];
  /** The first row still to do; null = everything is done. */
  next: PlanRow | null;
  done: number;
  /** Rows that count (the empty ones don't). */
  total: number;
}

export interface PlanFacts {
  /** Flashcards still due today; null = not counted yet. */
  cardsLeft: number | null;
  /** Exercises waiting in the homework stack; null = not counted yet. */
  exercises: number | null;
  /** Today's story: its title and route; null = none ready. */
  reader: { title: string; to: string } | null;
  app: 'web' | 'lab';
}

export function planView(steps: readonly PlanStep[], day: PlanDay, facts: PlanFacts): PlanView {
  const left = facts.cardsLeft;
  const rows: PlanRow[] = [
    {
      id: 'flashcards', icon: '🃏', label: PLAN_COPY.flashcards, to: '/study?autostart=true', empty: false,
      done: left === 0, detail: left === null ? '' : left === 0 ? 'Done for today' : `${left} left today`,
    },
  ];
  for (const step of steps) {
    const a = BY_ID.get(step.id);
    if (!a || (a.app && a.app !== facts.app)) continue;
    const goal = planGoal(step);
    const count = day.counts[a.id] ?? 0;
    // Every exercise waiting was done before the goal: that is all of it.
    const done = day.marks[a.id] ?? (count >= goal || (a.id === 'homework' && count > 0 && facts.exercises === 0));
    const empty = !done && a.id === 'homework' && facts.exercises === 0;
    let detail: string = a.todo;
    let to = a.to;
    if (a.id === 'homework') {
      detail = empty ? PLAN_COPY.nothing : done ? (count > 0 ? `${count} done today` : PLAN_COPY.ticked) : count > 0 ? `${count} of ${goal} done` : `${a.todo} · ${goal} is plenty`;
      if (facts.exercises && done) detail += ` · ${facts.exercises} waiting`;
    } else if (a.id === 'reader' && !done && facts.reader) {
      detail = facts.reader.title;
      to = facts.reader.to;
    }
    rows.push({ id: a.id, icon: a.icon, label: a.label, detail, to, done, empty });
  }
  const counted = rows.filter((r) => !r.empty);
  return { rows, next: counted.find((r) => !r.done) ?? null, done: counted.filter((r) => r.done).length, total: counted.length };
}

/** Home's line: "1 of 4 done · Next: Homework exercises". */
export function planSummary(v: PlanView): string {
  return v.next ? `${v.done} of ${v.total} done · Next: ${v.next.label}` : PLAN_COPY.allDone;
}
