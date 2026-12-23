/**
 * The Sentence round (docs/STUDY_SESSION.md "Sentence round"; shared/study/sentenceRound.ts): four
 * exercises from the card's sentences — read / translate alternating, the translate ones' Chinese and
 * ▶ only once answered — any two right finish it (the answer opens), a miss offers Try again, Skip
 * always goes to the answer and says the gate still applies there.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { passRoundDoneCheer } from '@shared/homework/pass-angles';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface FakeDictation {
  surface: string;
  land: (text: string) => void;
  fail: (failure: 'failed' | 'empty') => void;
  stop: ReturnType<typeof vi.fn>;
}
const fakes = vi.hoisted(() => ({ list: [] as FakeDictation[], blocked: null as string | null }));
vi.mock('../../hooks/useVoiceDictation', async () => {
  const React = await import('react');
  // The real hook reports its take to the app-wide take lock (what holds the round's footer while it records).
  const { useReportTake } = await import('../voice/TakeLock');
  return {
    useVoiceDictation: (opts: { surface: string; onSubmit: (a: { text: string; source: string; transcript: string | null }) => void }) => {
      const [phase, setPhase] = React.useState<string>('idle');
      const [failure, setFailure] = React.useState<string | null>(null);
      const latest = React.useRef(opts);
      latest.current = opts;
      const fake = React.useRef<FakeDictation | null>(null);
      const stop = React.useRef(vi.fn(() => setPhase('finishing')));
      if (!fake.current) {
        fake.current = {
          surface: opts.surface,
          land: (t) => { setPhase('idle'); latest.current.onSubmit({ text: t, source: 'spoken', transcript: t }); },
          fail: (f) => { setPhase('failed'); setFailure(f); },
          stop: stop.current,
        };
        fakes.list.push(fake.current);
      }
      useReportTake(phase === 'listening' ? 'recording' : phase === 'finishing' ? 'checking' : 'idle', stop.current);
      return {
        state: { mode: 'voice', phase, failure, blocked: fakes.blocked },
        finalText: '', partialText: '', listening: phase === 'listening', busy: false, level: 0,
        say: () => { setPhase('listening'); setFailure(null); },
        stop: stop.current,
        cancel: () => setPhase('idle'),
        retake: vi.fn(), retryUpload: vi.fn(), edit: vi.fn(), type: vi.fn(), submit: vi.fn(), canSubmit: false, reset: vi.fn(),
      };
    },
  };
});

const track = vi.fn();
vi.mock('../../services/analytics', () => ({ track: (...a: unknown[]) => track(...a), trackError: vi.fn() }));
const checkLessonAnswer = vi.fn();
vi.mock('../../services/answerCheck', () => ({ checkLessonAnswer: (...a: unknown[]) => checkLessonAnswer(...a) }));
const net = vi.hoisted(() => ({ online: true }));
vi.mock('../../contexts/NetworkContext', () => ({ useNetwork: () => ({ isOnline: net.online }) }));
vi.mock('../../hooks/useAudio', () => ({ useNoteAudio: () => ({ isPlaying: false, play: vi.fn() }), resolveNoteAudioSource: async (url: string) => `blob:${url}` }));
// The listen exercise's own player (Sentences by ear): every play, with its rate and handlers.
const player = vi.hoisted(() => ({ plays: [] as Array<{ src: unknown; rate: number; handlers: { onPlay?: () => void; onError?: () => void; onEnded?: () => void } }> }));
vi.mock('../../utils/audioPlayback', async (orig) => ({
  ...(await orig<typeof import('../../utils/audioPlayback')>()),
  createAudioPlayer: () => {
    let id = 0;
    let rate = 1;
    return {
      play: (src: unknown, handlers: { onPlay?: () => void }) => { player.plays.push({ src, rate, handlers }); return ++id; },
      stop: vi.fn(), dispose: vi.fn(), claim: () => ++id, isCurrent: () => true, setRate: (r: number) => { rate = r; },
    };
  },
}));
const clipCache = vi.hoisted(() => ({ cached: new Set<string>() }));
vi.mock('../../services/audioCache', () => ({
  isAudioCached: async (u: string) => clipCache.cached.has(u),
  getCachedAudio: async (u: string) => (clipCache.cached.has(u) ? new Blob(['x']) : null),
}));
vi.mock('../../services/offlineMode', () => ({ isEffectivelyOffline: () => false }));
vi.mock('../../api/client', () => ({ fetchNoteSentences: vi.fn(async () => []), deleteNoteSentenceSet: vi.fn(), API_BASE: '' }));
vi.mock('../Confetti', () => ({ Confetti: () => null }));
const history = vi.hoisted(() => ({
  stats: new Map() as Map<string, unknown>,
  record: [] as unknown[][],
  hidden: [] as unknown[][],
  unhidden: [] as unknown[][],
  more: [] as unknown[][],
}));
vi.mock('../../services/sentencePractice', () => ({
  useSentenceStats: () => history.stats,
  recordSentenceAttempt: (...a: unknown[]) => { history.record.push(a); },
  hideSentence: async (...a: unknown[]) => { history.hidden.push(a); },
  unhideSentence: async (...a: unknown[]) => { history.unhidden.push(a); },
  requestMoreSentences: (...a: unknown[]) => { history.more.push(a); },
}));

const rows = vi.hoisted(() => ({ set: null as unknown[] | null }));
const SET = [
  { id: 's1', note_id: 'n1', position: 0, hanzi: '我去银行。', pinyin: 'Wǒ qù yínháng.', translation: 'I go to the bank.', audio_url: null, focus: 'core', focus_note: null, explanation: null },
  { id: 's2', note_id: 'n1', position: 1, hanzi: '银行在哪儿？', pinyin: 'Yínháng zài nǎr?', translation: 'Where is the bank?', audio_url: null, focus: 'core', focus_note: null, explanation: null },
];
vi.mock('../../services/sentence-sets', async () => {
  // The card's own sentence is the note's row `n1-card` (shared/study/cardSentence.ts), made from the note here.
  const { withCardSentence } = await import('@shared/study/cardSentence');
  return {
    getLocalNoteSentences: vi.fn(async () => rows.set ?? SET),
    getNoteSentenceRows: vi.fn(async (_id: string, note: never) => withCardSentence(note, (rows.set ?? SET) as never)),
    generateAndStoreSentenceSet: vi.fn(), putLocalNoteSentences: vi.fn(), clearLocalNoteSentences: vi.fn(), cacheSentenceAudio: vi.fn(),
    resetSentenceSetSyncCursor: vi.fn(), getSentenceExplanation: vi.fn(),
    cachedSentenceTranslation: (r: { translation?: string | null }) => r.translation?.trim() || null,
    getSentenceTranslation: vi.fn(),
    awaitSentenceAudio: vi.fn(), ensureSentenceAudio: vi.fn(), SENTENCE_AUDIO_COMING_LABEL: 'Audio coming…',
  };
});


// The language explorer (an answered row's words open it) and the device segmenter's words.
const explorer = vi.hoisted(() => ({ open: vi.fn(), push: vi.fn() }));
vi.mock('../explorer/ExplorerContext', async (orig) => ({
  ...(await orig<typeof import('../explorer/ExplorerContext')>()),
  useExplorer: () => ({ open: explorer.open, push: explorer.push, inside: false }),
}));
const WORDS: Record<string, string[]> = { '我去银行取钱。': ['我', '去', '银行', '取钱', '。'], '我去银行。': ['我', '去', '银行', '。'] };
vi.mock('../../services/chineseSegmenter', () => ({
  useSegmentedWords: (text: string, enabled = true) => (enabled && WORDS[text] ? WORDS[text].map((w) => ({ text: w, pinyin: '', gloss: '' })) : null),
  preloadSegmenter: () => {},
}));


// The feel (services/studyFeel.ts): navigator.vibrate is what a phone feels.
const vibrate = vi.fn();
Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });

let host: HTMLDivElement;
let root: Root;
const all = (id: string) => [...host.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[];
const ex = (i: number) => all('sentence-round-exercise')[i];
const inEx = (i: number, id: string) => ex(i).querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const dictation = () => fakes.list.find((f) => f.surface === 'sentence_practise')!;
const NOTE = { id: 'n1', sentence_clue: '我去银行取钱。', sentence_clue_pinyin: 'Wǒ qù yínháng qǔ qián.', sentence_clue_translation: 'I go to the bank to get money.', sentence_clue_audio_url: null };

async function render(opts: { note?: typeof NOTE; onDone?: () => void; onSkip?: () => void; initialIds?: string[]; onPicked?: (ids: string[]) => void; onResult?: (id: string, r: string) => void; doneCheer?: (got: number, needed: number) => string; kind?: 'card' | 'listen'; word?: string } = {}) {
  const { SentenceRound, useRoundSentences } = await import('./SentenceRound');
  function Harness() {
    const sentences = useRoundSentences(opts.note ?? NOTE, true);
    const [right, setRight] = React.useState<string[]>([]);
    return (
      <SentenceRound
        showingKey="c1" noteId="n1" question="银行" questionIsChinese sentences={sentences} right={right}
        onRight={(id) => setRight((p) => (p.includes(id) ? p : [...p, id]))}
        onDone={opts.onDone ?? vi.fn()} onSkip={opts.onSkip ?? vi.fn()}
        initialIds={opts.initialIds} onPicked={opts.onPicked} onResult={opts.onResult}
        doneCheer={opts.doneCheer} kind={opts.kind} word={opts.word}
      />
    );
  }
  await act(async () => root.render(<Harness />));
  await flush();
}

// The first import of the round (and everything it pulls in) is slow on a cold, busy machine: once, up front,
// so it never eats into the first test's 5 s.
beforeAll(async () => {
  await import('./SentenceRound');
}, 60_000);

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  fakes.list.length = 0;
  fakes.blocked = null;
  vibrate.mockClear();
  try { localStorage.removeItem('study-feel-v1'); } catch { /* none */ }
  track.mockClear();
  explorer.open.mockClear();
  explorer.push.mockClear();
  checkLessonAnswer.mockReset();
  history.stats = new Map();
  history.record.length = 0;
  history.hidden.length = 0;
  history.unhidden.length = 0;
  history.more.length = 0;
  rows.set = null;
  player.plays.length = 0;
  clipCache.cached.clear();
  net.online = true;
  try { localStorage.removeItem('sentences-by-ear-v1'); } catch { /* none */ }
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('SentenceRound', () => {
  it("a sentence card: its own sentence (the clue, punctuation aside) is never a row of the round", async () => {
    const onPicked = vi.fn();
    // The card IS the clue sentence: "Read it aloud" of the question he just answered would be a free point.
    await render({ word: '我去银行取钱', onPicked });
    const ids = onPicked.mock.calls[0][0] as string[];
    expect(ids.some((id) => id.endsWith(':n1-card'))).toBe(false);
    expect(all('sentence-round-exercise').map((e) => e.dataset.mode)).toEqual(['read', 'translate']);
    expect(host.textContent).not.toContain('我去银行取钱。');
    expect(host.textContent).toContain('Get any 2 of these 2 right');
    // A word card keeps it.
    act(() => root.unmount());
    root = createRoot(host);
    onPicked.mockClear();
    await render({ word: '银行', onPicked });
    expect((onPicked.mock.calls[0][0] as string[])[0]).toBe('read:n1-card');
  });

  it('shows the question small, three sentences → three exercises (one each), translate Chinese hidden', async () => {
    await render();
    expect(all('sentence-round-question')[0].textContent).toBe('银行');
    expect(all('sentence-round-exercise').map((e) => e.dataset.mode)).toEqual(['read', 'translate', 'read']);
    // A sentence is in one exercise only: its English never answers another one.
    expect(host.textContent!.split('我去银行。').length - 1).toBe(0);
    expect(inEx(0, 'sentence-round-chinese')!.textContent).toBe('我去银行取钱。');
    expect(inEx(1, 'sentence-round-english')!.textContent).toBe('I go to the bank.');
    expect(inEx(1, 'sentence-round-chinese')).toBeNull();
    expect(inEx(1, 'sentence-round-play')).toBeNull();
    expect(inEx(0, 'sentence-round-play')).toBeNull();
    expect(all('sentence-round-counter')[0].textContent).toContain('0 / 2');
    expect(host.textContent).toContain('Get any 2 of these 3 right');
  });

  it('a miss offers Try again; two right finish the round', async () => {
    const onDone = vi.fn();
    await render({ onDone });
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去学校'));
    expect(ex(0).dataset.status).toMatch(/close|wrong/);
    expect(inEx(0, 'sentence-round-retry')).not.toBeNull();
    expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'miss', index: 0, mode: 'read' }));
    act(() => inEx(0, 'sentence-round-retry')!.click());
    expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'retry', index: 0 }));
    act(() => dictation().land('我去银行取钱'));
    expect(ex(0).dataset.status).toBe('right');
    expect(all('sentence-round-cheer')[0].textContent).toBe('🎉 Nice — 1 / 2');
    // The translate exercise: said exactly — right on the device, its Chinese and ▶ appear.
    act(() => inEx(1, 'sentence-practise-mic')!.click());
    vi.useFakeTimers();
    act(() => dictation().land('我去银行'));
    expect(ex(1).dataset.status).toBe('right');
    expect(inEx(1, 'sentence-round-chinese')!.textContent).toBe('我去银行。');
    expect(inEx(1, 'sentence-round-play')).not.toBeNull();
    // …and the take is just "You said ✓ Match": the sentence isn't repeated.
    expect(inEx(1, 'sentence-practise-said')!.dataset.compact).toBe('chip');
    expect(all('sentence-round-cheer')[0].textContent).toContain('Good and Easy unlocked');
    expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'done', got: 2, needed: 2 }));
    expect(onDone).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1500); });
    expect(onDone).toHaveBeenCalled();
  });

  it('in the homework pass: "Got it unlocked" (never Good / Easy)', async () => {
    await render({ doneCheer: passRoundDoneCheer });
    expect(host.textContent).not.toContain('Good and Easy');
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去银行取钱'));
    expect(all('sentence-round-cheer')[0].textContent).toBe('🎉 Nice — 1 / 2');
    act(() => inEx(1, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去银行'));
    expect(all('sentence-round-cheer')[0].textContent).toBe('🎉 2 / 2 — Got it unlocked');
    expect(host.textContent).not.toContain('Good and Easy');
  });

  it('a read exercise\'s English: hidden before reading (EN reveals it), shown once judged — right or not; EN hides it', async () => {
    await render();
    // Before reading: hidden, the small EN reveals it (and hides it again).
    expect(inEx(0, 'sentence-round-read-english')).toBeNull();
    expect(inEx(0, 'sentence-round-english-toggle')!.textContent).toBe('EN');
    expect(inEx(0, 'sentence-round-english-toggle')!.getAttribute('aria-pressed')).toBe('false');
    act(() => inEx(0, 'sentence-round-english-toggle')!.click());
    expect(inEx(0, 'sentence-round-read-english')!.textContent).toBe('I go to the bank to get money.');
    act(() => inEx(0, 'sentence-round-english-toggle')!.click());
    expect(inEx(0, 'sentence-round-read-english')).toBeNull();
    // A miss: the English shows at once too, under the pinyin (a judged take brings it back after a peek).
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去学校'));
    expect(ex(0).dataset.status).toMatch(/close|wrong/);
    expect(inEx(0, 'sentence-round-read-english')!.textContent).toBe('I go to the bank to get money.');
  });

  it('a read exercise judged shows its English at once, right or wrong', async () => {
    await render();
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去学校'));
    expect(ex(0).dataset.status).toMatch(/close|wrong/);
    expect(inEx(0, 'sentence-round-read-english')!.textContent).toBe('I go to the bank to get money.');
    expect(inEx(0, 'sentence-round-english-toggle')!.getAttribute('aria-pressed')).toBe('true');
    act(() => inEx(0, 'sentence-round-retry')!.click());
    act(() => dictation().land('我去银行取钱'));
    expect(ex(0).dataset.status).toBe('right');
    expect(inEx(0, 'sentence-round-read-english')!.textContent).toBe('I go to the bank to get money.');
    act(() => inEx(0, 'sentence-round-english-toggle')!.click());
    expect(inEx(0, 'sentence-round-read-english')).toBeNull();
  });

  it('a matched read take is one line — the sentence and its pinyin are not repeated', async () => {
    await render();
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去银行取钱'));
    expect(ex(0).dataset.status).toBe('right');
    const said = inEx(0, 'sentence-practise-said')!;
    expect(said.dataset.compact).toBe('chip');
    expect(said.querySelector('[data-testid="spoken-result-hanzi"]')).toBeNull();
    expect(said.querySelector('[data-testid="spoken-result-pinyin"]')).toBeNull();
    expect(said.querySelector('[data-testid="spoken-result-chip"]')!.textContent).toContain('Match');
    // The sentence and its pinyin once each on screen (the row's screen-reader sentence aside).
    const visible = ex(0).cloneNode(true) as HTMLElement;
    visible.querySelectorAll('.spoken-result-sr').forEach((e) => e.remove());
    expect(visible.textContent!.split('我去银行取钱').length - 1).toBe(1);
    expect(visible.textContent!.split('Wǒ qù yínháng qǔ qián.').length - 1).toBe(1);
    expect(inEx(0, 'sentence-round-say-again')).not.toBeNull();
  });

  it('a read take that differs shows only what was said, the differing characters marked', async () => {
    await render();
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去学校取钱'));
    const said = inEx(0, 'sentence-practise-said')!;
    expect(said.dataset.compact).toBe('transcript');
    // The slim diff: his take lined up with the sentence (its own 。 kept), 学校 marked wrong.
    expect(said.querySelector('[data-testid="spoken-result-hanzi"]')!.textContent).toBe('我去学校取钱。');
    const wrong = [...said.querySelectorAll('[data-mark="wrong"]')].map((e) => e.textContent).join('');
    expect(wrong).toBe('学校');
    // It sounded different: its pinyin is there, small.
    expect(said.querySelector('[data-testid="spoken-result-pinyin"]')!.textContent).toContain('xué xiào');
  });

  it('a card sentence row with no English fetches it once shown; offline says it needs a connection', async () => {
    const sets = await import('../../services/sentence-sets');
    const fetchEn = vi.mocked(sets.getSentenceTranslation);
    fetchEn.mockReset();
    fetchEn.mockResolvedValue('I go to the bank to take out money.');
    const note = { ...NOTE, sentence_clue_translation: null as unknown as string };
    await render({ note });
    expect(fetchEn).not.toHaveBeenCalled();
    act(() => inEx(0, 'sentence-round-english-toggle')!.click());
    await flush();
    await flush();
    expect(fetchEn).toHaveBeenCalledWith({ id: 'n1-card', translation: null });
    expect(inEx(0, 'sentence-round-read-english')!.textContent).toBe('I go to the bank to take out money.');
  });

  it('offline and never fetched: "Translation needs a connection"', async () => {
    const sets = await import('../../services/sentence-sets');
    const fetchEn = vi.mocked(sets.getSentenceTranslation);
    fetchEn.mockReset();
    net.online = false;
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      await render({ note: { ...NOTE, sentence_clue_translation: null as unknown as string } });
      act(() => inEx(0, 'sentence-practise-mic')!.click());
      act(() => dictation().land('我去银行取钱'));
      await flush();
      expect(inEx(0, 'sentence-round-english-pending')!.textContent).toBe('Translation needs a connection');
      expect(fetchEn).not.toHaveBeenCalled();
    } finally {
      net.online = true;
      onLine.mockRestore();
    }
  });

  it('records every judged take in the sentence history', async () => {
    await render();
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去学校'));
    expect(history.record[0]).toEqual(['n1', 'n1-card', 'read', expect.stringMatching(/close|wrong/)]);
  });

  it('prefers what he knows least and leaves hidden sentences out; ⋯ hides one', async () => {
    const st = (read: number) => ({ read: { attempts: read, rights: read, misses: 0, last_at: read ? '2026-10-01' : null }, translate: { attempts: 0, rights: 0, misses: 0, last_at: null }, hidden: null });
    history.stats = new Map<string, unknown>([['n1-card', st(3)], ['s2', { ...st(0), hidden: { at: '2026-10-02', reason: 'weird' } }]]);
    await render();
    // Two sentences left in rotation: s1 never read → read; the clue (read 3×) → translate. Two exercises, no reuse.
    expect(all('sentence-round-exercise').map((e) => `${e.dataset.mode}`)).toEqual(['translate', 'read']);
    expect(host.textContent).toContain('Get any 2 of these 2 right');
    expect(host.textContent).not.toContain('银行在哪儿？');
    // Fewer than four in rotation: more sentences were asked for.
    expect(history.more).toEqual([['n1', { reason: 'few', count: 7 }]]);
    act(() => inEx(0, 'sentence-round-more')!.click());
    act(() => (host.querySelector('[data-testid="sentence-hide-wrong"]') as HTMLElement).click());
    expect(history.hidden[0]).toEqual(['n1', 'n1-card', 'wrong', 'round']);
    expect(host.textContent).toContain('Sentence hidden');
  });

  it('asks only sentences he has never practised, and quietly refills the buffer before it runs out', async () => {
    const many = ['我在银行工作。', '银行几点开门？', '这家银行很大。', '你去哪个银行？', '银行旁边有超市。', '我把钱存在银行。', '银行今天关门。']
      .map((hanzi, i) => ({ ...SET[0], id: `m${i}`, position: i, hanzi, translation: `Sentence ${i}.` }));
    rows.set = many;
    const used = (mode: 'read' | 'translate') => ({
      read: { attempts: mode === 'read' ? 1 : 0, rights: mode === 'read' ? 1 : 0, misses: 0, last_at: mode === 'read' ? '2026-11-01' : null },
      translate: { attempts: mode === 'translate' ? 1 : 0, rights: 0, misses: mode === 'translate' ? 1 : 0, last_at: mode === 'translate' ? '2026-11-01' : null },
      hidden: null,
    });
    // The card's sentence was read, m0 translated (wrong), m1 read: five of the eight are fresh.
    history.stats = new Map<string, unknown>([['n1-card', used('read')], ['m0', used('translate')], ['m1', used('read')]]);
    try {
      await render();
      const shown = all('sentence-round-exercise').map((e) => e.textContent ?? '');
      expect(shown).toHaveLength(4);
      for (const old of ['我去银行取钱。', 'Sentence 0.', '我在银行工作。', 'Sentence 1.', '银行几点开门？']) {
        expect(shown.some((t) => t.includes(old))).toBe(false);
      }
      // Fewer than six fresh left: three more asked for, in the background (no "coming" note — this round is fine).
      expect(history.more).toEqual([['n1', { reason: 'fresh', count: 3 }]]);
      expect(host.querySelector('[data-testid="sentences-coming"]')).toBeNull();
    } finally {
      rows.set = null;
    }
  });

  it('Skip is always there, quiet, with no line explaining the gate', async () => {
    await render();
    const skip = all('sentence-round-skip')[0];
    expect(skip.textContent).toBe('Skip to the answer');
    // A muted text button, not an outlined / filled one.
    expect(skip.className).toBe('sentence-round-skip');
    expect(host.textContent).not.toContain('Good and Easy stay greyed');
    expect(host.textContent).not.toContain('still count');
    expect(host.querySelector('.sentence-round-skip-note')).toBeNull();
  });

  it('Skip asks first: Keep going leaves the round as it was', async () => {
    const onSkip = vi.fn();
    await render({ onSkip });
    act(() => all('sentence-round-skip')[0].click());
    const confirm = all('sentence-round-skip-confirm')[0];
    expect(confirm.getAttribute('role')).toBe('alertdialog');
    expect(confirm.textContent).toContain('Skip this exercise?');
    expect(onSkip).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'skip' }));
    act(() => all('sentence-round-skip-no')[0].click());
    expect(all('sentence-round-skip-confirm')).toHaveLength(0);
    expect(onSkip).not.toHaveBeenCalled();
    expect(all('sentence-round-exercise')).toHaveLength(3);
    expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'skip_cancel', got: 0, needed: 2 }));
    // Escape is Keep going too.
    act(() => all('sentence-round-skip')[0].click());
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(all('sentence-round-skip-confirm')).toHaveLength(0);
    expect(onSkip).not.toHaveBeenCalled();
  });

  it('Skip, confirmed, goes to the answer', async () => {
    const onSkip = vi.fn();
    await render({ onSkip });
    act(() => all('sentence-round-skip')[0].click());
    act(() => all('sentence-round-skip-yes')[0].click());
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'skip', got: 0, needed: 2 }));
  });

  it('reports the exercises as picked and each judged take (the answer side marks them); a resumed round shows the same ones', async () => {
    const onPicked = vi.fn();
    const onResult = vi.fn();
    await render({ onPicked, onResult });
    expect(onPicked).toHaveBeenCalledWith(['read:n1-card', 'translate:s1', 'read:s2']);
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去学校'));
    expect(onResult).toHaveBeenCalledWith('read:n1-card', expect.stringMatching(/close|wrong/));
    act(() => root.unmount());
    root = createRoot(host);
    const again = vi.fn();
    await render({ initialIds: ['translate:s2', 'read:s1'], onPicked: again });
    expect(again).toHaveBeenCalledWith(['read:s1', 'translate:s2']);
    expect(all('sentence-round-exercise').map((e) => e.dataset.mode)).toEqual(['read', 'translate']);
  });

  describe('right, but said differently (shared/study/answerDifference.ts)', () => {
    const check = (verdict: string, extra: Record<string, unknown> = {}) => ({
      check: { verdict, headline: verdict === 'wrong' ? 'That says something else' : 'A natural way to say it', corrected: '', corrected_pinyin: '', tips: [], suggested: 'got_it', ...extra },
    });

    it('a reworded translate take that finishes the round holds it with You said vs the model until Continue', async () => {
      const onDone = vi.fn();
      checkLessonAnswer.mockResolvedValue(check('acceptable', { tips: [{ text: '要 adds "going to" — fine here', quote: '要' }], alternative: { hanzi: '我要去银行。', pinyin: 'Wǒ yào qù yínháng.' } }));
      await render({ onDone });
      act(() => inEx(0, 'sentence-practise-mic')!.click());
      act(() => dictation().land('我去银行取钱'));
      act(() => inEx(1, 'sentence-practise-mic')!.click());
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await act(async () => { dictation().land('我要去银行'); await Promise.resolve(); await Promise.resolve(); });
      expect(ex(1).dataset.status).toBe('right');
      expect(ex(1).dataset.difference).toBe('acceptable');
      expect(ex(1).dataset.held).toBe('true');
      expect(inEx(1, 'round-difference-title')!.textContent).toBe('✓ Right — said differently from the model');
      expect(inEx(1, 'difference-said')!.textContent).toContain('我要去银行');
      expect(inEx(1, 'difference-said')!.querySelector('[data-kind="extra"]')!.textContent).toBe('要');
      expect(inEx(1, 'difference-model')!.textContent).toContain('我去银行。');
      expect(inEx(1, 'difference-model')!.textContent).toContain('Wǒ qù yínháng.');
      expect(inEx(1, 'difference-play-model')).not.toBeNull();
      // The model sentence is in the comparison, not twice.
      expect(inEx(1, 'sentence-round-chinese')).toBeNull();
      // Slim: no Claude tips under it (the round's title is the one line).
      expect(ex(1).textContent).not.toContain('要 adds');
      expect(ex(1).textContent).toContain('我要去银行。');
      expect(all('sentence-round-cheer')[0].textContent).toContain('Good and Easy unlocked');
      expect(track).toHaveBeenCalledWith('study.round_difference_shown', { kind: 'translate', reason: 'acceptable', verdict: 'acceptable', where: 'session', held: true });
      act(() => { vi.advanceTimersByTime(5000); });
      expect(onDone).not.toHaveBeenCalled();
      const go = all('sentence-round-continue')[0];
      expect(go.textContent).toBe('Continue →');
      act(() => go.click());
      expect(onDone).toHaveBeenCalledTimes(1);
    });

    it('a reworded first right shows the comparison (nothing to hold: the round goes on by itself only when done)', async () => {
      checkLessonAnswer.mockResolvedValue(check('correct'));
      await render();
      act(() => inEx(1, 'sentence-practise-mic')!.click());
      await act(async () => { dictation().land('我到银行去'); await Promise.resolve(); });
      expect(ex(1).dataset.difference).toBe('reworded');
      expect(ex(1).dataset.held).toBeUndefined();
      expect(inEx(1, 'round-difference-title')!.textContent).toBe('✓ Right — worded differently');
      expect(inEx(1, 'difference-compare')).not.toBeNull();
      expect(track).toHaveBeenCalledWith('study.round_difference_shown', expect.objectContaining({ reason: 'reworded', held: false }));
    });

    it('🎤 Say it again on an accepted exercise: a new take replaces the result, the right stays, no going on by itself', async () => {
      const onDone = vi.fn();
      checkLessonAnswer.mockResolvedValueOnce(check('acceptable', { headline: 'Also right — correct meaning, but slightly wordy' }));
      await render({ onDone });
      act(() => inEx(0, 'sentence-practise-mic')!.click());
      act(() => dictation().land('我去银行取钱'));
      // A plain right read: no 🎤 left, but Say it again.
      expect(inEx(0, 'sentence-practise-mic')).toBeNull();
      expect(inEx(0, 'sentence-round-say-again')!.textContent).toBe('🎤 Say it again');
      act(() => inEx(1, 'sentence-practise-mic')!.click());
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await act(async () => { dictation().land('我要去到那个银行'); await Promise.resolve(); await Promise.resolve(); });
      expect(ex(1).dataset.held).toBe('true');
      // Say it again on the held exercise: the mic opens on it (to stop it), a better take lands.
      act(() => inEx(1, 'sentence-round-say-again')!.click());
      expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'say_again', index: 1, mode: 'translate' }));
      expect(inEx(1, 'sentence-practise-mic')).not.toBeNull();
      await act(async () => { dictation().land('我去银行'); await Promise.resolve(); });
      expect(ex(1).dataset.status).toBe('right');
      expect(ex(1).dataset.difference).toBeUndefined();
      expect(inEx(1, 'sentence-practise-result')!.dataset.result).toBe('right');
      expect(all('sentence-round-counter')[0].textContent).toContain('2 / 2');
      act(() => { vi.advanceTimersByTime(5000); });
      expect(onDone).not.toHaveBeenCalled();
      // A worse take shows its feedback; the exercise stays ✓ and the count stays.
      act(() => inEx(1, 'sentence-round-say-again')!.click());
      checkLessonAnswer.mockResolvedValueOnce(check('wrong'));
      await act(async () => { dictation().land('我去学校'); await Promise.resolve(); });
      expect(ex(1).dataset.status).toBe('right');
      expect(inEx(1, 'sentence-practise-result')!.dataset.result).toBe('wrong');
      expect(all('sentence-round-counter')[0].textContent).toContain('2 / 2');
      act(() => { vi.advanceTimersByTime(5000); });
      expect(onDone).not.toHaveBeenCalled();
      act(() => all('sentence-round-continue')[0].click());
      expect(onDone).toHaveBeenCalledTimes(1);
    });

    it('a wrong translate take shows the differences too (his in red) and keeps Try again', async () => {
      checkLessonAnswer.mockResolvedValue(check('wrong'));
      await render();
      act(() => inEx(1, 'sentence-practise-mic')!.click());
      await act(async () => { dictation().land('我去学校'); await Promise.resolve(); });
      expect(ex(1).dataset.status).toBe('wrong');
      expect(ex(1).dataset.difference).toBeUndefined();
      expect([...inEx(1, 'difference-said')!.querySelectorAll('[data-testid="answer-diff-chars"] [data-kind="wrong"]')].map((e) => e.textContent).join('')).toBe('学校');
      // His own pinyin under it, the same syllables marked.
      expect([...inEx(1, 'answer-diff-said-pinyin')!.querySelectorAll('[data-kind="wrong"]')].map((e) => e.textContent).join(' ')).toBe('xué xiào');
      expect(inEx(1, 'sentence-round-retry')).not.toBeNull();
      expect(track).not.toHaveBeenCalledWith('study.round_difference_shown', expect.anything());
    });
  });

  it('a right take is felt; the one that finishes the round is a bigger moment', async () => {
    await render();
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去学校'));
    expect(vibrate).toHaveBeenLastCalledWith(expect.any(Array));
    const miss = vibrate.mock.calls.at(-1)![0] as number[];
    act(() => inEx(0, 'sentence-round-retry')!.click());
    act(() => dictation().land('我去银行取钱'));
    const right = vibrate.mock.calls.at(-1)![0] as number[];
    expect(right).toEqual([35, 60, 50]);
    expect(miss).not.toEqual(right);
    act(() => inEx(1, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去银行'));
    expect(vibrate.mock.calls.at(-1)![0]).toEqual([40, 60, 40, 60, 110]);
  });

  it('no haptics with Settings → Cards & answers → "Haptics and sounds on right answers" off', async () => {
    localStorage.setItem('study-feel-v1', '0');
    await render();
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去银行取钱'));
    expect(ex(0).dataset.status).toBe('right');
    expect(vibrate).not.toHaveBeenCalled();
  });
});

