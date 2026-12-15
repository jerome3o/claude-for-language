/**
 * `/homework-stack` — 📚 the homework stack (experimental; shared/homework/stack.ts, docs/HOMEWORK.md
 * "Homework stack (experimental)"): every open homework lesson's exercises in ONE pool, one per card, like
 * flashcards. Pick it up, do a card or two, put it down: every answer is saved at once (services/homeworkStack.ts)
 * and the stack resumes where it was.
 *
 * - No intros: a lesson's notes are not cards. "💡 Explain" on every card opens its explanation any time
 *   (the automatic offer after 2 misses is gone — Jerome saw it too often).
 * - A miss comes back 3–10 cards later (`stackRetryGap`; at the end when fewer remain); it is done once answered right.
 * - Counts at the top like the flashcards (`stackCounts`, `TriCounts`): blue new · red coming back · green revision.
 * - Revisions (green, "🔁 Revision"): up to "Revisions in the homework stack a day" exercises of the mini lesson
 *   revisions due join each study day; a lesson's revision whose cards are all right is recorded as one run of it.
 * - "Later ›" puts a card he can't do now at the bottom (no miss) — the way out offline / without a mic.
 * - A lesson whose every card is right is recorded as one run of it through the ordinary completion path,
 *   so the assignment completes and the tutor sees it as before.
 * - The card turns round when the exercise shows its answer side (the study card's flip) and wears the verdict:
 *   right = a small confetti burst from the card + the success feel; close = the nearly tick; wrong = a short shake +
 *   the miss feel (`StackCardFrame`, shared/homework/stack.ts `stackCardMoment`). Reduce motion: no turn / shake / burst.
 * Works offline: everything comes from the device; the exercises check themselves offline as in the player.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  exercisePoints,
  partPoints,
  typedInsteadOfHandwriting,
  type CustomLessonSpec,
  type ExerciseAnswer,
  type ExerciseAttempt,
  type LessonExercise,
} from '@shared/lesson';
import {
  laterStack,
  stackBackLine,
  stackCurrent,
  stackCounts,
  stackCountsLabel,
  stackExerciseKey,
  stackExplanation,
  stackLeftLabel,
  stackLessonDoneLine,
  stackLessonResult,
  stackRevisionDoneLine,
  STACK_REVISION_TAG,
  HOMEWORK_STACK_ICON,
  HOMEWORK_STACK_TITLE,
  STACK_CARD_FRONT,
  STACK_EMPTY_LINE,
  STACK_EMPTY_TITLE,
  NEW_STACK,
  stackAdvanceFeel,
  stackCardMoment,
  type StackCardFace,
  type StackCardSignal,
  type StackItem,
  type StackState,
} from '@shared/homework/stack';
import { verdictWrong } from '@shared/study/lessonRun';
import { ExerciseView } from '../components/ExerciseView';
import { LessonNoteCard } from '../components/lesson-exercises';
import { ExerciseClaudeProvider, useExerciseClaude } from '../components/lessons/ExerciseClaude';
import { TakeLockProvider, useTakeLock } from '../components/voice/TakeLock';
import { Confetti } from '../components/Confetti';
import { ConfettiBurst } from '../components/ConfettiBurst';
import { CardVerdictContext } from '../components/lessons/CardVerdict';
import { studyFeel } from '../services/studyFeel';
import { RESULT_STATE_ICON } from '@shared/study/resultState';
import { useLessonAudio } from '../hooks/useLessonAudio';
import { stopAllPlayback } from '../utils/audioPlayback';
import { readSkipHandwriting } from '../services/skipHandwriting';
import { readStackRevisions } from '../services/stackRevisions';
import { TriCounts } from '../components/QueueCountsHeader';
import {
  applyStackAnswer,
  openStack,
  recordStackLessonDone,
  saveStack,
  withoutLessonRows,
  type SavedHomeworkStack,
  type StackPool,
} from '../services/homeworkStack';
import { syncCustomLessons } from '../services/custom-lesson-study';
import { track } from '../services/analytics';
import './PracticePage.css';
import './StudyPage.css';
import '../components/StudyReader.css';
import './HomeworkStackPage.css';

export function HomeworkStackPage() {
  return (
    <TakeLockProvider backOwner="homework-stack-take">
      <HomeworkStack />
    </TakeLockProvider>
  );
}

/** A line about the card just answered, shown over the next one. */
type Flash = { kind: 'back' | 'done'; text: string } | null;

