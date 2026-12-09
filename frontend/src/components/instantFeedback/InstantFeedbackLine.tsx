/**
 * The instant-feedback line (docs/INSTANT_FEEDBACK.md): Jev's ~0.1 s read of what he said, as small chips — never a
 * verdict. The rules (route → chips, when to make the better version, the Coach link) are the shared `instantView` /
 * `instantChipLead` (shared/instant-feedback); Lab `InstantSentenceLine` / `InstantLineContent` in
 * ui/study/InstantFeedbackViews.kt.
 *
 *   (nothing)                                  (quiet: clean, or unsure but fully clear — silence means it's fine)
 *   [◌ Could be more natural]                  (flagged: the better version is being made — a tiny spinner)
 *   [✨ Could be more natural]                 (ready: tap the pill or the grey line to expand)
 *    我明天去银行。                               ← the better hanzi alone, one muted line
 *   [≈ Could be more natural]                  (it found nothing to change, or failed / offline: the pill alone —
 *                                                a tap opens the chip's own reason + "Open in Coach ›")
 *
 * The better version is made AUTOMATICALLY (Dec 2026, Jerome: "if that gets flagged, we should automatically spin up
 * Haiku … get rid of those two big buttons"): `POST /api/lessons/sentence-fix { fast: true }` (the small model only,
 * cached for everyone) — his sentence minimally rewritten + one line why. Expanded: the hanzi, pinyin, English, the why,
 * ▶ + 🎤 Say it (PractiseSentence, compact) and a small "Open in Coach ›" link. No big buttons.
 */
import { useEffect, useRef, useState } from 'react';
import {
  INSTANT_BETTER_LABEL, INSTANT_COACH_LABEL, PILL_REASON_FAILED, PILL_REASON_LOADING, PILL_REASON_OFFLINE,
  instantBetterBand, instantChipLead, instantFixProblem, instantView, isQuietInstant,
  type InstantBetterStatus, type InstantResult, type InstantSurface, type PillId, type PillReview,
} from '@shared/instant-feedback';
import type { SentenceFix } from '@shared/lesson/sentenceCheck';
import { explainPill, getInstantFeedback, instantKey, PillReasonUnavailable, type InstantRequest, type InstantResponse } from '../../api/instantFeedback';
import { autoBetterSentence } from '../../api/lessonPractice';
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
  /** The sentence he said / wrote (what the better version rewrites, what the Coach opens). */
  sentence: string;
  /** The better version's request: the target words + task (sentence-fix). Omitted = no better version. */
  fix?: { words: string[]; task?: string; input?: 'spoken' | 'edited' | 'typed' };
  /** Open the sentence in the Coach (omitted = no Coach link). */
  onCoach?: (sentence: string) => void;
  /** Claude's own check of the same answer is running (chips only: no better version, no Coach). */
  claudeChecking?: boolean;
  /** A wrong ✓ is cheap here: a clean read may be the final word. */
  allowFinal?: boolean;
  where?: string;
  online?: boolean;
  /**
   * The request the read was made for: when there is no better version (it found nothing to change, or failed), a tap
   * on the pill opens the top chip's 1–2 line reason (`POST /api/instant-feedback/explain`). Omitted = no fallback.
   */
  reasonRequest?: InstantRequest | null;
}

type Better = { for: string; status: Exclude<InstantBetterStatus, 'none'>; fix?: SentenceFix };

function ChipLead({ lead }: { lead: ReturnType<typeof instantChipLead> }) {
  if (!lead) return null;
  if (lead === 'spinner') {
    return <span className="instant-chip-icon instant-spin" data-testid="instant-better-spinner" role="img" aria-label="Finding a better way to say it" />;
  }
  return <span className="instant-chip-icon" aria-hidden="true">{lead}</span>;
}