describe('stopping a take is intentional', () => {
  it('a tap or a scroll elsewhere never stops it; the 🎤 again and the pinned Stop bar do', async () => {
    await render();
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    act(() => ex(1).dispatchEvent(new Event('pointerdown', { bubbles: true })));
    act(() => { window.dispatchEvent(new Event('scroll')); });
    expect(dictation().stop).not.toHaveBeenCalled();
    expect(all('sentence-stop-bar')[0].dataset.state).toBe('stop');
    act(() => all('sentence-stop-recording')[0].click());
    expect(dictation().stop).toHaveBeenCalledTimes(1);
    act(() => dictation().land('我去银行取钱'));
    expect(all('sentence-stop-bar')).toHaveLength(0);
    // The 🎤 itself toggles off.
    act(() => inEx(1, 'sentence-practise-mic')!.click());
    act(() => inEx(1, 'sentence-practise-mic')!.click());
    expect(dictation().stop).toHaveBeenCalledTimes(2);
  });

  it('ONE "■ Stop recording" while a take records: the pinned bar — the round\'s footer is held, never a second stop', async () => {
    await render();
    const stops = () => [...host.querySelectorAll('button')].filter((b) => /Stop recording/.test(b.textContent ?? ''));
    expect(stops()).toHaveLength(0);
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    expect(stops()).toHaveLength(1);
    expect(stops()[0].dataset.testid).toBe('sentence-stop-recording');
    expect(all('sentence-round-stop')).toHaveLength(0);
    // The footer (Skip) stays where it is, greyed and untappable.
    const held = all('take-locked-held');
    expect(held).toHaveLength(1);
    expect(held[0].hasAttribute('inert')).toBe(true);
    expect(held[0].querySelector('[data-testid="sentence-round-skip"]')).not.toBeNull();
    // Checking: still one control (the bar's "Checking…"), the footer still held.
    act(() => all('sentence-stop-recording')[0].click());
    expect(stops()).toHaveLength(0);
    expect(all('sentence-stop-bar')[0].dataset.state).toBe('checking');
    expect(all('sentence-round-stop')).toHaveLength(0);
    // Judged: the footer is back.
    act(() => dictation().land('我去银行取钱'));
    expect(all('take-locked-held')).toHaveLength(0);
    expect(all('sentence-round-skip')).toHaveLength(1);
  });
});

