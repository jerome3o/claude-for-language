import { Link } from 'react-router-dom';
import { PLAN_COPY, PLAN_ROUTE, planSummary, type PlanRow, type PlanStepId, type PlanView } from '@shared/study/dailyPlan';
import { track } from '../../services/analytics';
import { tickPlanStep } from '../../services/dailyPlan';
import { usePlanView } from './usePlanView';
import './plan.css';

type From = 'done' | 'plan' | 'home';
const opened = (row: PlanRow, from: From) => track('plan.step_open', { step: row.id, from });

/** 🗒️ Today's plan (docs/DAILY_PLAN.md): every step with its tick; the whole row opens it, the circle ticks it by hand. */
export function PlanList({ view, from }: { view: PlanView; from: From }) {
  return (
    <ol className="plan-list" data-testid="plan-list">
      {view.rows.map((row) => {
        const isNext = view.next?.id === row.id;
        const mark = <span aria-hidden="true">{row.done ? '✓' : ''}</span>;
        return (
          <li key={row.id} className={`plan-row${row.done ? ' is-done' : ''}${isNext ? ' is-next' : ''}${row.empty ? ' is-empty' : ''}`} data-testid={`plan-row-${row.id}`} data-done={row.done}>
            {row.id === 'flashcards' ? (
              <span className="plan-tick" role="img" aria-label={row.done ? 'Done' : 'Not done yet'}><span className="plan-tick-dot">{mark}</span></span>
            ) : (
              <button
                type="button"
                className="plan-tick"
                role="checkbox"
                aria-checked={row.done}
                aria-label={`${row.label}: done`}
                onClick={() => tickPlanStep(row.id as PlanStepId, !row.done)}
              >
                <span className="plan-tick-dot">{mark}</span>
              </button>
            )}
            <Link to={row.to} className="plan-row-main" onClick={() => opened(row, from)}>
              <span className="plan-row-icon" aria-hidden="true">{row.icon}</span>
              <span className="plan-row-text">
                <span className="plan-row-label">{row.label}</span>
                <span className="plan-row-detail">{row.detail}</span>
              </span>
              <span className="plan-row-go" aria-hidden="true">›</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** The big button to the next step, or the line that everything is done. */
export function PlanNext({ view, from }: { view: PlanView; from: From }) {
  if (!view.next) return <p className="plan-all-done" data-testid="plan-all-done">{PLAN_COPY.allDone}</p>;
  return (
    <Link to={view.next.to} className="btn btn-primary btn-block plan-next" onClick={() => opened(view.next!, from)} data-testid="plan-next">
      {view.next.icon} {view.next.label} →
    </Link>
  );
}

/** Home's line under the study card. */
export function PlanHomeRow({ cardsLeft }: { cardsLeft: number | null }) {
  const view = usePlanView(cardsLeft);
  if (cardsLeft === null || view.rows.length < 2) return null;
  return (
    <Link to={PLAN_ROUTE} className="card plan-home" data-testid="plan-home">
      <span aria-hidden="true">🗒️</span>
      <span className="plan-row-text">
        <span className="plan-row-label">{PLAN_COPY.title}</span>
        <span className="plan-row-detail">{planSummary(view)}</span>
      </span>
      <span className="plan-row-go" aria-hidden="true">›</span>
    </Link>
  );
}
