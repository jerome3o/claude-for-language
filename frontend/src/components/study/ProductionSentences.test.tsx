/**
 * "Or say a sentence" (the English → 汉字 card's question): the list of English examples holds still for the showing.
 * Jerome (Dec 2026): "Sometimes when I click the first one to select it, another one pops up on top of it." The card's
 * own sentence (its English fetched a moment later) or a top-up row arriving mid-showing must never be inserted, and
 * the tapped row is the one selected, by key (shared/study/productionSentence.ts `productionShownKeys`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Note } from '../../types';
import type { SentenceStats } from '@shared/study/sentenceHistory';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Row = { key: string; hanzi: string; pinyin: string | null; translation: string | null; audio_url: string | null; focus?: string | null };
const device = vi.hoisted(() => ({ rows: null as Row[] | null }));
vi.mock('./useNoteSentenceRows', () => ({ useNoteSentenceRows: () => device.rows }));
const practice = vi.hoisted(() => ({ requestMoreSentences: vi.fn() }));
vi.mock('../../services/sentencePractice', () => practice);
vi.mock('../../services/analytics', () => ({ track: vi.fn() }));
vi.mock('../instantFeedback/InstantFeedbackLine', () => ({ InstantFeedbackLine: () => null, useInstantFeedback: () => ({ status: 'idle' }) }));
vi.mock('../coach/PractiseSentence', () => ({ PractiseSentence: () => null }));

const { ProductionSentencePicker, useProductionExamples } = await import('./ProductionSentences');

const NOTE = { id: 'n1', hanzi: '连接', pinyin: 'liánjiē', english: 'to connect', alternatives: null } as unknown as Note;
const row = (key: string, hanzi: string, translation: string | null): Row => ({ key, hanzi, pinyin: null, translation, audio_url: null });
const SET: Row[] = [
  row('s1', '这座桥连接两个城市。', 'This bridge connects the two cities.'),
  row('s2', '这条路连接两个村子。', 'This road connects two villages.'),
  row('s3', '请连接无线网络。', 'Please connect to the wifi.'),
];
// The card's own sentence (`clue:` key), its English arriving after the question showed: the live pick puts it FIRST.
const CARD_LATE = row('clue:n1', '我的电脑连接不上网络。', 'My computer can’t connect to the network.');
const TOP_UP = row('s9', '手机连接蓝牙了。', 'The phone connected to Bluetooth.');

function Harness({ stats, restoredShown, onShown }: { stats: ReadonlyMap<string, SentenceStats> | null; restoredShown?: string[] | null; onShown?: (k: string[] | null) => void }) {
  const { examples, shown } = useProductionExamples(NOTE, 'meaning_to_hanzi', stats, restoredShown ?? null);
  const [chosen, setChosen] = useState<string | null>(null);
  onShown?.(shown);
  return <ProductionSentencePicker examples={examples} chosenKey={chosen} onPick={setChosen} />;
}

let host: HTMLDivElement;
let root: Root;
const STATS = new Map<string, SentenceStats>();

function render(el: React.ReactElement) {
  act(() => root.render(el));
}
const list = () => host.querySelector('[data-testid="production-sentences"]') as HTMLElement | null;
const keys = () => list()?.getAttribute('data-keys')?.split(' ') ?? [];
const rowAt = (i: number) => host.querySelector(`[data-testid="production-sentence-${i}"]`) as HTMLButtonElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  device.rows = null;
  practice.requestMoreSentences.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('ProductionSentencePicker — the list holds still for the showing', () => {
  it('tap row 1, the card sentence and a top-up arrive: row 1 stays first and selected, nothing is inserted', () => {
    device.rows = [...SET];
    render(<Harness stats={STATS} />);
    expect(keys()).toEqual(['s1', 's2', 's3']);
    act(() => rowAt(0).click());
    expect(rowAt(0).getAttribute('aria-pressed')).toBe('true');
    expect(list()?.getAttribute('data-chosen')).toBe('s1');

    // The card's own sentence gets its English, and the top-up's new row lands.
    device.rows = [CARD_LATE, ...SET, TOP_UP];
    render(<Harness stats={STATS} />);
    expect(keys()).toEqual(['s1', 's2', 's3']);
    expect(rowAt(0).getAttribute('data-key')).toBe('s1');
    expect(rowAt(0).getAttribute('aria-pressed')).toBe('true');
    expect(rowAt(1).getAttribute('aria-pressed')).toBe('false');
    expect(list()?.getAttribute('data-chosen')).toBe('s1');
  });

  it('no tap: the card sentence’s English and a sentence pull land while the question is up — the order is unchanged', () => {
    device.rows = [...SET];
    render(<Harness stats={STATS} />);
    expect(keys()).toEqual(['s1', 's2', 's3']);
    device.rows = [CARD_LATE, ...SET, TOP_UP];
    render(<Harness stats={STATS} />);
    expect(keys()).toEqual(['s1', 's2', 's3']);
    expect(list()?.getAttribute('data-chosen')).toBe('');
  });

  it('no tap: his history read late never reshuffles a list on screen (nothing shows until it is read)', () => {
    device.rows = [...SET];
    render(<Harness stats={null} />);
    // Not frozen yet (his history still being read): nothing on screen to move.
    expect(list()).toBeNull();
    const hidden = new Map<string, SentenceStats>([['s1', { hidden: { at: 1, reason: 'too_hard' } } as unknown as SentenceStats]]);
    device.rows = [CARD_LATE, ...SET];
    render(<Harness stats={hidden} />);
    expect(keys()).toEqual(['clue:n1', 's2', 's3']);
    // Frozen now: later rows wait for the next showing.
    device.rows = [CARD_LATE, ...SET, TOP_UP];
    render(<Harness stats={hidden} />);
    expect(keys()).toEqual(['clue:n1', 's2', 's3']);
  });

  it('the rows re-read mid-showing (a synced note field): the list stays on screen', () => {
    device.rows = [...SET];
    render(<Harness stats={STATS} />);
    device.rows = null;
    render(<Harness stats={STATS} />);
    expect(keys()).toEqual(['s1', 's2', 's3']);
  });

  it('a resumed card shows the list it showed, in that order, and reports the keys for the resume point', () => {
    device.rows = [CARD_LATE, ...SET, TOP_UP];
    let reported: string[] | null = null;
    render(<Harness stats={STATS} restoredShown={['s2', 's1']} onShown={(k) => { reported = k; }} />);
    expect(keys()).toEqual(['s2', 's1']);
    expect(reported).toEqual(['s2', 's1']);
  });
});
