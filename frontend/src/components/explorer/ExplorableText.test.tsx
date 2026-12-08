/**
 * <ExplorableText>: a tap opens the WORD the tapped character belongs to (docs/LANGUAGE_EXPLORER.md
 * "Explorable text"). Jerome, Dec 2026: 签 in a grammar note's 再过半年，我的签证就到期了。 opened 签.
 * The device's words (the real shipped segmenter here) are cut over the WHOLE sentence, also when
 * it is drawn as coloured spans (`fullText` + `fullStart`); the card's own ONE-word hanzi goes by
 * character (极端 → 极), a phrase card by word; a one-character word opens the Character view.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const explorer = vi.hoisted(() => ({ open: vi.fn(), push: vi.fn(), inside: false }));
vi.mock('./ExplorerContext', () => ({ useExplorer: () => explorer }));
vi.mock('../../services/chineseSegmenter', async () => {
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { parseFrequencyList } = await import('@shared/decks/frequency');
  const { buildSegmentDictionary, parseSegmentWords, segmentChinese } = await import('@shared/chinese/segment');
  const dir = join(__dirname, '../../../../shared/data/frequency');
  const dict = buildSegmentDictionary(
    parseFrequencyList(readFileSync(join(dir, 'word-freq.txt'), 'utf8')).words,
    parseSegmentWords(readFileSync(join(dir, 'segment-words.txt'), 'utf8')),
  );
  return {
    preloadSegmenter: () => {},
    useSegmentedWords: (text: string, enabled = true) => (enabled && text ? segmentChinese(text, dict) : null),
  };
});

import { ExplorableText } from './ExplorableText';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  explorer.open.mockClear();
});

function render(ui: React.ReactNode) {
  container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container!);
    root.render(ui);
  });
}

const taps = () => [...container!.querySelectorAll('[role="button"]')].map((b) => b.textContent);
const tap = (text: string) => act(() => {
  ([...container!.querySelectorAll('[role="button"]')].find((b) => b.textContent === text) as HTMLElement).click();
});

const VISA = '再过半年，我的签证就到期了。';

describe('ExplorableText — a tap opens its word', () => {
  it('a sentence: 签证 is one tap that opens the Word view, 就 the Character view', () => {
    render(<ExplorableText text={VISA} source="lesson" />);
    expect(taps()).toContain('签证');
    expect(taps()).not.toContain('签');
    tap('签证');
    expect(explorer.open).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'word', hanzi: '签证', sentence: VISA }), expect.objectContaining({ source: 'lesson' }));
    tap('就');
    expect(explorer.open).toHaveBeenLastCalledWith({ kind: 'char', char: '就' }, expect.anything());
  });

  it('coloured spans: each span shows its slice of the whole sentence\'s words; a word across two spans opens whole', () => {
    // Spans cut 签 | 证 on purpose (and 到 | 期).
    const spans = ['再过半年，我的签', '证就到', '期了。'];
    let at = 0;
    const parts = spans.map((s) => {
      const el = <span key={at} className="part"><ExplorableText text={s} fullText={VISA} fullStart={at} source="lesson" /></span>;
      at += s.length;
      return el;
    });
    render(<div>{parts}</div>);
    // Colour by span, text unchanged.
    expect([...container!.querySelectorAll('.part')].map((p) => p.textContent)).toEqual(spans);
    tap('签');
    expect(explorer.open).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'word', hanzi: '签证' }), expect.anything());
    tap('证');
    expect(explorer.open).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'word', hanzi: '签证' }), expect.anything());
    tap('期');
    expect(explorer.open).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'word', hanzi: '到期' }), expect.anything());
  });

  it("a ONE-word card's own hanzi opens the tapped character (Jerome, Dec 2026: 极端 → 极)", () => {
    render(<ExplorableText text="极端" source="study" cardHanzi="极端" />);
    expect(taps()).toEqual(['极', '端']);
    tap('极');
    expect(explorer.open).toHaveBeenLastCalledWith({ kind: 'char', char: '极' }, expect.objectContaining({ source: 'study', cardHanzi: '极端' }));
  });

  it("a phrase / sentence card's own hanzi opens the word the character sits in", () => {
    render(<ExplorableText text="打电话给" source="study" cardHanzi="打电话给" />);
    expect(taps()).toEqual(['打电话', '给']);
    tap('打电话');
    expect(explorer.open).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'word', hanzi: '打电话' }), expect.objectContaining({ source: 'study', cardHanzi: '打电话给' }));
    tap('给');
    expect(explorer.open).toHaveBeenLastCalledWith({ kind: 'char', char: '给' }, expect.anything());
  });

  it("the place's own words win when they line up", () => {
    render(<ExplorableText text="我去银行。" segments={[{ text: '我' }, { text: '去银行', gloss: 'go to the bank' }, { text: '。' }]} source="reader" />);
    expect(taps()).toEqual(['我', '去银行']);
  });
});
