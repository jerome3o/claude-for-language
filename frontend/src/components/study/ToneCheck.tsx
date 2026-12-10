/**
 * The tone check in the "You said" area (shared/pronunciation/toneCheck.ts; docs/STUDY_SESSION.md "Tone check").
 *
 *   Tones   只    有          ← each character of the EXPECTED answer: ✓ (green) · tone ✗ (amber) · sound ✗ (red)
 *           zhǐ   ✓             a flagged one carries the pinyin he should have said and a small "tone" / "sound"
 *           tone                label; tapping it plays the reference clip.
 *
 * "Checking tones…" while Azure answers (never blocks anything), "Tones not checked" when it couldn't (offline, slow,
 * over the free tier, an error) — the transcript's verdict stands. Lab: `ToneCheckStrip` in ui/study/ToneCheckUi.kt.
 */
import { useEffect, useReducer } from 'react';
import {
  TONES_CHECKING,
  TONES_LABEL,
  TONES_NOT_CHECKED,
  toneCheckFits,
  toneCheckReference,
  toneIssueLabel,
  type ToneIssue,
} from '@shared/pronunciation/toneCheck';
import type { AnswerVerdict } from '@shared/cards/answer';
import { onToneCheckChange, toneCheckFor, type ToneCheckState } from '../../services/toneCheck';
import './ToneCheck.css';

/** Re-render whenever a tone check lands (they live outside React, keyed by take). */
export function useToneCheckTick(): number {
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const off = onToneCheckChange(bump);
    return () => { off(); };
  }, []);
  return tick;
}

/**
 * The check that speaks for this spoken answer, or null (none asked, the mode Off, or it was made against another
 * text than what he said — `toneCheckFits`).
 */
export function spokenToneCheck(input: {
  take: Blob | null;
  word: string;
  exampleHanzi?: string | null;
  verdict: AnswerVerdict;
  sentenceAttempt: boolean;
}): { state: ToneCheckState | null; fits: boolean } {
  const reference = toneCheckReference(input.word, input.exampleHanzi);
  const state = toneCheckFor(input.take, reference);
  if (!state) return { state: null, fits: true };
  const fits = toneCheckFits({ reference, word: input.word, exampleHanzi: input.exampleHanzi, verdict: input.verdict, sentenceAttempt: input.sentenceAttempt });
  return { state: fits ? state : null, fits };
}

export interface ToneCheckStripProps {
  state: ToneCheckState;
  /** The pinyin he should have said, per Han character of the reference (`toneCheckSyllables`). */
  syllables: ReadonlyArray<string | null>;
  /** A tap on a flagged character: play the reference clip. */
  onPlay?: (issue: ToneIssue) => void;
}

export function ToneCheckStrip({ state, syllables, onPlay }: ToneCheckStripProps) {
  if (state.status === 'checking') {
    return <span className="tone-check-note" data-testid="tone-check" data-status="checking">{TONES_CHECKING}</span>;
  }
  if (state.status === 'unchecked') {
    return <span className="tone-check-note" data-testid="tone-check" data-status="unchecked" data-reason={state.reason}>{TONES_NOT_CHECKED}</span>;
  }
  const { result } = state;
  return (
    <span className="tone-check" data-testid="tone-check" data-status={result.pass ? 'pass' : 'fail'}>
      <span className="tone-check-label">{TONES_LABEL}{result.pass ? ' ✓' : ''}</span>
      <span className="tone-check-chars" lang="zh-CN">
        {result.chars.map((c, i) => {
          const syl = syllables[i] ?? null;
          const kind = c.issue ?? 'ok';
          const body = (
            <>
              <span className="tone-check-char">{c.char}</span>
              {c.issue ? (
                <>
                  {syl && <span className="tone-check-pinyin" lang="zh-Latn-pinyin">{syl}</span>}
                  <span className="tone-check-kind">{toneIssueLabel(c.issue)}</span>
                </>
              ) : (
                <span className="tone-check-ok" aria-hidden="true">✓</span>
              )}
            </>
          );
          const title = c.issue
            ? `${c.char}: ${toneIssueLabel(c.issue)}${syl ? ` — should be ${syl}` : ''}${onPlay ? '. Tap to hear it.' : ''}`
            : `${c.char}: right`;
          return c.issue && onPlay ? (
            <button
              key={i}
              type="button"
              className={`tone-check-cell tone-check-cell--${kind}`}
              data-issue={kind}
              data-testid="tone-check-char"
              aria-label={title}
              onClick={(e) => { e.stopPropagation(); onPlay(c.issue!); }}
            >
              {body}
            </button>
          ) : (
            <span key={i} className={`tone-check-cell tone-check-cell--${kind}`} data-issue={kind} data-testid="tone-check-char" title={title}>
              {body}
            </span>
          );
        })}
      </span>
    </span>
  );
}
