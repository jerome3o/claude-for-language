/**
 * "You said" — the box for what was said aloud on the read card's back (the pronunciation take)
 * (docs/STUDY_SESSION.md "You said"). Lab: `YouSaidBox` in ui/study/YouSaidBox.kt. A spoken answer
 * on a typing card and 🎤 Say it practice use the compact `YouSaidRow` (end of this file) under the
 * card's own answer instead.
 *
 *   ( ▶ )      You said · ✓ Match       ( ✎ )
 *                   曾经。
 *                  céng jīng
 *
 * What he said is the hero (hanzi, the device's pinyin under it); the verdict is a small chip:
 * green "✓ Match", YELLOW "≈ Contains the answer" (the answer said inside a longer sentence —
 * `spokenAnswerWithin` in shared/cards/answer.ts), the same YELLOW "≈ Close — tones off" (the same
 * syllables with other tones — 老伴 lǎobàn for 老板 lǎobǎn; 他 / 她 are one sound and already match),
 * red "✗ Didn't match". Each verdict has its own
 * icon and words, so no state relies on colour alone (Jerome is red / green colour-blind: the old
 * orange "contains" read as the red "miss"); the yellow is index.css `--color-partial*`. Round 44px
 * buttons sit in equal side columns so the text stays centred: ▶ plays the take (read cards,
 * `onPlay`), ✎ opens the sentence in the Sentence Coach's Check my sentence (yellow box only,
 * `onCoach`). The waiting /
 * offline / failed states use the same shell and height, so the result replaces them without a jump.
 */
import { SIGNED_OUT_TRANSCRIPTION } from '@shared/auth/session';
import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { devicePinyinLine, spokenPinyinLine } from '../../utils/autoPinyin';
import { wordsPinyinLine } from '@shared/lesson/answerCheck';
import { PRODUCTION_EXAMPLE_LABEL, SPOKEN_TARGET_ANSWER_LABEL, spokenTargetLabel, spokenTargetResult, type SpokenTargetResult } from '@shared/study/productionSentence';
import { useSegmentedWords } from '../../services/chineseSegmenter';
import { track } from '../../services/analytics';
import { restoredHint, type AnswerVerdict, type RestoredSwap } from '@shared/cards/answer';
import { spokenResult, spokenResultLabel } from '@shared/cards/spoken-result';
import { READ_TAKE_CHECKING, READ_TAKE_CHIP } from '@shared/study/readTakeCheck';
import { INSTANT_USED_IN_SENTENCE, SENTENCE_TONE_ICON, sentenceToneChip, sentenceWordPill, type SentenceTone } from '@shared/instant-feedback';
import { answerDiff, answerDiffLabel, answerDiffLine } from '@shared/cards/answer-diff';
import { AnswerDiffChars } from './AnswerDiff';
import { AnswerDiffPinyin } from './AnswerDiffPinyin';
import { AnswerWhy } from './AnswerWhy';
import { answerMore, answerWhy } from '@shared/cards/answer-why';
import './YouSaid.css';
import { ToneCheckStrip, type ToneCheckStripProps } from './ToneCheck';
import { toneCheckLabel } from '@shared/pronunciation/toneCheck';
import { RightMoment } from './RightMoment';
import { YouSaidEnChip, YouSaidEnLine, useYouSaidEnglish, type YouSaidEnglishProps } from './YouSaidEnglish';
import { ExplorableText } from '../explorer/ExplorableText';
import { useExplorer } from '../explorer/ExplorerContext';
import { tapItemAt } from '../explorer/tapItem';
import { isLookupChar } from '../../services/charDict';
import { loadSegmenter, segmenterReady } from '../../services/chineseSegmenter';
import './AnswerDiff.css';

/** `sentence`: a read card's word used in a sentence of his own (shared/instant-feedback `isSentenceAttempt`) — a match. */
export type YouSaidState = 'match' | 'sentence' | 'contains' | 'close' | 'miss';

/** The verdict chip's words (Lab: `youSaidVerdictLabel`). */
export const YOU_SAID_VERDICT: Record<YouSaidState, string> = {
  match: 'Match',
  sentence: INSTANT_USED_IN_SENTENCE,
  contains: 'Contains the answer',
  close: 'Close — tones off',
  miss: 'Didn’t match',
};
export const YOU_SAID_COACH_LABEL = 'Check in Coach';
export const YOU_SAID_PLAY_LABEL = 'Play my recording';

