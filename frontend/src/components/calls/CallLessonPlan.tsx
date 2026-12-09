/**
 * 📋 This lesson (shared/calls/lessonPlan.ts, docs/VIDEO_CALLS.md "📋 This lesson"): the top-bar chip
 * both people see ("📋 This lesson 1/3", "📋 1/3" on a phone) and the small panel it opens — the
 * lesson's checklist (🔢 Numbers, 🧭 a directions game, 📞 Book a table by phone). Tapping an item starts
 * its activity for both (Directions opens the picker); an item ticks itself when its activity is
 * finished (the room does it) and either person can tick / untick by hand.
 *
 * Like the 🎯 goals it is a per-device panel over the stage, never a stage tile, and it sits in its
 * own error boundary: a failure here hides the checklist, never the call.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  LESSON_PLAN_EXTRAS_LABEL,
  LESSON_PLAN_INTRO,
  LESSON_PLAN_SOON_LABEL,
  LESSON_PLAN_TICK_LABEL,
  LESSON_PLAN_TITLE,
  LESSON_PLAN_UNTICK_LABEL,
  lessonPlanChipAria,
  lessonPlanItemCaption,
  lessonPlanProgress,
  lessonPlanSections,
  lessonPlanTap,
  type LessonPlan,
  type LessonPlanAction,
  type LessonPlanItem,
} from '@shared/calls';
import './CallLessonPlan.css';

/** A failure in the checklist hides it; the call carries on. */
export class LessonPlanBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[call] the lesson checklist failed:', error, info.componentStack);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function LessonPlanChip({ plan, open, onToggle, flash }: { plan: LessonPlan | null; open: boolean; onToggle: () => void; flash: boolean }) {
  const p = lessonPlanProgress(plan);
  if (p.total === 0) return null;
  const done = p.done === p.total;
  return (
    <button
      type="button"
      className={`call-plan-chip${done ? ' done' : ''}${flash ? ' flash' : ''}`}
      onClick={onToggle}
      aria-expanded={open}
      aria-label={lessonPlanChipAria(plan)}
      title="Things to do this lesson"
      data-testid="lesson-plan-chip"
    >
      <span aria-hidden="true">📋</span>
      <span className="call-plan-chip-words"> This lesson</span> {p.done}/{p.total}
    </button>
  );
}

interface PanelProps {
  plan: LessonPlan;
  /** This app can start that activity id (the numbers game is "coming soon" until it can). */
  has: (activityId: string) => boolean;
  /** The id of the activity running now (its item says "▶ Playing"). */
  runningActivity: string | null;
  onStart: (item: LessonPlanItem, activityId: string) => void;
  onDirections: (item: LessonPlanItem) => void;
  onAction: (a: LessonPlanAction) => void;
  onClose: () => void;
}

function PlanRow({ item, i, props }: { item: LessonPlanItem; i: number; props: PanelProps }) {
  const tap = lessonPlanTap(item, { has: props.has, directions: true });
  const running =
    !!props.runningActivity &&
    (item.activity_ids.includes(props.runningActivity) || (!!item.activity_prefix && props.runningActivity.startsWith(item.activity_prefix)));
  const disabled = tap.kind === 'soon' || tap.kind === 'web_only';
  const go = () => {
    if (tap.kind === 'start') props.onStart(item, tap.activity_id);
    else if (tap.kind === 'directions') props.onDirections(item);
  };
  return (
    <li className={`call-plan-item${item.done ? ' done' : ''}`} data-testid={`lesson-plan-item-${item.id}`} data-done={item.done ? '1' : '0'}>
      <button
        type="button"
        className="call-plan-mark"
        onClick={() => props.onAction({ kind: item.done ? 'untick' : 'tick', id: item.id })}
        aria-label={`${item.done ? LESSON_PLAN_UNTICK_LABEL : LESSON_PLAN_TICK_LABEL}: ${item.title}`}
        title={item.done ? LESSON_PLAN_UNTICK_LABEL : LESSON_PLAN_TICK_LABEL}
        data-testid={`lesson-plan-tick-${item.id}`}
      >
        <span className="call-plan-mark-dot" aria-hidden="true">{item.done ? '✓' : ''}</span>
      </button>
      <button type="button" className="call-plan-start" onClick={go} disabled={disabled} data-testid={`lesson-plan-start-${item.id}`} data-index={i}>
        <span className="call-plan-emoji" aria-hidden="true">{item.emoji}</span>
        <span className="call-plan-text">
          <span className="call-plan-title">
            {item.title} <span className="call-plan-zh" lang="zh">{item.title_zh}</span>
          </span>
          <span className="call-plan-caption">
            {item.done ? lessonPlanItemCaption(item) : running ? '▶ Playing now' : tap.kind === 'soon' ? `${item.note} · ${LESSON_PLAN_SOON_LABEL}` : lessonPlanItemCaption(item)}
          </span>
        </span>
        {!disabled && !item.done && <span className="call-plan-go" aria-hidden="true">▸</span>}
      </button>
    </li>
  );
}

export function LessonPlanPanel(props: PanelProps) {
  const p = lessonPlanProgress(props.plan);
  const sections = lessonPlanSections(props.plan);
  return (
    <section className="call-plan-panel" aria-label="This lesson" data-testid="lesson-plan-panel">
      <header className="call-goals-header">
        <h2>
          {LESSON_PLAN_TITLE} <span className="call-plan-count">{p.done}/{p.total}</span>
        </h2>
        <button type="button" className="call-goals-close" onClick={props.onClose} aria-label="Close this lesson’s list" data-testid="lesson-plan-close">✕</button>
      </header>
      <p className="call-goals-intro">{LESSON_PLAN_INTRO}</p>
      <ol className="call-plan-list">
        {sections.core.map((item, i) => (
          <PlanRow key={item.id} item={item} i={i} props={props} />
        ))}
      </ol>
      {sections.extras.length > 0 && (
        <>
          <h3 className="call-plan-extras">{LESSON_PLAN_EXTRAS_LABEL}</h3>
          <ul className="call-plan-list" data-testid="lesson-plan-extras">
            {sections.extras.map((item, i) => (
              <PlanRow key={item.id} item={item} i={sections.core.length + i} props={props} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