export function InstantFeedbackLine({
  surface, state, sentence, fix, onCoach, claudeChecking = false, allowFinal = false, where, online = true, reasonRequest = null,
}: InstantFeedbackLineProps) {
  const result: InstantResult | null = state.status === 'done' ? state.response.result : null;
  const view = instantView(result, { claudeChecking, allowFinal });
  const [better, setBetter] = useState<Better | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const { reason, tap: tapReason } = usePillReason(reasonRequest, where);
  const shownFor = useRef<string | null>(null);
  const whereProp = where ? { where } : {};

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

  // The better version, AUTOMATICALLY: a flag (or "Mostly clear") on a surface that can rewrite → the small model, once
  // per sentence (the client shares a request on its way and remembers the answer; the server caches it for everyone).
  const wants = !!view?.better && !!fix && online && !!result;
  const fixWords = fix?.words.join('、') ?? '';
  useEffect(() => {
    if (!wants || !fix || !result) return;
    let live = true;
    setBetter({ for: sentence, status: 'loading' });
    const began = Date.now();
    autoBetterSentence(fix.words, fix.task, sentence, fix.input ?? 'spoken', instantFixProblem(result)).then(
      (r) => {
        if (!live) return;
        setBetter(r.status === 'ready' ? { for: sentence, status: 'ready', fix: r.fix } : { for: sentence, status: 'same' });
        track('feedback.instant_better_auto', { surface, outcome: result.route, result: r.status, cached: r.cached, ms: Date.now() - began, ...whereProp });
      },
      (error) => {
        if (!live) return;
        setBetter({ for: sentence, status: 'failed' });
        const offline = (error as { offline?: boolean })?.offline;
        track('feedback.instant_better_auto', { surface, outcome: result.route, result: offline ? 'offline' : 'failed', cached: false, ms: Date.now() - began, ...whereProp });
      },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wants, sentence, fixWords, fix?.task, fix?.input, result?.route, result?.flags.join(',')]);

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
  const current = better?.for === sentence && wants ? better : null;
  const status: InstantBetterStatus = current?.status ?? 'none';
  const ready = status === 'ready' && !!current?.fix;
  const expanded = ready && open === sentence;
  // No better version to show (nothing to change / failed): a tap on the pill opens the top chip's own reason.
  const reasonPill = !ready && status !== 'loading' && !claudeChecking && online && !!reasonRequest ? view.chips[0]?.id ?? null : null;
  const reasonOpen = !!reasonPill && reason?.pill === reasonPill;

  const coach = () => {
    if (!onCoach) return;
    track('feedback.instant_coach', { surface, outcome, quiet: false, ...whereProp });
    onCoach(sentence);
  };
  const toggle = () => {
    if (ready) {
      const next = expanded ? null : sentence;
      setOpen(next);
      if (next) track('feedback.instant_better_open', { surface, outcome, ...whereProp });
      return;
    }
    if (reasonPill) tapReason(reasonPill, 'flagged');
  };
  const tappable = ready || !!reasonPill;
  const chips = view.chips.map((c, i) => (
    <span key={c.id} className={`instant-chip instant-chip--${c.tone}`} data-testid={`instant-chip-${c.id}`}>
      <ChipLead lead={instantChipLead(c.tone, status, i === 0)} />
      {c.label}
    </span>
  ));
  const coachLink = view.coach === 'link' && onCoach
    ? <button type="button" className="instant-link" data-testid="instant-coach" onClick={(e) => { e.stopPropagation(); coach(); }}>{INSTANT_COACH_LABEL}</button>
    : null;

  return (
    <div className="instant-line" data-testid="instant-feedback" data-route={outcome} data-final={view.final ? 'true' : 'false'} data-better={status} data-open={expanded ? 'true' : 'false'}>
      {tappable ? (
        <button
          type="button"
          className="instant-chips instant-chips--tap"
          data-testid="instant-pill"
          aria-label={ready ? `${view.label} — ${expanded ? 'hide' : 'show'} a better way to say it` : view.label}
          aria-expanded={ready ? expanded : reasonOpen}
          onClick={(e) => { e.stopPropagation(); toggle(); }}
        >
          {chips}
        </button>
      ) : (
        <span className="instant-chips" data-testid="instant-pill" aria-label={view.label}>{chips}</span>
      )}
      {ready && !expanded && (
        <button
          type="button"
          className="instant-better-peek"
          data-testid="instant-better-line"
          lang="zh-CN"
          aria-label={`A better way to say it: ${current!.fix!.hanzi}`}
          aria-expanded={false}
          onClick={(e) => { e.stopPropagation(); toggle(); }}
        >
          {current!.fix!.hanzi}
        </button>
      )}
      {expanded && current?.fix && (
        <div className="instant-fix" data-testid="instant-fix">
          <button type="button" className="instant-fix-head" aria-expanded onClick={(e) => { e.stopPropagation(); toggle(); }}>
            <span className="instant-fix-label">{INSTANT_BETTER_LABEL}</span>
            <span className="instant-fix-hanzi" lang="zh-CN" data-testid="instant-fix-hanzi">{current.fix.hanzi}</span>
            {current.fix.pinyin && <span className="instant-fix-pinyin">{current.fix.pinyin}</span>}
            {current.fix.english && <span className="instant-fix-english">{current.fix.english}</span>}
          </button>
          {current.fix.why && <div className="instant-fix-why" data-testid="instant-fix-why">{current.fix.why}</div>}
          <PractiseSentence
            hanzi={current.fix.hanzi}
            testId="instant-fix-practise"
            label="Say it"
            surface="instant_fix_practise"
            className="instant-fix-practise"
            onOutcome={(o) => track('feedback.instant_practise', { surface, result: o === 'match' || o === 'sound' ? 'right' : o === 'contains' || o === 'close' ? 'close' : 'wrong', ...whereProp })}
          />
          {coachLink}
        </div>
      )}
      {reasonOpen && (
        <div className="instant-reason">
          <PillReasonLine reason={reason} />
          {coachLink}
        </div>
      )}
    </div>
  );
}
