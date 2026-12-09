/**
 * Video calls: 📋 This lesson (shared/calls/lessonPlan.ts). The default list, which item an activity
 * does, seeded runs of hand ticks / unticks and finished / unfinished activities through reduceLessonPlan
 * and lessonPlanAfterActivity (each step's plan, progress, chip, captions, freshly done), what a tap
 * does, the action / stored-plan sanitizers and the words.
 * Writes calls-lesson-plan.json; checked by core/…/calls/CallsLessonPlanParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  LESSON_PLAN_DEFAULT,
  LESSON_PLAN_EXTRAS_LABEL,
  LESSON_PLAN_INTRO,
  LESSON_PLAN_MAX,
  LESSON_PLAN_MENU_LABEL,
  LESSON_PLAN_SOON_LABEL,
  LESSON_PLAN_TICK_LABEL,
  LESSON_PLAN_TITLE,
  LESSON_PLAN_UNTICK_LABEL,
  LESSON_PLAN_WEB_ONLY_LABEL,
  activityFinished,
  lessonPlanAfterActivity,
  lessonPlanChipAria,
  lessonPlanChipLabel,
  lessonPlanFreshlyDone,
  lessonPlanHeadline,
  lessonPlanItemCaption,
  lessonPlanItemFor,
  lessonPlanProgress,
  lessonPlanSections,
  lessonPlanTap,
  makeLessonPlan,
  reduceLessonPlan,
  sanitizeLessonPlan,
  sanitizeLessonPlanAction,
  type LessonPlan,
  type LessonPlanAction,
} from '../../../shared/calls/lessonPlan';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261208);
const int = (n: number) => Math.floor(r() * n);

const ACTIVITY_IDS = ['numbers', 'numbers:phone', 'directions:clocktower', 'directions:hutong', 'booking-restaurant', 'booking-hotel', 'describe-food-1', '', 'prepared:abc', 'haggle-night-market', 'haggle-antiques', 'bill-dinner'];
const ITEM_IDS = ['numbers', 'directions', 'booking', 'haggle', 'bill', 'nope', ''];
const NAMES = ['Minghui Li', ' Jerome ', '', '王老师'];

const runs: unknown[] = [];
for (let k = 0; k < 40; k++) {
  let plan: LessonPlan = makeLessonPlan();
  let now = 1_000_000 + int(1_000_000);
  const steps: unknown[] = [];
  for (let i = 0; i < 14; i++) {
    now += int(90_000);
    const before = plan;
    let step: Record<string, unknown>;
    if (r() < 0.5) {
      const action: LessonPlanAction = { kind: r() < 0.6 ? 'tick' : 'untick', id: ITEM_IDS[int(ITEM_IDS.length)] };
      const by = NAMES[int(NAMES.length)];
      const next = reduceLessonPlan(plan, action, by, now);
      step = { op: 'reduce', action, by, now, next };
      if (next) plan = next;
    } else {
      const results = Array.from({ length: int(4) }, () => (r() < 0.35 ? { skipped: true } : {}));
      const session = { spec: { id: ACTIVITY_IDS[int(ACTIVITY_IDS.length)] }, phase: 'play', results };
      const by = r() < 0.7 ? NAMES[int(NAMES.length)] : undefined;
      const next = lessonPlanAfterActivity(plan, session, now, by);
      step = { op: 'after', spec_id: session.spec.id, skipped: results.map((x) => x.skipped === true), by: by ?? null, now, finished: activityFinished(session), next };
      if (next) plan = next;
    }
    steps.push({
      ...step,
      plan,
      progress: lessonPlanProgress(plan),
      chip: lessonPlanChipLabel(plan),
      aria: lessonPlanChipAria(plan),
      headline: lessonPlanHeadline(plan),
      fresh: lessonPlanFreshlyDone(before, plan),
      captions: plan.items.map(lessonPlanItemCaption),
    });
  }
  runs.push({ steps });
}

const plain = makeLessonPlan();
const stored: unknown[] = [
  null, 1, 'x', {}, { items: 'x' }, { items: [] }, plain, JSON.parse(JSON.stringify(runs.length ? (runs[3] as { steps: { plan: unknown }[] }).steps.at(-1)!.plan : plain)),
  { v: -3, items: [{ id: 'a', title: 'A', start: { kind: 'activity', activity_id: 'x' }, done: { at: 'no' } }, { id: 'a', title: 'dup', start: { kind: 'directions' } }, { id: 'b', title: 'B', start: { kind: 'bogus' } }, { id: '', title: 'C', start: { kind: 'directions' } }, { id: 'd', title: 'D', start: { kind: 'directions' }, activity_ids: [3, ' directions:x ', ''], done: { at: 9, how: 'weird', by_name: '  ', activity_id: 7 } }, 7] },
  { v: 4.7, items: Array.from({ length: 11 }, (_, i) => ({ id: `i${i}`, title: `  Item ${i}  `, emoji: '🔢🔢🔢🔢🔢', note: 'n'.repeat(70), title_zh: '数'.repeat(50), start: { kind: 'activity', activity_id: ' a ' }, activity_prefix: '  p:  ', done: i % 2 ? { at: i * 10, how: 'manual', by_name: 'Minghui Li' } : null })) },
  { v: '3', items: [{ id: 'x', title: 'X', start: { kind: 'activity', activity_id: '' } }, { id: 'y', title: 7, start: { kind: 'directions' } }, { id: 'z', title: 'Z', start: null }] },
  { v: 2, items: [{ id: 'o1', title: 'O', start: { kind: 'directions' }, optional: true }, { id: 'o2', title: 'O2', start: { kind: 'directions' }, optional: 'true' }, { id: 'o3', title: 'O3', start: { kind: 'directions' }, optional: 1 }, { id: 'o4', title: 'O4', start: { kind: 'directions' }, optional: false, done: { at: 3 } }] },
];

const actions: unknown[] = [null, 1, {}, { kind: 'tick' }, { kind: 'tick', id: 5 }, { kind: 'zap', id: 'a' }, { kind: 'untick', id: ' booking ' }, { kind: 'tick', id: 'x'.repeat(40) }, { kind: 'tick', id: '   ' }];

const taps = makeLessonPlan().items.flatMap((item) =>
  [[], ['booking-restaurant'], ['numbers', 'booking-restaurant']].flatMap((has) =>
    [true, false].map((directions) => ({ item: item.id, has, directions, tap: lessonPlanTap(item, { has: (id) => has.includes(id), directions }) })),
  ),
);

writeFileSync(
  join(OUT, 'calls-lesson-plan.json'),
  JSON.stringify({
    sections: { core: lessonPlanSections(makeLessonPlan()).core.map((i) => i.id), extras: lessonPlanSections(makeLessonPlan()).extras.map((i) => i.id) },
    constants: { LESSON_PLAN_EXTRAS_LABEL, LESSON_PLAN_TITLE, LESSON_PLAN_MENU_LABEL, LESSON_PLAN_INTRO, LESSON_PLAN_SOON_LABEL, LESSON_PLAN_WEB_ONLY_LABEL, LESSON_PLAN_TICK_LABEL, LESSON_PLAN_UNTICK_LABEL, LESSON_PLAN_MAX },
    default: makeLessonPlan(),
    default_ids: LESSON_PLAN_DEFAULT.map((d) => d.id),
    item_for: ACTIVITY_IDS.map((id) => ({ id, item: lessonPlanItemFor(plain, id)?.id ?? null })),
    runs,
    stored: stored.map((raw) => ({ raw, plan: sanitizeLessonPlan(raw) })),
    actions: actions.map((raw) => ({ raw, action: sanitizeLessonPlanAction(raw) })),
    taps,
  }, null, 1),
);
