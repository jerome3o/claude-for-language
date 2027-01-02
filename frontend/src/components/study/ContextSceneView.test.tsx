/**
 * 💬 Context mode: the question plays the conversation alone, the word only on a tap. The answer side (docs/STUDY_SESSION.md
 * "Context mode"): each line of the conversation opens a tap at a time
 * (sound → Chinese → pinyin → English → closed), Show all / Hide all, and 🎤 from the Chinese on: a take is judged under
 * its own line, goes when the line closes, and never starts a second microphone.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ContextScene } from '@shared/context-scene';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({ land: (_: string) => {}, said: 0, played: [] as string[] }));
vi.mock('../../hooks/useVoiceDictation', async () => {
  const React = await import('react');
  return {
    useVoiceDictation: (opts: { onSubmit: (a: { text: string; source: string }) => void }) => {
      const [phase, setPhase] = React.useState('idle');
      fake.land = (text) => { setPhase('idle'); opts.onSubmit({ text, source: 'spoken' }); };
      return {
        state: { mode: 'voice', phase, failure: null, blocked: null },
        finalText: '', partialText: '',
        say: () => { fake.said++; setPhase('listening'); },
        stop: () => setPhase('finishing'), cancel: () => setPhase('idle'), retryUpload: vi.fn(),
      };
    },
  };
});
vi.mock('../../hooks/useLessonClips', () => ({ useLessonClips: () => ({ playLine: async (c: { text: string }) => { fake.played.push(c.text); return true; }, stop: () => {} }) }));
vi.mock('../noteImage/NoteImage', () => ({ NoteImage: () => null }));
const track = vi.fn();
vi.mock('../../services/analytics', () => ({ track: (...a: unknown[]) => track(...a), trackError: vi.fn() }));

import { ContextSceneAnswer, ContextSceneQuestion } from './ContextSceneView';
import { resetTakeLock, setTake } from '../../services/takeLock';

const scene: ContextScene = {
  id: 'n1', note_id: 'n1', word: '合作', situation: 'Two business owners after a meeting', image_key: null,
  speakers: [{ name: 'Ms. Wang', voice: 'female' }, { name: 'Mr. Li', voice: 'male' }],
  lines: [
    { speaker: 0, hanzi: '你觉得怎么样？', pinyin: 'nǐ juéde zěnmeyàng?', english: 'What do you think?' },
    { speaker: 1, hanzi: '我们应该合作。', pinyin: 'wǒmen yīnggāi hézuò.', english: 'We should work together.' },
    { speaker: 0, hanzi: '好啊。', pinyin: 'hǎo a.', english: 'Okay.' },
  ],
};

let host: HTMLDivElement;
let root: Root;
const line = (i: number) => host.querySelectorAll<HTMLElement>('[data-testid="context-answer-line"]')[i];
const tap = (i: number) => act(async () => { line(i).querySelector<HTMLElement>('[data-testid="context-line-reveal"]')!.click(); });
const mic = (i: number) => line(i).querySelector<HTMLButtonElement>('[data-testid="sentence-practise-mic"]');

beforeEach(async () => {
  resetTakeLock();
  track.mockClear();
  fake.said = 0;
  fake.played = [];
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<ContextSceneAnswer scene={scene} word="合作" showingKey="c1" />); });
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('ContextSceneAnswer', () => {
  it('starts as sound only and opens a line one tap at a time, then closes it', async () => {
    expect(host.textContent).not.toMatch(/\p{Script=Han}/u);
    expect(host.textContent).not.toContain('What do you think');
    expect(line(1).textContent).toContain('★');
    await tap(1);
    expect(line(1).textContent).toContain('我们应该合作。');
    expect(line(1).querySelector('.context-word')!.textContent).toBe('合作');
    expect(line(1).textContent).not.toContain('hézuò');
    await tap(1);
    expect(line(1).textContent).toContain('hézuò');
    expect(line(1).textContent).not.toContain('work together');
    await tap(1);
    expect(line(1).textContent).toContain('We should work together.');
    // Only that line; each step counted.
    expect(line(0).textContent).toContain('Tap to reveal');
    expect(track.mock.calls.filter((c) => c[0] === 'study.sentence_reveal').map((c) => c[1])).toEqual([{ step: 1 }, { step: 2 }, { step: 3 }]);
    await tap(1);
    expect(host.textContent).not.toMatch(/\p{Script=Han}/u);
  });

  it('shows and hides every line at once', async () => {
    const all = () => host.querySelector<HTMLElement>('[data-testid="context-show-all"]')!;
    await act(async () => all().click());
    for (const l of scene.lines) for (const t of [l.hanzi, l.pinyin, l.english]) expect(host.textContent).toContain(t);
    expect(all().textContent).toBe('Hide all');
    await act(async () => all().click());
    expect(host.textContent).not.toMatch(/\p{Script=Han}/u);
  });

  it('judges a take under its line, and drops it when the line closes', async () => {
    expect(mic(1)).toBeNull();
    await tap(1);
    await act(async () => mic(1)!.click());
    expect(host.querySelector('[data-testid="sentence-stop-bar"]')).not.toBeNull();
    await act(async () => fake.land('我们应该合作'));
    expect(line(1).querySelector('[data-testid^="sentence-practise-result"]')).not.toBeNull();
    expect(track).toHaveBeenCalledWith('study.sentence_practise', { mode: 'read', result: 'right', via: 'local' });
    await tap(1); await tap(1); await tap(1);
    expect(line(1).querySelector('[data-testid^="sentence-practise-result"]')).toBeNull();
  });

  it('only stops a take already recording elsewhere on the card', async () => {
    const stop = vi.fn();
    setTake('other', { phase: 'recording', stop });
    await tap(0);
    await act(async () => mic(0)!.click());
    expect(stop).toHaveBeenCalledOnce();
    expect(fake.said).toBe(0);
  });
});

describe('ContextSceneQuestion', () => {
  it('plays the conversation as the card shows and never the word by itself', async () => {
    vi.useFakeTimers();
    try {
      const onPlayWord = vi.fn();
      await act(async () => { root.render(<ContextSceneQuestion scene={scene} word="合作" autoplay onPlayWord={onPlayWord} />); });
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      expect(fake.played).toEqual(scene.lines.map((l) => l.hanzi));
      expect(onPlayWord).not.toHaveBeenCalled();
      await act(async () => host.querySelector<HTMLElement>('[data-testid="context-word"]')!.click());
      expect(onPlayWord).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
