/**
 * 🎤 on an example sentence row (docs/STUDY_SESSION.md "Practise a sentence aloud";
 * shared/study/sentencePractise.ts): left of ▶ once something is open. Read mode (the Chinese is
 * up) judges the take like the Sentence Coach's "Practise saying it"; translate mode (English-first,
 * Chinese hidden) takes the row's sentence or a homophone as right on the device, and anything else
 * in Chinese goes to the lesson answer check (`POST /api/lessons/answer-check`, translate, spoken)
 * when online. Practice only — nothing recorded; a take said right is reported to `onRight` (the
 * "Get two sentences right before Good / Easy" gate counts it).
 *
 * ONE microphone per list (`useSentencePractise`): a 🎤 on another row stops this one's take; tap
 * 🎤 again, press Enter or the pinned "■ Stop recording" bar (`SentenceStopBar`) to stop. A tap or a scroll
 * anywhere else NEVER stops it (Jerome: finishing should be an intentional action — `sentenceStopBar`). Lab: `SentencePractiseState` in ui/study/Sentences.kt.
 */
import { InstantWhileChecking } from '../instantFeedback/InstantWhileChecking';
import { instantRequestOf } from '../lessons/useLessonAnswerCheck';
import { RightMoment } from './RightMoment';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  COACH_PRACTISE_EMPTY,
  practiseBlockNote,
  practiseMicEnabled,
} from '@shared/coach';
import {
  SENTENCE_PRACTISE_CHECKING,
  SENTENCE_PRACTISE_CHECK_ONLINE,
  SENTENCE_PRACTISE_LABEL,
  SENTENCE_PRACTISE_LISTENING,
  SENTENCE_PRACTISE_STOP,
  sentenceAnswerCheckInput,
  sentencePractiseResult,
  sentencePractiseVia,
  sentenceStopBar,
  SENTENCE_PRACTISE_STOP_RECORDING,
  SENTENCE_PRACTISE_CHECKING_TAKE,
  sentenceTake,
  showCheckOnline,
  sentenceRowStart,
  sentenceRowStep,
  sentenceRowResult,
  sentenceRowVia,
  sentenceRowView,
  sentenceRowClaudeUse,
  SENTENCE_ROW_ICON,
  SENTENCE_ROW_NATURAL,
  SENTENCE_ROW_EXPLAINING,
  SENTENCE_ROW_EXPLAIN_OFFLINE,
  SENTENCE_ROW_EXPLAIN_FAILED,
  type SentenceRowCheck,
  type SentenceRowEvent,
  type SentenceRowLine,
  type SentencePractiseMode,
  type SentencePractiseResult,
  type SentenceTake,
} from '@shared/study/sentencePractise';
import { type AnswerCheck, type AnswerCheckInput } from '@shared/lesson/answerCheck';
import { isQuietInstant, type ClaudePills } from '@shared/instant-feedback';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import { AnswerCheckUnavailable, checkLessonAnswer, checkSentenceRowAnswer } from '../../services/answerCheck';
import { getInstantFeedback } from '../../api/instantFeedback';
import { track } from '../../services/analytics';
import { studyFeel } from '../../services/studyFeel';
import { roundTakeFeel } from '@shared/study/hardMode';
import { YouSaidFailed, YouSaidRow } from './YouSaid';
import { AnswerCheckBody } from '../lessons/AnswerCheckCard';
import { DifferenceCompare } from './DifferenceCompare';
import { AnswerDiff } from './AnswerDiff';
import { ANSWER_DIFF_VERDICT } from '@shared/cards/answer-diff';
import { answerMore, answerWhy, ANSWER_WHY_ALTERNATIVE, ANSWER_WHY_CORRECTED, ANSWER_WHY_LESS, ANSWER_WHY_MORE } from '@shared/cards/answer-why';
import { StopRecordingFooter } from '../reader/StopRecordingFooter';
import { usePinnedStop } from '../../services/takeLock';
import { roundTakeView } from '@shared/study/answerDifference';
import '../lessons/AnswerCheckCard.css';
import './SentenceRound.css';

/** The row a take is about. */
export interface PractiseRow {
  key: string;
  hanzi: string;
  pinyin: string | null;
  translation: string | null;
}

