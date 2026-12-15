/**
 * "📚 Homework stack · N exercises" — the entry into the experimental homework stack
 * (pages/HomeworkStackPage.tsx; docs/HOMEWORK.md "Homework stack (experimental)"), on Home's homework card and
 * at the top of /homework. The rows below it stay: they are the old list, "By assignment".
 * Hidden when the stack is empty. Live from IndexedDB, offline.
 */
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { HOMEWORK_STACK_ICON, HOMEWORK_STACK_ROUTE, stackEntryLabel } from '@shared/homework/stack';
import { useSkipHandwriting } from '../settings/SkipHandwritingSetting';
import { useStackRevisions } from '../settings/StackRevisionsSetting';
import { stackCount } from '../../services/homeworkStack';
import '../../pages/HomeworkStackPage.css';

/** Exercises in the stack now (undefined while IndexedDB answers). */
export function useHomeworkStackCount(): number | undefined {
  const skipHandwriting = useSkipHandwriting();
  const revisions = useStackRevisions();
  return useLiveQuery(() => stackCount(skipHandwriting, revisions).catch(() => 0), [skipHandwriting, revisions]);
}

export function HomeworkStackEntry({ from, byAssignment = false }: { from: 'home' | 'homework'; byAssignment?: boolean }) {
  const count = useHomeworkStackCount();
  if (!count) return null;
  return (
    <div className="hw-stack-entry-row">
      <Link to={`${HOMEWORK_STACK_ROUTE}?from=${from}`} className="hw-stack-entry" data-testid="hw-stack-entry" aria-label={stackEntryLabel(count)}>
        <span className="hw-stack-entry-icon" aria-hidden="true">{HOMEWORK_STACK_ICON}</span>
        <span className="hw-stack-entry-main">
          <span data-testid="hw-stack-entry-label">{stackEntryLabel(count)}</span>
          <span className="hw-stack-entry-sub">All your homework lessons, one card at a time · experimental</span>
        </span>
        <span className="hw-stack-entry-go" aria-hidden="true">›</span>
      </Link>
      {byAssignment && (
        <Link to="/homework" className="hw-stack-by-assignment" data-testid="hw-stack-entry-by-assignment">By assignment ›</Link>
      )}
    </div>
  );
}
