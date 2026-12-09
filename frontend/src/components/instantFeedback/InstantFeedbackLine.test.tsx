/**
 * The instant-feedback line (docs/INSTANT_FEEDBACK.md): nothing wrong (quiet) → nothing at all; flagged / Mostly clear →
 * the small pill, the better version made AUTOMATICALLY (spinner → ✨ + the grey hanzi line; tap → the compact detail
 * with ▶ + 🎤 Say it and "Open in Coach ›"); nothing to change / failed / offline → the pill alone; no big buttons;
 * nothing at all when there is no read. And the read card's "✓ Used in a sentence".
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { instantRoute, type InstantSignals } from '@shared/instant-feedback';

vi.mock('../coach/PractiseSentence', () => ({
  PractiseSentence: ({ hanzi }: { hanzi: string }) => <div data-testid="instant-fix-practise">{hanzi}</div>,
}));
const betterCall = vi.fn();
vi.mock('../../api/lessonPractice', () => ({ autoBetterSentence: (...args: unknown[]) => betterCall(...args) }));
const track = vi.fn();
vi.mock('../../services/analytics', () => ({ track: (...args: unknown[]) => track(...args) }));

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
  betterCall.mockReset();
  track.mockReset();
});
const q = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

const CLEAN: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.95, understandable: 4, natural: 4, errors: 'none', p_better: 0.05 };
const done = (s: InstantSignals): InstantState => ({ status: 'done', response: { result: instantRoute(s), cached: false, ms: 90 } });
const FIX = { words: ['银行'], task: 'Use 银行 (bank) in a sentence of your own.', input: 'spoken' as const };
const BETTER = { hanzi: '我明天去银行。', pinyin: 'Wǒ míngtiān qù yínháng.', english: 'I’m going to the bank tomorrow.', why: 'Time goes before the verb.' };
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
/** A promise the test resolves itself (to see the spinner first). */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('InstantFeedbackLine', () => {
  it('quiet (clean, or unsure but fully clear): nothing shown — no chip, no better version, no Coach', () => {
    for (const signals of [CLEAN, { ...CLEAN, p_better: 0.3 }]) {
      const el = render(<InstantFeedbackLine surface="read_sentence" state={done(signals)} sentence="它是一个内心强大的人" fix={FIX} onCoach={() => {}} allowFinal />);
      const line = q(el, 'instant-feedback')!;
      expect(line.dataset.quiet).toBe('true');
      expect(line.hidden).toBe(true);
      expect(el.textContent).toBe('');
      expect(el.querySelector('[data-testid^="instant-chip"]')).toBeNull();
      expect(q(el, 'instant-coach')).toBeNull();
      act(() => root?.unmount());
    }
    expect(betterCall).not.toHaveBeenCalled();
  });

  it('flagged: the better version is made automatically — spinner on the pill → ✨ + the grey hanzi line; no big buttons', async () => {
    const d = deferred<unknown>();
    betterCall.mockReturnValue(d.promise);
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, natural: 2, p_better: 0.85 })} sentence="银行我去了明天" fix={FIX} onCoach={() => {}} where="homework" />);
    expect(betterCall).toHaveBeenCalledWith(['银行'], FIX.task, '银行我去了明天', 'spoken', 'a native speaker would say it more naturally');
    const line = q(el, 'instant-feedback')!;
    expect(line.dataset.better).toBe('loading');
    expect(q(el, 'instant-better-spinner')).not.toBeNull();
    expect(q(el, 'instant-chip-more_natural')!.textContent).toBe('Could be more natural');
    expect(q(el, 'instant-better-line')).toBeNull();
    // The two big buttons are gone for good.
    expect(q(el, 'instant-say-better')).toBeNull();
    expect(el.querySelector('.instant-action')).toBeNull();
    expect(q(el, 'instant-coach')).toBeNull();
    await act(async () => { d.resolve({ status: 'ready', fix: BETTER, cached: false }); });
    expect(line.dataset.better).toBe('ready');
    expect(q(el, 'instant-better-spinner')).toBeNull();
    expect(q(el, 'instant-chip-more_natural')!.textContent).toBe('✨Could be more natural');
    expect(q(el, 'instant-better-line')!.textContent).toBe('我明天去银行。');
    expect(q(el, 'instant-fix')).toBeNull();
    expect(track).toHaveBeenCalledWith('feedback.instant_better_auto', expect.objectContaining({ surface: 'read_sentence', outcome: 'flagged', result: 'ready', where: 'homework' }));
  });

  it('tap the grey line (or the pill) → the compact detail: hanzi, pinyin, English, why, ▶ + 🎤 Say it, "Open in Coach ›"; tap again collapses', async () => {
    betterCall.mockResolvedValue({ status: 'ready', fix: BETTER, cached: true });
    const onCoach = vi.fn();
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, p_better: 0.9 })} sentence="银行我去了明天" fix={FIX} onCoach={onCoach} />);
    await settle();
    act(() => q(el, 'instant-better-line')!.click());
    expect(q(el, 'instant-feedback')!.dataset.open).toBe('true');
    expect(q(el, 'instant-better-line')).toBeNull();
    expect(q(el, 'instant-fix-hanzi')!.textContent).toBe('我明天去银行。');
    expect(q(el, 'instant-fix')!.textContent).toContain('Wǒ míngtiān qù yínháng.');
    expect(q(el, 'instant-fix')!.textContent).toContain('I’m going to the bank tomorrow.');
    expect(q(el, 'instant-fix-why')!.textContent).toBe('Time goes before the verb.');
    expect(q(el, 'instant-fix-practise')!.textContent).toBe('我明天去银行。');
    expect(track).toHaveBeenCalledWith('feedback.instant_better_open', expect.objectContaining({ surface: 'read_sentence' }));
    const coach = q(el, 'instant-coach')!;
    expect(coach.textContent).toBe('Open in Coach ›');
    act(() => coach.click());
    expect(onCoach).toHaveBeenCalledWith('银行我去了明天');
    // The pill collapses it again.
    act(() => q(el, 'instant-pill')!.click());
    expect(q(el, 'instant-fix')).toBeNull();
    expect(q(el, 'instant-better-line')).not.toBeNull();
    act(() => q(el, 'instant-pill')!.click());
    expect(q(el, 'instant-fix')).not.toBeNull();
  });

  it('unsure with a small slip: Mostly clear makes the better version too', async () => {
    betterCall.mockResolvedValue({ status: 'ready', fix: { hanzi: '我去银行取钱了。' }, cached: false });
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, errors: 'minor', p_better: 0.3 })} sentence="我去了银行取钱" fix={FIX} onCoach={() => {}} allowFinal />);
    expect(q(el, 'instant-feedback')!.dataset.route).toBe('unsure');
    await settle();
    expect(q(el, 'instant-chip-mostly_clear')!.textContent).toBe('✨Mostly clear');
    expect(q(el, 'instant-better-line')!.textContent).toBe('我去银行取钱了。');
  });

  it('nothing to change: the pill alone (≈ back), no grey line, no noise', async () => {
    betterCall.mockResolvedValue({ status: 'same', cached: false });
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, p_better: 0.9 })} sentence="银行我去了" fix={FIX} onCoach={() => {}} />);
    await settle();
    expect(q(el, 'instant-feedback')!.dataset.better).toBe('same');
    expect(q(el, 'instant-chip-more_natural')!.textContent).toBe('≈Could be more natural');
    expect(q(el, 'instant-better-line')).toBeNull();
    expect(q(el, 'instant-better-spinner')).toBeNull();
    expect(el.textContent).toBe('≈Could be more natural');
  });

  it('a failed rewrite: the pill alone, no spinner left, no error; a tap on it opens the chip\'s own reason + the Coach link', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ reason: 'Time words go before the verb.', cached: false }), { status: 200 });
    }) as typeof fetch;
    try {
      const request = { surface: 'read_sentence' as const, answer: '银行我去了', input: 'spoken' as const, words: ['银行'], task: FIX.task };
      betterCall.mockRejectedValue(new Error('busy'));
      const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, p_better: 0.9 })} sentence="银行我去了" fix={FIX} onCoach={() => {}} reasonRequest={request} />);
      await settle();
      expect(q(el, 'instant-feedback')!.dataset.better).toBe('failed');
      expect(q(el, 'instant-better-spinner')).toBeNull();
      expect(el.textContent).toBe('≈Could be more natural');
      expect(calls).toHaveLength(0);
      await act(async () => { q(el, 'instant-pill')!.click(); });
      await settle();
      expect(q(el, 'instant-pill-reason')!.textContent).toBe('Time words go before the verb.');
      expect(calls[0]).toMatchObject({ surface: 'read_sentence', answer: '银行我去了', pill: 'more_natural' });
      expect(q(el, 'instant-coach')!.textContent).toBe('Open in Coach ›');
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('offline: nothing asked, the pill alone', () => {
    const el = render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, p_better: 0.9 })} sentence="银行我去了" fix={FIX} onCoach={() => {}} online={false} />);
    expect(betterCall).not.toHaveBeenCalled();
    expect(q(el, 'instant-better-spinner')).toBeNull();
    expect(q(el, 'instant-pill')!.tagName).toBe('SPAN');
  });

  it('while Claude checks the same answer: chips only — no automatic rewrite', () => {
    const el = render(<InstantFeedbackLine surface="translate" state={done({ ...CLEAN, p_better: 0.9 })} sentence="银行我去了" fix={FIX} claudeChecking />);
    expect(betterCall).not.toHaveBeenCalled();
    expect(q(el, 'instant-chip-more_natural')).not.toBeNull();
  });

  it('no fix request (the surface can\'t rewrite): nothing asked', () => {
    render(<InstantFeedbackLine surface="read_sentence" state={done({ ...CLEAN, p_better: 0.9 })} sentence="银行我去了" />);
    expect(betterCall).not.toHaveBeenCalled();
  });

  it('nothing when there is no read; dots while it comes', () => {
    expect(render(<InstantFeedbackLine surface="read_sentence" state={{ status: 'none' }} sentence="x" />).textContent).toBe('');
    act(() => root?.unmount());
    const el = render(<InstantFeedbackLine surface="read_sentence" state={{ status: 'loading' }} sentence="x" />);
    expect(q(el, 'instant-feedback')!.dataset.route).toBe('loading');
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