export interface RowTake {
  mode: SentencePractiseMode;
  take: SentenceTake;
  /**
   * Claude's check of a translate take that wasn't the sentence. `skipped` = the server answered with its quiet instant
   * read alone (a sentence row, `skip_if_quiet`) — Claude was never asked.
   */
  claude: { status: 'checking' } | { status: 'done'; check: AnswerCheck; pills?: ClaudePills | null } | { status: 'unavailable' } | { status: 'skipped' } | null;
  /**
   * A sentence row's translate take (`instantFirst`): Jev's read and Claude's check, asked at once, and who decided
   * (shared/study/sentencePractise.ts `sentenceRowStep`). Absent on the Sentence round (Claude decides there).
   */
  row?: SentenceRowCheck;
  /** The check's input (the instant read is the same request) — for "Explain more ›" and the kept pills. */
  input?: AnswerCheckInput;
}

export function useSentencePractise({ enabled = true, showingKey, onRight, onTranslated, onResult, feel, word, instantFirst = false }: {
  /** Off (the card editor): no 🎤, and the microphone's live session is never prefetched. */
  enabled?: boolean;
  /** A new showing of the card (or another note) starts from scratch. */
  showingKey: string;
  /** The card's word: the focus of a translate take's check and instant read. */
  word?: string | null;
  /**
   * A card's sentence rows (docs/STUDY_SESSION.md "Instant read first"): a translate take that isn't the sentence asks
   * Jev and Claude at the same moment; a quiet read is final (green at once), anything else waits for Claude. Off = the
   * Sentence round: Claude decides, the instant chips show while it checks.
   */
  instantFirst?: boolean;
  /** A row said right (each row may be reported more than once; the gate counts it once). */
  onRight?: (rowKey: string) => void;
  /** A translate take landed: the row reveals its Chinese. */
  onTranslated?: (rowKey: string) => void;
  /** A take judged right / close / wrong (the sentence's practice history records it). */
  onResult?: (rowKey: string, mode: SentencePractiseMode, result: 'right' | 'close' | 'wrong') => void;
  /**
   * A judged take's haptic + sound (services/studyFeel.ts). Default: a right row = round_right, close =
   * nearly, wrong = miss (`roundTakeFeel`). The Sentence round passes its own (its last one = round_done).
   */
  feel?: (rowKey: string, result: SentencePractiseResult) => void;
}) {
  const [active, setActive] = useState<{ row: PractiseRow; mode: SentencePractiseMode } | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const [takes, setTakesState] = useState<Record<string, RowTake>>({});
  // The takes as of now (the replies of a sentence row's two checks step its state outside a render).
  const takesRef = useRef(takes);
  const setTakes = useCallback((next: Record<string, RowTake> | ((prev: Record<string, RowTake>) => Record<string, RowTake>)) => {
    takesRef.current = typeof next === 'function' ? next(takesRef.current) : next;
    setTakesState(takesRef.current);
  }, []);
  const showing = useRef(showingKey);
  showing.current = showingKey;
  const latest = useRef({ onRight, onTranslated, onResult, feel, word, instantFirst });
  latest.current = { onRight, onTranslated, onResult, feel, word, instantFirst };

  const report = useCallback((rowKey: string, mode: SentencePractiseMode, result: SentencePractiseResult, via: string) => {
    track('study.sentence_practise', { mode, result, via });
    if (result === 'right' || result === 'close' || result === 'wrong') latest.current.onResult?.(rowKey, mode, result);
    if (result === 'right') latest.current.onRight?.(rowKey);
    if (latest.current.feel) latest.current.feel(rowKey, result);
    else studyFeel(roundTakeFeel(result, false));
  }, []);
  const finish = useCallback((rowKey: string, mode: SentencePractiseMode, take: SentenceTake, claude: AnswerCheck | null) => {
    report(rowKey, mode, sentencePractiseResult(take.practised, claude?.verdict ?? null), sentencePractiseVia(take, !!claude));
  }, [report]);

  /**
   * A sentence row's translate take (docs/STUDY_SESSION.md "Instant read first"): Jev's read and Claude's check leave at
   * the same moment. Whichever is final first decides (`sentenceRowStep`): a quiet read → green at once (Claude's verdict,
   * if one comes, is ignored — kept for "Explain more ›"); otherwise Claude's verdict replaces the instant line.
   *
   * Nothing is aborted: the server skips Claude itself when its read is quiet (`skip_if_quiet`), and a check that did go
   * to Claude is already being paid for — cancelling it would save little and lose the cached explanation.
   */
  const checkRow = useCallback((row: PractiseRow, mode: SentencePractiseMode, take: SentenceTake) => {
    const forShowing = showing.current;
    const input = sentenceAnswerCheckInput(row, take.practised.said, latest.current.word);
    setTakes((prev) => ({ ...prev, [row.key]: { mode, take, claude: { status: 'checking' }, row: sentenceRowStart(), input } }));
    const step = (event: SentenceRowEvent, claude?: RowTake['claude']) => {
      if (showing.current !== forShowing) return;
      const cur = takesRef.current[row.key];
      if (!cur || cur.take !== take || !cur.row) return;
      const next = sentenceRowStep(cur.row, event);
      setTakes((prev) => ({ ...prev, [row.key]: { ...cur, row: next, ...(claude ? { claude } : {}) } }));
      if (!cur.row.decided && next.decided) {
        report(row.key, mode, sentenceRowResult(take.practised, next) ?? 'failed', sentenceRowVia(next));
      }
    };
    const request = instantRequestOf(input);
    const began = Date.now();
    if (request) {
      void getInstantFeedback(request).then((r) => {
        if (r) {
          const quiet = isQuietInstant(r.result);
          track('feedback.instant_shown', { surface: request.surface, outcome: r.result.route, flags: r.result.flags.length, quiet, cached: r.cached, ms: Date.now() - began, where: 'sentence_row' });
        }
        step({ kind: 'instant', result: r?.result ?? null });
      });
    } else step({ kind: 'instant', result: null });
    checkSentenceRowAnswer(input).then(
      (a) => {
        if (a.kind === 'quiet') step({ kind: 'claude_quiet', instant: a.instant }, { status: 'skipped' });
        else step({ kind: 'claude', verdict: a.result.check.verdict }, { status: 'done', check: a.result.check, pills: a.result.claude ?? null });
      },
      () => step({ kind: 'claude_unavailable' }, { status: 'unavailable' }),
    );
  }, [report, setTakes]);

  const dictation = useVoiceDictation({
    surface: 'sentence_practise',
    ...(enabled ? {} : { online: false }),
    value: '',
    onChange: () => {},
    autoSubmit: true,
    onSubmit: (answer) => {
      const a = activeRef.current;
      if (!a) return;
      const { row, mode } = a;
      const take = sentenceTake(mode, answer.text, row.hanzi);
      const forShowing = showing.current;
      if (mode === 'translate') latest.current.onTranslated?.(row.key);
      if (take.askClaude && latest.current.instantFirst) {
        checkRow(row, mode, take);
        return;
      }
      setTakes((prev) => ({ ...prev, [row.key]: { mode, take, claude: take.askClaude ? { status: 'checking' } : null } }));
      if (!take.askClaude) {
        finish(row.key, mode, take, null);
        return;
      }
      // A translation shows the instant pills: Claude is told them and reviews each (docs/INSTANT_FEEDBACK.md).
      checkLessonAnswer(sentenceAnswerCheckInput(row, take.practised.said), { instant: mode === 'translate' }).then(
        ({ check, claude: pills }) => {
          if (showing.current !== forShowing) return;
          setTakes((prev) => (prev[row.key]?.take === take ? { ...prev, [row.key]: { ...prev[row.key], claude: { status: 'done', check, pills: pills ?? null } } } : prev));
          finish(row.key, mode, take, check);
        },
        () => {
          if (showing.current !== forShowing) return;
          setTakes((prev) => (prev[row.key]?.take === take ? { ...prev, [row.key]: { ...prev[row.key], claude: { status: 'unavailable' } } } : prev));
          finish(row.key, mode, take, null);
        },
      );
    },
  });
  const { state } = dictation;
  const listening = state.phase === 'listening';
  const finishing = state.phase === 'finishing';

  // A take that gave nothing is reported once.
  const reported = useRef(false);
  useEffect(() => {
    if (state.phase === 'failed' && active && !reported.current) {
      reported.current = true;
      track('study.sentence_practise', { mode: active.mode, result: sentencePractiseResult(null, null, state.failure === 'signed_out' ? 'failed' : state.failure), via: 'local' });
    }
    if (state.phase !== 'failed') reported.current = false;
  }, [state.phase, state.failure, active]);

  // Another card (or another showing of it): no take carries over.
  const cancelRef = useRef(dictation.cancel);
  cancelRef.current = dictation.cancel;
  useEffect(() => {
    setTakes({});
    setActive(null);
    cancelRef.current();
  }, [showingKey]);

  // While recording: Enter stops the take. A tap or a scroll elsewhere does NOT (he may scroll to look at
  // something that popped up): only the 🎤 again, Enter or the pinned "■ Stop recording" bar.
  const stopRef = useRef(dictation.stop);
  stopRef.current = dictation.stop;
  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        stopRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [listening]);

  /**
   * 🎤 on a row: stop this take, or start one. A 🎤 on another row while a take is under way only
   * stops that take — its result must land on its own row first.
   */
  const toggle = (row: PractiseRow, mode: SentencePractiseMode) => {
    if (listening) return dictation.stop();
    if (finishing) return;
    setTakes((prev) => {
      if (!prev[row.key]) return prev;
      const next = { ...prev };
      delete next[row.key];
      return next;
    });
    setActive({ row, mode });
    dictation.say();
  };

  /** A row hidden again: its result goes too. */
  const clear = (rowKey: string) => {
    setTakes((prev) => {
      if (!prev[rowKey]) return prev;
      const next = { ...prev };
      delete next[rowKey];
      return next;
    });
  };

  /** The pinned bar's ■ Stop recording. */
  const stop = () => {
    if (listening) dictation.stop();
  };

  return { dictation, active, takes, toggle, clear, listening, finishing, stop };
}