function HomeworkStack() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const from = params.get('from') === 'homework' ? 'homework' : 'home';
  const takeLock = useTakeLock();
  // "Skip handwriting": read once, as a lesson run does.
  const [skipHandwriting] = useState(readSkipHandwriting);
  // "Revisions in the homework stack a day": read once, as it opens.
  const [revisions] = useState(readStackRevisions);
  const [pool, setPool] = useState<StackPool | null>(null);
  const [resumed, setResumed] = useState(false);
  const [state, setState] = useState<StackState>(NEW_STACK);
  const saved = useRef<SavedHomeworkStack | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [explain, setExplain] = useState<{ lessonId: string; keys: string[] } | null>(null);
  const [answeredHere, setAnsweredHere] = useState(0);
  const exerciseStart = useRef(Date.now());
  // The card on top's showing (StackCardFrame): what it showed, so a self-assessed ✓ is felt as it goes.
  const cardFace = useRef<{ key: string; face: StackCardFace } | null>(null);
  // Completions and saves run one after another, in answer order.
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    void openStack(skipHandwriting, revisions).then((o) => {
      if (cancelled) return;
      saved.current = o.saved;
      setPool(o.pool);
      setState(o.saved.state);
      setResumed(o.resumed);
      exerciseStart.current = Date.now();
      track('homework_stack.open', {
        exercises: o.saved.state.queue.length,
        lessons: new Set(o.pool.items.filter((i) => o.saved.state.queue.includes(i.key)).map((i) => i.lesson_id)).size,
        revisions: stackCounts(o.saved.state, o.pool.items).revision,
        resumed: o.resumed,
        from,
      });
    });
    return () => { cancelled = true; };
  }, [skipHandwriting, revisions, from]);

  const itemsByKey = useMemo(() => new Map((pool?.items ?? []).map((i) => [i.key, i])), [pool]);
  // One spec over every card (in pool order) for the lesson audio prefetch: current card first.
  const audioSpec = useMemo<CustomLessonSpec>(() => ({
    title: HOMEWORK_STACK_TITLE,
    sections: (pool?.items ?? []).map((it) => {
      const ex = pool?.lessons.get(it.lesson_id)?.spec.sections[it.section]?.exercises[it.index];
      return { title: '', exercises: ex ? [ex] : [] };
    }),
  }), [pool]);
  const currentKey = stackCurrent(state);
  const current: StackItem | null = currentKey ? itemsByKey.get(currentKey) ?? null : null;
  const lesson = current ? pool?.lessons.get(current.lesson_id) ?? null : null;
  const rawExercise: LessonExercise | null = current && lesson ? lesson.spec.sections[current.section]?.exercises[current.index] ?? null : null;
  const exercise = rawExercise && skipHandwriting ? typedInsteadOfHandwriting(rawExercise) : rawExercise;
  const flatIndex = current && pool ? pool.items.indexOf(current) : 0;
  // One showing of the card on top (a missed card come back is a new showing).
  const cardKey = current ? `${current.key}-${state.answered}-${state.queue.length}` : '';
  const { speak, cancelPending } = useLessonAudio(audioSpec, Math.max(0, flatIndex), 'homework_stack');
  useEffect(() => () => stopAllPlayback('left'), []);

  const explainKeys = useMemo(
    () => (current && lesson ? stackExplanation(lesson.spec, current.section, current.index) : []),
    [current, lesson],
  );

  const leave = () => navigate(-1);
  const guarded = (fn: () => void) => (takeLock ? takeLock.guardLeave(fn) : fn());

  function moveOn() {
    cancelPending();
    stopAllPlayback('moved_on');
    exerciseStart.current = Date.now();
  }

  function advance(correct: boolean | null, answer?: ExerciseAnswer) {
    const s = saved.current;
    if (!current || !exercise || !pool || !s) return;
    if (takeLock && !takeLock.mayProceed()) {
      takeLock.stop('advance');
      return;
    }
    const maxPoints = exercisePoints(exercise);
    const points = Math.min(partPoints(answer) ?? (correct ? maxPoints : 0), maxPoints);
    const wrong = correct !== null && verdictWrong(correct, points, maxPoints);
    const row: ExerciseAttempt = {
      section: current.section,
      index: current.index,
      type: current.type,
      correct,
      points: correct === null ? 0 : points,
      max_points: correct === null ? 0 : maxPoints,
      duration_ms: Date.now() - exerciseStart.current,
      ...(answer ? { answer } : {}),
    };
    const again = s.state.missed.includes(current.key);
    const face = cardFace.current?.key === cardKey ? cardFace.current.face : STACK_CARD_FRONT;
    studyFeel(stackAdvanceFeel(face, wrong ? false : correct));
    const { saved: next, answer: res } = applyStackAnswer(s, pool.items, current, row, !wrong);
    let after = next;
    // The source this answer finished: a homework lesson, or a lesson's revision (green cards).
    const doneSource = res.completed;
    const doneItem = doneSource ? pool.items.find((i) => i.source_id === doneSource) ?? null : null;
    const doneLesson = doneItem ? pool.lessons.get(doneItem.lesson_id) ?? null : null;
    const doneRows = doneSource ? next.rows[doneSource] ?? [] : [];
    if (doneSource && doneLesson) after = withoutLessonRows(next, doneSource);
    saved.current = after;
    setState(after.state);
    setAnsweredHere((n) => n + 1);
    moveOn();
    if (wrong) setFlash({ kind: 'back', text: `↻ ${stackBackLine(res.back_in ?? 0, res.at_end)}` });
    else if (doneLesson && doneItem?.revision) setFlash({ kind: 'done', text: stackRevisionDoneLine(doneLesson.title, stackLessonResult(doneRows, '').outcome) });
    else if (doneLesson) setFlash({ kind: 'done', text: stackLessonDoneLine(doneLesson.title) });
    else setFlash(null);
    track('homework_stack.answer', { exercise_type: current.type, right: !wrong, again, revision: current.revision, left: after.state.queue.length, lesson_done: !!doneLesson });
    // Saved at once; a finished lesson is recorded as its own run first (then its rows leave the stack).
    chain.current = chain.current.then(async () => {
      if (doneLesson && doneSource) {
        const outcome = await recordStackLessonDone(doneLesson, doneRows, next.started[doneSource], skipHandwriting, pool.revisionKeys.get(doneSource) ?? null);
        if (!outcome && saved.current) {
          // Not recorded: its answers stay in the stack (the lesson is still there next time).
          saved.current = {
            ...saved.current,
            rows: { ...saved.current.rows, [doneSource]: doneRows },
            started: { ...saved.current.started, [doneSource]: next.started[doneSource] ?? new Date().toISOString() },
          };
        } else if (navigator.onLine) {
          void syncCustomLessons().catch(() => undefined);
        }
      }
      if (saved.current) await saveStack(saved.current);
    });
  }

  function later() {
    const s = saved.current;
    if (!current || !s) return;
    const st = laterStack(s.state, current.key);
    saved.current = { ...s, state: st };
    setState(st);
    setFlash({ kind: 'back', text: '↓ Put to the bottom of the stack' });
    moveOn();
    chain.current = chain.current.then(() => (saved.current ? saveStack(saved.current) : undefined));
  }

  /** 💡 Explain: the notes that explain the card on top (its own lesson's). */
  function openExplain() {
    if (!current || !lesson || explainKeys.length === 0) return;
    setExplain({ lessonId: lesson.id, keys: explainKeys });
    track('homework_stack.explain', { trigger: 'button', action: 'opened' });
  }

  if (!pool) return <div className="study-fullscreen" />;

  const left = state.queue.length;
  const counts = stackCounts(state, pool.items);
  const isRevision = !!current?.revision;
  const activeBucket = !current ? null : state.missed.includes(current.key) ? 'again' : isRevision ? 'review' : 'new';
  const claudeTarget = current && lesson && exercise
    ? { lessonId: lesson.id, lessonTitle: lesson.title, exerciseKey: stackExerciseKey(current.key), exerciseType: exercise.type }
    : null;

  return (
    <ExerciseClaudeProvider target={claudeTarget}>
      <div className="study-fullscreen hw-stack" data-testid="homework-stack">
        <div className="study-topbar">
          <span className="study-topbar-label hw-stack-topbar-label">
            <span aria-hidden="true">{HOMEWORK_STACK_ICON}</span>
            {current ? (
              <TriCounts fresh={counts.new} again={counts.missed} review={counts.revision} active={activeBucket} label={stackCountsLabel(counts)} testId="hw-stack-counts" />
            ) : (
              <span>{HOMEWORK_STACK_TITLE}</span>
            )}
          </span>
          <div className="study-topbar-controls">
            {current && <span className="hw-stack-left" data-testid="hw-stack-left">{stackLeftLabel(left)}</span>}
            {claudeTarget && <StackAskClaude />}
            <button className="study-close-btn" onClick={() => guarded(leave)} aria-label="Close the stack" data-testid="hw-stack-close">✕</button>
          </div>
        </div>

        <div className="study-card-content study-reader-content hw-stack-content">
          {resumed && answeredHere === 0 && current && (
            <div className="lesson-resume-line hw-stack-resume" data-testid="hw-stack-resumed">
              <span>Picking up where you left off · {stackLeftLabel(left)}</span>
            </div>
          )}
          {flash && current && (
            <div className={`hw-stack-flash hw-stack-flash-${flash.kind}`} role="status" data-testid="hw-stack-flash">{flash.text}</div>
          )}
          {current && lesson && exercise ? (
            <StackCardFrame
              key={cardKey}
              itemKey={current.key}
              onFace={(face) => { cardFace.current = { key: cardKey, face }; }}
              head={(
                <>
                  <span className="hw-stack-source" lang="zh" data-testid="hw-stack-source">{lesson.icon || lesson.spec.icon || '🎓'} {lesson.title}</span>
                  {state.missed.includes(current.key) ? (
                    <span className="hw-stack-again" data-testid="hw-stack-again">🔁 Back again</span>
                  ) : isRevision ? (
                    <span className="hw-stack-revision" data-testid="hw-stack-revision">{STACK_REVISION_TAG}</span>
                  ) : null}
                </>
              )}
            >
              <div className="practice-page" style={{ padding: 0, minHeight: 'auto' }}>
                <ExerciseView
                  exercise={exercise}
                  speak={speak}
                  focus={lesson.title}
                  onDone={advance}
                />
              </div>
              <div className="hw-stack-tools">
                {explainKeys.length > 0 && (
                  <button type="button" className="hw-stack-tool" onClick={openExplain} data-testid="hw-stack-explain">💡 Explain</button>
                )}
                {left > 1 && (
                  <button type="button" className="hw-stack-tool" onClick={() => guarded(later)} data-testid="hw-stack-later">Later ›</button>
                )}
              </div>
            </StackCardFrame>
          ) : (
            <div className="practice-page center hw-stack-empty" style={{ minHeight: 'auto' }} data-testid="hw-stack-empty">
              {answeredHere > 0 && <Confetti />}
              <div className="done-emoji">{HOMEWORK_STACK_ICON}</div>
              <h2>{STACK_EMPTY_TITLE}</h2>
              {flash?.kind === 'done' && <p className="lesson-end-line" data-testid="hw-stack-flash">{flash.text}</p>}
              <p className="text-light">{STACK_EMPTY_LINE}</p>
              <div className="exercise-actions" style={{ padding: '0 1rem 1rem' }}>
                <Link to="/homework" className="practice-btn" data-testid="hw-stack-by-assignment">By assignment ›</Link>
                <button className="practice-btn primary" onClick={leave} data-testid="hw-stack-done">Done</button>
              </div>
            </div>
          )}
        </div>

        {explain && (
          <ExplainSheet
            lessonTitle={pool.lessons.get(explain.lessonId)?.title ?? ''}
            spec={pool.lessons.get(explain.lessonId)?.spec ?? null}
            keys={explain.keys}
            speak={speak}
            onClose={() => setExplain(null)}
          />
        )}
      </div>
    </ExerciseClaudeProvider>
  );
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * One showing of the card on top (keyed by it, so every card starts fresh and nothing carries over or queues up).
 * The exercise inside tells it what it showed (components/lessons/CardVerdict.tsx): the card turns round once — the
 * study card's flip (`study-face-flip`) — and wears the FIRST verdict: its colour + icon (✓ ≈ ✗), a small burst and
 * the success feel when right, the nearly tick when close, a short shake + the miss feel when wrong
 * (shared/homework/stack.ts `stackCardMoment`). Nothing waits on it: Continue / Got it move on at once.
 */
