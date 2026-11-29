/**
 * The instant-feedback line (docs/INSTANT_FEEDBACK.md): Jev's ~0.1 s read of what he said, as chips + the next step —
 * never a verdict. The rules (route → chips, when to offer ✨ Say it better / the Coach, "Clear · checking…") are the
 * shared `instantView` (shared/instant-feedback); Lab `InstantFeedbackLine` in ui/study/InstantFeedbackViews.kt.
 *
 *   ✓ Natural  (💬 Coach)                                       (clean: no buttons, a small pill to the Coach)
 *   ≈ Could be more natural   [✨ Say it better] [Open in Coach]  (flagged)
 *   Clear                     [✨ Say it better] [Open in Coach]  (unsure)
 *
 * ✨ Say it better = Claude's minimal rewrite of HIS sentence + one line why (the sentence-making fix path,
 * `POST /api/lessons/sentence-fix`, cached), then ▶ + 🎤 Say it to practise it (PractiseSentence). Offline / no key /
 * a failure → the line is simply not shown.
 */
import { useEffect, useRef, useState } from 'react';
import {
  INSTANT_COACH_LABEL, INSTANT_COACH_PILL_LABEL, INSTANT_SAY_BETTER_LABEL, instantFixProblem, instantView,
  type InstantResult, type InstantSurface,
} from '@shared/instant-feedback';
import type { SentenceFix } from '@shared/lesson/sentenceCheck';
import { getInstantFeedback, instantKey, type InstantRequest, type InstantResponse } from '../../api/instantFeedback';
import { fixMadeSentence } from '../../api/lessonPractice';
import { PractiseSentence } from '../coach/PractiseSentence';
import { track } from '../../services/analytics';
import './InstantFeedbackLine.css';

export type InstantState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; response: InstantResponse }
  | { status: 'none' };

/** The instant read of `request` (null = don't ask). Asked once per distinct request; never throws. */
export function useInstantFeedback(request: InstantRequest | null, enabled = true): InstantState {
  const key = request && enabled ? instantKey(request) : null;
  const [state, setState] = useState<{ key: string | null; value: InstantState }>({ key: null, value: { status: 'idle' } });
  const req = useRef(request);
  req.current = request;
  useEffect(() => {
    if (!key || !req.current) return;
    let live = true;
    setState({ key, value: { status: 'loading' } });
    void getInstantFeedback(req.current).then((response) => {
      if (live) setState({ key, value: response ? { status: 'done', response } : { status: 'none' } });
    });
    return () => { live = false; };
  }, [key]);
  if (!key) return { status: 'idle' };
  return state.key === key ? state.value : { status: 'loading' };
}

export interface InstantFeedbackLineProps {
  surface: InstantSurface;
  state: InstantState;
  /** The sentence he said / wrote (what Say it better rewrites, what the Coach opens). */
  sentence: string;
  /** Say it better's request: the target words + task (sentence-fix). Omitted = no Say it better. */
  fix?: { words: string[]; task?: string; input?: 'spoken' | 'edited' | 'typed' };
  /** Open the sentence in the Coach (omitted = no Coach button). */
  onCoach?: (sentence: string) => void;
  /** Claude's own check of the same answer is running ("Clear · checking…", no buttons). */
  claudeChecking?: boolean;
  /** A wrong ✓ is cheap here: a clean read may be the final word. */
  allowFinal?: boolean;
  where?: string;
  online?: boolean;
}

function chipGlyph(tone: 'good' | 'flag' | 'neutral'): string {
  return tone === 'good' ? '✓' : tone === 'flag' ? '≈' : '';
}

