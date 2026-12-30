/** Small pieces the misheard screens share (docs/TONES.md "Things you misheard"). */
import type { MisheardPart, MisheardProblem } from '@shared/misheard';

/** A sentence with the characters that differ marked. */
export function MarkedLine({ parts, className = '' }: { parts: readonly MisheardPart[]; className?: string }) {
  return (
    <span lang="zh-CN" className={`mh-hanzi ${className}`}>
      {parts.map((p, i) => (p.changed ? <mark key={i} className="mh-mark">{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </span>
  );
}

export const MISHEARD_PROBLEM_TEXT: Record<MisheardProblem, string> = {
  empty: 'Change the words you misheard.',
  same: 'Change the words you misheard.',
  no_hanzi: 'Type it in Chinese characters.',
  long: "That's too long.",
};