export type SentencePractise = ReturnType<typeof useSentencePractise>;

/**
 * While a take is under way: ONE big red "■ Stop recording" pinned at the bottom of the screen (the graded
 * reader's read-aloud footer, `StopRecordingFooter`), easy to hit while the page scrolls under it; then
 * "Checking…" until the result lands. Nothing else stops the take but the 🎤 again and Enter.
 */
export function SentenceStopBar({ practise }: { practise: SentencePractise }) {
  const bar = sentenceStopBar(practise.listening, practise.finishing);
  // The ONE stop on screen: rows of advancing buttons (the round's footer, the card's footer) are held, not a second stop.
  usePinnedStop(bar != null);
  if (!bar) return null;
  return (
    <div className="sentence-stop-bar" data-testid="sentence-stop-bar" data-state={bar}>
      <StopRecordingFooter recording={bar === 'stop'} onStop={practise.stop} label={SENTENCE_PRACTISE_STOP_RECORDING} checkingLabel={SENTENCE_PRACTISE_CHECKING_TAKE} testId="sentence-stop-recording" />
    </div>
  );
}

/** 🎤 left of ▶ (36px like ▶, a 44px target). */
export function SentenceMicButton({ practise, row, mode }: { practise: SentencePractise; row: PractiseRow; mode: SentencePractiseMode }) {
  const mine = practise.active?.row.key === row.key;
  const listening = mine && practise.listening;
  const finishing = mine && practise.finishing;
  const enabled = practiseMicEnabled(practise.dictation.state.blocked);
  const label = listening ? SENTENCE_PRACTISE_STOP : `${SENTENCE_PRACTISE_LABEL[mode]}: ${mode === 'read' ? row.hanzi : row.translation ?? ''}`;
  return (
    <button
      type="button"
      className={`sentence-set-mic${listening ? ' is-listening' : ''}`}
      onClick={(e) => { e.stopPropagation(); practise.toggle(row, mode); }}
      disabled={!enabled || (practise.finishing && !mine)}
      aria-pressed={listening}
      aria-label={label}
      title={enabled ? (listening ? SENTENCE_PRACTISE_STOP : SENTENCE_PRACTISE_LABEL[mode]) : practiseBlockNote(practise.dictation.state.blocked) ?? undefined}
      data-sentence-mic={row.key}
      data-mode={mode}
      data-testid="sentence-practise-mic"
    >
      {finishing ? <span className="spinner sentence-set-mic-spinner" aria-hidden="true" /> : <span aria-hidden="true">{listening ? '⏹' : '🎤'}</span>}
    </button>
  );
}

