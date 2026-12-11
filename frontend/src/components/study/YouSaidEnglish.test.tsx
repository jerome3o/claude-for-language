/**
 * "You said" in English (docs/STUDY_SESSION.md "You said in English"): the EN chip on a sentence take only, the
 * background request as soon as the take shows, a tap shows the line at once (and the choice is remembered on the
 * device), "Could also mean …" only when the server gave one, the offline line, a failed request retried, words that
 * open the explorer.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { YouSaid, YouSaidRow } from './YouSaid';
import { clearYouSaidEnglishMemo } from '../../api/youSaidEnglish';
import { resetYouSaidEnglishPref } from '../../services/youSaidEnglishPref';
import { YOU_SAID_EN_OFFLINE, YOU_SAID_EN_PREF_KEY } from '@shared/study/youSaidEnglish';

const tracked = vi.hoisted(() => [] as Array<[string, Record<string, unknown>]>);
vi.mock('../../services/analytics', () => ({ track: (name: string, props: Record<string, unknown>) => { tracked.push([name, props]); } }));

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
const q = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  tracked.length = 0;
  clearYouSaidEnglishMemo();
  try { localStorage.removeItem(YOU_SAID_EN_PREF_KEY); } catch { /* none */ }
  resetYouSaidEnglishPref();
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ translation: 'This is my identity.', alternative: 'This is my status.', cached: false }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
});

const READ = { online: true, cardType: 'hanzi_to_meaning', surface: 'read' as const };

