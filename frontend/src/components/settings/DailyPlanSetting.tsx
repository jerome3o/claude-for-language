import { useState } from 'react';
import {
  DEFAULT_PLAN_STEPS, PLAN_COPY, PLAN_GOAL_CHOICES, PLAN_MAX_STEPS, movePlanStep, planActivity, planAddable, planGoal, samePlan, type PlanStep, type PlanStepId,
} from '@shared/study/dailyPlan';
import { track } from '../../services/analytics';
import { saveDailyPlan, useDailyPlan } from '../../services/dailyPlan';
import '../plan/plan.css';

/** Settings → Study → "Today's plan" (docs/DAILY_PLAN.md): the steps after the flashcards — order, take out, add, how many. */
export function DailyPlanSetting() {
  const { steps, set_by } = useDailyPlan();
  const [adding, setAdding] = useState(false);
  const save = (next: PlanStep[] | null, action: string, step?: PlanStepId) => {
    track('settings.daily_plan', { action, step, steps: next?.length });
    void saveDailyPlan(next);
  };
  return (
    <div className="settings-subsetting" data-testid="daily-plan">
      <div className="settings-subsetting-title">🗒️ {PLAN_COPY.title}</div>
      <p className="settings-section-desc">{PLAN_COPY.settingsHint}{set_by ? ` Set by ${set_by}.` : ''}</p>
      <ol className="plan-list plan-edit">
        <li className="plan-row"><span className="plan-edit-main"><span aria-hidden="true">🃏</span> {PLAN_COPY.flashcards}</span><span className="plan-row-detail">always first</span></li>
        {steps.map((s, i) => {
          const a = planActivity(s.id)!;
          return (
            <li key={s.id} className="plan-row" data-testid={`plan-edit-${s.id}`}>
              <span className="plan-edit-main"><span aria-hidden="true">{a.icon}</span> {a.label}{a.app === 'lab' && <span className="plan-row-detail"> · Android app</span>}</span>
              {a.adjustable && (
                <select
                  className="plan-edit-goal"
                  aria-label={`How many: ${a.label}`}
                  value={planGoal(s)}
                  onChange={(e) => save(steps.map((x) => (x.id === s.id ? { id: x.id, goal: Number(e.target.value) } : x)), 'goal', s.id)}
                >
                  {[...new Set([...PLAN_GOAL_CHOICES, planGoal(s)])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              )}
              <button type="button" className="plan-edit-btn" aria-label={`Move ${a.label} up`} disabled={i === 0} onClick={() => save(movePlanStep(steps, s.id, -1), 'move', s.id)}>↑</button>
              <button type="button" className="plan-edit-btn" aria-label={`Move ${a.label} down`} disabled={i === steps.length - 1} onClick={() => save(movePlanStep(steps, s.id, 1), 'move', s.id)}>↓</button>
              <button type="button" className="plan-edit-btn" aria-label={`Take out ${a.label}`} onClick={() => save(steps.filter((x) => x.id !== s.id), 'remove', s.id)}>✕</button>
            </li>
          );
        })}
      </ol>
      <div className="plan-edit-foot">
        {steps.length < PLAN_MAX_STEPS && (
          <button type="button" className="btn btn-secondary" aria-expanded={adding} onClick={() => setAdding((o) => !o)} data-testid="plan-add">＋ {PLAN_COPY.add}</button>
        )}
        {!samePlan(steps, DEFAULT_PLAN_STEPS) && (
          <button type="button" className="btn-link" onClick={() => save(null, 'reset')} data-testid="plan-reset">{PLAN_COPY.reset}</button>
        )}
      </div>
      {adding && (
        <div className="plan-add-list">
          {planAddable(steps, 'web').map((a) => (
            <button key={a.id} type="button" className="plan-add-item" onClick={() => { save([...steps, { id: a.id }], 'add', a.id); setAdding(false); }} data-testid={`plan-add-${a.id}`}>
              <span aria-hidden="true">{a.icon}</span>
              <span className="plan-row-text"><span className="plan-row-label">{a.label}</span><span className="plan-row-detail">{a.todo}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