/**
 * Under the row's text: the live words while listening, then the result. `full` (the Sentence round):
 * Claude's check whole — "You said" vs the model answer with the differences marked and the pinyin of
 * both, the fix, the tips and the alternative (docs/STUDY_SESSION.md "Right, but said differently");
 * `onPlayModel` = ▶ on the model line, `speak` reads a fix / alternative aloud. The round never repeats
 * its sentence (`roundTakeView`): a correct check in the same words has no comparison, and the device's
 * judgement is the compact "You said" row (✓ Match on one line; what was said only when it differs).
 */
export function SentencePractiseOutcome({ practise, row, full, onPlayModel, speak }: {
  practise: SentencePractise;
  row: PractiseRow;
  full?: boolean;
  onPlayModel?: () => void;
  speak?: (text: string) => void;
}) {
  const mine = practise.active?.row.key === row.key;
  const { dictation } = practise;
  const take = practise.takes[row.key];
  if (mine && practise.listening) {
    const mode = practise.active!.mode;
    return (
      <div className="sentence-practise-live" aria-live="polite" data-testid="sentence-practise-live">
        {dictation.finalText || dictation.partialText ? (
          <span lang="zh-CN">
            {dictation.finalText}
            <span className="sentence-practise-partial">{dictation.partialText}</span>
          </span>
        ) : (
          <span className="sentence-practise-hint">{SENTENCE_PRACTISE_LISTENING[mode]}</span>
        )}
      </div>
    );
  }
  if (mine && dictation.state.phase === 'failed') {
    return dictation.state.failure === 'empty'
      ? <p className="sentence-practise-hint" role="status" data-testid="sentence-practise-empty">{COACH_PRACTISE_EMPTY}</p>
      : <YouSaidFailed onRetry={dictation.retryUpload} note="Or record it again" testId="sentence-practise-retry" />;
  }
  if (!take || (mine && practise.finishing)) return null;
  if (take.row && !full) return <SentenceRowOutcome take={take} check={take.row} row={row} />;
  const { practised } = take.take;
  const claude = take.claude;
  const view = full
    ? roundTakeView({ mode: take.mode, said: practised.said, model: row.hanzi, local: practised.result.state, claude: claude?.status === 'done' ? claude.check.verdict : null })
    : null;
  const outcome = sentencePractiseResult(practised, claude?.status === 'done' ? claude.check.verdict : null);
  // A sentence row's take said right (not the round's — its exercise carries the moment): the "right" moment.
  const moment = !full && outcome === 'right';
  return (
    <div className={`sentence-practise-result${moment ? ' right-moment-host' : ''}`} data-testid="sentence-practise-result" data-mode={take.mode}
      data-result={outcome}>
      {moment && <RightMoment where="sentence_row" key={practised.said} />}
      {claude?.status === 'done' && full ? (
        view?.compare ? (
          // The slim answer diff: one line (Claude's verdict as its chip), the model once, his take marked.
          <DifferenceCompare
            said={practised.said}
            model={row.hanzi}
            modelPinyin={row.pinyin}
            accepted={claude.check.verdict === 'correct' || claude.check.verdict === 'acceptable'}
            verdict={ANSWER_DIFF_VERDICT[claude.check.verdict]}
            headline={claude.check.headline}
            check={claude.check}
            onPlayModel={onPlayModel}
            askPrompt={row.translation}
            // Right in other words: the round's own "✓ Right — worded differently" title is the line.
            hideLine={claude.check.verdict === 'correct' || claude.check.verdict === 'acceptable'}
          />
        ) : (
          <AnswerCheckBody check={claude.check} answer={practised.said} speak={speak} />
        )
      ) : claude?.status === 'done' ? (
        <TranslateVerdict check={claude.check} said={practised.said} model={row.hanzi} prompt={row.translation} />
      ) : (
        <YouSaidRow
          transcript={practised.said}
          correct={row.hanzi}
          verdict={practised.verdict}
          compact={view ? { transcript: view.transcript, pinyin: view.pinyin } : undefined}
          // The Sentence round: what he said, in English (docs/STUDY_SESSION.md "You said in English") — the answer is a
          // sentence, so any take of three characters counts.
          english={full ? { online: typeof navigator === 'undefined' || navigator.onLine !== false, surface: 'sentence_round', word: '' } : null}
          testId="sentence-practise-said"
        />
      )}
      {claude?.status === 'checking' && (
        <div className="answer-check checking" role="status" aria-live="polite" data-testid="sentence-practise-checking">
          <span className="answer-check-dot" aria-hidden="true" /> {SENTENCE_PRACTISE_CHECKING}
        </div>
      )}
      {/* Jev's instant read while Claude checks a translation (docs/INSTANT_FEEDBACK.md): chips only. */}
      <InstantWhileChecking
        request={take.mode === 'translate' && (claude?.status === 'checking' || claude?.status === 'done') ? instantRequestOf(sentenceAnswerCheckInput(row, practised.said)) : null}
        checking={claude?.status === 'checking'}
        done={claude?.status === 'done'}
        claude={claude?.status === 'done' ? claude.pills : null}
        where="sentence_row"
      />
      {showCheckOnline(take.take, claude?.status === 'done', claude?.status === 'checking') && (
        <p className="sentence-practise-hint" data-testid="sentence-practise-check-online">{SENTENCE_PRACTISE_CHECK_ONLINE}</p>
      )}
    </div>
  );
}