describe("the listening card's round", () => {
  it('only "Say it in Chinese", over the English sentences that carry the word; any 2 right', async () => {
    const onDone = vi.fn();
    await render({ kind: 'listen', word: '银行', onDone });
    expect(all('sentence-round-exercise').map((e) => e.dataset.mode)).toEqual(['translate', 'translate', 'translate']);
    expect(host.textContent).toContain('You heard it — now say these in Chinese. Get any 2 of these 3 right');
    expect(inEx(0, 'sentence-round-english')!.textContent).toBe('I go to the bank to get money.');
    expect(inEx(0, 'sentence-round-chinese')).toBeNull();
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去银行取钱'));
    expect(ex(0).dataset.status).toBe('right');
    act(() => inEx(2, 'sentence-practise-mic')!.click());
    vi.useFakeTimers();
    act(() => dictation().land('银行在哪儿'));
    expect(ex(2).dataset.status).toBe('right');
    expect(all('sentence-round-cheer')[0].textContent).toContain('2 / 2');
    act(() => { vi.advanceTimersByTime(1500); });
    expect(onDone).toHaveBeenCalled();
  });

  it('offline: say it aloud, show the Chinese, check yourself — "I said it" counts', async () => {
    fakes.blocked = 'offline';
    await render({ kind: 'listen', word: '银行' });
    expect(host.textContent).toContain('Say each one out loud, then show the Chinese and check yourself.');
    expect(inEx(0, 'sentence-practise-mic')).toBeNull();
    act(() => inEx(0, 'listen-round-show-chinese')!.click());
    expect(inEx(0, 'sentence-round-chinese')!.textContent).toBe('我去银行取钱。');
    act(() => inEx(0, 'listen-round-self-right')!.click());
    expect(ex(0).dataset.status).toBe('right');
    expect(history.record.at(-1)).toEqual(['n1', 'n1-card', 'translate', 'right']);
    expect(all('sentence-round-counter')[0].textContent).toContain('1 / 2');
  });

  it('offline: "Not quite", then 🔁 Try again — the Chinese hides, say it, show it, "I said it" counts (not in the history)', async () => {
    fakes.blocked = 'offline';
    await render({ kind: 'listen', word: '银行' });
    act(() => inEx(0, 'listen-round-show-chinese')!.click());
    act(() => inEx(0, 'listen-round-self-wrong')!.click());
    expect(ex(0).dataset.status).toBe('wrong');
    expect(history.record).toEqual([['n1', 'n1-card', 'translate', 'wrong']]);
    expect(inEx(0, 'listen-round-self-right')).toBeNull();
    act(() => inEx(0, 'sentence-round-retry')!.click());
    expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'retry', index: 0, after_reveal: true }));
    expect(ex(0).dataset.status).toBe('open');
    expect(inEx(0, 'sentence-round-chinese')).toBeNull();
    act(() => inEx(0, 'listen-round-show-chinese')!.click());
    act(() => inEx(0, 'listen-round-self-right')!.click());
    expect(ex(0).dataset.status).toBe('right');
    expect(all('sentence-round-counter')[0].textContent).toContain('1 / 2');
    // The right after the Chinese was shown counts for the round, but the history keeps only the honest first try.
    expect(history.record).toEqual([['n1', 'n1-card', 'translate', 'wrong']]);
  });
});

