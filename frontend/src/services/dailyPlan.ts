/**
 * 🗒️ Today's plan on this device (shared/study/dailyPlan.ts; docs/DAILY_PLAN.md).
 *
 * - The plan is the account's (`users.daily_plan`): `/api/auth/me` and `/api/sync/changes` carry it,
 *   `PUT /api/profile/daily-plan` changes it; cached here so it shows offline. A change that couldn't be sent waits
 *   (PENDING_KEY) and goes with the next sync.
 * - What was done today is this device's: every `track()` call is listened to (also with usage sharing off — nothing is
 *   sent from here), the events a step counts tick it, and a pop-up says so (components/plan/PlanPopup.tsx).
 */
import { useSyncExternalStore } from 'react';
import {
  markPlanStep, planDayOf, planSignal, readPlanSteps, samePlan, DEFAULT_PLAN_STEPS,
  type DailyPlan, type PlanDay, type PlanMoment, type PlanStep, type PlanStepId,
} from '@shared/study/dailyPlan';
import { API_BASE, getAuthHeaders } from '../api/client';
import { track } from './analytics';
import { studyToday } from './studyDay';

const PLAN_KEY = 'dailyPlan';
const DAY_KEY = 'dailyPlanDay';
const PENDING_KEY = 'dailyPlanPending';

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage unavailable */ }
}

interface State {
  plan: DailyPlan;
  day: PlanDay;
  moment: (PlanMoment & { seq: number }) | null;
}

const cleanPlan = (raw: Partial<DailyPlan> | null): DailyPlan => ({ steps: readPlanSteps(raw?.steps), set_by: typeof raw?.set_by === 'string' ? raw.set_by : null });
const load = (): State => ({ plan: cleanPlan(read(PLAN_KEY)), day: planDayOf(read<PlanDay>(DAY_KEY), studyToday()), moment: null });

let state: State | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function current(): State {
  if (!state) state = load();
  const today = studyToday();
  // The study day turned over while the app was open.
  if (state.day.day !== today) state = { ...state, day: planDayOf(null, today), moment: null };
  return state;
}
function set(next: Partial<State>): void {
  state = { ...current(), ...next };
  listeners.forEach((l) => l());
}
function useStore(): State {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, current);
}

// ---------------------------------------------------------------- the plan

/** The server's plan (auth/me, a sync). A change of this device still waiting to be sent wins. */
export function writeDailyPlan(src: { daily_plan?: Partial<DailyPlan> | null } | null | undefined): void {
  const raw = src?.daily_plan;
  if (!raw || !Array.isArray(raw.steps) || read(PENDING_KEY)) return;
  const plan = cleanPlan(raw);
  if (samePlan(plan.steps, current().plan.steps) && plan.set_by === current().plan.set_by) return;
  write(PLAN_KEY, plan);
  set({ plan });
}

/** Save steps (null = the usual plan): here at once, then the account; offline it goes with the next sync. */
export async function saveDailyPlan(steps: PlanStep[] | null): Promise<void> {
  const plan: DailyPlan = { steps: steps ?? DEFAULT_PLAN_STEPS.map((s) => ({ ...s })), set_by: null };
  write(PLAN_KEY, plan);
  write(PENDING_KEY, { steps });
  set({ plan });
  await pushDailyPlan();
}

let pushing: Promise<void> | null = null;
export async function pushDailyPlan(): Promise<void> {
  // One at a time; a change made during a push goes right after it.
  while (pushing) await pushing;
  const raw = localStorage.getItem(PENDING_KEY);
  if (!raw) return;
  pushing = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/profile/daily-plan`, {
        method: 'PUT', headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' }, body: raw,
      });
      // Refused (400) = never going to work: take the account's plan again. Anything else waits.
      if ((res.ok || res.status === 400) && localStorage.getItem(PENDING_KEY) === raw) write(PENDING_KEY, null);
    } catch { /* offline: the next sync */ }
  })();
  await pushing;
  pushing = null;
}

export const useDailyPlan = (): DailyPlan => useStore().plan;
export const usePlanDay = (): PlanDay => useStore().day;

// ---------------------------------------------------------------- the day

/** An activity reported something (analytics.ts `onTracked`, listened to by the app's PlanPopup). */
export function planEvent(event: string): void {
  const s = current();
  const r = planSignal(s.day, s.plan.steps, event);
  if (r.day === s.day) return;
  write(DAY_KEY, r.day);
  if (r.moment) {
    set({ day: r.day, moment: { ...r.moment, seq: ++seq } });
    track('plan.step_done', { step: r.moment.id, how: 'auto', count: r.moment.count });
  } else {
    // Another exercise answered: "Nice, you did 20!" has been read.
    set({ day: r.day, moment: null });
  }
}

export function tickPlanStep(id: PlanStepId, done: boolean): void {
  const day = markPlanStep(current().day, id, done);
  write(DAY_KEY, day);
  set({ day });
  track('plan.step_done', { step: id, how: done ? 'tick' : 'untick', count: day.counts[id] ?? 0 });
}

export const usePlanMoment = (): State['moment'] => useStore().moment;
export function closePlanMoment(action: 'next' | 'keep' | 'faded'): void {
  const m = current().moment;
  if (!m) return;
  track('plan.popup', { step: m.id, action });
  set({ moment: null });
}

/** Another account signed in (or signed out): nothing of the old one stays. */
export function clearDailyPlan(): void {
  for (const k of [PLAN_KEY, DAY_KEY, PENDING_KEY]) write(k, null);
  state = null;
  listeners.forEach((l) => l());
}