/**
 * A card's sentence row, translate take (docs/STUDY_SESSION.md "Instant read first"; rules `sentenceRowView`):
 * - decided by a quiet read → "✓ Natural · Worded differently", his take against the sentence (what he left out greyed),
 *   "Explain more ›" = Claude on demand;
 * - decided by Claude → its slim verdict, and the pills only when Claude reviewed them (never an unreviewed instant chip
 *   beside Claude's grade);
 * - waiting / no check → "You said" + the instant line (≈ Could be better / ✗ Meaning off · Hard to follow + pills) +
 *   "Checking your translation…" or why there is no check.
 */
function SentenceRowOutcome({ take, check, row }: { take: RowTake; check: SentenceRowCheck; row: PractiseRow }) {
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const view = sentenceRowView(check, { online });
  const { practised } = take.take;
  const result = sentenceRowResult(practised, check);
  const claude = take.claude;
  const request = take.input ? instantRequestOf(take.input) : null;
  return (
    <div
      className={`sentence-practise-result${result === 'right' ? ' right-moment-host' : ''}`}
      data-testid="sentence-practise-result"
      data-mode={take.mode}
      data-result={result ?? 'checking'}
      data-decided={check.decided ?? 'none'}
      data-claude={sentenceRowClaudeUse(check)}
    >
      {result === 'right' && <RightMoment where="sentence_row" key={practised.said} />}
      {view.kind === 'natural' ? (
        <div className="sentence-practise-verdict" data-testid="sentence-row-natural">
          <AnswerDiff
            said={practised.said}
            expected={row.hanzi}
            showExpected={false}
            accepted
            verdict={{ tone: 'right', label: SENTENCE_ROW_NATURAL }}
            why={null}
            askable={false}
            whySurface="sentence_row_instant"
          >
            <RowExplainMore take={take} />
          </AnswerDiff>
        </div>
      ) : view.kind === 'claude' && claude?.status === 'done' ? (
        <>
          <TranslateVerdict check={claude.check} said={practised.said} model={row.hanzi} prompt={row.translation} />
          {claude.pills && <InstantWhileChecking request={request} checking={false} done claude={claude.pills} where="sentence_row" />}
        </>
      ) : (
        <>
          {view.line ? (
            // The instant line IS the verdict for now: his take against the sentence with quiet marks under it (never
            // the device's red "✗ … instead of …" next to a yellow read — a translation may differ and be fine).
            <>
              <SentenceRowInstantLine line={view.line} />
              <AnswerDiff said={practised.said} expected={row.hanzi} showExpected={false} accepted hideLine why={null} askable={false} saidTestId="sentence-practise-said" />
            </>
          ) : (
            <YouSaidRow transcript={practised.said} correct={row.hanzi} verdict={practised.verdict} testId="sentence-practise-said" />
          )}
          {view.checking && (
            <div className="answer-check checking" role="status" aria-live="polite" data-testid="sentence-practise-checking">
              <span className="answer-check-dot" aria-hidden="true" /> {SENTENCE_PRACTISE_CHECKING}
            </div>
          )}
          {view.note && <p className="sentence-practise-hint" data-testid="sentence-practise-check-online">{view.note}</p>}
        </>
      )}
    </div>
  );
}

