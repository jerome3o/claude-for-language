/**
 * Hard mode's "Sentences by ear" (docs/STUDY_SESSION.md "Sentences by ear"; rules in
 * shared/study/sentenceRound.ts; Lab `ListenExerciseCard` in ui/study/SentenceRoundUi.kt): a listen
 * exercise of the Sentence round. Nothing plays by itself (Jerome: "I should click the card to make it
 * play"): a big ▶ Tap to listen — no text on screen — then ▶ Play again and 0.75×; he gives the meaning in English in the voice-first box
 * (🎤 Say it, ✏️ Type). Online with the sentence's English, Claude's lesson answer check judges the meaning
 * (`listenCheckInput`, cached; his English = the sentence's English → right at once with no call);
 * offline, with no English, or when no check can be had, he checks himself (✓ Got it / ✗ Missed it).
 * The reveal — Chinese, pinyin, English, ▶ — shows at once; the verdict lands in a slim row under it
 * whose height is reserved, so nothing above it moves.
 *
 * A clip that won't play (gone, not on the device offline) hands the exercise back as a read one
 * (`onUnavailable` → `exerciseAsRead`).
 */
import { RightMoment } from './RightMoment';
import { useEffect, useRef, useState } from 'react';
import {
  LISTEN_EX_CHECKING,
  LISTEN_EX_GOT_IT,
  LISTEN_EX_LISTENING,
  LISTEN_EX_MISSED_IT,
  LISTEN_EX_PLACEHOLDER,
  LISTEN_EX_PLAY,
  LISTEN_EX_SELF_QUESTION,
  LISTEN_EX_SHOW_ANSWER,
  LISTEN_EX_SLOW,
  LISTEN_EX_SUBMIT,
  LISTEN_EX_TAP_TO_LISTEN,
  LISTEN_EX_YOU_SAID,
  LISTEN_SLOW_RATE,
  SENTENCE_ROUND_PROMPT,
  SENTENCE_ROUND_RESULT,
  SENTENCE_ROUND_TRANSLATION_OFFLINE,
  listenCheckBy,
  listenCheckInput,
  listenRepeatCheck,
  listenSelfResult,
  listenVerdictResult,
  roundRetryOffered,
  roundTakeAfterReveal,
  SENTENCE_ROUND_TRY_AGAIN,
  type RoundExercise,
} from '@shared/study/sentenceRound';
import { exactAnswerCheck, type AnswerCheck } from '@shared/lesson/answerCheck';
import { SENTENCE_HIDE_TITLE } from '@shared/study/sentenceHistory';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import { resolveNoteAudioSource } from '../../hooks/useAudio';
import { createAudioPlayer } from '../../utils/audioPlayback';
import { listeningRateFor } from '../../services/listeningSpeed';
import { getCachedAudio } from '../../services/audioCache';
import { checkLessonAnswer } from '../../services/answerCheck';
import { track } from '../../services/analytics';
import { API_BASE } from '../../api/client';
import { VoiceTextInputView } from '../voice/VoiceTextInput';
import type { RoundSentenceRow } from './SentenceRound';
import { RoundChinese } from './RoundChinese';

type Status = 'right' | 'close' | 'wrong' | null;

interface Props {
  ex: RoundExercise;
  index: number;
  row: RoundSentenceRow;
  /** Has the floor: the clip plays by itself once, the answer box is open. */
  active: boolean;
  onActivate: () => void;
  /** Answered (or 👁 shown): the box closes, the next listen exercise gets the floor. */
  onRevealed: () => void;
  /** Said right on this showing (the round's count), else this exercise's own result. */
  isRight: boolean;
  /** This right made the round done ("2 / 2"): the slightly bigger moment. */
  roundDone?: boolean;
  online: boolean;
  /** The round's 🎤 (a read / translate take) is on: this box waits. */
  micBusy: boolean;
  /** A take judged; `afterReveal` = a 🔁 Try again after the answer was shown (counts, but is not history). */
  onJudged: (result: 'right' | 'close' | 'wrong', afterReveal: boolean) => void;
  /** 🔁 Try again: the box opens again (the parent gives this exercise the floor back). */
  onRetry: () => void;
  /** The clip can't play: read it instead. */
  onUnavailable: () => void;
  onMore: () => void;
  longPress: Record<string, unknown>;
  /** True for the tap that ends a long press (the hide sheet opened): a word under it isn't explored. */
  suppressTap?: () => boolean;
  where: 'session' | 'homework';
}

