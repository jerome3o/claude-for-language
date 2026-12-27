/**
 * Study views for the practice exercise types: sentence making, writing
 * (typed and handwritten — separate skills, separate types), dictation, oral
 * expression (recorded) and two-voice conversations.
 *
 * Same contract as lesson-exercises.tsx: plain props, offline-first (TTS is
 * cache-first, Claude's sentence check degrades to self-assessment), and
 * `onNext(correct, answer)` reports what was answered so the lesson attempt
 * can show it to the tutor. Oral expression also hands back the recording.
 */

import { InstantWhileChecking } from './instantFeedback/InstantWhileChecking';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  answerForm,
  isHanziAnswerCorrect,
  sentenceUsesWord,
  CONVERSATION_LINE_GAP_MS,
  speakerGender,
  type ConversationLine,
  type ConversationQuestion,
  type ConversationSpeaker,
  type ExerciseAnswer,
  type HandwritingAnswer,
  type LessonSentence,
  type LessonWord,
  type SentenceFeedback,
  type StrokeWritingSummary,
  type WritingCue,
  type WritingInput,
} from '@shared/lesson';
import { writableCharacters, writtenFromMemory, type WritingExerciseResult } from '@shared/strokes';
import { HandwritingPad } from './handwriting/HandwritingPad';
import { WritingExercise } from './strokes/WritingExercise';
import { getStrokeData } from '../services/strokeData';
import { StrokesView } from './handwriting/StrokesView';
import { ListenPlayButton, type OnNext } from './lesson-exercises';
import { checkMadeSentence, FeedbackUnavailable } from '../api/lessonPractice';
import { SentenceCheckPanel } from './lessons/SentenceCheck';
import {
  sentenceInstantOk, sentenceInstantVerdict, sentenceMakingScreen, SENTENCE_INSTANT_DETAILS, SENTENCE_INSTANT_OK_LABEL, SENTENCE_SKIP_WAIT,
  type ClaudePills,
} from '@shared/instant-feedback';
import { useInstantFeedback } from './instantFeedback/InstantFeedbackLine';
import type { InstantRequest } from '../api/instantFeedback';
import { useLateVerdicts, type LateSentenceVerdict } from './lessons/LateVerdicts';
import { sentenceCheckView, SENTENCE_EXAMPLE_TOGGLE, SENTENCE_SELF_CHECK, SENTENCE_SELF_CHECK_HANDWRITTEN } from '@shared/lesson/sentenceCheck';
import { restoredHint, spokenCheckAnswer, spokenWordUse } from '@shared/cards/answer';
import { answerDiff, answerDiffSummary } from '@shared/cards/answer-diff';
import { AnswerDiff } from './study/AnswerDiff';
import { SpeakingAnswer } from './lessons/SpeakingAnswer';
import { useLessonClips } from '../hooks/useLessonClips';
import { playbackGeneration } from '../utils/audioPlayback';
import { shuffledIndexes } from '../utils/shuffle';
import { audioForConversation, onConversationAudioChange } from '../services/conversationAudio';
import { ConversationAudioSheet } from './lesson/ConversationAudioSheet';
import { track } from '../services/analytics';
import { VoiceTextInput, type DictatedAnswer } from './voice/VoiceTextInput';
import { TakeLockActions } from './voice/TakeLock';
import { lessonSpokenCheck, lessonAnswerCorrect, type LessonSpokenCheck } from '@shared/lesson/spoken-check';
import { FeedbackSentence, HiddenWhileRecalling, ResultBanner, SayItAgain, useRecall } from './lessons/LessonFeedback';
import { CardVerdict, useCardVerdict } from './lessons/CardVerdict';
import { CLAUDE_CHECKING_LINE, EXAMPLE_LABEL, lessonFeel } from '@shared/lesson/feedback';
import { studyFeel } from '../services/studyFeel';
import './lesson-exercises.css';

type Speak = (text: string) => void;

// ============ Small shared pieces ============

function WordChips({ words, speak, marks, heard }: { words: LessonWord[]; speak: Speak; marks?: boolean[]; heard?: (string | null)[] }) {
  return (
    <div className="word-chips">
      {words.map((w, i) => (
        <button
          key={i}
          type="button"
          className={`word-chip ${marks ? (marks[i] ? 'used' : 'missing') : ''}`}
          onClick={() => speak(w.hanzi)}
        >
          <span className="word-chip-hanzi" lang="zh-CN">{marks ? (marks[i] ? '✓ ' : '✗ ') : ''}{w.hanzi}</span>
          {w.pinyin && <span className="word-chip-pinyin">{w.pinyin}</span>}
          {w.english && <span className="word-chip-english">{w.english}</span>}
          {/* A spoken word found by sound (spokenWordUse): ✓, and what the recogniser wrote. */}
          {heard?.[i] && <span className="word-chip-heard" lang="zh-CN" data-testid="word-chip-heard">{restoredHint({ heard: heard[i]! })}</span>}
        </button>
      ))}
    </div>
  );
}

/** The model sentence on an answer screen: words to explore, ▶ to hear it again (FeedbackSentence). */
function Reference({ sentence, speak, label, exerciseType }: { sentence: LessonSentence; speak: Speak; label?: string; exerciseType: string }) {
  return <FeedbackSentence hanzi={sentence.hanzi} pinyin={sentence.pinyin} english={sentence.english} label={label} speak={speak} exerciseType={exerciseType} />;
}

