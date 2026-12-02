/**
 * The instant-feedback line (docs/INSTANT_FEEDBACK.md): Jev's ~0.1 s read of what he said, as chips + the next step —
 * never a verdict. The rules (route → chips, when to offer ✨ Say it better / the Coach, "Clear · checking…") are the
 * shared `instantView` (shared/instant-feedback); Lab `InstantFeedbackLine` in ui/study/InstantFeedbackViews.kt.
 *
 *   (nothing)                                                   (quiet: clean, or unsure but fully clear — silence means it's fine)
 *   ≈ Could be more natural   [✨ Say it better] [Open in Coach]  (flagged)
 *   Mostly clear              [✨ Say it better] [Open in Coach]  (unsure with something small)
 *
 * ✨ Say it better = Claude's minimal rewrite of HIS sentence + one line why (the sentence-making fix path,
 * `POST /api/lessons/sentence-fix`, cached), then ▶ + 🎤 Say it to practise it (PractiseSentence) — ONE card (Nov 2026,
 * Jerome: the chip's reason box and the better version "do the same thing"). The chips are plain labels; the chip's own
 * reason (`POST /api/instant-feedback/explain`) is only the card's why when the rewrite failed — never beside the
 * rewrite's why. Offline / no key / a failure → the line is simply not shown.
 */
import { useEffect, useRef, useState } from 'react';
import {
  INSTANT_COACH_LABEL, INSTANT_SAY_BETTER_LABEL, PILL_REASON_FAILED, PILL_REASON_LOADING, PILL_REASON_OFFLINE,
  instantBetterBand, instantFixProblem, instantView, isQuietInstant,
  type InstantResult, type InstantSurface, type PillId, type PillReview,
} from '@shared/instant-feedback';
import type { SentenceFix } from '@shared/lesson/sentenceCheck';
import { explainPill, getInstantFeedback, instantKey, PillReasonUnavailable, type InstantRequest, type InstantResponse } from '../../api/instantFeedback';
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

/** A tapped pill's reason, inline under the pills (loading → the reason, or why there is none). */
export type PillReasonState = { pill: PillId; status: 'loading' | 'done' | 'offline' | 'failed'; text?: string };

/**
 * Tap a pill → its 1–2 line reason, specific to HIS answer (`POST /api/instant-feedback/explain`; docs/INSTANT_FEEDBACK.md
 * "Pills Claude sees"); a second tap on the same pill closes it. Shared by the kept pill row and the instant line.
 */
export function usePillReason(request: InstantRequest | null, where?: string) {
  const [reason, setReason] = useState<PillReasonState | null>(null);
  const tap = (pill: PillId, state: string, review: PillReview | null = null) => {
    if (!request) return;
    if (reason?.pill === pill) { setReason(null); return; }
    track('feedback.pill_tap', { surface: request.surface, pill, state, ...(where ? { where } : {}) });
    setReason({ pill, status: 'loading' });
    const began = Date.now();
    explainPill(request, pill, review).then(
      (r) => {
        setReason((cur) => (cur?.pill === pill ? { pill, status: 'done', text: r.reason } : cur));
        track('feedback.pill_reason', { surface: request.surface, pill, result: 'shown', cached: r.cached, ms: Date.now() - began, ...(where ? { where } : {}) });
      },
      (e) => {
        const offline = e instanceof PillReasonUnavailable && e.offline;
        setReason((cur) => (cur?.pill === pill ? { pill, status: offline ? 'offline' : 'failed' } : cur));
        track('feedback.pill_reason', { surface: request.surface, pill, result: offline ? 'offline' : 'failed', cached: false, ms: Date.now() - began, ...(where ? { where } : {}) });
      },
    );
  };
  return { reason, tap };
}

/** The reason line under the pills. */
export function PillReasonLine({ reason }: { reason: PillReasonState | null }) {
  if (!reason) return null;
  return (
    <div className="instant-pill-reason" role="status" data-testid="instant-pill-reason" data-state={reason.status}>
      {reason.status === 'loading' && <><span className="instant-dots" aria-hidden="true"><span /><span /><span /></span> {PILL_REASON_LOADING}</>}
      {reason.status === 'done' && reason.text}
      {reason.status === 'offline' && PILL_REASON_OFFLINE}
      {reason.status === 'failed' && PILL_REASON_FAILED}
    </div>
  );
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
  /**
   * The request the read was made for: when ✨ Say it better's rewrite fails, the top chip's 1–2 line reason
   * (`POST /api/instant-feedback/explain`) is the card's why. Omitted = no fallback. The chips are always plain labels.
   */
  reasonRequest?: InstantRequest | null;
}