export interface YouSaidProps {
  hanzi: string;
  pinyin: string;
  isMatch: boolean;
  containsExpected: boolean;
  /** The same syllables with other tones (`compareTranscription` `tonesOff`): yellow "≈ Close — tones off". */
  tonesOff?: boolean;
  /** Only on the yellow (contains) box: open `hanzi` in the Sentence Coach's Check my sentence. */
  onCoach?: () => void;
  /** ▶ on the left: play the take this was transcribed from (read cards). */
  onPlay?: () => void;
  /**
   * Claude is checking a take the device couldn't accept (shared/study/readTakeCheck.ts): the chip says
   * "Checking…" (blue, the waiting tone) instead of ✗ Didn't match.
   */
  checking?: boolean;
  /** Claude's verdict on such a take: the chip (✓ Right / ≈ Close / ✗ Didn't match) and its one-line reason (+ tip). */
  claude?: { state: 'match' | 'close' | 'miss'; reason: string; tip?: string | null } | null;
  /**
   * The card's hanzi: a take that isn't a match shows the slim answer diff (docs/STUDY_SESSION.md "Answer feedback:
   * one line and a diff") — what was said marked against it, and ONE line that says what differs (never Claude's
   * tip; its reason only when the take is too different for a count).
   */
  expected?: string;
  /**
   * The study card's "right" moment on a match (wash, ✓, a small burst, the feel — shared/study/rightMoment.ts);
   * `celebrated` = Hard mode's check of the question already celebrated it (the tint only). Omitted = none.
   */
  celebrate?: { celebrated: boolean };
  /**
   * The word used in a sentence of his own (shared/instant-feedback `isSentenceAttempt`): "✓ Used in a sentence"
   * instead of "≈ Contains the answer" — the reading counts as a match — and no ✎ (the instant line under it,
   * `footer`, carries the Coach).
   */
  sentence?: boolean;
  /** Rendered at the end of the box (the instant-feedback line of a sentence). */
  footer?: ReactNode;
  /**
   * A `sentence`'s own verdict (shared/instant-feedback `sentenceTone`): the box takes the SENTENCE's colour (✓ green /
   * ≈ yellow / ✗ red / … checking / grey unknown) and the word's ✓ becomes a small green pill inside it ("✓ 方面").
   */
  sentenceTone?: SentenceTone | null;
  /** The sentence is one of the note's examples ("Matches the example"). */
  sentenceExample?: boolean;
  /**
   * Transcription slips (shared/cards/answer.ts `restoreTargetWord`): `hanzi` has the card's word put back where the
   * recogniser wrote characters that sound exactly like it — that word gets a dotted underline and "heard as 编".
   */
  restored?: RestoredSwap | null;
  /**
   * "You said" in English (docs/STUDY_SESSION.md "You said in English"): a take that is a sentence gets the EN chip on
   * the header, the English line under the pinyin, and its words open the explorer. Omitted = none.
   */
  english?: YouSaidEnglishProps | null;
}

/** A sentence tone → the box's colour class (`.you-said--<x>`; `neutral` = the default grey). */
export const SENTENCE_TONE_CLASS: Record<SentenceTone, string> = {
  right: 'sentence', close: 'contains', wrong: 'miss', checking: 'pending', unknown: 'neutral',
};

/** The sentence verdict's chip: its icon (or dots while checking, none when unknown) + words. */
export function SentenceToneChip({ tone, example, testId = 'you-said-verdict' }: { tone: SentenceTone; example: boolean; testId?: string }) {
  const icon = SENTENCE_TONE_ICON[tone];
  return (
    <span className="you-said-verdict" data-testid={testId} data-icon={icon} data-sentence-tone={tone} role={tone === 'checking' ? 'status' : undefined}>
      {icon === 'checking' && <span className="you-said-dots" aria-hidden="true"><span /><span /><span /></span>}
      {(icon === 'check' || icon === 'approx' || icon === 'close') && <Icon d={ICON[icon]} />}
      {sentenceToneChip(tone, example)}
    </span>
  );
}

/** The word's own ✓ inside a sentence box: a small green pill ("✓ 方面"). */
export function SentenceWordPill({ word }: { word: string }) {
  return <span className="you-said-word" data-testid="you-said-word" lang="zh-CN">{sentenceWordPill(word)}</span>;
}