describe('YouSaid (read card) — EN', () => {
  it('a sentence: the EN chip, the translation asked for in the background, a tap shows it (remembered)', async () => {
    const el = render(<YouSaid hanzi="这是我的身份。" pinyin="zhè shì wǒ de shēnfèn" isMatch={false} containsExpected sentence sentenceTone="right" expected="身份" english={READ} />);
    const chip = q(el, 'you-said-en')!;
    expect(chip.textContent).toBe('EN');
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    expect(chip.getAttribute('aria-label')).toBe('Show what you said in English');
    // Asked for at once, before any tap.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/you-said\/english$/);
    expect(JSON.parse(init.body as string)).toEqual({ text: '这是我的身份。' });
    await flush();
    expect(q(el, 'you-said-en-line')).toBeNull();
    act(() => chip.click());
    expect(q(el, 'you-said-en-line')!.dataset.state).toBe('done');
    expect(q(el, 'you-said-en-text')!.textContent).toBe('“This is my identity.”');
    expect(q(el, 'you-said-en-also')!.textContent).toBe('Could also mean: This is my status.');
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem(YOU_SAID_EN_PREF_KEY)).toBe('1');
    expect(tracked).toEqual([['study.you_said_english', { card_type: 'hanzi_to_meaning', action: 'open', state: 'ready', surface: 'read' }]]);
    // Never the text in analytics.
    expect(JSON.stringify(tracked)).not.toContain('身份');
    // Tap again hides it.
    act(() => chip.click());
    expect(q(el, 'you-said-en-line')).toBeNull();
    expect(localStorage.getItem(YOU_SAID_EN_PREF_KEY)).toBe('0');
  });

  it('remembered on: the next sentence shows its English without a tap; one request per sentence', async () => {
    localStorage.setItem(YOU_SAID_EN_PREF_KEY, '1');
    resetYouSaidEnglishPref();
    const el = render(<YouSaid hanzi="这是我的身份。" pinyin="" isMatch={false} containsExpected sentence expected="身份" english={READ} />);
    expect(q(el, 'you-said-en-line')!.dataset.state).toBe('loading');
    await flush();
    expect(q(el, 'you-said-en-text')!.textContent).toBe('“This is my identity.”');
    act(() => root!.unmount());
    root = null;
    const again = render(<YouSaid hanzi="这是我的身份。" pinyin="" isMatch={false} containsExpected sentence expected="身份" english={READ} />);
    // The translation already here: shown at once, no second request.
    expect(q(again, 'you-said-en-line')!.dataset.state).toBe('done');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('the word alone: no EN chip, nothing asked', () => {
    const el = render(<YouSaid hanzi="身份" pinyin="shēnfèn" isMatch containsExpected={false} expected="身份" english={READ} />);
    expect(q(el, 'you-said-en')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('no `english` prop (other places): no chip', () => {
    const el = render(<YouSaid hanzi="这是我的身份。" pinyin="" isMatch={false} containsExpected sentence expected="身份" />);
    expect(q(el, 'you-said-en')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offline: "Translation needs a connection", nothing asked', () => {
    localStorage.setItem(YOU_SAID_EN_PREF_KEY, '1');
    resetYouSaidEnglishPref();
    const el = render(<YouSaid hanzi="这是我的身份。" pinyin="" isMatch={false} containsExpected sentence expected="身份" english={{ ...READ, online: false }} />);
    expect(q(el, 'you-said-en-line')!.dataset.state).toBe('offline');
    expect(q(el, 'you-said-en-line')!.textContent).toBe(YOU_SAID_EN_OFFLINE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failed request: a readable retry that asks again', async () => {
    localStorage.setItem(YOU_SAID_EN_PREF_KEY, '1');
    resetYouSaidEnglishPref();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Translation is busy right now — try again in a moment.', retryable: true }), { status: 503 }));
    const el = render(<YouSaid hanzi="这是我的身份。" pinyin="" isMatch={false} containsExpected sentence expected="身份" english={READ} />);
    await flush();
    const retry = q(el, 'you-said-en-retry')!;
    expect(retry.textContent).toBe('Couldn’t translate — tap to try again');
    act(() => retry.click());
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(q(el, 'you-said-en-text')!.textContent).toBe('“This is my identity.”');
  });

  it('a sentence\'s words are tappable (the explorer), the word alone is not', () => {
    const el = render(<YouSaid hanzi="这是我的身份。" pinyin="" isMatch={false} containsExpected sentence expected="身份" english={READ} />);
    expect(el.querySelectorAll('[data-testid="you-said-hanzi"] .you-said-tap').length).toBeGreaterThan(0);
    const word = render(<YouSaid hanzi="身份" pinyin="" isMatch containsExpected={false} expected="身份" english={READ} />);
    expect(word.querySelectorAll('[data-testid="you-said-hanzi"] .you-said-tap')).toHaveLength(0);
  });
});

describe('YouSaidRow (spoken answer / Say it) — EN', () => {
  it('a sentence: EN beside the chip, the line under it, characters tappable', async () => {
    const el = render(<YouSaidRow transcript="我每天都去银行。" correct="银行" verdict="contains" sentence sentenceTone="right" english={{ online: true, cardType: 'meaning_to_hanzi', surface: 'spoken' }} />);
    const chip = q(el, 'you-said-en')!;
    expect(chip).not.toBeNull();
    await flush();
    act(() => chip.click());
    expect(q(el, 'you-said-en-line')!.dataset.state).toBe('done');
    expect(tracked[0]).toEqual(['study.you_said_english', { card_type: 'meaning_to_hanzi', action: 'open', state: 'ready', surface: 'spoken' }]);
    expect(el.querySelectorAll('[data-testid="spoken-result-hanzi"] .you-said-tap').length).toBe(7);
  });

  it('the word alone: no chip', () => {
    const el = render(<YouSaidRow transcript="银行" correct="银行" verdict="correct" english={{ online: true, cardType: 'meaning_to_hanzi', surface: 'spoken' }} />);
    expect(q(el, 'you-said-en')).toBeNull();
  });

  it('the Sentence round (word ""): a short sentence take counts; a compact row without the transcript has none', () => {
    const el = render(<YouSaidRow transcript="我去银行。" correct="我去银行。" verdict="correct" compact={{ transcript: true, pinyin: false }} english={{ online: true, surface: 'sentence_round', word: '' }} />);
    expect(q(el, 'you-said-en')).not.toBeNull();
    const plain = render(<YouSaidRow transcript="我去银行。" correct="我去银行。" verdict="correct" compact={{ transcript: false, pinyin: false }} english={{ online: true, surface: 'sentence_round', word: '' }} />);
    expect(q(plain, 'you-said-en')).toBeNull();
  });
});
