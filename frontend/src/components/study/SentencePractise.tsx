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
  type SentencePractiseMode,
  type SentencePractiseResult,
  type SentenceTake,
} from '@shared/study/sentencePractise';
import { type AnswerCheck } from '@shared/lesson/answerCheck';
import type { ClaudePills } from '@shared/instant-feedback';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import { checkLessonAnswer } from '../../services/answerCheck';
import { track } from '../../services/analytics';
import { studyFeel } from '../../services/studyFeel';
import { roundTakeFeel } from '@shared/study/hardMode';
import { YouSaidFailed, YouSaidRow } from './YouSaid';
import { AnswerCheckBody } from '../lessons/AnswerCheckCard';
import { DifferenceCompare } from './DifferenceCompare';
import { AnswerDiff } from './AnswerDiff';
import { ANSWER_DIFF_VERDICT } from '@shared/cards/answer-diff';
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
  /** Claude's check of a translate take that wasn't the sentence. */
  claude: { status: 'checking' } | { status: 'done'; check: AnswerCheck; pills?: ClaudePills | null } | { status: 'unavailable' } | null;
}

export function useSentencePractise({ enabled = true, showingKey, onRight, onTranslated, onResult, feel }: {
  /** Off (the card editor): no 🎤, and the microphone's live session is never prefetched. */
  enabled?: boolean;
  /** A new showing of the card (or another note) starts from scratch. */
  showingKey: string;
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
  const [takes, setTakes] = useState<Record<string, RowTake>>({});
  const showing = useRef(showingKey);
  showing.current = showingKey;
  const latest = useRef({ onRight, onTranslated, onResult, feel });
  latest.current = { onRight, onTranslated, onResult, feel };

  const finish = useCallback((rowKey: string, mode: SentencePractiseMode, take: SentenceTake, claude: AnswerCheck | null) => {
    const result = sentencePractiseResult(take.practised, claude?.verdict ?? null);
    track('study.sentence_practise', { mode, result, via: sentencePractiseVia(take, !!claude) });
    if (result === 'right' || result === 'close' || result === 'wrong') latest.current.onResult?.(rowKey, mode, result);
    if (result === 'right') latest.current.onRight?.(rowKey);
    if (latest.current.feel) latest.current.feel(rowKey, result);
    else studyFeel(roundTakeFeel(result, false));
  }, []);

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
      setTakes((prev) => ({ ...prev, [row.key]: { mode, take, claude: take.askClaude ? { status: 'checking' } : null } }));
      if (mode === 'translate') latest.current.onTranslated?.(row.key);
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
