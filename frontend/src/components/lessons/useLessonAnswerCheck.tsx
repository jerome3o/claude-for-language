/**
 * Everything a self-assessed exercise needs for Claude's answer check, in one hook so the exercise
 * views change by a few lines (TranslateExercise, ListenTranslateExercise):
 *   - `onFinal(text, source)` when the answer is final (typed submit / transcript final) → the check
 *     starts at once, when `answerCheckApplies` (an answer in Chinese);
 *   - `view(answer, speak, { offered, celebrated })` → Claude's slot, which the exercise puts LAST (below its
 *     buttons) so nothing he is reading moves when it lands: "Claude is checking…", then the card + 💬, a
 *     right verdict felt (unless the device already celebrated), and 🎤 Say the corrected version when
 *     Claude's fix is new (shared/lesson/feedback.ts); the card + 💬 is in a real run of one of his lessons the
 *     exercise's Claude thread (ExerciseClaude.tsx — his answer and the check ride with it), else the
 *     old inline "Ask about this" chat (a preview / the catalogue have no stored lesson);
 *   - `suggested` → the button to ring; `report(answer)` adds the check + every earlier try;
 *   - `retry()` keeps this try and clears the check; the exercise then shows its input again.
 */
import { useState, type ReactNode } from 'react';
import {
  answerCheckApplies, type AnswerCheckInput, type AnswerTry,
} from '@shared/lesson/answerCheck';
import type { ExerciseAnswer } from '@shared/lesson';
import { spokenCheckAnswer } from '@shared/cards/answer';
import { useAnswerCheck } from '../../hooks/useAnswerCheck';
import { AnswerCheckCard } from './AnswerCheckCard';
import { AskAboutAnswerSheet } from './AskAboutAnswerSheet';
import { exerciseAnswerOf, useExerciseClaude } from './ExerciseClaude';
import { LessonFeel, SayItAgain } from './LessonFeedback';
import { CardVerdict } from './CardVerdict';
import { stackSignalOf } from '@shared/homework/stack';
import { claudeVerdictMoment, sayAgainFix } from '@shared/lesson/feedback';
import { track } from '../../services/analytics';
import { InstantWhileChecking } from '../instantFeedback/InstantWhileChecking';
import { instantRequestOfAnswer } from '@shared/instant-feedback';
import type { InstantRequest } from '../../api/instantFeedback';

type Source = 'spoken' | 'edited' | 'typed';

export function useLessonAnswerCheck(ctx: {
  exerciseType: string;
  promptEn: string | null | undefined;
  modelAnswer: string;
  modelPinyin?: string | null;
  focus?: string;
  /** Free speaking: the task's useful words (hanzi) and the question played in Chinese. */
  hints?: string[];
  question?: string;
  /** 🔁 Try again: the exercise clears its answer and shows its input again. */
  onRetry: () => void;
}) {
  const { state, start, reset } = useAnswerCheck();
  const [input, setInput] = useState<AnswerCheckInput | null>(null);
  const [tries, setTries] = useState<AnswerTry[]>([]);
  const [asking, setAsking] = useState(false);
  const exerciseClaude = useExerciseClaude();

  function onFinal(text: string, source: Source | null | undefined) {
    if (!ctx.promptEn || !answerCheckApplies(ctx.exerciseType, text)) {
      setInput(null);
      reset();
      return;
    }
    const next: AnswerCheckInput = {
      prompt_en: ctx.promptEn,
      model_answer: ctx.modelAnswer,
      model_pinyin: ctx.modelPinyin ?? undefined,
      answer: spokenCheckAnswer(text, source),
      exercise_type: ctx.exerciseType,
      input: source ?? 'typed',
      focus: ctx.focus,
    };
    if (ctx.hints?.length) next.hints = ctx.hints;
    if (ctx.question) next.question_audio = ctx.question;
    setInput(next);
    // The instant pills he sees go to Claude, which reviews each (docs/INSTANT_FEEDBACK.md "Pills Claude sees").
    start(next, tries.length + 1, { instant: !!instantRequestOf(next) });
  }

  const check = state.status === 'done' ? state.check : null;

  /** Keep this try (with its check) and clear the card; the exercise re-opens its input. */
  function retry() {
    if (input) setTries((t) => [...t, { text: input.answer, input: input.input, ...(check ? { check } : {}) }]);
    track('lesson.answer_retry', { verdict: check?.verdict ?? 'none', exercise_type: ctx.exerciseType, try: tries.length + 1 });
    setInput(null);
    setAsking(false);
    reset();
    ctx.onRetry();
  }

  function report(answer: ExerciseAnswer): ExerciseAnswer {
    const out: ExerciseAnswer = { ...answer };
    if (check && input && answer.text && spokenCheckAnswer(answer.text, input.input) === input.answer) out.check = check;
    if (tries.length) out.tries = tries;
    return out;
  }

  function view(answer: string, speak: (text: string) => void, opts: { offered?: string | null; celebrated?: boolean } = {}): ReactNode {
    if (!input) return null;
    const moment = check ? claudeVerdictMoment(check.verdict) : null;
    const fix = check ? sayAgainFix(check.cleaned ?? check.corrected, answer, opts.offered ?? ctx.modelAnswer) : null;
    return (
      <div className="lesson-claude-slot lesson-feel-host" data-testid="lesson-claude-slot">
        {moment && <LessonFeel key={`${input.answer}:${check?.verdict}`} moment={moment} celebrated={opts.celebrated} />}
        {/* The stack's card wears Claude's verdict when nothing on the device judged it first (CardVerdict.tsx). */}
        <CardVerdict signal={check ? stackSignalOf(check.verdict) : null} />
        <AnswerCheckCard
          state={state}
          answer={answer}
          speak={speak}
          onRetry={retry}
          onAsk={() => (exerciseClaude ? exerciseClaude.ask('answer_check', exerciseAnswerOf(input.answer, check)) : setAsking(true))}
          askLabel={exerciseClaude ? '💬 Ask Claude' : undefined}
        />
        {/* Jev's instant read while Claude checks (docs/INSTANT_FEEDBACK.md): flags at once, never a verdict. */}
        <InstantWhileChecking
          request={instantRequestOf(input)}
          checking={state.status === 'checking'}
          done={state.status === 'done' && !state.local}
          claude={state.status === 'done' ? state.claude : null}
        />
        {fix && <SayItAgain key={fix} hanzi={fix} exerciseType={ctx.exerciseType} kind="fix" testId="lesson-say-fix" />}
        {asking && <AskAboutAnswerSheet input={input} check={check} onClose={() => setAsking(false)} />}
      </div>
    );
  }

  return {
    onFinal,
    view,
    report,
    retry,
    /** The button to ring (null while checking / without a check). */
    suggested: check?.suggested ?? null,
    /** Claude's verdict once it landed (the device's marks go on a right one, `answerMarks`). */
    verdict: check?.verdict ?? null,
    /** Claude's check is on its way (the self-check fills neither button meanwhile — shared/lesson/selfAssess.ts). */
    checking: state.status === 'checking',
    tries: tries.length,
  };
}

/** The instant-feedback request for an answer Claude is checking (null = an exercise type with no instant surface). */
export function instantRequestOf(input: AnswerCheckInput): InstantRequest | null {
  return instantRequestOfAnswer(input);
}
