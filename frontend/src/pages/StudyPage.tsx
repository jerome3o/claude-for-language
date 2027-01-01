import { SIGNED_OUT_TRANSCRIPTION } from '@shared/auth/session';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, type ReactNode } from 'react';
import {
  API_BASE,
  updateNote as updateNoteOnServer,
  getMyRelationships,
  generateNoteAudio,
  GenerateAudioOptions,
  getNoteAudioRecordings,
  generateNoteAudioRecording,
  generateSentenceClue,
  generateMultipleChoice,
  getNote,
  generateExplanation,
  getLocalDateString,
  analyzeSentence,
} from '../api/client';
import { CardClaudeSheet } from '../components/claude/CardClaudeSheet';
import { AnswerAskContext, type AnswerAskValue } from '../components/study/answerAsk';
import { readClaudeReturn, withoutClaudeReturn } from '../components/claude/ResultLink';
import { cardToolEffects, undoEditFields, type CardToolResult, type EditedNote } from '@shared/claude/cardTools';
import { practiceFromCard } from '@shared/claude/practice';
import { startPracticeThread } from '../services/claudeThreads';
import { syncBumps } from '../services/studyBumps';
import { createAudioPlayer, stopAllPlayback } from '../utils/audioPlayback';
import { AddChunkModal, Chunk } from '../components/AddChunkModal';
import { BumpBadge } from '../components/bumps/BumpButton';
import { DeckPill } from '../components/study/DeckPill';
import { useBumps } from '../services/studyBumps';
import { SentenceChunk } from '../types';
import './RoleplayPage.css';
import { Loading } from '../components/Loading';
import { Confetti } from '../components/Confetti';
import { ExplorableText } from '../components/explorer/ExplorableText';
import { useExplorer } from '../components/explorer/ExplorerContext';
import { isLookupChar } from '../services/charDict';
import { tapItemAt } from '../components/explorer/tapItem';
import { loadSegmenter, segmenterReady } from '../services/chineseSegmenter';
import { CoachMarkdown } from '../components/coach/CoachText';
import {
  CardWithNote,
  Rating,
  CARD_TYPE_INFO,
  RATING_INFO,
  QueueCounts,
  IntervalPreview,
  TutorRelationshipWithUsers,
  MINIMAX_VOICES,
  DEFAULT_MINIMAX_VOICE,
  Note,
} from '../types';
import { useAudioRecorder, useNoteAudio } from '../hooks/useAudio';
import { claimListeningStepNote, listeningTargetToday } from '../services/listeningSpeed';
import { ensureAudioForNote, isPending, nextAskInMs, reportBrokenClip } from '../services/noteAudioEnsure';
import { useNativeOutputHold } from '../hooks/useNativeOutputHold';
import { FirstCardExplainer } from '../components/onboarding/FirstCardExplainer';
import { useTranscription } from '../hooks/useTranscription';
import { compareTranscription } from '@shared/recordings/transcript';
import { useReadTakeCheck } from '../components/study/useReadTakeCheck';
import { READ_TAKE_CHECKING } from '@shared/study/readTakeCheck';
import { useSpokenAnswer } from '../hooks/useSpokenAnswer';
import { checkSpokenAnswer, checkTypedAnswer, isAcceptedVerdict, restoreTargetWord, tidySpokenTranscript, type AnswerVerdict } from '@shared/cards/answer';
import { isSentenceAttempt, readSentenceTask, sentenceTone, type InstantResult, type SentenceTone } from '@shared/instant-feedback';
import { productionSentenceRequest } from '@shared/study/productionSentence';
import { matchesExampleSentence } from '@shared/instant-feedback/exampleMatch';
import { InstantFeedbackLine, useInstantFeedback } from '../components/instantFeedback/InstantFeedbackLine';
import type { InstantRequest } from '../api/instantFeedback';
import { passSuggestion, type PassAnsweredBy, type PassOutcome } from '@shared/homework/pass-card';
import { PASS_GAVE_UP_LINE, PASS_GOT_IT_OVERRIDE, passRoundDoneCheer } from '@shared/homework/pass-angles';
import { getLiveSession, LiveTranscriber, liveSessionUnavailable, prefetchLiveSession } from '../services/liveTranscription';
import { useNetwork } from '../contexts/NetworkContext';
import { useManualOfflineMode, resolveOfflineMode } from '../services/offlineMode';
import { SyncBadge } from '../components/OfflineBanner';
import './StudyPage.css';
import { StudyActionRow, NEEDS_INTERNET } from '../components/study/StudyActionRow';
import { StudyCardFooter, type ReRecordBarProps } from '../components/study/ReRecordBar';
import { StudyMenuItem } from '../components/study/StudyMoreMenu';
import { OfflineAudioNote } from '../components/study/OfflineAudioNote';
import { ListenContext, type ListenContextStats } from '../components/study/ListenContext';
import { RealVoicesSection } from '../components/realVoices/RealVoices';
import { RecordingSourceLine } from '../components/recordingCards/RecordingCards';
import { listenContextProps } from '@shared/study/listenContext';
import { TutorNoteLine } from '../components/study/TutorNoteLine';
import { YouSaid, YouSaidFailed, YouSaidOffline, YouSaidPending, YouSaidRow } from '../components/study/YouSaid';
import { WordTagPills } from '../components/wordTags/WordTagPills';
import { OfflineModeToggle } from '../components/study/OfflineModeToggle';
import { isPeekTap, type PressPoint } from '../components/study/peekFlip';
import { isDebugConsoleEnabled } from '../utils/debugConsole';
import { getUnseenRecordingNotesForCard, markRecordingNoteSeen } from '../services/recording-notes';
import { getRememberedTutors, humanTutors, rememberTutors, type RememberedTutor } from '../services/cardFlags';
import { FlagCardSheet } from '../components/study/FlagCardSheet';
import { SiblingCardSheet, SiblingTilesRow, type SiblingScope } from '../components/study/SiblingCards';
import { releaseCards } from '../services/cardHolds';
import { WritingSheet } from '../components/strokes/WritingSheet';
import { writableCharacters } from '@shared/strokes';
import { useAuth } from '../contexts/AuthContext';
import {
  loadMultipleChoice,
  shuffleMcOptions,
  initialMcSelections,
  isEnglishEntry,
  parseMcOptions,
  mcSubmitLabel,
  mcSubmittedAnswer,
  mcAnswerSlots,
  isMcCompact,
  nextUnansweredRow,
  McOptionRow,
  McAnswerSlot,
} from '../services/multipleChoice';
import CardEditModal from '../components/CardEditModal';
import { NoteImage } from '../components/noteImage/NoteImage';
import { useCardPicturesEnabled } from '../services/noteImages';
import { showNoteImage } from '@shared/cards/note-image';
import { QueueCountsHeader } from '../components/QueueCountsHeader';
import { PassAnswerButtons } from '../components/homework/PassAnswerButtons';
import { StudyReader } from '../components/StudyReader';
import { StudyGrammar } from '../components/StudyGrammar';
import { SentenceSet } from '../components/SentenceSet';
import { copyTextToClipboard } from '../utils/clipboard';
import { syncService } from '../services/sync';
import { syncCustomLessons, prefetchCustomLessonMedia } from '../services/custom-lesson-study';
import { useStudySession } from '../hooks/useStudySession';
import { getCardReviewEvents, LocalReviewEvent, LocalRecordingNote, db, removeNotesLocally } from '../db/database';
import { readBonus, writeBonus } from '../utils/bonusNewCards';
import { READ_CARD_TYPE, resumeAnswerFields, resumeElapsedMs, restoredAnswer, studyScope, todayStudyLine, type StudyResumePoint } from '@shared/study';
import {
  claimCelebration,
  clearResumePoint,
  resumeExtras,
  saveResumeExtras,
  saveResumePoint,
  persistResumeTake,
  setCoachReturn,
  type ResumeMcState,
} from '../services/studyResume';
import { activeMsToday, reportStudyTimeIfDue } from '../services/studyTime';
import { useActiveStudyTime } from '../hooks/useActiveStudyTime';
import { track } from '../services/analytics';
import { guardTake } from '../services/takeLock';
import { useReportTake } from '../components/voice/TakeLock';
import { takePhase } from '@shared/voice/takeLock';
import { playFanfare } from '../utils/fanfare';
import { getMiniGoalRatingsToday, getTodayReviewSummary } from '../db/database';
import { MiniGoalBanner, MiniGoalBar } from '../components/study/MiniGoal';
import { claimMiniGoal, useMiniGoal } from '../services/miniGoal';
import { studyFeel } from '../services/studyFeel';
import { studyDayNow } from '../services/studyDay';
import { miniGoalFinishedCount, miniGoalProgress, miniGoalWithRating, miniGoalWithoutRating, type MiniGoalProgress, type MiniGoalRating } from '@shared/study/miniGoal';
import { DEFAULT_TTS_SPEED } from '../types';
import { useLiveQuery } from 'dexie-react-hooks';
import { autoPinyin, devicePinyinLine, spokenPinyinLine } from '../utils/autoPinyin';
import { readToneCheckMode, startToneCheck } from '../services/toneCheck';
import { spokenToneCheck, useToneCheckTick } from '../components/study/ToneCheck';
import { toneCheckedVerdict, toneCheckOutcome, toneCheckReference, toneCheckSyllables } from '@shared/pronunciation/toneCheck';
import { AnswerDiff as AnswerDiffView } from '../components/study/AnswerDiff';
import { NewCharsLabel, shimmerText } from '../components/study/NewCharShimmer';
import { CardControlSheet, type CardControlMode, type CardControlTarget } from '../components/cardControls/CardControlSheet';
import { ForgetSheet } from '../components/cardControls/ForgetSheet';
import { LeechPill } from '../components/cardControls/LeechPill';
import { memoryHookQuestion } from '@shared/cards/leech';
import { undoForget, type ForgetOutcome } from '../services/cardForgets';
import { UndoToast } from '../components/upNext/UpNextBoard';
import { Toast, useToast } from '../components/Toast';
import { noteCharactersSeen, useNewCharacters } from '../services/newCharacters';
import { useHardMode } from '../services/hardModePrefs';
import { HardModeChip } from '../components/study/HardModeChip';
import { ContextModeChip } from '../components/study/ContextModeChip';
import { ContextSceneAnswer, ContextSceneQuestion, type ContextSceneStats } from '../components/study/ContextSceneView';
import { useContextMode, useContextModeAvailable, useContextScene } from '../services/contextScenes';
import { CONTEXT_MODE_COPY } from '@shared/context-scene';
import { useTopbarFit } from '../components/study/useTopbarFit';
import { HardModeFeedback } from '../components/study/HardModeFeedback';
import { ANSWER_DIFF_YOUR_ANSWER } from '@shared/cards/answer-diff';
import '../components/study/AnswerDiff.css';
import {
  hardModeApplies, goodEasyGate, hardModeQuestionResult, hardModeRoundFollows, hardModeGiveUpInPlace,
  hardModeGaveUpCheer, hardModeRevealedNextLabel, HARD_MODE_RIGHT_BEAT_MS, type HardMode, type HardModeTake,
} from '@shared/study/hardMode';
import { HardModeRatings } from '../components/study/HardModeRatings';
import { questionDifference } from '@shared/study/answerDifference';
import { sentenceCheckedVerdict, SENTENCE_CHECKING } from '@shared/study/sentenceAnswerCheck';
import type { AnswerCheckVerdict } from '@shared/lesson/answerCheck';
import { useSentenceQuestionCheck } from '../components/study/useSentenceAnswerCheck';
import { AnswerCheckBody } from '../components/lessons/AnswerCheckCard';
import { sentenceGate, sentenceGateLabel, SENTENCE_GATE_CARD_TYPES } from '@shared/study/sentencePractise';
import { listenRoundSentenceCount, roundRowMarks, roundSentenceCount, sentenceRoundOpens, type RoundLogEntry } from '@shared/study/sentenceRound';
import { SentenceRound, useRoundSentences } from '../components/study/SentenceRound';
import { ProductionSentencePicker, ProductionSentenceResult, useProductionExamples } from '../components/study/ProductionSentences';
import { SaySentence } from '../components/study/SaySentence';
import { saySentenceApplies } from '@shared/study/saySentence';
import { isProductionSentenceAttempt, productionChosenExample, productionSentenceApplies, productionSentenceOutcome } from '@shared/study/productionSentence';
import { useSentenceStats } from '../services/sentencePractice';
import { useFeedback } from '../components/feedback/FeedbackProvider';
import { RightMoment } from '../components/study/RightMoment';

/** A word short enough to write by hand (sentence cards are skipped). */
function canWriteHanzi(hanzi: string): boolean {
  const n = writableCharacters(hanzi).length;
  return n >= 1 && n <= 6;
}


const EMPTY_TUTOR_NOTES: LocalRecordingNote[] = [];
const EMPTY_IDS: ReadonlySet<string> = new Set();

/** Analytics names for a rating / a card's queue (shared/analytics/events.ts). */
const RATING_KEYS = ['again', 'hard', 'good', 'easy'] as const;
const QUEUE_KEYS = ['new', 'learning', 'review', 'relearning'] as const;

function formatAddedDate(createdAt: string | null | undefined): string | null {
  if (!createdAt) return null;
  const iso = createdAt + (createdAt.endsWith('Z') ? '' : 'Z');
  const date = new Date(iso);
  if (isNaN(date.getTime())) return null;
  return `Added ${date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}`;
}

/**
 * Character diff for typed answers (Anki-style). The decision is shared/cards/answer.ts:
 * exact / punctuation-only → one green row; equivalent (numbers, 两 / 二) or a listed
 * alternative → green + the canonical answer; otherwise the character diff. The card's own
 * pinyin follows right under it (renderBackMain), so an exact answer has no second pinyin line.
 * A SPOKEN answer (🎤) never comes here: the back shows the card's answer once and one compact
 * "You said" row (`YouSaidRow`, shared/cards/spoken-result.ts).
 */
function AnswerDiff(props: { userAnswer: string; correctAnswer: string; alternatives?: string[]; onCharacterClick?: (text: string, index: number) => void; newChars?: ReadonlySet<string>; claudeVerdict?: AnswerCheckVerdict | null }) {
  // A sentence Claude judged right (shared/study/sentenceAnswerCheck.ts) shows as accepted + the card's answer.
  const verdict = sentenceCheckedVerdict(checkTypedAnswer(props.userAnswer, props.correctAnswer, props.alternatives ?? []), props.claudeVerdict);
  return <AnswerDiffBody {...props} verdict={verdict} />;
}

function AnswerDiffBody({ userAnswer, correctAnswer, onCharacterClick, verdict, newChars }: { userAnswer: string; correctAnswer: string; onCharacterClick?: (text: string, index: number) => void; verdict: AnswerVerdict; newChars?: ReadonlySet<string> }) {
  const isFullyCorrect = verdict === 'exact';
  // A punctuation-only difference (e.g. a missing trailing 。) is functionally correct.
  const isPunctuationOnlyMatch = verdict === 'punctuation_only';
  // Matched up to number / punctuation equivalence, or an acceptable alternative.
  const matchedAlternative = verdict === 'equivalent' || verdict === 'alternative' ? correctAnswer : null;

  const userChars = [...userAnswer];

  // The app's auto-pinyin (一 / 不 tone changes applied).
  const userPinyin = devicePinyinLine(userAnswer);
  const canonicalPinyin = devicePinyinLine(correctAnswer);

  const clickable = onCharacterClick ? ' diff-char-clickable' : '';

  if (isFullyCorrect || isPunctuationOnlyMatch) {
    // Single green row. For a punctuation-only difference, show the canonical
    // answer (with its proper punctuation) rather than the user's variant. No pinyin
    // line of its own: the card's pinyin follows right under it.
    const greenChars = isFullyCorrect ? userChars : [...correctAnswer];
    return (
      <div className="answer-diff">
        <div className="answer-diff-row">
          {greenChars.map((ch, i) => (
            <span key={i} className={`diff-char diff-correct${clickable}`} onClick={() => onCharacterClick?.(greenChars.join(''), i)}>{shimmerText(ch, newChars, i)}</span>
          ))}
        </div>
      </div>
    );
  }

  if (matchedAlternative !== null) {
    // User answered with an accepted alternative — show all-green + canonical below
    const canonicalChars = [...correctAnswer];
    return (
      <div className="answer-diff">
        <div className="answer-diff-row">
          {userChars.map((c, i) => (
            <span key={i} className={`diff-char diff-correct${clickable}`} onClick={() => onCharacterClick?.(userAnswer, i)}>{shimmerText(c, newChars, i)}</span>
          ))}
        </div>
        <div className="answer-diff-pinyin">{userPinyin}</div>
        <div className="answer-diff-alternative-label">Also accepted — canonical answer:</div>
        <div className="answer-diff-row">
          {canonicalChars.map((c, i) => (
            <span key={i} className={`diff-char diff-expected${clickable}`} onClick={() => onCharacterClick?.(correctAnswer, i)}>{shimmerText(c, newChars, i)}</span>
          ))}
        </div>
        <div className="answer-diff-pinyin">{canonicalPinyin}</div>
      </div>
    );
  }

  // A wrong answer: the slim answer diff (docs/STUDY_SESSION.md "Answer feedback: one line and a diff") — ONE line
  // that says what differs and his answer marked, judged by the characters (typed: a homophone is wrong) —, then the
  // card's answer, tappable; the card's pinyin follows under it.
  return (
    <div className="answer-diff" data-testid="typed-answer-diff" data-verdict={verdict}>
      <AnswerDiffView said={userAnswer} expected={correctAnswer} written showExpected={false} saidLabel={ANSWER_DIFF_YOUR_ANSWER} whySurface="typed_answer" />
      <div className="answer-diff-row" data-testid="typed-answer-expected">
        {[...correctAnswer].map((c, i) => (
          <span key={i} className={`diff-char diff-expected${clickable}`} onClick={() => onCharacterClick?.(correctAnswer, i)}>{shimmerText(c, newChars, i)}</span>
        ))}
      </div>
    </div>
  );
}

/** One multiple-choice row's pick ('' = left blank). */
type DiffCell = { char: string; mark: 'correct' | 'wrong' | 'missing' };

/**
 * One multiple-choice row's pick, colour only: the "right" ink when right; the wrong mark's colour when wrong; a "?"
 * in the missing grey when left blank. Wrong / missing cells carry an aria-label.
 */
function DiffCellView({ cell, status, clickable, onCharacterClick }: { cell: DiffCell; status?: string; clickable: string; onCharacterClick?: (text: string, index: number) => void }) {
  if (cell.mark === 'missing') {
    return <span className="diff-char diff-skipped" data-status="skipped" aria-label="missing">?</span>;
  }
  const wrong = cell.mark === 'wrong';
  return (
    <span
      className={`diff-char ${wrong ? 'diff-wrong' : 'diff-correct'}${clickable}`}
      data-status={status ?? (wrong ? 'wrong' : 'right')}
      aria-label={wrong ? `${cell.char}, wrong` : undefined}
      onClick={() => onCharacterClick?.(cell.char, 0)}
    >
      {cell.char}
    </span>
  );
}

/**
 * A multiple-choice answer, row by row. Partial answers are allowed, so a
 * position-by-position diff would shift after a skipped row: instead each
 * row's pick is green / red, a skipped row is a dashed "?", and the answer
 * below marks the rows that were missed.
 */