/** `hanzi` with the restored word marked (a dotted underline; its title says what was heard). */
function RestoredHanzi({ hanzi, swap }: { hanzi: string; swap: RestoredSwap }) {
  const chars = Array.from(hanzi);
  const end = swap.at + Array.from(swap.word).length;
  if (chars.slice(swap.at, end).join('') !== swap.word) return <>{hanzi}</>;
  return (
    <>
      {chars.slice(0, swap.at).join('')}
      <span className="you-said-restored" title={restoredHint(swap)} data-testid="you-said-restored">{swap.word}</span>
      {chars.slice(end).join('')}
    </>
  );
}

/** The pinyin line under the hanzi: no space before punctuation ("zhōng guó 。" → "zhōng guó。"). Lab: `tidyYouSaidPinyin`. */
export function tidyPinyin(pinyin: string): string {
  return pinyin.replace(/\s+(?=[。，、！？；：.,!?;:])/g, '').trim();
}

/** Material icons (Apache 2.0), drawn in currentColor; `approx` (≈: two waves, Lab `YouSaidApproxIcon`) is stroked. */
const ICON = {
  check: 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  approx: 'M4 9.5c2.67-2.67 5.33-2.67 8 0s5.33 2.67 8 0M4 15.5c2.67-2.67 5.33-2.67 8 0s5.33 2.67 8 0',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  play: 'M8 5v14l11-7z',
  edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 0 0 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
  retry: 'M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
} as const;

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {d === ICON.approx
        ? <path d={d} fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" />
        : <path d={d} fill="currentColor" />}
    </svg>
  );
}

/** The verdict chip's icon: ✓ match, ≈ contains, ✗ miss — never colour alone (Lab: `youSaidVerdictIcon`). */
export const YOU_SAID_VERDICT_ICON: Record<YouSaidState, 'check' | 'approx' | 'close'> = {
  match: 'check',
  sentence: 'check',
  contains: 'approx',
  close: 'approx',
  miss: 'close',
};

/** The shell every state shares: optional round buttons in equal side columns, the text centred between. */
function Shell({ tone, state, left, right, children, testId = 'you-said', moment, sentenceTone }: {
  tone: string;
  state: string;
  sentenceTone?: string;
  left?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  testId?: string;
  /** A match on the study card: the "right" moment over the box (shared/study/rightMoment.ts). */
  moment?: ReactNode;
}) {
  const sides = !!(left || right);
  return (
    <div
      className={`transcription-result you-said you-said--${tone}${sides ? ' you-said--sides' : ''}${moment ? ' right-moment-host' : ''}`}
      data-testid={testId}
      data-state={state}
      data-sentence-tone={sentenceTone}
    >
      {moment}
      {sides && <span className="you-said-side">{left}</span>}
      <div className="you-said-body">{children}</div>
      {sides && <span className="you-said-side">{right}</span>}
    </div>
  );
}

function RoundButton({ icon, label, onClick, testId }: { icon: string; label: string; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      className="you-said-round"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      aria-label={label}
      title={label}
      data-testid={testId}
    >
      <Icon d={icon} />
    </button>
  );
}