type Verdict =
  | { kind: 'checking' }
  | { kind: 'claude'; check: AnswerCheck; result: 'right' | 'close' | 'wrong'; by: 'claude' | 'exact' }
  | { kind: 'self' }
  | { kind: 'self_done'; result: 'right' | 'wrong' };

export function SentenceListenExercise({
  ex, index, row, active, onActivate, onRevealed, isRight, roundDone = false, online, micBusy, onJudged, onRetry, onUnavailable, onMore, longPress, suppressTap, where,
}: Props) {
  const [answer, setAnswer] = useState('');
  const [said, setSaid] = useState<{ text: string; input: 'spoken' | 'edited' | 'typed' | 'none' } | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [playing, setPlaying] = useState(false);
  const replays = useRef(0);
  const slowUsed = useRef(false);
  const played = useRef(false);
  /** He has seen this exercise's answer (the reveal): a 🔁 Try again is then practice that still counts. */
  const seenAnswer = useRef(false);
  /** The current take came after the answer was shown (a retry): it counts, but isn't written to the history. */
  const takeAfterReveal = useRef(false);
  /** He tapped to listen at least once (the clip never plays by itself — Jerome: "I should click the card to make it play"). */
  const [heard, setHeard] = useState(false);
  const playerRef = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const latest = useRef({ onJudged, onUnavailable, onRevealed, onRetry, online });
  latest.current = { onJudged, onUnavailable, onRevealed, onRetry, online };
  useEffect(() => () => {
    playerRef.current?.dispose();
    playerRef.current = null;
  }, []);

  const answered = said != null;

  /** The clip — never the device voice: a listening exercise in a robot voice teaches nothing. */
  const play = (rate: number) => {
    const url = row.audio_url;
    if (!url) { latest.current.onUnavailable(); return; }
    if (!playerRef.current) playerRef.current = createAudioPlayer();
    const player = playerRef.current;
    const id = player.claim();
    // "Listening speed" (services/listeningSpeed.ts): 1× here is his listening speed for this clip; 🐢 slows that.
    player.setRate(rate * listeningRateFor(url));
    const offline = !latest.current.online;
    const source: Promise<Blob | string | null> = offline ? getCachedAudio(url).catch(() => null) : resolveNoteAudioSource(url, API_BASE).catch(() => null);
    void source.then((src) => {
      if (!player.isCurrent(id)) return;
      if (!src) {
        if (!played.current) latest.current.onUnavailable();
        return;
      }
      player.play(src, {
        label: 'sentence-listen',
        cacheKey: url,
        onPlay: () => { played.current = true; setPlaying(true); },
        onEnded: () => setPlaying(false),
        onError: () => {
          setPlaying(false);
          if (!played.current) latest.current.onUnavailable();
        },
      });
    });
  };

  const report = (result: 'right' | 'close' | 'wrong', by: 'claude' | 'exact' | 'self', input: string, afterReveal: boolean) => {
    track('study.sentence_listen', { result, checked_by: by, input, replays: replays.current, slow: slowUsed.current, fallback: false, where, retry: afterReveal });
    latest.current.onJudged(result, afterReveal);
  };

  const submit = (text: string, input: 'spoken' | 'edited' | 'typed' | 'none') => {
    playerRef.current?.stop();
    setPlaying(false);
    // What he said as shown and checked: a spoken Chinese take tidied (a pause is never a sentence break).
    const checkInput = listenCheckInput(row, text, input === 'none' ? 'typed' : input);
    setSaid({ text: input === 'none' ? text : checkInput.answer, input });
    latest.current.onRevealed();
    const afterReveal = roundTakeAfterReveal('listen', seenAnswer.current);
    takeAfterReveal.current = afterReveal;
    seenAnswer.current = true;
    // 👁 Show the answer with nothing said, offline, or no English to compare: he checks himself.
    if (input === 'none' || listenCheckBy(latest.current.online, row.translation) === 'self') {
      setVerdict({ kind: 'self' });
      return;
    }
    // Said back in Chinese and heard right on the device (a pause, a swallowed 是 are nothing), or his English
    // IS the sentence's: right at once, no call.
    const exact = listenRepeatCheck(text, row.hanzi) ?? exactAnswerCheck(checkInput);
    if (exact) {
      setVerdict({ kind: 'claude', check: exact, result: 'right', by: 'exact' });
      report('right', 'exact', input, afterReveal);
      return;
    }
    setVerdict({ kind: 'checking' });
    checkLessonAnswer(checkInput).then(
      ({ check }) => {
        const result = listenVerdictResult(check.verdict);
        setVerdict({ kind: 'claude', check, result, by: 'claude' });
        report(result, 'claude', input, afterReveal);
      },
      // No check to be had (offline after all, busy, declined): he checks himself.
      () => setVerdict({ kind: 'self' }),
    );
  };

  const selfCheck = (gotIt: boolean) => {
    const result = listenSelfResult(gotIt);
    setVerdict({ kind: 'self_done', result });
    // His self-check rates the take he just gave: after the answer only if an EARLIER try showed it.
    report(result, 'self', said?.input ?? 'none', takeAfterReveal.current);
  };

  /** 🔁 Try again — also after the answer was shown (Jerome: "say them again and then get it correct"). */
  const retry = () => {
    track('study.sentence_round', { action: 'retry', index, mode: 'listen', after_reveal: true });
    setSaid(null);
    setVerdict(null);
    setAnswer('');
    latest.current.onRetry();
  };

  const d = useVoiceDictation({
    surface: 'sentence_listen',
    value: answer,
    onChange: setAnswer,
    lang: 'en',
    onSubmit: (a) => {
      const text = a.text.trim();
      if (text) submit(text, a.source === 'spoken' ? 'spoken' : a.source === 'edited' ? 'edited' : 'typed');
    },
  });
  const dictating = d.state.phase === 'listening' || d.state.phase === 'finishing';
  // The round's own 🎤 took the microphone: this box lets go.
  const cancelRef = useRef(d.cancel);
  cancelRef.current = d.cancel;
  useEffect(() => {
    if (micBusy && dictating) cancelRef.current();
  }, [micBusy, dictating]);

  const status: Status = isRight ? 'right'
    : verdict?.kind === 'claude' ? verdict.result
      : verdict?.kind === 'self_done' ? verdict.result
        : null;

  /** A tap plays the clip (never by itself): the first one is the listen, later ones are replays. */
  const tap = (rate: number) => {
    if (!active) onActivate();
    if (heard) replays.current += 1;
    if (rate !== 1) slowUsed.current = true;
    setHeard(true);
    play(rate);
  };

  return (
    <li
      {...longPress}
      onContextMenu={(e) => { e.preventDefault(); onMore(); }}
      className={`sentence-round-ex sentence-listen-ex${status ? ` is-${status}` : ''}${active && !answered ? ' is-turn' : ''}${isRight ? ' right-moment-host' : ''}`}
      data-testid="sentence-round-exercise"
      data-mode="listen"
      data-exercise={ex.id}
      data-status={status ?? 'open'}
    >
      {isRight && <RightMoment where="round_exercise" roundDone={roundDone} />}
      <div className="sentence-round-ex-head">
        <span className="sentence-round-ex-num" aria-hidden="true">{status === 'right' ? '✓' : index + 1}</span>
        <span className="sentence-round-ex-prompt">{SENTENCE_ROUND_PROMPT.listen}</span>
        {status && (
          <span className={`sentence-round-ex-status is-${status}`} data-testid="sentence-round-status">{SENTENCE_ROUND_RESULT[status]}</span>
        )}
        <button type="button" className="sentence-round-ex-more" onClick={onMore} aria-label={`More: ${SENTENCE_HIDE_TITLE}`} data-testid="sentence-round-more">
          ⋯
        </button>
      </div>

      {!answered ? (
        <div className="sentence-listen-question">
          {!heard ? (
            // Nothing plays until he taps (SENTENCE_LISTEN_AUTOPLAY is off): one big target, the whole row wide.
            <button
              type="button"
              className="btn btn-primary sentence-listen-tap"
              onClick={() => tap(1)}
              aria-label={`${LISTEN_EX_TAP_TO_LISTEN}: ${SENTENCE_ROUND_PROMPT.listen}`}
              data-testid="sentence-listen-tap"
            >
              ▶ {LISTEN_EX_TAP_TO_LISTEN}
            </button>
          ) : (
          <div className="sentence-listen-audio">
            <button
              type="button"
              className={`btn btn-secondary btn-sm sentence-listen-play${playing ? ' is-playing' : ''}`}
              onClick={() => tap(1)}
              data-testid="sentence-listen-play"
            >
              ▶ {LISTEN_EX_PLAY}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm sentence-listen-slow"
              onClick={() => tap(LISTEN_SLOW_RATE)}
              aria-label={`Play at ${LISTEN_EX_SLOW}`}
              data-testid="sentence-listen-slow"
            >
              🐢 {LISTEN_EX_SLOW}
            </button>
          </div>
          )}
          {active && (
            <>
              <VoiceTextInputView
                value={answer}
                onChange={setAnswer}
                lang="en"
                placeholder={LISTEN_EX_PLACEHOLDER}
                listeningPlaceholder={LISTEN_EX_LISTENING}
                submitLabel={LISTEN_EX_SUBMIT}
                disabled={micBusy}
                testId="sentence-listen-input"
                state={d.state}
                finalText={d.finalText}
                partialText={d.partialText}
                canSubmit={d.canSubmit}
                actions={{ say: d.say, stop: d.stop, cancel: d.cancel, retake: d.retake, retryUpload: d.retryUpload, edit: d.edit, type: d.type, submit: d.submit }}
              />
              <button
                type="button"
                className="sentence-round-skip sentence-listen-show"
                onClick={() => { d.cancel(); submit('', 'none'); }}
                disabled={dictating}
                data-testid="sentence-listen-show"
              >
                👁 {LISTEN_EX_SHOW_ANSWER}
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          {/* The reveal, at once: the sentence, its pinyin and English, ▶. */}
          <div className="sentence-round-ex-body" data-testid="sentence-listen-reveal">
            <div className="sentence-round-ex-text">
              <RoundChinese text={row.hanzi} explorable suppressTap={suppressTap} />
              {row.pinyin && <p className="sentence-round-pinyin">{row.pinyin}</p>}
              {row.translation?.trim() ? (
                <p className="sentence-round-en is-after" data-testid="sentence-listen-english">{row.translation}</p>
              ) : (
                <p className="sentence-round-en is-after is-pending" data-testid="sentence-round-english-pending">{SENTENCE_ROUND_TRANSLATION_OFFLINE}</p>
              )}
            </div>
            <div className="sentence-round-ex-tools">
              <button
                type="button"
                className={`sentence-set-play${playing ? ' is-playing' : ''}`}
                onClick={() => tap(1)}
                aria-label={`Play: ${row.hanzi}`}
                data-testid="sentence-round-play"
              >
                ▶
              </button>
            </div>
          </div>
          {said && said.input !== 'none' && (
            <p className="sentence-listen-said" data-testid="sentence-listen-said">
              <span className="sentence-listen-said-label">{LISTEN_EX_YOU_SAID}:</span> {said.text}
            </p>
          )}
          {/* The verdict, slim, under the reveal — its height kept from the start so nothing jumps. */}
          <div className={`sentence-listen-verdict${status ? ` is-${status}` : ''}`} role="status" aria-live="polite" data-testid="sentence-listen-verdict">
            {verdict?.kind === 'checking' && <span className="sentence-listen-checking">{LISTEN_EX_CHECKING}</span>}
            {verdict?.kind === 'claude' && (
              <span className="sentence-listen-headline" data-testid="sentence-listen-headline">
                <strong>{SENTENCE_ROUND_RESULT[verdict.result]}</strong> · {verdict.check.headline}
              </span>
            )}
            {verdict?.kind === 'self' && (
              <div className="sentence-listen-self">
                <span className="sentence-listen-self-q">{LISTEN_EX_SELF_QUESTION}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => selfCheck(false)} data-testid="sentence-listen-missed">
                  ✗ {LISTEN_EX_MISSED_IT}
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => selfCheck(true)} data-testid="sentence-listen-got">
                  ✓ {LISTEN_EX_GOT_IT}
                </button>
              </div>
            )}
            {verdict?.kind === 'self_done' && (
              <span className="sentence-listen-headline"><strong>{SENTENCE_ROUND_RESULT[verdict.result]}</strong></span>
            )}
          </div>
          {roundRetryOffered(status, true, verdict?.kind === 'checking') && (
            <div className="sentence-round-ex-actions">
              <button type="button" className="btn btn-secondary btn-sm sentence-round-retry" onClick={retry} disabled={micBusy} data-testid="sentence-listen-retry">
                🔁 {SENTENCE_ROUND_TRY_AGAIN}
              </button>
            </div>
          )}
          {verdict?.kind === 'claude' && verdict.check.tips.length > 0 && (
            <ul className="sentence-listen-tips" data-testid="sentence-listen-tips">
              {verdict.check.tips.map((t, i) => (
                <li key={i}>
                  {t.quote && <span className="sentence-listen-quote" lang="zh-CN">{t.quote}</span>} {t.text}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}