function chipGlyph(tone: 'good' | 'flag' | 'neutral'): string {
  return tone === 'good' ? '✓' : tone === 'flag' ? '≈' : '';
}

export function InstantFeedbackLine({
  surface, state, sentence, fix, onCoach, claudeChecking = false, allowFinal = false, where, online = true, reasonRequest = null,
}: InstantFeedbackLineProps) {
  // The failed rewrite's fallback why: the top chip's own reason (the only call to explain from this line).
  const [fallback, setFallback] = useState<{ for: string; reason: PillReasonState } | null>(null);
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
      quiet: isQuietInstant(state.response.result),
      cached: state.response.cached, ms: Math.round(state.response.ms), ...(where ? { where } : {}),
      better: instantBetterBand(state.response.result.signals.p_better),
      ...(state.response.result.signals.target ? { target: state.response.result.signals.target } : {}),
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
  // Nothing wrong found: nothing shown (the green "You said" box stands alone). A hidden marker for tests only.
  if (view.quiet) {
    return <div className="instant-line instant-line--quiet" data-testid="instant-feedback" data-route={outcome} data-quiet="true" data-final={view.final ? 'true' : 'false'} hidden />;
  }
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
      const pill = view.chips[0]?.id;
      if (!offline && pill && reasonRequest) {
        setFallback({ for: sentence, reason: { pill, status: 'loading' } });
        const began = Date.now();
        explainPill(reasonRequest, pill, null).then(
          (r) => {
            setFallback((cur) => (cur?.for === sentence ? { for: sentence, reason: { pill, status: 'done', text: r.reason } } : cur));
            track('feedback.pill_reason', { surface, pill, result: 'shown', cached: r.cached, ms: Date.now() - began, ...(where ? { where } : {}) });
          },
          () => {
            setFallback((cur) => (cur?.for === sentence ? null : cur));
            track('feedback.pill_reason', { surface, pill, result: 'failed', cached: false, ms: Date.now() - began, ...(where ? { where } : {}) });
          },
        );
      }
    }
  };
  const coach = () => {
    if (!onCoach) return;
    track('feedback.instant_coach', { surface, outcome, quiet: false, ...(where ? { where } : {}) });
    onCoach(sentence);
  };
  const showImprove = view.improve && !!fix && online && !currentFix;
  const showCoach = view.coach === 'button' && !!onCoach;

  return (
    <div className="instant-line" data-testid="instant-feedback" data-route={outcome} data-final={view.final ? 'true' : 'false'}>
      <div className="instant-row">
        {/* Plain labels: the ONE ✨ Say it better card is where the better version and its why live. */}
        <span className="instant-chips" aria-label={view.label}>
          {view.chips.map((c) => (
            <span key={c.id} className={`instant-chip instant-chip--${c.tone}`} data-testid={`instant-chip-${c.id}`}>
              {chipGlyph(c.tone) && <span className="instant-chip-icon" aria-hidden="true">{chipGlyph(c.tone)}</span>}
              {c.label}
            </span>
          ))}
        </span>
      </div>
      {(showImprove || showCoach) && (
        <div className="instant-actions">
          {showImprove && (
            <button type="button" className="instant-action instant-action--primary" data-testid="instant-say-better" onClick={(e) => { e.stopPropagation(); void sayBetter(); }}>
              {INSTANT_SAY_BETTER_LABEL}
            </button>
          )}
          {showCoach && (
            <button type="button" className="instant-action" data-testid="instant-coach" onClick={(e) => { e.stopPropagation(); coach(); }}>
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
          {onCoach && <button type="button" className="instant-more" onClick={(e) => { e.stopPropagation(); coach(); }}>{INSTANT_COACH_LABEL}</button>}
          {fallback?.for === sentence && <PillReasonLine reason={fallback.reason} />}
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
