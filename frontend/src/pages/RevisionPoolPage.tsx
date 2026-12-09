/**
 * `/revision` (and `/revision?round=more`) — 🔁 Today's revision: the mini lesson revisions due,
 * pooled into one time-boxed run (shared/study/revisionPool.ts; docs/STUDY_SESSION.md "Today's revision
 * (pooled, time-boxed)"). Home's card has ONE row for it ("🔁 Today's revision · 3 lessons · ~20 min").
 *
 * The box's questions are interleaved across its lessons (each with its context note, each titled with
 * its lesson) and played by the ordinary lesson player as one run — saved after every exercise with its
 * plan (✕ keeps it: ▶ Continue next time, another day too), the retry round at the end. The end records
 * every lesson's share as that lesson's own completion (done for good / back in a week, unchanged), then
 * says so: "Today's revision done 🎉" with each lesson's outcome, and "▶ Another round" while more wait.
 * Works offline: everything comes from the device.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { skippedHandwritingRows } from '@shared/lesson';
import {
  poolFinishLines,
  poolLessonEndLine,
  poolSourceOf,
  REVISION_POOL_ICON,
  REVISION_POOL_RUN_ID,
  REVISION_POOL_TITLE,
  type PoolLessonResult,
  type RevisionPoolPlan,
} from '@shared/study/revisionPool';
import { StudyCustomLesson } from '../components/StudyCustomLesson';
import { useHomeworkItems } from '../components/homework/useHomeworkItems';
import { useSkipHandwriting } from '../components/settings/SkipHandwritingSetting';
import { readRevisionBoxMinutes } from '../services/revisionBox';
import { coveredLessons, loadPoolState, poolLessonOf, poolPlanFor, recordPoolCompletion, waitingAfter, type PoolState } from '../services/revisionPool';
import { syncCustomLessons } from '../services/custom-lesson-study';
import { track } from '../services/analytics';
import { db } from '../db/database';
import './StudyPage.css';
import './RevisionPoolPage.css';

export function RevisionPoolPage() {
  // A new round remounts the page (a fresh plan, a fresh player).
  const location = useLocation();
  return <RevisionPool key={location.search} />;
}

function RevisionPool() {
  const [params] = useSearchParams();
  const round: 'today' | 'more' = params.get('round') === 'more' ? 'more' : 'today';
  const navigate = useNavigate();
  const items = useHomeworkItems();
  const skipHandwriting = useSkipHandwriting();
  const [minutes] = useState(readRevisionBoxMinutes);
  // Decided once, when the page opens: finishing a lesson mid-run doesn't change what is played.
  const [opened, setOpened] = useState<{ state: PoolState; plan: RevisionPoolPlan | null; waiting: number } | null>(null);
  const [results, setResults] = useState<PoolLessonResult[] | null>(null);

  useEffect(() => {
    if (!items || opened) return;
    let cancelled = false;
    void (async () => {
      let state = await loadPoolState(coveredLessons(items.todo), skipHandwriting);
      // A saved run whose lessons are all gone from the device can't continue.
      if (state.saved?.pool && poolLessonOf(state, state.saved.pool, skipHandwriting).parts.length === 0) {
        await db.lessonRuns.delete(REVISION_POOL_RUN_ID).catch(() => undefined);
        state = { ...state, saved: null };
      }
      let plan = poolPlanFor(state, minutes || 20, round);
      // Nothing on this device yet (opened from a link before the first sync): fetch the lessons once.
      if (!plan && navigator.onLine) {
        await syncCustomLessons().catch(() => undefined);
        if (cancelled) return;
        state = await loadPoolState(coveredLessons(items.todo), skipHandwriting);
        plan = poolPlanFor(state, minutes || 20, round);
      }
      if (cancelled) return;
      const waiting = plan ? waitingAfter(state, minutes || 20, plan) : 0;
      setOpened({ state, plan, waiting });
      if (plan) {
        const { parts } = poolLessonOf(state, plan, skipHandwriting);
        const questions = parts.reduce((n, p) => n + (p.keys?.length ?? 0), 0);
        track('revision_pool.start', { lessons: parts.length, questions, box_min: minutes, round: plan.round, resumed: !!state.saved });
      }
    })();
    return () => { cancelled = true; };
  }, [items, opened, skipHandwriting, minutes, round]);

  const built = useMemo(() => (opened?.plan ? poolLessonOf(opened.state, opened.plan, skipHandwriting) : null), [opened, skipHandwriting]);
  const exit = () => navigate(-1);

  if (!opened) return <div className="study-fullscreen" />;
  if (!opened.plan || !built || built.parts.length === 0) {
    return (
      <div className="study-fullscreen">
        <div className="study-topbar">
          <span className="study-topbar-label">{REVISION_POOL_TITLE}</span>
          <div className="study-topbar-controls">
            <button className="study-close-btn" onClick={exit} aria-label="Close">✕</button>
          </div>
        </div>
        <div className="study-card-content" style={{ textAlign: 'center', padding: '2rem 1rem' }} data-testid="revision-pool-empty">
          <div style={{ fontSize: '3rem' }}>✓</div>
          <h2>Nothing to revise right now</h2>
          <p className="text-light">Revisions come back a week after a lesson with a mistake.</p>
          <button className="btn btn-primary" style={{ minHeight: 44 }} onClick={exit}>Back</button>
        </div>
      </div>
    );
  }

  const { plan, waiting } = opened;
  const { parts, build } = built;
  const titleOf = new Map(parts.map((p) => [p.lesson_id, p.title]));
  const finish = poolFinishLines(plan.round, waiting);

  const doneView = results ? (
    <div className="revision-pool-done" data-testid="revision-pool-done">
      <div className="done-emoji">{REVISION_POOL_ICON}</div>
      <h2 data-testid="revision-pool-title">{finish.title}</h2>
      <p className="lesson-end-line" data-testid="revision-pool-line">{finish.line}</p>
      <ul className="revision-pool-results">
        {results.map((r) => (
          <li key={r.lesson_id} data-testid="revision-pool-result" className={r.outcome.missed.length === 0 ? 'is-done' : ''}>
            <span className="revision-pool-result-mark" aria-hidden="true">{r.outcome.missed.length === 0 ? '✓' : '🔁'}</span>
            <span className="revision-pool-result-main">
              <span className="revision-pool-result-title" lang="zh">{titleOf.get(r.lesson_id) ?? ''}</span>
              <span className="revision-pool-result-line">{poolLessonEndLine(r.outcome)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  ) : (
    <p className="text-light" role="status">Saving your revision…</p>
  );

  const doneActions = (
    <>
      {waiting > 0 && results && (
        <button className="practice-btn" onClick={() => navigate('/revision?round=more', { replace: true })} data-testid="revision-pool-more">
          ▶ Another round
        </button>
      )}
      <button className="practice-btn primary" onClick={exit} data-testid="lesson-done">Done</button>
    </>
  );

  return (
    <StudyCustomLesson
      lesson={{ title: REVISION_POOL_TITLE, icon: REVISION_POOL_ICON, spec: build.spec }}
      lessonId={REVISION_POOL_RUN_ID}
      revisionKeys={null}
      source="revision_pool"
      header={{ kicker: `${parts.length} ${parts.length === 1 ? 'lesson' : 'lessons'} · mixed`, topLabel: REVISION_POOL_TITLE }}
      runExtra={{ pool: plan }}
      sectionEveryStep
      claudeTargetOf={(key) => {
        const src = poolSourceOf(build.sources, key);
        const ex = src ? parts.find((p) => p.lesson_id === src.lesson_id)?.spec.sections[src.section]?.exercises[src.index] : undefined;
        return src && ex ? { lessonId: src.lesson_id, lessonTitle: titleOf.get(src.lesson_id) ?? '', exerciseKey: src.key, exerciseType: ex.type } : null;
      }}
      focusOf={(key) => titleOf.get(poolSourceOf(build.sources, key)?.lesson_id ?? '') ?? REVISION_POOL_TITLE}
      doneView={doneView}
      doneActions={doneActions}
      onComplete={async ({ attempt, recordings }) => {
        const out = await recordPoolCompletion(build, parts, attempt, recordings, (part) =>
          skipHandwriting ? skippedHandwritingRows(part.spec, part.keys) : []
        );
        setResults(out);
        track('revision_pool.finish', {
          lessons: out.length,
          questions: out.reduce((n, r) => n + r.outcome.keys.length, 0),
          right_first_time: out.filter((r) => r.outcome.missed.length === 0).length,
          minutes: Math.round(attempt.duration_ms / 60_000),
          round: plan.round,
        });
        if (navigator.onLine) void syncCustomLessons().catch(() => {});
      }}
      onEnd={exit}
    />
  );
}
