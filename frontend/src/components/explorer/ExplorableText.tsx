import type { KeyboardEvent, MouseEvent } from 'react';
import { explorableSlice, hanOnly, tapSegments, type ExplorerItem, type WordSegmentInput } from '@shared/explorer';
import { sentenceAround } from '@shared/reader/words';
import { preloadSegmenter, useSegmentedWords } from '../../services/chineseSegmenter';
import { useExplorer, type ExplorerOpenOptions, type ExplorerSource } from './ExplorerContext';
import { shimmerText } from '../study/NewCharShimmer';

// The device segmenter's word lists, so a tap opens the word from the first screen with Chinese.
preloadSegmenter();

/**
 * Any Chinese text, tappable into the language explorer (docs/LANGUAGE_EXPLORER.md): a tap opens
 * the WORD the tapped character belongs to (`tapSegments`, shared/explorer/segments.ts): the
 * place's `segments` when they line up with the text (reader / chat words, a breakdown), else the
 * device segmenter over the whole text; by character only while its word lists load. The card's
 * own hanzi (`cardHanzi`, when the text is it) goes by CHARACTER when the card is one word (极端:
 * 极 opens 极 — `cardIsOneWord`), by word when it is a sentence or a phrase. A coloured span of
 * a longer sentence passes `fullText` + `fullStart`: the words are cut over the whole sentence,
 * so a word that runs across two spans opens whole from either. Inside the explorer a tap pushes
 * a view; anywhere else it opens the explorer at that character / word. Taps never bubble (a
 * card flip, a "hide the Chinese" tap, a row reveal).
 */
export function ExplorableText({
  text,
  segments,
  source,
  className,
  tapClassName = 'xt-tap',
  highlight,
  cardHanzi,
  onWrite,
  newChars,
  onTap,
  onClosed,
  suppressTap,
  marks,
  markClassName = 'miss',
  fullText,
  fullStart = 0,
  onlyWords,
  wordMarks,
}: {
  text: string;
  /** Word segments of the text (of `fullText` when given); unused unless they line up with it exactly. */
  segments?: readonly WordSegmentInput[] | null;
  /** The whole sentence this text is one span of (`text` = `fullText.slice(fullStart, fullStart + text.length)`). */
  fullText?: string;
  fullStart?: number;
  source: ExplorerSource;
  className?: string;
  /** Class of each tappable piece (the study card keeps its own look). */
  tapClassName?: string;
  /** Characters of the explored word, marked inside the text. */
  highlight?: string;
  cardHanzi?: string | null;
  onWrite?: ExplorerOpenOptions['onWrite'];
  /** Never-seen characters to shimmer (the study card, services/newCharacters.ts). */
  newChars?: ReadonlySet<string>;
  /** Told about every tap before the explorer opens / pushes (a word tag sheet closes itself). */
  onTap?: (item: ExplorerItem) => void;
  /** Outside the explorer: called when the explorer this text opened closes again. */
  onClosed?: ExplorerOpenOptions['onClosed'];
  /** True for the tap that ends a long press on the row around it (its menu opened): ignored. */
  suppressTap?: () => boolean;
  /**
   * Characters to mark, one flag per code point of `text` (a lesson answer screen's diff: the characters his answer
   * missed): each marked character is wrapped in `markClassName`, the word stays one tap.
   */
  marks?: readonly boolean[];
  markClassName?: string;
  /**
   * Only these words are tap targets (a sentence row whose own tap reveals the next line: the words he hasn't
   * studied, SentenceSet `markUnseen`); every other piece is plain text and its tap goes to the row.
   */
  onlyWords?: ReadonlySet<string>;
  /**
   * Per tap-target word: an extra class and what a screen reader / long-press tooltip says for it (the answer side's
   * "in your cards, not studied yet" vs "not in your cards", SentenceSet `markUnseen`).
   */
  wordMarks?: ReadonlyMap<string, { className: string; label: string }>;
}) {
  const explorer = useExplorer();
  const inFull = fullText !== undefined && fullText.slice(fullStart, fullStart + text.length) === text;
  const whole = inFull ? fullText! : text;
  const start = inFull ? fullStart : 0;
  // The device's words only when the place has none that line up (and there is Chinese to cut) —
  // also for the card's own hanzi: whether it is ONE word is the segmenter's call.
  const own = tapSegments(whole, { words: segments, cardHanzi });
  const device = useSegmentedWords(whole, !own && [...hanOnly(whole)].length > 1);
  const words = own ?? tapSegments(whole, { cardHanzi, device });
  // A word's sentence is the one it sits in — none when the word is all there is (the card's own word).
  const sentenceOf = (s: number, e: number) => {
    const sentence = sentenceAround(whole, s, e);
    return sentence.trim() === whole.slice(s, e) ? '' : sentence;
  };
  const pieces = explorableSlice(whole, words, start, start + text.length, sentenceOf);
  // Where the explored word occurs in the text (code-unit offsets), to mark it.
  const marked = new Set<number>();
  if (highlight) {
    for (let at = text.indexOf(highlight); at >= 0; at = text.indexOf(highlight, at + 1)) {
      for (let k = 0; k < highlight.length; k++) marked.add(at + k);
    }
  }
  let offset = 0;
  let charIndex = 0; // code points so far: staggers the new-character sweep across pieces

  const go = (item: ExplorerItem, e: MouseEvent | KeyboardEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (suppressTap?.()) return;
    onTap?.(item);
    if (explorer.inside) explorer.push(item);
    else explorer.open(item, { source, cardHanzi, onWrite, onClosed });
  };

  return (
    <span className={className} lang="zh-CN" data-testid="explorable-text">
      {pieces.map((p, i) => {
        const start = offset;
        offset += p.text.length;
        const hl = marked.has(start);
        const at = charIndex;
        charIndex += [...p.text].length;
        const shown = marks
          ? [...p.text].map((ch, k) => (marks[at + k] ? <span key={k} className={markClassName}>{ch}</span> : ch))
          : shimmerText(p.text, newChars, at);
        const mark = wordMarks?.get(p.text);
        return p.item && (!onlyWords || onlyWords.has(p.text)) ? (
          <span
            key={i}
            role="button"
            tabIndex={0}
            className={`${tapClassName}${mark ? ` ${mark.className}` : ''}${hl ? ' xt-hl' : ''}`}
            aria-label={mark?.label}
            title={mark?.label}
            onClick={(e) => go(p.item!, e)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') go(p.item!, e);
            }}
          >
            {shown}
          </span>
        ) : (
          <span key={i}>{shown}</span>
        );
      })}
    </span>
  );
}