export function InstantFeedbackLine({
  surface, state, sentence, fix, onCoach, claudeChecking = false, allowFinal = false, where, online = true,
}: InstantFeedbackLineProps) {
  const result: InstantResult | null = state.status === 'done' ? state.response.result : null;
  const view = instantView(result, { claudeChecking, allowFinal });
  const [fixState, setFixState] = useState<{ for: string; status: 'loading' | 'done' | 'failed'; fix?: SentenceFix } | null>(null);
  const shownFor = useRef<string | null>(null);

  // One instant_shown per answer.
  useEffect(() => {
    if (state.status !== 'done' || shownFor.current === sentence) return;
    shownFor.current = sentence;
    track('feedback.instant_shown', {
      surface, outcome: state.response.result.route, flags: state.response.result.flags.length,
      cached: state.response.cached, ms: Math.round(state.response.ms), ...(where ? { where } : {}),
    });
  }, [state, sentence, surface, where]);

  if (state.status === 'idle' || state.status === 'none') return null;
  if (state.status === 'loading') {
    return (
      <div className="instant-line instant-line--loading" data-testid="instant-feedback" data-route="loading" role="status" aria-label="Reading your sentence">
        <span className="instant-dots" aria-hidden="true"><span /><span /><span /></span>
      </div>
    );
  }
  if (!view || !result) return null;
  const outcome = result.route;
  const currentFix = fixState?.for === sentence ? fixState : null;

  const sayBetter = async () => {
    if (!fix || currentFix?.status === 'loading') return;
    setFixState({ for: sentence, status: 'loading' });
    try {
      const r = await fixMadeSentence(fix.words, fix.task, sentence, fix.input ?? 'spoken', instantFixProblem(result));
      setFixState({ for: sentence, status: 'done', fix: r.fix });
      track('feedback.instant_improve', { surface, outcome, result: 'ok', ...(where ? { where } : {}) });
    } catch (error) {
      setFixState({ for: sentence, status: 'failed' });
      const offline = (error as { offline?: boolean })?.offline;
      track('feedback.instant_improve', { surface, outcome, result: offline ? 'offline' : 'failed', ...(where ? { where } : {}) });
    }
  };
  const coach = (quiet: boolean) => {
    if (!onCoach) return;
    track('feedback.instant_coach', { surface, outcome, quiet, ...(where ? { where } : {}) });
    onCoach(sentence);
  };
  const showImprove = view.improve && !!fix && online && !currentFix;
  const showCoach = view.coach === 'button' && !!onCoach;

  return (
    <div className="instant-line" data-testid="instant-feedback" data-route={outcome} data-final={view.final ? 'true' : 'false'}>
      <div className="instant-row">
        <span className="instant-chips" aria-label={view.label}>
          {view.chips.map((c) => (
            <span key={c.id} className={`instant-chip instant-chip--${c.tone}`} data-testid={`instant-chip-${c.id}`}>
              {chipGlyph(c.tone) && <span className="instant-chip-icon" aria-hidden="true">{chipGlyph(c.tone)}</span>}
              {c.label}
            </span>
          ))}
        </span>
        {view.coach === 'quiet' && onCoach && (
          <button type="button" className="instant-chip instant-chip--neutral instant-coach-pill" data-testid="instant-coach-pill" onClick={(e) => { e.stopPropagation(); coach(true); }}>
            {INSTANT_COACH_PILL_LABEL}
          </button>
        )}
      </div>
      {(showImprove || showCoach) && (
        <div className="instant-actions">
          {showImprove && (
            <button type="button" className="instant-action instant-action--primary" data-testid="instant-say-better" onClick={(e) => { e.stopPropagation(); void sayBetter(); }}>
              {INSTANT_SAY_BETTER_LABEL}
            </button>
          )}
          {showCoach && (
            <button type="button" className="instant-action" data-testid="instant-coach" onClick={(e) => { e.stopPropagation(); coach(false); }}>
              {INSTANT_COACH_LABEL}
            </button>
          )}
        </div>
      )}
      {currentFix?.status === 'loading' && (
        <div className="instant-fix instant-fix--loading" role="status" data-testid="instant-fix-loading">
          <span className="instant-dots" aria-hidden="true"><span /><span /><span /></span> Claude is rewriting it…
        </div>
      )}
      {currentFix?.status === 'failed' && (
        <div className="instant-fix instant-fix--failed" data-testid="instant-fix-failed">
          Couldn’t rewrite it right now.{' '}
          {onCoach && <button type="button" className="instant-more" onClick={(e) => { e.stopPropagation(); coach(false); }}>{INSTANT_COACH_LABEL}</button>}
        </div>
      )}
      {currentFix?.status === 'done' && currentFix.fix && (
        <div className="instant-fix" data-testid="instant-fix">
          <div className="instant-fix-label">A better way to say it</div>
          <div className="instant-fix-hanzi" lang="zh-CN" data-testid="instant-fix-hanzi">{currentFix.fix.hanzi}</div>
          {currentFix.fix.pinyin && <div className="instant-fix-pinyin">{currentFix.fix.pinyin}</div>}
          {currentFix.fix.english && <div className="instant-fix-english">{currentFix.fix.english}</div>}
          {currentFix.fix.why && <div className="instant-fix-why" data-testid="instant-fix-why">{currentFix.fix.why}</div>}
          <PractiseSentence
            hanzi={currentFix.fix.hanzi}
            testId="instant-fix-practise"
            label="Say it"
            surface="instant_fix_practise"
            onOutcome={(o) => track('feedback.instant_practise', { surface, result: o === 'match' || o === 'sound' ? 'right' : o === 'contains' || o === 'close' ? 'close' : 'wrong', ...(where ? { where } : {}) })}
          />
        </div>
      )}
    </div>
  );
}
