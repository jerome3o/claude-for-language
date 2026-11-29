/**
 * docs/AUDIO.md "Playback rules" in the mini-lesson player — Jerome (Nov 2026): "Audio plays (e.g. giving me
 * the answer), then I click to the next question and it CONTINUES playing." A word-order exercise plays its
 * answer; Continue stops EVERY player (utils/audioPlayback.ts stopAllPlayback), not only a clip still loading;
 * leaving the lesson does too.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { SAMPLE_LESSONS } from '@shared/lesson/samples';
import { StudyCustomLesson } from './StudyCustomLesson';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stops: string[] = [];
const spoken: string[] = [];
vi.mock('../utils/audioPlayback', async (orig) => ({
  ...(await orig<typeof import('../utils/audioPlayback')>()),
  createAudioPlayer: () => ({ play: vi.fn(), stop: vi.fn(), dispose: vi.fn(), claim: () => 1, isCurrent: () => true, setRate: vi.fn() }),
  stopAllPlayback: (reason: string) => { stops.push(reason); },
}));
vi.mock('../hooks/useLessonAudio', () => ({
  useLessonAudio: () => ({ speak: (text: string) => spoken.push(text), cancelPending: vi.fn() }),
}));
vi.mock('../services/analytics', () => ({ track: vi.fn() }));
vi.mock('../services/studyFeel', () => ({ studyFeel: vi.fn() }));
vi.mock('../services/lessonRuns', () => ({ loadLessonRun: () => Promise.resolve(null), saveLessonRun: vi.fn(), clearLessonRun: vi.fn() }));

describe('the lesson player stops audio when it moves on', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    stops.length = 0;
    spoken.length = 0;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const buttons = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button'));
  const button = (text: string) => buttons().find(b => b.textContent?.trim() === text || b.textContent?.includes(text));
  const click = (el: HTMLElement | undefined) => {
    expect(el, 'button on screen').toBeTruthy();
    act(() => el!.click());
  };

  it('Continue after a word-order answer stops what plays; leaving stops it too', async () => {
    const sample = SAMPLE_LESSONS.find(s => s.id === 'scramble')!;
    const ex = sample.spec.sections[0].exercises[0] as { correct_order: string[] };
    await act(async () => {
      root.render(<MemoryRouter><StudyCustomLesson lesson={{ title: sample.spec.title, icon: '🧩', spec: sample.spec }} preview onEnd={() => {}} /></MemoryRouter>);
    });
    // Build the sentence tile by tile, then check it: the answer is read out.
    for (const tile of ex.correct_order) click(button(tile));
    const check = button('Check');
    if (check) click(check);
    expect(spoken).toContain(ex.correct_order.join('')); // the answer plays
    expect(stops).toEqual([]);
    const cont = button('Continue');
    click(cont);
    expect(stops).toContain('moved_on');

    act(() => root.unmount());
    root = createRoot(host);
    expect(stops).toContain('left');
  });
});
