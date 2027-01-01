import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PLAN_COPY, PLAN_ROUTE } from '@shared/study/dailyPlan';
import { onTracked } from '../../services/analytics';
import { closePlanMoment, planEvent, usePlanMoment } from '../../services/dailyPlan';
import { ConfettiBurst } from '../ConfettiBurst';
import './plan.css';

const STAYS_MS = 15_000;

/**
 * "Nice, you did 20!" · What's next → · Keep going (docs/DAILY_PLAN.md). Rides over whatever is on screen when a step of
 * the plan was just done; going on with the next exercise, or 15 seconds, takes it away.
 */
export function PlanPopup() {
  useEffect(() => {
    const stop = onTracked(planEvent);
    return () => stop();
  }, []);
  const moment = usePlanMoment();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const seq = moment?.seq;
  const onPlan = pathname === PLAN_ROUTE;
  useEffect(() => {
    if (!seq) return;
    const t = setTimeout(() => closePlanMoment('faded'), onPlan ? 0 : STAYS_MS);
    return () => clearTimeout(t);
  }, [seq, onPlan]);
  if (!moment || onPlan) return null;
  return (
    <div className="plan-popup-layer">
      <div className="plan-popup" role="status" key={moment.seq} data-testid="plan-popup">
        <span className="plan-popup-burst" aria-hidden="true"><ConfettiBurst count={30} /></span>
        <span className="plan-popup-text">{moment.text}</span>
        <span className="plan-popup-actions">
          <button type="button" className="plan-popup-keep" onClick={() => closePlanMoment('keep')} data-testid="plan-popup-keep">{PLAN_COPY.keepGoing}</button>
          <button
            type="button"
            className="plan-popup-next"
            onClick={() => {
              closePlanMoment('next');
              navigate(PLAN_ROUTE);
            }}
            data-testid="plan-popup-next"
          >
            {PLAN_COPY.next} →
          </button>
        </span>
      </div>
    </div>
  );
}
