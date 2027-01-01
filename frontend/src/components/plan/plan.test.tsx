import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sent: string[] = [];
vi.mock('../../db/database', () => ({ db: {}, allocateQueueCounts: () => new Map(), sumQueueCounts: () => ({ new: 0, secondaryNew: 0, learning: 0, review: 0 }) }));
vi.mock('../../hooks/useOfflineData', () => ({ useRawQueueCounts: () => ({ byDeck: {}, isLoading: false, stamp: null }) }));
vi.mock('../../services/sessionCounts', () => ({ useSessionCounts: () => null }));
vi.mock('../../services/reader-study', () => ({ getDueReaders: async () => [{ id: 'r1', title_english: 'A Cat in Paris' }] }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => ({ id: 'r1', title_english: 'A Cat in Paris' }) }));
vi.mock('../homework/HomeworkStackEntry', () => ({ useHomeworkStackSummary: () => ({ count: 50, high: 0, set_aside: 0 }) }));

import { track } from '../../services/analytics';
import { clearDailyPlan, pushDailyPlan, saveDailyPlan, writeDailyPlan } from '../../services/dailyPlan';
import { PlanHomeRow } from './PlanList';
import { PlanPopup } from './PlanPopup';
import { PlanPage } from '../../pages/PlanPage';
import { DailyPlanSetting } from '../settings/DailyPlanSetting';

const answer = (n: number) => act(() => { for (let i = 0; i < n; i++) track('homework_stack.answer', {}); });
let host: HTMLDivElement;
let root: Root;
const show = (ui: React.ReactNode, at = '/homework-stack') => act(() => root.render(<MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>));
const el = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = (target: HTMLElement | null) => act(() => target!.click());
const named = (label: string) => host.querySelector<HTMLElement>(`[aria-label="${label}"]`);
let status = 200;

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  clearDailyPlan();
  sent.length = 0;
  status = 200;
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (status === 0) throw new Error('offline');
    sent.push(String(init?.body));
    return new Response('{}', { status });
  }));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("today's plan", () => {
  it('ticks itself as exercises are answered, and says so at 20 with sharing off too', () => {
    localStorage.setItem('analytics-share-usage', '0');
    show(<><PlanPopup /><PlanHomeRow cardsLeft={0} /></>);
    expect(el('plan-home')!.textContent).toContain('1 of 4 done · Next: Homework exercises');
    answer(19);
    expect(el('plan-popup')).toBeNull();
    answer(1);
    expect(el('plan-popup')!.textContent).toContain('Nice, you did 20!');
    expect(el('plan-home')!.textContent).toContain('2 of 4 done · Next: China map');
    // Going on with the next exercise takes it away; 40 says so again.
    answer(1);
    expect(el('plan-popup')).toBeNull();
    answer(19);
    expect(el('plan-popup')!.textContent).toContain('Nice, you did 40!');
    press(el('plan-popup-keep'));
    expect(el('plan-popup')).toBeNull();
    localStorage.removeItem('analytics-share-usage');
  });

  it('the page: ticks by hand, the next step is the big button', () => {
    show(<PlanPage />, '/plan');
    expect(el('plan-next')!.textContent).toContain('Homework exercises');
    press(named('Homework exercises: done'));
    press(named('China map: done'));
    expect(el('plan-next')!.getAttribute('href')).toBe('/readers/r1');
    press(named('Graded reader: done'));
    expect(el('plan-all-done')).not.toBeNull();
  });

  it('settings: reorder, take out, add, how many, back to usual; saved to the account', async () => {
    show(<DailyPlanSetting />);
    const last = () => JSON.parse(sent[sent.length - 1]).steps;
    const flush = () => act(async () => { await pushDailyPlan(); });
    press(named('Move Graded reader up'));
    await flush();
    expect(last().map((s: { id: string }) => s.id)).toEqual(['homework', 'reader', 'china_map']);
    press(named('Take out China map'));
    act(() => {
      const select = host.querySelector('select')!;
      select.value = '10';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    press(el('plan-add'));
    press(el('plan-add-tone_ear'));
    await flush();
    expect(last()).toEqual([{ id: 'homework', goal: 10 }, { id: 'reader' }, { id: 'tone_ear' }]);
    press(el('plan-reset'));
    await flush();
    expect(last()).toBeNull();
  });

  it('a change made offline waits, and an older plan from the server does not undo it', async () => {
    status = 0;
    await saveDailyPlan([{ id: 'dates' }]);
    writeDailyPlan({ daily_plan: { steps: [{ id: 'reader' }], set_by: null } });
    show(<PlanHomeRow cardsLeft={0} />);
    expect(el('plan-home')!.textContent).toContain('Dates by ear');
    status = 200;
    await act(async () => { await pushDailyPlan(); });
    expect(sent).toEqual([JSON.stringify({ steps: [{ id: 'dates' }] })]);
    act(() => writeDailyPlan({ daily_plan: { steps: [{ id: 'tone_ear' }], set_by: 'Ms Li' } }));
    expect(el('plan-home')!.textContent).toContain('Tone ear');
  });
});