describe('🔁 Try again after the answer was seen (Jerome: "say them again and then get it correct technically")', () => {
  it('a translate take wrong (its Chinese now shown), Try again said right: counts toward 2 / 2; history keeps the first try', async () => {
    const onDone = vi.fn();
    checkLessonAnswer.mockResolvedValue({ check: { verdict: 'wrong', headline: 'That’s the school, not the bank.', corrected: '我去银行。', corrected_pinyin: 'Wǒ qù yínháng.', tips: [], suggested: 'missed_it' }, cached: false });
    await render({ onDone });
    // The translate exercise (1): wrong, so its Chinese shows.
    act(() => inEx(1, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去学校'));
    await flush();
    expect(ex(1).dataset.status).toMatch(/close|wrong/);
    expect(ex(1).textContent).toContain('我去银行'); // the answer is on screen now (You said vs the model)
    act(() => inEx(1, 'sentence-round-retry')!.click());
    expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'retry', index: 1, mode: 'translate', after_reveal: true }));
    act(() => dictation().land('我去银行'));
    expect(ex(1).dataset.status).toBe('right');
    expect(all('sentence-round-counter')[0].textContent).toContain('1 / 2');
    expect(history.record.filter((r) => r[1] === 's1')).toEqual([['n1', 's1', 'translate', expect.stringMatching(/close|wrong/)]]);
    // The read exercise right too: 2 / 2, Good and Easy unlocked.
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    vi.useFakeTimers();
    act(() => dictation().land('我去银行取钱'));
    expect(all('sentence-round-counter')[0].textContent).toContain('2 / 2');
    act(() => { vi.advanceTimersByTime(1500); });
    expect(onDone).toHaveBeenCalled();
  });
});