export function YouSaid({ hanzi, pinyin, isMatch, containsExpected, tonesOff = false, onCoach, onPlay, checking = false, claude = null, expected, celebrate, sentence = false, footer, sentenceTone = null, sentenceExample = false, restored = null, english = null }: YouSaidProps) {
  const en = useYouSaidEnglish(hanzi, expected ?? '', english);
  const device: YouSaidState = isMatch ? 'match' : containsExpected ? (sentence ? 'sentence' : 'contains') : tonesOff ? 'close' : 'miss';
  const state: YouSaidState = claude ? claude.state : device;
  const diff = expected && hanzi && (state === 'close' || state === 'miss') ? answerDiff(hanzi, expected) : null;
  const diffLine = diff && !diff.empty ? answerDiffLine({ diff, accepted: claude?.state === 'match', headline: claude?.reason }) : null;
  const coach = state === 'contains' && onCoach;
  const waiting = checking && !claude;
  // ONE why sentence under the diff (Claude's reason, else the device's own for a homophone) + "Explain more ›" for
  // its tip (shared/cards/answer-why.ts).
  const whyCheck = claude ? { headline: claude.reason, tips: claude.tip ? [{ text: claude.tip }] : [] } : null;
  const why = diff ? answerWhy({ diff, check: whyCheck, line: diffLine }) : null;
  // The word in a sentence: the box is the SENTENCE's colour, the word a green pill inside it.
  const toned = !waiting && state === 'sentence' && sentenceTone ? sentenceTone : null;
  return (
    <Shell
      tone={waiting ? 'pending' : toned ? SENTENCE_TONE_CLASS[toned] : state}
      state={waiting ? 'checking' : state}
      sentenceTone={toned ?? undefined}
      left={onPlay && <RoundButton icon={ICON.play} label={YOU_SAID_PLAY_LABEL} onClick={onPlay} testId="you-said-play" />}
      right={coach && <RoundButton icon={ICON.edit} label={YOU_SAID_COACH_LABEL} onClick={coach} testId="you-said-coach" />}
      moment={celebrate && !waiting && (state === 'match' || (state === 'sentence' && (!toned || toned === 'right')))
        ? <RightMoment where="typed_answer" celebrated={celebrate.celebrated} feel key={hanzi} />
        : undefined}
    >
      <div className="you-said-head">
        <span className="you-said-label">You said</span>
        {toned ? (
          <>
            {expected && <SentenceWordPill word={expected} />}
            <SentenceToneChip tone={toned} example={sentenceExample} />
          </>
        ) : waiting ? (
          <span className="you-said-verdict" data-testid="you-said-verdict" data-icon="checking" role="status">
            <span className="you-said-dots" aria-hidden="true"><span /><span /><span /></span>
            {READ_TAKE_CHECKING}
          </span>
        ) : (
          <span className="you-said-verdict" data-testid="you-said-verdict" data-icon={YOU_SAID_VERDICT_ICON[state]} data-by={claude ? 'claude' : 'device'}>
            <Icon d={ICON[YOU_SAID_VERDICT_ICON[state]]} />
            {claude ? READ_TAKE_CHIP[claude.state] : YOU_SAID_VERDICT[state]}
          </span>
        )}
        <YouSaidEnChip en={en} />
      </div>
      {diff && diffLine ? (
        <>
          <div className="you-said-hanzi" lang="zh-CN" data-testid="you-said-hanzi" aria-label={answerDiffLabel(diff, diffLine, 'You said')}>
            <AnswerDiffChars parts={diff.parts} testId="you-said-diff" />
          </div>
          {/* His own pinyin, his wrong syllables marked like the characters above (shared answerDiffPinyin). */}
          <div className="you-said-pinyin" data-testid="you-said-pinyin">
            <AnswerDiffPinyin diff={diff} said={hanzi} className="you-said-pinyin-line" testId="you-said-pinyin-marked" accepted={claude?.state === 'match'} />
          </div>
          <YouSaidEnLine en={en} />
          <div className="you-said-reason" data-testid="you-said-reason">{diffLine}</div>
          <AnswerWhy why={why} more={answerMore(whyCheck, why ?? claude?.reason ?? null, hanzi, expected ?? '')} surface="read_take" />
        </>
      ) : (
        <>
          <div className="you-said-hanzi" lang="zh-CN" data-testid="you-said-hanzi">
            {restored && hanzi ? <RestoredHanzi hanzi={hanzi} swap={restored} />
              // A sentence: each word opens the explorer (the study card's, by word — never a model).
              : en.eligible ? <ExplorableText text={hanzi} source="study" tapClassName="you-said-tap" />
                : (hanzi || '…')}
          </div>
          {pinyin && <div className="you-said-pinyin" data-testid="you-said-pinyin">{tidyPinyin(pinyin)}</div>}
          <YouSaidEnLine en={en} />
          {restored && hanzi && (
            <div className="you-said-restored-hint" data-testid="you-said-restored-hint">
              <span lang="zh-CN">{restored.word}</span> — {restoredHint(restored)}
            </div>
          )}
          {claude && claude.reason && (
            <div className="you-said-reason" data-testid="you-said-reason"><span lang="zh-CN">{claude.reason}</span></div>
          )}
          {claude && <AnswerWhy why={null} more={answerMore(whyCheck, claude.reason, hanzi, expected ?? '')} surface="read_take" />}
        </>
      )}
      {footer}
    </Shell>
  );
}

/** "Transcribing…" in the same shell (no jump when the result arrives). */
export function YouSaidPending() {
  return (
    <Shell tone="pending" state="pending" testId="you-said-pending">
      <div className="you-said-head"><span className="you-said-label">You said</span></div>
      <div className="you-said-waiting" role="status">
        <span className="you-said-dots" aria-hidden="true"><span /><span /><span /></span>
        Transcribing…
      </div>
    </Shell>
  );
}

