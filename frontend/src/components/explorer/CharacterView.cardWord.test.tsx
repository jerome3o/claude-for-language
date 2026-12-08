/**
 * Jerome (Dec 2026): on a ONE-word card a tap on a character opens that character (极端 → 极), so the
 * Character view keeps the word reachable: "Open 极端 — the card's word ›" pushes the card's word.
 * Never for a one-character card or a sentence card (`cardWordBack`, shared/explorer/segments.ts).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const explorer = vi.hoisted(() => ({ open: vi.fn(), push: vi.fn(), inside: true }));
vi.mock('./ExplorerContext', () => ({ useExplorer: () => explorer }));
vi.mock('../../services/analytics', () => ({ track: vi.fn(), trackError: vi.fn() }));
vi.mock('../../services/charDict', () => ({
  lookupChar: vi.fn(async () => ({ status: 'missing' })),
  charWordStatuses: vi.fn(async () => []),
  explainChar: vi.fn(),
  ownCardsFor: vi.fn(async () => ({})),
}));
vi.mock('../../services/wordFrequency', () => ({ loadWordFrequency: vi.fn(async () => null) }));
vi.mock('../../services/readerWords', () => ({ invalidateKnownHanzi: vi.fn() }));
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

import { MemoryRouter } from 'react-router-dom';
import { CharacterView } from './CharacterView';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  explorer.push.mockClear();
});

async function render(char: string, cardHanzi?: string) {
  container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container!);
    root.render(
      <MemoryRouter>
        <CharacterView char={char} cardHanzi={cardHanzi} onClose={() => {}} />
      </MemoryRouter>,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  return container!.querySelector('[data-testid="explorer-card-word"]') as HTMLButtonElement | null;
}

describe("CharacterView: the way back to a one-word card's word", () => {
  it('极 from the 极端 card: "Open 极端" pushes the word', async () => {
    const link = await render('极', '极端');
    expect(link!.textContent).toContain("Open 极端 — the card's word");
    act(() => link!.click());
    expect(explorer.push).toHaveBeenCalledWith({ kind: 'word', hanzi: '极端' });
  });

  it('no link for a one-character card, a sentence card, a character the card lacks, or no card', async () => {
    expect(await render('好', '好')).toBeNull();
    act(() => root?.unmount());
    expect(await render('去', '我去洗手间。')).toBeNull();
    act(() => root?.unmount());
    expect(await render('木', '极端')).toBeNull();
    act(() => root?.unmount());
    expect(await render('极')).toBeNull();
  });
});