function McAnswerDiff({ slots, onCharacterClick, newChars }: { slots: McAnswerSlot[]; onCharacterClick?: (text: string, index: number) => void; newChars?: ReadonlySet<string> }) {
  const clickable = onCharacterClick ? ' diff-char-clickable' : '';
  const picked = slots.map(s => s.chosen ?? '').join('');
  // The answer row as one text, and where each slot starts in it (code points): a tap opens its word.
  const answerText = slots.map(s => s.correct).join('');
  const slotStart = slots.map((_, i) => [...slots.slice(0, i).map(s => s.correct).join('')].length);
  const choiceRows = slots.filter(s => s.status !== 'given').length;
  const skipped = slots.filter(s => s.status === 'skipped').length;
  return (
    <div className="answer-diff" data-testid="mc-answer-diff">
      <div className="answer-diff-row">
        {slots.map((s, i) => (
          <DiffCellView
            key={i}
            cell={s.chosen == null ? { char: '', mark: 'missing' } : { char: s.chosen, mark: s.status === 'wrong' ? 'wrong' : 'correct' }}
            status={s.status}
            clickable={clickable}
            onCharacterClick={onCharacterClick}
          />
        ))}
      </div>
      {picked && <div className="answer-diff-pinyin">{devicePinyinLine(picked)}</div>}
      {skipped > 0 && (
        <div className="answer-diff-alternative-label">{skipped} of {choiceRows} left blank</div>
      )}
      <div className="answer-diff-arrow">↓</div>
      <div className="answer-diff-row">
        {slots.map((s, i) => (
          <span
            key={i}
            className={`diff-char ${s.status === 'right' || s.status === 'given' ? 'diff-correct' : 'diff-expected'}${clickable}`}
            onClick={() => onCharacterClick?.(answerText, slotStart[i])}
          >
            {shimmerText(s.correct, newChars, i)}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * The homework pass on the study card (shared/homework/pass-card.ts, docs/HOMEWORK.md §3): the same
 * card — the read card's 🎤 take + "You said", the typed cards' voice-first say / type flow — but the
 * answer side ends in Not yet / Got it (the pass's own event) and NOTHING goes to review_events.
 */
export interface StudyCardPass {
  /** The top bar's left side (the pass title + counter), in place of the queue counts. (↺ = `canUndo` / `onUndo`: the pass's last answer.) */
  header: ReactNode;
  /** On the answer side under the meaning: the long-term switch and the ⚡ toggle. */
  answerExtras?: ReactNode;
  /** Got it / Not yet. The take is not passed on: it stays on this device and goes nowhere. */
  onAnswer: (right: boolean, info: PassAnswerInfo) => void;
  /** Where the Sentence Coach's "Back to your card" goes. */
  coachReturn?: string;
  /**
   * Hard mode in the pass (shared/homework/pass-angles.ts, docs/HOMEWORK.md §3e): the pass's own setting
   * (its header chip) and whether the ladder runs on this showing. Giving up locks Got it.
   */
  hard?: { mode: HardMode; applies: boolean };
}

export interface PassAnswerInfo {
  cardType: string;
  answered: PassAnsweredBy;
  suggested: PassOutcome | null;
  timeMs: number;
  /** Hard mode ran on this showing (its ladder was passed — or it was given up, which locks Got it). */
  hard: boolean;
}

/**
 * The study card (front, reveal, back, rating). Also used by the tutor-notes practice
 * (pages/TutorNotesPracticePage.tsx) and, with `pass`, the homework pass (pages/HomeworkPassPage.tsx).
 */
export function StudyCard({
  card,
  cardIsSecondaryNew,
  intervalPreviews,
  counts,
  tutors,
  isRating,
  canUndo,
  onRate,
  onUndo,
  onEnd,
  onUpdateNote,
  onDeleteCurrentCard,
  resume,
  scope,
  pinnedTutorNotes,
  banner,
  bumped,
  pass,
  inStudySession = false,
  onCardsHeld,
  onCardsForgotten,
  sessionBumpedCardIds,
  sessionQueueCardIds,
  onAddOtherCards,
  onCardsReleased,
  miniGoal,
  listenOrder,
}: {
  card: CardWithNote;
  cardIsSecondaryNew: boolean;
  intervalPreviews: Record<Rating, IntervalPreview>;
  counts: QueueCounts;
  tutors: TutorRelationshipWithUsers[];
  isRating: boolean;
  canUndo: boolean;
  onRate: (rating: Rating, timeSpentMs: number, userAnswer?: string, recordingBlob?: Blob) => void;
  onUndo: () => void;
  onEnd: () => void;
  onUpdateNote: (updatedNote: Partial<Note>) => void;
  onDeleteCurrentCard: () => void;
  /** Coming back to this card after leaving Study: start where it was (docs/STUDY_SESSION.md). */
  resume?: StudyResumePoint | null;
  /** The Study screen's deck scope; unset (e.g. practising from the Tutor notes page) = nothing to resume. */
  scope?: string;
  /** Tutor notes to show on the back even though already seen (practising from the Tutor notes page). */
  pinnedTutorNotes?: LocalRecordingNote[];
  /** A quiet line under the top bar (the practice view says whether the rating counts). */
  banner?: ReactNode;
  /** From the "⚡ Study it today" pocket (shared/decks/bumps.ts): a small ⚡ badge. */
  bumped?: { fromName: string | null } | null;
  /** A homework pass word: Not yet / Got it instead of the ratings, no review written. */
  pass?: StudyCardPass;
  /**
   * The regular flashcard study session: never-seen characters shimmer (shared/study/newCharacters.ts).
   * Off everywhere else that shows the card (homework pass, tutor-notes practice).
   */
  inStudySession?: boolean;
  /**
   * Suspend… / Snooze… in the ⋯ menu (shared/decks/holds.ts): called once the hold is written,
   * with the cards it covers and the toast line. Unset = no card controls (homework pass).
   */
  onCardsHeld?: (cardIds: string[], message: string) => void;
  /**
   * ⋯ → "Forget this card…" (docs/STUDY_SESSION.md "Forget"): called once the forget is written —
   * the cards are NEW again; the toast offers Undo. Unset = not offered (homework pass, practice).
   */
  onCardsForgotten?: (outcome: ForgetOutcome) => void;
  /** This session's ⚡ pocket cards (the ⋯ menu's other-card tiles show them as already in today). */
  sessionBumpedCardIds?: ReadonlySet<string>;
  /** Every card in this session's queue today (the tiles' "New · in today's queue"). */
  sessionQueueCardIds?: ReadonlySet<string>;
  /**
   * ⋯ → an other card's tile → ⚡ Study it today (shared/decks/sibling-status.ts): the cards a card-level
   * bump just put in the pocket, for the session to take in at once. Unset = the bump still happens (it
   * waits for the next session).
   */
  onAddOtherCards?: (cardIds: string[]) => void;
  /** ⋯ → an other card → Unsuspend / Wake now: the released cards, for the session to take back in when due. */
  onCardsReleased?: (cardIds: string[]) => void;
  /** 🎯 Today's mini goal progress (the regular session only; null = Off / not counted yet): the top bar's thin bar. */
  miniGoal?: MiniGoalProgress | null;
  /** A listening card back with ↺ (the homework pass): its sentences in this order. Unset / null = picked afresh. */
  listenOrder?: string[] | null;
}) {
  // Analytics only: the study events say when the card was a homework pass word.
  const where = pass ? ('homework' as const) : undefined;
  // Feedback from the card's ⋯ (the floating 💬 button sat over the ratings and is hidden on the card).
  const { openFeedback } = useFeedback();
  const { isOnline } = useNetwork();
  // Never-seen characters shimmer (shared/study/newCharacters.ts) — worked out once for this card,
  // in the flashcard session only (never the homework pass / tutor-notes practice).
  const newChars = useNewCharacters(card.id, card.note.hanzi, inStudySession && !pass);

  // What this card was left with (resume point + in-memory extras), read once at mount. The extras live in
  // memory (in-app navigation); after a reload / a discarded tab only the point is left, and it says how the
  // answer was given (shared/study/resume.ts `restoredAnswer`): a spoken answer comes back with its "You said",
  // a read card's take with its "You said" box (the take itself from IndexedDB) — never as a typed answer.
  const [restored] = useState(() => {
    const point = resume && resume.card_id === card.id ? resume : null;
    const extras = point ? resumeExtras(card.id) : null;
    const saved = restoredAnswer(point, card.card_type);
    const memorySpoken = extras?.spoken && extras.spoken.text ? extras.spoken : null;
    const spoken = memorySpoken
      ?? (saved.spokenText ? { text: saved.spokenText, reviewed: saved.spokenReviewed, example: saved.exampleKey } : null);
    // A read card's "You said": the in-memory one, else worked out again from the saved transcript.
    const transcription = extras?.transcription
      ?? (saved.takeTranscript ? compareTranscription(saved.takeTranscript, card.note.hanzi, card.note.pinyin) : null);
    return {
      point,
      // The typing box (a read card never has a typed answer).
      answer: saved.answer,
      recording: extras?.recording ?? null,
      mc: (extras?.mc ?? null) as (ResumeMcState<McOptionRow> & { showing?: boolean }) | null,
      transcription,
      // The take's "You said" came back without the take (the recording couldn't be kept): shown all the same.
      takeOnly: !extras?.recording && !!transcription && saved.mode === 'take',
      spoken: spoken ? { ...spoken, example: spoken.example ?? saved.exampleKey } : (saved.exampleKey ? { text: '', reviewed: false, example: saved.exampleKey } : null),
      practiceSaid: extras?.practiceSaid ?? saved.practiceSaid,
    };
  });
  // Set once the card is rated / removed, so leaving doesn't save it back as "to resume".
  const doneWithCardRef = useRef(false);

  const [flipped, setFlipped] = useState(() => !!restored.point?.revealed);
  // Peek: once revealed, a tap on the card's empty space shows the question again and a
  // tap on the question returns to the answer — view only (components/study/peekFlip.ts).
  const [peeking, setPeeking] = useState(false);
  const [peekFlips, setPeekFlips] = useState(0);
  const pressRef = useRef<PressPoint | null>(null);
  const cardContentRef = useRef<HTMLDivElement>(null);
  const backScrollRef = useRef(0);
  const [userAnswer, setUserAnswer] = useState(() => restored.answer);
  const [startTime] = useState(() => Date.now() - resumeElapsedMs(restored.point));
  const inputRef = useRef<HTMLInputElement>(null);

  // Error handling for orphaned cards (cards with missing notes)
  const [dataError, setDataError] = useState<string | null>(null);

  // Ask Claude = the card's Claude thread in a sheet (components/claude/CardClaudeSheet.tsx). Once
  // opened it stays mounted with the card (hidden while closed), so a reply still being written lands
  // and Claude's card tools reach the device.
  // Back from something a line under Claude's reply opened (a mini lesson, a card…; docs/CHAT.md
  // "Tool lines you can tap"): the same card (today is the session) with its sheet open on that thread.
  const studyLocation = useLocation();
  const studyNavigate = useNavigate();
  const [claudeReturn, setClaudeReturn] = useState(() => {
    const r = readClaudeReturn(studyLocation.state);
    return r && r.source === 'study_card' && r.ref === card.note.id ? r : null;
  });
  const [showAskClaude, setShowAskClaude] = useState(() => !!claudeReturn);
  const closeAskClaude = () => {
    setShowAskClaude(false);
    // Closed again: a later back to this entry must not reopen it.
    if (claudeReturn) {
      setClaudeReturn(null);
      studyNavigate(`${studyLocation.pathname}${studyLocation.search}${studyLocation.hash}`, { replace: true, state: withoutClaudeReturn(studyLocation.state) });
    }
  };
  const [askMounted, setAskMounted] = useState(false);
  const [askAuto, setAskAuto] = useState<{ text: string; key: string } | null>(null);
  const [cardDeleted, setCardDeleted] = useState(false);
  /** Per reply: the card as it was before Claude's edit (Undo). */
  const editBeforeRef = useRef<Map<string, { before: Partial<Note>; edited: EditedNote }>>(new Map());
  useEffect(() => {
    if (showAskClaude) setAskMounted(true);
  }, [showAskClaude]);

  // Card edit modal state
  const [showEditModal, setShowEditModal] = useState(false);
  // Pictures on cards: with the English on meaning → hanzi, on the answer side of the others (shared/cards/note-image.ts).
  const picturesOn = useCardPicturesEnabled();

  // Use in Conversation state
  const [isInitiatingConversation, setIsInitiatingConversation] = useState(false);
  const navigate = useNavigate();

  // Offline mode: automatic from NetworkContext, with the user's forced flag
  // on top (spotty connections). When effectively offline, audio comes from
  // the cache or device TTS and every AI button is disabled.
  const manualOffline = useManualOfflineMode();
  const effectiveOffline = resolveOfflineMode({ forced: manualOffline, isOnline }).effectiveOffline;
  const aiAvailable = !effectiveOffline;

  // Tutor notes on my recordings of this card ("second tone, not fourth"),
  // shown once under the pinyin; marked seen when the card is rated.
  const unseenTutorNotes: LocalRecordingNote[] = useLiveQuery(
    () => getUnseenRecordingNotesForCard(card.id, card.note.id),
    [card.id, card.note.id]
  ) ?? EMPTY_TUTOR_NOTES;
  const tutorNotes = useMemo(() => {
    if (!pinnedTutorNotes?.length) return unseenTutorNotes;
    const ids = new Set(unseenTutorNotes.map(n => n.id));
    return [...unseenTutorNotes, ...pinnedTutorNotes.filter(n => !ids.has(n.id))];
  }, [unseenTutorNotes, pinnedTutorNotes]);

  // Flag for tutor: the sheet under ⋯. Human tutors only; the list is
  // mirrored to localStorage so the item is still there offline.
  const [showFlagSheet, setShowFlagSheet] = useState(false);
  // Suspend… / Snooze… (components/cardControls, shared/decks/holds.ts) — of this card, or of one of
  // the word's other cards (the ⋯ menu's tiles): `controlTarget` null = this card.
  const [controlSheet, setControlSheet] = useState<CardControlMode | null>(null);
  const [controlTarget, setControlTarget] = useState<CardControlTarget | null>(null);
  // Forget this card… (components/cardControls/ForgetSheet); `forgetTarget` as above.
  const [showForget, setShowForget] = useState(false);
  const [forgetTarget, setForgetTarget] = useState<CardControlTarget | null>(null);
  // The ⋯ menu's top row: the word's other cards (components/study/SiblingCards.tsx) → one card's sheet.
  const [siblingSheet, setSiblingSheet] = useState<string | null>(null);
  const siblingInToday = useMemo(() => {
    const ids = new Set<string>(sessionQueueCardIds ?? EMPTY_IDS);
    for (const id of sessionBumpedCardIds ?? EMPTY_IDS) ids.add(id);
    return ids;
  }, [sessionQueueCardIds, sessionBumpedCardIds]);
  const siblingScope: SiblingScope = useMemo(
    () => ({ noteId: card.note.id, currentCardId: card.id, currentCardType: card.card_type, inToday: siblingInToday, canBump: !pass }),
    [card.note.id, card.id, card.card_type, siblingInToday, pass]
  );
  // Handwriting practice for this card's hanzi (⋯ → Write it; preview).
  const [showWriting, setShowWriting] = useState(false);

  // Hard mode (Settings → Cards & answers / the header chip; shared/study/hardMode.ts): Off · Red cards only · All
  // cards — the regular session's reading and meaning cards only. The question's own answer is checked
  // at once, then the Sentence round, then the answer; the gate counts the sentences afresh each showing.
  const sessionHardMode = useHardMode();
  // The homework pass brings its own setting and decides per word (shared/homework/pass-angles.ts).
  const hardModeSetting = pass?.hard ? pass.hard.mode : sessionHardMode;
  const hardApplies = pass
    ? !!pass.hard?.applies && SENTENCE_GATE_CARD_TYPES.includes(card.card_type)
    : inStudySession && hardModeApplies({ mode: hardModeSetting, cardType: card.card_type, queue: card.queue });
  // Analytics: the ladder's events say when it ran in the homework pass.
  const hardWhere = pass ? { where: 'homework' as const } : {};
  // On the answer side, switching Hard mode ON doesn't lock a card that was revealed without it (OFF frees it).
  const [hardAtReveal, setHardAtReveal] = useState<boolean | null>(() => (restored.point?.revealed ? hardApplies : null));
  const gateOn = hardApplies && (hardAtReveal ?? true);
  // The question's answer was checked and its result is up (✓ Right / ✗ Not quite — Try again).
  const [feedbackOpen, setFeedbackOpen] = useState(() => hardApplies && !!restored.point?.feedback_open && !restored.point?.revealed && !restored.point?.round_open);
  // He looked at the answer before getting it right: Good / Easy stay locked on this showing.
  const [gaveUp, setGaveUp] = useState(() => !!restored.point?.gave_up);
  // The round's exercises as shown + each one's last result: the answer side outlines those sentences,
  // opened, at the top (docs/STUDY_SESSION.md "Sentence round"); a resumed round shows the same ones.
  const [roundLog, setRoundLog] = useState<RoundLogEntry[]>(() => restored.point?.round_log ?? []);
  // A listening card's "Listen in context" rows as this showing offered them (shared/study/listenContext.ts):
  // kept here so a peek back, the round and a resume show the same ones, and the answer side's list starts
  // with them in the same order (shared/study/answerOrder.ts, docs/STUDY_SESSION.md).
  const [listenShown, setListenShown] = useState<string[] | null>(() => restored.point?.listen_shown ?? listenOrder ?? null);
  const onListenShown = useCallback((keys: string[]) => {
    setListenShown((prev) => (prev && prev.length === keys.length && prev.every((k, i) => k === keys[i]) ? prev : keys));
  }, []);
  // 🎧 The real rows the listening question showed (match ids): a peek back shows the same, and the answer
  // side's "Heard in your audio" lists them first, open (docs/STUDY_SESSION.md "Real voices under the sentences").
  const [listenRealShown, setListenRealShown] = useState<string[] | null>(null);
  const onListenRealShown = useCallback((ids: string[]) => {
    setListenRealShown((prev) => (prev && prev.length === ids.length && prev.every((k, i) => k === ids[i]) ? prev : ids));
  }, []);
  const realFirst = card.card_type === 'audio_to_hanzi' && (listenRealShown?.length ?? 0) > 0;
  const onRoundPicked = useCallback((ids: string[]) => {
    setRoundLog((prev) => ids.map((id) => prev.find((e) => e.id === id) ?? { id }));
  }, []);
  const onRoundResult = useCallback((id: string, result: 'right' | 'close' | 'wrong') => {
    setRoundLog((prev) => prev.map((e) => (e.id === id ? { ...e, result } : e)));
  }, []);
  const [gateKeys, setGateKeys] = useState<string[]>(() => restored.point?.sentences_right ?? []);
  // The Sentence round (shared/study/sentenceRound.ts): with the setting on, the question goes to a
  // round of four sentence exercises before the answer; two right open it with Good / Easy unlocked.
  const roundCardType = hardApplies && SENTENCE_GATE_CARD_TYPES.includes(card.card_type);
  const roundSentenceRowsAll = useRoundSentences(card.note, roundCardType, { fetchMissingEnglish: card.card_type === 'audio_to_hanzi' });
  // His practice history of these sentences: hidden ones never come (docs/STUDY_SESSION.md "Sentence practice history").
  const roundStats = useSentenceStats(card.note.id);
  // "Or say a sentence" (meaning → hanzi of a word; shared/study/productionSentence.ts): ≤ 5 of the note's example
  // sentences in English under the meaning; a picked one is what the 🎤 records his Chinese for.
  // The list holds still for the showing (frozen keys; a resumed card shows the same list: `production_shown`).
  const { examples: productionExampleList, shown: productionShown } = useProductionExamples(card.note, card.card_type, roundStats, restored.point?.production_shown ?? null);
  // A sentence said on a read / English → 汉字 card that IS one of the note's examples (the card's own or a set row)
  // gets no instant read: the green "You said" box alone (docs/INSTANT_FEEDBACK.md "Quiet when clear").
  // 🎤 Say it — the word or a sentence (the listening card's answer side; shared/study/saySentence.ts): practice only.
  const saySentenceOn = saySentenceApplies(card.card_type, card.note.hanzi);
  const exampleMatchCard = card.card_type === 'hanzi_to_meaning' || card.card_type === 'meaning_to_hanzi' || saySentenceOn;
  const exampleMatchRowsOwn = useRoundSentences(card.note, exampleMatchCard && !roundCardType);
  const exampleMatchRows = roundCardType ? roundSentenceRowsAll : exampleMatchRowsOwn;
  /** The note's example sentences (null while the set is read from the device). */
  const exampleSentences = useMemo<string[] | null>(
    () => (!exampleMatchCard ? [] : exampleMatchRows ? [card.note.sentence_clue ?? '', ...exampleMatchRows.map((r) => r.hanzi)] : null),
    [exampleMatchCard, exampleMatchRows, card.note.sentence_clue],
  );
  const [chosenExampleKey, setChosenExampleKey] = useState<string | null>(() => restored.spoken?.example ?? null);
  const chosenExample = productionChosenExample(productionExampleList, chosenExampleKey);
  // (null until both the sentences and the history are read)
  const roundSentenceRows = roundCardType ? (roundStats ? roundSentenceRowsAll : null) : roundSentenceRowsAll;
  // The listening card's round asks only for the English sentences that carry the word (shared/study/sentenceRound.ts).
  const listenRound = card.card_type === 'audio_to_hanzi';
  const roundVisibleCount = !roundSentenceRows ? null
    : listenRound ? listenRoundSentenceCount(roundSentenceRows, card.note.hanzi, roundStats ?? undefined)
      // A row that IS the card's own text never comes in the round (`isCardHanziSentence`).
      : roundSentenceCount(roundSentenceRows, roundStats ?? undefined, card.note.hanzi);
  const [roundOpen, setRoundOpen] = useState(() => roundCardType && !!restored.point?.round_open && !restored.point?.revealed);
  const [sentenceCount, setSentenceCount] = useState<number | null>(null);
  // In Hard mode the gate never asks for more than the round could offer (it leaves out a row that is the card's
  // own text), else a round finished 1 / 1 would leave Good / Easy greyed on the answer side.
  const gateSentenceCount = roundCardType && roundVisibleCount != null && sentenceCount != null
    ? Math.min(sentenceCount, roundVisibleCount)
    : sentenceCount ?? roundVisibleCount;
  const gate = sentenceGate({ enabled: gateOn, cardType: card.card_type, sentenceCount: listenRound ? roundVisibleCount : gateSentenceCount, rightKeys: gateKeys });
  // Good / Easy: gave up → locked whatever the sentences say; else the sentence gate.
  const roundMarks = useMemo(() => (roundLog.length ? roundRowMarks(roundLog, gateKeys) : undefined), [roundLog, gateKeys]);
  // Greyed, never locked: a second tap within 3 s still rates (shared/study/hardMode.ts `overrideTap`).
  const goodEasy = goodEasyGate(gate, gaveUp && gateOn, sentenceGateLabel(gate));
  // The pass: Got it is greyed after giving up (the round's sentences don't, skipped or not).
  const passGotItLocked = !!pass && gaveUp && gateOn;
  const gateWasLocked = useRef(gate.locked);
  useEffect(() => {
    if (gateWasLocked.current && !gate.locked && gate.needed > 0) {
      track('study.sentence_gate', { action: 'unlocked', unlocked: true, needed: gate.needed, got: gate.got, card_type: card.card_type });
    }
    gateWasLocked.current = gate.locked;
  }, [gate.locked, gate.needed, gate.got, card.card_type]);
  const onSentenceRight = useCallback((key: string) => {
    setGateKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
  }, []);
  /** On from the question in Hard mode: the Sentence round when there are sentences, else the answer. */
  const openRoundOrAnswer = () => {
    if (sentenceRoundOpens({ enabled: gateOn, cardType: card.card_type, sentenceCount: roundVisibleCount })) {
      setRoundOpen(true);
      track('study.sentence_round', { action: 'shown', got: 0, needed: Math.min(2, roundVisibleCount ?? 2) });
      return;
    }
    setHardAtReveal(hardApplies);
    setFlipped(true);
  };
  /**
   * Gave up (Show answer / Skip before a right answer): Good / Easy greyed. The answer shows IN PLACE on
   * the question, then "Continue to the sentences ›" goes on to the round (`hardModeGiveUpInPlace`); a
   * card with no sentences goes to the answer side at once.
   */
  const giveUp = () => {
    setRoundOpen(false);
    setGaveUp(true);
    setHardAtReveal(true);
    track('study.hard_mode', { action: 'give_up', mode: hardModeSetting, card_type: card.card_type, ...hardWhere });
    if (hardModeGiveUpInPlace(gateOn ? roundVisibleCount : 0)) {
      setFeedbackOpen(true);
      return;
    }
    setFeedbackOpen(false);
    setFlipped(true);
  };
  // The answer is up in place (gave up on the question, the round still to come).
  const answerInPlace = feedbackOpen && gaveUp && !flipped;
  /**
   * The question's Show answer / Check / a spoken or multiple-choice answer. Without Hard mode: the
   * answer. In Hard mode: the answer checked on the question first (`attempted`), or — nothing tried —
   * giving up.
   */
  const revealOrRound = (attempted = false) => {
    if (flipped || roundOpen) return;
    if (!hardApplies) {
      setHardAtReveal(false);
      setFlipped(true);
      return;
    }
    if (!attempted) {
      giveUp();
      return;
    }
    setFeedbackOpen(true);
  };
  const revealOrRoundRef = useRef(revealOrRound);
  revealOrRoundRef.current = revealOrRound;
  const closeRound = useCallback(() => {
    setRoundOpen(false);
    setHardAtReveal(true);
    setFlipped(true);
  }, []);
  // What the writing sheet practises: the card's hanzi (⋯ → Write it) or one character (character sheet).
  const [writingText, setWritingText] = useState<string | null>(null);
  const { user } = useAuth();
  const flagTutors: RememberedTutor[] = useMemo(() => {
    const live = user ? humanTutors(tutors, user.id) : [];
    if (live.length > 0) rememberTutors(live);
    return live.length > 0 ? live : getRememberedTutors();
  }, [tutors, user]);


  // Audio recording cycling state
  const queryClient = useQueryClient();
  const recordingsQuery = useQuery({
    queryKey: ['noteRecordings', card.note.id],
    queryFn: () => getNoteAudioRecordings(card.note.id),
    enabled: aiAvailable,
  });
  const recordings = recordingsQuery.data || [];
  const [recordingIndex, setRecordingIndex] = useState(0);
  const [isGeneratingStudyAudio, setIsGeneratingStudyAudio] = useState(false);

  // Moving to the next card (or leaving) stops EVERY clip still playing for this one — a sentence row's ▶,
  // "Play my recording", a tutor's model clip — not only the card's own (docs/AUDIO.md "Playback rules").
  // A cleanup, so it runs before the next card's auto-play starts.
  useEffect(() => () => stopAllPlayback('moved_on'), [card.id]);

  // Reset recording index and MC state when card changes; stop any in-progress
  // audio. Multiple-choice mode is per card: it never carries over.
  useEffect(() => {
    stopAudio();
    setRecordingIndex(0);
    if (restored.mc) return; // a resumed card keeps its grid as it was left
    setMcReady(false);
    setShowMultipleChoice(false);
    setSkipMcForCard(false);
    setMcFallbackNote(null);
  }, [card.id]); // eslint-disable-line react-hooks/exhaustive-deps


  // Debug modal state
  const [showDebug, setShowDebug] = useState(false);
  const [reviewHistory, setReviewHistory] = useState<LocalReviewEvent[]>([]);
  const [debugCopyMsg, setDebugCopyMsg] = useState<string | null>(null);
  const [isRegeneratingAudio, setIsRegeneratingAudio] = useState(false);
  const [audioSpeed, setAudioSpeed] = useState(DEFAULT_TTS_SPEED);
  const [audioProvider, setAudioProvider] = useState<'minimax' | 'gtts' | ''>('');
  const [selectedVoice, setSelectedVoice] = useState<string>(DEFAULT_MINIMAX_VOICE);

  // The deck the card came from: the 📚 deck pill on the answer side (and the debug modal).
  const deckInfo = useLiveQuery(
    () => card.note.deck_id ? db.decks.get(card.note.deck_id) : undefined,
    [card.note.deck_id]
  );

  // Sentence clue state
  const [showSentenceClue, setShowSentenceClue] = useState(false);
  const [isGeneratingSentence, setIsGeneratingSentence] = useState(false);
  const [addingChunk, setAddingChunk] = useState<Chunk | null>(null);
  const [sentenceChunkCache, setSentenceChunkCache] = useState<Record<string, SentenceChunk[]>>({});

  // Multiple choice state (per card — see the reset effect above)
  const [showMultipleChoice, setShowMultipleChoice] = useState(() => !!restored.mc?.showing && !restored.point?.revealed);
  const [mcReady, setMcReady] = useState(false); // MC loaded but hidden (for audio cards)
  const [isGeneratingMC, setIsGeneratingMC] = useState(false);
  // One-line note above the typing input when options could not be had
  // (offline, timed out, failed) and the card fell back to typing.
  const [mcFallbackNote, setMcFallbackNote] = useState<string | null>(null);
  const [skipMcForCard, setSkipMcForCard] = useState(false);
  const [isGeneratingFunFact, setIsGeneratingFunFact] = useState(false);
  const [mcSelections, setMcSelections] = useState<(string | null)[]>(() => restored.mc?.selections ?? []);
  // The answer on the back came from the grid (render it row by row).
  const [mcAnswered, setMcAnswered] = useState(() => !!restored.mc?.answered);
  const [shuffledMcOptions, setShuffledMcOptions] = useState<McOptionRow[] | null>(() => restored.mc?.rows ?? null);
  const mcRowRefs = useRef<(HTMLDivElement | null)[]>([]);

  const { isRecording, audioBlob, audioLevel, error: recorderError, startRecording, stopRecording, cancelRecording, clearRecording, restoreRecording } =
    useAudioRecorder(restored.recording);
  // A read card's "You said" back from a reload without its take (the recording couldn't be kept): shown until a
  // new take starts. Everything that needs the take itself (play it, upload it) still looks at `audioBlob`.
  const [takeOnly, setTakeOnly] = useState(restored.takeOnly);
  useEffect(() => { if (takeOnly && (isRecording || audioBlob)) setTakeOnly(false); }, [takeOnly, isRecording, audioBlob]);
  const hasTake = !!audioBlob || takeOnly;
  // Record again (answer side): the card turns to the question while the new take records, so
  // the word is read from the hanzi alone; a tap anywhere on the card (or Stop) stops it and
  // turns back to the answer, where the new take is transcribed. Back / Esc / Cancel drops the
  // new take and keeps the previous one with its "You said".
  const [reRecording, setReRecording] = useState(false);
  const [reRecordSeconds, setReRecordSeconds] = useState(0);
  const reRecordStartedRef = useRef(false);
  // Set while a Record again is under way: once its new take is saved (and the card has turned
  // back to the answer), the card's own clip plays, like on the reveal. Cancel / a microphone
  // that never opened clears it, so nothing plays then.
  const replayAfterReRecordRef = useRef(false);

  // A clip that fails to load is reported, and the card asks for it again (docs/AUDIO.md).
  const [brokenTick, setBrokenTick] = useState(0);
  const { isPlaying, play: playAudio, stop: stopAudio } = useNoteAudio('note', {
    onBroken: useCallback((url: string) => {
      reportBrokenClip(card.note.id, url);
      setBrokenTick((t) => t + 1);
    }, [card.note.id]),
  });
  // Separate player for the user's own recording so it never fights with the
  // note audio for the single reusable element.
  const recordingPlayerRef = useRef(createAudioPlayer());
  useEffect(() => {
    const player = recordingPlayerRef.current;
    return () => player.dispose();
  }, []);
  const {
    isTranscribing,
    comparison: transcriptionComparison,
    isOffline: transcriptionOffline,
    error: transcriptionError,
    transcribe,
    retry: retryTranscription,
  } = useTranscription(restored.recording || restored.takeOnly ? restored.transcription : null, where);
  // A read card's take the device couldn't accept (✗) goes to Claude's read-aloud check when online
  // (shared/study/readTakeCheck.ts): ✓ Right / ≈ Close with its reason / ✗ with its tip, "Checking…" meanwhile.
  const readCheck = useReadTakeCheck({
    showingKey: card.id,
    cardType: card.card_type,
    hanzi: card.note.hanzi,
    pinyin: card.note.pinyin,
    english: card.note.english,
    comparison: transcriptionComparison,
    transcribing: isTranscribing,
    online: !effectiveOffline,
    where: pass ? 'homework' : 'session',
  });
  /** The take as the card judges it: the device's, or Claude's verdict on a take it checked. */
  const takeComparison = readCheck.comparison;
  // The read card's word used in a sentence of his own (docs/INSTANT_FEEDBACK.md): the reading counts as a match
  // ("✓ Used in a sentence") and Jev's instant read of the sentence shows under "You said" — practice only.
  const sentenceAttempt = !!transcriptionComparison && !isTranscribing && isSentenceAttempt({
    cardType: card.card_type,
    hanzi: card.note.hanzi,
    transcript: transcriptionComparison.transcribedHanzi,
    comparison: transcriptionComparison,
  });
  // Transcription slips (docs/INSTANT_FEEDBACK.md): the card's word put back where the recogniser wrote characters that
  // sound exactly like it (先你需要编饭 for 煸 biān → 先你需要煸饭) — what every grader reads and "You said" shows.
  const sentenceRestored = useMemo(
    () => (sentenceAttempt && transcriptionComparison
      ? restoreTargetWord(tidySpokenTranscript(transcriptionComparison.transcribedHanzi, card.note.hanzi), card.note.hanzi, [], card.note.pinyin ?? '')
      : null),
    [sentenceAttempt, transcriptionComparison, card.note.hanzi, card.note.pinyin],
  );
  const sentenceSaid = sentenceRestored?.text ?? '';
  const sentenceTask = readSentenceTask(card.note.hanzi, card.note.english);
  // He said one of the note's example sentences: nothing to read (no Jev call). Waits for the set to be read.
  const sentenceIsExample = !!sentenceSaid && !!exampleSentences && matchesExampleSentence(sentenceSaid, exampleSentences);
  const instantRequest = useMemo<InstantRequest | null>(
    () => (sentenceSaid && exampleSentences && !sentenceIsExample
      ? { surface: 'read_sentence', answer: sentenceSaid, input: 'spoken', words: [card.note.hanzi], task: sentenceTask }
      : null),
    [sentenceSaid, card.note.hanzi, sentenceTask, exampleSentences, sentenceIsExample],
  );
  const instant = useInstantFeedback(instantRequest, !effectiveOffline);
  // The sentence's own verdict (shared/instant-feedback `sentenceTone`): the box's colour; the word is a green pill.
  const readSentenceTone: SentenceTone | null = !sentenceAttempt ? null : sentenceTone({
    exampleMatch: sentenceIsExample,
    result: instant.status === 'done' ? instant.response.result : null,
    reading: !effectiveOffline && (instant.status === 'loading' || (instant.status === 'idle' && !sentenceIsExample)),
  });
  // The take the card came back with already has its "You said": not transcribed again.
  const restoredTakeRef = useRef<Blob | null>(restored.transcription ? restored.recording : null);

  // Microphone device selection (persisted in localStorage)
  const [micDeviceId, setMicDeviceId] = useState<string>(() =>
    localStorage.getItem('preferredMicDeviceId') || ''
  );
  const [availableMics, setAvailableMics] = useState<MediaDeviceInfo[]>([]);

  // Say the answer (typing cards, docs/STUDY_SESSION.md): 🎤 streams to the same live
  // transcriber as a read card's take; at ⏹ the transcript waits on the REVIEW step (big hanzi +
  // pinyin; 🔁 Retry · ✏️ Edit · ✓ Submit) unless Settings → Cards & answers → "Skip the review" checks it at once.
  // `spokenText` = the answer as spoken — while the box still holds exactly it, the back checks it in
  // spoken mode (homophones count by sound).
  const [spokenText, setSpokenText] = useState<string | null>(() => restored.spoken?.text || null);
  // The spoken answer went through the review step (study.spoken_answer_checked `reviewed`).
  const spokenReviewedRef = useRef(restored.spoken?.reviewed ?? false);
  const [micHint, setMicHint] = useState(false);
  // "🎤 Say it again" tapped offline (answer side): it needs a connection, like the 🎤.
  const [sayAgainHint, setSayAgainHint] = useState(false);
  // Voice first (docs/STUDY_SESSION.md): a typing card's question opens on the big 🎤, no box and no
  // keyboard; ✏️ Type switches THIS card to the box (focused). A resumed card with an answer in the
  // box, or a transcript sent to the box by ✏️ Edit, shows the box.
  const [typingMode, setTypingMode] = useState(() => !!restored.answer.trim());
  // ✏️ Edit on a "Say it again" review: the box on the question side.
  const [sayAgainDraft, setSayAgainDraft] = useState('');
  // "🎤 Say it" practice (answer side after 👁 Show answer with no attempt): what he said last, shown
  // as "You said" only — never the card's answer, so the rating flow and user_answer are untouched.
  const [practiceSaid, setPracticeSaid] = useState<string | null>(() => restored.practiceSaid);
  const spoken = useSpokenAnswer({
    recorder: { startRecording, stopRecording, cancelRecording, clearRecording, restoreRecording },
    micDeviceId,
    cardType: card.card_type,
    answer: card.note.hanzi,
    online: aiAvailable,
    currentTake: audioBlob,
    where,
    // The tone check (docs/STUDY_SESSION.md "Tone check"): the take goes to Azure the moment it ends, beside its
    // transcript, against the expected hanzi — the example he picked, else the card's word. Never awaited.
    onTake: (take, { practice }) => {
      const example = practice ? null : chosenExample;
      const reference = toneCheckReference(card.note.hanzi, example?.hanzi);
      const syllables = toneCheckSyllables(reference, example?.hanzi?.trim() ? example.pinyin : card.note.pinyin, (t) => autoPinyin(t));
      void startToneCheck(take, reference, readToneCheckMode(), {}, syllables);
    },
    onResult: ({ text, transcript, submit, again, reviewed, practice }) => {
      if (practice) {
        // Practice: shown as "You said" (spoken check, the yellow decal for a sentence), then the
        // card's own clip once — like Say it again. The answer and the rating are left alone.
        setPracticeSaid(transcript);
        spokenReviewedRef.current = reviewed;
        trackSpokenCheck(transcript, true, true);
        scheduleReplayRef.current();
        return;
      }
      setUserAnswer(text);
      setSpokenText(transcript);
      spokenReviewedRef.current = reviewed;
      if (again) {
        // Say it again: the new answer, checked (in spoken mode unless edited) as the card turns back
        // to the answer, then the card's own clip once — like Record again on a read card.
        if (text === transcript) trackSpokenCheck(text, true);
        scheduleReplayRef.current();
        return;
      }
      if (submit) revealOrRoundRef.current(!!text.trim());
      else {
        // ✏️ Edit: the transcript in the box, focused, keyboard up; Check / Enter submits it.
        setTypingMode(true);
        window.setTimeout(() => {
          const el = inputRef.current;
          if (!el) return;
          el.focus();
          el.setSelectionRange?.(el.value.length, el.value.length);
        }, 0);
      }
    },
  });
  // The card's in-memory extras (services/studyResume.ts): the take and its "You said", the grid, a
  // spoken answer's transcript and a practice transcript — so it comes back from the coach as it was.
  useEffect(() => {
    if (doneWithCardRef.current || !scope) return;
    saveResumeExtras({
      cardId: card.id,
      recording: audioBlob,
      mc: shuffledMcOptions ? { rows: shuffledMcOptions, selections: mcSelections, answered: mcAnswered, showing: showMultipleChoice } as ResumeMcState : null,
      transcription: transcriptionComparison,
      spoken: spokenText ? { text: spokenText, reviewed: spokenReviewedRef.current, example: chosenExampleKey } : null,
      practiceSaid,
    });
  }, [scope, card.id, audioBlob, shuffledMcOptions, mcSelections, mcAnswered, showMultipleChoice, transcriptionComparison, spokenText, practiceSaid, chosenExampleKey]);
  // A read card's take outlives a reload too (IndexedDB; services/studyResume.ts) — its "You said" comes back
  // from the resume point, the take itself from here (played, uploaded with the review).
  useEffect(() => {
    if (doneWithCardRef.current || !scope || card.card_type !== READ_CARD_TYPE) return;
    if (audioBlob) persistResumeTake(card.id, audioBlob);
  }, [scope, card.id, card.card_type, audioBlob]);
  // Resume point (shared/study/resume.ts): the card on screen, revealed or not, its answer and
  // time so far — saved as it changes and when leaving, so coming back to Study (from the coach,
  // Home, a reload) shows this card again as it was. Cleared once it is rated.
  const savePoint = useCallback(() => {
    if (doneWithCardRef.current || !scope) return;
    saveResumePoint({
      day: getLocalDateString(),
      scope,
      card_id: card.id,
      revealed: flipped,
      answer: userAnswer,
      elapsed_ms: Date.now() - startTime,
      ...(roundOpen ? { round_open: true } : {}),
      ...(gateKeys.length ? { sentences_right: gateKeys } : {}),
      ...(feedbackOpen ? { feedback_open: true } : {}),
      ...(gaveUp ? { gave_up: true } : {}),
      ...(roundLog.length ? { round_log: roundLog } : {}),
      ...(listenShown?.length ? { listen_shown: listenShown } : {}),
      ...(productionShown?.length ? { production_shown: productionShown } : {}),
      // How the answer was given + what its answer side shows (a spoken answer's / a take's "You said"), so a
      // reload brings it back the same — never a spoken answer as a typed one (docs/STUDY_SESSION.md).
      ...resumeAnswerFields({
        cardType: card.card_type,
        answer: userAnswer,
        spokenText,
        spokenReviewed: spokenReviewedRef.current,
        exampleKey: chosenExampleKey,
        practiceSaid,
        takeTranscript: hasTake ? transcriptionComparison?.transcribedHanzi : null,
      }),
    });
  }, [scope, card.id, card.card_type, flipped, userAnswer, startTime, roundOpen, gateKeys, feedbackOpen, gaveUp, roundLog, listenShown, productionShown, spokenText, chosenExampleKey, practiceSaid, hasTake, transcriptionComparison]);
  const savePointRef = useRef(savePoint);
  savePointRef.current = savePoint;
  useEffect(() => { savePoint(); }, [savePoint]);
  useEffect(() => () => savePointRef.current(), []);
  // The transcript on review, with the device's pinyin under it (the app's one automatic pinyin).
  const spokenReviewPinyin = useMemo(
    () => (spoken.phase === 'review' || spoken.phase === 'editing' ? devicePinyinLine(spoken.finalText) : ''),
    [spoken.phase, spoken.finalText],
  );
  useEffect(() => {
    if (spoken.phase === 'editing') setSayAgainDraft(spoken.finalText);
  }, [spoken.phase, spoken.finalText]);
  // A "Say it again" is under way: the card shows the question (listening / finishing / failed).
  const sayingAgain = flipped && spoken.again && spoken.active;

  // Track initial 0.5s delay to prevent accidental stop clicks
  const [isRecordingDelayActive, setIsRecordingDelayActive] = useState(false);
  const recordingDelayTimeoutRef = useRef<number | null>(null);

  // Live transcription (Soniox): the take streams while the learner speaks, so the
  // transcript is final right after Stop. `liveAllowedRef` = online and not forced offline.
  const liveAllowedRef = useRef(false);
  const liveRef = useRef<LiveTranscriber | null>(null);
  const livePromiseRef = useRef<Promise<string> | null>(null);
  useEffect(() => () => { liveRef.current?.abort(); }, []);

  // Enhanced startRecording with 0.5s delay
  const startRecordingWithDelay = useCallback((skipDelay = false, keepPrevious = false) => {
    // Clear any existing timeout
    if (recordingDelayTimeoutRef.current) {
      clearTimeout(recordingDelayTimeoutRef.current);
    }

    liveRef.current?.abort();
    liveRef.current = null;
    livePromiseRef.current = null;
    const live = liveAllowedRef.current && !liveSessionUnavailable() ? new LiveTranscriber(getLiveSession()) : null;
    liveRef.current = live;

    // Start recording with selected device
    startRecording(micDeviceId || undefined, live ? {
      onChunk: (chunk) => live.push(chunk),
      onStop: () => {
        const p = live.finish();
        p.catch(() => { /* falls back to the upload in useTranscription */ });
        livePromiseRef.current = p;
      },
    } : undefined, keepPrevious);

    // Only enable delay flag if not skipping
    if (!skipDelay) {
      setIsRecordingDelayActive(true);

      // Clear delay after 500ms
      recordingDelayTimeoutRef.current = window.setTimeout(() => {
        setIsRecordingDelayActive(false);
        recordingDelayTimeoutRef.current = null;
      }, 500);
    }
  }, [startRecording, micDeviceId]);

  // Enhanced stopRecording that clears delay state
  const stopRecordingWithDelay = useCallback(() => {
    // Clear any active delay timeout
    if (recordingDelayTimeoutRef.current) {
      clearTimeout(recordingDelayTimeoutRef.current);
      recordingDelayTimeoutRef.current = null;
    }
    setIsRecordingDelayActive(false);
    stopRecording();
  }, [stopRecording]);

  // Clean up timeout on unmount
  useEffect(() => {
    return () => {
      if (recordingDelayTimeoutRef.current) {
        clearTimeout(recordingDelayTimeoutRef.current);
      }
    };
  }, []);

  // Track which card we've played audio for to prevent re-triggering
  const playedAudioForRef = useRef<string | null>(null);

  const cardInfo = CARD_TYPE_INFO[card.card_type];
  const isTypingCard = cardInfo.action === 'type';
  const isSpeakingCard = cardInfo.action === 'speak';

  const askTyped = useMemo(
    () => (isTypingCard && userAnswer ? { answer: userAnswer, correct: card.note.hanzi } : null),
    [isTypingCard, userAnswer, card.note.hanzi],
  );

  // Keep a ref to recordings so callbacks always see the latest
  const recordingsRef = useRef(recordings);
  recordingsRef.current = recordings;

  // Play audio from recording at given index, or fall back to note's primary audio
  const playRecordingAtIndex = useCallback((index: number) => {
    const recs = recordingsRef.current;
    if (recs.length > 0) {
      const rec = recs[index % recs.length];
      playAudio(rec.audio_url, card.note.hanzi, API_BASE);
    } else {
      playAudio(card.note.audio_url || null, card.note.hanzi, API_BASE);
    }
  }, [card.note.audio_url, card.note.hanzi, playAudio]);

  // Cycle to next recording and play it
  const cycleAndPlay = useCallback(() => {
    const recs = recordingsRef.current;
    if (recs.length > 0) {
      const nextIndex = recs.length > 1 ? (recordingIndex + 1) % recs.length : 0;
      setRecordingIndex(nextIndex);
      playRecordingAtIndex(nextIndex);
    } else {
      playRecordingAtIndex(0);
    }
  }, [recordingIndex, playRecordingAtIndex]);

  // Generate new audio with a random MiniMax voice at the default speed
  const generateStudyAudio = useCallback(async () => {
    setIsGeneratingStudyAudio(true);
    try {
      const randomVoice = MINIMAX_VOICES[Math.floor(Math.random() * MINIMAX_VOICES.length)];
      const voiceName = randomVoice.name.replace(/\s*\(.*\)$/, '');
      const newRecording = await generateNoteAudioRecording(card.note.id, 'minimax', {
        speed: DEFAULT_TTS_SPEED,
        voiceId: randomVoice.id,
        speakerName: voiceName,
      });
      // Invalidate and refetch recordings list so React re-renders with new data
      await queryClient.invalidateQueries({ queryKey: ['noteRecordings', card.note.id] });
      // Play the newly generated recording immediately using its URL
      playAudio(newRecording.audio_url, card.note.hanzi, API_BASE);
    } catch (error) {
      console.error('Failed to generate study audio:', error);
    } finally {
      setIsGeneratingStudyAudio(false);
    }
  }, [card.note.id, card.note.hanzi, queryClient, playAudio]);

  // Focus the box of a typing card once it is showing (voice first: only after ✏️ Type, or offline).
  useEffect(() => {
    if (isTypingCard && inputRef.current && !flipped) {
      inputRef.current.focus();
    }
  }, [isTypingCard, flipped, typingMode, aiAvailable]);

  // Listening cards: the question is "Listen in context" (components/study/ListenContext.tsx),
  // which auto-plays the FIRST SENTENCE as the card shows (the word only when no sentence has a
  // clip) — once per card (playedAudioForRef). Its numbers go out as study.listen_context once
  // the card is answered.
  const listenStatsRef = useRef<{ cardId: string; stats: ListenContextStats } | null>(null);
  const onListenStats = useCallback((stats: ListenContextStats) => {
    listenStatsRef.current = { cardId: card.id, stats };
  }, [card.id]);
  // 💬 Context mode (docs/STUDY_SESSION.md "Context mode"): a conversation with a picture instead of the sentences.
  const contextOn = useContextMode() && !!inStudySession && !pass && card.card_type === 'audio_to_hanzi';
  const contextScene = useContextScene(contextOn ? { noteId: card.note.id, hanzi: card.note.hanzi } : null, aiAvailable);
  // Switched on over an open card: its conversation starts by itself, like on a new card.
  useEffect(() => {
    if (contextOn) playedAudioForRef.current = null;
  }, [contextOn]);
  const contextStatsRef = useRef<{ cardId: string; stats: ContextSceneStats } | null>(null);
  const contextTrackedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!flipped || !contextOn || contextScene === undefined || contextTrackedRef.current === card.id) return;
    contextTrackedRef.current = card.id;
    const s = contextStatsRef.current?.cardId === card.id ? contextStatsRef.current.stats : null;
    track('study.context_scene', {
      had: !!contextScene, picture: !!contextScene?.image_key, plays: s?.plays ?? 0, line_taps: s?.lineTaps ?? 0, word_plays: s?.wordPlays ?? 0,
    });
  }, [flipped, contextOn, contextScene, card.id]);
  const listenTrackedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!flipped || card.card_type !== 'audio_to_hanzi' || listenTrackedRef.current === card.id) return;
    const entry = listenStatsRef.current;
    if (!entry || entry.cardId !== card.id) return;
    listenTrackedRef.current = card.id;
    track('study.listen_context', listenContextProps(entry.stats));
  }, [flipped, card.id, card.card_type]);

  // Reset the played audio ref when card changes
  useEffect(() => {
    return () => {
      playedAudioForRef.current = null;
    };
  }, [card.id]);

  // Auto-audio (docs/AUDIO.md; the web twin of the Lab's NoteAudioFixer): a card
  // without its word / sentence clip — or whose clip failed to load — asks the
  // server to make it (interactive priority; queued when MiniMax is busy) and
  // checks back while the card is up. Skipped offline: no network calls then.
  const [audioComing, setAudioComing] = useState(false);
  const onUpdateNoteRef = useRef(onUpdateNote);
  onUpdateNoteRef.current = onUpdateNote;
  useEffect(() => {
    setAudioComing(false);
  }, [card.note.id]);
  useEffect(() => {
    if (!aiAvailable) return;
    const noteId = card.note.id;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      ensureAudioForNote({
        id: noteId,
        audio_url: card.note.audio_url,
        sentence_clue: card.note.sentence_clue,
        sentence_clue_audio_url: card.note.sentence_clue_audio_url,
      }).then((res) => {
        if (cancelled) return;
        if (!res) {
          setAudioComing(false);
          return;
        }
        if (Object.keys(res.patch).length > 0) onUpdateNoteRef.current({ id: noteId, ...res.patch });
        const pending = isPending(res.response.word) || isPending(res.response.sentence);
        setAudioComing(pending);
        const wait = nextAskInMs(noteId);
        if (pending && wait !== null) timer = setTimeout(ask, Math.max(wait, 1000));
      }).catch((err) => {
        if (!cancelled) setAudioComing(false);
        console.error('[StudyCard] ensure-audio failed:', err);
      });
    };
    ask();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [card.note.id, card.note.audio_url, card.note.sentence_clue, card.note.sentence_clue_audio_url, aiAvailable, brokenTick]);
  // The word's own clip is the one we wait for; the sentence row shows its own ▶ when it lands.
  const wordAudioComing = audioComing && !card.note.audio_url;

  // Load review history and enumerate mics when debug modal opens
  useEffect(() => {
    if (showDebug) {
      setDebugCopyMsg(null);
      getCardReviewEvents(card.id).then(setReviewHistory);
      // Enumerate audio input devices
      navigator.mediaDevices.enumerateDevices()
        .then(devices => setAvailableMics(devices.filter(d => d.kind === 'audioinput')))
        .catch(() => {});
    }
  }, [showDebug, card.id]);


  // Transcribe as soon as a take exists (not on flip), so "You said" is usually ready by the
  // time the answer shows: the live (Soniox) result when it streamed, else the upload.
  liveAllowedRef.current = isSpeakingCard && aiAvailable;
  useEffect(() => {
    // Read cards record a take; typing cards' 🎤 says the answer — both stream live.
    if ((isSpeakingCard || isTypingCard) && aiAvailable) prefetchLiveSession();
  }, [isSpeakingCard, isTypingCard, aiAvailable]);

  // A spoken answer, checked: which way it went (enums only — never the transcript).
  const answerWasSpoken = isTypingCard && !!spokenText && userAnswer.trim() === spokenText;
  // A card back from the coach was checked (and reported) before it left.
  const spokenCheckTracked = useRef(!!restored.spoken?.text && !!restored.point?.revealed);
  function trackSpokenCheck(answer: string, retry: boolean, practice = false) {
    const alts: string[] = card.note.alternatives ? (() => { try { return JSON.parse(card.note.alternatives!); } catch { return []; } })() : [];
    const verdict = checkSpokenAnswer(answer, card.note.hanzi, alts, card.note.pinyin);
    track('study.spoken_answer_checked', {
      card_type: card.card_type,
      verdict,
      retry,
      reviewed: spokenReviewedRef.current,
      practice,
      ...(where ? { where } : {}),
    });
    // "Or say a sentence": was it a sentence with the word, the word, or no word (enums only).
    if (productionSentenceApplies(card.card_type, card.note.hanzi)) {
      const attempt = isProductionSentenceAttempt({ cardType: card.card_type, hanzi: card.note.hanzi, transcript: answer, verdict });
      const chosen = !practice && !!chosenExample;
      if (attempt || chosen || productionExampleList.length > 0) {
        track('study.production_sentence_said', { chosen, result: productionSentenceOutcome(attempt, verdict), ...(where ? { where } : {}) });
      }
    }
  }
  useEffect(() => {
    if (!flipped || !answerWasSpoken || spokenCheckTracked.current) return;
    spokenCheckTracked.current = true;
    trackSpokenCheck(userAnswer, false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flipped, answerWasSpoken, userAnswer, card.card_type, card.note.alternatives, card.note.hanzi, card.note.pinyin]);
  useEffect(() => {
    if (isSpeakingCard && audioBlob) {
      if (audioBlob === restoredTakeRef.current) return; // its "You said" came back with it
      restoredTakeRef.current = null;
      transcribe(audioBlob, card.note.hanzi, card.note.pinyin, livePromiseRef.current);
    }
  }, [isSpeakingCard, audioBlob, card.note.hanzi, card.note.pinyin, transcribe]);

  // Auto-play audio when answer is revealed. While the real clip is on its way,
  // wait for it instead of reading the word in the device's robotic voice: the
  // effect runs again (and plays) when the clip arrives. A tap on ▶ still
  // falls back to the device voice.
  useEffect(() => {
    if (flipped) {
      if (wordAudioComing && recordingsRef.current.length === 0) return;
      // Small delay to ensure any previous audio is fully stopped
      const timer = setTimeout(() => {
        playRecordingAtIndex(0);
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [flipped, playRecordingAtIndex, wordAudioComing]);

  // After a Record again: the new take has been saved and the card is back on the answer —
  // the reveal's auto-play once more (the same clip, recordings in turn), so the right
  // pronunciation follows straight after his own. His own take's playback stops for it; a
  // clip still on its way is left to the reveal effect above, which plays it when it lands.
  const playAfterReRecordRef = useRef(() => {});
  playAfterReRecordRef.current = () => {
    recordingPlayerRef.current.stop();
    if (wordAudioComing && recordingsRef.current.length === 0) return;
    playRecordingAtIndex(0);
  };
  const replayTimerRef = useRef<number | null>(null);
  useEffect(() => () => { if (replayTimerRef.current) clearTimeout(replayTimerRef.current); }, []);
  const scheduleReplayRef = useRef(() => {});
  scheduleReplayRef.current = () => {
    if (replayTimerRef.current) clearTimeout(replayTimerRef.current);
    replayTimerRef.current = window.setTimeout(() => {
      replayTimerRef.current = null;
      playAfterReRecordRef.current();
    }, 50);
  };
  useEffect(() => {
    if (!replayAfterReRecordRef.current || !audioBlob || !flipped) return;
    replayAfterReRecordRef.current = false;
    scheduleReplayRef.current();
  }, [audioBlob, flipped]);

  const handleFlip = () => {
    if (!flipped) {
      // Something was tried: a typed / spoken / picked answer, or a read card's take.
      revealOrRound(isTypingCard ? !!userAnswer.trim() : !!audioBlob);
    }
  };

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pressRef.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  };

  const handleCardClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!flipped) return; // unrevealed: the card's own buttons do the revealing
    if (reRecording) {
      // Record again: a tap anywhere on the card stops the take (and turns back to the answer).
      pressRef.current = null;
      if (isRecording) stopRecordingWithDelay();
      return;
    }
    if (sayingAgain) {
      // Say it again: a tap anywhere stops the take; the answer comes back once it is checked.
      pressRef.current = null;
      if (spoken.listening) spoken.stop();
      return;
    }
    const down = pressRef.current;
    pressRef.current = null;
    const tap = isPeekTap({
      target: e.target,
      container: e.currentTarget,
      down,
      up: { x: e.clientX, y: e.clientY, t: e.timeStamp },
      selection: window.getSelection?.()?.toString() ?? '',
    });
    if (!tap) return;
    if (!peeking) backScrollRef.current = e.currentTarget.scrollTop;
    setPeeking(!peeking);
    setPeekFlips((n) => n + 1);
  };

  // A tap on the dimmed ratings while peeking (StudyCardFooter `peek`): nothing is rated — the card turns
  // back to the answer, where the ratings work again (docs/STUDY_SESSION.md "Peek at the question").
  const peekBackToAnswer = () => {
    track('study.rating_blocked_peek', { card_type: card.card_type, where: pass ? 'homework' : 'session' });
    setPeeking(false);
    setPeekFlips((n) => n + 1);
  };

  // The answer side comes back where it was scrolled to; the question starts at the top.
  useLayoutEffect(() => {
    const el = cardContentRef.current;
    if (!el || !flipped) return;
    el.scrollTop = peeking ? 0 : backScrollRef.current;
  }, [peeking, flipped]);

  // Cancel a Record again: the new take is thrown away, the previous one stays as it was.
  const cancelReRecord = useCallback(() => {
    replayAfterReRecordRef.current = false;
    liveRef.current?.abort();
    liveRef.current = null;
    livePromiseRef.current = null;
    cancelRecording();
  }, [cancelRecording]);
  // Back / Esc on the question side: cancels whichever take is recording there.
  const cancelReRecordRef = useRef(cancelReRecord);
  cancelReRecordRef.current = sayingAgain ? spoken.cancel : cancelReRecord;

  // Say it again: the question while the new take is said, the answer again once it is checked or
  // cancelled — the same peek flip as Record again. The previous verdict stays hidden meanwhile.
  const sayAgainShownRef = useRef(false);
  useEffect(() => {
    if (sayingAgain && !sayAgainShownRef.current) {
      sayAgainShownRef.current = true;
      backScrollRef.current = cardContentRef.current?.scrollTop ?? 0;
      setPeeking(true);
      setPeekFlips((n) => n + 1);
    } else if (!sayingAgain && sayAgainShownRef.current) {
      sayAgainShownRef.current = false;
      setPeeking(false);
      setPeekFlips((n) => n + 1);
    }
  }, [sayingAgain]);

  // Record again: the question side as recording starts, the answer side once it stops
  // (saved or cancelled). The microphone failing to open leaves the answer where it was.
  useEffect(() => {
    if (!reRecording) return;
    if (isRecording) {
      if (!reRecordStartedRef.current) {
        reRecordStartedRef.current = true;
        backScrollRef.current = cardContentRef.current?.scrollTop ?? 0;
        setReRecordSeconds(0);
        setPeeking(true);
        setPeekFlips((n) => n + 1);
      }
    } else if (reRecordStartedRef.current) {
      reRecordStartedRef.current = false;
      setReRecording(false);
      setPeeking(false);
      setPeekFlips((n) => n + 1);
    }
  }, [reRecording, isRecording]);
  useEffect(() => {
    if (recorderError && reRecording && !reRecordStartedRef.current) {
      replayAfterReRecordRef.current = false;
      setReRecording(false);
    }
  }, [recorderError, reRecording]);
  // The time so far, on the question side.
  useEffect(() => {
    if (!reRecording || !isRecording) return;
    const id = window.setInterval(() => setReRecordSeconds((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [reRecording, isRecording]);
  // Back (the Android back gesture in the app, the browser's back) and Esc cancel a Record
  // again instead of leaving Study: a history entry is pushed for the take and popped after.
  const recordingOnQuestion = reRecording || sayingAgain;
  useEffect(() => {
    if (!recordingOnQuestion) return;
    window.history.pushState({ ...(window.history.state ?? {}), studyRerecord: true }, '');
    let popped = false;
    const onPop = () => { popped = true; cancelReRecordRef.current(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cancelReRecordRef.current(); };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      if (!popped && (window.history.state as { studyRerecord?: boolean } | null)?.studyRerecord) window.history.back();
    };
  }, [recordingOnQuestion]);
  // The take lock (docs/STUDY_SESSION.md "While a take is recording"): the card's own recorder — the read
  // card's take, Say the answer, Record again / Say it again. While it records, ✕ / ↺ / back stop it instead
  // of leaving (Record again / Say it again keep their own back above: it cancels the new take).
  useReportTake(
    takePhase(spoken.listening || (!spoken.busy && isRecording), spoken.phase === 'finishing'),
    () => {
      if (spoken.listening) spoken.stop();
      else if (isRecording) stopRecordingWithDelay();
    },
    { ownBack: recordingOnQuestion },
  );


  const handleGenerateSentenceClue = async (
    options?: { modifier?: 'simple' | 'complex' | 'variation' | 'custom'; customPrompt?: string }
  ) => {
    setIsGeneratingSentence(true);
    try {
      const updatedNote = await generateSentenceClue(card.note.id, options);
      // Update the local card with the new sentence clue
      onUpdateNote(updatedNote);
      // Also update IndexedDB
      await db.notes.update(card.note.id, {
        sentence_clue: updatedNote.sentence_clue,
        sentence_clue_pinyin: updatedNote.sentence_clue_pinyin,
        sentence_clue_translation: updatedNote.sentence_clue_translation,
        sentence_clue_audio_url: updatedNote.sentence_clue_audio_url,
      });
      setShowSentenceClue(true);
    } catch (error) {
      console.error('Failed to generate sentence clue:', error);
      if (error instanceof Error && error.message === 'Note not found') {
        setDataError('This card has a missing note in the database. Please skip this card.');
      }
    } finally {
      setIsGeneratingSentence(false);
    }
  };


  // Fetch sentence chunks for clickable words whenever sentence_clue changes
  const sentenceClueForChunks = card.note.sentence_clue;
  const noteIdForChunks = card.note.id;
  useEffect(() => {
    if (!sentenceClueForChunks || !isOnline) return;
    const cacheKey = `${noteIdForChunks}:${sentenceClueForChunks}`;
    if (sentenceChunkCache[cacheKey]) return;
    analyzeSentence(sentenceClueForChunks)
      .then((breakdown) => {
        setSentenceChunkCache((prev) => ({ ...prev, [cacheKey]: breakdown.chunks }));
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteIdForChunks, sentenceClueForChunks, isOnline]);


  const handleGenerateFunFact = async () => {
    setIsGeneratingFunFact(true);
    try {
      const updatedNote = await generateExplanation(card.note.id);
      onUpdateNote(updatedNote);
      await db.notes.update(card.note.id, { fun_facts: updatedNote.fun_facts });
    } catch (error) {
      console.error('Failed to write an explanation:', error);
      if (error instanceof Error && error.message === 'Note not found') {
        setDataError('This card has a missing note in the database. Please skip this card.');
      }
    } finally {
      setIsGeneratingFunFact(false);
    }
  };

  // Auto-write explanations and sentence clues in background when missing
  const bgGenTriggeredRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOnline || bgGenTriggeredRef.current === card.note.id) return;
    bgGenTriggeredRef.current = card.note.id;

    const bgGenerate = async () => {
      // Write the explanation if missing
      if (!card.note.fun_facts) {
        try {
          const updatedNote = await generateExplanation(card.note.id);
          onUpdateNote(updatedNote);
          await db.notes.update(card.note.id, { fun_facts: updatedNote.fun_facts });
        } catch (error) {
          console.error('[bg] Failed to write an explanation:', error);
          // Silently skip Note not found — note may have been deleted on server.
          // The card still works; it just won't have an explanation.
        }
      }
      // Generate sentence clue if missing
      if (!card.note.sentence_clue) {
        try {
          const updatedNote = await generateSentenceClue(card.note.id);
          onUpdateNote(updatedNote);
          await db.notes.update(card.note.id, {
            sentence_clue: updatedNote.sentence_clue,
            sentence_clue_pinyin: updatedNote.sentence_clue_pinyin,
            sentence_clue_translation: updatedNote.sentence_clue_translation,
            sentence_clue_audio_url: updatedNote.sentence_clue_audio_url,
          });
        } catch (error) {
          console.error('[bg] Failed to generate sentence clue:', error);
          // Silently skip Note not found — note may have been deleted on server.
        }
      }
    };
    bgGenerate();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.note.id, isOnline]);

  const applyMcOptions = (rows: McOptionRow[], hideInitially: boolean) => {
    const shuffled = shuffleMcOptions(rows);
    setShuffledMcOptions(shuffled);
    setMcSelections(initialMcSelections(shuffled));
    setMcAnswered(false);
    if (hideInitially) {
      setMcReady(true);
    } else {
      setShowMultipleChoice(true);
    }
  };

  // Generate options on the server and cache them on the note. Wrapped by
  // loadMultipleChoice, which applies the 8s timeout and the offline rule.
  const generateMcOptions = async (fresh = false): Promise<string | null> => {
    // The server may already hold options (made ahead by the sync's prefetch, or on another device).
    if (!fresh) {
      const existing = await getNote(card.note.id).catch(() => null);
      if (existing && parseMcOptions(existing.multiple_choice_options)) {
        await db.notes.update(card.note.id, { multiple_choice_options: existing.multiple_choice_options });
        onUpdateNote({ id: card.note.id, multiple_choice_options: existing.multiple_choice_options });
        return existing.multiple_choice_options ?? null;
      }
    }
    const updatedNote = await generateMultipleChoice(card.note.id);
    onUpdateNote(updatedNote);
    await db.notes.update(card.note.id, {
      multiple_choice_options: updatedNote.multiple_choice_options,
    });
    return updatedNote.multiple_choice_options ?? null;
  };

  /**
   * Show (or, for audio cards, pre-load) multiple choice. Cached options are
   * used offline; otherwise a generation request that times out at 8s. On any
   * failure the card falls back to typing with a one-line note — never a
   * spinner that hangs, and never a mode that sticks to the next card.
   */
  const handleShowMultipleChoice = async (hideInitially = false, options: { forceCached?: boolean } = {}) => {
    const cardIdAtStart = card.id;
    setIsGeneratingMC(true);
    setMcFallbackNote(null);
    try {
      const result = await loadMultipleChoice({
        cachedOptions: options.forceCached ? null : card.note.multiple_choice_options,
        online: aiAvailable,
        generate: () => generateMcOptions(!!options.forceCached),
      });
      if (result.status === 'fallback') track('study.mc_fallback', { reason: result.reason, card_type: card.card_type });
      if (cardIdAtStart !== card.id) return;
      if (result.status === 'ready') {
        applyMcOptions(result.options, hideInitially);
      } else {
        setSkipMcForCard(true);
        setShowMultipleChoice(false);
        setMcFallbackNote(result.message);
      }
    } finally {
      setIsGeneratingMC(false);
    }
  };

  const revealMultipleChoice = () => {
    setMcReady(false);
    setShowMultipleChoice(true);
  };

  // Auto-show multiple choice for pinyin-only cards or audio_to_hanzi cards.
  // Offline with nothing cached: straight to typing, no pre-load, no spinner.
  const autoMcTriggeredRef = useRef<string | null>(restored.mc || restored.point?.revealed ? card.id : null);
  const isAudioCard = card.card_type === 'audio_to_hanzi';
  const hasCachedMc = parseMcOptions(card.note.multiple_choice_options) !== null;
  const shouldAutoMC = (card.note.pinyin_only && card.card_type === 'meaning_to_hanzi') || isAudioCard;
  useEffect(() => {
    if (shouldAutoMC && !showMultipleChoice && !mcReady && autoMcTriggeredRef.current !== card.id) {
      autoMcTriggeredRef.current = card.id;
      if (!aiAvailable && !hasCachedMc) {
        setSkipMcForCard(true);
        track('study.mc_fallback', { reason: 'offline', card_type: card.card_type });
        return;
      }
      // Audio cards: load MC in background but keep hidden until user reveals
      handleShowMultipleChoice(isAudioCard);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id, shouldAutoMC]);

  const handleRegenerateMC = () => handleShowMultipleChoice(false, { forceCached: true });

  const playSentenceClue = () => {
    if (card.note.sentence_clue_audio_url) {
      playAudio(card.note.sentence_clue_audio_url, card.note.sentence_clue || '', API_BASE);
    }
  };

  const handleRate = (rating: Rating) => {
    // Good / Easy greyed while the sentences wait reach here only on their second tap (HardModeRatings,
    // `overrideTap` — Jerome: "I don't like the locked answers … but I can still override it").
    if (gate.needed > 0) {
      track('study.sentence_gate', { action: 'rated', unlocked: !gate.locked, needed: gate.needed, got: gate.got, card_type: card.card_type });
    }
    doneWithCardRef.current = true;
    const timeSpent = Date.now() - startTime;
    // The tutor's note was on screen for this review — show it once only.
    for (const note of tutorNotes) {
      markRecordingNoteSeen(note.id).catch(() => {});
    }
    // Rated while a "Say it again" is under way: it is dropped, the answer and take before it are kept.
    const take = sayingAgain ? spoken.keptTake() : audioBlob;
    if (sayingAgain) spoken.cancel();
    track('study.card_rated', { rating: RATING_KEYS[rating], card_type: card.card_type, queue: QUEUE_KEYS[card.queue] ?? null, time_ms: timeSpent, recorded: !!take, multiple_choice: showMultipleChoice });
    // Its characters are seen now: no shimmer on later cards (this one keeps it while shown).
    // (The flashcard session only: the study queue's next load re-primes the set from the DB anyway.)
    if (inStudySession) noteCharactersSeen(card.note.hanzi);
    // Call parent's rate function - handles both state update and DB write
    onRate(rating, timeSpent, userAnswer || undefined, take || undefined);
  };

  /** A note's text fields onto the card on screen and into IndexedDB (offline-first). */
  const applyNoteFields = (fields: Partial<Note>) => {
    onUpdateNote(fields);
    const local: Partial<Note> = {};
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) (local as Record<string, unknown>)[k] = v;
    db.notes.update(card.note.id, local).catch((err) => console.error('[Study] local note update failed', err));
  };

  /**
   * Claude's card tools of one finished reply (shared/claude/cardTools.ts): the server already made
   * the change; the device's study state follows it — once per reply.
   */
  const processToolResults = (results: CardToolResult[], reply: { id: string }) => {
    const effects = cardToolEffects(results);
    if (effects.edited) {
      const edited = effects.edited;
      const before: Partial<Note> = {
        hanzi: card.note.hanzi,
        pinyin: card.note.pinyin,
        english: card.note.english,
        fun_facts: card.note.fun_facts,
        sentence_clue: card.note.sentence_clue,
        sentence_clue_pinyin: card.note.sentence_clue_pinyin,
        sentence_clue_translation: card.note.sentence_clue_translation,
      };
      editBeforeRef.current.set(reply.id, { before, edited });
      const fields: Partial<Note> = {};
      for (const [k, v] of Object.entries(edited)) if (v !== undefined) (fields as Record<string, unknown>)[k] = v;
      applyNoteFields(fields);
    }
    if (effects.deleted) {
      setCardDeleted(true);
      // Remove from IndexedDB (note, cards, checkpoints, sentences)
      removeNotesLocally([card.note.id]).catch(err => console.error('[Study] local removal failed', err));
      // Advance after a short delay so user can see the confirmation
      doneWithCardRef.current = true;
      clearResumePoint(card.id);
      setTimeout(() => onDeleteCurrentCard(), 2000);
    }
    // Cards made on the server: an incremental sync brings them into IndexedDB now.
    if (effects.cardsAdded > 0) syncService.incrementalSync().catch(console.error);
    // A mini lesson: pulled into the local cache (and its media prefetched), offline too.
    if (effects.lessons > 0) {
      syncCustomLessons()
        .then(() => prefetchCustomLessonMedia())
        .catch(console.error);
    }
    // ⚡ Study it today: the device's pocket from the server's.
    if (effects.bumped.length > 0) syncBumps().catch(console.error);
    for (const r of results) if (r.success) track('study.ask_claude_tool', { action: r.tool, role: 'claude' });
  };

  /** Undo Claude's edit of this card: the changed fields back, as a normal note update. */
  const undoClaudeEdit = async (replyId: string) => {
    const entry = editBeforeRef.current.get(replyId);
    if (!entry) throw new Error('Nothing to undo');
    const patch = undoEditFields(entry.before, entry.edited);
    if (Object.keys(patch).length === 0) return;
    const updated = await updateNoteOnServer(card.note.id, patch);
    applyNoteFields({ ...patch, ...(updated?.updated_at ? { updated_at: updated.updated_at } : {}) });
    editBeforeRef.current.delete(replyId);
  };

  // Render context box if note has conversation context
  const renderContext = () => {
    if (!card.note.context) return null;
    return (
      <div
        className="mb-3 text-light"
        style={{
          fontSize: '0.75rem',
          maxHeight: '80px',
          overflowY: 'auto',
          padding: '0.5rem',
          backgroundColor: 'rgba(255, 255, 255, 0.05)',
          borderRadius: '4px',
          whiteSpace: 'pre-wrap',
          textAlign: 'left',
        }}
      >
        {card.note.context}
      </div>
    );
  };

  const renderFront = () => {
    switch (card.card_type) {
      case 'hanzi_to_meaning':
        return (
          <div className="text-center">
            {renderContext()}
            <p className="text-light mb-1" style={{ fontSize: '0.875rem' }}>{cardInfo.prompt}</p>
            <div className="hanzi hanzi-large">{shimmerText(card.note.hanzi, newChars)}</div>
            <NewCharsLabel newChars={newChars} />
          </div>
        );

      case 'meaning_to_hanzi':
        return (
          <div className="text-center">
            {renderContext()}
            <p className="text-light mb-1" style={{ fontSize: '0.875rem' }}>{cardInfo.prompt}</p>
            {showNoteImage(card.card_type, 'front', picturesOn, card.note.image_key) && (
              <NoteImage imageKey={card.note.image_key} side="front" cardType={card.card_type} testId="study-picture-front" />
            )}
            <div style={{ fontSize: '1.5rem', fontWeight: 500 }}>{card.note.english}</div>
            {/* Or say a sentence: English examples to say in Chinese (needs the 🎤, so online; hidden under a grid / a check). */}
            {(!flipped || sayingAgain) && aiAvailable && !feedbackOpen && !(showMultipleChoice && shuffledMcOptions) && (
              <ProductionSentencePicker
                examples={productionExampleList}
                chosenKey={chosenExample?.key ?? null}
                onPick={setChosenExampleKey}
                where={where}
              />
            )}
          </div>
        );

      case 'audio_to_hanzi': {
        const wordNote = (
          <>
            {wordAudioComing && recordings.length === 0 && (
              <p className="audio-coming-note" role="status">
                <span className="audio-coming-dot" aria-hidden="true" /> Audio coming… (the device voice plays meanwhile)
              </p>
            )}
            {/* "+ New Voice" lives in the ⋯ menu on the back now (D8) */}
            <OfflineAudioNote audioUrl={card.note.audio_url} effectiveOffline={effectiveOffline} />
          </>
        );
        return (
          <div className="text-center">
            {renderContext()}
            <p className="text-light mb-1" style={{ fontSize: '0.875rem' }}>{cardInfo.prompt}</p>
            {contextOn && contextScene === undefined ? null : contextOn && contextScene ? (
              <ContextSceneQuestion
                key={card.id}
                scene={contextScene}
                word={card.note.hanzi}
                autoplay={!flipped && playedAudioForRef.current !== card.id}
                onAutoplayed={() => { playedAudioForRef.current = card.id; }}
                onPlayWord={cycleAndPlay}
                onAutoplayWord={() => playRecordingAtIndex(0)}
                wordNote={wordNote}
                onStats={(stats) => { contextStatsRef.current = { cardId: card.id, stats }; }}
              />
            ) : (
              <>
                {/* Listen in context: the sentences (audio only), then ▶ The word — "Try the
                    sentences first?" before any sentence was heard (shared/study/listenContext.ts). */}
                <ListenContext
                  key={card.id}
                  noteId={card.note.id}
                  word={card.note.hanzi}
                  english={card.note.english}
                  note={card.note}
                  online={aiAvailable}
                  playAudio={(url, text) => playAudio(url, text, API_BASE)}
                  isPlaying={isPlaying}
                  onPlayWord={cycleAndPlay}
                  onAutoplayWord={() => playRecordingAtIndex(0)}
                  wordSuffix={recordings.length > 1 ? ` (${recordingIndex + 1}/${recordings.length})` : ''}
                  autoplay={!flipped && playedAudioForRef.current !== card.id}
                  onAutoplayed={() => { playedAudioForRef.current = card.id; }}
                  onStats={onListenStats}
                  shownKeys={listenShown}
                  onShown={onListenShown}
                  realShownIds={listenRealShown}
                  onRealShown={onListenRealShown}
                  wordNote={wordNote}
                />
                {contextOn && (
                  <p className="context-scene-note" data-testid="context-missing">
                    {aiAvailable ? CONTEXT_MODE_COPY.missing : CONTEXT_MODE_COPY.missingOffline}
                  </p>
                )}
              </>
            )}
          </div>
        );
      }
    }
  };

  const playUserRecording = () => {
    if (audioBlob) {
      recordingPlayerRef.current.play(audioBlob);
    }
  };

  const renderTranscriptionResult = () => {
    if (!isSpeakingCard || !hasTake) return null;

    if (isTranscribing) return <YouSaidPending />;

    if (transcriptionOffline) return <YouSaidOffline />;

    // Never silent: the recording is saved either way, and a tap sends the same take again.
    if (transcriptionError) return <YouSaidFailed onRetry={retryTranscription} signedOut={transcriptionError === SIGNED_OUT_TRANSCRIPTION} />;

    if (transcriptionComparison) {
      const { transcribedHanzi, isMatch, containsExpected, tonesOff } = transcriptionComparison;
      // The same box as a spoken answer on a typing card ("Record again" under the meaning covers the retry).
      // No ▶ on it (Jerome, Nov 2026: a big ▶ pinned to the side "is weirdly placed"): the take plays from
      // ⋯ → "Play my recording".
      return (
        <YouSaid
          hanzi={sentenceRestored?.swap ? sentenceRestored.text : tidySpokenTranscript(transcribedHanzi, card.note.hanzi)}
          // What he said sounds the same either way: the pinyin of the take as heard.
          pinyin={spokenPinyinLine(tidySpokenTranscript(transcribedHanzi, card.note.hanzi))}
          restored={sentenceRestored?.swap ?? null}
          isMatch={isMatch}
          containsExpected={containsExpected}
          tonesOff={!!tonesOff}
          checking={readCheck.checking}
          claude={readCheck.claude}
          expected={card.note.hanzi}
          celebrate={{ celebrated: questionResult === 'right' }}
          onCoach={() => openYouSaidInCoach(transcribedHanzi, 'read')}
          sentence={sentenceAttempt}
          sentenceTone={readSentenceTone}
          sentenceExample={sentenceIsExample}
          // "You said" in English: a sentence take's EN chip (docs/STUDY_SESSION.md "You said in English").
          english={{ online: aiAvailable, cardType: card.card_type, surface: 'read', ...(where ? { where } : {}) }}
          footer={sentenceAttempt && !sentenceIsExample ? (
            <InstantFeedbackLine
              surface="read_sentence"
              state={instant}
              sentence={sentenceSaid}
              fix={{ words: [card.note.hanzi], task: sentenceTask, input: 'spoken' }}
              onCoach={(text) => openYouSaidInCoach(text, 'read')}
              reasonRequest={instantRequest}
              allowFinal
              online={aiAvailable}
              where={pass ? 'homework' : 'session'}
            />
          ) : undefined}
        />
      );
    }

    return null;
  };

  // Re-record from the back: start straight away, keeping the last take (and its "You said")
  // until the new one is saved; the card shows the question while recording (effect below).
  const recordAgain = () => {
    stopAudio();
    recordingPlayerRef.current.stop();
    replayAfterReRecordRef.current = true;
    setReRecording(true);
    startRecordingWithDelay(true, true);
  };

  // "🎤 Say it again" (a typing card answered by speaking): the same turn to the question as
  // Record again, with the live transcript there; the new answer is checked when the take ends.
  const sayAgain = () => {
    stopAudio();
    recordingPlayerRef.current.stop();
    if (!aiAvailable) { setSayAgainHint(true); return; }
    setSayAgainHint(false);
    spoken.startAgain();
  };

  // "🎤 Say it" (practice): revealed with nothing typed or said — say it anyway, in situ. The same
  // turn to the question and review as Say it again; the result is only shown (practiceSaid).
  // The listening card of a word has 🎤 Say it — the word or a sentence instead (SaySentence, one mic on the card).
  const canSayPractice = isTypingCard && !userAnswer.trim() && !saySentenceOn;
  const sayPractice = () => {
    stopAudio();
    recordingPlayerRef.current.stop();
    if (!aiAvailable) { setSayAgainHint(true); return; }
    setSayAgainHint(false);
    spoken.startPractice();
  };
  // ✎ (Check in Coach) on the yellow "You said" box (a sentence said around the answer): that sentence checked
  // in a Claude thread (✏️ Check), then "← Back to your card" — the same resume path as ⋯ → Sentence coach
  // (resume point + in-memory extras keep the card revealed with its "You said").
  const openYouSaidInCoach = (sentence: string, source: 'read' | 'spoken' | 'practice') => {
    const text = sentence.trim();
    if (!text) return;
    stopAudio();
    savePointRef.current();
    track('study.you_said_coach', { card_type: card.card_type, source, ...(where ? { where } : {}) });
    if (scope) setCoachReturn(`/study?autostart=true${scope !== 'all' ? `&deck=${encodeURIComponent(scope)}` : ''}`);
    else if (pass?.coachReturn) setCoachReturn(pass.coachReturn);
    navigate(`/chats/claude/new?${new URLSearchParams({ text, intent: 'check', source: 'study_card' }).toString()}`, { state: { fromCard: true } });
  };
  const practiceVerdict = practiceSaid
    ? checkSpokenAnswer(practiceSaid, card.note.hanzi, card.note.alternatives ? (() => { try { return JSON.parse(card.note.alternatives!) as string[]; } catch { return []; } })() : [], card.note.pinyin)
    : null;

  // The language explorer (docs/LANGUAGE_EXPLORER.md): a tapped character opens its Character
  // view — card-independent dictionary data, offline once cached — and the learner can walk on
  // to its words and their characters. "✍️ Write it" opens this card's writing pad.
  const explorer = useExplorer();
  const writeChar = (ch: string) => {
    setWritingText(ch);
    setShowWriting(true);
  };
  // A tap on a character of an answer row opens the WORD it belongs to (the device's words over the row) —
  // except on the card's own hanzi when the card is ONE word (极端): then the tapped character, and its
  // Character view offers "Open 极端" back (`cardHanziItemAt` / `cardWordBack`, docs/LANGUAGE_EXPLORER.md).
  const handleCharacterClick = (text: string, index: number) => {
    const open = () => {
      const item = tapItemAt(text, index, { cardHanzi: card.note.hanzi });
      if (item && (item.kind === 'word' || isLookupChar(item.char))) {
        explorer.open(item, { source: 'study', cardHanzi: card.note.hanzi, onWrite: writeChar });
      }
    };
    // The word lists are normally loaded long before (preloaded at idle); if not, wait for them (offline: precached).
    if (segmenterReady()) open();
    else void loadSegmenter().finally(open);
  };

  // A multiple-choice answer that isn't fully right is shown row by row; a
  // fully right one goes through AnswerDiff like a typed answer (one green row).
  const mcBackSlots = (() => {
    if (!mcAnswered || !shuffledMcOptions) return null;
    const slots = mcAnswerSlots(shuffledMcOptions, mcSelections);
    return slots.every(s => s.status === 'right' || s.status === 'given') ? null : slots;
  })();

  // The tone check of the spoken answer / 🎤 Say it practice (shared/pronunciation/toneCheck.ts): the check of the take
  // the card keeps, when it speaks for what he said. A failed one turns an accepted spoken answer ✗ (close / wrong)
  // everywhere the verdict counts — the answer's colour, Hard mode, the pass suggestion — never a rating by itself.
  useToneCheckTick();
  const answerTone = (() => {
    if (!isTypingCard || mcAnswered) return null;
    let transcript = '';
    let source: 'spoken' | 'practice';
    let exampleHanzi: string | null = null;
    if (answerWasSpoken && userAnswer.trim()) {
      transcript = userAnswer.trim();
      source = 'spoken';
      exampleHanzi = chosenExample?.hanzi ?? null;
    } else if (canSayPractice && practiceSaid) {
      transcript = practiceSaid;
      source = 'practice';
    } else return null;
    const alts: string[] = card.note.alternatives ? (() => { try { return JSON.parse(card.note.alternatives!) as string[]; } catch { return []; } })() : [];
    const verdict = checkSpokenAnswer(transcript, card.note.hanzi, alts, card.note.pinyin);
    const sentenceAttempt = isProductionSentenceAttempt({ cardType: card.card_type, hanzi: card.note.hanzi, transcript, verdict });
    const take = spoken.keptTake();
    const { state, fits } = spokenToneCheck({ take, word: card.note.hanzi, exampleHanzi, verdict, sentenceAttempt });
    return { state, fits, take, verdict, source, exampleHanzi, reference: toneCheckReference(card.note.hanzi, exampleHanzi) };
  })();
  const answerToneResult = answerTone?.source === 'spoken' && answerTone.state?.status === 'done' ? answerTone.state.result : null;
  const answerToneChecking = answerTone?.source === 'spoken' && answerTone.state?.status === 'checking';
  const answerToneSyllables = useMemo(
    () => (answerTone ? toneCheckSyllables(answerTone.reference, answerTone.exampleHanzi ? chosenExample?.pinyin : card.note.pinyin, (t) => autoPinyin(t)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [answerTone?.reference, answerTone?.exampleHanzi, card.note.pinyin],
  );
  // study.tone_check: once per take, when its check has settled and the answer is on screen (enums and counts only).
  const toneTrackedRef = useRef(new WeakSet<Blob>());
  useEffect(() => {
    if (!flipped || !answerTone?.take || toneTrackedRef.current.has(answerTone.take)) return;
    const st = answerTone.state;
    if (st?.status === 'checking') return;
    if (!st && answerTone.fits) return; // nothing asked (Off)
    toneTrackedRef.current.add(answerTone.take);
    const result = st?.status === 'done' ? st.result : null;
    const outcome = toneCheckOutcome(result);
    track('study.tone_check', {
      card_type: card.card_type,
      verdict: outcome,
      ...(outcome === 'unchecked' ? { reason: !st ? 'not_fitting' : st.status === 'unchecked' ? st.reason : 'nothing_heard' } : {}),
      mode: st?.mode ?? readToneCheckMode(),
      flagged_n: result ? result.chars.filter((c) => c.issue).length : 0,
      chars_n: result ? result.chars.length : 0,
      ms: st ? st.ms : 0,
      changed: !!result && !result.pass && isAcceptedVerdict(answerTone.verdict),
      practice: answerTone.source === 'practice',
      ...(where ? { where } : {}),
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flipped, answerTone?.take, answerTone?.state?.status]);
  const openToneDetail = (issue: string) => {
    track('study.tone_check_detail', { card_type: card.card_type, issue, ...(where ? { where } : {}) });
  };
  const playToneReference = (issue: string) => {
    track('study.tone_check_play', { card_type: card.card_type, issue, ...(where ? { where } : {}) });
    const ex = answerTone?.exampleHanzi ? chosenExample : null;
    if (ex) playAudio(ex.audio_url, ex.hanzi, API_BASE);
    else playRecordingAtIndex(0);
  };

  // The typed / said answer as the device judges it (null = nothing typed, or a grid).
  const localAnswerVerdict: AnswerVerdict | null = (() => {
    if (!isTypingCard || mcAnswered) return null;
    const answer = userAnswer.trim();
    if (!answer) return null;
    const alts: string[] = card.note.alternatives ? (() => { try { return JSON.parse(card.note.alternatives!) as string[]; } catch { return []; } })() : [];
    return answerWasSpoken ? checkSpokenAnswer(answer, card.note.hanzi, alts, card.note.pinyin) : checkTypedAnswer(answer, card.note.hanzi, alts);
  })();
  // Sentence answers checked by Claude (shared/study/sentenceAnswerCheck.ts): a sentence the device didn't
  // accept is asked of the lesson answer check while Hard mode's check is up; its verdict then decides.
  const sentenceCheck = useSentenceQuestionCheck({
    showingKey: card.id,
    cardType: card.card_type,
    hanzi: card.note.hanzi,
    pinyin: card.note.pinyin,
    english: card.note.english,
    answer: userAnswer,
    spoken: answerWasSpoken,
    localVerdict: localAnswerVerdict,
    multipleChoice: mcAnswered,
    active: feedbackOpen && hardApplies && !gaveUp && !flipped,
    online: aiAvailable,
    where: pass ? 'homework' : 'session',
  });
  // The homework pass (shared/homework/pass-card.ts): what was tried before the reveal suggests
  // Got it / Not yet — the same verdicts the back shows (AnswerDiff, the grid, "You said").
  const passAnswered: PassAnsweredBy = isSpeakingCard
    ? (audioBlob ? 'take' : 'none')
    : isTypingCard && userAnswer.trim()
      ? (mcAnswered ? 'choice' : answerWasSpoken ? 'spoken' : 'typed')
      : 'none';
  const passSuggested: PassOutcome | null = (() => {
    if (!pass || !flipped) return null;
    // Hard mode, given up: Not yet (Got it is locked).
    if (passGotItLocked) return 'wrong';
    if (isTypingCard && userAnswer.trim()) {
      if (mcBackSlots) return 'wrong';
      const alts: string[] = card.note.alternatives ? (() => { try { return JSON.parse(card.note.alternatives!) as string[]; } catch { return []; } })() : [];
      const verdict = answerWasSpoken
        ? checkSpokenAnswer(userAnswer.trim(), card.note.hanzi, alts, card.note.pinyin)
        : checkTypedAnswer(userAnswer.trim(), card.note.hanzi, alts);
      // A sentence Claude checked: its verdict (correct / acceptable = Got it). A failed tone check: Not yet.
      return passSuggestion({ answerVerdict: toneCheckedVerdict(sentenceCheckedVerdict(verdict, sentenceCheck.check?.verdict), answerWasSpoken ? answerToneResult : null) });
    }
    return passSuggestion({ take: isSpeakingCard && audioBlob ? takeComparison : null });
  })();
  const handlePassAnswer = (right: boolean) => {
    if (!pass) return;
    doneWithCardRef.current = true;
    for (const note of tutorNotes) markRecordingNoteSeen(note.id).catch(() => {});
    // A "Say it again" under way is dropped. The take itself goes nowhere: no review, no upload.
    if (sayingAgain) spoken.cancel();
    if (right && passGotItLocked) return;
    pass.onAnswer(right, { cardType: card.card_type, answered: passAnswered, suggested: passSuggested, timeMs: Date.now() - startTime, hard: gateOn });
  };

  // A SPOKEN answer (🎤 on a typing card) or 🎤 Say it practice: the card's answer once, big, with
  // its own pinyin and meaning, then ONE compact "You said" row (YouSaidRow) — never a second copy
  // of what was said or of the answer (docs/STUDY_SESSION.md "Say the answer").
  const spokenBack: { transcript: string; verdict: AnswerVerdict; source: 'spoken' | 'practice' } | null = (() => {
    if (!isTypingCard || mcBackSlots) return null;
    const alts: string[] = card.note.alternatives ? (() => { try { return JSON.parse(card.note.alternatives!) as string[]; } catch { return []; } })() : [];
    if (userAnswer.trim() && answerWasSpoken) {
      const transcript = userAnswer.trim();
      return { transcript, verdict: checkSpokenAnswer(transcript, card.note.hanzi, alts, card.note.pinyin), source: 'spoken' };
    }
    if (canSayPractice && practiceSaid && practiceVerdict) return { transcript: practiceSaid, verdict: practiceVerdict, source: 'practice' };
    return null;
  })();
  // (A sentence Claude checked counts by its verdict: the "You said" row still compares the words with the card.)
  // The word used in a sentence of his own (shared/study/productionSentence.ts): ✓ Used in a sentence + the instant read.
  const productionAttempt = !!spokenBack && isProductionSentenceAttempt({ cardType: card.card_type, hanzi: card.note.hanzi, transcript: spokenBack.transcript, verdict: spokenBack.verdict });
  // The sentence's own verdict on this card too: one of the note's examples said (the picked one first) = ✓ without a
  // read; else the instant read the result below shows (the same request — getInstantFeedback shares one call).
  const productionSaid = productionAttempt && spokenBack ? tidySpokenTranscript(spokenBack.transcript, card.note.hanzi) : '';
  const productionExample = spokenBack?.source === 'spoken' ? chosenExample : null;
  const spokenAlternatives = useMemo<string[]>(() => {
    try { return card.note.alternatives ? (JSON.parse(card.note.alternatives) as string[]) : []; } catch { return []; }
  }, [card.note.alternatives]);
  const productionIsExample = !!productionSaid && !!exampleSentences && matchesExampleSentence(productionSaid, [productionExample?.hanzi, ...exampleSentences]);
  const productionRequest = useMemo<InstantRequest | null>(
    () => (productionSaid && exampleSentences && !productionIsExample
      ? productionSentenceRequest({ word: card.note.hanzi, english: card.note.english, answer: productionSaid, example: productionExample })
      : null),
    [productionSaid, exampleSentences, productionIsExample, card.note.hanzi, card.note.english, productionExample],
  );
  const productionInstant = useInstantFeedback(productionRequest, aiAvailable);
  const productionResult: InstantResult | null = productionInstant.status === 'done' ? productionInstant.response.result : null;
  const productionTone: SentenceTone | null = !productionAttempt ? null : sentenceTone({
    exampleMatch: productionIsExample,
    result: productionResult,
    reading: aiAvailable && (productionInstant.status === 'loading' || (productionInstant.status === 'idle' && !productionIsExample)),
  });
  const spokenAnswerAccepted = !!spokenBack && spokenBack.source === 'spoken'
    && isAcceptedVerdict(toneCheckedVerdict(sentenceCheckedVerdict(spokenBack.verdict, sentenceCheck.check?.verdict), answerToneResult));

  // Hard mode: the question's own answer, checked on the question (shared/study/hardMode.ts) — the same
  // checks the answer side uses: typed / spoken verdict, the grid all right, a read card's "You said".
  // A typing card's verdict on the question (null = not a typing card / nothing typed).
  const questionVerdict: AnswerVerdict | null = (() => {
    if (!feedbackOpen || !isTypingCard) return null;
    if (!userAnswer.trim()) return null;
    if (mcAnswered) return mcBackSlots ? 'wrong' : 'exact';
    // A spoken answer: its tone check too (a failed one = ≈ / ✗).
    return answerWasSpoken && sentenceCheck.verdict ? toneCheckedVerdict(sentenceCheck.verdict, answerToneResult) : sentenceCheck.verdict;
  })();
  const questionResult = (() => {
    if (!feedbackOpen) return null;
    // The tone check is at most a few seconds behind the take (then "Tones not checked"): Hard mode's verdict waits for it.
    if (isTypingCard && questionVerdict && (sentenceCheck.checking || (answerWasSpoken && answerToneChecking))) return 'checking' as const;
    if (isTypingCard) return questionVerdict ? hardModeQuestionResult({ answerVerdict: questionVerdict }) : null;
    if (!hasTake) return null;
    const take: HardModeTake = takeComparison && !isTranscribing && !readCheck.checking
      ? { status: 'done', isMatch: takeComparison.isMatch, containsExpected: takeComparison.containsExpected, tonesOff: !!takeComparison.tonesOff }
      : transcriptionOffline || transcriptionError ? { status: 'unknown' } : { status: 'checking' };
    return hardModeQuestionResult({ take });
  })();
  const questionSaid = !feedbackOpen ? null
    : isTypingCard ? userAnswer.trim() || null
      : transcriptionComparison ? tidySpokenTranscript(transcriptionComparison.transcribedHanzi, card.note.hanzi) || null : null;
  const roundFollows = hardModeRoundFollows(questionResult, roundVisibleCount);
  // Right but not the card's hanzi (a homophone / a listed alternative): the check holds with the
  // difference until Next (shared/study/answerDifference.ts).
  const questionHeld = questionResult === 'right' ? (sentenceCheck.check ? sentenceCheck.difference : questionDifference(questionVerdict)) : null;
  /** Right (or not checkable): on to the Sentence round, or the answer. */
  const hardNext = () => {
    if (!feedbackOpen) return;
    setFeedbackOpen(false);
    track('study.hard_mode', { action: 'next', mode: hardModeSetting, result: questionResult ?? undefined, card_type: card.card_type, ...hardWhere });
    openRoundOrAnswer();
  };
  const hardNextRef = useRef(hardNext);
  hardNextRef.current = hardNext;
  // A result is tracked once; ✓ Right goes on by itself after a short beat.
  const trackedResult = useRef<string | null>(null);
  useEffect(() => {
    if (!questionResult || questionResult === 'checking') { if (!feedbackOpen) trackedResult.current = null; return; }
    if (trackedResult.current === questionResult) return;
    trackedResult.current = questionResult;
    if (gaveUp) return;
    if (questionResult === 'right') {
      track('study.hard_mode', { action: 'right', mode: hardModeSetting, card_type: card.card_type, ...hardWhere });
      if (questionHeld) {
        track('study.round_difference_shown', { kind: 'question', reason: questionHeld, verdict: sentenceCheck.check?.verdict ?? questionVerdict ?? undefined, where: pass ? 'homework' : 'session', held: true });
        return;
      }
      const id = window.setTimeout(() => hardNextRef.current(), HARD_MODE_RIGHT_BEAT_MS);
      return () => window.clearTimeout(id);
    }
    if (questionResult !== 'unknown') track('study.hard_mode', { action: 'miss', mode: hardModeSetting, result: questionResult, card_type: card.card_type, ...hardWhere });
  }, [questionResult, feedbackOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Reopened with nothing to judge (the take didn't survive a reload): back to the question.
  useEffect(() => {
    if (feedbackOpen && questionResult === null && !gaveUp) setFeedbackOpen(false);
  }, [feedbackOpen, questionResult, gaveUp]);
  // Hard mode switched off (header chip / Settings) while the check or the round is up: the answer.
  useEffect(() => {
    if (!hardApplies && !flipped && (feedbackOpen || roundOpen)) {
      setFeedbackOpen(false);
      setRoundOpen(false);
      setHardAtReveal(false);
      setFlipped(true);
    }
  }, [hardApplies, flipped, feedbackOpen, roundOpen]);
  /** 🔁 Try again: the same question again — record again / say again / type again / pick again. */
  const hardTryAgain = () => {
    track('study.hard_mode', { action: 'retry', mode: hardModeSetting, result: questionResult ?? undefined, card_type: card.card_type, ...hardWhere });
    trackedResult.current = null;
    setFeedbackOpen(false);
    stopAudio();
    if (!isTypingCard) {
      clearRecording();
      setTakeOnly(false);
      if (aiAvailable) startRecordingWithDelay();
      return;
    }
    const wasSpoken = answerWasSpoken;
    setUserAnswer('');
    setSpokenText(null);
    if (mcAnswered) {
      setMcAnswered(false);
      setMcSelections([]);
      return;
    }
    if (wasSpoken && aiAvailable && !typingMode) {
      spoken.start();
      return;
    }
    setTypingMode(true);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };
  /**
   * On from a sentence answer whose answer is already on screen (shared/study/sentenceAnswerCheck.ts
   * `sentenceCheckView`): giving up, as 👁 Show answer — Good / Easy greyed, Got it locked — but straight on to
   * the round (or the answer side): the answer was shown in place already.
   */
  const sentenceMoveOn = () => {
    setGaveUp(true);
    setHardAtReveal(true);
    track('study.hard_mode', { action: 'give_up', mode: hardModeSetting, card_type: card.card_type, ...hardWhere });
    setFeedbackOpen(false);
    stopAudio();
    openRoundOrAnswer();
  };
  /**
   * ✏️ Type it — a spoken sentence Claude checked: the box, holding what was said, to fix it by hand
   * (then Check: a typed answer, checked afresh).
   */
  const hardTypeInstead = () => {
    track('study.hard_mode', { action: 'retry', mode: hardModeSetting, result: questionResult ?? undefined, card_type: card.card_type, ...hardWhere });
    trackedResult.current = null;
    setFeedbackOpen(false);
    stopAudio();
    setSpokenText(null);
    setTypingMode(true);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  // A typed answer judged right on the answer side (an exact / equivalent / alternative / punctuation-only match, or
  // Claude's sentence check said right).
  const typedAnswerRight = isTypingCard && !!userAnswer.trim() && !mcBackSlots && !(spokenBack?.source === 'spoken')
    && isAcceptedVerdict(sentenceCheckedVerdict(
      checkTypedAnswer(userAnswer.trim(), card.note.hanzi, card.note.alternatives ? JSON.parse(card.note.alternatives) : []),
      sentenceCheck.check?.verdict,
    ));
  // The typed-answer diff ("✗ N extra characters · YOUR ANSWER") belongs to the typing cards only: a read card's
  // answer is a take, shown as its "You said" box — never as a typed answer, whatever came back from a resume point.
  const typedDiffAllowed = isTypingCard && card.card_type !== READ_CARD_TYPE;
  const renderBackMain = () => {
    return (
      <div className="text-center">
        {typedDiffAllowed && userAnswer && mcBackSlots ? (
          // Multiple-choice answer (possibly partial): row by row
          <div className="mb-3">
            <McAnswerDiff slots={mcBackSlots} onCharacterClick={handleCharacterClick} newChars={newChars} />
          </div>
        ) : typedDiffAllowed && userAnswer && !(spokenBack?.source === 'spoken') ? (
          // Show character-by-character diff for typed answers; a right one gets the "right" moment (wash, ✓, a small
          // burst, the feel — once: Hard mode's check of the question already celebrated it).
          <div className={`mb-3${typedAnswerRight ? ' right-moment-host result-surface result-surface--right study-back-right' : ''}`}>
            {typedAnswerRight && <RightMoment where="typed_answer" celebrated={questionResult === 'right'} feel />}
            <AnswerDiff
                userAnswer={userAnswer.trim()}
                correctAnswer={card.note.hanzi}
                alternatives={card.note.alternatives ? JSON.parse(card.note.alternatives) : undefined}
                onCharacterClick={handleCharacterClick}
                newChars={newChars}
                claudeVerdict={sentenceCheck.check?.verdict}
              />
          </div>
        ) : (
          // The hanzi (each character tappable): non-typing cards, and a spoken answer — the
          // card's answer once, green when it counts as right (the row under the meaning says why).
          <div
            className={`hanzi hanzi-large mb-1${spokenBack?.source === 'spoken' ? ` spoken-answer-hanzi spoken-answer-hanzi--${spokenAnswerAccepted ? 'right' : 'wrong'}` : ''}`}
            data-testid={spokenBack?.source === 'spoken' ? 'spoken-answer' : undefined}
            data-verdict={spokenBack?.source === 'spoken' ? spokenBack.verdict : undefined}
          >

            <ExplorableText
              text={card.note.hanzi}
              source="study"
              tapClassName="hanzi-char-clickable"
              cardHanzi={card.note.hanzi}
              onWrite={writeChar}
              newChars={newChars}
            />
          </div>
        )}
        <NewCharsLabel newChars={newChars} />

        {renderTranscriptionResult()}

        <div className="pinyin mb-1">{card.note.pinyin}</div>
        <TutorNoteLine notes={tutorNotes} where={pinnedTutorNotes?.length ? 'practice' : 'card'} />
        <div className="study-back-meaning">{card.note.english}</div>
        {spokenBack && (
          <div className={spokenBack.source === 'spoken' && spokenAnswerAccepted ? 'right-moment-host study-back-right-row' : undefined}>
          {spokenBack.source === 'spoken' && spokenAnswerAccepted && (
            <RightMoment where="typed_answer" celebrated={questionResult === 'right'} feel key={spokenBack.transcript} />
          )}
          <YouSaidRow
            transcript={spokenBack.transcript}
            correct={card.note.hanzi}
            verdict={spokenBack.verdict}
            testId={spokenBack.source === 'practice' ? 'practice-you-said' : 'spoken-result'}
            onCoach={() => openYouSaidInCoach(spokenBack.transcript, spokenBack.source)}
            sentence={productionAttempt}
            sentenceTone={productionTone}
            sentenceExample={productionIsExample}
            // What he was trying to say (shared/study/productionSentence.ts `spokenTargetResult`): the picked example,
            // else the card's word — the row's second line, his take diffed against it.
            target={{
              cardType: card.card_type,
              pinyin: card.note.pinyin,
              alternatives: spokenAlternatives,
              example: productionExample,
              onPlayExample: productionExample ? () => playAudio(productionExample.audio_url, productionExample.hanzi, API_BASE) : undefined,
              source: spokenBack.source,
              where,
            }}
            // Only where it can change the verdict: an answer the transcript accepted (a wrong one says so already).
            toneCheck={answerTone?.state && isAcceptedVerdict(spokenBack.verdict) ? { state: answerTone.state, syllables: answerToneSyllables, onPlay: playToneReference, onOpen: openToneDetail } : null}
            english={{ online: aiAvailable, cardType: card.card_type, surface: spokenBack.source, ...(where ? { where } : {}) }}
          />
          {/* The word used in a sentence: the example he translated (to compare) + the instant read of his sentence. */}
          {productionAttempt && (
            <ProductionSentenceResult
              word={card.note.hanzi}
              english={card.note.english}
              sentence={tidySpokenTranscript(spokenBack.transcript, card.note.hanzi)}
              example={spokenBack.source === 'spoken' ? chosenExample : null}
              online={aiAvailable}
              onCoach={(text) => openYouSaidInCoach(text, spokenBack.source)}
              onPlayExample={(e) => playAudio(e.audio_url, e.hanzi, API_BASE)}
              exampleSentences={exampleSentences}
              where={pass ? 'homework' : 'session'}
              exampleInRow
            />
          )}
          </div>
        )}
        {/* Claude's check of this sentence answer (Hard mode's question): its verdict stays on the answer side. */}
        {sentenceCheck.check && userAnswer.trim() && (
          <div className="study-back-sentence-check" data-testid="study-sentence-check" style={{ textAlign: 'left' }}>
            <AnswerCheckBody check={sentenceCheck.check} answer={userAnswer.trim()} compact speak={(text) => playAudio(null, text, API_BASE)} />
          </div>
        )}
        {/* Word tags: part of speech · register · measure word · HSK… (Settings → Cards & answers turns them off) */}
        {/* A card missed 8+ times after it was learned (Anki's leech): "⚠️ Missed 8×" → what helps. */}
        {!pass && (
          <LeechPill
            cardId={card.id}
            cardType={card.card_type}
            lapses={card.lapses}
            actions={{
              onEdit: () => { track('study.edit_card'); setShowEditModal(true); },
              onMemoryHook: aiAvailable && !cardDeleted
                ? () => {
                    setAskAuto({ text: memoryHookQuestion(card.note.hanzi, card.note.english, card.lapses ?? 0), key: `memory-hook:${Date.now()}` });
                    setShowAskClaude(true);
                  }
                : undefined,
              onSnooze: onCardsHeld ? () => { setControlTarget(null); setControlSheet('snooze'); } : undefined,
              onSuspend: onCardsHeld ? () => { setControlTarget(null); setControlSheet('suspend'); } : undefined,
              onForget: onCardsForgotten ? () => { setForgetTarget(null); setShowForget(true); } : undefined,
            }}
          />
        )}
        <WordTagPills hanzi={card.note.hanzi} aiTags={card.note.word_tags} source="study" />
        {/* The deck it came from: a small quiet line on the answer side only (on the question it
            could hint the answer). A tap shows the full name + Open deck →. */}
        {deckInfo?.name && (
          <div className="study-back-deck">
            <DeckPill
              name={deckInfo.name}
              where={pass ? 'homework' : inStudySession ? undefined : 'tutor_notes'}
              onOpenDeck={() => navigate(`/decks/${encodeURIComponent(deckInfo.id)}`)}
            />
          </div>
        )}
        {showNoteImage(card.card_type, 'back', picturesOn, card.note.image_key) && (
          <div className="study-back-picture">
            <NoteImage imageKey={card.note.image_key} side="back" cardType={card.card_type} testId="study-picture-back" />
          </div>
        )}

        {/* Play · Record again — the only controls between the meaning and the action row */}
        <div className="study-back-pills">
          <button
            className={`study-pill${isPlaying ? ' playing' : ''}`}
            onClick={cycleAndPlay}
            disabled={isPlaying}
            aria-label="Play audio"
          >
            <span aria-hidden="true">🔊</span> Play{recordings.length > 1 ? ` (${recordingIndex + 1}/${recordings.length})` : ''}
          </button>
          {wordAudioComing && recordings.length === 0 && (
            <span className="study-pill study-pill--pending" role="status" title="The clip is being made — tap Play for the device voice meanwhile">
              <span className="audio-coming-dot" aria-hidden="true" /> Audio coming…
            </span>
          )}
          {isSpeakingCard && (
            isRecording ? (
              isRecordingDelayActive ? (
                <span className="study-pill study-pill--recording" aria-live="polite">Recording…</span>
              ) : (
                <button className="study-pill study-pill--recording" onClick={stopRecordingWithDelay}>
                  <span aria-hidden="true">⏹</span> Stop recording
                </button>
              )
            ) : (
              <button className="study-pill" onClick={recordAgain} aria-label="Record again">
                <span aria-hidden="true">🎤</span> Record again
              </button>
            )
          )}
          {answerWasSpoken && !mcBackSlots && (
            <button
              className={`study-pill${!aiAvailable ? ' study-pill--unavailable' : ''}`}
              onClick={sayAgain}
              aria-label="Say it again"
              aria-disabled={!aiAvailable}
              data-testid="spoken-say-again"
            >
              <span aria-hidden="true">🎤</span> Say it again
            </button>
          )}
          {canSayPractice && (
            <button
              className={`study-pill${!aiAvailable ? ' study-pill--unavailable' : ''}`}
              onClick={sayPractice}
              aria-label={practiceSaid ? 'Say it again (practice)' : 'Say it (practice)'}
              aria-disabled={!aiAvailable}
              data-testid="spoken-say-practice"
            >
              <span aria-hidden="true">🎤</span> {practiceSaid ? 'Say it again' : 'Say it'}
            </button>
          )}
        </div>
        {(answerWasSpoken || canSayPractice) && sayAgainHint && !aiAvailable && (
          <p className="study-spoken-hint" data-testid="say-again-offline-hint">{canSayPractice ? 'Saying it needs a connection.' : 'Saying it again needs a connection.'}</p>
        )}
        {(answerWasSpoken || canSayPractice) && recorderError && !spoken.active && (
          <p className="study-spoken-hint" data-testid="say-again-mic-error">{recorderError}</p>
        )}

        {/* 🎤 Say it — the word or a sentence (the listening card of a word; shared/study/saySentence.ts): the word gets
            its pronunciation checked, a sentence with it Jev's instant read — as often as he likes, right under Play so
            it is on screen without scrolling. Practice only: the card is never rated, finished or changed by it
            (docs/STUDY_SESSION.md "Say it in a sentence (the listening card)"). */}
        {saySentenceOn && (
          <SaySentence
            key={card.id}
            cardId={card.id}
            cardType={card.card_type}
            word={card.note.hanzi}
            pinyin={card.note.pinyin}
            english={card.note.english}
            alternatives={spokenAlternatives}
            exampleSentences={exampleSentences}
            online={aiAvailable}
            where={pass ? 'homework' : 'session'}
            onStart={() => { stopAudio(); recordingPlayerRef.current.stop(); }}
            onCoach={(text) => openYouSaidInCoach(text, 'practice')}
          />
        )}

        <OfflineAudioNote audioUrl={card.note.audio_url} effectiveOffline={effectiveOffline} />

        {card.note.fun_facts && (
          <div className="study-fun-fact text-light claude-response">
            {/* The explanation's Chinese opens the word it belongs to (docs/LANGUAGE_EXPLORER.md). */}
            <CoachMarkdown source="study">{card.note.fun_facts}</CoachMarkdown>
          </div>
        )}
        {/* "Write an explanation" and "Added <date>" moved into the ⋯ menu (D2, D5) */}
      </div>
    );
  };

  const renderDebugModal = () => {
    if (!showDebug) return null;

    const queueNames = ['NEW', 'LEARNING', 'REVIEW', 'RELEARNING'];
    const ratingNames = ['Again', 'Hard', 'Good', 'Easy'];

    // Format timestamp nicely
    const formatTime = (isoString: string) => {
      const date = new Date(isoString);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffMins = Math.floor(diffMs / 60000);

      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffMins < 1440) return `${Math.floor(diffMins / 60)}h ago`;
      return `${Math.floor(diffMins / 1440)}d ago`;
    };

    // Calculate what interval each rating would give from the CURRENT state
    const currentPreviews = intervalPreviews;

    // Copy the full card debug info (state, previews, review history) as JSON
    const copyCardDebugInfo = async () => {
      const info = {
        generated_at: new Date().toISOString(),
        note: {
          id: card.note.id,
          hanzi: card.note.hanzi,
          pinyin: card.note.pinyin,
          english: card.note.english,
        },
        card: {
          id: card.id,
          card_type: card.card_type,
          deck: deckInfo?.name || null,
          queue: queueNames[card.queue],
          learning_step: card.learning_step,
          stability: card.stability,
          difficulty: card.difficulty,
          lapses: card.lapses,
          ease_factor: card.ease_factor,
          interval: card.interval,
          repetitions: card.repetitions,
          next_review_at: card.next_review_at,
          due_timestamp: card.due_timestamp ? new Date(card.due_timestamp).toISOString() : null,
          last_reviewed_at: card.last_reviewed_at ?? null,
          created_at: card.created_at,
          updated_at: card.updated_at,
        },
        rating_previews: currentPreviews
          ? Object.fromEntries(([0, 1, 2, 3] as Rating[]).map(r => [
              ratingNames[r],
              { interval: currentPreviews[r].intervalText, queue: queueNames[currentPreviews[r].queue] },
            ]))
          : null,
        review_history: reviewHistory.map(e => ({
          reviewed_at: e.reviewed_at,
          rating: ratingNames[e.rating],
          time_spent_ms: e.time_spent_ms,
          user_answer: e.user_answer,
        })),
      };
      const text = JSON.stringify(info, null, 1);
      if (await copyTextToClipboard(text)) {
        setDebugCopyMsg('Copied to clipboard ✓');
        return;
      }
      try {
        await navigator.share({ text });
        setDebugCopyMsg('Sent to share sheet ✓');
      } catch {
        console.log('[cardDebugInfo]', text);
        setDebugCopyMsg('Clipboard unavailable — printed to console');
      }
    };

    return (
      <div className="modal-overlay" onClick={() => setShowDebug(false)}>
        <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '500px' }}>
          <div className="modal-header">
            <div className="modal-title">Debug Info: {card.note.hanzi}</div>
            <button className="modal-close" onClick={() => setShowDebug(false)}>×</button>
          </div>

          <div className="modal-body" style={{ fontSize: '0.8125rem' }}>
            {/* Copy everything for debugging */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <button className="btn btn-sm" onClick={copyCardDebugInfo}>
                📋 Copy Info
              </button>
              {debugCopyMsg && (
                <span style={{ fontSize: '0.75rem', color: '#16a34a' }}>{debugCopyMsg}</span>
              )}
            </div>

            {/* Current Card State */}
            <div style={{ marginBottom: '1rem', padding: '0.75rem', backgroundColor: '#f3f4f6', borderRadius: '6px' }}>
              <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.875rem' }}>Current Card State</h4>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.25rem' }}>
                <div><strong>Card ID:</strong> {card.id.slice(0, 8)}...</div>
                <div><strong>Type:</strong> {card.card_type}</div>
                <div style={{ gridColumn: '1 / -1' }}><strong>Deck:</strong> {deckInfo?.name || 'Loading...'}</div>
                <div><strong>Queue:</strong> <span style={{
                  color: card.queue === 0 ? '#3b82f6' : card.queue === 2 ? '#22c55e' : '#ef4444',
                  fontWeight: 600
                }}>{queueNames[card.queue]}</span></div>
                <div><strong>Learning Step:</strong> {card.learning_step}</div>
                <div><strong>Ease:</strong> {(card.ease_factor * 100).toFixed(0)}%</div>
                <div><strong>Interval:</strong> {card.interval}d</div>
                <div><strong>Reps:</strong> {card.repetitions}</div>
                <div><strong>Stability:</strong> {card.stability?.toFixed(1)}d</div>
                <div><strong>Difficulty:</strong> {card.difficulty?.toFixed(1)}</div>
                <div><strong>Lapses:</strong> {card.lapses}</div>
                <div><strong>Last Review:</strong> {card.last_reviewed_at ? formatTime(card.last_reviewed_at) : 'unknown'}</div>
                <div><strong>Due:</strong> {card.due_timestamp
                  ? formatTime(new Date(card.due_timestamp).toISOString())
                  : card.next_review_at
                    ? formatTime(card.next_review_at)
                    : 'N/A'
                }</div>
                <div><strong>Audio:</strong> {card.note.audio_provider || 'none'}</div>
              </div>
            </div>

            {/* What each rating would do */}
            {currentPreviews && (
              <div style={{ marginBottom: '1rem', padding: '0.75rem', backgroundColor: '#fef3c7', borderRadius: '6px' }}>
                <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.875rem' }}>Rating Preview (if rated now)</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.5rem', textAlign: 'center' }}>
                  {([0, 1, 2, 3] as Rating[]).map((r) => (
                    <div key={r} style={{
                      padding: '0.25rem',
                      backgroundColor: RATING_INFO[r].color + '20',
                      borderRadius: '4px'
                    }}>
                      <div style={{ fontWeight: 600 }}>{ratingNames[r]}</div>
                      <div>{currentPreviews[r].intervalText}</div>
                      <div style={{ fontSize: '0.7rem', color: '#666' }}>{queueNames[currentPreviews[r].queue]}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Review History */}
            <div style={{ marginBottom: '1rem' }}>
              <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.875rem' }}>
                Review History ({reviewHistory.length} reviews)
              </h4>
              {reviewHistory.length === 0 ? (
                <div style={{ color: '#666', fontStyle: 'italic' }}>No reviews yet</div>
              ) : (
                <div style={{ maxHeight: '200px', overflowY: 'auto' }}>
                  {reviewHistory.slice().reverse().map((event, idx) => (
                    <div
                      key={event.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '0.5rem',
                        backgroundColor: idx % 2 === 0 ? '#f9fafb' : 'white',
                        borderRadius: '4px'
                      }}
                    >
                      <div>
                        <span style={{
                          display: 'inline-block',
                          padding: '0.125rem 0.5rem',
                          borderRadius: '4px',
                          backgroundColor: RATING_INFO[event.rating as Rating].color,
                          color: 'white',
                          fontWeight: 600,
                          fontSize: '0.75rem',
                          marginRight: '0.5rem'
                        }}>
                          {ratingNames[event.rating]}
                        </span>
                        {event.time_spent_ms && (
                          <span style={{ color: '#666' }}>
                            {(event.time_spent_ms / 1000).toFixed(1)}s
                          </span>
                        )}
                      </div>
                      <div style={{ color: '#666' }}>
                        {formatTime(event.reviewed_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Microphone Settings */}
            {isSpeakingCard && (
              <div style={{ padding: '0.75rem', backgroundColor: '#f0fdf4', borderRadius: '6px' }}>
                <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.875rem' }}>Microphone Settings</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <label style={{ minWidth: '50px' }}>Device:</label>
                    <select
                      value={micDeviceId}
                      onChange={(e) => {
                        setMicDeviceId(e.target.value);
                        localStorage.setItem('preferredMicDeviceId', e.target.value);
                      }}
                      style={{ flex: 1, padding: '0.25rem' }}
                    >
                      <option value="">System Default</option>
                      {availableMics.map((device) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {device.label || `Microphone ${device.deviceId.slice(0, 8)}...`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      try {
                        // Request permission first (needed for device labels)
                        await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop()));
                        const devices = await navigator.mediaDevices.enumerateDevices();
                        setAvailableMics(devices.filter(d => d.kind === 'audioinput'));
                      } catch {
                        setAvailableMics([]);
                      }
                    }}
                    style={{ alignSelf: 'flex-start' }}
                  >
                    Refresh Devices
                  </button>
                </div>
              </div>
            )}

            {/* Regenerate Audio */}
            {isOnline && (
              <div style={{ padding: '0.75rem', backgroundColor: '#e0f2fe', borderRadius: '6px' }}>
                <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.875rem' }}>Regenerate Audio</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <label style={{ minWidth: '50px' }}>Speed:</label>
                    <input
                      type="range"
                      min="0.3"
                      max="1.2"
                      step="0.1"
                      value={audioSpeed}
                      onChange={(e) => setAudioSpeed(parseFloat(e.target.value))}
                      style={{ flex: 1 }}
                    />
                    <span style={{ minWidth: '35px', textAlign: 'right' }}>{audioSpeed.toFixed(1)}x</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <label style={{ minWidth: '50px' }}>Provider:</label>
                    <select
                      value={audioProvider}
                      onChange={(e) => setAudioProvider(e.target.value as 'minimax' | 'gtts' | '')}
                      style={{ flex: 1, padding: '0.25rem' }}
                    >
                      <option value="">Auto (MiniMax first)</option>
                      <option value="minimax">MiniMax</option>
                      <option value="gtts">Google TTS</option>
                    </select>
                  </div>
                  {audioProvider !== 'gtts' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <label style={{ minWidth: '50px' }}>Voice:</label>
                      <select
                        value={selectedVoice}
                        onChange={(e) => setSelectedVoice(e.target.value)}
                        style={{ flex: 1, padding: '0.25rem' }}
                      >
                        {MINIMAX_VOICES.map((voice) => (
                          <option key={voice.id} value={voice.id}>
                            {voice.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      setIsRegeneratingAudio(true);
                      try {
                        const options: GenerateAudioOptions = { speed: audioSpeed };
                        if (audioProvider) {
                          options.provider = audioProvider;
                        }
                        // Only pass voiceId for MiniMax provider
                        if (audioProvider !== 'gtts' && selectedVoice) {
                          options.voiceId = selectedVoice;
                        }
                        const updatedNote = await generateNoteAudio(card.note.id, options);

                        // Update local IndexedDB note so future plays use the new audio
                        await db.notes.update(card.note.id, {
                          audio_url: updatedNote.audio_url,
                          audio_provider: updatedNote.audio_provider,
                          updated_at: updatedNote.updated_at,
                        });

                        // Update the note in React state so Play Audio button uses new URL
                        onUpdateNote({
                          audio_url: updatedNote.audio_url,
                          audio_provider: updatedNote.audio_provider,
                          updated_at: updatedNote.updated_at,
                        });

                        // Trigger audio playback with the NEW audio URL and cache buster
                        playAudio(updatedNote.audio_url, card.note.hanzi, API_BASE);
                      } catch (error) {
                        console.error('Failed to regenerate audio:', error);
                      } finally {
                        setIsRegeneratingAudio(false);
                      }
                    }}
                    disabled={isRegeneratingAudio}
                    style={{ marginTop: '0.25rem' }}
                  >
                    {isRegeneratingAudio ? 'Regenerating...' : 'Regenerate Audio'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderAskClaudeModal = () => {
    if (!askMounted) return null;
    return (
      <CardClaudeSheet
        open={showAskClaude}
        noteId={card.note.id}
        hanzi={card.note.hanzi}
        deckName={deckInfo?.name ?? null}
        cardType={card.card_type}
        typed={askTyped}
        hasSentence={!!card.note.sentence_clue}
        cardDeleted={cardDeleted}
        autoAsk={askAuto}
        onClose={closeAskClaude}
        onToolResults={processToolResults}
        initialThreadId={claudeReturn?.thread_id ?? null}
        canUndo={(replyId) => editBeforeRef.current.has(replyId)}
        onUndoEdit={undoClaudeEdit}
      />
    );
  };

  // 🎭 Roleplay this word: a role-play with Claude around the card's word (a practice thread — Claude
  // speaks first; docs/CHAT.md "Practice with Claude"). The card stays as it is (today is the session).
  const [roleplayError, setRoleplayError] = useState<string | null>(null);
  const handleUseInConversation = async () => {
    if (isInitiatingConversation) return;
    setIsInitiatingConversation(true);
    setRoleplayError(null);
    try {
      const ctx = practiceFromCard({ id: card.note.id, hanzi: card.note.hanzi });
      const threadId = await startPracticeThread(ctx);
      track('claude.practice_start', { source: 'card', preset: 'card', level: ctx.level ?? null });
      navigate(`/chats/claude/${encodeURIComponent(threadId)}?source=card`, { state: { from: '/study' } });
    } catch (err) {
      console.error('[StudyCard] Failed to start the role-play:', err);
      setRoleplayError(err instanceof Error && err.message && !/^HTTP \d+$/.test(err.message) ? err.message : "Couldn't start the role-play — try again.");
    } finally {
      setIsInitiatingConversation(false);
    }
  };

  // 🔊↻ — regenerate this word's clip with the default MiniMax voice
  const regenerateAudio = async () => {
    setIsRegeneratingAudio(true);
    try {
      const options: GenerateAudioOptions = {
        speed: audioSpeed,
        provider: 'minimax',
        voiceId: selectedVoice || DEFAULT_MINIMAX_VOICE,
      };
      const updatedNote = await generateNoteAudio(card.note.id, options);
      await db.notes.update(card.note.id, {
        audio_url: updatedNote.audio_url,
        audio_provider: updatedNote.audio_provider,
        updated_at: updatedNote.updated_at,
      });
      onUpdateNote({
        audio_url: updatedNote.audio_url,
        audio_provider: updatedNote.audio_provider,
        updated_at: updatedNote.updated_at,
      });
      playAudio(updatedNote.audio_url, card.note.hanzi, API_BASE);
    } catch (error) {
      console.error('Failed to regenerate audio:', error);
    } finally {
      setIsRegeneratingAudio(false);
    }
  };

  /**
   * The one action row (D1): Ask Claude · Sentences · ⋯. Everything that used
   * to be a button on the back is still reachable — under ⋯ (D2, D5, D8), so
   * we can see what gets used before culling anything.
   */
  const renderBackActions = () => {
    const needsInternet = aiAvailable ? undefined : NEEDS_INTERNET;
    const menuItems: StudyMenuItem[] = [
      ...(!card.note.fun_facts
        ? [{ key: 'fun-fact', label: 'Write an explanation', icon: '💡', hint: needsInternet, disabled: !aiAvailable, busy: isGeneratingFunFact, onSelect: handleGenerateFunFact }]
        : []),
      { key: 'regen-audio', label: 'Regenerate audio', icon: '🔊', hint: needsInternet, disabled: !aiAvailable, busy: isRegeneratingAudio, onSelect: regenerateAudio },
      { key: 'new-voice', label: 'New voice', icon: '🗣️', hint: needsInternet, disabled: !aiAvailable, busy: isGeneratingStudyAudio, onSelect: generateStudyAudio },
      { key: 'roleplay', label: 'Roleplay this word', icon: '🎭', hint: roleplayError ?? needsInternet, disabled: !aiAvailable, busy: isInitiatingConversation, onSelect: handleUseInConversation },
      {
        // To a Claude thread and back: this card stays as it is (resume point) and the thread's
        // "← Back to your card" returns here. The card's sentence waits in the box on ✏️ Check / 🔍 Explain, not sent.
        key: 'coach', label: 'Sentence coach', icon: '✏️', hint: needsInternet, onSelect: () => {
          savePointRef.current();
          track('study.sentence_coach');
          if (scope) setCoachReturn(`/study?autostart=true${scope !== 'all' ? `&deck=${encodeURIComponent(scope)}` : ''}`);
          else if (pass?.coachReturn) setCoachReturn(pass.coachReturn);
          navigate(`/chats/claude/new?${new URLSearchParams({ draft: card.note.sentence_clue || card.note.hanzi, source: 'study_card' }).toString()}`, { state: { fromCard: true } });
        },
      },
      ...(canWriteHanzi(card.note.hanzi)
        ? [{ key: 'write', label: 'Write it', icon: '✍️', hint: 'Preview', onSelect: () => { track('study.write_it'); setShowWriting(true); } }]
        : []),
      ...(flagTutors.length > 0
        ? [{ key: 'flag', label: 'Flag for tutor', icon: '🚩', onSelect: () => setShowFlagSheet(true) }]
        : []),
      // Anki's card controls (docs/STUDY_SESSION.md "Suspend & snooze") — never a review event.
      ...(onCardsHeld
        ? [
            { key: 'snooze', label: 'Snooze…', icon: '💤', hint: 'Not today', onSelect: () => { setControlTarget(null); setControlSheet('snooze'); } },
            { key: 'suspend', label: 'Suspend…', icon: '⏸️', onSelect: () => { setControlTarget(null); setControlSheet('suspend'); } },
          ]
        : []),
      ...(onCardsForgotten
        ? [{ key: 'forget', label: 'Forget this card…', icon: '↺', hint: 'Back to New', onSelect: () => { setForgetTarget(null); setShowForget(true); } }]
        : []),
      ...(audioBlob
        ? [{
            key: 'my-recording', label: 'Play my recording', icon: '▶', onSelect: () => {
              track('study.you_said_play', { card_type: card.card_type, ...(where ? { where } : {}) });
              playUserRecording();
            },
          }]
        : []),
      { key: 'feedback', label: 'Send feedback', icon: '💬', onSelect: () => { window.setTimeout(() => openFeedback('menu'), 60); } }, // after the sheet closes (it'd be in the screenshot)
      ...(isDebugConsoleEnabled()
        ? [{ key: 'debug', label: 'Debug info', icon: '🔍', onSelect: () => setShowDebug(true) }]
        : []),
    ];

    return (
      <StudyActionRow
        onAskClaude={() => (showAskClaude ? closeAskClaude() : setShowAskClaude(true))}
        askClaudeOpen={showAskClaude}
        onEditCard={() => { track('study.edit_card'); setShowEditModal(true); }}
        menuItems={menuItems}
        menuFooter={formatAddedDate(card.note.created_at)}
        menuTop={(close) => (
          <SiblingTilesRow
            scope={siblingScope}
            onOpen={(t) => {
              close();
              setSiblingSheet(t.card_id);
            }}
          />
        )}
      />
    );
  };

  // What is being said, live: confirmed text black, the provisional tail grey.
  const renderSpokenLiveBox = (placeholder: string) => (
    <div className="form-input study-typing-input study-spoken-live" data-testid="spoken-live" aria-live="polite">
      {spoken.finalText || spoken.partialText ? (
        <>
          <span className="study-spoken-final">{spoken.finalText}</span>
          <span className="study-spoken-interim">{spoken.partialText}</span>
        </>
      ) : (
        <span className="study-spoken-placeholder">{spoken.phase === 'finishing' ? 'Finishing…' : placeholder}</span>
      )}
    </div>
  );

  // "Couldn't transcribe — tap to retry" (the same take, upload only).
  const renderSpokenRetry = (note: string) => (
    <YouSaidFailed onRetry={spoken.retry} note={note} testId="spoken-retry" signedOut={spoken.failure === 'signed_out'} />
  );

  // The review step (docs/STUDY_SESSION.md "Say the answer"): what he said, big and clear — the
  // transcript in the card's hanzi style with the device's pinyin under it, read-only (no box, no
  // keyboard up). Nothing is checked until ✓ Submit.
  const renderSpokenReviewText = () => {
    const text = spoken.finalText;
    const len = Array.from(text).length;
    const size = len <= 4 ? ' hanzi-large' : len > 10 ? ' study-spoken-review-hanzi--long' : '';
    return (
      <div className="study-spoken-review" data-testid="spoken-review" aria-live="polite">
        <div lang="zh-CN" className={`hanzi study-spoken-review-hanzi${size}`} data-testid="spoken-review-text">{text}</div>
        {spokenReviewPinyin && (
          <div className="pinyin study-spoken-review-pinyin" data-testid="spoken-review-pinyin">{spokenReviewPinyin}</div>
        )}
      </div>
    );
  };

  // 🔁 Retry: a new take replaces this one (a listen card's clip is stopped first, like Say it).
  const retakeSpoken = () => {
    stopAudio();
    recordingPlayerRef.current.stop();
    spoken.retake();
  };

  // The review's row, in the voice-first row's buttons: 🔁 Retry · ✏️ Edit small on the left, the
  // wide orange ✓ Submit on the right (checked with the spoken rule, the card turns to the answer).
  const renderSpokenReviewRow = () => (
    <div className="study-voice-row" data-testid="spoken-review-row">
      <button
        type="button"
        className="btn btn-secondary study-voice-side"
        onClick={(e) => { e.stopPropagation(); retakeSpoken(); }}
        aria-label="Retry"
        data-testid="spoken-review-retry"
      >
        <span aria-hidden="true">🔁</span> Retry
      </button>
      {/* Practice shows what was said as said: nothing to edit. */}
      {!spoken.practice && (
        <button
          type="button"
          className="btn btn-secondary study-voice-side"
          onClick={(e) => { e.stopPropagation(); spoken.edit(); }}
          aria-label="Edit what I said"
          data-testid="spoken-review-edit"
        >
          <span aria-hidden="true">✏️</span> Edit
        </button>
      )}
      <button
        type="button"
        className="btn btn-primary study-voice-say"
        onClick={(e) => { e.stopPropagation(); spoken.submit(); }}
        aria-label="Submit"
        data-testid="spoken-review-submit"
      >
        <span aria-hidden="true">✓</span> Submit
      </button>
    </div>
  );

  // A take that gave nothing (couldn't transcribe / nothing heard): no Submit — ✏️ Type small on the
  // left (when there is a box to fall back on) and the wide 🔁 Retry (a new take).
  const renderSpokenFailedRow = (onType?: () => void) => (
    <div className="study-voice-row" data-testid="spoken-failed-row">
      {onType && (
        <button
          type="button"
          className="btn btn-secondary study-voice-side"
          onClick={(e) => { e.stopPropagation(); onType(); }}
          aria-label="Type the answer"
          data-testid="spoken-type"
        >
          <span aria-hidden="true">✏️</span> Type
        </button>
      )}
      <button
        type="button"
        className="btn btn-primary study-voice-say"
        onClick={(e) => { e.stopPropagation(); retakeSpoken(); }}
        aria-label="Retry"
        data-testid="spoken-review-retry"
      >
        <span aria-hidden="true">🔁</span> Retry
      </button>
    </div>
  );

  // Say it again, on the question side: only what is going on — the live transcript, the review's
  // hanzi + pinyin, the ✏️ Edit box, "Couldn't transcribe". Its controls (⏹ Stop, ✓ Submit, 🔁 Retry,
  // ✏️ Edit, Check, ← Back) are in the footer instead of the ratings (renderReRecordBar). Any other tap
  // on the card stops the take too (handleCardClick).
  const renderSayAgainPanel = () => (
    <div className="study-rerecord study-sayagain" data-testid="study-sayagain">
      {spoken.phase === 'review' ? (
        renderSpokenReviewText()
      ) : spoken.phase === 'editing' ? (
        <>
          <p className="study-spoken-hint" data-testid="spoken-heard">You said: {spoken.finalText}</p>
          <div className="study-typing-row">
            <input
              type="text"
              lang="zh-CN"
              className="form-input study-typing-input"
              value={sayAgainDraft}
              onChange={(e) => setSayAgainDraft(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => { if (e.key === 'Enter') spoken.submitEdit(sayAgainDraft); }}
              enterKeyHint="done"
              autoFocus
              data-testid="spoken-edit-input"
            />
          </div>
        </>
      ) : spoken.phase === 'failed' ? (
        <>
          {spoken.failure !== 'empty' && renderSpokenRetry(spoken.practice ? 'Or go back — it’s only practice' : 'Or go back to your first answer')}
          {spoken.failure === 'empty' && (
            <p className="study-spoken-hint" data-testid="spoken-empty">Didn’t catch anything — tap Retry to try again.</p>
          )}
        </>
      ) : (
        <>
          {renderSpokenLiveBox('Listening… say the answer')}
          {spoken.listening && <p className="study-rerecord-hint">Tap anywhere to stop</p>}
        </>
      )}
    </div>
  );

  // Record again, on the question side: pulsing mic, time, level, "Tap anywhere to stop". ⏹ Stop and
  // ← Back are in the footer instead of the ratings (renderReRecordBar); any other tap on the card
  // stops it too (handleCardClick).
  const renderReRecordPanel = () => (
    <div className="study-rerecord" data-testid="study-rerecord" aria-live="polite">
      <div className="study-rerecord-status">
        <span className="study-rerecord-mic" aria-hidden="true">🎤</span>
        <span>Recording · {Math.floor(reRecordSeconds / 60)}:{String(reRecordSeconds % 60).padStart(2, '0')}</span>
      </div>
      <div className="study-rerecord-level" aria-hidden="true">
        <div
          className="study-rerecord-level-bar"
          style={{
            width: `${Math.max(3, Math.min(audioLevel * 200, 100))}%`,
            backgroundColor: audioLevel > 0.4 ? '#ef4444' : audioLevel > 0.15 ? '#22c55e' : '#94a3b8',
          }}
        />
      </div>
      <p className="study-rerecord-hint">Tap anywhere to stop</p>
    </div>
  );

  // The footer while a take is made again (Record again / Say it again / Say it practice): the
  // re-record's controls where the ratings were — nothing can be rated from inside it. null = the
  // normal footer (action row + ratings).
  const reRecordBar: ReRecordBarProps | null = reRecording
    ? { step: isRecording ? 'recording' : 'starting', onBack: cancelReRecord, onStop: stopRecordingWithDelay }
    : sayingAgain
      ? {
          step: spoken.phase === 'idle' ? 'listening' : spoken.phase,
          practice: spoken.practice,
          canCheck: !!sayAgainDraft.trim(),
          onBack: spoken.cancel,
          onStop: spoken.stop,
          onRetry: retakeSpoken,
          onEdit: spoken.edit,
          onSubmit: spoken.submit,
          onCheck: () => spoken.submitEdit(sayAgainDraft),
        }
      : null;

  const renderSpeakingCardButtons = () => {
    if (isRecording) {
      // During the initial 0.5s delay, show "Transcribing..." instead of clickable button
      if (isRecordingDelayActive) {
        return (
          <div style={{
            padding: '0.5rem 0.75rem',
            borderRadius: '6px',
            backgroundColor: 'rgba(59, 130, 246, 0.1)',
            fontSize: '0.875rem',
          }}>
            Transcribing...
          </div>
        );
      }

      return (
        <div className="flex flex-col gap-2 items-center" style={{ width: '100%' }}>
          {/* Audio level indicator */}
          <div style={{
            width: '80%',
            height: '6px',
            backgroundColor: 'rgba(0,0,0,0.1)',
            borderRadius: '3px',
            overflow: 'hidden',
          }}>
            <div style={{
              width: `${Math.min(audioLevel * 200, 100)}%`,
              height: '100%',
              backgroundColor: audioLevel > 0.4 ? '#ef4444' : audioLevel > 0.15 ? '#22c55e' : '#94a3b8',
              transition: 'width 0.1s, background-color 0.2s',
              borderRadius: '3px',
            }} />
          </div>
          <button className="btn btn-error" onClick={stopRecordingWithDelay}>
            Stop Recording
          </button>
        </div>
      );
    }

    if (audioBlob) {
      return (
        <div className="flex flex-col gap-2 items-center">
          <div className="flex gap-1 justify-center">
            <button
              className="btn btn-secondary btn-sm"
              onClick={playUserRecording}
            >
              Play Recording
            </button>
            <button className="btn btn-secondary btn-sm" onClick={clearRecording}>
              Re-record
            </button>
          </div>
          <button className="btn btn-primary" onClick={handleFlip}>
            Check Answer
          </button>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-2 items-center">
        <button className="btn btn-primary" onClick={() => startRecordingWithDelay()}>
          Record Your Pronunciation
        </button>
        {/* The most-used control on the front — a real 44px button, not a link (D6) */}
        <button className="btn btn-secondary" onClick={handleFlip} data-testid="skip-recording">
          Skip recording
        </button>
      </div>
    );
  };

  // Render the multiple choice grid. One tap: the button flips the card at
  // once, with whatever has been picked so far (nothing picked = show answer).
  const renderMultipleChoiceGrid = () => {
    if (!shuffledMcOptions) return null;
    const options = shuffledMcOptions;

    const handleMcSubmit = () => {
      // The review's user_answer: the picks in row order, skipped rows left out
      // ('' when nothing was picked — same as an empty typed answer).
      const answer = mcSubmittedAnswer(options, mcSelections);
      setUserAnswer(answer);
      setMcAnswered(true);
      if (!flipped) revealOrRound(!!answer.trim());
    };

    // A long answer (a whole sentence: a dozen rows) scrolls inside the grid while the
    // prompt above and the submit button below stay on screen; a pick brings the next
    // unanswered row into view, and past MC_COMPACT_AFTER_ROWS the tiles shrink (≥ 44px).
    const compact = isMcCompact(options);
    const pick = (rowIdx: number, opt: string) => {
      const next = [...mcSelections];
      next[rowIdx] = opt;
      setMcSelections(next);
      const upcoming = nextUnansweredRow(options, next, rowIdx);
      if (upcoming != null) {
        mcRowRefs.current[upcoming]?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      }
    };

    return (
      <div className={`mc-grid${compact ? ' mc-grid--compact' : ''}`} data-testid="mc-grid">
        <div className="mc-rows" data-testid="mc-rows">
        {options.map((charData, rowIdx) => (
          charData.options.length === 1 || isEnglishEntry(charData.correct) ? (
            // Punctuation or English text: given, so a slim line — no buttons
            <div
              key={rowIdx}
              ref={el => { mcRowRefs.current[rowIdx] = el; }}
              className={`mc-given${isEnglishEntry(charData.correct) ? ' mc-given--text' : ''}`}
            >
              {charData.correct}
            </div>
          ) : (
          <div key={rowIdx} ref={el => { mcRowRefs.current[rowIdx] = el; }} className="mc-row">
            {charData.options.map((opt, colIdx) => {
              const isSelected = mcSelections[rowIdx] === opt;
              return (
                <button
                  key={colIdx}
                  className={`mc-option${isSelected ? ' mc-option--selected' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => pick(rowIdx, opt)}
                >
                  {opt}
                </button>
              );
            })}
          </div>
          )
        ))}
        </div>
        <div className="mc-footer">
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', marginTop: '0.75rem' }}>
          <button
            className="btn btn-primary btn-block"
            onClick={handleMcSubmit}
            data-testid="mc-submit"
          >
            {mcSubmitLabel(options, mcSelections)}
          </button>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', marginTop: '0.5rem' }}>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setShowMultipleChoice(false);
              setMcAnswered(false);
              setUserAnswer('');
            }}
          >
            Type Instead
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={handleRegenerateMC}
            disabled={isGeneratingMC || !aiAvailable}
            title={!aiAvailable ? NEEDS_INTERNET : 'Build a fresh set of options'}
          >
            {isGeneratingMC ? 'Regenerating...' : 'Regenerate'}
          </button>
        </div>
        </div>
      </div>
    );
  };

  // Render typing input and button for typing cards (inside card flow)
  const renderTypingActions = () => {
    // Show multiple choice grid if active
    if (showMultipleChoice && (card.card_type === 'meaning_to_hanzi' || card.card_type === 'audio_to_hanzi')) {
      return (
        <div className="study-card-actions">
          {renderMultipleChoiceGrid()}
        </div>
      );
    }

    // Audio cards: MC is ready but hidden — show a reveal button
    if (isAudioCard && mcReady && !showMultipleChoice) {
      return (
        <div className="study-card-actions" style={{ display: 'flex', justifyContent: 'center', padding: '1rem' }}>
          <button className="btn btn-primary" onClick={revealMultipleChoice}>
            Show Options
          </button>
        </div>
      );
    }

    // If this card will auto-show MC, don't flash the text input while the
    // (at most 8s) generation is in flight. Failure lands in the typing
    // fallback below with its one-line note — no retry loop, no hang.
    if (shouldAutoMC && !showMultipleChoice && !mcReady && !skipMcForCard && isGeneratingMC) {
      return (
        <div className="study-card-actions" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', padding: '1rem' }}>
          <div className="spinner" />
          <span className="text-light">Generating options...</span>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setSkipMcForCard(true)}
          >
            Type instead
          </button>
        </div>
      );
    }

    // The review step: the transcript big and clear with Retry · Edit · Submit (voice first or from
    // the box's small 🎤 alike) — no box, no keyboard until ✏️ Edit.
    if (spoken.reviewing) {
      return (
        <div className="study-card-actions study-voice-first" data-testid="study-voice-review">
          {renderSpokenReviewText()}
          {renderSpokenReviewRow()}
        </div>
      );
    }

    // Voice first: one row of the app's own buttons at the bottom, like the read card's (Skip
    // recording / Record): ✏️ Type (this card only) and 👁 Show answer small on the left, the wide
    // orange 🎤 Say it on the right. While the answer is said the live transcript shows above and the
    // row turns into ✕ Cancel + ⏹ Stop. Offline (no live transcription) the box comes first instead.
    if (aiAvailable && !typingMode) {
      const finishing = spoken.phase === 'finishing';
      return (
        <div className="study-card-actions study-voice-first" data-testid="study-voice-first">
          {mcFallbackNote && (
            <p className="study-mc-note" data-testid="mc-fallback-note">{mcFallbackNote}</p>
          )}
          {spoken.busy && renderSpokenLiveBox('Listening… say the answer')}
          {spoken.phase === 'failed' ? renderSpokenFailedRow(() => { setMicHint(false); setTypingMode(true); }) : (
          <div className="study-voice-row">
            {spoken.busy ? (
              <button
                type="button"
                className="btn btn-secondary study-voice-side"
                onClick={spoken.cancel}
                data-testid="spoken-cancel"
              >
                ✕ Cancel
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-secondary study-voice-side"
                  onClick={() => { setMicHint(false); setTypingMode(true); }}
                  aria-label="Type the answer"
                  data-testid="spoken-type"
                >
                  <span aria-hidden="true">✏️</span> Type
                </button>
                <button
                  type="button"
                  className="btn btn-secondary study-voice-side"
                  onClick={handleFlip}
                  aria-label="Show answer"
                  data-testid="voice-show-answer"
                >
                  <span aria-hidden="true">👁</span> Show answer
                </button>
              </>
            )}
            <button
              type="button"
              className={`btn ${spoken.listening ? 'btn-error' : 'btn-primary'} study-voice-say${spoken.listening ? ' is-listening' : ''}`}
              aria-label={spoken.listening ? 'Stop and use what I said' : finishing ? 'Finishing' : 'Say it'}
              aria-disabled={finishing}
              data-testid="spoken-mic"
              onClick={() => {
                if (finishing) return;
                if (spoken.listening) spoken.stop();
                else {
                  stopAudio(); // a listen card's clip must not play into the microphone
                  spoken.start();
                }
              }}
            >
              {finishing ? (
                <><span className="spinner study-voice-say-spinner" aria-hidden="true" /> Finishing…</>
              ) : spoken.listening ? (
                <><span aria-hidden="true">⏹</span> Stop</>
              ) : (
                <><span aria-hidden="true">🎤</span> Say it</>
              )}
            </button>
          </div>
          )}
          {recorderError && !spoken.busy && (
            <p className="study-spoken-hint" data-testid="spoken-mic-error">{recorderError}</p>
          )}
          {spoken.phase === 'failed' && spoken.failure !== 'empty' && renderSpokenRetry('Or type your answer')}
          {spoken.phase === 'failed' && spoken.failure === 'empty' && (
            <p className="study-spoken-hint" data-testid="spoken-empty">Didn’t catch anything — tap Retry to try again, or type it.</p>
          )}
        </div>
      );
    }

    const placeholder = card.card_type === 'audio_to_hanzi' ? 'Type what you hear...' : 'Type in Chinese...';
    return (
      <div className="study-card-actions">
        {mcFallbackNote && (
          <p className="study-mc-note" data-testid="mc-fallback-note">{mcFallbackNote}</p>
        )}
        <div className="study-typing-row">
          {spoken.busy ? (
            renderSpokenLiveBox('Listening… say the answer')
          ) : (
            <input
              ref={inputRef}
              type="text"
              lang="zh-CN"
              className="form-input study-typing-input"
              value={userAnswer}
              onChange={(e) => setUserAnswer(e.target.value)}
              placeholder={placeholder}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleFlip();
              }}
            />
          )}
          <button
            type="button"
            className={`study-mic-btn${spoken.listening ? ' is-listening' : ''}${!aiAvailable ? ' is-unavailable' : ''}`}
            aria-label={spoken.listening ? 'Stop and use what I said' : 'Say the answer'}
            aria-disabled={!aiAvailable || spoken.phase === 'finishing'}
            data-testid="spoken-mic"
            onClick={() => {
              if (!aiAvailable) { setMicHint(true); return; }
              if (spoken.phase === 'finishing') return;
              setMicHint(false);
              if (spoken.listening) spoken.stop();
              else {
                stopAudio(); // a listen card's clip must not play into the microphone
                spoken.start();
              }
            }}
          >
            {spoken.listening ? '⏹' : '🎤'}
          </button>
        </div>
        {spoken.busy && (
          <button type="button" className="study-spoken-cancel" onClick={spoken.cancel} data-testid="spoken-cancel">
            ✕ Cancel
          </button>
        )}
        {micHint && !aiAvailable && (
          <p className="study-spoken-hint" data-testid="spoken-offline-hint">Saying the answer needs a connection — type it instead.</p>
        )}
        {recorderError && !spoken.busy && (
          <p className="study-spoken-hint" data-testid="spoken-mic-error">{recorderError}</p>
        )}
        {spoken.phase === 'failed' && spoken.failure !== 'empty' && renderSpokenRetry('Or type your answer')}
        {spoken.phase === 'failed' && spoken.failure === 'empty' && (
          <p className="study-spoken-hint" data-testid="spoken-empty">Didn’t catch anything — tap 🎤 to try again, or type it.</p>
        )}
        {!spoken.busy && (
          <button className="btn btn-primary btn-block" onClick={handleFlip}>
            Check Answer
          </button>
        )}
      </div>
    );
  };

  // The counts never wrap or get cut: the chips go icon-only, then the numbers get smaller (useTopbarFit).
  const contextAvailable = useContextModeAvailable();
  const topbarRef = useRef<HTMLDivElement>(null);
  const topbarFit = useTopbarFit(topbarRef, `${counts.new}+${counts.secondaryNew}+${counts.learning}+${counts.review}|${hardModeSetting}|${contextAvailable}|${effectiveOffline}|${!!pass}`);

  // 💬 Ask Claude about an answer the check didn't explain (docs/STUDY_SESSION.md "Answer feedback: one line and a diff"):
  // every AnswerDiff on this card (Hard mode, the Sentence round, the homework pass) opens THIS card's Claude thread with
  // the question already sent. Online only — offline nothing is offered.
  const answerAsk = useMemo<AnswerAskValue | null>(() => (isOnline && !effectiveOffline ? {
    ask: (question: string) => {
      setAskAuto({ text: question, key: `answer-ask:${Date.now()}` });
      setShowAskClaude(true);
    },
  } : null), [isOnline, effectiveOffline]);

  return (
    <AnswerAskContext.Provider value={answerAsk}>
      <div className="study-fullscreen">
        {/* Top bar with close button, queue counts, sync status, and offline toggle */}
        <div className={`study-topbar${topbarFit ? ` study-topbar--fit-${topbarFit}` : ''}`} ref={topbarRef} data-fit={topbarFit} data-testid="study-topbar">
          {pass ? pass.header : <QueueCountsHeader counts={counts} activeQueue={card.queue} activeIsSecondary={cardIsSecondaryNew} />}
          <div className="study-topbar-controls">
            {/* Offline, the pill already says so (and carries the pending count) */}
            {!effectiveOffline && <SyncBadge inline />}
            {/* The pass undoes its last Got it / Not yet the same way (docs/HOMEWORK.md §3b). */}
            <button
              className="study-close-btn study-undo-btn"
              onClick={guardTake(onUndo)}
              disabled={!canUndo}
              aria-label={pass ? 'Undo last answer' : 'Undo last review'}
              title={pass ? 'Undo last answer' : 'Undo last review'}
              data-testid="study-undo"
            >
              ↺
            </button>
            {/* Hard mode: Off · Red cards only · All cards (the regular session only) */}
            {inStudySession && !pass && <HardModeChip />}
            {/* 💬 Context mode: listening cards play a conversation with a picture */}
            {inStudySession && !pass && <ContextModeChip />}
            {/* The pass's own Hard mode (default All): All words · Words I miss · Off */}
            {pass?.hard && <HardModeChip pass />}
            {/* D3: automatic from NetworkContext, manual override kept; label says which */}
            <OfflineModeToggle />
            <button
              className="study-close-btn"
              onClick={guardTake(onEnd)}
              aria-label="Leave study (you can come back to this card)"
              data-testid="study-close"
            >
              ✕
            </button>
          </div>
          {!pass && miniGoal && <MiniGoalBar progress={miniGoal} />}
        </div>
        {banner}
        {bumped && (
          <div className="study-bump-row" data-testid="study-bump-badge">
            <BumpBadge fromName={bumped.fromName} />
          </div>
        )}

        {/* Data error banner */}
        {dataError && (
          <div style={{
            background: '#fee2e2',
            border: '1px solid #fca5a5',
            borderRadius: '0.5rem',
            padding: '1rem',
            margin: '1rem',
            color: '#991b1b'
          }}>
            <div style={{ fontWeight: 600, marginBottom: '0.5rem' }}>⚠️ Data Error</div>
            <div style={{ marginBottom: '0.75rem' }}>{dataError}</div>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => { if (pass) { handlePassAnswer(false); return; } doneWithCardRef.current = true; onRate(0, Date.now() - startTime); }}
              style={{ marginRight: '0.5rem' }}
            >
              Skip Card (Rate as "Again")
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setDataError(null)}
            >
              Dismiss Warning
            </button>
          </div>
        )}

        {/* Card content */}
        <div
          className={`study-card-content${!flipped && showMultipleChoice && isTypingCard && shuffledMcOptions ? ' study-card-content--mc' : ''}`}
          data-testid={pass ? 'hw-pass-card' : undefined}
          ref={cardContentRef}
          onPointerDown={handleCardPointerDown}
          onClick={handleCardClick}
        >
          {!flipped && roundOpen ? (
            <SentenceRound
              showingKey={card.id}
              noteId={card.note.id}
              question={card.card_type === 'meaning_to_hanzi' ? card.note.english : card.note.hanzi}
              questionIsChinese={card.card_type !== 'meaning_to_hanzi'}
              sentences={roundSentenceRows}
              kind={listenRound ? 'listen' : 'card'}
              stats={roundStats}
              word={card.note.hanzi}
              right={gateKeys}
              onRight={onSentenceRight}
              onDone={closeRound}
              onSkip={closeRound}
              doneCheer={pass ? passRoundDoneCheer : gaveUp ? hardModeGaveUpCheer : undefined}
              initialIds={roundLog.map((e) => e.id)}
              onPicked={onRoundPicked}
              onResult={onRoundResult}
              where={pass ? 'homework' : 'session'}
            />
          ) : !flipped ? (
            <>
              <div className={`study-card-main ${isTypingCard ? 'study-card-main--typing' : ''}`}>
                {renderFront()}
              </div>

              {/* Sentence clue section */}
              {!flipped && !feedbackOpen && (
                <div className="mt-3 mb-3" style={{ textAlign: 'center' }}>
                  {!showSentenceClue ? (
                    <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                      {/* A listening card has its sentences above (Listen in context). */}
                      {card.card_type !== 'audio_to_hanzi' && (
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          if (card.note.sentence_clue) {
                            setShowSentenceClue(true);
                          } else {
                            handleGenerateSentenceClue();
                          }
                        }}
                        disabled={isGeneratingSentence || (!card.note.sentence_clue && !aiAvailable)}
                        title={!card.note.sentence_clue && !aiAvailable ? NEEDS_INTERNET : ''}
                      >
                        {isGeneratingSentence ? 'Generating...' : 'Use in Sentence'}
                      </button>
                      )}
                      {(card.card_type === 'meaning_to_hanzi' || card.card_type === 'audio_to_hanzi') && !showMultipleChoice && (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => { setSkipMcForCard(false); handleShowMultipleChoice(); }}
                          disabled={isGeneratingMC || (!hasCachedMc && !aiAvailable)}
                          title={!hasCachedMc && !aiAvailable ? NEEDS_INTERNET : ''}
                        >
                          {isGeneratingMC ? 'Building options…' : 'Multiple Choice'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: '0.75rem',
                        backgroundColor: 'rgba(255, 255, 255, 0.05)',
                        borderRadius: '8px',
                        display: 'inline-block',
                        minWidth: '200px',
                      }}
                    >
                      {/* On the clue side, only show modalities that match the clue type:
                          - hanzi_to_meaning: clue is hanzi text → show sentence text, hide audio (audio reveals pronunciation)
                          - meaning_to_hanzi / audio_to_hanzi: answer is hanzi → show audio only (text reveals the answer) */}
                      {card.card_type === 'hanzi_to_meaning' && (
                        <div className="hanzi" style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>
                          {(() => {
                            const cacheKey = `${card.note.id}:${card.note.sentence_clue}`;
                            const chunks = sentenceChunkCache[cacheKey];
                            return chunks && chunks.length > 0
                              ? chunks.map((c, i) => (
                                  <button key={i} className="rp-chunk" onClick={() => setAddingChunk(c)}>
                                    {c.hanzi}
                                  </button>
                                ))
                              : card.note.sentence_clue;
                          })()}
                        </div>
                      )}
                      {card.card_type !== 'hanzi_to_meaning' && card.note.sentence_clue_audio_url && (
                        <div style={{ marginBottom: '0.5rem' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={playSentenceClue}
                            disabled={isPlaying}
                          >
                            Play Sentence
                          </button>
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setShowSentenceClue(false)}
                        >
                          Hide
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleGenerateSentenceClue()}
                          disabled={isGeneratingSentence || !aiAvailable}
                          title={!aiAvailable ? NEEDS_INTERNET : 'Regenerate sentence with pinyin and translation'}
                        >
                          {isGeneratingSentence ? '...' : '↻'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="study-card-actions text-center">
                {answerInPlace ? (
                  <HardModeFeedback
                    result="revealed"
                    said={questionSaid}
                    spoken={!isTypingCard || answerWasSpoken}
                    roundFollows={hardModeGiveUpInPlace(roundVisibleCount)}
                    answer={{ hanzi: card.note.hanzi, pinyin: card.note.pinyin, english: card.note.english }}
                    onPlayAnswer={() => playAudio(card.note.audio_url || null, card.note.hanzi, API_BASE)}
                    onTryAgain={hardTryAgain}
                    onShowAnswer={giveUp}
                    onNext={hardNext}
                    readAgain={{ hanzi: card.note.hanzi, pinyin: card.note.pinyin, cardType: card.card_type, where: pass ? 'homework' : 'session', onStart: stopAudio }}
                  />
                ) : feedbackOpen && questionResult ? (
                  <HardModeFeedback
                    result={questionResult}
                    said={questionSaid}
                    spoken={!isTypingCard || answerWasSpoken}
                    roundFollows={roundFollows}
                    difference={questionHeld && questionSaid ? { reason: questionHeld, said: questionSaid, model: card.note.hanzi, modelPinyin: card.note.pinyin } : null}
                    onTryAgain={hardTryAgain}
                    onShowAnswer={giveUp}
                    onNext={hardNext}
                    check={sentenceCheck.check ?? (isSpeakingCard ? readCheck.check : null)}
                    checkingLabel={sentenceCheck.checking ? SENTENCE_CHECKING : isSpeakingCard && readCheck.checking ? READ_TAKE_CHECKING : undefined}
                    onTypeInstead={sentenceCheck.check && answerWasSpoken && questionResult !== 'right' ? hardTypeInstead : undefined}
                    speak={(text) => playAudio(null, text, API_BASE)}
                    sentenceView={sentenceCheck.view}
                    diffOnQuestion={isSpeakingCard}
                    answer={{ hanzi: card.note.hanzi, pinyin: card.note.pinyin, english: card.note.english }}
                    onPlayAnswer={() => playAudio(card.note.audio_url || null, card.note.hanzi, API_BASE)}
                    onMoveOn={sentenceMoveOn}
                    readAgain={{ hanzi: card.note.hanzi, pinyin: card.note.pinyin, cardType: card.card_type, where: pass ? 'homework' : 'session', onStart: stopAudio }}
                    moveOnLabel={hardModeRevealedNextLabel(hardModeGiveUpInPlace(gateOn ? roundVisibleCount : 0))}
                  />
                ) : isTypingCard ? (
                  renderTypingActions()
                ) : isSpeakingCard ? (
                  renderSpeakingCardButtons()
                ) : (
                  <button className="btn btn-primary" onClick={handleFlip}>
                    Show Answer
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              {peeking && (
                <div className="study-card-main study-card-main--peek study-face-flip" data-testid="study-peek-front">
                  {renderFront()}
                  {reRecording ? renderReRecordPanel() : sayingAgain ? renderSayAgainPanel() : <p className="study-peek-hint">Tap to see the answer</p>}
                </div>
              )}
              {/* Hidden, not unmounted, while peeking: opened sentence rows and the
                  answer diff survive the round trip. */}
              <div
                className={`study-card-main study-card-main--back${peekFlips > 0 ? ' study-face-flip' : ''}`}
                data-testid="study-card-back"
                style={peeking ? { display: 'none' } : undefined}
              >
                {renderBackMain()}

                {/* The pass: "Add to my long-term review" and ⚡ Study it today, under the meaning. */}
                {pass?.answerExtras}

                {/* One list of sentences for this word, always there under
                    the meaning: the card's own example sentence first, then
                    the generated set. It scrolls under the action row and
                    the ratings, which stay put in the footer. The pass keeps
                    its calm version (the Chinese up, the set behind "+ N more"). */}
                {/* 💬 Context mode: the conversation the question played, now with its text. */}
                {contextOn && contextScene && <ContextSceneAnswer key={card.id} scene={contextScene} word={card.note.hanzi} />}
                <div className="study-sentences" data-testid="study-sentences">
                  <SentenceSet
                    noteId={card.note.id}
                    note={card.note}
                    word={card.note.hanzi}
                    {...(pass ? { variant: 'pass' as const } : { compact: true })}
                    practise
                    showingKey={card.id}
                    onPractiseRight={onSentenceRight}
                    onRowCount={setSentenceCount}
                    roundRows={roundMarks}
                    questionOrder={listenShown ?? undefined}
                    markUnseen={listenRound}
                  />
                  {/* 🎧 Real voices (experimental): the word heard in his lessons / conversations / podcasts / videos,
                      with the text and the source now the answer is out — every card type, the study session and the
                      homework pass alike; under the example sentences and collapsed until tapped (Dec 2026), the lines
                      the listening question just played first inside it (docs/REAL_VOICES.md). */}
                  <RealVoicesSection query={card.note.hanzi} where="card" collapsed="auto" noteId={card.note.id} firstIds={realFirst ? listenRealShown : undefined} byTier />
                  {/* ✨ A card made from a recording: where it came from — tap → that moment (docs/REAL_VOICES.md "Flashcards from a recording"). */}
                  <RecordingSourceLine note={card.note} />
                </div>
              </div>
            </>
          )}
        </div>
        {flipped && (
          <StudyCardFooter
            rerecord={reRecordBar}
            peek={peeking && !reRecordBar ? { onFlipBack: peekBackToAnswer } : null}
            actions={renderBackActions()}
            ratings={pass ? (
              <PassAnswerButtons
                suggested={passSuggested}
                onAnswer={handlePassAnswer}
                disabled={isRating}
                gotItLocked={passGotItLocked ? { line: PASS_GAVE_UP_LINE, overridePrompt: PASS_GOT_IT_OVERRIDE } : undefined}
              />
            ) : (
              <>
                <HardModeRatings
                  goodEasy={goodEasy}
                  intervalPreviews={intervalPreviews}
                  onRate={handleRate}
                  disabled={isRating}
                  resetKey={gate.got}
                  onArmed={() => track('study.sentence_gate', { action: 'blocked', unlocked: false, needed: gate.needed, got: gate.got, card_type: card.card_type })}
                  onOverride={(rating) => track('study.hard_mode_override', { rating: rating === 3 ? 'easy' : 'good', reason: goodEasy.reason ?? 'sentences', card_type: card.card_type })}
                />
              </>
            )}
          />
        )}
      </div>

      {/* Add word to deck modal */}
      {addingChunk && (
        <AddChunkModal source="breakdown" chunk={addingChunk} onClose={() => setAddingChunk(null)} />
      )}

      {/* Ask Claude Modal */}
      {renderAskClaudeModal()}

      {/* Handwriting practice (⋯ → Write it) */}
      {showWriting && (
        <WritingSheet
          text={writingText ?? card.note.hanzi}
          pinyin={writingText ? null : card.note.pinyin}
          english={writingText ? null : card.note.english}
          onClose={() => {
            setShowWriting(false);
            setWritingText(null);
          }}
        />
      )}

      {/* Suspend… / Snooze… (⋯ menu) */}
      {controlSheet && onCardsHeld && (
        <CardControlSheet
          mode={controlSheet}
          card={controlTarget ?? { id: card.id, note_id: card.note.id, card_type: card.card_type }}
          hanzi={card.note.hanzi}
          source="study"
          onDone={(ids, message) => {
            if (ids.includes(card.id)) {
              // The card leaves the session: nothing to resume on it.
              doneWithCardRef.current = true;
              clearResumePoint(card.id);
            }
            onCardsHeld(ids, message);
          }}
          onClose={() => { setControlSheet(null); setControlTarget(null); }}
        />
      )}

      {/* Forget this card… (⋯ menu / leech sheet): the warning first, then ↺ Forget */}
      {showForget && onCardsForgotten && (
        <ForgetSheet
          card={forgetTarget ?? { id: card.id, note_id: card.note.id, card_type: card.card_type }}
          hanzi={card.note.hanzi}
          source="study"
          onDone={(outcome) => {
            if (outcome.cardIds.includes(card.id)) {
              doneWithCardRef.current = true;
              clearResumePoint(card.id);
            }
            onCardsForgotten(outcome);
          }}
          onClose={() => { setShowForget(false); setForgetTarget(null); }}
        />
      )}

      {/* One of the word's other cards (⋯ menu's top row): ⚡ Study it today · Snooze / Suspend · Forget · details */}
      {siblingSheet && (
        <SiblingCardSheet
          scope={siblingScope}
          cardId={siblingSheet}
          hanzi={card.note.hanzi}
          inSession={!!onAddOtherCards}
          onBumped={onAddOtherCards}
          onHold={onCardsHeld ? (mode, t) => {
            setSiblingSheet(null);
            setControlTarget({ id: t.card_id, note_id: card.note.id, card_type: t.card_type });
            setControlSheet(mode);
          } : undefined}
          onRelease={onCardsHeld ? async (t) => {
            const outcome = await releaseCards([t.card_id], 'study');
            onCardsReleased?.([t.card_id]);
            onCardsHeld([], outcome.message);
          } : undefined}
          onForget={onCardsForgotten ? (t) => {
            setSiblingSheet(null);
            setForgetTarget({ id: t.card_id, note_id: card.note.id, card_type: t.card_type });
            setShowForget(true);
          } : undefined}
          onDetails={pass ? undefined : (t) => {
            setSiblingSheet(null);
            savePointRef.current();
            navigate(`/cards/${card.note.id}#card-${t.card_type}`);
          }}
          onClose={() => setSiblingSheet(null)}
        />
      )}

      {/* Flag for tutor (⋯ menu) */}
      {showFlagSheet && (
        <FlagCardSheet
          tutors={flagTutors}
          noteId={card.note.id}
          cardId={card.id}
          hanzi={card.note.hanzi}
          onClose={() => setShowFlagSheet(false)}
        />
      )}

      {/* Debug Modal */}
      {renderDebugModal()}

      {/* Floating audio replay button for thumb-reach on the FRONT of audio cards.
          The back has its own play button in the reveal area, and a fixed FAB
          there sat on top of the rating buttons. Hidden while the answer is being said: the clip
          must not play into the microphone, and the live transcript needs the room. */}
      {isAudioCard && !flipped && !spoken.busy && (
        <button
          className={`audio-replay-fab${isPlaying ? ' audio-replay-fab--playing' : ''}${!showMultipleChoice ? ' audio-replay-fab--above-typing' : ''}${spoken.reviewing ? ' audio-replay-fab--above-review' : ''}`}
          onClick={cycleAndPlay}
          disabled={isPlaying}
          aria-label="Replay audio"
          title="Replay audio"
        >
          🔊
        </button>
      )}

      {/* Card Edit Modal */}
      {showEditModal && (
        <CardEditModal
          card={card}
          onPictureChange={(fields) => onUpdateNote({ id: card.note.id, ...fields })}
          onClose={() => {
            setShowEditModal(false);
            // Refresh recordings in case user added/removed recordings in the modal
            queryClient.invalidateQueries({ queryKey: ['noteRecordings', card.note.id] });
          }}
          onSave={(updatedNote) => {
            track('deck.note_edit', { where: 'study' });
            onUpdateNote(updatedNote);
            // Also update IndexedDB for offline consistency
            db.notes.update(card.note.id, {
              hanzi: updatedNote.hanzi,
              pinyin: updatedNote.pinyin,
              english: updatedNote.english,
              fun_facts: updatedNote.fun_facts,
              audio_url: updatedNote.audio_url,
              sentence_clue: updatedNote.sentence_clue,
              sentence_clue_pinyin: updatedNote.sentence_clue_pinyin,
              sentence_clue_translation: updatedNote.sentence_clue_translation,
              sentence_clue_audio_url: updatedNote.sentence_clue_audio_url,
              alternatives: updatedNote.alternatives,
            });
            // Refresh recordings list
            queryClient.invalidateQueries({ queryKey: ['noteRecordings', card.note.id] });
          }}
          onDeleteCard={() => {
            // CardEditModal already removed the note locally; just move on.
            doneWithCardRef.current = true;
            clearResumePoint(card.id);
            onDeleteCurrentCard();
          }}
        />
      )}
    </AnswerAskContext.Provider>
  );
}

export function StudyPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { isOnline } = useNetwork();
  // Clips play a few seconds apart all session; keep the output warm between them.
  useNativeOutputHold();

  const deckId = searchParams.get('deck') || undefined;
  const autostart = searchParams.get('autostart') === 'true';
  const [studyStarted, setStudyStarted] = useState(autostart);

  // In-SPA navigation to /study?autostart=true (e.g. from the Android widget
  // while the app is warm) changes the param without remounting — honor it.
  useEffect(() => {
    if (autostart) {
      setStudyStarted(true);
    }
  }, [autostart]);

  // Tutor relationships (used for the "Roleplay Word" action on the card back)
  const { data: relationships } = useQuery({
    queryKey: ['relationships'],
    queryFn: getMyRelationships,
    enabled: isOnline,
    staleTime: 5 * 60 * 1000,
  });
  const tutors = useMemo(() => relationships?.tutors || [], [relationships?.tutors]);

  // Bonus new cards - persisted in localStorage per deck, resets daily
  const [bonusNewCards, setBonusNewCards] = useState(() => readBonus(deckId));

  useEffect(() => {
    setBonusNewCards(readBonus(deckId));
  }, [deckId]);

  useEffect(() => {
    try {
      // Clean up keys from previous study days (the bonus is keyed by the study day: utils/bonusNewCards.ts)
      const todayDate = getLocalDateString();
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith('bonusNewCards_') && !key.endsWith(todayDate)) {
          localStorage.removeItem(key);
        }
      }
      writeBonus(deckId, bonusNewCards);
    } catch {
      // localStorage might be unavailable
    }
  }, [bonusNewCards, deckId]);

  // Use the new study session hook
  const {
    isLoading,
    currentCard,
    currentReader,
    currentGrammar,
    currentCardIsSecondaryNew,
    bumpedCardIds,
    queueCardIds,
    cardVersion,
    counts,
    dailyReaderPending,
    grammarPending,
    intervalPreviews,
    hasMoreNewCards,
    isRating,
    resume,
    flushWrites,
    canUndo,
    rateCard,
    finishReader,
    completeGrammar,
    undoLastReview,
    reloadQueue,
    addBumpedCards,
    removeNoteFromSession,
    removeCardsFromSession,
    restoreCardsToSession,
    updateCurrentNote,
  } = useStudySession({
    deckId,
    bonusNewCards,
    enabled: studyStarted,
  });
  // Bumped notes (for the ⚡ badge's "from <tutor>").
  const bumps = useBumps();
  // "Snoozed until tomorrow." after ⋯ → Snooze / Suspend.
  const [holdToast, showHoldToast] = useToast();
  // "Forget this card": the toast with Undo (the only way back).
  const [forgetToast, setForgetToast] = useState<ForgetOutcome | null>(null);

  // Active study time: counted while this screen is in front and used (docs/STUDY_SESSION.md "Time").
  useActiveStudyTime(studyStarted);

  // Today is the session: the queue is always today's, so there is nothing to "end".
  const isAllDone = !isLoading && !currentCard && !currentReader && !currentGrammar && counts.new === 0 && counts.secondaryNew === 0 && counts.learning === 0 && counts.review === 0;

  // Today's numbers for the All done screen, and the celebration: once a day, again only
  // when more cards became due and were cleared too (shared/study/celebration.ts).
  const [today, setToday] = useState<{ reviews: number; correct: number; activeMs: number; celebrate: boolean; speedNote?: string | null } | null>(null);
  useEffect(() => {
    if (!isAllDone) {
      setToday(null);
      return;
    }
    let cancelled = false;
    (async () => {
      await flushWrites();
      const { reviews, correct } = await getTodayReviewSummary().catch(() => ({ reviews: 0, correct: 0 }));
      if (cancelled) return;
      const celebrate = claimCelebration(reviews, true);
      if (celebrate) {
        playFanfare();
        track('study.celebration', { reviews, active_ms: activeMsToday() });
      }
      // "Speed up slowly" (Settings → Listening & voices → Listening speed) moved the audio up since he last saw it: one quiet line, once.
      const speedNote = claimListeningStepNote();
      if (speedNote) track('study.listening_speed_step', { target_pct: Math.round((listeningTargetToday() ?? 0) * 100) });
      setToday({ reviews, correct, activeMs: activeMsToday(), celebrate, speedNote });
      // Other devices' time for today (and this device's reported), when online.
      await reportStudyTimeIfDue(true);
      if (!cancelled) setToday(t => (t ? { ...t, activeMs: activeMsToday() } : t));
    })();
    return () => { cancelled = true; };
  }, [isAllDone, flushWrites]);

  // Analytics: one study.session_start when the queue has loaded with something to do, one
  // study.session_end when Study is left (or the queue empties).
  const sessionTrackRef = useRef<{ startedAt: number; reviews: number; ended: boolean } | null>(null);
  useEffect(() => {
    if (!studyStarted || isLoading || sessionTrackRef.current || isAllDone) return;
    sessionTrackRef.current = { startedAt: Date.now(), reviews: 0, ended: false };
    track('study.session_start', {
      scope: deckId ? 'deck' : 'all',
      due: counts.new + counts.secondaryNew + counts.learning + counts.review,
      new_cards: counts.new + counts.secondaryNew,
      offline: !isOnline,
    });
  }, [studyStarted, isLoading, isAllDone, deckId, counts, isOnline]);
  useEffect(() => {
    const t = sessionTrackRef.current;
    if (isAllDone && t && !t.ended) {
      t.ended = true;
      track('study.session_end', { reviews: t.reviews, duration_ms: Date.now() - t.startedAt, reason: 'all_done' });
    }
  }, [isAllDone]);
  useEffect(() => () => {
    const t = sessionTrackRef.current;
    if (t && !t.ended) {
      t.ended = true;
      track('study.session_end', { reviews: t.reviews, duration_ms: Date.now() - t.startedAt, reason: 'leave' });
    }
  }, []);

  // 🎯 Mini goals (shared/study/miniGoal.ts; docs/STUDY_SESSION.md "Mini goals"): the cards FINISHED today — today's
  // ratings, each with its card's derived due after it, rebuilt from the device's review events once the queue has
  // loaded (so leaving and coming back carries on), then one more per rating and one less per Undo. A rating that
  // takes the count to a multiple of the chunk celebrates with a banner over the top bar while the next card is
  // already up and usable — never when that rating emptied today's queue (the session-end celebration wins).
  const miniGoalChunk = useMiniGoal();
  const miniGoalChunkRef = useRef(miniGoalChunk);
  miniGoalChunkRef.current = miniGoalChunk;
  const miniGoalRatingsRef = useRef<MiniGoalRating[] | null>(null);
  const [miniGoalCount, setMiniGoalCount] = useState<number | null>(null);
  const [miniGoalMoment, setMiniGoalMoment] = useState<{ reached: number; chunk: number; seq: number } | null>(null);
  const miniGoalMomentRef = useRef(miniGoalMoment);
  miniGoalMomentRef.current = miniGoalMoment;
  useEffect(() => {
    if (!studyStarted || isLoading || miniGoalRatingsRef.current) return;
    let cancelled = false;
    getMiniGoalRatingsToday()
      .then((ratings) => {
        if (cancelled || miniGoalRatingsRef.current) return;
        miniGoalRatingsRef.current = ratings;
        setMiniGoalCount(miniGoalFinishedCount(ratings, studyDayNow()));
      })
      .catch(() => { /* no count: no mini goal this visit, study carries on */ });
    return () => { cancelled = true; };
  }, [studyStarted, isLoading]);
  /** One more rating (+ its card's due after it): the milestone it reached (claimed), else null. */
  const addMiniGoalRating = useCallback((r: MiniGoalRating): number | null => {
    const list = miniGoalRatingsRef.current;
    if (!list) return null;
    const day = studyDayNow();
    const before = miniGoalFinishedCount(list, day);
    const next = miniGoalWithRating(list, r, day);
    const after = miniGoalFinishedCount(next, day);
    miniGoalRatingsRef.current = next;
    setMiniGoalCount(after);
    return claimMiniGoal(before, after, miniGoalChunkRef.current);
  }, []);
  /** Undo took rating [id] back. */
  const removeMiniGoalRating = useCallback((id: string) => {
    const list = miniGoalRatingsRef.current;
    if (!list) return;
    const next = miniGoalWithoutRating(list, id);
    miniGoalRatingsRef.current = next;
    setMiniGoalCount(miniGoalFinishedCount(next, studyDayNow()));
  }, []);
  /** The banner went: faded by itself, the next card was rated, or Take a break. */
  const miniGoalDone = useCallback((action: 'faded' | 'rated' | 'break') => {
    const m = miniGoalMomentRef.current;
    if (!m) return;
    miniGoalMomentRef.current = null;
    setMiniGoalMoment(null);
    track('study.mini_goal', { chunk: m.chunk, n_today: m.reached, action });
  }, []);
  // Left Study (back) while the banner was up: that was a break.
  useEffect(() => () => {
    const m = miniGoalMomentRef.current;
    if (m) track('study.mini_goal', { chunk: m.chunk, n_today: m.reached, action: 'break' });
  }, []);

  // Handle rating a card (called from StudyCard)
  const handleRateCard = useCallback((rating: Rating, timeSpentMs: number, userAnswer?: string, recordingBlob?: Blob) => {
    if (sessionTrackRef.current) sessionTrackRef.current.reviews++;
    // He answered the card under the banner: it goes at once.
    miniGoalDone('rated');
    const chunk = miniGoalChunkRef.current;
    void rateCard(rating, timeSpentMs, userAnswer, recordingBlob).then((out) => {
      if (!out) return;
      const reached = addMiniGoalRating(out.rating);
      // The last card of today's queue: "All done" celebrates instead (no double celebration).
      if (reached == null || !out.more) return;
      setMiniGoalMoment((prev) => ({ reached, chunk, seq: (prev?.seq ?? 0) + 1 }));
      studyFeel('success');
    }).catch(() => { /* the rating's own error handling applies; no milestone */ });
  }, [rateCard, addMiniGoalRating, miniGoalDone]);

  const handleUndo = useCallback(() => {
    miniGoalDone('rated');
    void undoLastReview().then((id) => { if (id) removeMiniGoalRating(id); });
  }, [undoLastReview, removeMiniGoalRating, miniGoalDone]);

  // The close button just leaves: nothing ends. The card on screen (revealed or not, its answer,
  // a recording) and the undo are kept, and Study picks up right there next time
  // (services/studyResume.ts).
  // It goes BACK to whatever was open before Study (Home, a deck, the coach…). It used to push a
  // new "/" on top, which left Study underneath: the phone's back gesture from Home brought the
  // same study screen up again, once per visit. Opened straight into Study (a link, the widget):
  // Home replaces it.
  const leaveStudy = useCallback(() => {
    // react-router keeps the in-app history index in history.state.idx (0 = the page load's entry).
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (location.key !== 'default' && typeof idx === 'number' && idx > 0) navigate(-1);
    else navigate('/', { replace: true });
  }, [navigate, location.key]);

  // If study hasn't started (no autostart), redirect to home
  // The home page now handles deck selection and study initiation
  useEffect(() => {
    if (!studyStarted && !autostart) {
      navigate('/', { replace: true });
    }
  }, [studyStarted, autostart, navigate]);

  // Show loading while redirecting or loading data
  if (!studyStarted) {
    return <Loading />;
  }

  // Hold / forget toasts: also on the "All done" screen (the last card may just have left).
  const sessionToasts = (
    <>
      <Toast message={holdToast} />
      {forgetToast && (
        <UndoToast
          text={forgetToast.message}
          onUndo={() => {
            const t = forgetToast;
            setForgetToast(null);
            void undoForget(t.ids, 'study').then((msg) => {
              showHoldToast(msg);
              void restoreCardsToSession(t.cardIds);
            });
          }}
          onDone={() => setForgetToast(null)}
        />
      )}
    </>
  );

  // Today's queue is empty - check that ALL queues are empty, not just that currentCard is null
  if (isAllDone) {
    // Number of bonus cards to add each time the user clicks "Study More"
    const BONUS_NEW_CARDS_INCREMENT = 10;

    const handleStudyMoreNewCards = () => {
      // Add more new cards to today's limit and reload the queue
      track('study.study_more', { count: BONUS_NEW_CARDS_INCREMENT });
      setBonusNewCards(prev => prev + BONUS_NEW_CARDS_INCREMENT);
      // Note: reloadQueue will be called when bonusNewCards changes via useEffect in the hook
      reloadQueue();
    };

    const accuracy = today && today.reviews > 0 ? Math.round((today.correct / today.reviews) * 100) : null;
    // 🎉 + confetti only for the finish being celebrated now (shared/study/celebration.ts).
    const quiet = !today?.celebrate;
    const title = today && today.reviews === 0 ? 'Nothing due right now' : quiet ? 'All done for now' : 'All Done!';

    return (
      <div className="page">
        {today?.celebrate && <Confetti />}
        <div className="container">
          <div className="card text-center study-done" style={{ padding: '1rem' }} data-testid="study-done">
            <div style={{ fontSize: '3rem' }}>{quiet ? '✅' : '🎉'}</div>
            <h1 className="mt-1">{title}</h1>
            <p className="text-light mt-1" style={{ fontSize: '0.875rem' }}>
              {hasMoreNewCards
                ? `You've finished your daily limit${bonusNewCards > 0 ? ` (+${bonusNewCards} bonus)` : ''}. Want to study more?`
                : 'Nothing else is due today. 明天见！'}
            </p>
            {today && today.reviews > 0 && (
              <div className="study-today" data-testid="study-today">
                <div className="study-today-line">{todayStudyLine(today.activeMs, today.reviews)}</div>
                {accuracy != null && <div className="study-today-sub text-light">{accuracy}% right today</div>}
              </div>
            )}
            {today?.speedNote && (
              <p className="text-light mt-1" style={{ fontSize: '0.875rem' }} data-testid="listening-speed-step">
                🎧 {today.speedNote}
              </p>
            )}
            <div className="flex flex-col gap-3 items-center mt-4">
              {canUndo && (
                <button
                  className="btn btn-secondary btn-block"
                  onClick={handleUndo}
                >
                  ↺ Undo Last Review
                </button>
              )}
              {hasMoreNewCards ? (
                <button
                  className="btn btn-primary btn-block"
                  onClick={handleStudyMoreNewCards}
                >
                  Study {BONUS_NEW_CARDS_INCREMENT} More New Cards
                </button>
              ) : (
                <p className="text-light" style={{ fontSize: '0.75rem' }}>
                  (No additional new cards available)
                </p>
              )}
              <button
                className={hasMoreNewCards ? "btn btn-secondary btn-block" : "btn btn-primary btn-block"}
                onClick={leaveStudy}
              >
                Done
              </button>
            </div>
          </div>
        </div>
        {sessionToasts}
      </div>
    );
  }

  // Active study - fullscreen mode
  return (
    <div className="study-page-fullscreen">
      {!isLoading && currentCard && <FirstCardExplainer />}
      {isLoading ? (
        <Loading />
      ) : currentGrammar ? (
        <StudyGrammar
          key={`${currentGrammar.grammar_point_id}-${cardVersion}`}
          lesson={currentGrammar}
          counts={counts}
          onComplete={completeGrammar}
          onEnd={leaveStudy}
        />
      ) : currentReader ? (
        <StudyReader
          key={`${currentReader.id}-${cardVersion}`}
          reader={currentReader}
          counts={counts}
          isFinishing={false}
          onFinish={finishReader}
          onEnd={leaveStudy}
        />
      ) : currentCard && intervalPreviews ? (
        <StudyCard
          key={`${currentCard.id}-${cardVersion}`}
          card={currentCard}
          cardIsSecondaryNew={currentCardIsSecondaryNew}
          bumped={bumpedCardIds.has(currentCard.id) ? { fromName: bumps.get(currentCard.note.id)?.bumped_by_name ?? null } : null}
          intervalPreviews={intervalPreviews}
          counts={counts}
          tutors={tutors}
          isRating={isRating}
          canUndo={canUndo}
          onRate={handleRateCard}
          onUndo={handleUndo}
          onEnd={leaveStudy}
          onUpdateNote={updateCurrentNote}
          onDeleteCurrentCard={() => removeNoteFromSession(currentCard.note.id)}
          onCardsHeld={(ids, message) => {
            showHoldToast(message);
            void removeCardsFromSession(ids);
          }}
          onCardsForgotten={(outcome) => {
            void removeCardsFromSession(outcome.cardIds);
            setForgetToast(outcome);
          }}
          resume={resume}
          scope={studyScope(deckId)}
          inStudySession
          sessionBumpedCardIds={bumpedCardIds}
          sessionQueueCardIds={queueCardIds}
          onAddOtherCards={addBumpedCards}
          onCardsReleased={(ids) => void restoreCardsToSession(ids)}
          miniGoal={miniGoalCount != null ? miniGoalProgress(miniGoalCount, miniGoalChunk) : null}
        />
      ) : dailyReaderPending || grammarPending ? (
        // Cards are done but today's story/lesson is still being generated —
        // hold the session open; polling swaps this in when it's ready.
        <div className="container" style={{ textAlign: 'center', paddingTop: '3rem' }}>
          <div style={{ fontSize: '3rem' }}>{dailyReaderPending ? '✍️' : '🧩'}</div>
          <h2 className="mt-2">{dailyReaderPending ? "Writing today's story…" : "Preparing today's grammar lesson…"}</h2>
          <p className="text-light mt-1" style={{ fontSize: '0.875rem' }}>
            {dailyReaderPending
              ? 'Your graded reader is being generated and will appear here in a minute or two.'
              : 'Exercises are being generated and will appear here in a minute or two.'}
          </p>
          <span className="spinner" style={{ width: '28px', height: '28px', marginTop: '1rem' }} />
          <div className="mt-4">
            <button className="btn btn-secondary" onClick={leaveStudy}>
              Finish for today
            </button>
          </div>
        </div>
      ) : null}

      {miniGoalMoment && !isLoading && (
        // 🎯 A milestone: the next card is already up; this rides over the top bar and goes by itself.
        <MiniGoalBanner
          key={miniGoalMoment.seq}
          reached={miniGoalMoment.reached}
          leftToday={counts.new + counts.secondaryNew + counts.learning + counts.review}
          onFaded={() => miniGoalDone('faded')}
          onBreak={() => {
            miniGoalDone('break');
            leaveStudy();
          }}
        />
      )}
      {sessionToasts}
    </div>
  );
}