/** Offline: the take is kept and transcribed in the next sync. */
export function YouSaidOffline() {
  return (
    <Shell tone="offline" state="offline" testId="you-said-offline">
      <div className="you-said-head"><span className="you-said-label">You said</span></div>
      <div className="you-said-waiting">Recording saved, will transcribe when online</div>
    </Shell>
  );
}

/** Never silent: both transcription paths failed — the whole box retries the same take. */
export function YouSaidFailed({ onRetry, note = 'Your recording is saved', testId = 'transcription-retry', signedOut = false }: { onRetry: () => void; note?: string; testId?: string; /** The upload got 401: "Signed out — sign in again" (the signed-out banner has Sign in). */ signedOut?: boolean }) {
  return (
    <button
      type="button"
      className="transcription-result you-said you-said--failed you-said--sides you-said-retry"
      data-testid={testId}
      data-state={signedOut ? 'signed-out' : 'failed'}
      onClick={(e) => { e.stopPropagation(); onRetry(); }}
    >
      <span className="you-said-side"><span className="you-said-round" aria-hidden="true"><Icon d={ICON.retry} /></span></span>
      <span className="you-said-body">
        <span className="you-said-failed-title">{signedOut ? SIGNED_OUT_TRANSCRIPTION : 'Couldn’t transcribe'}</span>
        <span className="you-said-failed-note">Tap to retry · {note.charAt(0).toLowerCase() + note.slice(1)}</span>
      </span>
      <span className="you-said-side" />
    </button>
  );
}

export interface YouSaidRowProps {
  /** What was said (the spoken answer / practice take's transcript). */
  transcript: string;
  /** The card's answer (hanzi). */
  correct: string;
  verdict: AnswerVerdict;
  /** ▶ on the left: play the take. */
  onPlay?: () => void;
  /** ✎ on the right (every state but a plain match): the sentence in the Sentence Coach. */
  onCoach?: () => void;
  /**
   * The Sentence round (`roundTakeView` in shared/study/answerDifference.ts): the sentence is already
   * up with its pinyin, so the row adds only what's new — the transcript when its words differ (marked),
   * its pinyin when it sounded different; a plain match is just "You said ✓ Match" on one line.
   */
  compact?: { transcript: boolean; pinyin: boolean };
  /**
   * The word used in a sentence of his own on a meaning → hanzi card (shared/study/productionSentence.ts
   * `isProductionSentenceAttempt`): green "✓ Used in a sentence" (the read card's words) instead of "≈ Contains the
   * answer", his sentence in ink, no ✎ (the instant line under the row carries the Coach).
   */
  sentence?: boolean;
  /** A `sentence`'s own verdict (`sentenceTone`): the row takes the sentence's colour, the word a green pill. */
  sentenceTone?: SentenceTone | null;
  sentenceExample?: boolean;
  /**
   * The study card's spoken answer (meaning → 汉字 / audio → 汉字; Jerome, Dec 2026): the row holds the take against what
   * he was trying to say — the example he picked under "Or say a sentence", else the card's word
   * (shared/study/productionSentence.ts `spokenTargetResult`) — and its second line is that TARGET (hanzi + its pinyin
   * in words, the card's word picked out in an example), never his transcript's pinyin: that waits behind a tap on
   * what he said. Omitted (Coach, clips, the Sentence round…): the row as before.
   */
  target?: SpokenTargetProps;
  /**
   * The tone check of this take (docs/STUDY_SESSION.md "Tone check"): the expected characters coloured ✓ / tone ✗ /
   * sound ✗ under the row; a failed check makes the row's verdict the why ("Tones: 只 should be zhǐ (3rd)").
   */
  toneCheck?: ToneCheckStripProps | null;
  /**
   * "You said" in English (docs/STUDY_SESSION.md "You said in English"): a take that is a sentence gets the EN chip beside
   * the row's chip, the English line under it, and its words open the explorer. Omitted = none.
   */
  english?: YouSaidEnglishProps | null;
  testId?: string;
}

