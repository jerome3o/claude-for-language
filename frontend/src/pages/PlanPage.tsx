import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { settingsPath } from '@shared/nav/menu';
import { PLAN_COPY } from '@shared/study/dailyPlan';
import { PlanList, PlanNext } from '../components/plan/PlanList';
import { track } from '../services/analytics';
import { usePlanView } from '../components/plan/usePlanView';

/** 🗒️ Today's plan (docs/DAILY_PLAN.md): what is done, what's next. */
export function PlanPage() {
  const view = usePlanView();
  const sent = useRef(false);
  const known = view.rows[0].detail !== '';
  useEffect(() => {
    if (sent.current || !known) return;
    sent.current = true;
    track('plan.open', { done: view.done, total: view.total });
  }, [known, view]);
  return (
    <div className="page">
      <div className="container">
        <div className="card plan-card">
          <div className="plan-head">
            <h1>{PLAN_COPY.title}</h1>
            <Link to={settingsPath('study', 'daily-plan')} className="plan-change" data-testid="plan-change">Change</Link>
          </div>
          <PlanList view={view} from="plan" />
          {known && <PlanNext view={view} from="plan" />}
        </div>
      </div>
    </div>
  );
}