function StackCardFrame({ itemKey, head, onFace, children }: {
  itemKey: string;
  head: ReactNode;
  onFace: (face: StackCardFace) => void;
  children: ReactNode;
}) {
  const [reduce] = useState(prefersReducedMotion);
  const [face, setFace] = useState<StackCardFace>(STACK_CARD_FRONT);
  const faceRef = useRef<StackCardFace>(STACK_CARD_FRONT);
  const [turn, setTurn] = useState(false);
  const [shake, setShake] = useState(false);
  const [burst, setBurst] = useState(0);
  const onFaceRef = useRef(onFace);
  onFaceRef.current = onFace;
  const report = useCallback((signal: StackCardSignal) => {
    const m = stackCardMoment(faceRef.current, signal, reduce);
    if (m.face === faceRef.current) return;
    faceRef.current = m.face;
    setFace(m.face);
    onFaceRef.current(m.face);
    if (m.flip) setTurn(true);
    if (m.shake) setShake(true);
    if (m.confetti > 0) setBurst(m.confetti);
    studyFeel(m.feel);
  }, [reduce]);
  const verdict = face.verdict;
  return (
    <div className={`hw-stack-card-shell${shake ? ' is-shaking' : ''}`}>
      <div
        className={`hw-stack-card${turn ? ' study-face-flip' : ''}${verdict ? ` is-${verdict}` : ''}`}
        data-testid="hw-stack-card"
        data-key={itemKey}
        data-face={face.flipped ? 'answer' : 'question'}
        data-verdict={verdict ?? ''}
      >
        <div className="hw-stack-card-head">
          {head}
          {verdict && (
            <span className={`hw-stack-verdict is-${verdict}`} aria-hidden="true" data-testid="hw-stack-verdict">{RESULT_STATE_ICON[verdict]}</span>
          )}
        </div>
        <CardVerdictContext.Provider value={report}>{children}</CardVerdictContext.Provider>
        {burst > 0 && (
          <span className="hw-stack-card-burst">
            <ConfettiBurst count={burst} testId="hw-stack-burst" />
          </span>
        )}
      </div>
    </div>
  );
}