describe('Sentences by ear (listen exercises in Hard mode)', () => {
  // Two set rows with clips; the card's own sentence has none (so it is the translate one / read).
  const HEARD = SET.map((r) => ({ ...r, audio_url: `generated/${r.id}.mp3` }));
  const listenDictation = () => fakes.list.find((f) => f.surface === 'sentence_listen')!;
  const listenEx = () => all('sentence-round-exercise').filter((e) => e.dataset.mode === 'listen');
  const inL = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  it('a read slot with a clip is a listen exercise: nothing plays until he taps ▶ Tap to listen, no text before the answer', async () => {
    rows.set = HEARD;
    await render();
    await flush();
    expect(all('sentence-round-exercise').map((e) => e.dataset.mode)).toEqual(['translate', 'listen', 'listen']);
    let first = listenEx()[0];
    expect(first.dataset.exercise).toBe('listen:s1');
    // Never by itself (Jerome: "I should click the card to make it play"): one big Tap to listen, no Play again yet.
    expect(player.plays).toEqual([]);
    expect(inL(first, 'sentence-listen-tap')!.textContent).toContain('Tap to listen');
    expect(inL(first, 'sentence-listen-play')).toBeNull();
    await act(async () => { inL(first, 'sentence-listen-tap')!.click(); });
    expect(player.plays.map((p) => [p.src, p.rate])).toEqual([['blob:generated/s1.mp3', 1]]);
    first = listenEx()[0];
    expect(inL(first, 'sentence-listen-tap')).toBeNull();
    expect(inL(first, 'sentence-listen-play')).not.toBeNull();
    // Nothing to read: no Chinese, no pinyin, no English.
    expect(inL(first, 'sentence-round-chinese')).toBeNull();
    expect(first.textContent).not.toContain('我去银行。');
    expect(first.textContent).not.toContain('I go to the bank.');
    expect(first.textContent).toContain('👂 What does it mean?');
    // ▶ again and 0.75×.
    await act(async () => { inL(first, 'sentence-listen-slow')!.click(); });
    expect(player.plays.at(-1)!.rate).toBe(0.75);
    // Only the exercise with the floor has a box.
    expect(listenEx()[1].querySelector('[data-testid^="sentence-listen-input"]')).toBeNull();
    expect(first.querySelector('[data-testid^="sentence-listen-input"]')).not.toBeNull();
  });

  it('his English IS the sentence: right at once with no call, the reveal shows, the attempt is recorded as listen', async () => {
    rows.set = HEARD;
    await render();
    act(() => listenDictation().land('i go to the bank'));
    await flush();
    const first = listenEx()[0];
    expect(first.dataset.status).toBe('right');
    expect(checkLessonAnswer).not.toHaveBeenCalled();
    expect(inL(first, 'sentence-round-chinese')!.textContent).toBe('我去银行。');
    expect(inL(first, 'sentence-listen-english')!.textContent).toBe('I go to the bank.');
    expect(history.record).toContainEqual(['n1', 's1', 'listen', 'right']);
    expect(track).toHaveBeenCalledWith('study.sentence_listen', expect.objectContaining({ result: 'right', checked_by: 'exact', input: 'spoken', slow: false }));
    // The next listen exercise gets the floor — and waits for a tap.
    expect(player.plays).toEqual([]);
    expect(inL(listenEx()[1], 'sentence-listen-tap')).not.toBeNull();
  });

  it("Claude's verdict lands under the reveal without moving it (same nodes, height kept)", async () => {
    rows.set = HEARD;
    let resolve!: (v: unknown) => void;
    checkLessonAnswer.mockImplementation(() => new Promise((r) => { resolve = r; }));
    await render();
    act(() => listenDictation().land('I went to a bank'));
    await flush();
    const first = listenEx()[0];
    expect(checkLessonAnswer).toHaveBeenCalledWith(expect.objectContaining({
      exercise_type: 'listen_translate', prompt_en: '我去银行。', model_answer: 'I go to the bank.', answer: 'I went to a bank', input: 'spoken',
    }));
    // The reveal is up at once; the verdict row is there, saying it is checking.
    const reveal = inL(first, 'sentence-listen-reveal');
    const verdict = inL(first, 'sentence-listen-verdict');
    expect(reveal).not.toBeNull();
    expect(verdict!.textContent).toBe('Checking what you understood…');
    expect(first.dataset.status).toBe('open');
    await act(async () => { resolve({ check: { verdict: 'almost', headline: 'Close — it’s “go”, not “went”.', corrected: '', corrected_pinyin: '', tips: [], suggested: 'missed_it' }, cached: false }); });
    expect(inL(first, 'sentence-listen-reveal')).toBe(reveal);
    expect(inL(first, 'sentence-listen-verdict')).toBe(verdict);
    expect(verdict!.textContent).toContain('≈ Nearly');
    expect(verdict!.textContent).toContain('not “went”');
    expect(first.dataset.status).toBe('close');
    expect(history.record).toContainEqual(['n1', 's1', 'listen', 'close']);
  });

  it('offline (clips on the device): he checks himself — ✓ Got it counts', async () => {
    rows.set = HEARD;
    net.online = false;
    HEARD.forEach((r) => clipCache.cached.add(r.audio_url));
    await render();
    await flush();
    expect(listenEx().length).toBeGreaterThan(0);
    act(() => listenDictation().land('I go to the bank'));
    await flush();
    const first = listenEx()[0];
    expect(checkLessonAnswer).not.toHaveBeenCalled();
    expect(inL(first, 'sentence-round-chinese')).not.toBeNull();
    act(() => inL(first, 'sentence-listen-got')!.click());
    expect(first.dataset.status).toBe('right');
    expect(track).toHaveBeenCalledWith('study.sentence_listen', expect.objectContaining({ result: 'right', checked_by: 'self' }));
  });

  it('a clip not on the device offline is read instead', async () => {
    rows.set = HEARD;
    net.online = false;
    await render();
    await flush();
    expect(all('sentence-round-exercise').map((e) => e.dataset.mode)).toEqual(['read', 'translate', 'read']);
  });

  it('👁 Show the answer before answering goes to the self-check', async () => {
    rows.set = HEARD;
    await render();
    act(() => inL(listenEx()[0], 'sentence-listen-show')!.click());
    await flush();
    act(() => inL(listenEx()[0], 'sentence-listen-missed')!.click());
    expect(listenEx()[0].dataset.status).toBe('wrong');
    expect(track).toHaveBeenCalledWith('study.sentence_listen', expect.objectContaining({ result: 'wrong', checked_by: 'self', input: 'none' }));
  });

  it('said back in Chinese with a pause (the recogniser\'s 。): right on the device, no Claude, no "fragments"', async () => {
    rows.set = HEARD;
    await render();
    act(() => listenDictation().land('我去。 银行。'));
    await flush();
    const first = listenEx()[0];
    expect(first.dataset.status).toBe('right');
    expect(checkLessonAnswer).not.toHaveBeenCalled();
    expect(inL(first, 'sentence-listen-headline')!.textContent).toContain('You said it back right');
    expect(history.record).toContainEqual(['n1', 's1', 'listen', 'right']);
    expect(track).toHaveBeenCalledWith('study.sentence_listen', expect.objectContaining({ result: 'right', checked_by: 'exact', retry: false }));
  });

  it('said back in Chinese but not the sentence: Claude checks what he heard (the Chinese as the model), tidied', async () => {
    rows.set = HEARD;
    checkLessonAnswer.mockResolvedValue({ check: { verdict: 'wrong', headline: 'That’s a different place.', corrected: '', corrected_pinyin: '', tips: [], suggested: 'missed_it' }, cached: false });
    await render();
    act(() => listenDictation().land('我去。 学校。'));
    await flush();
    expect(checkLessonAnswer).toHaveBeenCalledWith(expect.objectContaining({
      exercise_type: 'listen_translate', prompt_en: 'I go to the bank.', model_answer: '我去银行。', answer: '我去学校', input: 'spoken',
    }));
  });

  it('wrong, the answer seen, 🔁 Try again: the box opens again and a right retake counts (not in the history)', async () => {
    rows.set = HEARD;
    checkLessonAnswer.mockResolvedValue({ check: { verdict: 'wrong', headline: 'Not that.', corrected: '', corrected_pinyin: '', tips: [], suggested: 'missed_it' }, cached: false });
    await render();
    act(() => listenDictation().land('A cat sleeps'));
    await flush();
    let first = listenEx()[0];
    expect(first.dataset.status).toBe('wrong');
    expect(inL(first, 'sentence-listen-english')!.textContent).toBe('I go to the bank.');
    expect(history.record).toEqual([['n1', 's1', 'listen', 'wrong']]);
    act(() => inL(first, 'sentence-listen-retry')!.click());
    await flush();
    first = listenEx()[0];
    expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'retry', mode: 'listen', after_reveal: true }));
    expect(first.dataset.status).toBe('open');
    expect(first.querySelector('[data-testid^="sentence-listen-input"]')).not.toBeNull();
    expect(inL(first, 'sentence-listen-reveal')).toBeNull();
    act(() => listenDictation().land('I go to the bank'));
    await flush();
    expect(listenEx()[0].dataset.status).toBe('right');
    expect(all('sentence-round-counter')[0].textContent).toContain('1 / 2');
    expect(track).toHaveBeenCalledWith('study.sentence_listen', expect.objectContaining({ result: 'right', retry: true }));
    expect(track).toHaveBeenCalledWith('study.sentence_round', expect.objectContaining({ action: 'right', mode: 'listen', after_reveal: true }));
    // Only the honest first try is in the history.
    expect(history.record).toEqual([['n1', 's1', 'listen', 'wrong']]);
  });

  it('👁 Show the answer, then 🔁 Try again before checking himself', async () => {
    rows.set = HEARD;
    await render();
    act(() => inL(listenEx()[0], 'sentence-listen-show')!.click());
    await flush();
    act(() => inL(listenEx()[0], 'sentence-listen-retry')!.click());
    await flush();
    act(() => listenDictation().land('i go to the bank'));
    await flush();
    expect(listenEx()[0].dataset.status).toBe('right');
    expect(all('sentence-round-counter')[0].textContent).toContain('1 / 2');
    expect(history.record).toEqual([]);
  });

  it("a clip that won't play turns the exercise into a read one", async () => {
    rows.set = HEARD;
    const picked: string[][] = [];
    await render({ onPicked: (ids) => picked.push(ids) });
    await act(async () => { inL(listenEx()[0], 'sentence-listen-tap')!.click(); });
    act(() => player.plays[0].handlers.onError?.());
    await flush();
    expect(all('sentence-round-exercise').map((e) => e.dataset.mode)).toEqual(['translate', 'read', 'listen']);
    expect(picked.at(-1)).toEqual(['translate:n1-card', 'read:s1', 'listen:s2']);
    expect(track).toHaveBeenCalledWith('study.sentence_listen', expect.objectContaining({ fallback: true }));
  });

  it('Settings off: read and translate as before', async () => {
    rows.set = HEARD;
    localStorage.setItem('sentences-by-ear-v1', '0');
    await render();
    expect(all('sentence-round-exercise').map((e) => e.dataset.mode)).toEqual(['read', 'translate', 'read']);
    expect(player.plays).toHaveLength(0);
  });
});

