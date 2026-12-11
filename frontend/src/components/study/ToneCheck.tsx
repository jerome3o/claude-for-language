/**
 * The tone check in the "You said" area (shared/pronunciation/toneCheck.ts; docs/STUDY_SESSION.md "Tone check").
 *
 *   Tones  ┌只┐  ┌有┐         ← each character of the EXPECTED answer, its tile a bar filled to its score with a line
 *          │zhǐ│ │ ✓│           at the pass mark: green ✓ · amber when flagged ("tone?" / "sound", with the pinyin
 *          └tone?┘└──┘          he should have said) · an empty tile with a dash when missed. Tapping a tile opens
 *                               its numbers (score vs the line, consonant vs vowel / tone part, pinyin, ▶).
 *
 * "Checking tones…" while Azure answers (never blocks anything), "Tones not checked" when it couldn't (offline, slow,
 * over the free tier, an error) — the transcript's verdict stands. Lab: `ToneCheckStrip` in ui/study/ToneCheckUi.kt.
 */
import { useEffect, useReducer, useState, type CSSProperties } from 'react';
import {
  TONES_CHECKING,
  TONES_LABEL,
  TONES_NOT_CHECKED,
  toneCheckBarFill,
  toneCheckCharA11y,
  toneCheckCharDetail,
  toneCheckFits,
  toneCheckReference,
  toneIssueLabel,
  type ToneCheckChar,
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
  /** ▶ in a character's numbers: play the reference clip. */
  onPlay?: (issue: ToneIssue | 'ok') => void;
  /** A character's numbers were opened (analytics). */
  onOpen?: (issue: ToneIssue | 'ok') => void;
}

/**
 * Each character a tile whose background fills from the bottom like a bar to its Azure score (0–100), with a thin
 * line at the pass mark of the current mode (`line`): green when it passed, amber when flagged, an empty tile with a
 * dash when it wasn't heard. Tapping a tile opens its numbers (`ToneCheckDetail`).
 */
export function ToneCheckStrip({ state, syllables, onPlay, onOpen }: ToneCheckStripProps) {
  const [open, setOpen] = useState<number | null>(null);
  if (state.status === 'checking') {
    return <span className="tone-check-note" data-testid="tone-check" data-status="checking">{TONES_CHECKING}</span>;
  }
  if (state.status === 'unchecked') {
    return <span className="tone-check-note" data-testid="tone-check" data-status="unchecked" data-reason={state.reason}>{TONES_NOT_CHECKED}</span>;
  }
  const { result } = state;
  const shown = open != null ? result.chars[open] : null;
  return (
    <span className="tone-check" data-testid="tone-check" data-status={result.pass ? 'pass' : 'fail'}>
      <span className="tone-check-label">{TONES_LABEL}{result.pass ? ' ✓' : ''}</span>
      <span className="tone-check-chars" lang="zh-CN">
        {result.chars.map((c, i) => {
          const syl = syllables[i] ?? null;
          const kind = c.issue ?? 'ok';
          const fill = toneCheckBarFill(c);
          const line = c.line ?? 80;
          return (
            <button
              key={i}
              type="button"
              className={`tone-check-cell tone-check-cell--${kind}${open === i ? ' tone-check-cell--open' : ''}`}
              data-issue={kind}
              data-score={c.score ?? ''}
              data-line={line}
              data-testid="tone-check-char"
              aria-label={toneCheckCharA11y(c)}
              aria-expanded={open === i}
              style={{ '--tc-fill': `${fill}%`, '--tc-line': `${line}%` } as CSSProperties}
              onClick={(e) => {
                e.stopPropagation();
                const next = open === i ? null : i;
                setOpen(next);
                if (next != null) onOpen?.(kind);
              }}
            >
              <span className="tone-check-bar" aria-hidden="true">
                <span className="tone-check-fill" />
                {kind !== 'missing' && <span className="tone-check-mark" />}
              </span>
              <span className="tone-check-char">{c.char}</span>
              {c.issue === 'missing' ? (
                <span className="tone-check-dash" aria-hidden="true">–</span>
              ) : c.issue ? (
                <>
                  {syl && <span className="tone-check-pinyin" lang="zh-Latn-pinyin">{syl}</span>}
                  <span className="tone-check-kind">{toneIssueLabel(c.issue)}</span>
                </>
              ) : (
                <span className="tone-check-ok" aria-hidden="true">✓</span>
              )}
            </button>
          );
        })}
      </span>
      {shown && open != null && (
        <ToneCheckDetail
          char={shown}
          syllable={syllables[open] ?? null}
          onPlay={onPlay ? () => onPlay(shown.issue ?? 'ok') : undefined}
          onClose={() => setOpen(null)}
        />
      )}
    </span>
  );
}

/** A character's numbers: its score and the line, the weaker part (consonant vs vowel / tone), the pinyin, ▶. */
export function ToneCheckDetail({ char, syllable, onPlay, onClose }: { char: ToneCheckChar; syllable: string | null; onPlay?: () => void; onClose: () => void }) {
  const d = toneCheckCharDetail(char, syllable);
  const kind = char.issue ?? 'ok';
  return (
    <span className={`tone-check-detail tone-check-detail--${kind}`} role="dialog" aria-label={`${d.char}: the numbers`} data-testid="tone-check-detail" onClick={(e) => e.stopPropagation()}>
      <span className="tone-check-detail-head">
        <span className="tone-check-detail-char" lang="zh-CN">{d.char}</span>
        <span className="tone-check-detail-score">
          <strong>{d.score}</strong>
          <span className="tone-check-detail-needs">{d.needs}</span>
        </span>
        <button type="button" className="tone-check-detail-close" aria-label="Close" onClick={onClose}>✕</button>
      </span>
      <span className="tone-check-detail-verdict" data-testid="tone-check-detail-verdict">{d.verdict}</span>
      {d.parts.length > 0 && (
        <span className="tone-check-detail-parts">
          {d.parts.map((p) => (
            <span key={p.part} className={`tone-check-detail-part${p.weakest ? ' tone-check-detail-part--weakest' : ''}`} data-part={p.part}>
              <span>{p.label.charAt(0).toUpperCase() + p.label.slice(1)}</span>
              <span className="tone-check-detail-part-score">{p.score}{p.weakest ? ' · weakest' : ''}</span>
            </span>
          ))}
        </span>
      )}
      {d.expected && <span className="tone-check-detail-expected" lang="zh-Latn-pinyin">{d.expected}</span>}
      {onPlay && (
        <button type="button" className="tone-check-detail-play" data-testid="tone-check-detail-play" onClick={onPlay}>▶ Hear it</button>
      )}
    </span>
  );
}
