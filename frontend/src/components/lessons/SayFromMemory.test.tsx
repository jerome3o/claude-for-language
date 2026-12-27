/**
 * 🙈 From memory beside 🎤 Say it again (docs/STUDY_SESSION.md "Mini lessons" → "Feedback"): the take starts with the
 * answer, what he said and Claude's check hidden (never unmounted), and they come back once it is judged, when he
 * gives up, and when there is no microphone after all.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../services/answerCheck', () => ({
  checkLessonAnswer: () => Promise.resolve({ cached: false, check: { verdict: 'almost', headline: 'Use 得 here.', corrected: null, corrected_pinyin: null, tips: [], suggested: 'missed_it' } }),
  askAboutLessonAnswer: vi.fn(),
  AnswerCheckUnavailable: class extends Error {},
}));
const track = vi.fn();
vi.mock('../../services/analytics', () => ({ track: (...a: unknown[]) => track(...a) }));
const feel = vi.fn();
vi.mock('../../services/studyFeel', () => ({ studyFeel: (f: unknown) => feel(f) }));
vi.mock('../voice/VoiceTextInput', () => ({
  VoiceTextInput: ({ onSubmit }: { onSubmit: (a: { text: string; source: string }) => void }) => (
    <button data-testid="submit" onClick={() => onSubmit({ text: '医生说我需要提前一个星期预约会', source: 'spoken' })}>submit</button>
  ),
}));

// The microphone, by hand.
type Take = { phase: string; failure?: string; blocked?: string | null };
let take: Take;
let rerender: () => void;
let hear: (text: string) => void;
const say = vi.fn();
const cancel = vi.fn();
vi.mock('../../hooks/useVoiceDictation', async () => {
  const { useState } = await import('react');
  return {
    useVoiceDictation: ({ surface, onSubmit }: { surface: string; onSubmit: (a: { text: string; source: string }) => void }) => {
      const [, set] = useState(0);
      if (surface === 'lesson_say_again') {
        rerender = () => set((n) => n + 1);
        hear = (text) => { take = { phase: 'idle', blocked: null }; onSubmit({ text, source: 'spoken' }); rerender(); };
      }
      return {
        state: { blocked: null, ...take }, finalText: '', partialText: '',
        say: () => { say(); take = { ...take, phase: 'listening' }; rerender(); }, stop: () => {}, retryUpload: () => {},
        cancel: () => { cancel(); take = { phase: 'idle' }; rerender(); },
      };
    },
  };
});

const ANSWER = '医生说我得提前一个星期预约。';

describe('🙈 From memory', () => {
  beforeAll(async () => { await import('../lesson-exercises'); }, 60_000);
  let host: HTMLDivElement;
  let root: Root;
  const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const shown = (id: string) => { const el = q(id); return !!el && !el.closest('[hidden]'); };
  const answerShown = () => ['lesson-your-answer', 'lesson-feedback-sentence', 'answer-check'].map(shown);

  beforeEach(async () => {
    take = { phase: 'idle' };
    [track, feel, say, cancel].forEach((f) => f.mockReset());
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const { TranslateExercise } = await import('../lesson-exercises');
    await act(async () => root.render(
      <TranslateExercise english="The doctor said I have to make an appointment a week in advance." referenceHanzi={ANSWER} speak={() => {}} onNext={() => {}} />,
    ));
    await act(async () => q('submit')!.click());
    expect(answerShown()).toEqual([true, true, true]);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  const start = () => act(async () => q('lesson-say-again-row-memory')!.click());

  it('records at once with the answer hidden, and shows it again with the result', async () => {
    const yours = q('lesson-your-answer');
    await start();
    expect(say).toHaveBeenCalledTimes(1);
    expect(answerShown()).toEqual([false, false, false]);
    expect(q('lesson-your-answer')).toBe(yours);
    // The question stays; nothing visible or read aloud holds the answer.
    expect(host.querySelector('.translate-prompt')!.closest('[hidden]')).toBeNull();
    const visible = Array.from(host.querySelectorAll('.exercise *')).filter((e) => !e.closest('[hidden]'));
    for (const e of visible) expect(`${e.getAttribute('aria-label') ?? ''}${e.children.length ? '' : e.textContent}`).not.toContain('提前');
    expect(q('lesson-say-again-row-live')!.textContent).toBe('Listening… say it from memory');

    await act(async () => hear('医生说我得提前一个星期预约'));
    expect(answerShown()).toEqual([true, true, true]);
    expect(shown('lesson-say-again-row-result')).toBe(true);
    expect(track).toHaveBeenCalledWith('lesson.say_again', { exercise_type: 'translate', target: 'answer', result: 'match', memory: true });
    expect(feel).toHaveBeenCalledWith('round_right');
  });

  it('a take with nothing in it keeps the answer hidden, 🎤 tries again, Show answer gives up', async () => {
    await start();
    await act(async () => { take = { phase: 'failed', failure: 'empty' }; rerender(); });
    expect(answerShown()).toEqual([false, false, false]);
    await act(async () => q('lesson-say-again-row-mic')!.click());
    expect(say).toHaveBeenCalledTimes(2);
    expect(answerShown()).toEqual([false, false, false]);
    await act(async () => q('lesson-say-again-row-show')!.click());
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(answerShown()).toEqual([true, true, true]);
    expect(q('lesson-say-again-row-show')).toBeNull();
  });

  it('no microphone after all: the answer comes back', async () => {
    await start();
    await act(async () => { take = { phase: 'idle', blocked: 'denied' }; rerender(); });
    expect(answerShown()).toEqual([true, true, true]);
    // Asked for again: hidden again while it is (the old refusal still stands until the microphone opens).
    say.mockImplementationOnce(() => {});
    await act(async () => { q('lesson-say-again-row-memory')!.click(); });
    expect(answerShown()).toEqual([false, false, false]);
  });

  it('🎤 Say it again itself still shows everything', async () => {
    await act(async () => q('lesson-say-again-row-mic')!.click());
    expect(answerShown()).toEqual([true, true, true]);
    await act(async () => hear('医生'));
    expect(track).toHaveBeenCalledWith('lesson.say_again', expect.objectContaining({ memory: false }));
  });
});
