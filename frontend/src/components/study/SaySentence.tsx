/**
 * 🎤 Say it in a sentence — the listening card's answer side (audio → 汉字; docs/STUDY_SESSION.md "Say it in a sentence
 * (the listening card)"; rules shared/study/saySentence.ts; Lab ui/study/SaySentenceUi.kt).
 *
 *     ( 🎤 Say it — the word or a sentence )   Practice — the card isn't rated.
 *     You said 我每天都去银行。  [✓ 银行 — Good sentence]
 *     ≈ Could be more natural   [✨ Say it better] …        (the instant line, only when something's off)
 *
 * He has picked / typed the characters and revealed; before rating he can say the word in a sentence of his own, as
 * often as he likes: the voice boxes' recorder (`useVoiceDictation`: the live Soniox stream, the upload fallback,
 * "Couldn't transcribe — tap to retry"), then the compact "You said" row in the SENTENCE's colour (`sentenceTone`) and
 * Jev's instant read (InstantFeedbackLine via ProductionSentenceResult — "Or say a sentence"'s own result, no example):
 * a router, never a grade. The word said on its own gets the "You said" row with its pronunciation against the card (as
 * 🎤 Say it practice does); a longer take without the word says so quietly ("Doesn't use 银行 yet").
 *
 * Practice only: no review event, no rating suggested, no study time, nothing kept (the take isn't uploaded; only its
 * transcription is asked for). Offline the button stays, dimmed: "Needs a connection". Each settled take →
 * `study.sentence_practice` and the session's log (`services/saySentenceLog.ts`, `practisedNaturally`).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { tidySpokenTranscript } from '@shared/cards/answer';
import { matchesExampleSentence } from '@shared/instant-feedback/exampleMatch';
import { sentenceTone } from '@shared/instant-feedback/instant';
import { productionSentenceRequest } from '@shared/study/productionSentence';
import {
  SAY_SENTENCE_AGAIN, SAY_SENTENCE_CHECKING, SAY_SENTENCE_EMPTY, SAY_SENTENCE_LABEL, SAY_SENTENCE_NOTE, SAY_SENTENCE_OFFLINE, SAY_SENTENCE_STOP,
  saySentenceHint, saySentenceListening, saySentenceOutcome, saySentenceTake, type SaySentenceOutcome, type SaySentenceRead,
} from '@shared/study/saySentence';
import { practiseBlockNote } from '@shared/coach';
import type { InstantRequest } from '../../api/instantFeedback';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import { track } from '../../services/analytics';
import { recordSaySentence } from '../../services/saySentenceLog';
import { spokenPinyinLine } from '../../utils/autoPinyin';
import { useInstantFeedback } from '../instantFeedback/InstantFeedbackLine';
import { ProductionSentenceResult } from './ProductionSentences';
import { tidyPinyin, YouSaidFailed, YouSaidRow } from './YouSaid';
import './SaySentence.css';

export interface SaySentenceProps {
  cardId: string;
  cardType: string;
  word: string;
  pinyin: string;
  english: string;
  alternatives: readonly string[];
  /** The note's example sentences (saying one = clean, no read); null while they are read from the device. */
  exampleSentences: readonly string[] | null;
  /** Online with AI (the transcription and the read need it). */
  online: boolean;
  where: 'session' | 'homework';
  /** A take starts: the card's clip stops (one playback bus, the mic never hears it). */
  onStart?: () => void;
  /** The instant line's Open in Coach. */
  onCoach: (sentence: string) => void;
}