/** 💬 Ask Claude about the card on top (its own lesson's exercise thread). */
function StackAskClaude() {
  const claude = useExerciseClaude();
  if (!claude) return null;
  return (
    <button type="button" className="lesson-ask-claude" onClick={() => claude.ask('toolbar')} aria-label="Ask Claude about this exercise" title="Ask Claude about this exercise" data-testid="hw-stack-ask-claude">
      💬
    </button>
  );
}

/** The lesson's explanation (its notes), one at a time, in a sheet over the card. */
function ExplainSheet({ lessonTitle, spec, keys, speak, onClose }: {
  lessonTitle: string;
  spec: CustomLessonSpec | null;
  keys: string[];
  speak: (text: string) => void;
  onClose: () => void;
}) {
  const [at, setAt] = useState(0);
  const notes = keys
    .map((k) => {
      const m = /^s(\d+)e(\d+)$/.exec(k);
      const ex = m ? spec?.sections[Number(m[1])]?.exercises[Number(m[2])] : undefined;
      return ex && ex.type === 'note' ? ex : null;
    })
    .filter((n): n is Extract<LessonExercise, { type: 'note' }> => !!n);
  const note = notes[Math.min(at, notes.length - 1)];
  return (
    <div className="modal-overlay hw-stack-sheet-overlay" onClick={onClose}>
      <div className="modal hw-stack-sheet" role="dialog" aria-label="Explanation" data-testid="hw-stack-explain-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="hw-stack-sheet-head">
          <span className="hw-stack-sheet-kicker" lang="zh">💡 {lessonTitle}{notes.length > 1 ? ` · ${at + 1} / ${notes.length}` : ''}</span>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close the explanation">✕</button>
        </div>
        {note && (
          <LessonNoteCard
            key={at}
            title={note.title}
            body={note.body}
            sentences={note.sentences}
            patterns={note.patterns}
            speak={speak}
            onNext={() => (at + 1 < notes.length ? setAt(at + 1) : onClose())}
          />
        )}
        <div className="modal-actions sheet-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose} data-testid="hw-stack-explain-close">Back to the card</button>
        </div>
      </div>
    </div>
  );
}