/** The instant line: the main pill (icon + words — never colour alone) and the issue pills. */
function SentenceRowInstantLine({ line }: { line: SentenceRowLine }) {
  return (
    <div className="sentence-row-instant" data-testid="sentence-row-instant" data-tone={line.tone} role="status">
      <span className={`sentence-row-instant-main sentence-row-instant-main--${line.tone}`} data-testid="sentence-row-instant-main">
        <span aria-hidden="true">{SENTENCE_ROW_ICON[line.tone]}</span> {line.label}
      </span>
      {line.pills.map((p) => (
        <span key={p.id} className="sentence-row-instant-issue" data-testid={`sentence-row-issue-${p.id}`}>{p.label}</span>
      ))}
    </div>
  );
}

/**
 * "Explain more ›" under a green row: Claude's check on demand — the one on hand (a check that reached Claude anyway,
 * its verdict ignored), the one still on its way, else asked now (`checkLessonAnswer`, cached on the device and for
 * everyone). Shows its why + tips in place.
 */
function RowExplainMore({ take }: { take: RowTake }) {
  const [state, setState] = useState<'closed' | 'wanted' | 'open' | 'offline' | 'failed'>('closed');
  const [fetched, setFetched] = useState<AnswerCheck | null>(null);
  const asking = useRef(false);
  const onHand = take.claude?.status === 'done' ? take.claude.check : null;
  const check = onHand ?? fetched;
  const inFlight = take.claude?.status === 'checking';
  useEffect(() => {
    if (state !== 'wanted') return;
    if (check) { setState('open'); return; }
    if (inFlight || asking.current || !take.input) return;
    asking.current = true;
    checkLessonAnswer(take.input, { instant: true }).then(
      (r) => { setFetched(r.check); setState((s) => (s === 'wanted' ? 'open' : s)); },
      (e) => setState(e instanceof AnswerCheckUnavailable && e.offline ? 'offline' : 'failed'),
    ).finally(() => { asking.current = false; });
  }, [state, check, inFlight, take.input]);
  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const opening = state === 'closed' || state === 'offline' || state === 'failed';
    track('study.answer_why_more', { surface: 'sentence_row_instant', action: opening ? 'open' : 'close' });
    setState(opening ? 'wanted' : 'closed');
  };
  // The why: the check's own sentence, else its headline (a stock "Natural and right" is still the answer here).
  const why = check ? answerWhy({ check }) ?? (check.headline || null) : null;
  const more = check ? answerMore(check, why, take.take.practised.said, '') : null;
  return (
    <div className="adiff-why-box" data-testid="sentence-row-explain">
      <p className="adiff-why">
        <button type="button" className="adiff-why-more" onClick={toggle} aria-expanded={state === 'open'} data-testid="answer-why-more">
          {state === 'open' ? ANSWER_WHY_LESS : ANSWER_WHY_MORE}
        </button>
      </p>
      {state === 'wanted' && <p className="adiff-why-tip sentence-practise-hint" role="status" data-testid="sentence-row-explaining">{SENTENCE_ROW_EXPLAINING}</p>}
      {state === 'offline' && <p className="adiff-why-tip sentence-practise-hint" data-testid="sentence-row-explain-offline">{SENTENCE_ROW_EXPLAIN_OFFLINE}</p>}
      {state === 'failed' && <p className="adiff-why-tip sentence-practise-hint" data-testid="sentence-row-explain-failed">{SENTENCE_ROW_EXPLAIN_FAILED}</p>}
      {state === 'open' && check && (
        <div className="adiff-why-detail" data-testid="answer-why-detail">
          {why && <p className="adiff-why-tip">{why}</p>}
          {more?.tips.map((t, i) => <p key={i} className="adiff-why-tip">{t}</p>)}
          {more?.corrected && <p className="adiff-why-tip"><span className="adiff-why-label">{ANSWER_WHY_CORRECTED}</span> <span lang="zh-CN">{more.corrected}</span></p>}
          {more?.alternative && <p className="adiff-why-tip"><span className="adiff-why-label">{ANSWER_WHY_ALTERNATIVE}</span> <span lang="zh-CN">{more.alternative}</span></p>}
        </div>
      )}
    </div>
  );
}

/**
 * Claude's verdict on a translate take, slim (docs/STUDY_SESSION.md "Answer feedback: one line and a diff"): one
 * line with its chip, his take marked against the sentence, and ONE why sentence (its tips behind "Explain more ›").
 */
function TranslateVerdict({ check, said, model, prompt }: { check: AnswerCheck; said: string; model: string; prompt?: string | null }) {
  return (
    <div className="sentence-practise-verdict" data-testid="sentence-practise-verdict" data-verdict={check.verdict}>
      <AnswerDiff
        said={said}
        expected={model}
        showExpected={false}
        accepted={check.verdict === 'correct' || check.verdict === 'acceptable'}
        verdict={ANSWER_DIFF_VERDICT[check.verdict]}
        headline={check.headline}
        check={check}
        askPrompt={prompt}
        whySurface="sentence_translate"
      />
    </div>
  );
}
