import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { saySummary, type SayPointProgress } from '@shared/audio-lesson/say';
import type { AudioLessonSayPoint } from '@shared/audio-lesson';
import { SayTurnCard } from './SayTurnCard';

const point: AudioLessonSayPoint = {
  index: 0, at_ms: 9000, resume_ms: 13000, model_start_ms: 6500, model_end_ms: 9000, check: 'repeat',
  hanzi: '我打算去爬山。', pinyin: 'wǒ dǎsuàn qù páshān.', english: "I'm planning to go hiking.", times: 3, max_tries: 6, listen_ms: 6000, chapter: 0,
};
const recall: AudioLessonSayPoint = { ...point, index: 1, model_start_ms: 13000, model_end_ms: 15000 };
const none = saySummary([{ right: 0, tries: 0, first: null, done: false, outcome: null }]);
const noop = () => {};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
function render(el: ReactElement) {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => root!.render(el));
  return { container: host, rerender: (next: ReactElement) => act(() => root!.render(next)) };
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
});
const byId = (id: string) => {
  const el = host!.querySelector(`[data-testid="${id}"]`);
  if (!el) throw new Error(`no ${id}`);
  return el as HTMLElement;
};
const text = () => host!.textContent ?? '';
const click = (el: HTMLElement) => act(() => el.click());

describe('SayTurnCard (docs/AUDIO_LESSONS.md "Say it back")', () => {
  it('while listening: what to say, the dots, the live words and Skip', () => {
    const onSkip = vi.fn();
    render(<SayTurnCard point={point} turn={{ point: 0, right: 1, tries: 1, silences: 0 }} phase="listening" take={null} live="我打算去" summary={none} notice={null} onSkip={onSkip} onPractiseAgain={noop} />);
    expect(byId('say-turn').dataset.phase).toBe('listening');
    expect(text()).toContain("I'm planning to go hiking.");
    expect(text()).toContain('我打算去爬山。');
    expect(byId('say-dots').textContent).toBe('●○○');
    expect(byId('say-live').textContent).toBe('你说的 我打算去');
    expect(text()).toContain('Take 2 of up to 6');
    click(byId('say-skip'));
    expect(onSkip).toHaveBeenCalled();
  });

  it('after a take: ✓ / ✕ with what was said', () => {
    const { rerender } = render(
      <SayTurnCard point={point} turn={{ point: 0, right: 2, tries: 2, silences: 0 }} phase="feedback" take={{ point: 0, said: '我打算去爬山', ok: true, state: 'match', attempt: 2 }} live="" summary={none} notice={null} onSkip={noop} onPractiseAgain={noop} />,
    );
    expect(byId('say-status').textContent).toBe('✓ Right');
    expect(byId('say-take').textContent).toBe('你说的 我打算去爬山 ✓');
    rerender(
      <SayTurnCard point={point} turn={{ point: 0, right: 2, tries: 3, silences: 0 }} phase="feedback" take={{ point: 0, said: '我打算去吃饭', ok: false, state: 'wrong', attempt: 3 }} live="" summary={none} notice={null} onSkip={noop} onPractiseAgain={noop} />,
    );
    expect(byId('say-status').textContent).toBe('✕ Not quite');
    expect(byId('say-take').classList.contains('is-wrong')).toBe(true);
  });

  it('a recall turn hides the Chinese until he has tried', () => {
    render(<SayTurnCard point={recall} turn={{ point: 1, right: 0, tries: 0, silences: 0 }} phase="listening" take={null} live="" summary={none} notice={null} onSkip={noop} onPractiseAgain={noop} />);
    expect(text()).not.toContain('我打算去爬山。');
    expect(text()).toContain('Say it in Chinese');
  });

  it('the summary when every turn is done (or the lesson ended), and Practise again', () => {
    const progress: SayPointProgress[] = [
      { right: 3, tries: 3, first: 'right', done: true, outcome: 'passed' },
      { right: 1, tries: 6, first: 'wrong', done: true, outcome: 'gave_up' },
    ];
    const again = vi.fn();
    render(<SayTurnCard point={null} turn={null} phase="idle" take={null} live="" summary={saySummary(progress)} notice={null} onSkip={noop} onPractiseAgain={again} />);
    expect(byId('say-summary').textContent).toContain('1 / 2 right first time');
    expect(byId('say-summary').textContent).toContain('1 said right · 1 to practise more');
    click(byId('say-again'));
    expect(again).toHaveBeenCalled();
  });

  it('nothing between turns; the notice when listening is unavailable', () => {
    const { container, rerender } = render(<SayTurnCard point={null} turn={null} phase="idle" take={null} live="" summary={none} notice={null} onSkip={noop} onPractiseAgain={noop} />);
    expect(container.innerHTML).toBe('');
    rerender(<SayTurnCard point={null} turn={null} phase="idle" take={null} live="" summary={none} notice="Listening isn't available" onSkip={noop} onPractiseAgain={noop} />);
    expect(byId('say-notice').textContent).toBe("Listening isn't available");
  });
});