function SelfAssess({ onAnswer, question }: { onAnswer: (correct: boolean) => void; question: string }) {
  return (
    <>
      <p className="result-explanation">{question}</p>
      <TakeLockActions>
        <button className="practice-btn" onClick={() => onAnswer(false)}>✗ Not quite</button>
        <button className="practice-btn primary" onClick={() => onAnswer(true)}>✓ Got it</button>
      </TakeLockActions>
    </>
  );
}

/** A typed answer checked against the expected text (or the alternative it is), by its characters. */
interface WrittenCheck {
  correct: boolean;
  text: string;
  /** The accepted form it is shown against (`answerForm`). */
  form: string;
  /** What differs, in one short line (the slim answer diff). */
  summary: string;
}

function writtenCheck(text: string, expected: string, alternatives: string[] = []): WrittenCheck {
  const form = answerForm(text, expected, alternatives);
  return { correct: isHanziAnswerCorrect(text, expected, alternatives), text, form, summary: answerDiffSummary(answerDiff(text, form, { written: true })) };
}

/**
 * The typed answer, marked against the expected text — the slim answer diff (components/study/AnswerDiff.tsx), judged
 * by the characters. The banner above says the verdict + what differs; the sentence itself follows (Reference).
 */
function CharDiffView({ check }: { check: WrittenCheck }) {
  if (!check.text.trim()) return <p className="char-diff-empty" data-testid="char-diff-empty">(nothing written)</p>;
  return (
    <div className="char-diff" data-testid="char-diff">
      <AnswerDiff said={check.text} expected={check.form} written showExpected={false} hideLine saidLabel="You wrote" whySurface="lesson_write" />
    </div>
  );
}

function hasStrokes(hw: HandwritingAnswer | null): boolean {
  return !!hw && ((hw.strokes?.strokes.length ?? 0) > 0 || !!hw.text);
}

/** What the learner wrote by hand next to the model characters. */
function HandwritingCompare({ hw, model, speak }: { hw: HandwritingAnswer | null; model: LessonSentence; speak: Speak }) {
  return (
    <div className="hw-compare">
      <div className="hw-compare-cell">
        {hw?.strokes ? <StrokesView strokes={hw.strokes} label="You wrote" /> : <div className="hw-view">(nothing written)</div>}
      </div>
      <div className="hw-compare-cell">
        <button type="button" className="hw-model" lang="zh-CN" onClick={() => speak(model.hanzi)}>{model.hanzi}</button>
        <div className="hw-model-caption">{model.pinyin ?? ''} 🔊</div>
      </div>
    </div>
  );
}

// ============ Sentence making ============

/**
 * Make your own sentence with the target words. Claude grades it (shared/lesson/sentenceCheck.ts: right · needs work ·
 * wrong, one headline, at most one reason); a needs work / wrong offers 🎤 Try again and ✨ Show a fixed version
 * (SentenceCheck.tsx) — practice only, the first grade is the one that counts. The example sentence stays folded
 * under "Example sentence ▸" while Claude grades (it is ANOTHER answer, not his); offline / handwritten it is shown at
 * once with the self-check.
 *
 * Instant ✓ first (docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first"; shared/instant-feedback/sentenceMaking.ts):
 * when Jev's read is clean on every question and says every target word is used correctly, "✓ Looks natural" + Continue
 * show at once while Claude checks underneath ("Checking the details…"). Claude's card replaces it when it lands first;
 * when he continues first, the check is handed to the lesson player (LateVerdicts.ts), which applies Claude's verdict
 * late — an overturn sends the exercise to the retry round.
 */
