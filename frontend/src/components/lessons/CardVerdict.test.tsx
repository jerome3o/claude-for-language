/**
 * The 📚 homework stack's card (CardVerdict.tsx; shared/homework/stack.ts "The card turns round"): inside the stack the
 * exercise's feedback pieces tell the CARD what they showed — the answer side, then the verdict — instead of bursting /
 * buzzing themselves (the card does that once). Practice (🎤 Say it again) keeps its own feel. Outside the stack nothing
 * changes (LessonFeedback.test.tsx).
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { AnswerCheck } from '@shared/lesson/answerCheck';
import type { StackCardSignal } from '@shared/homework/stack';
import { CardVerdictContext } from './CardVerdict';
import { ResultBanner } from './LessonFeedback';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let resolveCheck: ((v: { check: AnswerCheck; cached: boolean }) => void) | null = null;
vi.mock('../../services/answerCheck', () => ({
  checkLessonAnswer: () => new Promise((r) => { resolveCheck = r; }),
  askAboutLessonAnswer: vi.fn(),
  AnswerCheckUnavailable: class extends Error {},
}));
vi.mock('../../services/analytics', () => ({ track: vi.fn() }));
const feel = vi.fn();
vi.mock('../../services/studyFeel', () => ({ studyFeel: (f: unknown) => feel(f) }));
vi.mock('../voice/VoiceTextInput', () => ({
  VoiceTextInput: ({ onSubmit, value }: { onSubmit: (a: { text: string; source: string }) => void; value: string }) => (
    <button data-testid="submit" onClick={() => onSubmit({ text: (globalThis as { __answer?: string }).__answer ?? value, source: 'typed' })}>submit</button>
  ),
}));
vi.mock('../coach/PractiseSentence', () => ({
  PractiseSentence: ({ hanzi, label, onPractised }: { hanzi: string; label: string; onPractised?: (p: unknown) => void }) => (
    <button data-testid="practise" data-hanzi={hanzi} onClick={() => onPractised?.({ result: { accepted: true } })}>{label}</button>
  ),
}));

describe('the stack card hears what the exercise showed', () => {
  beforeAll(async () => {
    await import('../lesson-exercises');
  }, 60_000);
  let host: HTMLDivElement;
  let root: Root;
  let told: StackCardSignal[];
  const sink = (s: StackCardSignal) => { told.push(s); };
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    feel.mockReset();
    told = [];
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    delete (globalThis as { __answer?: string }).__answer;
  });
  const q = (id: string) => host.querySelector(`[data-testid="${id}"]`);

  it('an exact match: the answer side, then right — told to the card, never burst or felt by the exercise', async () => {
    const { TranslateExercise } = await import('../lesson-exercises');
    (globalThis as { __answer?: string }).__answer = '我吃了饭';
    await act(async () => root.render(
      <CardVerdictContext.Provider value={sink}>
        <TranslateExercise english="I ate." referenceHanzi="我吃了饭。" speak={() => {}} onNext={() => {}} />
      </CardVerdictContext.Provider>,
    ));
    expect(told).toEqual([]);
    await act(async () => (q('submit') as HTMLButtonElement).click());
    expect(told).toContain('shown');
    expect(told).toContain('right');
    expect(feel).not.toHaveBeenCalledWith('success');
    expect(host.querySelector('.confetti-burst')).toBeNull();
    // 🎤 Say it again is practice: it keeps its own feel.
    const practise = host.querySelector('[data-testid="lesson-say-again"] [data-testid="practise"]') as HTMLButtonElement;
    await act(async () => practise.click());
    expect(feel).toHaveBeenCalledWith('round_right');
  });

  it("not a match: the answer side at once, then Claude's almost as close", async () => {
    const { TranslateExercise } = await import('../lesson-exercises');
    (globalThis as { __answer?: string }).__answer = '我吃饭了';
    await act(async () => root.render(
      <CardVerdictContext.Provider value={sink}>
        <TranslateExercise english="I ate." referenceHanzi="我吃了饭。" speak={() => {}} onNext={() => {}} />
      </CardVerdictContext.Provider>,
    ));
    await act(async () => (q('submit') as HTMLButtonElement).click());
    expect(told).toEqual(['shown']);
    await act(async () => resolveCheck!({ check: { verdict: 'almost', headline: 'Put 了 after the verb.', corrected: '我吃了饭。', tips: [], suggested: 'missed_it' } as unknown as AnswerCheck, cached: false }));
    expect(told).toContain('close');
    expect(told).not.toContain('right');
  });

  it('a result banner: right, partly right (close) and wrong; outside the stack it bursts itself as before', async () => {
    await act(async () => root.render(
      <CardVerdictContext.Provider value={sink}>
        <ResultBanner ok>✓ Correct</ResultBanner>
        <ResultBanner ok={false} partial>3/5 right</ResultBanner>
        <ResultBanner ok={false}>✗ Not quite</ResultBanner>
      </CardVerdictContext.Provider>,
    ));
    expect(told).toEqual(['right', 'close', 'wrong']);
    expect(host.querySelector('.confetti-burst')).toBeNull();
    expect(feel).not.toHaveBeenCalled();

    await act(async () => root.render(<ResultBanner ok>✓ Correct</ResultBanner>));
    expect(host.querySelector('.confetti-burst')).not.toBeNull();
    expect(feel).toHaveBeenCalledWith('success');
  });
});
