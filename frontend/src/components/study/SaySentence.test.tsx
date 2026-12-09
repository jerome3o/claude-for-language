/**
 * 🎤 Say it in a sentence on the listening card's answer side (docs/STUDY_SESSION.md "Say it in a sentence (the
 * listening card)"): a take with the word in a sentence gets "You said" + Jev's instant read (a router: clean / flagged /
 * unsure), the word alone or without it a quiet line — re-record as often as he likes; practice only, so nothing about
 * the card changes; offline the button says "Needs a connection".
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { InstantSignals } from '@shared/instant-feedback/instant';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface FakeDictation {
  surface: string;
  land: (text: string) => void;
  fail: (failure: 'failed' | 'empty') => void;
}
const fakes = vi.hoisted(() => ({ list: [] as FakeDictation[], blocked: null as string | null }));
vi.mock('../../hooks/useVoiceDictation', async () => {
  const React = await import('react');
  return {
    useVoiceDictation: (opts: { surface: string; onSubmit: (a: { text: string; source: string; transcript: string | null; via?: string }) => void }) => {
      const [phase, setPhase] = React.useState<string>('idle');
      const [failure, setFailure] = React.useState<string | null>(null);
      const latest = React.useRef(opts);
      latest.current = opts;
      const fake = React.useRef<FakeDictation | null>(null);
      if (!fake.current) {
        fake.current = {
          surface: opts.surface,
          land: (t) => { setPhase('idle'); latest.current.onSubmit({ text: t, source: 'spoken', transcript: t, via: 'live' }); },
          fail: (f) => { setPhase('failed'); setFailure(f); },
        };
        fakes.list.push(fake.current);
      }
      return {
        state: { mode: 'voice', phase, failure, blocked: fakes.blocked },
        finalText: '', partialText: '', listening: phase === 'listening', busy: false, level: 0,
        say: () => { setPhase('listening'); setFailure(null); },
        stop: () => setPhase('finishing'),
        cancel: () => setPhase('idle'),
        retake: vi.fn(), retryUpload: vi.fn(), edit: vi.fn(), type: vi.fn(), submit: vi.fn(), canSubmit: false, reset: vi.fn(),
      };
    },
  };
});

const track = vi.fn();
vi.mock('../../services/analytics', () => ({ track: (...a: unknown[]) => track(...a), trackError: vi.fn() }));
// The instant read: POST /api/instant-feedback (the app memoises one request per sentence), answered by the test.
const instant = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>>, signals: null as InstantSignals | null }));
const realFetch = globalThis.fetch;
beforeAll(async () => {
  const { instantRoute } = await import('@shared/instant-feedback/instant');
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/api/instant-feedback')) {
      instant.calls.push(JSON.parse(String(init?.body)));
      if (!instant.signals) return new Response('{}', { status: 503 });
      return new Response(JSON.stringify({ result: instantRoute(instant.signals), cached: false, ms: 1 }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  // The first import is slow (the component's tree).
  await import('./SaySentence');
}, 30_000);
afterAll(() => { globalThis.fetch = realFetch; });
vi.mock('../coach/PractiseSentence', () => ({ PractiseSentence: () => null }));

const CLEAN: InstantSignals = { meaning: 'yes', p_meaning_yes: 0.96, understandable: 4, natural: 4, errors: 'none', p_better: 0.06 };

let host: HTMLDivElement;
let root: Root;
const q = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

beforeEach(async () => {
  fakes.list.length = 0;
  fakes.blocked = null;
  instant.calls.length = 0;
  instant.signals = CLEAN;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  track.mockClear();
  (await import('../../services/saySentenceLog')).resetSaySentenceLog();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function render(extra: { online?: boolean; onStart?: () => void; exampleSentences?: string[] | null; where?: 'session' | 'homework' } = {}) {
  const { SaySentence } = await import('./SaySentence');
  act(() => root.render(
    <SaySentence
      cardId="c1"
      cardType="audio_to_hanzi"
      word="银行"
      pinyin="yínháng"
      english="bank"
      alternatives={[]}
      exampleSentences={extra.exampleSentences === undefined ? ['我去银行取钱。'] : extra.exampleSentences}
      online={extra.online ?? true}
      where={extra.where ?? 'session'}
      onStart={extra.onStart}
      onCoach={vi.fn()}
    />,
  ));
}
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

describe('🎤 Say it in a sentence', () => {
  it('a small practice button on the answer side', async () => {
    await render();
    expect(q('say-sentence-mic')!.textContent).toContain('Say it — the word or a sentence');
    expect(q('say-sentence-note')!.textContent).toContain('the card isn’t rated');
    expect(fakes.list[0].surface).toBe('listen_sentence');
  });

  it('a sentence with the word → "You said" + the instant read (clean), counted once', async () => {
    const onStart = vi.fn();
    await render({ onStart });
    act(() => q('say-sentence-mic')!.click());
    expect(onStart).toHaveBeenCalled();
    expect(q('say-sentence-live')!.textContent).toContain('Listening… say 银行, or a sentence with it');
    act(() => fakes.list[0].land('我每天都去银行。'));
    await flush();
    expect(q('say-sentence')!.dataset.kind).toBe('sentence');
    expect(q('say-sentence-result')).not.toBeNull();
    expect(instant.calls).toHaveLength(1);
    expect(instant.calls[0]).toMatchObject({ surface: 'read_sentence', input: 'spoken', words: ['银行'] });
    expect(q('say-sentence')!.dataset.outcome).toBe('clean');
    expect(q('instant-feedback')!.dataset.route).toBe('clean');
    expect(track).toHaveBeenCalledWith('study.sentence_practice', { card_type: 'audio_to_hanzi', outcome: 'clean', attempt_n: 1 });
    expect(track.mock.calls.filter((c) => c[0] === 'study.sentence_practice')).toHaveLength(1);
    const { practisedNaturally } = await import('../../services/saySentenceLog');
    expect(practisedNaturally('c1')).toBe(true);
    expect(q('say-sentence-mic')!.textContent).toContain('Say it again');
  });

  it('flagged: the read says so; a re-record replaces it and counts as the next attempt', async () => {
    instant.signals = { ...CLEAN, natural: 2, p_better: 0.85 };
    await render({ where: 'homework' });
    act(() => q('say-sentence-mic')!.click());
    act(() => fakes.list[0].land('银行我去了明天。'));
    await flush();
    expect(q('say-sentence')!.dataset.outcome).toBe('flagged');
    expect(q('instant-feedback')!.dataset.route).toBe('flagged');
    expect(track).toHaveBeenCalledWith('study.sentence_practice', { card_type: 'audio_to_hanzi', outcome: 'flagged', attempt_n: 1, where: 'homework' });
    const { practisedNaturally } = await import('../../services/saySentenceLog');
    expect(practisedNaturally('c1')).toBe(false);
    // Again: the old result goes, the new take is read.
    instant.signals = CLEAN;
    act(() => q('say-sentence-mic')!.click());
    expect(q('say-sentence-result')).toBeNull();
    act(() => fakes.list[0].land('我明天去银行。'));
    await flush();
    expect(q('say-sentence')!.dataset.outcome).toBe('clean');
    expect(track).toHaveBeenLastCalledWith('study.sentence_practice', expect.objectContaining({ outcome: 'clean', attempt_n: 2 }));
  });

  it('one of the note\'s examples said → clean with no read', async () => {
    await render();
    act(() => q('say-sentence-mic')!.click());
    act(() => fakes.list[0].land('我去银行取钱。'));
    await flush();
    expect(q('say-sentence')!.dataset.outcome).toBe('clean');
    expect(instant.calls).toHaveLength(0);
  });

  it('without the word: a quiet "Doesn\'t use 银行 yet", no read', async () => {
    await render();
    act(() => q('say-sentence-mic')!.click());
    act(() => fakes.list[0].land('我去商店买东西。'));
    await flush();
    expect(q('say-sentence-hint')!.textContent).toBe('Doesn’t use 银行 yet');
    expect(q('say-sentence-result')!.dataset.state).toBe('no_word');
    expect(q('instant-feedback')).toBeNull();
    expect(instant.calls).toHaveLength(0);
    expect(track).toHaveBeenCalledWith('study.sentence_practice', expect.objectContaining({ outcome: 'no_word', attempt_n: 1 }));
  });

  it('the word on its own: "You said" with its pronunciation against the card — no read', async () => {
    await render();
    act(() => q('say-sentence-mic')!.click());
    act(() => fakes.list[0].land('银行'));
    await flush();
    expect(q('say-sentence')!.dataset.kind).toBe('word');
    expect(q('say-sentence-result')!.dataset.state).toBe('match');
    expect(q('say-sentence-hint')).toBeNull();
    expect(instant.calls).toHaveLength(0);
    expect(track).toHaveBeenLastCalledWith('study.sentence_practice', expect.objectContaining({ outcome: 'word_right', attempt_n: 1 }));
    // Said wrong: the diff shows it, still practice.
    act(() => q('say-sentence-mic')!.click());
    act(() => fakes.list[0].land('很好'));
    await flush();
    expect(q('say-sentence')!.dataset.kind).toBe('word');
    expect(q('say-sentence-result')!.dataset.state).toBe('wrong');
    expect(track).toHaveBeenLastCalledWith('study.sentence_practice', expect.objectContaining({ outcome: 'word_wrong', attempt_n: 2 }));
  });

  it('no read to be had → failed (still practice, nothing else happens)', async () => {
    instant.signals = null;
    await render();
    act(() => q('say-sentence-mic')!.click());
    act(() => fakes.list[0].land('他在银行工作了十年。'));
    await flush();
    expect(q('say-sentence')!.dataset.outcome).toBe('failed');
    expect(track).toHaveBeenCalledWith('study.sentence_practice', expect.objectContaining({ outcome: 'failed' }));
  });

  it('a take that heard nothing says so and counts as failed', async () => {
    await render();
    act(() => q('say-sentence-mic')!.click());
    act(() => fakes.list[0].fail('empty'));
    expect(q('say-sentence-empty')).not.toBeNull();
    expect(track).toHaveBeenCalledWith('study.sentence_practice', expect.objectContaining({ outcome: 'failed', attempt_n: 1 }));
  });

  it('offline: dimmed, "Needs a connection", and a tap does nothing', async () => {
    await render({ online: false });
    const mic = q('say-sentence-mic')!;
    expect(mic.getAttribute('aria-disabled')).toBe('true');
    expect(q('say-sentence-note')!.textContent).toBe('Needs a connection');
    act(() => mic.click());
    expect(q('say-sentence-live')).toBeNull();
    expect(q('say-sentence')!.dataset.phase).toBe('idle');
  });
});
