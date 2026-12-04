/**
 * The pinyin line under "You said" (Jerome, Nov 2026: "the stuff that I said that was incorrect also has pinyin, so I
 * can see where my pronunciation was"): HIS syllables — the device's own automatic pinyin of what he said, + 一 / 不,
 * never a network call — in the same style and size as the answer's pinyin, so wǔzhù sits under wǔrǔ. The syllables of
 * his wrong / tone-off / extra characters carry the same subtle colour as those characters (`answerDiffPinyin` in
 * shared/cards/answer-diff.ts); what he left out has none. Spaces between WORDS, not syllables (card standard:
 * "zhège chéngshì"), from the device segmenter (`answerDiffPinyinPieces`: a run he added is split at its words too).
 * When the parts don't line up, the device's plain line (`spokenPinyinLine`). Lab twin: `DiffPinyinLine` in ui/study/AnswerDiffView.kt.
 */
import { useMemo } from 'react';
import { answerDiffPinyin, answerDiffPinyinPieces, answerDiffPinyinText, type AnswerDiff } from '@shared/cards/answer-diff';
import { spokenPinyinLine } from '../../utils/autoPinyin';
import { useSegmentedWords } from '../../services/chineseSegmenter';
import './AnswerDiff.css';

const HAN = /\p{Script=Han}/u;

export function AnswerDiffPinyin({ diff, said, className = 'adiff-said-py', testId = 'answer-diff-said-pinyin', accepted = false }: {
  diff: AnswerDiff;
  /** What he said (the plain fallback line's text). */
  said: string;
  className?: string;
  testId?: string;
  /** Right in other words: no marks (as on the characters). */
  accepted?: boolean;
}) {
  const lined = useMemo(() => !!answerDiffPinyin(diff), [diff]);
  const words = useSegmentedWords(answerDiffPinyinText(diff), lined);
  // The groups with spaces between WORDS — a run he added split at its words too (Jerome, Dec 2026).
  const syllables = useMemo(() => answerDiffPinyinPieces(diff, words?.map((w) => w.text)), [diff, words]);
  const plain = useMemo(() => (syllables || !HAN.test(said) ? '' : spokenPinyinLine(said).trim()), [syllables, said]);
  if (!syllables && !plain) return null;
  return (
    <span className={className} data-testid={testId} aria-hidden="true">
      {syllables
        ? syllables.map((s, i) => {
          const marked = !accepted && (s.kind === 'wrong' || s.kind === 'tone' || s.kind === 'extra');
          return (
            <span key={i}>
              {s.space && ' '}
              {marked ? <span className={`adiff adiff--${s.kind}`} data-kind={s.kind}>{s.text}</span> : s.text}
            </span>
          );
        })
        : plain}
    </span>
  );
}
