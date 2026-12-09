/**
 * 🎧 Real voices rows (docs/REAL_VOICES.md): tap the text to read it all (Jerome, Dec 2026: "often it's hidden at the end
 * of a sentence somewhere … if I clicked on it … it would expand out so I could read the full thing"). Collapsed, a
 * match past the first two lines shows as a window around it; a tap on the Chinese or the English opens the row (the
 * whole line and its English), a second tap closes it; ▶, Word, ⋯ and the source link never toggle it.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RealVoiceMatch } from '@shared/real-voices';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LONG = '他大学毕业以后去北京的一家大医院上班，到现在已经五年了，他的工作态度一直很好，同事们都很喜欢他。';
const WINDOW = '…上班，到现在已经五年了，他的工作态度一直很好…';
const SHORT = '你的态度很好';

function match(id: string, text: string, word: string, english: string): RealVoiceMatch {
  const start = Array.from(text.slice(0, text.indexOf(word))).length;
  return {
    id,
    src: 'podcast:pe_1',
    kind: 'podcast',
    source_id: 'pe_1',
    title: 'Episode 3',
    label: 'Made-up Mandarin Chat',
    playable: 'clip',
    segment_count: 10,
    added_at: null,
    segment: { i: 4, start_ms: 60_000, end_ms: 66_000, text, pinyin: null, english, speaker: '1' },
    char_start: start,
    char_end: start + Array.from(word).length,
    word_start_ms: 63_000,
    word_end_ms: 63_600,
    approx: false,
    exact: true,
  };
}

const h = vi.hoisted(() => ({ matches: [] as unknown[], track: vi.fn(), play: vi.fn(async () => ({ cached: true })) }));

vi.mock('../../services/analytics', () => ({ track: h.track, trackError: vi.fn() }));
vi.mock('../../services/realVoices', () => ({
  cachedSearch: vi.fn(async () => ({ result: { query: '态度', matches: h.matches }, fresh: true })),
  searchRealVoices: vi.fn(async () => ({ query: '态度', matches: h.matches })),
  getSegments: vi.fn(async () => ({ source: {}, segments: [] })),
  OfflineError: class OfflineError extends Error {},
  playAroundClip: vi.fn(),
  playRealClip: h.play,
  readRealVoicesEnabled: () => true,
  REAL_VOICES_CHANGED: 'real-voices-changed',
  stopRealClip: vi.fn(),
}));

import { MemoryRouter } from 'react-router-dom';
import { RealVoicesSection } from './RealVoices';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  h.track.mockClear();
  h.play.mockClear();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
});

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 10)); });

async function render(matches: RealVoiceMatch[]) {
  h.matches = matches;
  container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container!);
    root.render(
      <MemoryRouter>
        <RealVoicesSection query="态度" where="card" />
      </MemoryRouter>,
    );
  });
  await tick();
  return [...container!.querySelectorAll<HTMLElement>('[data-testid="real-voice-row"]')];
}

const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const zh = (row: HTMLElement) => row.querySelector('.rv-zh')!.textContent;
const expandedOf = (row: HTMLElement) => row.querySelector('[data-testid="real-voice-text"]')!.getAttribute('data-expanded');

describe('RealVoiceRow: tap the text to read it all', () => {
  it('collapsed, a match past the first lines shows a window around it, marked', async () => {
    const [row] = await render([match('a', LONG, '态度', 'He graduated and went to work at a hospital; his attitude at work has always been good.')]);
    expect(zh(row)).toBe(WINDOW);
    expect(row.querySelector('mark')!.textContent).toBe('态度');
    const btn = row.querySelector('[data-testid="real-voice-expand"]')!;
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.tagName).toBe('BUTTON');
  });

  it('a tap on the Chinese opens it in full (still marked); a second tap closes it', async () => {
    const [row] = await render([match('a', LONG, '态度', 'His attitude at work has always been good.')]);
    await click(row.querySelector('.rv-zh')!);
    expect(expandedOf(row)).toBe('true');
    expect(zh(row)).toBe(LONG);
    expect(row.querySelector('mark')!.textContent).toBe('态度');
    expect(row.querySelector('[data-testid="real-voice-expand"]')!.getAttribute('aria-expanded')).toBe('true');
    expect(h.track).toHaveBeenCalledWith('real_voices.row_expand', { where: 'card' });
    await click(row.querySelector('.rv-zh')!);
    expect(expandedOf(row)).toBe('false');
    expect(zh(row)).toBe(WINDOW);
    expect(h.track.mock.calls.filter((c) => c[0] === 'real_voices.row_expand')).toHaveLength(1);
  });

  it('a tap on the English line opens it too', async () => {
    const [row] = await render([match('a', LONG, '态度', 'His attitude at work has always been good.')]);
    await click(row.querySelector('.rv-en')!);
    expect(expandedOf(row)).toBe('true');
  });

  it('▶, Word, ⋯ and the source link never toggle it', async () => {
    const [row] = await render([match('a', LONG, '态度', 'His attitude at work has always been good.')]);
    await click(row.querySelector('[data-testid="real-voice-play-sentence"]')!);
    await click(row.querySelector('[data-testid="real-voice-play-word"]')!);
    expect(h.play).toHaveBeenCalledTimes(2);
    await click(row.querySelector('[data-testid="real-voice-menu"]')!);
    expect(row.querySelector('[data-testid="real-voice-menu-list"]')).not.toBeNull();
    expect(expandedOf(row)).toBe('false');
    const link = row.querySelector('[data-testid="real-voice-source-link"]') as HTMLAnchorElement;
    link.addEventListener('click', (e) => e.preventDefault());
    await click(link);
    expect(expandedOf(row)).toBe('false');
  });

  it('each row opens on its own; a short line that shows whole has nothing to open', async () => {
    const rows = await render([match('a', LONG, '态度', 'One.'), match('b', LONG, '工作', 'Two.'), match('c', SHORT, '态度', 'Your attitude is good.')]);
    await click(rows[0].querySelector('.rv-zh')!);
    expect(expandedOf(rows[0])).toBe('true');
    expect(expandedOf(rows[1])).toBe('false');
    expect(rows[2].querySelector('[data-testid="real-voice-expand"]')).toBeNull();
    expect(zh(rows[2])).toBe(SHORT);
    await click(rows[2].querySelector('.rv-zh')!);
    expect(expandedOf(rows[2])).toBe('false');
  });
});
