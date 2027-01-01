/**
 * "📚 Homework stack · N exercises" — the entry into the experimental homework stack
 * (pages/HomeworkStackPage.tsx; docs/HOMEWORK.md "Homework stack (experimental)"), on Home's homework card and
 * at the top of /homework. The rows below it stay: they are the old list, "By assignment".
 * With levels set (shared/homework/priorities.ts) its line says what comes first and how many are set aside; on
 * /homework a button puts those back. Hidden when the stack is empty. Live from IndexedDB, offline.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { HOMEWORK_STACK_ICON, HOMEWORK_STACK_ROUTE, stackBringBackLabel, stackEntryLabel, stackPriorityLine, type StackSummary } from '@shared/homework/stack';
import { useSkipHandwriting } from '../settings/SkipHandwritingSetting';
import { useStackRevisions } from '../settings/StackRevisionsSetting';
import { bringBackSetAside, loadStackSummary } from '../../services/homeworkStack';
import { track } from '../../services/analytics';
import '../../pages/HomeworkStackPage.css';

const EMPTY: StackSummary = { count: 0, high: 0, set_aside: 0 };

/** What the stack holds now (undefined while IndexedDB answers). */
export function useHomeworkStackSummary(): StackSummary | undefined {
  const skipHandwriting = useSkipHandwriting();
  const revisions = useStackRevisions();
  return useLiveQuery(() => loadStackSummary(skipHandwriting, revisions).catch(() => EMPTY), [skipHandwriting, revisions]);
}

export function HomeworkStackEntry({ from, byAssignment = false }: { from: 'home' | 'homework'; byAssignment?: boolean }) {
  const summary = useHomeworkStackSummary();
  const setAside = from === 'homework' ? summary?.set_aside ?? 0 : 0;
  if (!summary || (!summary.count && !setAside)) return null;
  const { count } = summary;
  return (
    <div className="hw-stack-entry-row">
      {count > 0 && <Link to={`${HOMEWORK_STACK_ROUTE}?from=${from}`} className="hw-stack-entry" data-testid="hw-stack-entry" aria-label={stackEntryLabel(count)}>
        <span className="hw-stack-entry-icon" aria-hidden="true">{HOMEWORK_STACK_ICON}</span>
        <span className="hw-stack-entry-main">
          <span data-testid="hw-stack-entry-label">{stackEntryLabel(count)}</span>
          <span className="hw-stack-entry-sub" data-testid="hw-stack-entry-sub">{stackPriorityLine(summary) ?? 'All your homework lessons, one card at a time · experimental'}</span>
        </span>
        <span className="hw-stack-entry-go" aria-hidden="true">›</span>
      </Link>}
      {setAside > 0 && <BringBack count={setAside} />}
      {byAssignment && (
        <Link to="/homework" className="hw-stack-by-assignment" data-testid="hw-stack-entry-by-assignment">By assignment ›</Link>
      )}
    </div>
  );
}

/** "Bring back N set-aside exercises": they go to the end of the stack. Needs a connection. */
function BringBack({ count }: { count: number }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const onClick = () => {
    setState('busy');
    void bringBackSetAside()
      .then(() => {
        track('homework_stack.bring_back', { exercises: count });
        setState('idle');
      })
      .catch(() => setState('failed'));
  };
  return (
    <>
      <button type="button" className="hw-stack-by-assignment hw-stack-bring-back" data-testid="hw-stack-bring-back" disabled={state === 'busy'} onClick={onClick}>
        {state === 'busy' ? 'Bringing them back…' : stackBringBackLabel(count)}
      </button>
      {state === 'failed' && <p className="hw-muted" role="alert">Couldn&rsquo;t bring them back. Check your connection and try again.</p>}
    </>
  );
}