/** The study card's own facts for the row's target (`YouSaidRow` `target`). */
export interface SpokenTargetProps {
  cardType: string;
  /** The card's pinyin (the word target's line). */
  pinyin?: string | null;
  alternatives?: readonly string[];
  /** "Or say a sentence"'s pick (only for a spoken answer; null = none). */
  example?: { key: string; hanzi: string; pinyin?: string | null } | null;
  /** ▶ beside a picked example. */
  onPlayExample?: () => void;
  /** Analytics: spoken | practice, and homework when on a pass. */
  source?: 'spoken' | 'practice';
  where?: string;
}

/** The target's pinyin line: an example in words, made on the device (`wordsPinyinLine`), else its own; the word's own. */
function useTargetPinyin(r: SpokenTargetResult | null): string {
  const example = r?.target.kind === 'example' ? r.target.hanzi : '';
  const words = useSegmentedWords(example, !!example);
  if (!r) return '';
  if (r.target.kind === 'word') return (r.target.pinyin ?? '') || devicePinyinLine(r.target.hanzi);
  return (words && wordsPinyinLine(words)) || r.target.pinyin || devicePinyinLine(r.target.hanzi);
}

/** The target's hanzi, the card's word picked out in an example. */
function TargetHanzi({ r }: { r: SpokenTargetResult }) {
  const { hanzi, wordStart, wordEnd, kind } = r.target;
  if (kind !== 'example' || wordStart < 0) return <>{hanzi}</>;
  const chars = [...hanzi];
  return (
    <>
      {chars.slice(0, wordStart).join('')}
      <span className="spoken-result-target-word" data-testid="spoken-result-target-word">{chars.slice(wordStart, wordEnd).join('')}</span>
      {chars.slice(wordEnd).join('')}
    </>
  );
}

/**
 * The spoken answer's result on a typing card (and 🎤 Say it practice) — ONE compact row under the
 * card's own answer, pinyin and meaning (docs/STUDY_SESSION.md "Say the answer"):
 *
 *   ( ▶ )  You said 朗 lǎng  [≈ Close — tones off]  ( ✎ )
 *
 * What was said is marked character by character (shared/cards/spoken-result.ts), colour only (the slim
 * answer diff's `--mark-*` tokens, no underline or box): "Sounded right" leaves the characters written
 * differently unmarked (it counts; the chip says so); close / didn't match is the slim diff — wrong rose,
 * tone off amber, extra violet, missing grey. The chip
 * has its own icon and words; a screen reader hears the whole row as one sentence
 * (`spokenResultLabel`). Lab: `SpokenResultRow` in ui/study/YouSaidBox.kt.
 */
