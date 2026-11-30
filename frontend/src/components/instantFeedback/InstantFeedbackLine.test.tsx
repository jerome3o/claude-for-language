/**
 * The instant-feedback line (docs/INSTANT_FEEDBACK.md): nothing wrong (quiet) → nothing at all; flagged → its chips +
 * ✨ Say it better + Open in Coach; unsure with a slip → Mostly clear + both; Say it better shows Claude's minimal rewrite with its why and ▶ + 🎤 Say it;
 * nothing at all when there is no read. And the read card's "✓ Used in a sentence".
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { instantRoute, type InstantSignals } from '@shared/instant-feedback';

vi.mock('../coach/PractiseSentence', () => ({
  PractiseSentence: ({ hanzi }: { hanzi: string }) => <div data-testid="instant-fix-practise">{hanzi}</div>,
}));
const fix = vi.fn();
vi.mock('../../api/lessonPractice', () => ({ fixMadeSentence: (...args: unknown[]) => fix(...args) }));
vi.mock('../../services/analytics', () => ({ track: vi.fn() }));

import { InstantFeedbackLine, type InstantState } from './InstantFeedbackLine';
import { YouSaid, YouSaidRow } from '../study/YouSaid';
import type { SentenceTone } from '@shared/instant-feedback';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
function render(node: React.ReactNode): HTMLElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  fix.mockReset();
});
const q = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

const CLEAN: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 };
const done = (s: InstantSignals): InstantState => ({ status: 'done', response: { result: instantRoute(s), cached: false, ms: 90 } });
const FIX = { words: ['银行'], task: 'Use 银行 (bank) in a sentence of your own.', input: 'spoken' as const };

describe('InstantFeedbackLine', () => {
  it('quiet (clean, or unsure but fully clear): nothing shown — no chip, no Say it better, no Coach', () => {
    for (const signals of [CLEAN, { ...CLEAN, p_better: 0.3 }]) {
      const el = render(<InstantFeedbackLine surface="read_sentence" state={done(signals)} sentence="它是一个内心强大的人" fix={FIX} onCoach={() => {}} allowFinal />);
      const line = q(el, 'instant-feedback')!;
      expect(line.dataset.quiet).toBe('true');
      expect(line.hidden).toBe(true);
      expect(el.textContent).toBe('');
      expect(el.querySelector('[data-testid^="instant-chip"]')).toBeNull();
      expect(q(el, 'instant-say-better')).toBeNull();
      expect(q(el, 'instant-coach')).toBeNull();
      act(() => root?.unmount());
    }
  });

  it('unsure with a small slip: Mostly clear + ✨ Say it better + Open in Coach', () => {
    const onCoach = vi.fn();
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, errors: 'minor', p_better: 0.3 })} sentence="我去了银行取钱" fix={FIX} onCoach={onCoach} allowFinal />);
    expect(q(el, 'instant-feedback')!.dataset.route).toBe('unsure');
    expect(q(el, 'instant-chip-mostly_clear')!.textContent).toBe('Mostly clear');
    expect(q(el, 'instant-chip-clear')).toBeNull();
    expect(q(el, 'instant-say-better')).not.toBeNull();
    act(() => q(el, 'instant-coach')!.click());
    expect(onCoach).toHaveBeenCalledWith('我去了银行取钱');
  });

  it('flagged: the flag chips, then ✨ Say it better → the rewrite with why and ▶ + 🎤 Say it', async () => {
    fix.mockResolvedValue({ fix: { hanzi: '我明天去银行。', pinyin: 'Wǒ míngtiān qù yínháng.', english: 'I’m going to the bank tomorrow.', why: 'Time goes before the verb.' }, cached: false });
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, natural: 2, p_better: 0.85 })} sentence="银行我去了明天" fix={FIX} onCoach={() => {}} />);
    expect(q(el, 'instant-chip-more_natural')!.textContent).toBe('≈Could be more natural');
    expect(q(el, 'instant-coach')).not.toBeNull();
    await act(async () => { q(el, 'instant-say-better')!.click(); });
    expect(fix).toHaveBeenCalledWith(['银行'], FIX.task, '银行我去了明天', 'spoken', 'a native speaker would say it more naturally');
    expect(q(el, 'instant-fix-hanzi')!.textContent).toBe('我明天去银行。');
    expect(q(el, 'instant-fix-why')!.textContent).toBe('Time goes before the verb.');
    expect(q(el, 'instant-fix-practise')!.textContent).toBe('我明天去银行。');
    expect(q(el, 'instant-say-better')).toBeNull();
  });

  it('a failed rewrite says so and still offers the Coach', async () => {
    fix.mockRejectedValue(new Error('busy'));
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, errors: 'serious' })} sentence="我乱银行" fix={FIX} onCoach={() => {}} />);
    await act(async () => { q(el, 'instant-say-better')!.click(); });
    expect(q(el, 'instant-fix-failed')).not.toBeNull();
  });

  it('nothing when there is no read; dots while it comes', () => {
    expect(render(<InstantFeedbackLine surface="read_sentence" state={{ status: 'none' }} sentence="x" />).textContent).toBe('');
    act(() => root?.unmount());
    const el = render(<InstantFeedbackLine surface="read_sentence" state={{ status: 'loading' }} sentence="x" />);
    expect(q(el, 'instant-feedback')!.dataset.route).toBe('loading');
  });

  it('the chips are plain labels; ONE ✨ Say it better card — and only when the rewrite fails, the top chip\'s reason is its why', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ reason: 'Time words go before the verb.', cached: false }), { status: 200 });
    }) as typeof fetch;
    try {
      const request = { surface: 'read_sentence' as const, answer: '银行我去了', input: 'spoken' as const, words: ['银行'], task: FIX.task };
      fix.mockRejectedValue(new Error('busy'));
      const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, p_better: 0.9 })} sentence="银行我去了" fix={FIX} onCoach={() => {}} reasonRequest={request} />);
      expect(q(el, 'instant-chip-more_natural')!.tagName).toBe('SPAN');
      expect(calls).toHaveLength(0);
      await act(async () => { q(el, 'instant-say-better')!.click(); });
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(q(el, 'instant-fix-failed')).not.toBeNull();
      expect(q(el, 'instant-pill-reason')!.textContent).toBe('Time words go before the verb.');
      expect(calls[0]).toMatchObject({ surface: 'read_sentence', answer: '银行我去了', pill: 'more_natural' });
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('a rewrite that lands: its own why only, no reason box', async () => {
    fix.mockResolvedValue({ fix: { hanzi: '我明天去银行。', pinyin: '', english: '', why: 'Time goes before the verb.' }, cached: false });
    const request = { surface: 'read_sentence' as const, answer: '银行我去了', input: 'spoken' as const, words: ['银行'], task: FIX.task };
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, p_better: 0.9 })} sentence="银行我去了" fix={FIX} onCoach={() => {}} reasonRequest={request} />);
    await act(async () => { q(el, 'instant-say-better')!.click(); });
    expect(q(el, 'instant-fix-why')!.textContent).toBe('Time goes before the verb.');
    expect(q(el, 'instant-pill-reason')).toBeNull();
    expect(q(el, 'instant-coach')).not.toBeNull();
  });

  it('no Say it better offline', () => {
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, p_better: 0.9 })} sentence="银行我去了" fix={FIX} onCoach={() => {}} online={false} />);
    expect(q(el, 'instant-say-better')).toBeNull();
    expect(q(el, 'instant-coach')).not.toBeNull();
  });
});

describe('YouSaid: the word used in a sentence', () => {
  it('✓ Used in a sentence instead of ≈ Contains the answer, no ✎, the footer inside', () => {
    const el = render(<YouSaid hanzi="我去银行取钱" pinyin="wǒ qù yín háng qǔ qián" isMatch={false} containsExpected sentence onCoach={() => {}} footer={<span data-testid="the-footer" />} />);
    const box = q(el, 'you-said')!;
    expect(box.dataset.state).toBe('sentence');
    expect(q(el, 'you-said-verdict')!.textContent).toBe('Used in a sentence');
    expect(q(el, 'you-said-coach')).toBeNull();
    expect(q(el, 'the-footer')).not.toBeNull();
  });

  it('the sentence\'s own tone: the box takes its colour, the word a green pill (✓ 方面)', () => {
    const cases: Array<[SentenceTone, string, string, string]> = [
      ['right', 'sentence', 'check', 'Good sentence'],
      ['close', 'contains', 'approx', 'Sentence could be better'],
      ['wrong', 'miss', 'close', 'Sentence unclear'],
      ['checking', 'pending', 'checking', 'Checking the sentence…'],
      ['unknown', 'neutral', 'none', 'Used in a sentence'],
    ];
    for (const [tone, cls, icon, words] of cases) {
      const el = render(<YouSaid hanzi="学习方面他很聪明" pinyin="xuéxí fāngmiàn tā hěn cōngmíng" isMatch={false} containsExpected sentence expected="方面" sentenceTone={tone} />);
      const box = q(el, 'you-said')!;
      expect(box.dataset.sentenceTone).toBe(tone);
      expect(box.className).toContain(`you-said--${cls}`);
      expect(q(el, 'you-said-word')!.textContent).toBe('✓ 方面');
      expect(q(el, 'you-said-verdict')!.dataset.icon).toBe(icon);
      expect(q(el, 'you-said-verdict')!.textContent).toBe(words);
      act(() => root?.unmount());
    }
    const ex = render(<YouSaid hanzi="他在学习方面很聪明" pinyin="" isMatch={false} containsExpected sentence expected="方面" sentenceTone="right" sentenceExample />);
    expect(q(ex, 'you-said-verdict')!.textContent).toBe('Matches the example');
  });

  it('YouSaidRow (English → 汉字): the same tones on the compact row', () => {
    const el = render(<YouSaidRow transcript="学习方面他很聪明" correct="方面" verdict="contains" sentence sentenceTone="close" />);
    const row = q(el, 'spoken-result')!;
    expect(row.dataset.state).toBe('sentence');
    expect(row.dataset.sentenceTone).toBe('close');
    expect(row.className).toContain('spoken-result--tone-close');
    expect(q(el, 'you-said-word')!.textContent).toBe('✓ 方面');
    expect(q(el, 'spoken-result-chip')!.textContent).toBe('Sentence could be better');
    expect(q(el, 'spoken-result-label')!.textContent).toContain('✓ 方面 — Sentence could be better');
  });
});
