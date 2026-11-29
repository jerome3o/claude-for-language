/**
 * The instant-feedback line (docs/INSTANT_FEEDBACK.md): clean → ✓ Natural + a small 💬 Coach pill; flagged → its chips +
 * ✨ Say it better + Open in Coach; Say it better shows Claude's minimal rewrite with its why and ▶ + 🎤 Say it;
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
import { YouSaid } from '../study/YouSaid';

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
  it('clean: ✓ Natural, no Say it better, a small 💬 Coach pill to the Coach', () => {
    const onCoach = vi.fn();
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done(CLEAN)} sentence="我去银行取钱" fix={FIX} onCoach={onCoach} allowFinal />);
    expect(q(el, 'instant-feedback')!.dataset.route).toBe('clean');
    expect(q(el, 'instant-feedback')!.dataset.final).toBe('true');
    expect(q(el, 'instant-chip-natural')!.textContent).toBe('✓Natural');
    expect(q(el, 'instant-say-better')).toBeNull();
    expect(q(el, 'instant-coach-pill')!.textContent).toBe('💬 Coach');
    act(() => q(el, 'instant-coach-pill')!.click());
    expect(onCoach).toHaveBeenCalledWith('我去银行取钱');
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
});