describe('tapping a word of an answered row', () => {
  const words = (el: HTMLElement | null) => [...(el?.querySelectorAll('[role="button"]') ?? [])] as HTMLElement[];
  const word = (el: HTMLElement | null, w: string) => words(el).find((b) => b.textContent === w)!;

  it('opens the explorer by word (source sentence_round) once answered — not while it is the question', async () => {
    await render();
    // Read it aloud, before the take: the sentence is the question — plain text.
    expect(inEx(0, 'sentence-round-chinese')!.dataset.explorable).toBeUndefined();
    expect(words(inEx(0, 'sentence-round-chinese'))).toHaveLength(0);
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去银行取钱'));
    expect(ex(0).dataset.status).toBe('right');
    const zh = inEx(0, 'sentence-round-chinese')!;
    expect(zh.dataset.explorable).toBe('true');
    // Same text, by word (the punctuation isn't a word).
    expect(zh.textContent).toBe('我去银行取钱。');
    expect(words(zh).map((b) => b.textContent)).toEqual(['我', '去', '银行', '取钱']);
    act(() => word(zh, '银行').click());
    expect(explorer.open).toHaveBeenCalledTimes(1);
    expect(explorer.open).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'word', hanzi: '银行', sentence: '我去银行取钱。' }),
      expect.objectContaining({ source: 'sentence_round' }),
    );
    // The row's own gestures are untouched: no menu from the word tap, ⋯ still opens it.
    expect(all('sentence-hide-sheet')).toHaveLength(0);
    act(() => inEx(0, 'sentence-round-more')!.click());
    expect(all('sentence-hide-sheet')).toHaveLength(1);
  });

  it('"Say it in Chinese": no Chinese before the answer, its words explorable once answered', async () => {
    await render();
    expect(inEx(1, 'sentence-round-chinese')).toBeNull();
    act(() => inEx(1, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去银行'));
    expect(ex(1).dataset.status).toBe('right');
    const zh = inEx(1, 'sentence-round-chinese')!;
    act(() => word(zh, '银行').click());
    expect(explorer.open).toHaveBeenCalledWith(expect.objectContaining({ kind: 'word', hanzi: '银行' }), expect.objectContaining({ source: 'sentence_round' }));
  });

  it('a long press on a word opens the row menu, and the tap ending it explores nothing', async () => {
    await render();
    act(() => inEx(0, 'sentence-practise-mic')!.click());
    act(() => dictation().land('我去银行取钱'));
    vi.useFakeTimers();
    const w = word(inEx(0, 'sentence-round-chinese'), '银行');
    act(() => { w.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
    act(() => { vi.advanceTimersByTime(600); });
    expect(all('sentence-hide-sheet')).toHaveLength(1);
    act(() => { w.dispatchEvent(new MouseEvent('pointerup', { bubbles: true })); w.click(); });
    expect(explorer.open).not.toHaveBeenCalled();
  });

  it('a listen exercise: its Chinese only after the reveal, then explorable', async () => {
    rows.set = SET.map((r) => ({ ...r, audio_url: `generated/${r.id}.mp3` }));
    await render();
    const first = () => all('sentence-round-exercise').find((e) => e.dataset.mode === 'listen')!;
    expect(first().querySelector('[data-testid="sentence-round-chinese"]')).toBeNull();
    act(() => fakes.list.find((f) => f.surface === 'sentence_listen')!.land('i go to the bank'));
    await flush();
    const zh = first().querySelector('[data-testid="sentence-round-chinese"]') as HTMLElement;
    expect(zh.dataset.explorable).toBe('true');
    act(() => word(zh, '银行').click());
    expect(explorer.open).toHaveBeenCalledWith(expect.objectContaining({ hanzi: '银行', sentence: '我去银行。' }), expect.objectContaining({ source: 'sentence_round' }));
  });
});

/**
 * No blank beat (Jerome, Nov 2026: "I get this blank page for a little while … then after a second, it loads"): the
 * round's data is on the device, so its FIRST render has the exercises; "Get any 0 of these 0 right" never shows; a
 * round with no exercises goes straight to the answer; a slow history read shows skeleton rows only after a beat.
 */
describe('the round is ready at once', () => {
  const ROWS = [
    { key: 'n1-card', hanzi: '我去银行取钱。', pinyin: 'Wǒ qù yínháng qǔ qián.', translation: 'I go to the bank to get money.', audio_url: null },
    { key: 's1', hanzi: '我去银行。', pinyin: 'Wǒ qù yínháng.', translation: 'I go to the bank.', audio_url: null },
    { key: 's2', hanzi: '银行在哪儿？', pinyin: 'Yínháng zài nǎr?', translation: 'Where is the bank?', audio_url: null },
  ];
  async function direct(opts: { sentences: typeof ROWS | null; stats?: Map<string, never> | null; kind?: 'card' | 'listen'; onDone?: () => void }) {
    const { SentenceRound } = await import('./SentenceRound');
    // A synchronous render: what the first frame shows.
    act(() => root.render(
      <SentenceRound
        showingKey="c1" noteId="n1" question="银行" questionIsChinese sentences={opts.sentences} right={[]}
        onRight={vi.fn()} onDone={opts.onDone ?? vi.fn()} onSkip={vi.fn()} kind={opts.kind} word="银行"
        stats={opts.stats === undefined ? new Map() : opts.stats}
      />,
    ));
  }

  it("the first render has its exercises with the card's history — before the round's own read lands", async () => {
    // The round's own live read hasn't answered yet; the card's copy is enough.
    history.stats = null as never;
    await direct({ sentences: ROWS, kind: 'listen' });
    expect(all('sentence-round-exercise').length).toBeGreaterThan(0);
    expect(host.textContent).not.toContain('of these 0');
    expect(all('sentence-round-intro')).toHaveLength(1);
    expect(all('sentence-round-loading')).toHaveLength(0);
  });

  it('no exercises at all: straight to the answer, never "Get any 0 of these 0 right"', async () => {
    const onDone = vi.fn();
    await direct({ sentences: [], kind: 'listen', onDone });
    expect(host.textContent).not.toContain('of these 0');
    expect(all('sentence-round-intro')).toHaveLength(0);
    await flush();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain('of these 0');
  });

  it('the history still being read: nothing for a beat, then skeleton rows — never "0 of these 0"', async () => {
    vi.useFakeTimers();
    history.stats = null as never;
    await direct({ sentences: ROWS, stats: null, kind: 'listen' });
    expect(host.textContent).not.toContain('of these 0');
    expect(all('sentence-round-loading')).toHaveLength(0);
    act(() => { vi.advanceTimersByTime(200); });
    expect(all('sentence-round-loading')).toHaveLength(1);
    expect(host.textContent).not.toContain('of these 0');
  });
});