export function SentenceMakingExercise(props: {
  words: LessonWord[];
  task?: string;
  input?: WritingInput;
  example?: LessonSentence;
  speak: Speak;
  onNext: OnNext;
}) {
  const { words, task, input = 'type', example, speak, onNext } = props;
  const [text, setText] = useState('');
  const [source, setSource] = useState<DictatedAnswer['source'] | null>(null);
  const [hw, setHw] = useState<HandwritingAnswer | null>(null);
  const [phase, setPhase] = useState<'answer' | 'result'>('answer');
  // Claude's check runs behind the result (no loading state): 'checking' → the feedback, or 'unavailable'.
  const [claude, setClaude] = useState<'none' | 'checking' | 'done' | 'unavailable'>('none');
  const [feedback, setFeedback] = useState<SentenceFeedback | null>(null);
  /** What Claude's check said about the instant pills (kept on its result, docs/INSTANT_FEEDBACK.md). */
  const [claudePills, setClaudePills] = useState<ClaudePills | null>(null);
  const [exampleOpen, setExampleOpen] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true; // (StrictMode re-runs effects: set it again after the dev-only cleanup)
    return () => { live.current = false; };
  }, []);
  // The running check, handed to the player when he continues on the instant ✓ (its verdict is applied late).
  const lateSink = useLateVerdicts();
  const pending = useRef<{ promise: Promise<LateSentenceVerdict | null>; started: number } | null>(null);
  const instantShown = useRef(false);
  // On a card of the 📚 homework stack the card owns the verdict's feel (CardVerdict.tsx).
  const card = useCardVerdict();

  const typed = input === 'type';
  const hanzi = words.map(w => w.hanzi);
  const inputMode = source ?? 'typed';
  // Jev's read of the sentence while Claude checks (the same request as the chips — one fetch, memoised).
  const instantRequest: InstantRequest | null = typed && phase === 'result' && claude === 'checking' && text.trim()
    ? { surface: 'sentence_making', answer: text.trim(), input: inputMode, words: hanzi, ...(task ? { task } : {}) }
    : null;
  const instant = useInstantFeedback(instantRequest);
  const instantOk = instant.status === 'done' && sentenceInstantOk(instant.response.result, hanzi.length);
  const screen = sentenceMakingScreen(claude, instantOk);
  useEffect(() => {
    if (screen !== 'instant_ok' || instantShown.current) return;
    instantShown.current = true;
    if (card) card('right');
    else studyFeel(lessonFeel('checked_right').feel);
    track('lesson.sentence_instant_shown', { input: inputMode, ms: pending.current ? Date.now() - pending.current.started : 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);
  const canCheck = typed ? text.trim().length > 0 : hasStrokes(hw);
  // The word chips: as written — or, SPOKEN, by sound (住的里 for 住得 + 离: ✓ with "heard as 住的"; spokenWordUse).
  const spokenAnswer = source === 'spoken' || source === 'edited';
  const wordUses = typed && phase === 'result'
    ? words.map(w => (sentenceUsesWord(text, w.hanzi) || !spokenAnswer ? { used: sentenceUsesWord(text, w.hanzi), heard: null } : spokenWordUse(text, w.hanzi)))
    : undefined;
  const marks = wordUses?.map(u => u.used);
  // Online, while Claude checks, the self-check waits behind "Don't wait" (Claude's verdict is seconds away; the
  // instant ✓ / the chips are what to look at). Offline, handwritten or a failed check: the self-check as before.
  const [selfCheck, setSelfCheck] = useState(false);

  function check(given?: DictatedAnswer) {
    setPhase('result');
    // A pause is never grammar: a spoken sentence is shown and checked without the recogniser's punctuation.
    const sentence = given ? spokenCheckAnswer(given.text, given.source) : text;
    if (given) {
      setText(sentence);
      setSource(given.source);
    }
    // Handwritten / offline: the example at once, to compare with (the self-check).
    if (!typed || !navigator.onLine) {
      setExampleOpen(true);
      if (example) speak(example.hanzi);
    }
    if (!typed) return;
    setClaude('checking');
    const started = Date.now();
    // `input` always goes with it (spoken / edited / typed): the server reads a spoken sentence as one utterance.
    const mode = given?.source ?? source ?? 'typed';
    const checked = checkMadeSentence(hanzi, task, sentence, mode);
    pending.current = {
      started,
      promise: checked.then((r) => ({ right: sentenceCheckView(r.feedback, hanzi).right, feedback: r.feedback }), () => null),
    };
    checked.then(
      (r) => {
        if (!live.current) return;
        setFeedback(r.feedback);
        setClaudePills(r.claude);
        setClaude('done');
        const v = sentenceCheckView(r.feedback, hanzi);
        track('lesson.sentence_verdict', { verdict: v.grade, downgraded: v.downgraded, upgraded: v.upgraded, vetoed: (r.claude?.pills.vetoed.length ?? 0) > 0, ms: Date.now() - started, cached: r.cached, input: mode });
        // Claude's card replaces the instant ✓ he was still looking at: did it agree?
        if (instantShown.current) track('lesson.sentence_instant_verdict', { claude: sentenceInstantVerdict(v.right), when: 'on_screen', ms: Date.now() - started, input: mode });
      },
      (e) => {
        if (!live.current) return;
        setClaude('unavailable');
        setExampleOpen(true);
        track('lesson.sentence_verdict', { verdict: e instanceof FeedbackUnavailable && e.offline ? 'offline' : 'error', downgraded: false, ms: Date.now() - started, cached: false, input: mode });
        if (instantShown.current) track('lesson.sentence_instant_verdict', { claude: 'unchecked', when: 'on_screen', ms: Date.now() - started, input: mode });
      },
    );
  }

  /** Continue on the instant ✓: right for now; the player gets the running check and applies Claude's verdict late. */
  function continueOnInstant() {
    const p = pending.current;
    if (p && lateSink) lateSink.handOff({ promise: p.promise, started: p.started, input: inputMode });
    onNext(true, { ...answer(), self_assessed: false, instant: p && lateSink ? 'pending' : 'unchecked' });
  }

  const answer = (): ExerciseAnswer => ({
    text: typed ? text.trim() : hw?.text,
    input: typed ? source ?? undefined : undefined,
    handwriting: typed ? undefined : hw ?? undefined,
    feedback: feedback ?? undefined,
    self_assessed: !feedback,
  });
  // Only "right" counts as right first time (needs work comes back in the retry round, like the answer check's "almost").
  const claudeRight = feedback ? sentenceCheckView(feedback, hanzi).right : null;

  return (
    <div className="exercise">
      <div className="phase-label">Make a sentence {typed ? '⌨️' : '✍️'}</div>
      <div className="translate-prompt">{task || 'Write your own sentence using these words.'}</div>
      <WordChips words={words} speak={speak} marks={marks} heard={wordUses?.map(u => u.heard)} />

      {phase !== 'result' ? (
        typed ? (
          <VoiceTextInput
            surface="lesson_sentence_making"
            value={text}
            onChange={setText}
            onSubmit={a => check(a)}
            submitLabel="Check"
            placeholder="Type your sentence in Chinese…"
            listeningPlaceholder="Listening… say your sentence"
            multiline
            testId="lesson-voice"
          />
        ) : (
          <>
            <HandwritingPad onChange={setHw} />
            <TakeLockActions>
              <button className="practice-btn primary" onClick={() => check()} disabled={!canCheck}>Done</button>
            </TakeLockActions>
          </>
        )
      ) : (
        <>
          <CardVerdict signal="shown" />
          {typed ? (
            <div className="speak-transcript" data-testid="lesson-your-answer">
              <div className="speak-transcript-label">{source === 'spoken' || source === 'edited' ? '🎤 Your sentence' : 'Your sentence'}</div>
              <div className="speak-transcript-text" lang="zh-CN">{text.trim()}</div>
            </div>
          ) : hw?.strokes && <StrokesView strokes={hw.strokes} label="Your sentence" />}

          {example && (exampleOpen ? (
            <>
              <Reference sentence={example} speak={speak} label={EXAMPLE_LABEL} exerciseType="sentence_making" />
              <SayItAgain hanzi={example.hanzi} exerciseType="sentence_making" kind="example" />
            </>
          ) : (
            <button type="button" className="sentence-example-toggle" onClick={() => setExampleOpen(true)} data-testid="sentence-example-toggle">
              {SENTENCE_EXAMPLE_TOGGLE} ▸
            </button>
          ))}

          {feedback ? (
            <>
              <SentenceCheckPanel
                feedback={feedback}
                claude={claudePills}
                sentence={text.trim()}
                input={source ?? 'typed'}
                words={hanzi}
                task={task}
                speak={speak}
                onExample={() => setExampleOpen(true)}
              />
              <TakeLockActions>
                <button className="practice-btn primary" onClick={() => onNext(claudeRight === true, answer())} data-testid="lesson-continue">Continue</button>
              </TakeLockActions>
            </>
          ) : screen === 'instant_ok' ? (
            <>
              {/* Jev's instant ✓ (clean on every question, every target word used right): Continue now, Claude underneath. */}
              <div className="sentence-instant-ok" role="status" aria-live="polite" data-testid="sentence-instant-ok">
                <p className="sentence-instant-ok-head">
                  <span className="sentence-verdict-icon" aria-hidden="true">✓</span> {SENTENCE_INSTANT_OK_LABEL}
                </p>
                <p className="sentence-instant-details" data-testid="sentence-instant-details">
                  <span className="answer-check-dot" aria-hidden="true" /> {SENTENCE_INSTANT_DETAILS}
                </p>
              </div>
              <TakeLockActions>
                <button className="practice-btn primary" onClick={continueOnInstant} data-testid="lesson-continue">Continue</button>
              </TakeLockActions>
            </>
          ) : claude === 'checking' && !selfCheck && navigator.onLine !== false ? (
            <button type="button" className="sentence-skip-wait" onClick={() => setSelfCheck(true)} data-testid="lesson-skip-wait">
              {SENTENCE_SKIP_WAIT}
            </button>
          ) : (
            <>
              <p className="result-explanation">{typed ? SENTENCE_SELF_CHECK : SENTENCE_SELF_CHECK_HANDWRITTEN}</p>
              <TakeLockActions>
                <button className="practice-btn" onClick={() => onNext(false, answer())} data-testid="lesson-missed-it">✗ Not quite</button>
                <button className="practice-btn primary" onClick={() => onNext(true, answer())} data-testid="lesson-got-it">✓ Got it</button>
              </TakeLockActions>
            </>
          )}

          {((claude === 'checking' && screen !== 'instant_ok') || claude === 'unavailable') && (
            <div className="lesson-claude-slot" data-testid="lesson-claude-slot">
              {claude === 'checking' && (
                <div className="answer-check checking" role="status" aria-live="polite" data-testid="answer-check-checking">
                  <span className="answer-check-dot" aria-hidden="true" /> {CLAUDE_CHECKING_LINE}
                </div>
              )}
              <InstantWhileChecking request={instantRequest} checking={claude === 'checking'} />
              {claude === 'unavailable' && <p className="result-explanation">Claude can’t check it right now — compare with the example.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ============ Writing: cues ============

function WritingCues({ answer, cues, prompt, speak }: { answer: LessonSentence; cues: WritingCue[]; prompt?: string; speak: Speak }) {
  return (
    <>
      {prompt && <div className="contrast-context">{prompt}</div>}
      {cues.includes('english') && answer.english && <div className="translate-prompt">{answer.english}</div>}
      {cues.includes('pinyin') && answer.pinyin && <div className="cue-pinyin">{answer.pinyin}</div>}
      {cues.includes('audio') && <ListenPlayButton text={answer.hanzi} speak={speak} />}
    </>
  );
}

// ============ Writing — typed ============

export function WriteTypedExercise(props: {
  answer: LessonSentence;
  prompt?: string;
  cues?: WritingCue[];
  alternatives?: string[];
  speak: Speak;
  onNext: OnNext;
}) {
  const { answer, prompt, cues = ['english', 'pinyin'], alternatives, speak, onNext } = props;
  const [text, setText] = useState('');
  const [source, setSource] = useState<DictatedAnswer['source'] | null>(null);
  const [diff, setDiff] = useState<WrittenCheck | null>(null);
  const [spoken, setSpoken] = useState<LessonSpokenCheck | null>(null);
  const recall = useRecall();

  // A spoken answer the recogniser wrote (unchanged): right by sound, or said inside a sentence (#584).
  function check(given: DictatedAnswer) {
    setText(given.text);
    setSource(given.source);
    setDiff(writtenCheck(given.text, answer.hanzi, alternatives));
    setSpoken(lessonSpokenCheck(given.text, answer.hanzi, alternatives, given.source));
    speak(answer.hanzi);
  }
  const correct = diff ? lessonAnswerCorrect(diff.correct, spoken ?? lessonSpokenCheck('', '')) : false;

  return (
    <div className="exercise">
      <div className="phase-label">Say it or type it in characters</div>
      <WritingCues answer={answer} cues={cues} prompt={prompt} speak={speak} />
      {!diff ? (
        <VoiceTextInput
          surface="lesson_write_typed"
          value={text}
          onChange={setText}
          onSubmit={check}
          submitLabel="Check"
          placeholder="汉字…"
          testId="lesson-voice"
        />
      ) : (
        <>
          <HiddenWhileRecalling recall={recall}>
          <ResultBanner ok={correct}>
            {diff.correct ? '✓ Correct' : correct ? '✓ Correct (spoken)' : `✗ Not quite — ${diff.summary}`}
          </ResultBanner>
          {spoken?.note && <p className="result-explanation" data-testid="lesson-spoken-note">{spoken.note}</p>}
          {!(correct && !diff.correct) && <CharDiffView check={diff} />}
          <Reference sentence={answer} speak={speak} exerciseType="write_typed" />
          </HiddenWhileRecalling>
          <SayItAgain hanzi={answer.hanzi} exerciseType="write_typed" recall={recall} />
          <TakeLockActions>
            <button className="practice-btn primary" onClick={() => onNext(correct, { text: text.trim(), input: source ?? undefined })}>Continue</button>
          </TakeLockActions>
        </>
      )}
    </div>
  );
}

// ============ Handwriting with stroke-order checking ============

/** A finished stroke-order run, reduced to what the attempt keeps. */
function summarizeWriting(r: WritingExerciseResult): StrokeWritingSummary {
  return {
    text: r.text,
    mode: r.mode,
    grade: r.grade,
    skipped: r.skipped,
    characters: r.characters.map(c => ({
      character: c.character,
      grade: c.grade,
      mistakes: c.mistakes,
      hints: c.hints,
      revealed: c.revealed,
      ms: c.ms,
      accuracy: c.accuracy,
      strokes: c.strokes.map(s => ({ misses: s.misses, mistakes: s.mistakes, hinted: s.hinted, revealed: s.revealed, drawn: s.drawn })),
    })),
  };
}

/** Right only when written from memory; a Trace run (or switching to Trace) counts as needing help. */
function strokeRunCorrect(r: WritingExerciseResult): boolean {
  return writtenFromMemory(r);
}

function strokeAnswer(r: WritingExerciseResult): HandwritingAnswer {
  const mistakes = r.characters.reduce((n, c) => n + c.mistakes, 0);
  return { engine: 'strokes', text: r.text, checked: strokeRunCorrect(r), mistakes, writing: summarizeWriting(r) };
}

/**
 * Which pad a known text gets: the stroke-order writing pad when every
 * character's stroke data is on the device (or fetchable), else the free
 * sketch pad with self-assessment — so a handwriting exercise still works on
 * the train before its stroke data has been downloaded.
 */
function useStrokePadAvailable(text: string): 'checking' | 'strokes' | 'sketch' {
  const [state, setState] = useState<'checking' | 'strokes' | 'sketch'>('checking');
  useEffect(() => {
    let cancelled = false;
    const chars = Array.from(new Set(writableCharacters(text)));
    if (chars.length === 0) {
      setState('sketch');
      return;
    }
    void Promise.all(chars.map(c => getStrokeData(c))).then(results => {
      if (cancelled) return;
      const usable = results.every(r => r.status !== 'offline') && results.some(r => r.status === 'ok');
      setState(usable ? 'strokes' : 'sketch');
    });
    return () => { cancelled = true; };
  }, [text]);
  return state;
}

// ============ Writing — handwriting ============

export function WriteHandwritingExercise(props: {
  answer: LessonSentence;
  prompt?: string;
  cues?: WritingCue[];
  speak: Speak;
  onNext: OnNext;
}) {
  const { answer, prompt, cues = ['english', 'pinyin'], speak, onNext } = props;
  const pad = useStrokePadAvailable(answer.hanzi);
  const [hw, setHw] = useState<HandwritingAnswer | null>(null);
  const [checked, setChecked] = useState(false);
  const result = useRef<WritingExerciseResult | null>(null);
  const [written, setWritten] = useState(false);
  const card = useCardVerdict();

  if (pad === 'strokes') {
    return (
      <div className="exercise">
        <div className="phase-label">Write it by hand ✍️</div>
        {prompt && <div className="contrast-context">{prompt}</div>}
        {cues.includes('audio') && <ListenPlayButton text={answer.hanzi} speak={speak} />}
        <WritingExercise
          text={answer.hanzi}
          pinyin={cues.includes('pinyin') ? answer.pinyin : null}
          english={cues.includes('english') ? answer.english : null}
          initialMode="recall"
          hideCharacters
          onComplete={r => { result.current = r; setWritten(true); speak(answer.hanzi); if (card) card(strokeRunCorrect(r) ? 'right' : 'close'); else if (strokeRunCorrect(r)) studyFeel(lessonFeel('checked_right').feel); }}
          onDone={() => {
            const r = result.current;
            if (r) onNext(strokeRunCorrect(r), { handwriting: strokeAnswer(r) });
          }}
          doneLabel="Continue"
        />
        {written && <SayItAgain hanzi={answer.hanzi} exerciseType="write_handwriting" />}
      </div>
    );
  }

  return (
    <div className="exercise">
      <div className="phase-label">Write it by hand ✍️</div>
      <WritingCues answer={answer} cues={cues} prompt={prompt} speak={speak} />
      {pad === 'checking' ? null : !checked ? (
        <>
          <HandwritingPad target={answer.hanzi} onChange={setHw} />
          <TakeLockActions>
            <button className="practice-btn primary" onClick={() => { setChecked(true); speak(answer.hanzi); }} disabled={!hasStrokes(hw)}>
              Check
            </button>
          </TakeLockActions>
        </>
      ) : (
        <>
          <HandwritingCompare hw={hw} model={answer} speak={speak} />
          {answer.english && <div className="contrast-english" style={{ textAlign: 'center' }}>{answer.english}</div>}
          <SayItAgain hanzi={answer.hanzi} exerciseType="write_handwriting" />
          <SelfAssess
            question="Did you write every character correctly — right components, nothing missing?"
            onAnswer={correct => onNext(correct, { handwriting: hw ?? undefined, self_assessed: true })}
          />
        </>
      )}
    </div>
  );
}

// ============ Dictation ============

export function DictationExercise(props: {
  audio: LessonSentence;
  input?: WritingInput;
  alternatives?: string[];
  note?: string;
  speak: Speak;
  onNext: OnNext;
}) {
  const { audio, input = 'type', alternatives, note, speak, onNext } = props;
  const typed = input === 'type';
  const pad = useStrokePadAvailable(typed ? '' : audio.hanzi);
  const [text, setText] = useState('');
  const [hw, setHw] = useState<HandwritingAnswer | null>(null);
  const [diff, setDiff] = useState<WrittenCheck | null>(null);
  const [source, setSource] = useState<DictatedAnswer['source'] | null>(null);
  const [spoken, setSpoken] = useState<LessonSpokenCheck | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [strokeRun, setStrokeRun] = useState<WritingExerciseResult | null>(null);
  const plays = useRef(0);
  const strokes = !typed && pad === 'strokes';

  function check(given?: DictatedAnswer) {
    if (typed && given) {
      setText(given.text);
      setSource(given.source);
      setDiff(writtenCheck(given.text, audio.hanzi, alternatives));
      // Said back and unchanged: the recogniser chose the characters — right by sound (#584).
      setSpoken(lessonSpokenCheck(given.text, audio.hanzi, alternatives, given.source));
    }
    setRevealed(true);
  }

  const base = (): ExerciseAnswer => ({
    plays: plays.current,
    ...(typed ? { text: text.trim(), input: source ?? undefined } : { handwriting: strokeRun ? strokeAnswer(strokeRun) : hw ?? undefined }),
  });
  const typedCorrect = diff ? lessonAnswerCorrect(diff.correct, spoken ?? lessonSpokenCheck('', '')) : null;
  const verdict: boolean | null = typed ? typedCorrect : strokeRun ? strokeRunCorrect(strokeRun) : null;

  return (
    <div className="exercise">
      <div className="phase-label">Dictation {typed ? '⌨️' : '✍️'}</div>
      <p className="describe-task">Write down exactly what you hear.</p>
      <ListenPlayButton text={audio.hanzi} speak={speak} onPlay={() => { plays.current++; }} />
      {!revealed ? (
        typed ? (
          <VoiceTextInput
            surface="lesson_dictation"
            value={text}
            onChange={setText}
            onSubmit={check}
            submitLabel="Check"
            placeholder="汉字…"
            listeningPlaceholder="Listening… say what you heard"
            testId="lesson-voice"
          />
        ) : strokes ? (
          <WritingExercise
            text={audio.hanzi}
            initialMode="recall"
            allowModeSwitch={false}
            hideCharacters
            onComplete={r => setStrokeRun(r)}
            onDone={() => setRevealed(true)}
            doneLabel="Show the sentence"
          />
        ) : pad === 'checking' ? null : (
          <>
            <HandwritingPad target={audio.hanzi} onChange={setHw} />
            <TakeLockActions>
              <button className="practice-btn primary" onClick={() => check()} disabled={!hasStrokes(hw)}>Check</button>
            </TakeLockActions>
          </>
        )
      ) : (
        <>
          {diff && (
            <>
              <ResultBanner ok={!!typedCorrect}>
                {diff.correct ? '✓ Every character right' : typedCorrect ? '✓ Right (spoken)' : `✗ ${diff.summary}`}
              </ResultBanner>
              {spoken?.note && <p className="result-explanation" data-testid="lesson-spoken-note">{spoken.note}</p>}
              {!(typedCorrect && !diff.correct) && <CharDiffView check={diff} />}
            </>
          )}
          {strokeRun && (
            <ResultBanner ok={strokeRunCorrect(strokeRun)} partial>
              {strokeRunCorrect(strokeRun) ? '✓ Written from memory' : '✗ Needed help with some strokes'}
            </ResultBanner>
          )}
          {!typed && !strokeRun && <HandwritingCompare hw={hw} model={audio} speak={speak} />}
          <Reference sentence={audio} speak={speak} exerciseType="dictation" />
          <SayItAgain hanzi={audio.hanzi} exerciseType="dictation" />
          {note && <p className="result-explanation">{note}</p>}
          {verdict !== null ? (
            <TakeLockActions>
              <button className="practice-btn primary" onClick={() => onNext(verdict, base())}>Continue</button>
            </TakeLockActions>
          ) : (
            <SelfAssess
              question="Did you write down every character you heard?"
              onAnswer={correct => onNext(correct, { ...base(), self_assessed: true })}
            />
          )}
        </>
      )}
    </div>
  );
}

// ============ Oral expression (recorded) ============

export function OralExpressionExercise(props: {
  prompt: string;
  questionAudio?: LessonSentence;
  hints?: LessonWord[];
  example?: LessonSentence;
  targetSeconds?: number;
  /** Media key for the attempt; without one (preview / trial) nothing is kept. */
  mediaKey?: string;
  /** The lesson's title / grammar point (Claude's check stays on topic). */
  focus?: string;
  speak: Speak;
  onNext: (correct: boolean, answer: ExerciseAnswer, recording?: Blob) => void;
}) {
  const { prompt, questionAudio, hints, example, targetSeconds = 30, mediaKey, focus, speak, onNext } = props;

  useEffect(() => {
    if (questionAudio) speak(questionAudio.hanzi);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="exercise">
      <div className="phase-label">Speak — recorded 🎙</div>
      <div className="translate-prompt">{prompt}</div>
      {questionAudio && (
        <button type="button" className="question-audio" onClick={() => speak(questionAudio.hanzi)}>
          🔊 <span lang="zh-CN">{questionAudio.hanzi}</span>
        </button>
      )}
      {hints && hints.length > 0 && (
        <>
          <div className="hint-label">Useful words</div>
          <WordChips words={hints} speak={speak} />
        </>
      )}
      {/* Recorded, transcribed and checked by Claude (docs/STUDY_SESSION.md "Claude checks your speaking"). */}
      <SpeakingAnswer
        exerciseType="oral_expression"
        prompt={prompt}
        hints={hints?.map(h => h.hanzi).filter(Boolean)}
        question={questionAudio?.hanzi}
        example={example}
        targetSeconds={targetSeconds}
        mediaKey={mediaKey}
        focus={focus}
        speak={speak}
        onNext={onNext}
      />
    </div>
  );
}

// ============ Conversation (two voices) ============

interface QuestionState {
  choice?: number;
  text?: string;
  revealed?: boolean;
  correct: boolean | null;
}

const SPEAKER_ICONS: Record<string, string> = { female: '👩', male: '👨' };

export function ConversationExercise(props: {
  situation: string;
  speakers: ConversationSpeaker[];
  lines: ConversationLine[];
  questions: ConversationQuestion[];
  onNext: OnNext;
}) {
  const { situation, speakers, lines, questions, onNext } = props;
  // Voices / speed / delivery from this account's ⚙︎ Audio choices; re-read when they change.
  const [audioRev, setAudioRev] = useState(0);
  useEffect(() => {
    const off = onConversationAudioChange(() => setAudioRev(r => r + 1));
    return () => { off(); };
  }, []);
  const audio = useMemo(
    () => audioForConversation({ situation, speakers, lines }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [situation, speakers, lines, audioRev],
  );
  const { playLine: playConversationLine, stop } = useLessonClips();
  const [audioMenu, setAudioMenu] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const regenerateNext = useRef(false);
  const audioRef = useRef(audio);
  audioRef.current = audio;
  const playClip = (text: string, voice: string) => {
    const a = audioRef.current;
    const regenerate = regenerateNext.current;
    return playConversationLine({ text, voice, speed: a.speed, delivery: a.delivery }, { regenerate });
  };
  const [playing, setPlaying] = useState(false);
  const [currentLine, setCurrentLine] = useState<number | null>(null);
  const [listened, setListened] = useState(false);
  const [audioUnavailable, setAudioUnavailable] = useState(false);
  const [transcriptPeek, setTranscriptPeek] = useState(false);
  const [answers, setAnswers] = useState<QuestionState[]>(() => questions.map(() => ({ correct: null })));
  const [showTranscript, setShowTranscript] = useState(false);
  const [optionOrders] = useState(() => questions.map(q => shuffledIndexes(q.options?.length ?? 0)));
  const runRef = useRef(0);
  const plays = useRef(0);

  const speakerIcon = (i: number) => SPEAKER_ICONS[speakerGender(speakers, i)] ?? '🧑';

  async function playAll() {
    const run = ++runRef.current;
    // stopAllPlayback (moving on, a microphone opening) ends the whole conversation, gaps included.
    const generation = playbackGeneration();
    const interrupted = () => playbackGeneration() !== generation;
    setPlaying(true);
    plays.current++;
    let failures = 0;
    for (let i = 0; i < lines.length; i++) {
      if (runRef.current !== run) return;
      if (interrupted()) return stopPlaying();
      setCurrentLine(i);
      const ok = await playClip(lines[i].hanzi, audioRef.current.voices[lines[i].speaker]);
      if (runRef.current !== run) return;
      if (interrupted()) return stopPlaying();
      if (!ok) failures++;
      // A natural turn-taking beat before the next speaker, no more.
      if (i < lines.length - 1) await new Promise(r => setTimeout(r, CONVERSATION_LINE_GAP_MS));
    }
    if (interrupted() && runRef.current === run) return stopPlaying();
    if (runRef.current !== run) return;
    setPlaying(false);
    setCurrentLine(null);
    setListened(true);
    if (failures === lines.length) setAudioUnavailable(true);
  }

  function stopPlaying() {
    runRef.current++;
    stop();
    setPlaying(false);
    setCurrentLine(null);
    setListened(true);
  }

  // Start listening straight away, like every listening exercise.
  useEffect(() => {
    void playAll();
    return () => { runRef.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function playLine(i: number) {
    runRef.current++;
    setPlaying(false);
    setCurrentLine(i);
    void playClip(lines[i].hanzi, audioRef.current.voices[lines[i].speaker]).then(() => setCurrentLine(c => (c === i ? null : c)));
  }

  /** Make every line again (server + device), then play the conversation with the new audio. */
  async function regenerateAudio() {
    if (regenerating || !navigator.onLine) return;
    track('lesson.conversation_audio_regenerate', { lines: lines.length, provider: audio.provider });
    setRegenerating(true);
    stopPlaying();
    regenerateNext.current = true;
    try {
      await playAll();
    } finally {
      regenerateNext.current = false;
      setRegenerating(false);
    }
  }

  function setAnswer(i: number, patch: Partial<QuestionState>) {
    setAnswers(prev => prev.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  }

  const allAnswered = answers.every(a => a.correct !== null);
  const score = answers.filter(a => a.correct).length;
  const questionsOpen = listened || audioUnavailable;

  const report = (): ExerciseAnswer => ({
    plays: plays.current,
    hint_used: transcriptPeek || undefined,
    questions: answers.map(a => ({ choice: a.choice, text: a.text?.trim() || undefined, correct: a.correct })),
  });

  return (
    <div className="exercise convo">
      <div className="convo-head">
        <div className="phase-label">Conversation 💬</div>
        <button
          type="button"
          className="convo-audio-btn"
          onClick={() => setAudioMenu(true)}
          aria-label="Audio settings: speed, voices, regenerate"
          title="Audio: speed, voices, regenerate"
          data-testid="convo-audio-menu"
        >
          ⚙︎
        </button>
      </div>
      {audioMenu && (
        <ConversationAudioSheet
          speakers={speakers}
          audio={audio}
          regenerating={regenerating}
          onRegenerate={() => { setAudioMenu(false); void regenerateAudio(); }}
          onClose={() => setAudioMenu(false)}
        />
      )}
      <div className="convo-situation">{situation}</div>
      <div className="convo-speakers">
        {speakers.map((s, i) => (
          <span key={i} className={`convo-speaker s${i}`}>{speakerIcon(i)} {s.name}</span>
        ))}
      </div>

      <div className="convo-bubbles" aria-label="Conversation lines">
        {lines.map((line, i) => (
          <button
            key={i}
            type="button"
            className={`convo-bubble s${Math.min(line.speaker, 2)} ${currentLine === i ? 'active' : ''} ${showTranscript || transcriptPeek ? 'open' : ''}`}
            onClick={() => (questionsOpen ? playLine(i) : undefined)}
            aria-label={`Line ${i + 1}, ${speakers[line.speaker]?.name ?? ''}`}
          >
            <span className="convo-bubble-icon">{speakerIcon(line.speaker)}</span>
            {showTranscript || transcriptPeek ? (
              <span className="convo-bubble-text">
                <span className="convo-hanzi" lang="zh-CN">{line.hanzi}</span>
                {showTranscript && line.pinyin && <span className="convo-pinyin">{line.pinyin}</span>}
                {showTranscript && line.english && <span className="convo-english">{line.english}</span>}
              </span>
            ) : (
              <span className="convo-wave" aria-hidden="true">{currentLine === i ? '▮▯▮▮▯▮' : '···'}</span>
            )}
          </button>
        ))}
      </div>

      <TakeLockActions role="secondary">
        {playing ? (
          <button className="practice-btn" onClick={stopPlaying}>■ Stop</button>
        ) : (
          <button className="practice-btn" onClick={() => void playAll()}>{listened ? '↻ Play again' : '▶ Play conversation'}</button>
        )}
      </TakeLockActions>

      {audioUnavailable && !transcriptPeek && (
        <div className="convo-offline">
          <p className="result-explanation">The audio isn’t on this device yet (it downloads on the next sync online).</p>
          <button className="practice-btn" onClick={() => setTranscriptPeek(true)}>Read it instead</button>
        </div>
      )}

      {questionsOpen && (
        <div className="convo-questions">
          {questions.map((q, qi) => {
            const a = answers[qi];
            return (
              <div key={qi} className="convo-question">
                <div className="convo-question-text">{qi + 1}. {q.question}</div>
                {q.options ? (
                  <div className="convo-options">
                    {optionOrders[qi].map(oi => {
                      const answered = a.correct !== null;
                      const cls = !answered ? '' : oi === q.correct ? 'correct' : oi === a.choice ? 'wrong' : '';
                      return (
                        <button
                          key={oi}
                          type="button"
                          className={`contrast-option ${cls}`}
                          disabled={answered}
                          onClick={() => setAnswer(qi, { choice: oi, correct: oi === q.correct })}
                        >
                          {q.options![oi]}
                        </button>
                      );
                    })}
                  </div>
                ) : !a.revealed ? (
                  <>
                    <VoiceTextInput
                      surface="lesson_conversation"
                      value={a.text ?? ''}
                      onChange={t => setAnswer(qi, { text: t })}
                      onSubmit={d => setAnswer(qi, { text: d.text, revealed: true })}
                      submitLabel="Check"
                      placeholder="Your answer (English or Chinese)…"
                      listeningPlaceholder="Listening… English or Chinese"
                      multiline
                      testId={`lesson-voice-q${qi}`}
                    />
                    <TakeLockActions role="secondary">
                      <button className="practice-btn" onClick={() => setAnswer(qi, { revealed: true })}>Show answer</button>
                    </TakeLockActions>
                  </>
                ) : (
                  <>
                    {a.text?.trim() && <div className="convo-your-answer">You: {a.text.trim()}</div>}
                    <div className="convo-model-answer">{q.answer}</div>
                    {a.correct === null && (
                      <TakeLockActions role="secondary">
                        <button className="practice-btn" onClick={() => setAnswer(qi, { correct: false })}>✗ Missed it</button>
                        <button className="practice-btn primary" onClick={() => setAnswer(qi, { correct: true })}>✓ Got it</button>
                      </TakeLockActions>
                    )}
                  </>
                )}
                {a.correct !== null && q.explanation && <p className="result-explanation">{q.explanation}</p>}
              </div>
            );
          })}
        </div>
      )}

      {allAnswered && (
        <>
          <ResultBanner ok={score === questions.length} partial={score > 0}>
            {score}/{questions.length} questions right
          </ResultBanner>
          <TakeLockActions>
            {!showTranscript && (
              <button className="practice-btn" onClick={() => setShowTranscript(true)}>Show transcript</button>
            )}
            <button className="practice-btn primary" onClick={() => { stopPlaying(); onNext(score === questions.length, report()); }}>
              Continue
            </button>
          </TakeLockActions>
        </>
      )}
    </div>
  );
}