export function SaySentence({ cardId, cardType, word, pinyin, english, alternatives, exampleSentences, online, where, onStart, onCoach }: SaySentenceProps) {
  const [said, setSaid] = useState<{ text: string; n: number } | null>(null);
  const takes = useRef(0);
  const dictation = useVoiceDictation({
    surface: 'listen_sentence',
    value: '',
    onChange: () => {},
    autoSubmit: true,
    online,
    onSubmit: (answer) => {
      takes.current += 1;
      setSaid({ text: answer.text, n: takes.current });
    },
  });
  const { state } = dictation;
  const listening = state.phase === 'listening';
  const finishing = state.phase === 'finishing';
  const failed = state.phase === 'failed';
  const offline = state.blocked === 'offline' || !online;
  const micEnabled = !offline && state.blocked !== 'unsupported' && !finishing;

  const take = useMemo(() => (said ? saySentenceTake({ word, alternatives, pinyin, transcript: said.text }) : null), [said, word, alternatives, pinyin]);
  const sentence = said && take?.kind === 'sentence' ? tidySpokenTranscript(said.text, word) : '';
  const exampleMatch = !!sentence && !!exampleSentences && matchesExampleSentence(sentence, exampleSentences);
  const request = useMemo<InstantRequest | null>(
    () => (sentence && exampleSentences && !exampleMatch ? productionSentenceRequest({ word, english, answer: sentence, example: null }) : null),
    [sentence, exampleSentences, exampleMatch, word, english],
  );
  const instant = useInstantFeedback(request, online);
  const read: SaySentenceRead = instant.status === 'done' ? { status: 'done', result: instant.response.result } : instant;
  const tone = take?.kind === 'sentence'
    ? sentenceTone({ exampleMatch, result: instant.status === 'done' ? instant.response.result : null, reading: online && (instant.status === 'loading' || (instant.status === 'idle' && !exampleMatch)) })
    : null;

  // Each settled take is counted once: its outcome when the read lands (or at once without one), a failed take too.
  const reported = useRef(0);
  const report = (outcome: SaySentenceOutcome) => {
    const attempt = recordSaySentence(cardId, outcome);
    track('study.sentence_practice', { card_type: cardType, outcome, attempt_n: attempt, ...(where === 'homework' ? { where } : {}) });
  };
  const outcome = take ? saySentenceOutcome({ kind: take.kind, verdict: take.verdict, exampleMatch, read: online || read.status !== 'idle' ? read : { status: 'none' } }) : null;
  useEffect(() => {
    if (!said || !outcome || reported.current === said.n) return;
    reported.current = said.n;
    report(outcome);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per take
  }, [said, outcome]);
  const failedOnce = useRef(false);
  useEffect(() => {
    if (failed && !failedOnce.current) { failedOnce.current = true; report('failed'); }
    if (!failed) failedOnce.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per failure
  }, [failed]);

  // While recording: Enter, or a tap anywhere but the button, stops the take (the practise rows' rule).
  const micRef = useRef<HTMLButtonElement>(null);
  const stopRef = useRef(dictation.stop);
  stopRef.current = dictation.stop;
  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); stopRef.current(); }
    };
    const onTap = (e: PointerEvent) => {
      if (micRef.current && e.target instanceof Node && micRef.current.contains(e.target)) return;
      stopRef.current();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onTap, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onTap, true);
    };
  }, [listening]);

  const toggle = () => {
    if (listening) return dictation.stop();
    if (finishing || !micEnabled) return;
    setSaid(null);
    onStart?.();
    dictation.say();
  };

  const hint = take ? saySentenceHint(take.kind, word) : null;
  const blockedNote = offline ? null : practiseBlockNote(state.blocked);
  const phase = listening ? 'listening' : finishing ? 'finishing' : failed ? 'failed' : said ? 'result' : 'idle';
  return (
    <div className="say-sentence" data-testid="say-sentence" data-phase={phase} data-kind={take?.kind ?? undefined} data-outcome={outcome ?? undefined}>
      <div className="say-sentence-row">
        <button
          ref={micRef}
          type="button"
          className={`study-pill say-sentence-btn${listening ? ' say-sentence-btn--listening' : ''}${micEnabled || listening ? '' : ' study-pill--unavailable'}`}
          onClick={(e) => { e.stopPropagation(); toggle(); }}
          aria-disabled={!micEnabled && !listening}
          aria-pressed={listening}
          aria-label={listening ? `${SAY_SENTENCE_STOP} — check my sentence` : offline ? `${SAY_SENTENCE_LABEL} — ${SAY_SENTENCE_OFFLINE.toLowerCase()}` : `${SAY_SENTENCE_LABEL} (practice)`}
          data-testid="say-sentence-mic"
        >
          {finishing ? (
            <><span className="spinner say-sentence-spinner" aria-hidden="true" /> {SAY_SENTENCE_CHECKING}</>
          ) : listening ? (
            <><span aria-hidden="true">⏹</span> {SAY_SENTENCE_STOP}</>
          ) : (
            <><span aria-hidden="true">🎤</span> {said || failed ? SAY_SENTENCE_AGAIN : SAY_SENTENCE_LABEL}</>
          )}
        </button>
        {!listening && !finishing && (
          <span className="say-sentence-note" data-testid="say-sentence-note">{offline ? SAY_SENTENCE_OFFLINE : said || failed ? null : SAY_SENTENCE_NOTE}</span>
        )}
      </div>
      {listening && (
        <div className="say-sentence-live" aria-live="polite" data-testid="say-sentence-live">
          {dictation.finalText || dictation.partialText ? (
            <span lang="zh-CN">{dictation.finalText}<span className="say-sentence-partial">{dictation.partialText}</span></span>
          ) : (
            <span className="say-sentence-hint">{saySentenceListening(word)}</span>
          )}
        </div>
      )}
      {said && take && !listening && !finishing && (
        take.kind === 'sentence' ? (
          <>
            <YouSaidRow
              transcript={said.text}
              correct={word}
              verdict={take.verdict}
              sentence
              sentenceTone={tone}
              sentenceExample={exampleMatch}
              english={{ online, cardType, surface: 'say_sentence', ...(where === 'homework' ? { where } : {}) }}
              testId="say-sentence-result"
            />
            <ProductionSentenceResult
              word={word}
              english={english}
              sentence={sentence}
              example={null}
              online={online}
              onCoach={onCoach}
              onPlayExample={() => {}}
              exampleSentences={exampleSentences}
              where={where}
            />
          </>
        ) : take.kind === 'word' ? (
          // The word itself: "You said" with its pronunciation against the card (🎤 Say it practice's row).
          <YouSaidRow transcript={said.text} correct={word} verdict={take.verdict} testId="say-sentence-result" />
        ) : (
          <div className="say-sentence-plain" data-testid="say-sentence-result" data-state={take.kind}>
            <span className="say-sentence-plain-label">You said</span>{' '}
            <span lang="zh-CN" className="say-sentence-plain-hanzi">{said.text.trim() || '…'}</span>
            {said.text.trim() && <span className="say-sentence-plain-pinyin">{tidyPinyin(spokenPinyinLine(said.text))}</span>}
            {hint && <span className="say-sentence-plain-hint" data-testid="say-sentence-hint">{hint}</span>}
          </div>
        )
      )}
      {failed && state.failure !== 'empty' && (
        <YouSaidFailed onRetry={dictation.retryUpload} note="Or say it again" testId="say-sentence-retry" />
      )}
      {failed && state.failure === 'empty' && <p className="say-sentence-hint" role="status" data-testid="say-sentence-empty">{SAY_SENTENCE_EMPTY}</p>}
      {blockedNote && !listening && <p className="say-sentence-hint" data-testid="say-sentence-blocked">{blockedNote}</p>}
    </div>
  );
}