export function YouSaidRow({ transcript, correct, verdict, onPlay, onCoach, compact, sentence = false, sentenceTone = null, sentenceExample = false, target, toneCheck = null, english = null, testId = 'spoken-result' }: YouSaidRowProps) {
  // The study card: the take against what he was trying to say (the picked example, else the word).
  const targetKey = target ? `${target.cardType}\n${target.pinyin ?? ''}\n${(target.alternatives ?? []).join('|')}\n${target.example?.key ?? ''}\n${target.example?.hanzi ?? ''}\n${target.example?.pinyin ?? ''}` : '';
  const tr = useMemo<SpokenTargetResult | null>(
    () => (target ? spokenTargetResult({ cardType: target.cardType, word: correct, wordPinyin: target.pinyin, alternatives: target.alternatives, transcript, verdict, example: target.example }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `targetKey` is `target`'s content
    [targetKey, correct, transcript, verdict],
  );
  const onExample = tr?.target.kind === 'example';
  const targetPinyin = useTargetPinyin(tr);
  const [hisPinyin, setHisPinyin] = useState(false);
  const base = tr ?? spokenResult(transcript, correct, verdict);
  const asSentence = sentence && base.state === 'contains';
  // The sentence's own verdict: the row is its colour; the word stands out green (the rest in ink) until it's ✓.
  const toned = asSentence && sentenceTone ? sentenceTone : null;
  // A sentence with the word: a match in its own words — every character in ink, no ✎ (the instant line has the Coach).
  // Against a picked example the marks stay: they say how it differs from the example.
  const r = asSentence
    ? { ...base, chip: onExample ? base.chip : INSTANT_USED_IN_SENTENCE, icon: 'check' as const, coach: false, chars: onExample || (toned && toned !== 'right') ? base.chars : base.chars.map((c) => (c.mark === 'plain' && /[\p{L}\p{Nd}]/u.test(c.char) ? { ...c, mark: 'right' as const } : c)) }
    : base;
  // A failed tone check: the row is ✗ / ≈ whatever the transcript said, and its chip says why.
  const toneResult = toneCheck?.state.status === 'done' && !toneCheck.state.result.pass ? toneCheck.state.result : null;
  const toneLine = toneResult ? toneCheckLabel(toneResult, toneCheck!.syllables) : '';
  const toneOnly = !!toneResult && toneResult.chars.every((c) => c.issue === null || c.issue === 'tone');
  const stateClass = toneResult ? (toneOnly ? 'close' : 'wrong') : r !== base ? 'sentence' : r.state;
  // His words' pinyin, joined by word (card standard), from the device — the same line as everywhere (devicePinyinLine).
  const fullPinyin = tidyPinyin(spokenPinyinLine(transcript));
  // Close / didn't match: the row is the slim diff — its pinyin marks his wrong syllables like the characters.
  const diff = useMemo(() => (!tr && (r.state === 'close' || r.state === 'wrong') ? answerDiff(transcript, correct) : null), [tr, r.state, transcript, correct]);
  // With a target, the second line is the target; his own pinyin only after a tap on what he said.
  const pinyin = (compact && !compact.pinyin) || (tr?.showTarget && !hisPinyin) ? '' : fullPinyin;
  const showHanzi = !compact || compact.transcript;
  const pinyinShown = showHanzi ? pinyin : '';
  const coach = r.coach ? onCoach : undefined;
  // "You said" in English: only where the row shows what he said.
  const en = useYouSaidEnglish(compact && !compact.transcript ? '' : transcript, correct, english);
  const explorer = useExplorer();
  const toggleHisPinyin = tr?.showTarget && fullPinyin ? (e: MouseEvent) => {
    e.stopPropagation();
    track('study.you_said_pinyin', { card_type: target!.cardType, action: hisPinyin ? 'close' : 'open', target: tr.target.kind, source: target!.source ?? 'spoken', ...(target!.where ? { where: target!.where } : {}) });
    setHisPinyin((v) => !v);
  } : undefined;
  // A sentence's words open the explorer (by word, the device's words; no model) — unless a tap on what he said already
  // shows his pinyin (a target line). Characters he left out (grey, `missing`) are not his words: not tappable.
  const said = r.chars.filter((c) => c.mark !== 'missing').map((c) => c.char).join('');
  const tapWord = en.eligible && !toggleHisPinyin && said ? (e: MouseEvent, index: number) => {
    e.stopPropagation();
    const open = () => {
      const item = tapItemAt(said, index);
      if (item && (item.kind === 'word' || isLookupChar(item.char))) explorer.open(item, { source: 'study', cardHanzi: correct });
    };
    if (segmenterReady()) open();
    else void loadSegmenter().finally(open);
  } : undefined;
  let saidIndex = 0;
  return (
    <div
      className={`spoken-result spoken-result--${stateClass}${toned ? ` spoken-result--tone-${toned}` : ''}${compact ? ' spoken-result--compact' : ''}`}
      data-testid={testId}
      data-state={stateClass}
      data-sentence-tone={toned ?? undefined}
      data-verdict={verdict}
      data-tone-check={toneCheck ? (toneCheck.state.status === 'done' ? (toneCheck.state.result.pass ? 'pass' : 'fail') : toneCheck.state.status) : undefined}
      data-compact={compact ? (showHanzi ? 'transcript' : 'chip') : undefined}
    >
      {/* ▶ / ✎ in equal side columns (an empty one balances a lone button) so the text stays centred. */}
      {onPlay
        ? <RoundButton icon={ICON.play} label={YOU_SAID_PLAY_LABEL} onClick={onPlay} testId="you-said-play" />
        : coach && <span className="spoken-result-side" aria-hidden="true" />}
      <div className="spoken-result-body">
        <span className="spoken-result-sr" data-testid="spoken-result-label">{toneLine ? `You said ${transcript.trim()}. ${toneLine}.` : r !== base ? `You said ${transcript.trim()}${fullPinyin ? ` (${fullPinyin})` : ''}. ${toned ? `${sentenceWordPill(correct)} — ${sentenceToneChip(toned, sentenceExample)}` : r.chip}.${tr?.showTarget ? ` ${onExample ? PRODUCTION_EXAMPLE_LABEL : SPOKEN_TARGET_ANSWER_LABEL}: ${tr.target.hanzi}.` : ''}` : tr ? spokenTargetLabel(tr, fullPinyin) : spokenResultLabel(r, correct, fullPinyin)}</span>
        <span className="spoken-result-said" aria-hidden="true">
          <span className="spoken-result-label">You said</span>
          {showHanzi && (
            <span
              className={`spoken-result-hanzi${toggleHisPinyin ? ' spoken-result-hanzi--tap' : ''}`}
              lang="zh-CN"
              data-testid="spoken-result-hanzi"
              onClick={toggleHisPinyin}
              title={toggleHisPinyin ? (hisPinyin ? 'Hide your pinyin' : 'Show your pinyin') : undefined}
            >
              {r.chars.length === 0 ? '…' : r.chars.map((c, i) => {
                const at = c.mark === 'missing' ? -1 : saidIndex++;
                const tap = tapWord && at >= 0 && /\p{Script=Han}/u.test(c.char) ? tapWord : undefined;
                return (
                  <span
                    key={i}
                    className={`spoken-mark spoken-mark--${c.mark}${'word' in c && c.word ? ' spoken-mark--word' : ''}${tap ? ' you-said-tap' : ''}`}
                    data-mark={c.mark}
                    data-word={'word' in c && c.word ? 'true' : undefined}
                    onClick={tap ? (e) => tap(e, at) : undefined}
                  >
                    {c.char}
                  </span>
                );
              })}
            </span>
          )}
          {pinyinShown && (
            <span className="spoken-result-pinyin" data-testid="spoken-result-pinyin">
              {diff && !diff.empty ? <AnswerDiffPinyin diff={diff} said={transcript} className="spoken-result-pinyin-line" testId="spoken-result-pinyin-marked" /> : pinyinShown}
            </span>
          )}
        </span>
        {/* What he was trying to say: the answer, or the example he picked (its word picked out), with its pinyin in words. */}
        {tr?.showTarget && (
          <span className="spoken-result-target" data-testid="spoken-result-target" data-kind={tr.target.kind}>
            <span className="spoken-result-target-line">
              <span className="spoken-result-label" aria-hidden="true">{onExample ? PRODUCTION_EXAMPLE_LABEL : SPOKEN_TARGET_ANSWER_LABEL}</span>
              <span className="spoken-result-target-hanzi" lang="zh-CN" data-testid="spoken-result-target-hanzi" aria-hidden="true"><TargetHanzi r={tr} /></span>
              {onExample && target?.onPlayExample && (
                <button
                  type="button"
                  className="spoken-result-target-play"
                  aria-label="Play the example"
                  data-testid="spoken-result-target-play"
                  onClick={(e) => { e.stopPropagation(); target.onPlayExample?.(); }}
                >
                  ▶
                </button>
              )}
              {/* The word's pinyin beside it (one short line); a sentence's on its own line under it. */}
              {!onExample && targetPinyin && <span className="spoken-result-target-pinyin" data-testid="spoken-result-target-pinyin" aria-hidden="true">{targetPinyin}</span>}
            </span>
            {onExample && targetPinyin && <span className="spoken-result-target-pinyin" data-testid="spoken-result-target-pinyin" aria-hidden="true">{targetPinyin}</span>}
          </span>
        )}
        {toneResult ? (
          <span className="spoken-result-chip" aria-hidden="true" data-testid="spoken-result-chip" data-icon={toneOnly ? 'approx' : 'close'}>
            <Icon d={toneOnly ? ICON.approx : ICON.close} />
            {toneLine}
          </span>
        ) : toned ? (
          <span className="spoken-result-tone" aria-hidden="true">
            <SentenceWordPill word={correct} />
            <SentenceToneChip tone={toned} example={sentenceExample} testId="spoken-result-chip" />
          </span>
        ) : (
          <span className="spoken-result-chip" aria-hidden="true" data-testid="spoken-result-chip" data-icon={r.icon}>
            <Icon d={ICON[r.icon]} />
            {r.chip}
          </span>
        )}
        <YouSaidEnChip en={en} />
        <YouSaidEnLine en={en} />
        {toneCheck && <ToneCheckStrip {...toneCheck} />}
      </div>
      {coach
        ? <RoundButton icon={ICON.edit} label={YOU_SAID_COACH_LABEL} onClick={coach} testId="you-said-coach" />
        : onPlay && <span className="spoken-result-side" aria-hidden="true" />}
    </div>
  );
}
